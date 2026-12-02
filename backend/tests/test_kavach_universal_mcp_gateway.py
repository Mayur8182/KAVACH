"""
End-to-end integration test suite for KAVACH — Universal Security Intelligence & Execution Gateway.

Tests the complete 3-layer Universal MCP architecture with real PostgreSQL/SQLite persistence,
real OAuth 2.1 + PKCE + RS256 JWKS tokens, real scanner engines, real OPA/Rego policy checks,
real cryptographic HITL approval gates, all 15 Security Domains, all 20 Specialist Security Agents,
and all 14 Composable Universal MCP Tools (`kavach.security.*`) + official FastMCP SDK server.
"""

from __future__ import annotations

import base64
import hashlib
import json
import os
import secrets
import tempfile
import uuid
from typing import Any, Dict, Tuple
from urllib.parse import parse_qs, urlparse

import httpx
import pytest
import pytest_asyncio
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker, create_async_engine

from app.core.database import get_session_factory, set_session_factory
from app.core.security import create_access_token, hash_password
from app.main import app
from app.mcp.server import create_mcp_server
from app.models.base import Base
from app.models.invitation import OrganizationMember
from app.models.organization import Organization, Workspace
from app.models.project import Project
from app.models.scan import ScannerExecution, SecurityFinding, SecurityScan
from app.models.user import User


def _pkce_pair() -> Tuple[str, str]:
    verifier = secrets.token_urlsafe(48)
    digest = hashlib.sha256(verifier.encode("ascii")).digest()
    challenge = base64.urlsafe_b64encode(digest).decode("ascii").rstrip("=")
    return verifier, challenge


