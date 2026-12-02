import json
import os
import subprocess
import uuid
from unittest.mock import AsyncMock, patch

import pytest
import pytest_asyncio
from httpx import ASGITransport, AsyncClient
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker, create_async_engine

from app.core.config import get_settings
from app.core.database import get_db, set_session_factory
from app.core.jwks import ensure_signing_keys_loaded
from app.core.security import create_access_token, hash_password
from app.main import app
from app.models.base import Base
from app.models.github import GitHubPullRequest, GitHubRepository
from app.models.project import Project
from app.models.user import User


@pytest_asyncio.fixture
async def isolated_container_db(tmp_path, monkeypatch):
    db_file = tmp_path / "test_container_security.db"
    engine = create_async_engine(f"sqlite+aiosqlite:///{db_file.as_posix()}", future=True)
    async with engine.begin() as conn:
        await conn.run_sync(Base.metadata.create_all)

    session_factory = async_sessionmaker(bind=engine, class_=AsyncSession, expire_on_commit=False)
    async with session_factory() as db:
        await ensure_signing_keys_loaded(db)

    monkeypatch.setenv("GITHUB_TOKEN", "ghp_test_token_value_123456789")
    monkeypatch.setenv("GEMINI_API_KEY", "")
    get_settings.cache_clear()
    set_session_factory(session_factory)

    async def override_get_db():
        async with session_factory() as session:
            yield session

    app.dependency_overrides[get_db] = override_get_db
    try:
        yield session_factory
    finally:
        app.dependency_overrides.clear()
        set_session_factory(None)
        get_settings.cache_clear()
        await engine.dispose()


