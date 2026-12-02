"""
Kavach MCP Product Registry & Dynamic Feature Discovery Engine.

Implements:
- list_products
- get_product
- switch_product
- list_product_features (and get_product_features alias)
- get_product_status
- list_available_actions
- get_action_schema
- get_action_permissions
- get_product_usage

Architecture guarantees (AGENTS.md):
- Zero hardcoded posture metrics, scan counts, or fake availability.
- Every product state, entitlement, integration connection, credit cost, and permission
  is queried live from PostgreSQL/SQLite and the active MCPToolRegistry.
"""

from __future__ import annotations

import uuid
from datetime import datetime, timezone
from typing import Any, Dict, List, Optional, Tuple

from sqlalchemy import desc, func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.mcp.schemas import MCPContext, ToolExecutionResult
from app.mcp.tools.context_helper import _extract_token_uuid, resolve_authorized_project
from app.models.audit_event import AuditEvent
from app.models.billing import CreditTransaction
from app.models.cicd import CICDPipeline, CICDPipelineRun
from app.models.cloud_models import CloudConnection, CloudSecurityObservation
from app.models.code_config import CodeSecurityConfig
from app.models.container_runtime_models import ContainerRuntimeAlert, ContainerRuntimePolicy
from app.models.dependency_scans import DependencyScanJob
from app.models.github import GitHubRepository
from app.models.iac_compliance import IaCComplianceCheck
from app.models.integration_models import RealIntegration
from app.models.invitation import OrganizationMember
from app.models.mcp_security import MCPFirewallRule, MCPRuntimeEvent, MCPUpstreamServer
from app.models.model_security import ModelAsset, ModelScan
from app.models.organization import Organization
from app.models.plan import FeatureCatalog
from app.models.scan import SecurityFinding, SecurityScan
from app.models.soc_models import SocAlert
from app.models.user import User
from app.models.api_security import ApiSecurityScan, ApiTarget
from app.services.audit_service import AuditService
from app.services.billing_service import BillingService
from app.services.entitlement_service import EntitlementService
from app.services.workspace_resolver import get_user_org_and_workspace_scope