@pytest_asyncio.fixture(scope="module")
async def universal_env():
    prev_factory = get_session_factory()
    fd, db_path = tempfile.mkstemp(prefix="kavach_universal_test_", suffix=".db")
    os.close(fd)

    test_engine = create_async_engine(
        f"sqlite+aiosqlite:///{db_path.replace(chr(92), '/')}",
        connect_args={"check_same_thread": False, "timeout": 30.0},
    )
    async with test_engine.begin() as conn:
        await conn.run_sync(Base.metadata.create_all)

    TestSessionLocal = async_sessionmaker(
        bind=test_engine,
        class_=AsyncSession,
        expire_on_commit=False,
        autoflush=False,
    )
    set_session_factory(TestSessionLocal)

    async with TestSessionLocal() as db:
        alice = User(
            id=uuid.uuid4(),
            email="alice.universal@kavach.test",
            password_hash=hash_password("KavachUniversalPass!1"),
            name="Alice Universal",
            is_active=True,
            is_superuser=False,
        )
        bob = User(
            id=uuid.uuid4(),
            email="bob.reviewer@kavach.test",
            password_hash=hash_password("KavachUniversalPass!2"),
            name="Bob Security Approver",
            is_active=True,
            is_superuser=False,
        )
        charlie = User(
            id=uuid.uuid4(),
            email="charlie.viewer@kavach.test",
            password_hash=hash_password("KavachUniversalPass!3"),
            name="Charlie Viewer",
            is_active=True,
            is_superuser=False,
        )
        db.add_all([alice, bob, charlie])
        await db.flush()

        org = Organization(
            id=uuid.uuid4(),
            name="Kavach Universal Corp",
            slug=f"kavach-univ-{uuid.uuid4().hex[:6]}",
            owner_id=alice.id,
        )
        db.add(org)
        await db.flush()

        db.add_all([
            OrganizationMember(organization_id=org.id, user_id=alice.id, role="owner", is_active=True),
            OrganizationMember(organization_id=org.id, user_id=bob.id, role="admin", is_active=True),
            OrganizationMember(organization_id=org.id, user_id=charlie.id, role="viewer", is_active=True),
        ])

        ws = Workspace(
            id=uuid.uuid4(),
            organization_id=org.id,
            owner_id=alice.id,
            workspace_type="ORGANIZATION",
            name="Primary Security Workspace",
            slug=f"ws-{uuid.uuid4().hex[:6]}",
        )
        db.add(ws)
        await db.flush()

        project = Project(
            id=uuid.uuid4(),
            owner_id=alice.id,
            workspace_id=ws.id,
            organization_id=org.id,
            name="Kavach Gateway Test Target",
            description="Multi-service API + AI agent test application",
            primary_language="Python",
            framework="FastAPI",
        )
        db.add(project)
        await db.flush()

        scan = SecurityScan(
            id=uuid.uuid4(),
            project_id=project.id,
            target_type="LOCAL_DIRECTORY",
            target_path=".",
            status="COMPLETED",
            requested_by=alice.email,
            scanner_count=1,
            finding_count=1,
        )
        db.add(scan)
        await db.flush()

        execution = ScannerExecution(
            id=uuid.uuid4(),
            scan_id=scan.id,
            scanner_name="seculayer-builtin",
            scanner_type="SAST",
            status="COMPLETED",
            finding_count=1,
        )
        db.add(execution)
        await db.flush()

        finding = SecurityFinding(
            id=uuid.uuid4(),
            scan_id=scan.id,
            scanner_execution_id=execution.id,
            scanner_name="seculayer-builtin",
            rule_id="PY-SQLI-001",
            title="Unsanitized SQL concatenation in user lookup",
            description="Dynamic SQL query constructed via string concatenation enables SQL injection.",
            severity="HIGH",
            file_path="app/users.py",
            line_number=2,
            line_start=2,
            line_end=2,
            snippet='cursor.execute("SELECT * FROM users WHERE id=" + user_id)',
            fingerprint=f"fp-{uuid.uuid4().hex[:12]}",
            category="SAST",
            status="open",
            project_id=project.id,
            organization_id=org.id,
        )
        db.add(finding)
        await db.commit()

    alice_app_jwt = create_access_token(subject=str(alice.id))
    bob_app_jwt = create_access_token(subject=str(bob.id))
    charlie_app_jwt = create_access_token(subject=str(charlie.id))

    async with httpx.AsyncClient(
        transport=httpx.ASGITransport(app=app),
        base_url="http://localhost:8000",
        follow_redirects=False,
    ) as client:
        # Obtain real OAuth 2.1 + PKCE token for Alice (MCP client: Claude)
        reg = await client.post(
            "/oauth/register",
            json={
                "client_name": "claude-universal-test",
                "redirect_uris": ["http://127.0.0.1:19876/callback"],
                "grant_types": ["authorization_code", "refresh_token"],
                "response_types": ["code"],
                "token_endpoint_auth_method": "none",
            },
        )
        assert reg.status_code == 201, reg.text
        client_id = reg.json()["client_id"]
        verifier, challenge = _pkce_pair()
        auth_resp = await client.get(
            "/oauth/authorize",
            params={
                "response_type": "code",
                "client_id": client_id,
                "redirect_uri": "http://127.0.0.1:19876/callback",
                "code_challenge": challenge,
                "code_challenge_method": "S256",
                "scope": "projects:read projects:write scans:read scans:run findings:read remediation:propose remediation:apply",
                "state": "univ-state-1",
                "resource": "http://localhost:8000/mcp",
            },
            headers={"Authorization": f"Bearer {alice_app_jwt}"},
        )
        assert auth_resp.status_code == 302, auth_resp.text
        tx = parse_qs(urlparse(auth_resp.headers["location"]).query)["tx"][0]

        approve_resp = await client.post(
            "/oauth/consent/approve",
            json={
                "tx": tx,
                "workspace_id": str(ws.id),
                "project_id": str(project.id),
            },
            headers={"Authorization": f"Bearer {alice_app_jwt}"},
        )
        assert approve_resp.status_code == 200, approve_resp.text
        auth_code = parse_qs(urlparse(approve_resp.json()["redirect_to"]).query)["code"][0]

        tok_resp = await client.post(
            "/oauth/token",
            data={
                "grant_type": "authorization_code",
                "code": auth_code,
                "redirect_uri": "http://127.0.0.1:19876/callback",
                "client_id": client_id,
                "code_verifier": verifier,
                "resource": "http://localhost:8000/mcp",
            },
        )
        assert tok_resp.status_code == 200, tok_resp.text
        mcp_bearer = tok_resp.json()["access_token"]

        yield {
            "client": client,
            "mcp_bearer": mcp_bearer,
            "alice_app_jwt": alice_app_jwt,
            "bob_app_jwt": bob_app_jwt,
            "charlie_app_jwt": charlie_app_jwt,
            "alice": alice,
            "bob": bob,
            "charlie": charlie,
            "org": org,
            "workspace": ws,
            "project": project,
            "finding": finding,
            "session_factory": TestSessionLocal,
        }

    set_session_factory(prev_factory)
    await test_engine.dispose()
    try:
        os.unlink(db_path)
    except OSError:
        pass


