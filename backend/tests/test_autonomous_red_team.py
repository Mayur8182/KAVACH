import asyncio
import uuid
from datetime import datetime, timezone

import pytest
import pytest_asyncio
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker, create_async_engine

import app.models  # noqa: F401  # ensure lazy attack models registered
import app.models.soc_models  # noqa: F401  # registers soc_alerts FK referenced by threat_matches
from app.attack.models import (
    AssessmentScope,
    AttackFindingRecord,
    AttackPentest,
    MergeApprovalPolicy,
    PentestAgentTask,
    PentestToolExecution,
    RemediationPullRequest,
)
from app.engines.pentest.agent_registry import agent_registry
from app.engines.pentest.contracts import (
    AgentHealthStatus,
    AgentMessageContract,
    AgentMessageType,
    AgentTaskContract,
    MergePolicyMode,
    ToolExecutionStatus,
)
from app.engines.dast.engine import DASTEngine
from app.engines.pentest.merge_policy import evaluate_merge_eligibility
from app.engines.pentest.message_bus import agent_message_bus, shared_assessment_memory
from app.engines.pentest.orchestrator import compute_finding_fingerprint, pentest_orchestrator
from app.engines.pentest.run_context import PentestRunContext
from app.engines.pentest.scope_gateway import (
    ScopeEnforcementGateway,
    clear_local_revocation,
    emergency_stop_assessment,
    ensure_assessment_scope,
)
from app.engines.pentest.tool_adapters import tool_adapter_registry
from app.integrations.gitlab.client import GitLabClient, GitLabConfigError
from app.models.base import Base
from app.models.organization import Organization
from app.models.project import Project
from app.models.user import User


@pytest_asyncio.fixture
async def db_session():
    engine = create_async_engine("sqlite+aiosqlite:///:memory:", future=True)
    async with engine.begin() as conn:
        await conn.run_sync(Base.metadata.create_all)

    factory = async_sessionmaker(engine, expire_on_commit=False, class_=AsyncSession)
    async with factory() as session:
        user = User(
            id=uuid.uuid4(),
            email="secops@kavach.test",
            password_hash="hashed-test-password",
            name="SecOps Test",
            is_active=True,
        )
        org = Organization(id=uuid.uuid4(), name="Kavach Test Org", slug="kavach-test-org")
        session.add_all([user, org])
        await session.flush()

        proj = Project(
            id=uuid.uuid4(),
            name="Test Target App",
            owner_id=user.id,
            organization_id=org.id,
        )
        session.add(proj)
        await session.flush()

        pentest = AttackPentest(
            id=uuid.uuid4(),
            project_id=proj.id,
            name="Scope & Orchestration Suite",
            environment="staging",
            categories=["web", "api"],
            testing_approach="black_box",
            target_kind="domain",
            target_value="https://target.kavach.local",
            non_destructive_only=True,
            rate_limit_rps=25,
            excluded_assets=["/api/billing/", "/internal/drain"],
            lease_id=f"lease-{uuid.uuid4().hex[:8]}",
            request_budget_max=5,
            max_delegation_depth=3,
        )
        session.add(pentest)
        await session.commit()
        yield session, proj, pentest

    clear_local_revocation(str(pentest.id))
    await engine.dispose()


@pytest.mark.asyncio
async def test_scope_gateway_allow_block_budget_and_emergency_stop(db_session):
    db, proj, pentest = db_session
    scope_row = await ensure_assessment_scope(db, pentest, authorized_by="secops@kavach.test")
    await db.commit()

    gw = ScopeEnforcementGateway.from_models(pentest, scope_row, target_verified=True)

    # 1. In-scope GET allowed
    ok = gw.evaluate_http_request("GET", "https://target.kavach.local/api/v1/users")
    assert ok.allowed is True
    assert ok.decision == "ALLOW"
    assert ok.remaining_budget == 4

    # 2. Out-of-bounds host blocked
    oob = gw.evaluate_http_request("GET", "https://evil-unrelated.example.com/")
    assert oob.allowed is False
    assert oob.rule_id == "SCOPE-HOST-OUT-OF-BOUNDS"

    # 3. Cloud metadata endpoint blocked
    meta = gw.evaluate_http_request("GET", "http://169.254.169.254/latest/meta-data/")
    assert meta.allowed is False

    # 4. Excluded path blocked
    excl = gw.evaluate_http_request("GET", "https://target.kavach.local/api/billing/charge")
    assert excl.allowed is False
    assert excl.rule_id == "SCOPE-EXCLUDED-PATH"

    # 5. Non-destructive rule blocks DELETE when non_destructive_only=True
    dest = gw.evaluate_http_request("DELETE", "https://target.kavach.local/api/v1/users/1")
    assert dest.allowed is False
    assert dest.rule_id in {"SCOPE-METHOD-DENIED", "SCOPE-NON-DESTRUCTIVE"}

    # 6. Tool delegation depth guard
    depth_blk = gw.evaluate_tool_invocation(
        "nuclei", "https://target.kavach.local", is_network_tool=True, delegation_depth=99
    )
    assert depth_blk.allowed is False
    assert depth_blk.rule_id == "SCOPE-DELEGATION-DEPTH-EXCEEDED"

    # 7. Exhaust remaining budget (max=5, 1 used -> 4 more allowed, 6th blocked)
    for _ in range(4):
        assert gw.evaluate_http_request("GET", "https://target.kavach.local/healthz").allowed is True
    exhausted = gw.evaluate_http_request("GET", "https://target.kavach.local/healthz")
    assert exhausted.allowed is False
    assert exhausted.rule_id == "SCOPE-BUDGET-EXCEEDED"

    # 8. Emergency stop revokes scope, cancels tasks, and blocks any further request
    task_row = PentestAgentTask(
        pentest_id=pentest.id,
        project_id=proj.id,
        task_id="task-active-1",
        assessment_id=str(pentest.id),
        trace_id="trace-1",
        agent_id="sql_injection_agent",
        task_type="SPECIALIST_WEB",
        title="SQLi check",
        status="RUNNING",
    )
    db.add(task_row)
    await db.commit()

    stopped = await emergency_stop_assessment(
        db, pentest_id=pentest.id, actor_id="secops@kavach.test", reason="Incident containment"
    )
    assert stopped is not None
    assert stopped.emergency_stopped is True
    assert stopped.status == "CANCELLED"

    await db.refresh(scope_row)
    await db.refresh(task_row)
    assert scope_row.revoked is True
    assert task_row.status == "CANCELLED"

    post_stop = gw.evaluate_http_request("GET", "https://target.kavach.local/")
    assert post_stop.allowed is False
    assert post_stop.rule_id == "SCOPE-EMERGENCY-STOP"


