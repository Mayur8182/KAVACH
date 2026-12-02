"""
End-to-End Integration Tests for Kavach MCP P0 / P1 / P2 Aikido-Parity Developer Workflow & Enterprise Controls.

Tests real HTTP JSON-RPC `/mcp` requests (OAuth 2.1 + PKCE authenticated) against FastAPI + SQLAlchemy +
real `BuiltinSecurityScanner` (`seculayer-builtin`) + real `ManifestScanner` + real `git` CLI repositories:

- P0-1: `scan_file_paths` (scan -> fix -> rescan loop proving cache bypass & clean pass)
- P0-2: `scan_unsaved_code` (command injection, SQL f-string injection, K8s privileged container -> clean fix)
- P0-3: `scan_dependencies` (CVE findings, license risk detection, upgrade recommendations)
- P0-4 & P0-5: `review_git_changes` (uncommitted, staged, untracked, branch_diff) + `get_review_status`
- P0-6 & P0-7: `list_project_findings` (branch, labels, SLA status, asset_type filters) + `get_finding_detail`
  (`severity_score`, `score_reasons`, `reproduction_steps`, `root_cause`, `sla`, `history`)
- P0-8..13: `ignore_finding`, `unignore_finding`, `snooze_finding`, `unsnooze_finding`, `adjust_finding_severity`, `get_finding_history`
- P1: `ide_sync_security_rules` (`cursor`) & `pr_security_gate` (`BLOCK` on new diff vulnerabilities)
- P2: `mcp_login_status` & `mcp_enterprise_manage` (`permissions_dashboard`, `set_product_permission`,
  `set_tool_quota`, `get_quotas`, `sla_set_policy`, `sla_get_policy`, `usage_analytics`, `execution_history`)
"""

from __future__ import annotations

import base64
import hashlib
import secrets
import shutil
import subprocess
import sys
import uuid
from datetime import datetime, timedelta, timezone
from pathlib import Path
from typing import Any, Dict, Tuple
from urllib.parse import parse_qs, urlparse

import httpx
import pytest
import pytest_asyncio
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker, create_async_engine

BACKEND_ROOT = Path(__file__).resolve().parents[1]
if str(BACKEND_ROOT) not in sys.path:
    sys.path.insert(0, str(BACKEND_ROOT))

from app.core.database import set_session_factory  # noqa: E402
from app.core.jwks import ensure_signing_keys_loaded  # noqa: E402
from app.core.security import create_access_token  # noqa: E402
from app.main import app  # noqa: E402
from app.models.base import Base  # noqa: E402
from app.models.github import GitHubRepository  # noqa: E402
from app.models.invitation import OrganizationMember  # noqa: E402
from app.models.organization import Organization, Workspace  # noqa: E402
from app.models.project import Project  # noqa: E402
from app.models.scan import ScannerExecution, SecurityFinding, SecurityScan  # noqa: E402
from app.models.user import User  # noqa: E402


def _pkce_pair() -> Tuple[str, str]:
    verifier = base64.urlsafe_b64encode(secrets.token_bytes(32)).decode("ascii").rstrip("=")
    challenge = base64.urlsafe_b64encode(hashlib.sha256(verifier.encode("ascii")).digest()).decode("ascii").rstrip("=")
    return verifier, challenge


@pytest_asyncio.fixture(scope="module")
async def _aikido_schema_template(tmp_path_factory):
    template_db = tmp_path_factory.mktemp("kavach_aikido_schema") / "template.db"
    engine = create_async_engine(
        f"sqlite+aiosqlite:///{template_db.as_posix()}",
        echo=False,
        connect_args={"check_same_thread": False},
    )
    async with engine.begin() as conn:
        await conn.run_sync(Base.metadata.create_all)
    factory = async_sessionmaker(bind=engine, class_=AsyncSession, expire_on_commit=False, autoflush=False)
    async with factory() as db:
        await ensure_signing_keys_loaded(db)
    await engine.dispose()
    return template_db