async def _mcp_rpc(
    client: httpx.AsyncClient,
    token: str,
    method: str,
    params: Dict[str, Any] | None = None,
    session_id: str | None = None,
) -> Tuple[int, Dict[str, Any], httpx.Headers]:
    headers = {
        "Authorization": f"Bearer {token}",
        "Content-Type": "application/json",
    }
    if session_id:
        headers["Mcp-Session-Id"] = session_id
    resp = await client.post(
        "/mcp",
        headers=headers,
        json={
            "jsonrpc": "2.0",
            "id": uuid.uuid4().hex[:8],
            "method": method,
            "params": params or {},
        },
    )
    return resp.status_code, resp.json(), resp.headers


async def _call_tool(
    env: Dict[str, Any],
    tool_name: str,
    arguments: Dict[str, Any],
    session_id: str | None = None,
) -> Dict[str, Any]:
    code, body, _ = await _mcp_rpc(
        env["client"],
        env["mcp_bearer"],
        "tools/call",
        {"name": tool_name, "arguments": arguments},
        session_id=session_id,
    )
    assert code == 200, f"Unexpected HTTP {code} calling {tool_name}: {body}"
    assert "result" in body, f"JSON-RPC error calling {tool_name}: {body}"
    result = body["result"]
    if "structuredContent" in result and isinstance(result["structuredContent"], dict):
        return result["structuredContent"]
    text = result["content"][0]["text"]
    return json.loads(text)


