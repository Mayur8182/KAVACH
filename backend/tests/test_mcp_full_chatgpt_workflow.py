"""
End-to-End Tests for Full ChatGPT / Kavach MCP Capabilities & Bug Fixes:
1. GitHubRepository.repo_name backward compatibility & get_github_repository metadata lookup
2. Source-grounded diff synthesis (zero placeholders) for all 5 critical classes:
   command injection, hardcoded AWS creds, hardcoded secrets, privileged K8s, SQL injection
3. Original Kavach Dashboard report generation & export (PDF, CSV, JSON) + signed dl_token HTTP download
4. Member invitations (invite_member, list_members) & update_project
5. Human-confirmed approval decisions (decide_approval)
6. Live dashboard screenshot capture (capture_dashboard_screenshot) returning real PNG + MCP image block
"""

from __future__ import annotations

import base64
import hashlib
import json
import secrets
import shutil
import sys
import threading
import uuid
from http.server import BaseHTTPRequestHandler, HTTPServer
from pathlib import Path
from typing import Dict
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
from app.engines.remediation.validator import PatchValidator  # noqa: E402
from app.main import app  # noqa: E402
from app.models.base import Base  # noqa: E402
from app.models.github import GitHubRepository  # noqa: E402
from app.models.invitation import OrganizationMember  # noqa: E402
from app.models.organization import Organization, Workspace  # noqa: E402
from app.models.project import Project  # noqa: E402
from app.models.scan import ScannerExecution, SecurityFinding, SecurityScan  # noqa: E402
from app.models.user import User  # noqa: E402
from app.services.gemini_service import GeminiRemediationService  # noqa: E402


def _pkce_pair():
    verifier = base64.urlsafe_b64encode(secrets.token_bytes(32)).decode("ascii").rstrip("=")
    challenge = base64.urlsafe_b64encode(hashlib.sha256(verifier.encode("ascii")).digest()).decode("ascii").rstrip("=")
    return verifier, challenge


@pytest_asyncio.fixture(scope="module")
async def _full_schema_template(tmp_path_factory):
    template_db = tmp_path_factory.mktemp("kavach_mcp_full_schema") / "template.db"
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
async def mcp_env(tmp_path: Path, _full_schema_template: Path):
    db_file = tmp_path / "mcp_full_test.db"
    shutil.copyfile(_full_schema_template, db_file)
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


async def _seed_rentalhub(session_factory) -> Dict[str, str]:
    async with session_factory() as db:
        user = User(
            id=uuid.uuid4(),
            email="mayur@kavachsecurity.me",
            password_hash="oauth_managed",
            name="Mayur",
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
            name="Rental Org",
            slug="rental-org",
            owner_id=user.id,
            owner_name=user.name,
            owner_email=user.email,
            status="ACTIVE",
        )
        db.add(org)
        await db.flush()

        db.add(
            OrganizationMember(
                id=uuid.uuid4(),
                organization_id=org.id,
                user_id=user.id,
                role="admin",
                is_active=True,
            )
        )

        ws = Workspace(
            id=uuid.uuid4(),
            organization_id=org.id,
            owner_id=user.id,
            workspace_type="ORGANIZATION",
            name="Rental Workspace",
            slug="rental-ws",
            status="ACTIVE",
        )
        db.add(ws)
        await db.flush()

        proj = Project(
            id=uuid.uuid4(),
            owner_id=user.id,
            organization_id=org.id,
            workspace_id=ws.id,
            name="Rental",
            repository_url="https://github.com/Mayur8182/RentalHub",
            environment="production",
            application_type="web_service",
            default_branch="main",
        )
        db.add(proj)
        await db.flush()

        gh_repo = GitHubRepository(
            id=uuid.uuid4(),
            project_id=proj.id,
            workspace_id=ws.id,
            github_repository_id=777001,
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
        db.add(gh_repo)
        await db.flush()

        scan = SecurityScan(
            id=uuid.uuid4(),
            project_id=proj.id,
            target_path="Mayur8182/RentalHub",
            target_reference="Mayur8182/RentalHub",
            status="COMPLETED",
            finding_count=1,
        )
        db.add(scan)
        await db.flush()

        exec_row = ScannerExecution(
            id=uuid.uuid4(),
            scan_id=scan.id,
            scanner_name="semgrep",
            scanner_type="SAST",
            status="COMPLETED",
        )
        db.add(exec_row)
        await db.flush()

        f1 = SecurityFinding(
            id=uuid.uuid4(),
            scan_id=scan.id,
            scanner_execution_id=exec_row.id,
            project_id=proj.id,
            repository_id=gh_repo.id,
            scanner_name="semgrep",
            rule_id="python.lang.security.audit.subprocess-shell-true",
            title="Command injection via shell=True",
            description="Untrusted command passed to subprocess.run(..., shell=True) enables command injection.",
            fingerprint="rentalhub-cmd-001",
            severity="CRITICAL",
            status="open",
            category="SAST",
            repository="Mayur8182/RentalHub",
            branch="main",
            file_path="sast_taxonomy.py",
            line_number=4,
            line_start=4,
            snippet="subprocess.run(cmd, shell=True)",
        )
        db.add(f1)
        user.default_workspace_id = ws.id
        user.default_project_id = proj.id
        db.add(user)
        await db.commit()

        return {
            "user_id": str(user.id),
            "project_id": str(proj.id),
            "repo_id": str(gh_repo.id),
            "scan_id": str(scan.id),
            "finding_id": str(f1.id),
            "user_jwt": create_access_token(subject=str(user.id)),
        }


async def _issue_mcp_token(client: httpx.AsyncClient, user_jwt: str) -> str:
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
            "scope": (
                "projects:read projects:write scans:read scans:run findings:read "
                "remediation:propose remediation:apply offline_access openid"
            ),
            "state": "full_state",
            "resource": "https://mcp.kavachsecurity.me/mcp",
        },
        headers={"Authorization": f"Bearer {user_jwt}"},
        follow_redirects=False,
    )
    tx_token = parse_qs(urlparse(auth_res.headers["location"]).query)["tx"][0]
    approve_res = await client.post(
        "/oauth/consent/approve",
        json={"tx": tx_token},
        headers={"Authorization": f"Bearer {user_jwt}"},
    )
    code = parse_qs(urlparse(approve_res.json()["redirect_to"]).query)["code"][0]
    tok_res = await client.post(
        "/oauth/token",
        data={
            "grant_type": "authorization_code",
            "code": code,
            "redirect_uri": redirect_uri,
            "client_id": "chatgpt-mcp-connector",
            "code_verifier": verifier,
            "resource": "https://mcp.kavachsecurity.me/mcp",
        },
    )
    assert tok_res.status_code == 200, tok_res.text
    return tok_res.json()["access_token"]