@pytest_asyncio.fixture()
async def aikido_env(tmp_path: Path, _aikido_schema_template: Path):
    db_file = tmp_path / "mcp_aikido_test.db"
    shutil.copyfile(_aikido_schema_template, db_file)
    engine = create_async_engine(
        f"sqlite+aiosqlite:///{db_file.as_posix()}",
        echo=False,
        connect_args={"check_same_thread": False},
    )
    factory = async_sessionmaker(bind=engine, class_=AsyncSession, expire_on_commit=False, autoflush=False)
    set_session_factory(factory)
    try:
        async with httpx.AsyncClient(
            transport=httpx.ASGITransport(app=app),
            base_url="https://mcp.kavachsecurity.me",
        ) as client:
            yield client, factory, tmp_path
    finally:
        set_session_factory(None)
        await engine.dispose()


async def _seed_project(session_factory) -> Dict[str, str]:
    async with session_factory() as db:
        user = User(
            id=uuid.uuid4(),
            email="devsecops@kavachsecurity.me",
            password_hash="oauth_managed",
            name="Kavach DevSecOps",
            is_active=True,
            is_superuser=False,
            is_verified=True,
            auth_provider="github",
            onboarding_completed=True,
        )
        db.add(user)
        await db.flush()

        org = Organization(
            id=uuid.uuid4(),
            name="Aikido Parity Org",
            slug=f"parity-org-{uuid.uuid4().hex[:6]}",
            owner_id=user.id,
            owner_name=user.name,
            owner_email=user.email,
            status="ACTIVE",
        )
        db.add(org)
        await db.flush()

        db.add(OrganizationMember(id=uuid.uuid4(), organization_id=org.id, user_id=user.id, role="owner", is_active=True))

        ws = Workspace(
            id=uuid.uuid4(),
            organization_id=org.id,
            owner_id=user.id,
            workspace_type="ORGANIZATION",
            name="AppSec Workspace",
            slug=f"appsec-ws-{uuid.uuid4().hex[:6]}",
            status="ACTIVE",
        )
        db.add(ws)
        await db.flush()

        proj = Project(
            id=uuid.uuid4(),
            owner_id=user.id,
            organization_id=org.id,
            workspace_id=ws.id,
            name="RentalHub",
            repository_url="https://github.com/Mayur8182/RentalHub",
            environment="production",
            application_type="web_service",
            default_branch="main",
        )
        db.add(proj)
        await db.flush()

        repo = GitHubRepository(
            id=uuid.uuid4(),
            project_id=proj.id,
            workspace_id=ws.id,
            github_repository_id=999001,
            owner="Mayur8182",
            name="RentalHub",
            full_name="Mayur8182/RentalHub",
            default_branch="main",
            private=False,
            html_url="https://github.com/Mayur8182/RentalHub",
            clone_url="https://github.com/Mayur8182/RentalHub.git",
            visibility="public",
            archived=False,
        )
        db.add(repo)

        scan = SecurityScan(
            id=uuid.uuid4(),
            project_id=proj.id,
            target_path="Mayur8182/RentalHub",
            target_reference="Mayur8182/RentalHub",
            status="COMPLETED",
            finding_count=2,
        )
        db.add(scan)
        await db.flush()

        ex = ScannerExecution(
            id=uuid.uuid4(),
            scan_id=scan.id,
            scanner_name="seculayer-builtin",
            scanner_type="SAST",
            status="COMPLETED",
            finding_count=2,
        )
        db.add(ex)
        await db.flush()

        overdue_ts = datetime.now(timezone.utc) - timedelta(days=5)
        f_overdue = SecurityFinding(
            id=uuid.uuid4(),
            scan_id=scan.id,
            scanner_execution_id=ex.id,
            project_id=proj.id,
            repository_id=repo.id,
            repository="Mayur8182/RentalHub",
            branch="feature/checkout",
            scanner_name="seculayer-builtin",
            rule_id="SAST-001",
            title="SQL Injection Risk (f-string interpolation)",
            description="Dynamic query built from request parameter without parameterization.",
            fingerprint="fp-checkout-sqli",
            severity="CRITICAL",
            status="open",
            category="SAST",
            cwe_id="CWE-89",
            owasp_category="A03:2021-Injection",
            confidence="HIGH",
            file_path="app/checkout.py",
            line_number=18,
            snippet='cursor.execute(f"SELECT * FROM orders WHERE id = {order_id}")',
            remediation="Use parameterized query.",
            first_seen_at=overdue_ts,
            last_seen_at=overdue_ts,
            raw_metadata={"labels": ["payments", "p0-blocker"]},
        )
        f_cloud = SecurityFinding(
            id=uuid.uuid4(),
            scan_id=scan.id,
            scanner_execution_id=ex.id,
            project_id=proj.id,
            repository_id=repo.id,
            repository="Mayur8182/RentalHub",
            branch="main",
            scanner_name="seculayer-builtin",
            rule_id="K8S-001",
            title="Privileged Kubernetes Container",
            description="Container runs with securityContext.privileged = true",
            fingerprint="fp-main-k8s-priv",
            severity="MEDIUM",
            status="open",
            category="KUBERNETES",
            cwe_id="CWE-250",
            confidence="HIGH",
            file_path="deploy/k8s/deployment.yaml",
            line_number=24,
            snippet="privileged: true",
            remediation="Set privileged: false.",
            first_seen_at=datetime.now(timezone.utc),
            last_seen_at=datetime.now(timezone.utc),
            raw_metadata={"labels": ["infra"]},
        )
        db.add_all([f_overdue, f_cloud])

        user.default_workspace_id = ws.id
        user.default_project_id = proj.id
        db.add(user)
        await db.commit()

        return {
            "user_id": str(user.id),
            "org_id": str(org.id),
            "workspace_id": str(ws.id),
            "project_id": str(proj.id),
            "finding_overdue_id": str(f_overdue.id),
            "finding_cloud_id": str(f_cloud.id),
            "user_jwt": create_access_token(subject=str(user.id)),
        }