@pytest.mark.asyncio
async def test_01_official_fastmcp_and_gateway_discovery(universal_env):
    server = create_mcp_server()
    sdk_tools = await server.list_tools()
    sdk_names = {t.name for t in sdk_tools}
    assert len(sdk_names) >= 35
    expected_universal = {
        "kavach.security.assess",
        "kavach.security.investigate",
        "kavach.security.remediate",
        "kavach.security.exposure",
        "kavach.security.attack_paths",
        "kavach.security.intelligence",
        "kavach.security.compliance",
        "kavach.security.agent_audit",
        "kavach.security.mcp_audit",
        "kavach.security.runtime",
        "kavach.security.incidents",
        "kavach.security.evidence",
        "kavach.security.execute",
        "kavach.security.jobs",
    }
    assert expected_universal.issubset(sdk_names)

    client: httpx.AsyncClient = universal_env["client"]
    status_resp = await client.get("/api/v1/mcp/status")
    assert status_resp.status_code == 200
    st = status_resp.json()
    assert st["universal_tools_count"] == 14
    assert st["security_domains_count"] == 15
    assert st["specialist_agents_count"] == 20
    assert st["architecture_layers"] == 3
    assert st["registered_tools_count"] >= 47

    man_resp = await client.get("/api/v1/mcp/manifest")
    assert man_resp.status_code == 200
    assert man_resp.json()["server"]["security_domains_count"] == 15

    # Initialize + tools/list + task-filtered dynamic tools/list + new resources + new prompts
    code, init_body, hdrs = await _mcp_rpc(client, universal_env["mcp_bearer"], "initialize", {"clientInfo": {"name": "claude"}})
    assert code == 200
    mcp_sid = hdrs.get("Mcp-Session-Id")
    universal_env["mcp_session_id"] = mcp_sid
    assert "15 Security Domains" in init_body["result"]["serverInfo"]["description"]

    code, list_body, _ = await _mcp_rpc(client, universal_env["mcp_bearer"], "tools/list", {}, session_id=mcp_sid)
    assert code == 200
    listed = {t["name"]: t for t in list_body["result"]["tools"]}
    assert expected_universal.issubset(set(listed.keys()))
    assert listed["kavach.security.assess"]["annotations"]["readOnlyHint"] is True
    assert listed["kavach.security.remediate"]["annotations"]["destructiveHint"] is True

    # Dynamic tool discovery inside tools/list
    code, dyn_body, _ = await _mcp_rpc(
        client,
        universal_env["mcp_bearer"],
        "tools/list",
        {"task": "audit mcp tool poisoning", "include_legacy": False},
        session_id=mcp_sid,
    )
    assert code == 200
    dyn_names = [t["name"] for t in dyn_body["result"]["tools"]]
    assert "kavach.security.mcp_audit" in dyn_names

    # Resources & Prompts
    code, domains_res, _ = await _mcp_rpc(client, universal_env["mcp_bearer"], "resources/read", {"uri": "kavach://security/domains"}, session_id=mcp_sid)
    assert code == 200
    dom_json = json.loads(domains_res["result"]["contents"][0]["text"])
    assert dom_json["total_domains"] == 15

    code, agents_res, _ = await _mcp_rpc(client, universal_env["mcp_bearer"], "resources/read", {"uri": "kavach://agents/specialists"}, session_id=mcp_sid)
    assert code == 200
    agents_json = json.loads(agents_res["result"]["contents"][0]["text"])
    assert agents_json["total"] == 20

    pid = str(universal_env["project"].id)
    for tpl_uri in [f"kavach://project/{pid}/graph", f"kavach://project/{pid}/memory", f"kavach://project/{pid}/compliance"]:
        c, rbody, _ = await _mcp_rpc(client, universal_env["mcp_bearer"], "resources/read", {"uri": tpl_uri}, session_id=mcp_sid)
        assert c == 200, f"Failed resource {tpl_uri}: {rbody}"

    for prompt_name in ["universal_security_assessment", "autonomous_incident_investigation", "ai_and_mcp_security_audit"]:
        c, pbody, _ = await _mcp_rpc(
            client,
            universal_env["mcp_bearer"],
            "prompts/get",
            {"name": prompt_name, "arguments": {"project_id": pid}},
            session_id=mcp_sid,
        )
        assert c == 200 and pbody["result"]["messages"]