@pytest.mark.asyncio
async def test_message_bus_shared_memory_and_registry(db_session):
    db, _, pentest = db_session
    lock = asyncio.Lock()

    msg = AgentMessageContract(
        assessment_id=str(pentest.id),
        task_id="task-recon-1",
        parent_task_id=None,
        from_agent="recon_agent",
        to_agent="attack_planner_agent",
        message_type=AgentMessageType.HYPOTHESIS_SHARED,
        priority=85,
        evidence_refs=["ev-001"],
        scope_policy_id="scope-1234",
        payload={"endpoint": "/graphql", "reason": "GraphQL introspection detected"},
    )
    await agent_message_bus.publish(msg, db=db, db_lock=lock)
    msgs = await agent_message_bus.consume(str(pentest.id), to_agent="attack_planner_agent", db=db)
    assert len(msgs) == 1
    assert msgs[0].from_agent == "recon_agent"
    assert msgs[0].payload["endpoint"] == "/graphql"
    assert msgs[0].scope_policy_id == "scope-1234"

    ver1 = await shared_assessment_memory.set(
        pentest.id, "surface/endpoints", {"count": 12}, written_by_agent="recon_agent", db=db, db_lock=lock
    )
    ver2 = await shared_assessment_memory.set(
        pentest.id, "surface/endpoints", {"count": 15}, written_by_agent="recon_agent", db=db, db_lock=lock
    )
    assert ver1 == 1
    assert ver2 == 2
    mem = await shared_assessment_memory.get(pentest.id, "surface/endpoints", db=db)
    assert mem == {"count": 15}

    # Verify AgentRegistry registers all 36+ specialized logical agents
    all_specs = agent_registry.all_specs()
    assert len(all_specs) >= 36
    assert agent_registry.get("pentest_orchestrator") is not None
    assert agent_registry.get("sql_injection_agent") is not None
    assert agent_registry.get("mcp_security_agent") is not None
    assert agent_registry.get("exploit_validation_agent") is not None
    assert await agent_registry.get_health("nonexistent_agent_xyz") == AgentHealthStatus.NOT_IMPLEMENTED