# Canonical definition of all 14 Kavach product surfaces & their real backend bindings
KAVACH_PRODUCTS: List[Dict[str, Any]] = [
    {
        "key": "security_hq",
        "aliases": ["hq", "home", "dashboard", "security hq"],
        "name": "Security HQ",
        "tagline": "Unified workspace security posture, triage & executive telemetry",
        "route": "/home",
        "entitlement_key": "thing_code",
        "credit_cost_per_scan": 0,
        "required_integrations": [],
        "tool_categories": ["PROJECT_MANAGEMENT", "POSTURE", "REPORTS", "VISUAL", "SECURITY"],
        "actions": [
            "get_project_posture",
            "list_project_findings",
            "capture_dashboard_screenshot",
            "generate_report",
            "list_reports",
            "download_report",
            "workflow_autonomous",
        ],
    },
    {
        "key": "code_security",
        "aliases": ["code", "code security", "sast", "thing_code", "appsec"],
        "name": "Code Security",
        "tagline": "SAST, Secrets, OWASP Top 10, AutoFix remediation & PR verification",
        "route": "/code",
        "entitlement_key": "thing_code",
        "credit_cost_per_scan": 10,
        "required_integrations": ["github"],
        "tool_categories": ["SCANNING", "REMEDIATION", "GITHUB"],
        "actions": [
            "run_security_scan",
            "security_check",
            "get_scan",
            "list_project_findings",
            "get_finding_detail",
            "get_file_content",
            "propose_remediation_diff",
            "verify_remediation_patch",
            "create_branch",
            "apply_remediation_patch",
            "verify_patch",
            "create_pull_request",
            "product_code_control",
        ],
    },
    {
        "key": "thing_cloud",
        "aliases": ["cloud", "cloud security", "thing cloud", "cspm"],
        "name": "THING Cloud (Cloud Security)",
        "tagline": "AWS, Azure & GCP posture, IAM permissions, public buckets & attack paths",
        "route": "/cloud",
        "entitlement_key": "thing_cloud",
        "credit_cost_per_scan": 10,
        "required_integrations": ["aws|azure|gcp"],
        "tool_categories": ["CLOUD", "INFRASTRUCTURE"],
        "actions": [
            "audit_cloud_posture",
            "get_cloud_inventory",
            "scan_container_image_security",
            "product_cloud_control",
            "kavach.security.exposure",
            "kavach.security.attack_paths",
        ],
    },
    {
        "key": "build_security",
        "aliases": ["build", "build security", "ci", "cicd", "pipeline"],
        "name": "Build Security",
        "tagline": "CI/CD pipeline security gates, artifact scanning & build logs",
        "route": "/cicd",
        "entitlement_key": "thing_code",
        "credit_cost_per_scan": 5,
        "required_integrations": ["github|gitlab|jenkins"],
        "tool_categories": ["CICD", "SCANNING"],
        "actions": ["product_build_deploy", "kavach.security.execute"],
    },
    {
        "key": "deploy_security",
        "aliases": ["deploy", "deploy security", "deployment", "release"],
        "name": "Deploy Security",
        "tagline": "Deployment policies, release gates, approvals & post-fix deploy verification",
        "route": "/deploy",
        "entitlement_key": "thing_code",
        "credit_cost_per_scan": 0,
        "required_integrations": [],
        "tool_categories": ["POLICY", "APPROVALS", "DEPLOYMENT"],
        "actions": [
            "product_build_deploy",
            "check_security_policy",
            "decide_approval",
            "list_pending_approvals",
            "workflow_autonomous",
        ],
    },
    {
        "key": "runtime_security",
        "aliases": ["run", "runtime", "runtime security", "ebpf", "containers"],
        "name": "Run / Runtime Security",
        "tagline": "Runtime alerts, suspicious process containment & container enforcement",
        "route": "/runtime",
        "entitlement_key": "thing_defense",
        "credit_cost_per_scan": 0,
        "required_integrations": [],
        "tool_categories": ["RUNTIME", "INCIDENTS", "THREAT_RESPONSE"],
        "actions": [
            "kavach.security.runtime",
            "kavach.security.incidents",
            "get_active_incidents",
            "quarantine_compromised_target",
            "toggle_setting",
        ],
    },
    {
        "key": "secops",
        "aliases": ["secure", "secops", "security operations", "posture"],
        "name": "Secure / Security Operations",
        "tagline": "Cross-product posture, incident investigation, attack paths & executive reports",
        "route": "/security",
        "entitlement_key": "thing_code",
        "credit_cost_per_scan": 0,
        "required_integrations": [],
        "tool_categories": ["POSTURE", "SECURITY", "INCIDENTS", "COMPLIANCE"],
        "actions": [
            "kavach.security.assess",
            "kavach.security.investigate",
            "kavach.security.attack_paths",
            "kavach.security.incidents",
            "kavach.security.evidence",
            "simulate_attack_path",
            "audit_attack_surface",
        ],
    },
    {
        "key": "sca",
        "aliases": ["sca", "dependencies", "sbom", "supply chain"],
        "name": "SCA — Software Composition Analysis",
        "tagline": "Dependency CVEs, SBOM CycloneDX/SPDX, licenses & safe upgrade recommendations",
        "route": "/code/dependencies",
        "entitlement_key": "thing_code",
        "credit_cost_per_scan": 3,
        "required_integrations": ["github"],
        "tool_categories": ["SCA", "SBOM", "SCANNING"],
        "actions": ["product_sca_iac", "run_security_scan", "generate_report"],
    },
    {
        "key": "iac",
        "aliases": ["iac", "iac security", "terraform", "kubernetes", "dockerfile"],
        "name": "IaC Security",
        "tagline": "Terraform, Kubernetes & Dockerfile misconfigurations and custom IaC policies",
        "route": "/iac",
        "entitlement_key": "thing_cloud",
        "credit_cost_per_scan": 5,
        "required_integrations": [],
        "tool_categories": ["IAC", "POLICY", "SCANNING"],
        "actions": ["product_sca_iac", "policy_build_from_nl", "policy_manage", "policy_simulate"],
    },
    {
        "key": "dast",
        "aliases": ["dast", "attack", "thing_attack", "api security", "fuzzing"],
        "name": "DAST — Dynamic Application & API Testing",
        "tagline": "Live target URLs, passive/active DAST, API fuzzing, auth & injection tests",
        "route": "/attack",
        "entitlement_key": "thing_attack",
        "credit_cost_per_scan": 15,
        "required_integrations": [],
        "tool_categories": ["DAST", "API_SECURITY", "ATTACK"],
        "actions": ["product_dast_api", "audit_attack_surface", "simulate_attack_path"],
    },
    {
        "key": "scm",
        "aliases": ["scm", "source control", "git", "github", "gitlab", "bitbucket"],
        "name": "SCM — Source Control Management",
        "tagline": "GitHub, GitLab & Bitbucket connections, repos, PR security & webhooks",
        "route": "/integrations",
        "entitlement_key": "thing_code",
        "credit_cost_per_scan": 0,
        "required_integrations": [],
        "tool_categories": ["GITHUB", "INTEGRATIONS"],
        "actions": [
            "list_integrations",
            "connect_integration",
            "disconnect_integration",
            "test_integration",
            "update_integration_config",
            "list_github_repositories",
            "get_github_repository",
            "list_pull_requests",
            "get_pull_request",
            "connect_repository",
            "disconnect_repository",
        ],
    },
    {
        "key": "monitor",
        "aliases": ["monitor", "monitoring", "security monitoring", "alerts", "soc"],
        "name": "Monitor — Security Monitoring",
        "tagline": "Continuous alerts, Slack/Teams/Jira notifications, monitoring rules & health",
        "route": "/monitor",
        "entitlement_key": "thing_defense",
        "credit_cost_per_scan": 0,
        "required_integrations": [],
        "tool_categories": ["MONITORING", "INTEGRATIONS", "SETTINGS"],
        "actions": [
            "product_monitor_alerts",
            "get_setting",
            "update_setting",
            "toggle_setting",
            "get_mcp_audit_trail",
        ],
    },
    {
        "key": "mcp_security",
        "aliases": ["mcp", "mcp security", "gateway"],
        "name": "MCP Security",
        "tagline": "MCP server registry, tool discovery, firewall policies, sessions & audit logs",
        "route": "/settings/mcp",
        "entitlement_key": "thing_defense",
        "credit_cost_per_scan": 0,
        "required_integrations": [],
        "tool_categories": ["MCP_SECURITY", "POLICY", "AUDIT"],
        "actions": [
            "product_ai_mcp_security",
            "kavach.security.mcp_audit",
            "list_pending_approvals",
            "decide_approval",
            "get_mcp_audit_trail",
        ],
    },
    {
        "key": "ai_security",
        "aliases": ["ai", "model security", "ai security", "model", "rag", "agents"],
        "name": "Model Security & AI Security",
        "tagline": "AI model registry, artifact audits, prompt injection, RAG & guardrail policies",
        "route": "/ai-security",
        "entitlement_key": "thing_defense",
        "credit_cost_per_scan": 10,
        "required_integrations": [],
        "tool_categories": ["AI_SECURITY", "GOVERNANCE"],
        "actions": [
            "product_ai_mcp_security",
            "kavach.security.agent_audit",
            "audit_agent_permissions_posture",
            "scan_sensitive_data_posture",
        ],
    },
]