@pytest.mark.asyncio
async def test_02_assess_all_15_domains_engines_context_and_evidence(universal_env):
    sid = universal_env.get("mcp_session_id")
    pid = str(universal_env["project"].id)

    engines = await _call_tool(universal_env, "kavach.security.assess", {"operation": "engines"}, session_id=sid)
    assert engines["status"] == "SUCCESS"
    assert len(engines["data"]["engines"]) >= 7

    disc = await _call_tool(
        universal_env,
        "kavach.security.assess",
        {"operation": "discover_tools", "task": "kubernetes cloud iam posture"},
        session_id=sid,
    )
    assert disc["status"] == "SUCCESS"
    assert disc["data"]["tools"]

    ctx = await _call_tool(universal_env, "kavach.security.assess", {"operation": "context", "project_id": pid}, session_id=sid)
    assert ctx["status"] == "SUCCESS"
    assert ctx["data"]["project"]["id"] == pid

    full = await _call_tool(universal_env, "kavach.security.assess", {"operation": "full", "project_id": pid}, session_id=sid)
    assert full["status"] == "SUCCESS"
    domains = full["data"]["domain_results"]
    assert len(domains) == 15
    assert str(full["data"]["provenance"]["artifact_hash"]).startswith("sha256:")
    # Verify honest cloud reporting (not connected -> explicit status, no fake AWS accounts)
    assert domains["02_CLOUD_INFRASTRUCTURE"]["metrics"]["connected_providers"] == []

    # Evidence tool operations
    prov = await _call_tool(universal_env, "kavach.security.evidence", {"operation": "provenance", "project_id": pid}, session_id=sid)
    assert prov["status"] == "SUCCESS" and str(prov["data"]["provenance"]["artifact_hash"]).startswith("sha256:")

    assmts = await _call_tool(universal_env, "kavach.security.evidence", {"operation": "assessments", "project_id": pid}, session_id=sid)
    assert assmts["status"] == "SUCCESS" and len(assmts["data"]["assessments"]) >= 1

    sbom = await _call_tool(universal_env, "kavach.security.evidence", {"operation": "sbom", "project_id": pid}, session_id=sid)
    assert sbom["status"] == "SUCCESS"


@pytest.mark.asyncio
async def test_03_investigate_remediate_hitl_and_tamper_protection(universal_env):
    sid = universal_env.get("mcp_session_id")
    pid = str(universal_env["project"].id)
    fid = str(universal_env["finding"].id)

    # 1. Cross-agent autonomous investigation
    inv = await _call_tool(
        universal_env,
        "kavach.security.investigate",
        {"operation": "finding", "project_id": pid, "finding_id": fid},
        session_id=sid,
    )
    assert inv["status"] == "SUCCESS"
    collab_agents = [a["agent"] for a in inv["data"]["collaboration"]["agents_executed"]]
    assert "investigation_agent" in collab_agents

    # 2. Propose diff (safe)
    prop = await _call_tool(
        universal_env,
        "kavach.security.remediate",
        {
            "operation": "propose",
            "project_id": pid,
            "finding_id": fid,
            "file_content": 'def get_user(cursor, user_id):\n    cursor.execute("SELECT * FROM users WHERE id=" + user_id)\n',
        },
        session_id=sid,
    )
    assert prop["status"] in {"SUCCESS", "PROPOSED", "NOT_FIXABLE"}
    assert prop["data"]["finding_id"] == fid

    # 3. Verify clean parameterized patch via real scanner
    ver = await _call_tool(
        universal_env,
        "kavach.security.remediate",
        {
            "operation": "verify",
            "project_id": pid,
            "finding_id": fid,
            "file_path": "app/users.py",
            "rule_id": "PY-SQLI-001",
            "original_content": 'cursor.execute("SELECT * FROM users WHERE id=" + user_id)\n',
            "patched_content": 'cursor.execute("SELECT * FROM users WHERE id = %s", (user_id,))\n',
        },
        session_id=sid,
    )
    assert ver["status"] in {"SUCCESS", "VERIFIED"}

    # 4. Write operation (apply) blocked without HITL approval
    apply_args = {
        "operation": "apply",
        "project_id": pid,
        "finding_id": fid,
        "file_path": "app/users.py",
        "branch": "security/ai-remediation",
        "patched_content": 'cursor.execute("SELECT * FROM users WHERE id = %s", (user_id,))\n',
    }
    gated = await _call_tool(universal_env, "kavach.security.remediate", apply_args, session_id=sid)
    assert gated["status"] == "REQUIRES_APPROVAL"
    approval_id = gated["approval_id"]
    assert approval_id

    # 5. Viewer role blocked from approving (RBAC 403)
    client: httpx.AsyncClient = universal_env["client"]
    viewer_dec = await client.post(
        f"/api/v1/mcp/approvals/{approval_id}/decide",
        json={"decision": "APPROVED", "notes": "Viewer should not approve"},
        headers={"Authorization": f"Bearer {universal_env['charlie_app_jwt']}"},
    )
    assert viewer_dec.status_code == 403

    # 6. Bob (org admin) approves
    bob_dec = await client.post(
        f"/api/v1/mcp/approvals/{approval_id}/decide",
        json={"decision": "APPROVED", "notes": "Verified SQL parameterization"},
        headers={"Authorization": f"Bearer {universal_env['bob_app_jwt']}"},
    )
    assert bob_dec.status_code == 200, bob_dec.text
    assert bob_dec.json()["status"] == "APPROVED"

    # 7. Argument tampering blocked cryptographically (benign arg delta past threat engine)
    tampered = dict(apply_args)
    tampered["approval_id"] = approval_id
    tampered["patched_content"] = 'cursor.execute("SELECT * FROM users WHERE email = %s", (user_id,))\n'
    tamper_res = await _call_tool(universal_env, "kavach.security.remediate", tampered, session_id=sid)
    assert tamper_res["status"] == "DENIED"
    assert tamper_res["error_code"] == "MCP_APPROVAL_INVALID"
    assert "argument_match=False" in tamper_res["message"]

    # 8. Remediation history & continuous memory
    hist = await _call_tool(universal_env, "kavach.security.remediate", {"operation": "history", "project_id": pid}, session_id=sid)
    assert hist["status"] == "SUCCESS"