async def _rpc(client: httpx.AsyncClient, token: str, method: str, params: dict, req_id: int = 1):
    res = await client.post(
        "/mcp",
        json={"jsonrpc": "2.0", "id": req_id, "method": method, "params": params},
        headers={"Authorization": f"Bearer {token}"},
    )
    assert res.status_code == 200, res.text
    return res.json()


@pytest.mark.asyncio
async def test_repo_name_property_and_github_metadata(mcp_env):
    client, factory, _ = mcp_env
    seeded = await _seed_rentalhub(factory)
    async with factory() as db:
        repo = await db.get(GitHubRepository, uuid.UUID(seeded["repo_id"]))
        assert repo is not None
        assert repo.repo_name == "RentalHub"

    token = await _issue_mcp_token(client, seeded["user_jwt"])
    res = await _rpc(
        client,
        token,
        "tools/call",
        {"name": "get_github_repository", "arguments": {"project_id": seeded["project_id"]}},
    )
    sc = res["result"]["structuredContent"]
    assert sc["status"] == "SUCCESS"
    assert sc["data"]["repo_name"] == "RentalHub"
    assert sc["data"]["full_name"] == "Mayur8182/RentalHub"


@pytest.mark.asyncio
async def test_grounded_remediation_for_all_five_critical_classes():
    svc = GeminiRemediationService(api_key=None)
    cases = [
        {
            "finding": {"rule_id": "CMD-001", "title": "Command injection", "file_path": "sast_taxonomy.py", "line_number": 3},
            "source": "import subprocess\ndef run(cmd):\n    return subprocess.run(cmd, shell=True)\n",
            "expect_any": ["shell=False", "shlex.split"],
        },
        {
            "finding": {"rule_id": "SEC-AWS-01", "title": "Hardcoded AWS credentials", "file_path": "attack_simulator.py", "line_number": 2},
            "source": "def client():\n    aws_access_key_id = 'AKIAIOSFODNN7EXAMPLE'\n    return aws_access_key_id\n",
            "expect_any": ["os.getenv", "os.environ"],
        },
        {
            "finding": {"rule_id": "SEC-001", "title": "Hardcoded secrets", "file_path": "local_audit_service.py", "line_number": 2},
            "source": "import os\nJWT_SECRET = os.getenv('JWT_SECRET', 'supersecretdefaultvalue')\n",
            "expect_any": ['""', "''", "os.getenv('JWT_SECRET')"],
        },
        {
            "finding": {"rule_id": "K8S-PRIV-01", "title": "Privileged Kubernetes execution", "file_path": "run_manager.py", "line_number": 2},
            "source": "def pod_spec():\n    return {'privileged': True}\n",
            "expect_any": ["'privileged': False", '"privileged": False'],
        },
        {
            "finding": {"rule_id": "SQLI-001", "title": "SQL injection", "file_path": "gemini_service.py", "line_number": 2},
            "source": "def lookup(cursor, user_id):\n    cursor.execute(f\"SELECT * FROM users WHERE id = {user_id}\")\n",
            "expect_any": ["%s", "?", ":user_id"],
        },
    ]

    for case in cases:
        # Test deterministic grounded synthesizer directly as well as full analyze_and_remediate pipeline
        det = svc._generate_deterministic_remediation(case["finding"], file_content=case["source"])
        assert det["is_fixable"] is True, f"Deterministic fix failed for {case['finding']['file_path']}: {det}"
        ok_det_fmt, det_fmt_msg = PatchValidator.validate_diff_format(det["patch"])
        assert ok_det_fmt, det_fmt_msg
        det_applied, det_patched, det_apply_msg = PatchValidator.apply_diff_to_text(case["source"], det["patch"])
        assert det_applied, det_apply_msg
        assert any(sub in det_patched for sub in case["expect_any"]), f"Unexpected patched text: {det_patched}"
        det_syn_ok, det_syn_msg = PatchValidator.validate_syntax_for_file(case["finding"]["file_path"], det_patched)
        assert det_syn_ok, det_syn_msg

        res = await svc.analyze_and_remediate(case["finding"], file_content=case["source"])
        assert res["is_fixable"] is True, f"Failed for {case['finding']['file_path']}: {res}"
        ok_fmt, fmt_msg = PatchValidator.validate_diff_format(res["patch"])
        assert ok_fmt, fmt_msg
        applied_ok, patched_text, apply_msg = PatchValidator.apply_diff_to_text(case["source"], res["patch"])
        assert applied_ok, apply_msg
        syn_ok, syn_msg = PatchValidator.validate_syntax_for_file(case["finding"]["file_path"], patched_text)
        assert syn_ok, syn_msg