@pytest.mark.asyncio
async def test_container_security_real_scan_remediation_pr_and_verify_e2e(isolated_container_db, tmp_path):
    """
    End-to-end verification of the unified Container Security backend & remediation agent:
    1. Honest empty initial workspace state + tool capability discovery.
    2. Real workspace scan against real Dockerfile + Kubernetes YAML files detects actual issues (no hardcoded samples).
    3. Honest error when scan targets non-existent image / missing file.
    4. Real 5-stage Remediation Agent: Analyze -> Generate Diff -> Sandbox Tests -> GitHub PR Create -> Merge -> Rescan Verify.
    5. Honest error when PR requested without GitHub token or missing repo.
    """
    ws_dir = tmp_path / "repo_workspace"
    k8s_dir = ws_dir / "k8s"
    k8s_dir.mkdir(parents=True)

    dockerfile_file = ws_dir / "Dockerfile"
    dockerfile_file.write_text(
        "FROM nginx:latest\n"
        "COPY ./site /usr/share/nginx/html\n"
        "ENV AWS_SECRET_ACCESS_KEY=AKIAIOSFODNN7EXAMPLE\n"
        "EXPOSE 80\n"
        'CMD ["nginx", "-g", "daemon off;"]\n',
        encoding="utf-8",
    )

    k8s_file = k8s_dir / "deployment.yaml"
    k8s_file.write_text(
        "apiVersion: apps/v1\n"
        "kind: Deployment\n"
        "metadata:\n"
        "  name: web\n"
        "spec:\n"
        "  template:\n"
        "    spec:\n"
        "      containers:\n"
        "        - name: web\n"
        "          image: nginx:1.27\n"
        "          securityContext:\n"
        "            privileged: true\n",
        encoding="utf-8",
    )

    # Create a real local git repository + bare remote so git commit/push paths actually execute
    bare_remote = tmp_path / "remote.git"
    subprocess.run(["git", "init", "--bare", str(bare_remote)], check=True, capture_output=True)
    subprocess.run(["git", "-C", str(ws_dir), "init", "-b", "main"], check=True, capture_output=True)
    subprocess.run(["git", "-C", str(ws_dir), "config", "user.name", "Test User"], check=True, capture_output=True)
    subprocess.run(["git", "-C", str(ws_dir), "config", "user.email", "test@kavach.local"], check=True, capture_output=True)
    subprocess.run(["git", "-C", str(ws_dir), "add", "-A"], check=True, capture_output=True)
    subprocess.run(["git", "-C", str(ws_dir), "commit", "-m", "initial insecure containers"], check=True, capture_output=True)
    subprocess.run(["git", "-C", str(ws_dir), "remote", "add", "origin", str(bare_remote)], check=True, capture_output=True)
    subprocess.run(["git", "-C", str(ws_dir), "push", "-u", "origin", "main"], check=True, capture_output=True)

    async with isolated_container_db() as db:
        user = User(
            id=uuid.uuid4(),
            email="sec@kavach.io",
            name="Sec Engineer",
            password_hash=hash_password("Pass1234!"),
            is_active=True,
            is_superuser=False,
            is_verified=True,
        )
        db.add(user)
        await db.flush()

        proj = Project(id=uuid.uuid4(), name="web-service", owner_id=user.id)
        db.add(proj)
        await db.flush()

        repo = GitHubRepository(
            id=uuid.uuid4(),
            project_id=proj.id,
            github_repository_id=987654321,
            owner="acme",
            name="web-service",
            full_name="acme/web-service",
            default_branch="main",
            html_url="https://github.com/acme/web-service",
            clone_url=str(bare_remote),
        )
        db.add(repo)
        await db.commit()

    token = create_access_token(subject=str(user.id))
    headers = {"Authorization": f"Bearer {token}"}

    async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as client:
        # 1. Empty initial state
        r0 = await client.get(f"/api/v1/containers/workspace/state?project_id={proj.id}", headers=headers)
        assert r0.status_code == 200
        assert r0.json()["latest_scan"] is None
        assert r0.json()["findings"] == []

        # 2. Honest failure when scanning missing target files & image disabled
        r_fail = await client.post(
            f"/api/v1/containers/workspace/scans?project_id={proj.id}",
            headers=headers,
            json={
                "targets": {"image": False, "registry": False, "dockerfile": True, "k8s": False},
                "dockerfile_path": "DoesNotExist.Dockerfile",
                "workspace_root": str(ws_dir),
                "run_sync": True,
            },
        )
        assert r_fail.status_code == 202
        assert r_fail.json()["status"] == "FAILED"
        assert "not found" in (r_fail.json()["error_message"] or "").lower()

        # 3. Real scan against real Dockerfile + Kubernetes YAML manifests
        r_scan = await client.post(
            f"/api/v1/containers/workspace/scans?project_id={proj.id}",
            headers=headers,
            json={
                "repository_id": str(repo.id),
                "targets": {"image": False, "registry": False, "dockerfile": True, "k8s": True},
                "dockerfile_path": "Dockerfile",
                "k8s_path": "k8s/",
                "checks": {"cve": True, "dockerfile": True, "misconfig": True, "secrets": True, "base": True},
                "workspace_root": str(ws_dir),
                "run_sync": True,
            },
        )
        assert r_scan.status_code == 202
        scan_data = r_scan.json()
        assert scan_data["status"] == "COMPLETED"
        assert scan_data["findings_count"] >= 4
        assert any(l["cmd"].startswith("FROM nginx:latest") for l in scan_data["layers_snapshot"])

        # 4. State now persists all real findings cleanly (and redacts secret in evidence!)
        r_state = await client.get(f"/api/v1/containers/workspace/state?project_id={proj.id}", headers=headers)
        assert r_state.status_code == 200
        state = r_state.json()
        findings = state["findings"]
        rule_ids = {f["rule_id"] for f in findings}
        assert "DF-002" in rule_ids
        assert "DF-003" in rule_ids
        assert "DF-SEC-001" in rule_ids
        assert "K8S-004" in rule_ids
        secret_f = next(f for f in findings if f["rule_id"] == "DF-SEC-001")
        assert "AKIAIOSFODNN7EXAMPLE" not in json.dumps(secret_f["evidence_lines"])

        # Pick K8S-004 (privileged: true) to run full 5-stage Remediation -> Sandbox Test -> PR -> Merge -> Rescan Verify
        k8s_finding = next(f for f in findings if f["rule_id"] == "K8S-004")
        fid = k8s_finding["id"]

        # Stage 1: Analyze
        r_ana = await client.post(f"/api/v1/containers/workspace/findings/{fid}/analyze", headers=headers)
        assert r_ana.status_code == 200
        assert len(r_ana.json()["analysis"]["steps"]) == 3

        # Stage 2: Generate fix
        r_gen = await client.post(f"/api/v1/containers/workspace/findings/{fid}/generate-fix", headers=headers)
        assert r_gen.status_code == 200
        assert r_gen.json()["status"] == "generated"
        assert r_gen.json()["adds"] >= 1
        assert r_gen.json()["dels"] >= 1

        # Stage 3: Real sandbox deterministic tests
        r_test = await client.post(f"/api/v1/containers/workspace/findings/{fid}/test", headers=headers)
        assert r_test.status_code == 200
        assert r_test.json()["all_passed"] is True
        assert any("K8S-004" in c["name"] and c["passed"] for c in r_test.json()["checks"])

        # Stage 4: Honest NOT CONFIGURED check when GITHUB_TOKEN is missing before creating PR
        os.environ["GITHUB_TOKEN"] = ""
        get_settings.cache_clear()
        try:
            r_noconf = await client.post(f"/api/v1/containers/workspace/findings/{fid}/create-pr", headers=headers)
            assert r_noconf.status_code == 503
        finally:
            os.environ["GITHUB_TOKEN"] = "ghp_test_token_value_123456789"
            get_settings.cache_clear()

    # Patch httpx.AsyncClient specifically inside container_remediation_agent for GitHub PR REST API calls
    import httpx

    orig_get = httpx.AsyncClient.get
    orig_post = httpx.AsyncClient.post
    orig_put = httpx.AsyncClient.put

    async def _gh_get(self, url, *args, **kwargs):
        if "api.github.com" in str(url):
            class _R:
                def __init__(self, code, data):
                    self.status_code = code
                    self._d = data
                    self.text = json.dumps(data)
                def json(self):
                    return self._d
            if "/git/ref/heads/" in str(url):
                return _R(200, {"object": {"sha": "abc123base"}})
            if "/contents/" in str(url):
                return _R(200, {"sha": "file123sha"})
            return _R(200, {})
        return await orig_get(self, url, *args, **kwargs)

    async def _gh_post(self, url, *args, **kwargs):
        if "api.github.com" in str(url):
            class _R:
                def __init__(self, code, data):
                    self.status_code = code
                    self._d = data
                    self.text = json.dumps(data)
                def json(self):
                    return self._d
            if "/git/refs" in str(url):
                return _R(201, {"ref": "refs/heads/fix"})
            if "/pulls" in str(url):
                return _R(201, {"id": 9001, "number": 42, "html_url": "https://github.com/acme/web-service/pull/42"})
            return _R(200, {})
        return await orig_post(self, url, *args, **kwargs)

    async def _gh_put(self, url, *args, **kwargs):
        if "api.github.com" in str(url):
            class _R:
                def __init__(self, code, data):
                    self.status_code = code
                    self._d = data
                    self.text = json.dumps(data)
                def json(self):
                    return self._d
            if "/contents/" in str(url):
                return _R(200, {"commit": {"sha": "commit789"}})
            if "/merge" in str(url):
                return _R(200, {"merged": True, "sha": "merge789"})
            return _R(200, {})
        return await orig_put(self, url, *args, **kwargs)

    with patch.object(httpx.AsyncClient, "get", _gh_get), patch.object(httpx.AsyncClient, "post", _gh_post), patch.object(httpx.AsyncClient, "put", _gh_put):
        async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as client:
            r_pr = await client.post(f"/api/v1/containers/workspace/findings/{fid}/create-pr", headers=headers)
            assert r_pr.status_code == 200
            assert r_pr.json()["pr_number"] == 42
            assert r_pr.json()["status"] == "pr"

            r_merge = await client.post(f"/api/v1/containers/workspace/findings/{fid}/merge-pr", headers=headers)
            assert r_merge.status_code == 200
            assert r_merge.json()["pr_merged"] is True

            # Stage 5: Rebuild & deterministic rescan confirms 0 K8S-004 findings remaining -> status = verified
            r_rescan = await client.post(f"/api/v1/containers/workspace/findings/{fid}/rescan", headers=headers)
            assert r_rescan.status_code == 200
            assert r_rescan.json()["status"] == "verified"
            assert r_rescan.json()["rescan_result"]["clean"] is True