async def _issue_token(client: httpx.AsyncClient, user_jwt: str) -> str:
    verifier, challenge = _pkce_pair()
    redirect_uri = "https://chatgpt.com/connector_platform_oauth_redirect"
    auth_res = await client.get(
        "/oauth/authorize",
        params={
            "client_id": "chatgpt-mcp-connector",
            "redirect_uri": redirect_uri,
            "response_type": "code",
            "code_challenge": challenge,
            "code_challenge_method": "S256",
            "scope": "projects:read projects:write scans:read scans:run findings:read remediation:propose remediation:apply offline_access openid",
            "state": "aikido_parity_state",
            "resource": "https://mcp.kavachsecurity.me/mcp",
        },
        headers={"Authorization": f"Bearer {user_jwt}"},
        follow_redirects=False,
    )
    assert auth_res.status_code == 302
    tx = parse_qs(urlparse(auth_res.headers["location"]).query)["tx"][0]
    approve_res = await client.post("/oauth/consent/approve", json={"tx": tx}, headers={"Authorization": f"Bearer {user_jwt}"})
    assert approve_res.status_code == 200
    code = parse_qs(urlparse(approve_res.json()["redirect_to"]).query)["code"][0]
    tok_res = await client.post(
        "/oauth/token",
        data={
            "grant_type": "authorization_code",
            "code": code,
            "redirect_uri": redirect_uri,
            "client_id": "chatgpt-mcp-connector",
            "code_verifier": verifier,
        },
    )
    assert tok_res.status_code == 200
    return tok_res.json()["access_token"]