@pytest.mark.asyncio
async def test_original_kavach_reports_members_project_update_and_approvals(mcp_env):
    client, factory, _ = mcp_env
    seeded = await _seed_rentalhub(factory)
    token = await _issue_mcp_token(client, seeded["user_jwt"])

    # 1. Generate & download original Kavach reports in PDF, CSV, JSON
    gen_res = await _rpc(
        client,
        token,
        "tools/call",
        {
            "name": "generate_report",
            "arguments": {"project_id": seeded["project_id"], "report_id": "KAV-RPT-01", "format": "PDF"},
        },
        req_id=2,
    )
    gen_sc = gen_res["result"]["structuredContent"]
    assert gen_sc["status"] == "SUCCESS"
    report_uuid = gen_sc["data"]["report_uuid"]
    assert gen_sc["data"]["total_findings"] >= 1
    dl_url = gen_sc["data"]["download_url"]
    assert "dl_token=" in dl_url

    # Direct signed HTTP download of exact original PDF
    dl_path = urlparse(dl_url).path + "?" + urlparse(dl_url).query
    pdf_http = await client.get(dl_path)
    assert pdf_http.status_code == 200, pdf_http.text
    assert pdf_http.headers["content-type"].startswith("application/pdf")
    assert pdf_http.content.startswith(b"%PDF")

    # Download CSV and JSON via MCP tool
    csv_res = await _rpc(
        client,
        token,
        "tools/call",
        {"name": "download_report", "arguments": {"report_uuid": report_uuid, "format": "CSV"}},
        req_id=3,
    )
    csv_sc = csv_res["result"]["structuredContent"]
    assert csv_sc["status"] == "SUCCESS"
    assert "Command injection via shell=True" in csv_sc["data"]["content"]

    json_res = await _rpc(
        client,
        token,
        "tools/call",
        {"name": "download_report", "arguments": {"report_uuid": report_uuid, "format": "JSON"}},
        req_id=4,
    )
    json_sc = json_res["result"]["structuredContent"]
    assert json_sc["status"] == "SUCCESS"
    parsed_json = json.loads(json_sc["data"]["content"])
    assert parsed_json["provenance"]["canonical_payload_hash"]

    # 2. Invite member & list members
    inv_res = await _rpc(
        client,
        token,
        "tools/call",
        {"name": "invite_member", "arguments": {"email": "secops@rentalhub.dev", "role": "admin"}},
        req_id=5,
    )
    inv_sc = inv_res["result"]["structuredContent"]
    assert inv_sc["status"] == "SUCCESS"
    assert inv_sc["data"]["role"] == "admin"
    assert "token=" in inv_sc["data"]["invite_url"]

    mem_res = await _rpc(client, token, "tools/call", {"name": "list_members", "arguments": {}}, req_id=6)
    mem_sc = mem_res["result"]["structuredContent"]
    assert mem_sc["status"] == "SUCCESS"
    assert any(i["email"] == "secops@rentalhub.dev" for i in mem_sc["data"]["invitations"])

    # 3. Update project
    upd_res = await _rpc(
        client,
        token,
        "tools/call",
        {"name": "update_project", "arguments": {"description": "RentalHub API & Remediation"}},
        req_id=7,
    )
    assert upd_res["result"]["structuredContent"]["status"] == "SUCCESS"

    # 4. Human-confirmed approval workflow via decide_approval
    branch_gate = await _rpc(
        client,
        token,
        "tools/call",
        {"name": "create_branch", "arguments": {"branch_name": "security/rentalhub-remediation"}},
        req_id=8,
    )
    gate_sc = branch_gate["result"]["structuredContent"]
    assert gate_sc["status"] == "REQUIRES_APPROVAL"
    ap_id = gate_sc["approval_id"]

    # Must block without confirm_human_decision=true
    no_confirm = await _rpc(
        client,
        token,
        "tools/call",
        {"name": "decide_approval", "arguments": {"approval_id": ap_id, "decision": "APPROVED", "confirm_human_decision": False}},
        req_id=9,
    )
    assert no_confirm["result"]["isError"] is True

    # Succeeds with confirm_human_decision=true
    yes_confirm = await _rpc(
        client,
        token,
        "tools/call",
        {"name": "decide_approval", "arguments": {"approval_id": ap_id, "decision": "APPROVED", "confirm_human_decision": True}},
        req_id=10,
    )
    dec_sc = yes_confirm["result"]["structuredContent"]
    assert dec_sc["status"] == "SUCCESS"
    assert dec_sc["data"]["status"] == "APPROVED"