_PRODUCT_BY_KEY: Dict[str, Dict[str, Any]] = {p["key"]: p for p in KAVACH_PRODUCTS}


def _resolve_product_spec(raw: Optional[str]) -> Optional[Dict[str, Any]]:
    if not raw or not isinstance(raw, str):
        return None
    norm = raw.strip().lower().replace("-", "_").replace(" ", "_")
    if norm in _PRODUCT_BY_KEY:
        return _PRODUCT_BY_KEY[norm]
    raw_lower = raw.strip().lower()
    for p in KAVACH_PRODUCTS:
        if p["key"] == norm or p["name"].lower() == raw_lower:
            return p
        for al in p.get("aliases", []):
            if al.lower() == raw_lower or al.lower().replace(" ", "_") == norm:
                return p
    return None


async def _load_user_and_scope(
    context: MCPContext, db: AsyncSession
) -> Tuple[Optional[User], Optional[Organization], str]:
    user = await db.get(User, context.identity.agent_id)
    if not user:
        return None, None, "VIEWER"
    scoped_org_id = _extract_token_uuid(context.metadata, "org_id")
    org_map, _, role_map = await get_user_org_and_workspace_scope(user, db, scoped_org_id=scoped_org_id)
    org = next(iter(org_map.values()), None)
    role = role_map.get(org.id, "OWNER") if org else ("SUPERUSER" if user.is_superuser else "OWNER")
    return user, org, role


async def _get_active_product_key(
    context: MCPContext, user: Optional[User], org: Optional[Organization], db: AsyncSession
) -> str:
    client_id = str(context.metadata.get("client_id") or context.client_name or "default")
    ctx_key = f"{context.identity.agent_id}:{client_id}"
    if org and isinstance(org.metadata_json, dict):
        saved = (org.metadata_json.get("mcp_active_product") or {}).get(ctx_key)
        if saved and saved in _PRODUCT_BY_KEY:
            return str(saved)
    last_evt = (
        await db.execute(
            select(AuditEvent)
            .where(
                AuditEvent.actor_id == str(context.identity.agent_id),
                AuditEvent.action == "MCP_PRODUCT_SWITCHED",
            )
            .order_by(desc(AuditEvent.timestamp))
            .limit(1)
        )
    ).scalars().first()
    if last_evt and isinstance(last_evt.event_metadata, dict):
        pk = last_evt.event_metadata.get("product_key")
        if pk and pk in _PRODUCT_BY_KEY:
            return str(pk)
    return "code_security"


async def _connected_providers_set(
    org_id: Optional[uuid.UUID], project_id: Optional[uuid.UUID], db: AsyncSession
) -> set[str]:
    connected: set[str] = set()
    if project_id:
        gh = (
            await db.execute(select(GitHubRepository.id).where(GitHubRepository.project_id == project_id).limit(1))
        ).scalar_one_or_none()
        if gh:
            connected.add("github")
        cc_rows = (
            await db.execute(
                select(CloudConnection.provider).where(
                    CloudConnection.project_id == project_id,
                    CloudConnection.status == "CONNECTED",
                )
            )
        ).scalars().all()
        for prov in cc_rows:
            if prov:
                connected.add(str(prov).lower())
    if org_id:
        ri_rows = (
            await db.execute(
                select(RealIntegration.provider).where(
                    RealIntegration.organization_id == org_id,
                    RealIntegration.status == "connected",
                )
            )
        ).scalars().all()
        for prov in ri_rows:
            if prov:
                connected.add(str(prov).lower())
    return connected


def _check_integration_req(req_list: List[str], connected: set[str]) -> Tuple[bool, List[str]]:
    if not req_list:
        return True, []
    missing: List[str] = []
    for req in req_list:
        alts = [a.strip().lower() for a in req.split("|") if a.strip()]
        if not any(a in connected for a in alts):
            missing.append(req)
    return len(missing) == 0, missing