@pytest.mark.asyncio
async def test_04_exposure_attack_paths_intel_compliance(universal_env):
    sid = universal_env.get("mcp_session_id")
    pid = str(universal_env["project"].id)

    for op in ["summary", "vulnerabilities", "secrets", "data_dspm", "supply_chain"]:
        res = await _call_tool(universal_env, "kavach.security.exposure", {"operation": op, "project_id": pid}, session_id=sid)
        assert res["status"] == "SUCCESS", f"exposure({op}) failed: {res}"

    dns_tls = await _call_tool(
        universal_env,
        "kavach.security.exposure",
        {"operation": "dns_tls", "project_id": pid, "target": "http://localhost:8000"},
        session_id=sid,
    )
    assert dns_tls["status"] == "SUCCESS"
    assert dns_tls["data"]["probe"]["host"] == "localhost"

    for op in ["discover", "graph", "identity_paths"]:
        res = await _call_tool(universal_env, "kavach.security.attack_paths", {"operation": op, "project_id": pid}, session_id=sid)
        assert res["status"] == "SUCCESS", f"attack_paths({op}) failed: {res}"

    sim_gate = await _call_tool(
        universal_env,
        "kavach.security.attack_paths",
        {"operation": "simulate", "project_id": pid, "target_url": "http://localhost:8000"},
        session_id=sid,
    )
    assert sim_gate["status"] == "REQUIRES_APPROVAL"

    for op in ["overview", "cve_kev_epss", "mitre_attack", "threat_actors", "malware"]:
        res = await _call_tool(universal_env, "kavach.security.intelligence", {"operation": op, "project_id": pid, "query": "CWE-89"}, session_id=sid)
        assert res["status"] == "SUCCESS", f"intelligence({op}) failed: {res}"

    comp = await _call_tool(
        universal_env,
        "kavach.security.compliance",
        {"operation": "frameworks", "project_id": pid, "framework": "ALL"},
        session_id=sid,
    )
    assert comp["status"] == "SUCCESS"
    assert len(comp["data"]["frameworks"]) == 7

    opa_allow = await _call_tool(
        universal_env,
        "kavach.security.compliance",
        {
            "operation": "opa_evaluate",
            "project_id": pid,
            "rego_policy": 'package kavach.authz\ndefault allow = false\nallow if {\n  input.role == "security_admin"\n}',
            "input_payload": {"role": "security_admin"},
        },
        session_id=sid,
    )
    assert opa_allow["status"] == "SUCCESS" and opa_allow["data"]["rego_evaluation"]["decision"] == "ALLOW"

    opa_deny = await _call_tool(
        universal_env,
        "kavach.security.compliance",
        {
            "operation": "opa_evaluate",
            "project_id": pid,
            "rego_policy": 'package kavach.authz\ndefault allow = false\nallow if {\n  input.role == "security_admin"\n}',
            "input_payload": {"role": "guest"},
        },
        session_id=sid,
    )
    assert opa_deny["status"] == "SUCCESS" and opa_deny["data"]["rego_evaluation"]["decision"] == "DENY"