@pytest.mark.asyncio
async def test_dashboard_screenshot_capture_real_playwright_and_honest_failure(mcp_env):
    client, factory, _ = mcp_env
    seeded = await _seed_rentalhub(factory)
    token = await _issue_mcp_token(client, seeded["user_jwt"])

    # 1. Honest failure when target frontend is unreachable
    fail_res = await _rpc(
        client,
        token,
        "tools/call",
        {
            "name": "capture_dashboard_screenshot",
            "arguments": {"view": "code", "frontend_url": "http://127.0.0.1:59999"},
        },
        req_id=20,
    )
    assert fail_res["result"]["isError"] is True
    assert fail_res["result"]["structuredContent"]["status"] == "FAILED"

    # 2. Real Playwright capture against live local HTTP server
    class _DashHandler(BaseHTTPRequestHandler):
        def do_GET(self):
            html = (
                "<!doctype html><html><body style='background:#F8FAFC;font-family:sans-serif;padding:24px'>"
                "<h1>Kavach Code Security — RentalHub</h1>"
                "<p>Command injection via shell=True (CRITICAL)</p>"
                "<div id='tok'></div>"
                "<script>document.getElementById('tok').textContent = localStorage.getItem('seculayer_auth_token') ? 'AUTH_OK' : 'NO_AUTH';</script>"
                "</body></html>"
            ).encode("utf-8")
            self.send_response(200)
            self.send_header("Content-Type", "text/html; charset=utf-8")
            self.send_header("Content-Length", str(len(html)))
            self.end_headers()
            self.wfile.write(html)

        def log_message(self, format, *args):
            return

    server = HTTPServer(("127.0.0.1", 0), _DashHandler)
    port = server.server_address[1]
    thread = threading.Thread(target=server.serve_forever, daemon=True)
    thread.start()
    try:
        ok_res = await _rpc(
            client,
            token,
            "tools/call",
            {
                "name": "capture_dashboard_screenshot",
                "arguments": {"view": "code", "frontend_url": f"http://127.0.0.1:{port}"},
            },
            req_id=21,
        )
        content_list = ok_res["result"]["content"]
        assert any(c.get("type") == "image" and c.get("mimeType") == "image/png" for c in content_list)
        sc = ok_res["result"]["structuredContent"]
        assert sc["status"] == "SUCCESS"
        assert sc["data"]["telemetry"]["latest_scan"]["status"] == "COMPLETED"
        shot_url = sc["data"]["screenshot_url"]
        shot_path = urlparse(shot_url).path + "?" + urlparse(shot_url).query
        png_http = await client.get(shot_path)
        assert png_http.status_code == 200
        assert png_http.content.startswith(b"\x89PNG")
    finally:
        server.shutdown()
        server.server_close()