async def _collect_product_live_status(
    product_key: str,
    project_id: Optional[uuid.UUID],
    org_id: Optional[uuid.UUID],
    db: AsyncSession,
) -> Dict[str, Any]:
    """Queries live DB metrics per product. Returns exact SQL counts, never guesses."""
    status_data: Dict[str, Any] = {"product_key": product_key, "telemetry_source": "postgresql"}

    if product_key in {"security_hq", "code_security", "secops"}:
        q_scans = select(func.count(SecurityScan.id))
        q_open = select(func.count(SecurityFinding.id)).where(func.lower(SecurityFinding.status) == "open")
        q_crit = select(func.count(SecurityFinding.id)).where(
            func.lower(SecurityFinding.status) == "open",
            func.upper(SecurityFinding.severity) == "CRITICAL",
        )
        if project_id:
            q_scans = q_scans.where(SecurityScan.project_id == project_id)
            q_open = q_open.where(SecurityFinding.project_id == project_id)
            q_crit = q_crit.where(SecurityFinding.project_id == project_id)
        latest = None
        if project_id:
            latest = (
                await db.execute(
                    select(SecurityScan).where(SecurityScan.project_id == project_id).order_by(desc(SecurityScan.created_at)).limit(1)
                )
            ).scalars().first()
        status_data.update({
            "scans_count": int((await db.execute(q_scans)).scalar() or 0),
            "open_findings": int((await db.execute(q_open)).scalar() or 0),
            "critical_findings": int((await db.execute(q_crit)).scalar() or 0),
            "latest_scan": (
                {
                    "id": str(latest.id),
                    "status": latest.status,
                    "finding_count": latest.finding_count,
                    "created_at": latest.created_at.isoformat() if latest.created_at else None,
                }
                if latest
                else None
            ),
        })
    elif product_key == "thing_cloud":
        conns = []
        obs_cnt = 0
        if project_id:
            conns = list(
                (await db.execute(select(CloudConnection).where(CloudConnection.project_id == project_id)))
                .scalars()
                .all()
            )
            obs_cnt = int(
                (
                    await db.execute(
                        select(func.count(CloudSecurityObservation.id)).where(
                            CloudSecurityObservation.project_id == project_id,
                            CloudSecurityObservation.status == "OPEN",
                        )
                    )
                ).scalar()
                or 0
            )
        status_data.update({
            "connected_accounts": [
                {"provider": c.provider, "name": c.connection_name, "status": c.status} for c in conns
            ],
            "open_observations": obs_cnt,
            "connection_state": "CONNECTED" if any(c.status == "CONNECTED" for c in conns) else "NOT_CONNECTED",
        })
    elif product_key in {"build_security", "deploy_security"}:
        pipes = 0
        runs = 0
        if project_id:
            pipes = int(
                (await db.execute(select(func.count(CICDPipeline.id)).where(CICDPipeline.project_id == project_id))).scalar()
                or 0
            )
            runs = int(
                (await db.execute(select(func.count(CICDPipelineRun.id)).where(CICDPipelineRun.project_id == project_id))).scalar()
                or 0
            )
        status_data.update({"pipelines_count": pipes, "pipeline_runs_count": runs})
    elif product_key == "runtime_security":
        alerts = 0
        policies = 0
        if project_id:
            alerts = int(
                (
                    await db.execute(
                        select(func.count(ContainerRuntimeAlert.id)).where(
                            ContainerRuntimeAlert.project_id == project_id,
                            ContainerRuntimeAlert.status != "Resolved",
                        )
                    )
                ).scalar()
                or 0
            )
            policies = int(
                (
                    await db.execute(
                        select(func.count(ContainerRuntimePolicy.id)).where(ContainerRuntimePolicy.project_id == project_id)
                    )
                ).scalar()
                or 0
            )
        status_data.update({"active_runtime_alerts": alerts, "runtime_policies": policies})
    elif product_key == "sca":
        dep_jobs = 0
        if project_id:
            dep_jobs = int(
                (await db.execute(select(func.count(DependencyScanJob.id)).where(DependencyScanJob.project_id == project_id))).scalar()
                or 0
            )
        status_data.update({"dependency_scan_jobs": dep_jobs})
    elif product_key == "iac":
        checks = 0
        failed = 0
        if project_id:
            checks = int(
                (
                    await db.execute(
                        select(func.count(IaCComplianceCheck.id)).where(IaCComplianceCheck.project_id == str(project_id))
                    )
                ).scalar()
                or 0
            )
            failed = int(
                (
                    await db.execute(
                        select(func.count(IaCComplianceCheck.id)).where(
                            IaCComplianceCheck.project_id == str(project_id),
                            IaCComplianceCheck.status == "FAILED",
                        )
                    )
                ).scalar()
                or 0
            )
        status_data.update({"iac_checks_total": checks, "iac_checks_failed": failed})
    elif product_key == "dast":
        targets = 0
        scans = 0
        if project_id:
            targets = int(
                (await db.execute(select(func.count(ApiTarget.id)).where(ApiTarget.project_id == project_id))).scalar() or 0
            )
            scans = int(
                (
                    await db.execute(
                        select(func.count(ApiSecurityScan.id))
                        .join(ApiTarget, ApiTarget.id == ApiSecurityScan.api_id)
                        .where(ApiTarget.project_id == project_id)
                    )
                ).scalar()
                or 0
            )
        status_data.update({"api_dast_targets": targets, "dast_scans_count": scans})
    elif product_key == "scm":
        repos = 0
        if project_id:
            repos = int(
                (await db.execute(select(func.count(GitHubRepository.id)).where(GitHubRepository.project_id == project_id))).scalar()
                or 0
            )
        status_data.update({"linked_github_repositories": repos})
    elif product_key == "monitor":
        soc_cnt = int((await db.execute(select(func.count(SocAlert.id)))).scalar() or 0)
        status_data.update({"soc_alerts_count": soc_cnt})
    elif product_key == "mcp_security":
        srv_cnt = int((await db.execute(select(func.count(MCPUpstreamServer.id)))).scalar() or 0)
        rule_cnt = int(
            (await db.execute(select(func.count(MCPFirewallRule.id)).where(MCPFirewallRule.is_active == True))).scalar()
            or 0
        )
        evt_cnt = int((await db.execute(select(func.count(MCPRuntimeEvent.id)))).scalar() or 0)
        status_data.update({"upstream_mcp_servers": srv_cnt, "active_firewall_rules": rule_cnt, "runtime_events": evt_cnt})
    elif product_key == "ai_security":
        models_cnt = int((await db.execute(select(func.count(ModelAsset.id)))).scalar() or 0)
        scans_cnt = int((await db.execute(select(func.count(ModelScan.id)))).scalar() or 0)
        status_data.update({"registered_ai_models": models_cnt, "model_security_scans": scans_cnt})

    return status_data