@pytest.mark.asyncio
async def test_05_agents_mcp_audit_runtime_incidents_execute_jobs_and_suite(universal_env):
    sid = universal_env.get("mcp_session_id")
    pid = str(universal_env["project"].id)

    # All 20 specialist agents
    spec = await _call_tool(universal_env, "kavach.security.agent_audit", {"operation": "list_specialists", "project_id": pid}, session_id=sid)
    assert spec["status"] == "SUCCESS"
    assert spec["data"]["total_specialists"] == 20
    by_key = {s["key"]: s for s in spec["data"]["specialists"]}
    assert "mcp_security_agent" in by_key

    insp = await _call_tool(
        universal_env,
        "kavach.security.agent_audit",
        {"operation": "inspect_agent", "project_id": pid, "agent_key": "sast_agent"},
        session_id=sid,
    )
    assert insp["status"] == "SUCCESS"
    assert insp["data"]["definition"]["timeout_seconds"] > 0

    for op in ["audit_agents", "delegation_chains", "anomalies"]:
        res = await _call_tool(universal_env, "kavach.security.agent_audit", {"operation": op, "project_id": pid}, session_id=sid)
        assert res["status"] == "SUCCESS"

    # MCP Audit + 6-vector red team
    mcp_scan = await _call_tool(universal_env, "kavach.security.mcp_audit", {"operation": "scan_tools", "project_id": pid}, session_id=sid)
    assert mcp_scan["status"] == "SUCCESS" and mcp_scan["data"]["scanned_count"] >= 47

    rt = await _call_tool(universal_env, "kavach.security.mcp_audit", {"operation": "red_team_simulate", "project_id": pid}, session_id=sid)
    assert rt["status"] == "SUCCESS" and rt["data"]["blocked_count"] == 6 and rt["data"]["total_tests"] == 6

    # Runtime & DLP: Layer 2 Gateway blocks exposed secrets on REQUEST; dlp_inspect scans benign/PII payloads
    dlp_blocked = await _call_tool(
        universal_env,
        "kavach.security.runtime",
        {
            "operation": "dlp_inspect",
            "project_id": pid,
            "payload": {"fake_aws_example": "AKIAIOSFODNN7EXAMPLE"},
            "stage": "RESPONSE",
            "redact": True,
        },
        session_id=sid,
    )
    assert dlp_blocked["status"] == "DENIED" and dlp_blocked["error_code"] == "MCP_DLP_BLOCKED"

    dlp = await _call_tool(
        universal_env,
        "kavach.security.runtime",
        {
            "operation": "dlp_inspect",
            "project_id": pid,
            "payload": {"contact": "alice@kavach.test", "note": "public compliance report"},
            "stage": "RESPONSE",
            "redact": True,
        },
        session_id=sid,
    )
    assert dlp["status"] == "SUCCESS"

    for op in ["overview", "mcp_events", "dlp_events", "container_runtime", "enforcement_rules", "otel_evidence"]:
        res = await _call_tool(universal_env, "kavach.security.runtime", {"operation": op, "project_id": pid}, session_id=sid)
        assert res["status"] == "SUCCESS"

    # Incidents
    for op in ["list_incidents", "list_alerts", "list_cases", "containment_status"]:
        res = await _call_tool(universal_env, "kavach.security.incidents", {"operation": op, "project_id": pid}, session_id=sid)
        assert res["status"] == "SUCCESS"

    # Collaborative Specialist Agent Workflow + Quarantine HITL Gate
    collab = await _call_tool(
        universal_env,
        "kavach.security.execute",
        {
            "operation": "run_collaborative_workflow",
            "project_id": pid,
            "agents": ["sast_agent", "ai_security_agent", "compliance_agent"],
        },
        session_id=sid,
    )
    assert collab["status"] == "SUCCESS"
    assert len(collab["data"]["executions"]) == 3
    assert all(e["status"] == "COMPLETED" for e in collab["data"]["executions"])

    logs_after = await _call_tool(universal_env, "kavach.security.agent_audit", {"operation": "execution_logs", "project_id": pid}, session_id=sid)
    assert len(logs_after["data"]["logs"]) >= 3

    quarantine_gate = await _call_tool(
        universal_env,
        "kavach.security.execute",
        {"operation": "quarantine_target", "project_id": pid, "target_id": "rogue-mcp-container", "target_type": "CONTAINER", "reason": "Exfiltration attempt"},
        session_id=sid,
    )
    assert quarantine_gate["status"] == "REQUIRES_APPROVAL"

    # Real Async Job Queue lifecycle (QUEUED -> status -> CANCELLED)
    enq = await _call_tool(
        universal_env,
        "kavach.security.jobs",
        {"operation": "enqueue", "project_id": pid, "task_type": "UNIVERSAL_SECURITY_SCAN", "payload": {"domains": ["01"]}},
        session_id=sid,
    )
    assert enq["status"] == "SUCCESS"
    job_id = enq["data"]["id"]

    jst = await _call_tool(universal_env, "kavach.security.jobs", {"operation": "status", "task_id": job_id}, session_id=sid)
    assert jst["data"]["status"] in {"QUEUED", "RUNNING", "COMPLETED", "FAILED", "CANCELLED"}

    jcancel = await _call_tool(universal_env, "kavach.security.jobs", {"operation": "cancel", "task_id": job_id}, session_id=sid)
    assert jcancel["status"] == "SUCCESS"
    jst2 = await _call_tool(universal_env, "kavach.security.jobs", {"operation": "status", "task_id": job_id}, session_id=sid)
    assert jst2["data"]["status"] == "CANCELLED"

    # Suite REST Endpoints
    client: httpx.AsyncClient = universal_env["client"]
    auth_hdr = {"Authorization": f"Bearer {universal_env['alice_app_jwt']}"}

    d_resp = await client.get("/api/v1/mcp/suite/domains", headers=auth_hdr)
    assert d_resp.status_code == 200 and d_resp.json()["total_domains"] == 15

    a_resp = await client.get("/api/v1/mcp/suite/agents", params={"project_id": pid}, headers=auth_hdr)
    assert a_resp.status_code == 200 and a_resp.json()["total_agents"] == 20

    arun = await client.post(
        "/api/v1/mcp/suite/agents/mcp_security_agent/run",
        json={"project_id": pid},
        headers=auth_hdr,
    )
    assert arun.status_code == 200 and arun.json()["status"] == "COMPLETED"

    mem_resp = await client.get("/api/v1/mcp/suite/memory", params={"project_id": pid}, headers=auth_hdr)
    assert mem_resp.status_code == 200 and mem_resp.json()["total"] >= 1

    dt_resp = await client.post(
        "/api/v1/mcp/suite/discover-tools",
        json={"task": "secrets and supply chain", "include_legacy": True},
        headers=auth_hdr,
    )
    assert dt_resp.status_code == 200 and dt_resp.json()["total_matched"] >= 1