async def _init_mcp(client: httpx.AsyncClient, token: str) -> Dict[str, str]:
    init_res = await client.post(
        "/mcp",
        headers={"Authorization": f"Bearer {token}", "Accept": "application/json"},
        json={
            "jsonrpc": "2.0",
            "id": 1,
            "method": "initialize",
            "params": {
                "protocolVersion": "2025-03-26",
                "capabilities": {},
                "clientInfo": {"name": "pytest-aikido-parity", "version": "1.0"},
            },
        },
    )
    assert init_res.status_code == 200
    sid = init_res.headers.get("Mcp-Session-Id")
    headers = {"Authorization": f"Bearer {token}", "Accept": "application/json"}
    if sid:
        headers["Mcp-Session-Id"] = sid
    await client.post("/mcp", headers=headers, json={"jsonrpc": "2.0", "method": "notifications/initialized", "params": {}})
    return headers


async def _mcp_call(client: httpx.AsyncClient, headers: Dict[str, str], tool_name: str, arguments: Dict[str, Any], req_id: int = 10) -> Dict[str, Any]:
    res = await client.post(
        "/mcp",
        headers=headers,
        json={"jsonrpc": "2.0", "id": req_id, "method": "tools/call", "params": {"name": tool_name, "arguments": arguments}},
    )
    assert res.status_code == 200, res.text
    body = res.json()
    assert "result" in body, f"Unexpected JSON-RPC response for {tool_name}: {body}"
    return body["result"]["structuredContent"]


def _git(repo_dir: Path, *args: str) -> str:
    proc = subprocess.run(
        ["git", *args],
        cwd=str(repo_dir),
        capture_output=True,
        text=True,
        check=True,
    )
    return proc.stdout.strip()


@pytest.mark.asyncio
async def test_p0_scan_unsaved_code_and_file_paths_rescan_loop(aikido_env):
    client, factory, tmp_path = aikido_env
    seeded = await _seed_project(factory)
    token = await _issue_token(client, seeded["user_jwt"])
    headers = await _init_mcp(client, token)

    # 1. P0-2 scan_unsaved_code detects Command Injection + f-string SQLi
    vuln_py = (
        "import subprocess\n"
        "def run_user(cmd, user_id, cursor):\n"
        "    subprocess.run(cmd, shell=True)\n"
        "    cursor.execute(f\"SELECT * FROM accounts WHERE id = {user_id}\")\n"
    )
    res_unsaved = await _mcp_call(
        client,
        headers,
        "scan_unsaved_code",
        {
            "project_id": seeded["project_id"],
            "file_path": "handlers/orders.py",
            "content": vuln_py,
            "scanners": ["seculayer-builtin"],
        },
        req_id=101,
    )
    assert res_unsaved["status"] == "SUCCESS"
    assert res_unsaved["data"]["clean"] is False
    assert res_unsaved["data"]["total_findings"] >= 2
    rule_ids = {f["rule_id"] for f in res_unsaved["data"]["findings"]}
    assert "SAST-001" in rule_ids
    assert "SAST-006" in rule_ids

    # Re-scan fixed unsaved code -> clean!
    clean_py = (
        "import subprocess\n"
        "def run_user(cmd, user_id, cursor):\n"
        "    subprocess.run(['echo', str(cmd)], shell=False)\n"
        "    cursor.execute('SELECT * FROM accounts WHERE id = %s', (user_id,))\n"
    )
    res_unsaved_clean = await _mcp_call(
        client,
        headers,
        "scan_unsaved_code",
        {
            "project_id": seeded["project_id"],
            "file_path": "handlers/orders.py",
            "content": clean_py,
            "scanners": ["seculayer-builtin"],
        },
        req_id=102,
    )
    assert res_unsaved_clean["status"] == "SUCCESS"
    assert res_unsaved_clean["data"]["clean"] is True
    assert res_unsaved_clean["data"]["total_findings"] == 0

    # 2. P0-1 scan_file_paths on real workspace file -> fix -> rescan (verifies cache bypass!)
    ws_dir = tmp_path / "local_ws_repo"
    ws_dir.mkdir(parents=True, exist_ok=True)
    target_file = ws_dir / "service.py"
    target_file.write_text(vuln_py, encoding="utf-8")

    scan_vuln = await _mcp_call(
        client,
        headers,
        "scan_file_paths",
        {
            "project_id": seeded["project_id"],
            "workspace_path": str(ws_dir),
            "paths": ["service.py"],
            "scanners": ["seculayer-builtin"],
        },
        req_id=103,
    )
    assert scan_vuln["status"] == "SUCCESS"
    assert scan_vuln["data"]["clean"] is False
    assert scan_vuln["data"]["total_findings"] >= 2
    assert scan_vuln["data"]["scan_id"]

    # Fix file on disk immediately (well within 30s) and re-scan
    target_file.write_text(clean_py, encoding="utf-8")
    scan_fixed = await _mcp_call(
        client,
        headers,
        "scan_file_paths",
        {
            "project_id": seeded["project_id"],
            "workspace_path": str(ws_dir),
            "paths": ["service.py"],
            "scanners": ["seculayer-builtin"],
        },
        req_id=104,
    )
    assert scan_fixed["status"] == "SUCCESS"
    assert scan_fixed["data"]["clean"] is True
    assert scan_fixed["data"]["total_findings"] == 0