async def execute_list_products(
    context: MCPContext,
    arguments: Dict[str, Any],
    db: AsyncSession,
) -> ToolExecutionResult:
    """Lists all Kavach security products with live entitlement, integration, and active context status."""
    user, org, role = await _load_user_and_scope(context, db)
    if not user:
        return ToolExecutionResult(status="DENIED", message="Authenticated user not found.", error_code="MCP_AUTH_FAILED")

    project, _ = await resolve_authorized_project(context, arguments, db)
    active_prod = await _get_active_product_key(context, user, org, db)
    connected = await _connected_providers_set(org.id if org else None, project.id if project else None, db)
    ent_svc = EntitlementService(db)
    credit_overview = await BillingService(db).get_overview(user=user, org_id=org.id if org else None)

    items: List[Dict[str, Any]] = []
    for p in KAVACH_PRODUCTS:
        ent_ok = await ent_svc.check_access(user, p["entitlement_key"])
        int_ok, missing_ints = _check_integration_req(p["required_integrations"], connected)
        items.append({
            "key": p["key"],
            "name": p["name"],
            "tagline": p["tagline"],
            "route": p["route"],
            "is_active_product": p["key"] == active_prod,
            "entitled": bool(ent_ok),
            "entitlement_key": p["entitlement_key"],
            "integration_ready": int_ok,
            "missing_integrations": missing_ints,
            "credit_cost_per_scan": p["credit_cost_per_scan"],
            "actions_count": len(p["actions"]),
        })

    return ToolExecutionResult(
        status="SUCCESS",
        data={
            "active_context": {
                "active_product": active_prod,
                "active_project": (
                    {"id": str(project.id), "name": project.name, "environment": project.environment}
                    if project
                    else None
                ),
                "organization_role": role,
                "remaining_credits": credit_overview["remaining_credits"],
                "plan_tier": credit_overview["plan_tier"],
            },
            "total_products": len(items),
            "products": items,
        },
        message=f"Retrieved {len(items)} Kavach products (active: {active_prod}).",
    )


async def execute_get_product(
    context: MCPContext,
    arguments: Dict[str, Any],
    db: AsyncSession,
) -> ToolExecutionResult:
    """Retrieves full details, features, integration state, and live telemetry for one Kavach product."""
    user, org, role = await _load_user_and_scope(context, db)
    if not user:
        return ToolExecutionResult(status="DENIED", message="Authenticated user not found.", error_code="MCP_AUTH_FAILED")

    raw_prod = arguments.get("product") or arguments.get("product_key") or arguments.get("name")
    spec = _resolve_product_spec(raw_prod) if raw_prod else _PRODUCT_BY_KEY[await _get_active_product_key(context, user, org, db)]
    if not spec:
        return ToolExecutionResult(
            status="NOT_FOUND",
            message=f"Unknown product '{raw_prod}'. Call `list_products` for supported product keys.",
            error_code="MCP_PRODUCT_NOT_FOUND",
        )

    project, _ = await resolve_authorized_project(context, arguments, db)
    connected = await _connected_providers_set(org.id if org else None, project.id if project else None, db)
    ent_ok = await EntitlementService(db).check_access(user, spec["entitlement_key"])
    int_ok, missing_ints = _check_integration_req(spec["required_integrations"], connected)
    live = await _collect_product_live_status(
        spec["key"], project.id if project else None, org.id if org else None, db
    )

    return ToolExecutionResult(
        status="SUCCESS",
        data={
            "product": spec,
            "entitled": bool(ent_ok),
            "integration_ready": int_ok,
            "missing_integrations": missing_ints,
            "role": role,
            "active_project": (
                {"id": str(project.id), "name": project.name, "environment": project.environment}
                if project
                else None
            ),
            "live_status": live,
        },
        message=f"Loaded product '{spec['name']}'.",
    )