@pytest.mark.asyncio
async def test_orchestrator_dag_build_and_deduplication(db_session):
    db, _, pentest = db_session
    scope_row = await ensure_assessment_scope(db, pentest, authorized_by="secops@kavach.test")
    await db.commit()

    ctx = PentestRunContext(
        pentest=pentest,
        db=db,
        db_lock=asyncio.Lock(),
        agent_rows={},
        assets=[],
        http_assets=[],
        identities=[],
        priv_identities=[],
        low_identities=[],
        tenant_identities=[],
        selected_ids=set(),
        cats_lower={"web", "api"},
        excluded_paths=set(),
        base_url=pentest.target_value or "",
        has_http_target=True,
        rps_delay=0.01,
    )

    dag = await pentest_orchestrator.build_assessment_dag(ctx, scope_row.scope_policy_id)
    assert len(dag) >= 6
    await pentest_orchestrator.persist_tasks(dag, ctx)

    # Insert duplicate candidate findings -> deduplicate_findings should mark second FALSE_POSITIVE
    f1 = AttackFindingRecord(
        project_id=pentest.project_id,
        pentest_id=pentest.id,
        title="Missing Content-Security-Policy Header",
        description="CSP header absent",
        severity="MEDIUM",
        attack_type="SECURITY_MISCONFIGURATION",
        cwe_id="CWE-693",
        affected_endpoint="https://target.kavach.local/",
        verification_status="CONFIRMED",
    )
    f2 = AttackFindingRecord(
        project_id=pentest.project_id,
        pentest_id=pentest.id,
        title="Missing Content-Security-Policy Header",
        description="Duplicate from second agent",
        severity="MEDIUM",
        attack_type="SECURITY_MISCONFIGURATION",
        cwe_id="CWE-693",
        affected_endpoint="https://target.kavach.local/",
        verification_status="SUSPECTED",
    )
    db.add_all([f1, f2])
    await db.commit()

    dups = await pentest_orchestrator.deduplicate_findings(ctx)
    assert dups == 1
    await db.refresh(f1)
    await db.refresh(f2)
    assert f1.dedup_fingerprint == compute_finding_fingerprint(
        attack_type="SECURITY_MISCONFIGURATION",
        affected_endpoint="https://target.kavach.local/",
        cwe_id="CWE-693",
        title="Missing Content-Security-Policy Header",
    )
    assert f1.lifecycle_status == "VALIDATED"
    assert f2.lifecycle_status == "FALSE_POSITIVE"


@pytest.mark.asyncio
async def test_tool_adapter_honest_not_configured_and_scope_block(db_session):
    db, _, pentest = db_session
    scope_row = await ensure_assessment_scope(db, pentest, authorized_by="secops@kavach.test")
    await db.commit()
    gw = ScopeEnforcementGateway.from_models(pentest, scope_row, target_verified=True)

    # When nuclei binary is absent, it MUST return NOT_CONFIGURED and persist execution row
    nuclei = tool_adapter_registry.get("nuclei")
    assert nuclei is not None
    avail, _ = await nuclei.check_availability()
    if not avail:
        res = await nuclei.execute(
            target="https://target.kavach.local",
            pentest_id=pentest.id,
            agent_key="web_configuration_agent",
            db=db,
            gateway=gw,
        )
        assert res.status == ToolExecutionStatus.NOT_CONFIGURED
        assert res.normalized_findings == []
        saved = await db.get(PentestToolExecution, uuid.UUID(res.execution_id))
        assert saved is not None
        assert saved.status == "NOT_CONFIGURED"

    # Playwright is installed in this environment -> out-of-scope target must be BLOCKED before execution
    pw = tool_adapter_registry.get("playwright")
    assert pw is not None
    pw_avail, _ = await pw.check_availability()
    if pw_avail:
        blocked = await pw.execute(
            target="https://evil-outside-scope.example.com",
            pentest_id=pentest.id,
            agent_key="browser_exploration_agent",
            db=db,
            gateway=gw,
        )
        assert blocked.status == ToolExecutionStatus.BLOCKED
        assert "SCOPE-TOOL-HOST-OUT-OF-BOUNDS" in (blocked.error_reason or "")


def test_merge_policy_gate_and_gitlab_not_configured():
    pid = uuid.uuid4()
    proj_id = uuid.uuid4()

    policy = MergeApprovalPolicy(
        pentest_id=pid,
        project_id=proj_id,
        mode=MergePolicyMode.AUTO_MERGE.value,
        require_ci_pass=True,
        require_security_regression_pass=True,
        required_approvals=1,
    )
    pr_blocked = RemediationPullRequest(
        pentest_id=pid,
        project_id=proj_id,
        provider="GITHUB",
        repo_full_name="org/app",
        branch_name="kavach/fix-1",
        ci_checks_passed=True,
        security_regression_passed=False,
        approvals_count=1,
    )
    dec_fail = evaluate_merge_eligibility(policy, pr_blocked)
    assert dec_fail.eligible is False
    assert any("security regression" in r.lower() for r in dec_fail.reasons)

    pr_ready = RemediationPullRequest(
        pentest_id=pid,
        project_id=proj_id,
        provider="GITHUB",
        repo_full_name="org/app",
        branch_name="kavach/fix-2",
        ci_checks_passed=True,
        security_regression_passed=True,
        approvals_count=1,
    )
    dec_ok = evaluate_merge_eligibility(policy, pr_ready)
    assert dec_ok.eligible is True
    assert dec_ok.reasons == []

    # Unconfigured GitLab client must raise GitLabConfigError rather than faking an MR
    gl = GitLabClient(token="", base_url="https://gitlab.com")
    assert gl.is_configured() is False
    with pytest.raises(GitLabConfigError):
        asyncio.run(
            gl.create_merge_request(
                project_path="group/repo",
                source_branch="fix",
                target_branch="main",
                title="Fix",
                description="Test",
            )
        )


@pytest.mark.asyncio
async def test_dast_engine_never_fakes_findings_when_unreachable():
    engine = DASTEngine(timeout_sec=1.5)
    res = await engine.scan_target("http://127.0.0.1:1")
    assert res.status == "SCAN_FAILED"
    assert res.findings == []
    assert res.error_message