@pytest.mark.asyncio
async def test_p0_scan_dependencies_cve_and_license_risk(aikido_env):
    client, factory, tmp_path = aikido_env
    seeded = await _seed_project(factory)
    token = await _issue_token(client, seeded["user_jwt"])
    headers = await _init_mcp(client, token)

    ws_dir = tmp_path / "dep_repo"
    ws_dir.mkdir(parents=True, exist_ok=True)
    (ws_dir / "package.json").write_text(
        '{"name": "demo-app", "dependencies": {"jsonwebtoken": "8.5.1", "axios": "1.5.0", "express": "4.18.0"}}',
        encoding="utf-8",
    )
    (ws_dir / "package-lock.json").write_text(
        '{"name": "demo-app", "lockfileVersion": 3, "packages": {"": {"name": "demo-app"}, "node_modules/gpl-copyleft-lib": {"version": "1.2.0", "license": "GPL-3.0"}}}',
        encoding="utf-8",
    )

    res = await _mcp_call(
        client,
        headers,
        "scan_dependencies",
        {
            "project_id": seeded["project_id"],
            "workspace_path": str(ws_dir),
            "include_live_osv": False,
        },
        req_id=201,
    )
    assert res["status"] == "SUCCESS"
    data = res["data"]
    assert data["packages_analyzed"] >= 4
    assert data["vulnerabilities_count"] >= 3
    vulns = data["vulnerabilities"]
    pkg_names = {v["package"] for v in vulns}
    assert "jsonwebtoken" in pkg_names
    assert "axios" in pkg_names
    assert "express" in pkg_names
    assert any(v.get("recommended_version") == "9.0.0" for v in vulns if v["package"] == "jsonwebtoken")
    assert data["high_risk_licenses_count"] >= 1
    assert any(lr["license"] == "GPL-3.0" for lr in data["license_risks"])