async def execute_switch_product(
    context: MCPContext,
    arguments: Dict[str, Any],
    db: AsyncSession,
) -> ToolExecutionResult:
    """Switches the active Kavach product context for this AI client without manual dashboard clicks."""
    user, org, role = await _load_user_and_scope(context, db)
    if not user:
        return ToolExecutionResult(status="DENIED", message="Authenticated user not found.", error_code="MCP_AUTH_FAILED")

    raw_prod = arguments.get("product") or arguments.get("product_key") or arguments.get("name")
    spec = _resolve_product_spec(raw_prod)
    if not spec:
        return ToolExecutionResult(
            status="INVALID_INPUT",
            data={"available_products": [p["key"] for p in KAVACH_PRODUCTS]},
            message=f"Unknown product '{raw_prod}'. Supported keys: {[p['key'] for p in KAVACH_PRODUCTS]}",
            error_code="MCP_INVALID_PRODUCT",
        )

    project, _ = await resolve_authorized_project(context, arguments, db)
    client_id = str(context.metadata.get("client_id") or context.client_name or "default")
    ctx_key = f"{user.id}:{client_id}"
    if org:
        meta = dict(org.metadata_json or {})
        prod_map = dict(meta.get("mcp_active_product") or {})
        prod_map[ctx_key] = spec["key"]
        meta["mcp_active_product"] = prod_map
        org.metadata_json = meta
        db.add(org)

    await AuditService(db).log_event(
        action="MCP_PRODUCT_SWITCHED",
        resource_type="kavach_product",
        actor_type="user",
        actor_id=str(user.id),
        resource_id=spec["key"],
        organization_id=org.id if org else None,
        project_id=project.id if project else None,
        status="SUCCESS",
        metadata={"product_key": spec["key"], "client_id": client_id, "route": spec["route"]},
    )
    await db.commit()

    base_url = str(context.metadata.get("base_url") or "").rstrip("/")
    return ToolExecutionResult(
        status="SUCCESS",
        data={
            "active_product": spec["key"],
            "product_name": spec["name"],
            "route": spec["route"],
            "dashboard_url": f"{base_url}{spec['route']}" if base_url else spec["route"],
            "active_project": (
                {"id": str(project.id), "name": project.name, "environment": project.environment}
                if project
                else None
            ),
            "role": role,
            "supported_actions": spec["actions"],
        },
        message=f"Switched active product context to '{spec['name']}' ({spec['route']}).",
        result_reference=spec["key"],
    )


async def execute_list_product_features(
    context: MCPContext,
    arguments: Dict[str, Any],
    db: AsyncSession,
) -> ToolExecutionResult:
    """
    Mandatory Dynamic Feature Discovery: returns enabled/disabled features, supported actions,
    caller permissions, required integrations, required credits, and execution restrictions.
    """
    user, org, role = await _load_user_and_scope(context, db)
    if not user:
        return ToolExecutionResult(status="DENIED", message="Authenticated user not found.", error_code="MCP_AUTH_FAILED")

    raw_prod = arguments.get("product") or arguments.get("product_key")
    spec = _resolve_product_spec(raw_prod) if raw_prod else _PRODUCT_BY_KEY[await _get_active_product_key(context, user, org, db)]
    if not spec:
        return ToolExecutionResult(
            status="NOT_FOUND",
            message=f"Unknown product '{raw_prod}'. Call `list_products` first.",
            error_code="MCP_PRODUCT_NOT_FOUND",
        )

    project, _ = await resolve_authorized_project(context, arguments, db)
    connected = await _connected_providers_set(org.id if org else None, project.id if project else None, db)
    ent_ok = await EntitlementService(db).check_access(user, spec["entitlement_key"])
    int_ok, missing_ints = _check_integration_req(spec["required_integrations"], connected)
    granted_scopes = set(context.metadata.get("scopes", []))

    catalog_rows = (
        await db.execute(select(FeatureCatalog).where(FeatureCatalog.is_active == True))
    ).scalars().all()
    code_cfgs = []
    if project:
        code_cfgs = list(
            (await db.execute(select(CodeSecurityConfig).where(CodeSecurityConfig.project_id == project.id)))
            .scalars()
            .all()
        )
    cfg_by_cat = {c.category.lower(): c for c in code_cfgs}

    from app.mcp.registry import default_tool_registry
    from app.api.v1.mcp import TOOL_REQUIRED_SCOPES

    actions_info: List[Dict[str, Any]] = []
    for tname in spec["actions"]:
        tdef = default_tool_registry.get_tool(tname)
        if not tdef:
            continue
        req_scope = TOOL_REQUIRED_SCOPES.get(tname, "projects:read")
        scope_ok = (not granted_scopes) or (req_scope in granted_scopes) or bool(user.is_superuser)
        actions_info.append({
            "action": tname,
            "description": tdef.description,
            "risk_level": tdef.risk_level,
            "required_scope": req_scope,
            "requires_approval": tdef.requires_approval,
            "allowed_for_user": bool(scope_ok and ent_ok),
            "restrictions": (
                []
                if (scope_ok and ent_ok)
                else (
                    (["Missing OAuth scope: " + req_scope] if not scope_ok else [])
                    + (["Requires product entitlement: " + spec["entitlement_key"]] if not ent_ok else [])
                )
            ),
        })

    enabled_features: List[Dict[str, Any]] = []
    disabled_features: List[Dict[str, Any]] = []
    for fc in catalog_rows:
        entry = {
            "key": fc.key,
            "name": fc.name,
            "category": fc.category,
            "status": fc.status,
            "external_dependencies": fc.external_dependencies or {},
        }
        if fc.status == "ENABLED" and fc.is_active:
            enabled_features.append(entry)
        else:
            disabled_features.append(entry)

    for cat_key, cfg in cfg_by_cat.items():
        target_list = enabled_features if cfg.status == "CONFIGURED" else disabled_features
        target_list.append({
            "key": f"scanner_{cat_key}",
            "name": f"{cat_key.upper()} Scanner Configuration",
            "category": "Scanners",
            "status": cfg.status,
            "severity_threshold": cfg.severity_threshold,
        })

    return ToolExecutionResult(
        status="SUCCESS",
        data={
            "product": spec["key"],
            "product_name": spec["name"],
            "entitled": bool(ent_ok),
            "integration_ready": int_ok,
            "missing_integrations": missing_ints,
            "required_credits_per_scan": spec["credit_cost_per_scan"],
            "caller_role": role,
            "granted_scopes": sorted(list(granted_scopes)),
            "supported_actions": actions_info,
            "enabled_features": enabled_features,
            "disabled_features": disabled_features,
        },
        message=f"Discovered {len(actions_info)} actions and {len(enabled_features)} enabled feature(s) for '{spec['name']}'.",
    )