@pytest.mark.asyncio
async def test_p0_git_deep_review_and_p1_pr_gate_and_ide_rules(aikido_env):
    client, factory, tmp_path = aikido_env
    seeded = await _seed_project(factory)
    token = await _issue_token(client, seeded["user_jwt"])
    headers = await _init_mcp(client, token)

    repo_dir = tmp_path / "git_review_repo"
    repo_dir.mkdir(parents=True, exist_ok=True)
    _git(repo_dir, "init", "-b", "main")
    _git(repo_dir, "config", "user.email", "dev@kavachsecurity.me")
    _git(repo_dir, "config", "user.name", "Kavach Dev")

    legacy_file = repo_dir / "legacy.py"
    legacy_file.write_text("def safe_base():\n    return 'ok'\n", encoding="utf-8")
    _git(repo_dir, "add", "legacy.py")
    _git(repo_dir, "commit", "-m", "initial clean commit")

    # Feature branch commit introducing a new finding
    _git(repo_dir, "checkout", "-b", "feature/api-endpoint")
    api_file = repo_dir / "api.py"
    api_file.write_text(
        "def query_user(cursor, user_id):\n"
        "    cursor.execute(f\"SELECT * FROM users WHERE id = {user_id}\")\n",
        encoding="utf-8",
    )
    _git(repo_dir, "add", "api.py")
    _git(repo_dir, "commit", "-m", "add api query endpoint")

    # Also create uncommitted modified tracked file + untracked file
    legacy_file.write_text(
        "import subprocess\ndef safe_base(cmd):\n    subprocess.run(cmd, shell=True)\n",
        encoding="utf-8",
    )
    untracked = repo_dir / "k8s_pod.yaml"
    untracked.write_text(
        "apiVersion: v1\nkind: Pod\nspec:\n  containers:\n  - name: app\n    securityContext:\n      privileged: true\n",
        encoding="utf-8",
    )

    # P0-4: review_git_changes mode='all'
    review_all = await _mcp_call(
        client,
        headers,
        "review_git_changes",
        {
            "project_id": seeded["project_id"],
            "workspace_path": str(repo_dir),
            "mode": "all",
            "base_branch": "main",
            "scanners": ["seculayer-builtin"],
        },
        req_id=301,
    )
    assert review_all["status"] == "SUCCESS"
    rdata = review_all["data"]
    assert rdata["files_scanned"] >= 3
    assert len(rdata["buckets"]["uncommitted"]) >= 1
    assert len(rdata["buckets"]["untracked"]) >= 1
    assert len(rdata["buckets"]["branch_diff"]) >= 1
    assert rdata["new_findings_count"] >= 2
    review_id = rdata["review_id"]

    # P0-5: get_review_status
    rstatus = await _mcp_call(
        client,
        headers,
        "get_review_status",
        {"project_id": seeded["project_id"], "review_id": review_id},
        req_id=302,
    )
    assert rstatus["status"] == "SUCCESS"
    assert rstatus["data"]["review_id"] == review_id
    assert rstatus["data"]["status"] == "COMPLETED"
    assert rstatus["data"]["finding_count"] == rdata["total_findings"]

    # P1: pr_security_gate evaluates branch diff and returns BLOCK verdict on new critical/high finding
    gate_block = await _mcp_call(
        client,
        headers,
        "pr_security_gate",
        {
            "project_id": seeded["project_id"],
            "workspace_path": str(repo_dir),
            "base_branch": "main",
            "mode": "branch_diff",
            "scanners": ["seculayer-builtin"],
        },
        req_id=303,
    )
    assert gate_block["status"] == "SUCCESS"
    assert gate_block["data"]["verdict"] == "BLOCK"
    assert gate_block["data"]["blocking_new_findings_count"] >= 1

    # P1: ide_sync_security_rules writes Cursor rule file enforcing scan -> fix -> rescan
    ide_res = await _mcp_call(
        client,
        headers,
        "ide_sync_security_rules",
        {
            "project_id": seeded["project_id"],
            "workspace_path": str(repo_dir),
            "ide": "cursor",
        },
        req_id=304,
    )
    assert ide_res["status"] == "SUCCESS"
    cursor_rule = repo_dir / ".cursor" / "rules" / "kavach-security.mdc"
    assert cursor_rule.exists()
    content = cursor_rule.read_text(encoding="utf-8")
    assert "scan_file_paths" in content
    assert "scan_unsaved_code" in content