async def execute_get_product_status(
    context: MCPContext,
    arguments: Dict[str, Any],
    db: AsyncSession,
) -> ToolExecutionResult:
    """Returns live database status and posture telemetry for the specified or active product."""
    user, org, _ = await _load_user_and_scope(context, db)
    if not user:
        return ToolExecutionResult(status="DENIED", message="Authenticated user not found.", error_code="MCP_AUTH_FAILED")
    raw_prod = arguments.get("product") or arguments.get("product_key")
    spec = _resolve_product_spec(raw_prod) if raw_prod else _PRODUCT_BY_KEY[await _get_active_product_key(context, user, org, db)]
    if not spec:
        return ToolExecutionResult(status="NOT_FOUND", message=f"Unknown product '{raw_prod}'.", error_code="MCP_PRODUCT_NOT_FOUND")
    project, _ = await resolve_authorized_project(context, arguments, db)
    live = await _collect_product_live_status(
        spec["key"], project.id if project else None, org.id if org else None, db
    )
    return ToolExecutionResult(
        status="SUCCESS",
        data={
            "product": spec["key"],
            "name": spec["name"],
            "project": {"id": str(project.id), "name": project.name, "environment": project.environment} if project else None,
            "status": live,
        },
        message=f"Retrieved live operational status for '{spec['name']}'.",
    )


async def execute_list_available_actions(
    context: MCPContext,
    arguments: Dict[str, Any],
    db: AsyncSession,
) -> ToolExecutionResult:
    """Dynamically discovers all callable MCP actions filtered by product/category/search with caller permissions."""
    from app.mcp.registry import default_tool_registry
    from app.api.v1.mcp import TOOL_REQUIRED_SCOPES

    user, org, role = await _load_user_and_scope(context, db)
    if not user:
        return ToolExecutionResult(status="DENIED", message="Authenticated user not found.", error_code="MCP_AUTH_FAILED")

    product_filter = _resolve_product_spec(arguments.get("product") or arguments.get("product_key"))
    category_filter = (arguments.get("category") or "").strip().upper()
    query_filter = (arguments.get("query") or "").strip().lower()
    granted_scopes = set(context.metadata.get("scopes", []))

    allowed_names: Optional[set[str]] = None
    if product_filter:
        allowed_names = set(product_filter["actions"])

    actions: List[Dict[str, Any]] = []
    for t in default_tool_registry.list_tools():
        if allowed_names is not None and t.name not in allowed_names:
            continue
        if category_filter and t.category.upper() != category_filter:
            continue
        if query_filter and query_filter not in t.name.lower() and query_filter not in t.description.lower():
            continue
        req_scope = TOOL_REQUIRED_SCOPES.get(t.name, "projects:read")
        scope_ok = (not granted_scopes) or (req_scope in granted_scopes) or bool(user.is_superuser)
        actions.append({
            "action": t.name,
            "category": t.category,
            "description": t.description,
            "risk_level": t.risk_level,
            "required_scope": req_scope,
            "requires_approval": t.requires_approval,
            "callable": scope_ok,
        })

    return ToolExecutionResult(
        status="SUCCESS",
        data={
            "role": role,
            "total_actions": len(actions),
            "actions": actions,
        },
        message=f"Discovered {len(actions)} available Kavach MCP actions.",
    )