@pytest.mark.asyncio
async def test_p0_filters_detail_triage_and_history(aikido_env):
    client, factory, _tmp_path = aikido_env
    seeded = await _seed_project(factory)
    token = await _issue_token(client, seeded["user_jwt"])
    headers = await _init_mcp(client, token)

    # Filter by branch, labels, sla_status='overdue'
    filtered = await _mcp_call(
        client,
        headers,
        "list_project_findings",
        {
            "project_id": seeded["project_id"],
            "branch": "feature/checkout",
            "labels": ["payments"],
            "sla_status": "overdue",
        },
        req_id=401,
    )
    assert filtered["status"] == "SUCCESS"
    assert len(filtered["data"]["findings"]) == 1
    assert filtered["data"]["findings"][0]["id"] == seeded["finding_overdue_id"]
    assert filtered["data"]["findings"][0]["sla"]["sla_status"] == "overdue"
    assert filtered["data"]["findings"][0]["severity_score"] >= 80

    # Filter by asset_type='cloud'
    cloud_only = await _mcp_call(
        client,
        headers,
        "list_project_findings",
        {"project_id": seeded["project_id"], "asset_type": "cloud"},
        req_id=402,
    )
    assert len(cloud_only["data"]["findings"]) == 1
    assert cloud_only["data"]["findings"][0]["id"] == seeded["finding_cloud_id"]

    # Rich get_finding_detail
    detail = await _mcp_call(
        client,
        headers,
        "get_finding_detail",
        {"project_id": seeded["project_id"], "finding_id": seeded["finding_overdue_id"]},
        req_id=403,
    )
    fdetail = detail["data"]
    assert fdetail["severity_score"] >= 80
    assert len(fdetail["score_reasons"]) >= 3
    assert isinstance(fdetail["reproduction_steps"], list) and len(fdetail["reproduction_steps"]) >= 2
    assert fdetail["root_cause"]
    assert fdetail["sla"]["sla_status"] == "overdue"

    fid = seeded["finding_cloud_id"]
    # Triage lifecycle: ignore -> unignore -> snooze -> unsnooze -> adjust_severity -> history
    ig = await _mcp_call(
        client,
        headers,
        "ignore_finding",
        {"project_id": seeded["project_id"], "finding_id": fid, "reason": "Mitigated by admission controller"},
        req_id=404,
    )
    assert ig["data"]["status"] == "ignored"

    unig = await _mcp_call(
        client,
        headers,
        "unignore_finding",
        {"project_id": seeded["project_id"], "finding_id": fid, "reason": "Admission controller temporarily disabled"},
        req_id=405,
    )
    assert unig["data"]["status"] == "open"

    snz = await _mcp_call(
        client,
        headers,
        "snooze_finding",
        {"project_id": seeded["project_id"], "finding_id": fid, "days": 14, "reason": "Scheduled in sprint 42"},
        req_id=406,
    )
    assert snz["data"]["status"] == "snoozed"
    assert snz["data"]["snooze_until"]

    unsnz = await _mcp_call(
        client,
        headers,
        "unsnooze_finding",
        {"project_id": seeded["project_id"], "finding_id": fid, "reason": "Fixing early"},
        req_id=407,
    )
    assert unsnz["data"]["status"] == "open"

    adj = await _mcp_call(
        client,
        headers,
        "adjust_finding_severity",
        {"project_id": seeded["project_id"], "finding_id": fid, "severity": "HIGH", "reason": "Exposed to tenant namespace"},
        req_id=408,
    )
    assert adj["data"]["new_severity"] == "HIGH"
    assert adj["data"]["severity_score"] >= 55

    hist = await _mcp_call(
        client,
        headers,
        "get_finding_history",
        {"project_id": seeded["project_id"], "finding_id": fid},
        req_id=409,
    )
    assert hist["status"] == "SUCCESS"
    events = [ev["event"] for ev in hist["data"]["triage_history"]]
    for expected in ("IGNORED", "UNIGNORED", "SNOOZED", "UNSNOOZED", "SEVERITY_ADJUSTED"):
        assert expected in events
    assert len(hist["data"]["audit_events"]) >= 5


@pytest.mark.asyncio
async def test_p2_mcp_login_status_and_enterprise_governance(aikido_env):
    client, factory, _tmp_path = aikido_env
    seeded = await _seed_project(factory)
    token = await _issue_token(client, seeded["user_jwt"])
    headers = await _init_mcp(client, token)

    # P2: mcp_login_status
    login = await _mcp_call(
        client,
        headers,
        "mcp_login_status",
        {"force_reauth": True},
        req_id=501,
    )
    assert login["status"] == "SUCCESS"
    assert login["data"]["authenticated"] is True
    assert login["data"]["user"]["email"] == "devsecops@kavachsecurity.me"
    assert "mcp_reauth=true" in login["data"]["oauth_login_url"]

    # P2: mcp_enterprise_manage SLA policy + quotas + product permissions + dashboard + analytics
    sla_set = await _mcp_call(
        client,
        headers,
        "mcp_enterprise_manage",
        {"project_id": seeded["project_id"], "action": "sla_set_policy", "critical": 2, "high": 10},
        req_id=502,
    )
    assert sla_set["status"] == "SUCCESS"
    assert sla_set["data"]["sla_days_by_severity"]["CRITICAL"] == 2

    quota_set = await _mcp_call(
        client,
        headers,
        "mcp_enterprise_manage",
        {"project_id": seeded["project_id"], "action": "set_tool_quota", "daily_limit": 2000, "per_minute_limit": 60},
        req_id=503,
    )
    assert quota_set["status"] == "SUCCESS"
    assert quota_set["data"]["rules"]["daily_tool_calls_limit"] == 2000

    perm_set = await _mcp_call(
        client,
        headers,
        "mcp_enterprise_manage",
        {"project_id": seeded["project_id"], "action": "set_product_permission", "product": "code_security", "enabled_roles": ["OWNER", "DEVELOPER"]},
        req_id=504,
    )
    assert perm_set["status"] == "SUCCESS"
    assert "DEVELOPER" in perm_set["data"]["enabled_roles"]

    dash = await _mcp_call(
        client,
        headers,
        "mcp_enterprise_manage",
        {"project_id": seeded["project_id"], "action": "permissions_dashboard"},
        req_id=505,
    )
    assert dash["status"] == "SUCCESS"
    assert dash["data"]["product_permissions"]["code_security"]["enabled_roles"] == ["OWNER", "DEVELOPER"]

    sla_get = await _mcp_call(
        client,
        headers,
        "mcp_enterprise_manage",
        {"project_id": seeded["project_id"], "action": "sla_get_policy"},
        req_id=506,
    )
    assert sla_get["status"] == "SUCCESS"
    assert sla_get["data"]["sla_days_by_severity"]["CRITICAL"] == 2

    quotas_get = await _mcp_call(
        client,
        headers,
        "mcp_enterprise_manage",
        {"project_id": seeded["project_id"], "action": "get_quotas"},
        req_id=507,
    )
    assert quotas_get["status"] == "SUCCESS"
    assert quotas_get["data"]["quotas"]["daily_tool_calls_limit"] == 2000

    analytics = await _mcp_call(
        client,
        headers,
        "mcp_enterprise_manage",
        {"project_id": seeded["project_id"], "action": "usage_analytics"},
        req_id=508,
    )
    assert analytics["status"] == "SUCCESS"
    assert analytics["data"]["total_calls_sampled"] >= 1

    hist = await _mcp_call(
        client,
        headers,
        "mcp_enterprise_manage",
        {"project_id": seeded["project_id"], "action": "execution_history"},
        req_id=509,
    )
    assert hist["status"] == "SUCCESS"
    assert len(hist["data"]["events"]) >= 1