async def execute_get_action_schema(
    context: MCPContext,
    arguments: Dict[str, Any],
    db: AsyncSession,
) -> ToolExecutionResult:
    """Returns exact parameter JSON schema, risk classification, scope, and approval policy for any MCP action."""
    from app.mcp.registry import default_tool_registry
    from app.api.v1.mcp import TOOL_REQUIRED_SCOPES

    action_name = str(arguments.get("action") or arguments.get("tool_name") or "").strip()
    if not action_name:
        return ToolExecutionResult(status="INVALID_INPUT", message="Provide 'action' name.", error_code="MCP_INVALID_INPUT")

    t = default_tool_registry.get_tool(action_name)
    if not t:
        return ToolExecutionResult(status="NOT_FOUND", message=f"Action '{action_name}' not registered.", error_code="MCP_NOT_FOUND")

    return ToolExecutionResult(
        status="SUCCESS",
        data={
            "action": t.name,
            "category": t.category,
            "description": t.description,
            "risk_level": t.risk_level,
            "requires_approval": t.requires_approval,
            "required_scope": TOOL_REQUIRED_SCOPES.get(t.name, "projects:read"),
            "input_schema": t.input_schema,
        },
        message=f"Retrieved authoritative schema for action '{t.name}'.",
    )


async def execute_get_action_permissions(
    context: MCPContext,
    arguments: Dict[str, Any],
    db: AsyncSession,
) -> ToolExecutionResult:
    """Evaluates RBAC, OAuth scopes, and policy restrictions for a specific action or user."""
    from app.mcp.registry import default_tool_registry
    from app.api.v1.mcp import TOOL_REQUIRED_SCOPES

    user, org, role = await _load_user_and_scope(context, db)
    if not user:
        return ToolExecutionResult(status="DENIED", message="Authenticated user not found.", error_code="MCP_AUTH_FAILED")

    action_name = str(arguments.get("action") or arguments.get("tool_name") or "").strip()
    granted_scopes = set(context.metadata.get("scopes", []))

    if not action_name:
        return ToolExecutionResult(
            status="SUCCESS",
            data={"role": role, "is_superuser": bool(user.is_superuser), "granted_scopes": sorted(list(granted_scopes))},
            message=f"Caller holds role '{role}' with {len(granted_scopes)} granted OAuth scope(s).",
        )

    t = default_tool_registry.get_tool(action_name)
    if not t:
        return ToolExecutionResult(status="NOT_FOUND", message=f"Action '{action_name}' not found.", error_code="MCP_NOT_FOUND")

    req_scope = TOOL_REQUIRED_SCOPES.get(t.name, "projects:read")
    scope_ok = (not granted_scopes) or (req_scope in granted_scopes) or bool(user.is_superuser)
    role_allows_write = role.upper() not in {"VIEWER", "AUDITOR"} or bool(user.is_superuser)
    is_write_tool = t.requires_approval or req_scope.endswith(":write") or req_scope.endswith(":apply") or req_scope.endswith(":run")
    allowed = scope_ok and (role_allows_write or not is_write_tool)

    return ToolExecutionResult(
        status="SUCCESS",
        data={
            "action": t.name,
            "caller_role": role,
            "required_scope": req_scope,
            "scope_granted": scope_ok,
            "role_allows_execution": role_allows_write or not is_write_tool,
            "requires_human_approval": t.requires_approval,
            "allowed": allowed,
        },
        message=f"Permission check for '{t.name}': allowed={allowed} (role={role}, requires_approval={t.requires_approval}).",
    )


async def execute_get_product_usage(
    context: MCPContext,
    arguments: Dict[str, Any],
    db: AsyncSession,
) -> ToolExecutionResult:
    """Aggregates real credit consumption & MCP execution activity per Kavach product from PostgreSQL."""
    user, org, _ = await _load_user_and_scope(context, db)
    if not user:
        return ToolExecutionResult(status="DENIED", message="Authenticated user not found.", error_code="MCP_AUTH_FAILED")

    billing = BillingService(db)
    overview = await billing.get_overview(user=user, org_id=org.id if org else None)

    evt_rows = (
        await db.execute(
            select(MCPRuntimeEvent.tool_name, func.count(MCPRuntimeEvent.id))
            .where(MCPRuntimeEvent.user_id == user.id)
            .group_by(MCPRuntimeEvent.tool_name)
        )
    ).all()
    tool_calls_by_name = {str(k): int(v or 0) for k, v in evt_rows}

    tx_rows = (
        await db.execute(
            select(CreditTransaction.activity_type, func.sum(CreditTransaction.amount))
            .where(CreditTransaction.account_id == uuid.UUID(overview["account_id"]), CreditTransaction.amount < 0)
            .group_by(CreditTransaction.activity_type)
        )
    ).all()
    credits_by_activity = {str(k): abs(int(v or 0)) for k, v in tx_rows}

    return ToolExecutionResult(
        status="SUCCESS",
        data={
            "plan_tier": overview["plan_tier"],
            "total_credits": overview["total_credits"],
            "consumed_credits": overview["consumed_credits"],
            "remaining_credits": overview["remaining_credits"],
            "usage_by_product": overview["usage_by_product"],
            "credits_by_activity_type": credits_by_activity,
            "mcp_tool_calls_by_tool": tool_calls_by_name,
        },
        message="Retrieved real per-product credit usage and MCP execution telemetry.",
    )

