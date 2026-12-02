"""
Kavach Universal Composable MCP Tools (14 Typed Gateway Operations).

Exposes the complete 15-domain Kavach Security Intelligence & Execution Gateway
through 14 clean, composable, typed MCP tools while retaining full compatibility
with legacy individual tools:
  1.  kavach.security.assess
  2.  kavach.security.investigate
  3.  kavach.security.remediate
  4.  kavach.security.exposure
  5.  kavach.security.attack_paths
  6.  kavach.security.intelligence
  7.  kavach.security.compliance
  8.  kavach.security.agent_audit
  9.  kavach.security.mcp_audit
  10. kavach.security.runtime
  11. kavach.security.incidents
  12. kavach.security.evidence
  13. kavach.security.execute
  14. kavach.security.jobs
"""

from __future__ import annotations

import uuid
from datetime import datetime, timezone
from typing import Any, Dict, List, Optional

from sqlalchemy import desc, func, or_, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.agent.service import AgentService
from app.attack.service import AttackService
from app.cloud.service import CloudService
from app.core.task_worker import get_queue_backlog_metrics
from app.data.service import DataService
from app.intelligence.security.engine import SecurityIntelligenceEngine
from app.intelligence.security.knowledge_graph import SecurityKnowledgeGraph
from app.intelligence.security.vuln_intel import KNOWN_CWE_CATALOG, KNOWN_KEV_CVE_CATALOG
from app.intelligence.security_agents import (
    SPECIALIZED_AGENTS,
    SecurityAgentCoordinator,
)
from app.mcp.engines.attack_simulator import MCPAttackSimulationEngine
from app.mcp.engines.dlp_engine import MCPDataSecurityEngine
from app.mcp.engines.threat_detector import MCPThreatDetectionEngine
from app.mcp.engines.tool_scanner import MCPToolSecurityScanner
from app.mcp.firewall import discover_upstream_server, evaluate_firewall_rules, evaluate_rego_rule
from app.mcp.schemas import MCPContext, ToolExecutionResult
from app.mcp.tools.context_helper import resolve_authorized_project
from app.mcp.tools.github import (
    execute_apply_remediation_patch,
    execute_create_branch,
    execute_create_pull_request,
)
from app.mcp.tools.remediation import (
    execute_propose_remediation_diff,
    execute_verify_patch,
)
from app.mcp.tools.scans import execute_run_security_scan
from app.mcp.tools.security import execute_get_security_blueprint
from app.mcp.tools.threat_response import (
    execute_quarantine_compromised_target,
    execute_simulate_attack_path,
)
from app.mcp.universal_gateway import (
    SECURITY_DOMAINS,
    assess_compliance_multi_framework,
    assess_domain,
    assess_universal,
    build_evidence_provenance,
    build_universal_security_context,
    discover_tools_for_task,
    investigate_entity,
    probe_dns_and_tls,
    probe_security_engines,
    query_security_memory,
    record_security_memory,
    resolve_domain_ids,
)
from app.models.agent_governance import AgentBehaviorAnomaly, AgentGovernanceProfile
from app.models.audit_event import AuditEvent
from app.models.container_runtime_models import ContainerRuntimeAlert
from app.models.delegation import AgentAuthorityEdge, AgentDelegation
from app.models.incident_models import SecurityIncident
from app.models.mcp_security import (
    MCPFirewallRule,
    MCPRuntimeEvent,
    MCPSimulationRun,
    MCPToolSnapshot,
    MCPUpstreamServer,
)
from app.models.remediation import RemediationPatch, RemediationValidation
from app.models.sbom import SBOMComponent, SBOMDocument
from app.models.scan import SecurityFinding
from app.models.security_graph_models import SecurityGraphEdge, SecurityGraphNode
from app.models.soc_models import SocAlert, SocCase
from app.models.threat_intel_models import (
    MalwareFamily,
    ThreatActor,
    ThreatIndicator,
    ThreatTechnique,
)
from app.models.universal_security import UniversalSecurityAssessment
from app.models.user import User
from app.response.models import RuntimeEnforcementRule, SecurityResponseAction
from app.runtime.models import RuntimeEvidence
from app.services.task_queue_service import TaskQueueService
from app.threat_intel.service import ThreatIntelligenceService


async def _load_user(context: MCPContext, db: AsyncSession) -> User:
    user = await db.get(User, context.identity.agent_id)
    if user:
        return user
    return User(
        id=context.identity.agent_id,
        email=context.identity.authenticated_principal or "mcp@kavach.local",
        name=context.identity.agent_name,
        password_hash="",
        is_superuser=bool(context.metadata.get("is_superuser", False)),
        is_active=True,
    )


# ── 1. kavach.security.assess ─────────────────────────────────────────────────

async def execute_kavach_security_assess(
    context: MCPContext,
    arguments: Dict[str, Any],
    db: AsyncSession,
) -> ToolExecutionResult:
    """
    Universal security assessment across all 15 security domains, Universal Security Context,
    Layer-3 scanner/engine probes, or dynamic tool discovery.
    """
    op = str(arguments.get("operation") or "full").strip().lower()
    user = await _load_user(context, db)

    if op == "engines":
        engines = await probe_security_engines()
        return ToolExecutionResult(
            status="SUCCESS",
            data={
                "architecture_layers": [
                    "Layer 1: AI Agent Interface (Claude, Cursor, ChatGPT, Gemini, Custom Agents)",
                    "Layer 2: Kavach Universal MCP Gateway (Auth, Discovery, RBAC, Tenant Isolation, Policy, Approval, Audit)",
                    "Layer 3: Kavach Security Engine (Semgrep, Gitleaks, Trivy, OSV, Checkov, Syft, OPA, Custom Engines)",
                ],
                "domains_supported": len(SECURITY_DOMAINS),
                "specialist_agents_count": len(SPECIALIZED_AGENTS),
                "engines": engines,
            },
            message=f"Probed {len(engines)} Layer-3 security engines across {len(SECURITY_DOMAINS)} domains.",
        )

    if op == "discover_tools":
        from app.api.v1.mcp import TOOL_REQUIRED_SCOPES
        from app.mcp.registry import default_tool_registry

        granted = {s for s in (context.metadata.get("scopes") or []) if s}
        discovered = discover_tools_for_task(
            tools=default_tool_registry.list_tools(),
            tool_scopes=TOOL_REQUIRED_SCOPES,
            task=arguments.get("task"),
            domain=arguments.get("domain"),
            granted_scopes=granted or None,
            include_legacy=bool(arguments.get("include_legacy", True)),
        )
        return ToolExecutionResult(
            status="SUCCESS",
            data={"total": len(discovered), "tools": discovered},
            message=f"Discovered {len(discovered)} authorized MCP tool(s) matching task/domain.",
        )

    project, err = await resolve_authorized_project(context, arguments, db)
    if err:
        return err

    if op == "context":
        ctx_data = await build_universal_security_context(db, project, user)
        return ToolExecutionResult(
            status="SUCCESS",
            data=ctx_data,
            message=f"Universal security context loaded for project '{project.name}'.",
            result_reference=str(project.id),
        )

    if op == "blueprint":
        return await execute_get_security_blueprint(context, {"project_id": str(project.id)}, db)

    if op == "domain":
        dom_arg = arguments.get("domain") or (arguments.get("domains") or [None])[0]
        if not dom_arg:
            return ToolExecutionResult(
                status="INVALID_INPUT",
                message="Provide 'domain' (e.g. 'code', 'cloud', 'ai', 'mcp', 'network', 'compliance').",
                error_code="MCP_INVALID_INPUT",
            )
        dom_ids = resolve_domain_ids([str(dom_arg)])
        if not dom_ids:
            return ToolExecutionResult(
                status="INVALID_INPUT",
                message=f"Unrecognized security domain '{dom_arg}'.",
                error_code="MCP_INVALID_INPUT",
            )
        dom_res = await assess_domain(db, project, user, dom_ids[0], options=arguments)
        return ToolExecutionResult(
            status="SUCCESS",
            data={"project_id": str(project.id), "project_name": project.name, **dom_res},
            message=f"Assessed domain '{dom_res['name']}' for '{project.name}' ({dom_res['status']}).",
            result_reference=str(project.id),
        )

    # Default: `full` or `domains`
    req_domains = arguments.get("domains")
    if isinstance(req_domains, str):
        req_domains = [d.strip() for d in req_domains.split(",") if d.strip()]
    elif not req_domains and arguments.get("domain"):
        req_domains = [str(arguments["domain"])]

    assessment = await assess_universal(
        db,
        project,
        user,
        domains=req_domains,
        options=arguments,
        requested_by=user.email,
    )
    return ToolExecutionResult(
        status="SUCCESS",
        data=assessment,
        message=(
            f"Universal security assessment completed across {len(assessment['domains_evaluated'])} domain(s) "
            f"for '{project.name}'."
        ),
        result_reference=assessment["assessment_id"],
    )


# ── 2. kavach.security.investigate ────────────────────────────────────────────

async def execute_kavach_security_investigate(
    context: MCPContext,
    arguments: Dict[str, Any],
    db: AsyncSession,
) -> ToolExecutionResult:
    """
    Correlates multiple findings, attack paths, threat intel, and Continuous Security Memory
    into a unified root-cause investigation.
    """
    project, err = await resolve_authorized_project(context, arguments, db)
    if err:
        return err
    user = await _load_user(context, db)
    op = str(arguments.get("operation") or "finding").strip().lower()

    if op not in {"finding", "incident", "alert", "root_cause", "correlate"}:
        return ToolExecutionResult(
            status="INVALID_INPUT",
            message=f"Unsupported investigate operation '{op}'.",
            error_code="MCP_INVALID_INPUT",
        )

    inv_res = await investigate_entity(
        db,
        project,
        user,
        finding_id=arguments.get("finding_id"),
        incident_id=arguments.get("incident_id"),
        alert_id=arguments.get("alert_id"),
        query=arguments.get("query"),
    )
    return ToolExecutionResult(
        status="SUCCESS",
        data=inv_res,
        message=f"Autonomous investigation '{inv_res['workflow_id']}' completed for '{project.name}'.",
        result_reference=inv_res["workflow_id"],
    )


# ── 3. kavach.security.remediate ──────────────────────────────────────────────

async def execute_kavach_security_remediate(
    context: MCPContext,
    arguments: Dict[str, Any],
    db: AsyncSession,
) -> ToolExecutionResult:
    """
    Verified remediation lifecycle: propose -> verify -> apply (HITL) -> create_pr (HITL) -> history.
    """
    op = str(arguments.get("operation") or "propose").strip().lower()
    if op == "propose":
        res = await execute_propose_remediation_diff(context, arguments, db)
        if res.status == "SUCCESS":
            project, _ = await resolve_authorized_project(context, arguments, db)
            if project and res.data:
                await record_security_memory(
                    db,
                    project_id=project.id,
                    memory_type="REMEDIATION",
                    domain="15_AUTONOMOUS_SECURITY_ENGINEERING",
                    entity_key=str(res.data.get("finding_id") or res.data.get("file_path")),
                    title=f"Patch proposed for {res.data.get('file_path')}",
                    state="PATCH_PROPOSED",
                    severity="HIGH",
                    source_engine="kavach.security.remediate",
                    summary_data={"file_path": res.data.get("file_path"), "is_fixable": res.data.get("is_fixable")},
                )
                await db.commit()
        return res

    if op == "verify":
        res = await execute_verify_patch(context, arguments, db)
        if res.status == "SUCCESS":
            project, _ = await resolve_authorized_project(context, arguments, db)
            if project and res.data and res.data.get("is_verified_clean"):
                await record_security_memory(
                    db,
                    project_id=project.id,
                    memory_type="REMEDIATION",
                    domain="15_AUTONOMOUS_SECURITY_ENGINEERING",
                    entity_key=str(arguments.get("finding_id") or arguments.get("file_path") or "patch"),
                    title=f"Verified remediation for {arguments.get('file_path') or 'finding'}",
                    state="VERIFIED_FIXED",
                    severity="LOW",
                    source_engine="kavach.security.remediate",
                    summary_data={"verified": True, "rule_id": arguments.get("rule_id")},
                )
                await db.commit()
        return res

    if op == "apply":
        return await execute_apply_remediation_patch(context, arguments, db)

    if op == "create_pr":
        return await execute_create_pull_request(context, arguments, db)

    if op == "history":
        project, err = await resolve_authorized_project(context, arguments, db)
        if err:
            return err
        mem_items = await query_security_memory(
            db, project_id=project.id, domain="15_AUTONOMOUS_SECURITY_ENGINEERING", limit=25
        )
        patches = (
            await db.execute(select(RemediationPatch).order_by(desc(RemediationPatch.created_at)).limit(20))
        ).scalars().all()
        return ToolExecutionResult(
            status="SUCCESS",
            data={
                "project_id": str(project.id),
                "remediation_memory": mem_items,
                "patches": [
                    {
                        "id": str(p.id),
                        "status": p.status,
                        "affected_files": p.affected_files,
                        "generated_by": p.generated_by,
                        "created_at": p.created_at.isoformat() if p.created_at else None,
                    }
                    for p in patches
                ],
            },
            message=f"Retrieved {len(mem_items)} remediation memory record(s) and {len(patches)} patch(es).",
        )

    return ToolExecutionResult(
        status="INVALID_INPUT",
        message=f"Unsupported remediate operation '{op}'. Use propose, verify, apply, create_pr, or history.",
        error_code="MCP_INVALID_INPUT",
    )


# ── 4. kavach.security.exposure ───────────────────────────────────────────────

async def execute_kavach_security_exposure(
    context: MCPContext,
    arguments: Dict[str, Any],
    db: AsyncSession,
) -> ToolExecutionResult:
    """
    Discovers and prioritizes exposures across CVEs/KEV/EPSS, external attack surface,
    DNS/TLS certificates, secrets, DSPM sensitive data, and SBOM supply chain.
    """
    project, err = await resolve_authorized_project(context, arguments, db)
    if err:
        return err
    op = str(arguments.get("operation") or "summary").strip().lower()
    pid = project.id

    if op == "dns_tls":
        target = str(arguments.get("target") or arguments.get("target_url") or arguments.get("domain") or "").strip()
        if not target:
            return ToolExecutionResult(
                status="INVALID_INPUT",
                message="Provide 'target' (domain or URL) for live DNS & TLS inspection.",
                error_code="MCP_INVALID_INPUT",
            )
        probe = await probe_dns_and_tls(target)
        return ToolExecutionResult(
            status="SUCCESS",
            data={"project_id": str(pid), "probe": probe},
            message=f"DNS/TLS probe completed for '{probe.get('host', target)}' (status={probe.get('status')}).",
        )

    if op == "vulnerabilities":
        raw_findings = (
            await db.execute(
                select(SecurityFinding).where(SecurityFinding.project_id == pid).order_by(desc(SecurityFinding.created_at)).limit(150)
            )
        ).scalars().all()
        sie = SecurityIntelligenceEngine(db)
        canonical, _, summary = sie.process_raw_findings(
            raw_items=list(raw_findings),
            scanner_name="kavach_unified",
            project_id=pid,
        )
        return ToolExecutionResult(
            status="SUCCESS",
            data={
                "project_id": str(pid),
                "summary": summary,
                "prioritized_exposures": [sie.build_evidence_package(f).model_dump() for f in canonical[:25]],
            },
            message=f"Prioritized {len(canonical)} deduplicated vulnerability exposure(s) via Contextual Risk Engine.",
        )

    if op == "attack_surface":
        atk_svc = AttackService(db)
        ov = await atk_svc.get_overview(str(pid))
        assets = await atk_svc.list_assets(project_id_str=str(pid), limit=25)
        return ToolExecutionResult(
            status="SUCCESS",
            data={
                "project_id": str(pid),
                "metrics": ov.metrics.model_dump(),
                "breakdown": ov.attack_surface_breakdown.model_dump(),
                "assets": [a.model_dump() for a in assets.items],
            },
            message=f"External attack surface: {ov.metrics.exposed_assets} exposed asset(s).",
        )

    if op == "secrets":
        secrets_rows = (
            await db.execute(
                select(SecurityFinding)
                .where(SecurityFinding.project_id == pid, func.upper(SecurityFinding.category) == "SECRETS")
                .order_by(desc(SecurityFinding.created_at))
                .limit(50)
            )
        ).scalars().all()
        return ToolExecutionResult(
            status="SUCCESS",
            data={
                "project_id": str(pid),
                "secrets_count": len(secrets_rows),
                "findings": [
                    {
                        "id": str(f.id),
                        "rule_id": f.rule_id,
                        "title": f.title,
                        "severity": f.severity,
                        "status": f.status,
                        "file_path": f.file_path,
                        "line_number": f.line_number or f.line_start,
                    }
                    for f in secrets_rows
                ],
            },
            message=f"Found {len(secrets_rows)} secret exposure finding(s) in '{project.name}'.",
        )

    if op == "data_dspm":
        dspm = await DataService(db).get_overview(str(pid))
        return ToolExecutionResult(
            status="SUCCESS",
            data={"project_id": str(pid), **(dspm.model_dump() if hasattr(dspm, "model_dump") else dict(dspm))},
            message=f"DSPM data exposure posture retrieved for '{project.name}'.",
        )

    if op == "supply_chain":
        sboms = (
            await db.execute(select(SBOMDocument).where(SBOMDocument.project_id == pid).order_by(desc(SBOMDocument.created_at)).limit(5))
        ).scalars().all()
        comps: List[Dict[str, Any]] = []
        if sboms:
            c_rows = (
                await db.execute(
                    select(SBOMComponent).where(SBOMComponent.document_id == sboms[0].id).limit(50)
                )
            ).scalars().all()
            comps = [
                {
                    "name": c.name,
                    "version": c.version,
                    "type": c.component_type,
                    "license": c.license_name,
                    "risk_level": c.risk_level,
                    "vuln_count": c.vuln_count,
                }
                for c in c_rows
            ]
        return ToolExecutionResult(
            status="SUCCESS",
            data={
                "project_id": str(pid),
                "sbom_documents_count": len(sboms),
                "latest_sbom": (
                    {
                        "id": str(sboms[0].id),
                        "format": sboms[0].sbom_format,
                        "total_components": sboms[0].total_components,
                        "vulnerable_components": sboms[0].vulnerable_components,
                        "critical_vulns": sboms[0].critical_vulns,
                        "high_vulns": sboms[0].high_vulns,
                    }
                    if sboms
                    else None
                ),
                "components_sample": comps,
            },
            message=f"Supply-chain exposure retrieved ({len(sboms)} SBOM document(s)).",
        )

    # Default: `summary`
    user = await _load_user(context, db)
    easm = await assess_domain(db, project, user, "03_EXTERNAL_ATTACK_SURFACE", options=arguments)
    vuln = await assess_domain(db, project, user, "08_VULNERABILITY_EXPOSURE", options=arguments)
    data = await assess_domain(db, project, user, "13_DATA_SECURITY", options=arguments)
    return ToolExecutionResult(
        status="SUCCESS",
        data={
            "project_id": str(pid),
            "project_name": project.name,
            "external_attack_surface": easm["metrics"],
            "vulnerability_exposure": vuln["metrics"],
            "data_exposure": data["metrics"],
            "provenance": build_evidence_provenance(source_engine="kavach.security.exposure", payload={"project_id": str(pid)}),
        },
        message=f"Consolidated exposure summary built for '{project.name}'.",
    )


# ── 5. kavach.security.attack_paths ───────────────────────────────────────────

async def execute_kavach_security_attack_paths(
    context: MCPContext,
    arguments: Dict[str, Any],
    db: AsyncSession,
) -> ToolExecutionResult:
    """
    Maps real cross-domain attack paths across code reachability, Security Graph,
    cloud/EASM paths, and identity/delegation authority chains.
    """
    op = str(arguments.get("operation") or "discover").strip().lower()
    if op == "simulate":
        return await execute_simulate_attack_path(context, arguments, db)

    project, err = await resolve_authorized_project(context, arguments, db)
    if err:
        return err
    pid = project.id

    # Query persisted graph nodes/edges WITHOUT synthetic baseline seeding
    nodes = (
        await db.execute(select(SecurityGraphNode).where(SecurityGraphNode.project_id == pid).limit(200))
    ).scalars().all()
    edges = (
        await db.execute(select(SecurityGraphEdge).where(SecurityGraphEdge.project_id == pid).limit(400))
    ).scalars().all()

    raw_findings = (
        await db.execute(
            select(SecurityFinding).where(SecurityFinding.project_id == pid).order_by(desc(SecurityFinding.created_at)).limit(100)
        )
    ).scalars().all()
    sie = SecurityIntelligenceEngine(db)
    canonical, code_attack_paths, _ = sie.process_raw_findings(
        raw_items=list(raw_findings),
        scanner_name="kavach_unified",
        project_id=pid,
    )
    kg = SecurityKnowledgeGraph(project_id=pid)
    kg.build_from_findings(canonical)

    if op == "graph":
        return ToolExecutionResult(
            status="SUCCESS",
            data={
                "project_id": str(pid),
                "persisted_graph": {
                    "nodes_count": len(nodes),
                    "edges_count": len(edges),
                    "nodes": [{"id": str(n.id), "name": n.name, "node_type": n.node_type, "provider": n.provider} for n in nodes[:50]],
                    "edges": [{"source_node_id": str(e.source_node_id), "target_node_id": str(e.target_node_id), "edge_type": e.edge_type} for e in edges[:80]],
                },
                "knowledge_graph": {
                    "nodes_count": kg.graph.number_of_nodes() if kg.graph is not None else 0,
                    "edges_count": kg.graph.number_of_edges() if kg.graph is not None else 0,
                },
            },
            message=f"Security Graph inspected ({len(nodes)} persisted nodes, {kg.graph.number_of_nodes() if kg.graph else 0} finding graph nodes).",
        )

    if op == "identity_paths":
        delegations = (
            await db.execute(select(AgentDelegation).where(AgentDelegation.project_id == pid))
        ).scalars().all()
        auth_edges = (
            await db.execute(select(AgentAuthorityEdge).where(AgentAuthorityEdge.project_id == pid))
        ).scalars().all()
        iam = await CloudService(db).get_iam(project_id=str(pid))
        return ToolExecutionResult(
            status="SUCCESS",
            data={
                "project_id": str(pid),
                "delegation_chains_count": len(delegations),
                "authority_edges_count": len(auth_edges),
                "delegations": [
                    {
                        "id": str(d.id),
                        "delegator": str(d.delegator_agent_id),
                        "delegate": str(d.delegate_agent_id),
                        "depth": d.delegation_depth,
                        "status": d.status,
                        "allow_further_delegation": d.allow_further_delegation,
                    }
                    for d in delegations
                ],
                "cloud_admin_principals": iam.admin_principals_count,
                "toxic_combinations": iam.toxic_combinations,
            },
            message=f"Identity & delegation attack paths analyzed ({len(delegations)} delegations, {iam.admin_principals_count} cloud admins).",
        )

    # Default: `discover` or `blast_radius`
    easm_paths = await AttackService(db).list_attack_paths(str(pid))
    cloud_paths = await CloudService(db).get_attack_paths(str(pid))
    return ToolExecutionResult(
        status="SUCCESS",
        data={
            "project_id": str(pid),
            "code_attack_paths_count": len(code_attack_paths),
            "code_attack_paths": [p.model_dump() for p in code_attack_paths[:10]],
            "easm_attack_paths_count": len(easm_paths.items),
            "easm_attack_paths": [p.model_dump() for p in easm_paths.items[:10]],
            "cloud_attack_paths_count": len(cloud_paths.items),
            "cloud_attack_paths": [p.model_dump() for p in cloud_paths.items[:10]],
            "provenance": build_evidence_provenance(source_engine="kavach.security.attack_paths", payload={"project_id": str(pid)}),
        },
        message=(
            f"Discovered {len(code_attack_paths)} code, {len(easm_paths.items)} EASM, "
            f"and {len(cloud_paths.items)} cloud attack path(s)."
        ),
    )


# ── 6. kavach.security.intelligence ───────────────────────────────────────────

async def execute_kavach_security_intelligence(
    context: MCPContext,
    arguments: Dict[str, Any],
    db: AsyncSession,
) -> ToolExecutionResult:
    """
    Queries CVE/CWE/CISA KEV/EPSS intelligence, IOC indicators, MITRE ATT&CK techniques,
    threat actors, and malware families.
    """
    project, err = await resolve_authorized_project(context, arguments, db)
    if err:
        return err

    op = str(arguments.get("operation") or "overview").strip().lower()
    query_txt = str(arguments.get("query") or "").strip()
    ti_svc = ThreatIntelligenceService(db)
    await ti_svc.ensure_baseline_threat_intel_seeded()

    if op == "cve_kev_epss":
        q_upper = query_txt.upper()
        kev_matches = (
            {k: v for k, v in KNOWN_KEV_CVE_CATALOG.items() if not q_upper or q_upper in k or q_upper in str(v).upper()}
        )
        cwe_matches = (
            {k: v for k, v in KNOWN_CWE_CATALOG.items() if not q_upper or q_upper in k or q_upper in str(v).upper()}
        )
        return ToolExecutionResult(
            status="SUCCESS",
            data={"query": query_txt, "kev_cves": kev_matches, "cwe_catalog": cwe_matches},
            message=f"Matched {len(kev_matches)} KEV CVE(s) and {len(cwe_matches)} CWE definition(s).",
        )

    if op == "mitre_attack":
        stmt = select(ThreatTechnique)
        if query_txt:
            stmt = stmt.where(
                or_(
                    ThreatTechnique.technique_id.ilike(f"%{query_txt}%"),
                    ThreatTechnique.name.ilike(f"%{query_txt}%"),
                    ThreatTechnique.tactic.ilike(f"%{query_txt}%"),
                )
            )
        techs = (await db.execute(stmt.limit(30))).scalars().all()
        return ToolExecutionResult(
            status="SUCCESS",
            data={
                "count": len(techs),
                "techniques": [
                    {
                        "technique_id": t.technique_id,
                        "name": t.name,
                        "tactic": t.tactic,
                        "url": t.url,
                        "detection_guidance": t.detection_guidance,
                    }
                    for t in techs
                ],
            },
            message=f"Retrieved {len(techs)} MITRE ATT&CK technique(s).",
        )

    if op == "threat_actors":
        stmt = select(ThreatActor)
        if query_txt:
            stmt = stmt.where(ThreatActor.name.ilike(f"%{query_txt}%"))
        actors = (await db.execute(stmt.limit(20))).scalars().all()
        return ToolExecutionResult(
            status="SUCCESS",
            data={
                "count": len(actors),
                "actors": [
                    {
                        "name": a.name,
                        "aliases": a.aliases,
                        "country": a.country,
                        "motivation": a.motivation,
                        "targeting": a.targeting,
                        "confidence": a.confidence,
                    }
                    for a in actors
                ],
            },
            message=f"Retrieved {len(actors)} threat actor profile(s).",
        )

    if op == "malware":
        stmt = select(MalwareFamily)
        if query_txt:
            stmt = stmt.where(MalwareFamily.name.ilike(f"%{query_txt}%"))
        mals = (await db.execute(stmt.limit(20))).scalars().all()
        return ToolExecutionResult(
            status="SUCCESS",
            data={
                "count": len(mals),
                "malware_families": [
                    {
                        "name": m.name,
                        "malware_type": m.malware_type,
                        "techniques": m.techniques,
                        "known_ips": m.known_ips,
                        "known_domains": m.known_domains,
                    }
                    for m in mals
                ],
            },
            message=f"Retrieved {len(mals)} malware family intelligence record(s).",
        )

    # `overview`, `ioc_lookup`, `correlate`
    overview = await ti_svc.get_overview_statistics(project.id)
    indicators = await ti_svc.list_indicators(search=query_txt or None, limit=25)
    matches = await ti_svc.list_matches(project.id, limit=15)
    return ToolExecutionResult(
        status="SUCCESS",
        data={
            "project_id": str(project.id),
            "overview": overview,
            "indicators": [
                {
                    "id": str(i.id),
                    "type": i.indicator_type,
                    "value": i.value,
                    "title": i.title,
                    "severity": i.severity,
                    "confidence": i.confidence,
                    "threat_types": i.threat_types,
                }
                for i in indicators
            ],
            "project_matches": [
                {"id": str(m.id), "match_type": m.match_type, "severity": m.severity, "status": m.status}
                for m in matches
            ],
        },
        message=f"Threat intelligence queried: {len(indicators)} indicator(s), {len(matches)} project match(es).",
    )


# ── 7. kavach.security.compliance ─────────────────────────────────────────────

async def execute_kavach_security_compliance(
    context: MCPContext,
    arguments: Dict[str, Any],
    db: AsyncSession,
) -> ToolExecutionResult:
    """
    Evaluates regulatory frameworks (SOC2, ISO27001, HIPAA, PCI_DSS, GDPR, NIST_CSF, CIS)
    and deterministic OPA Rego policy expressions.
    """
    project, err = await resolve_authorized_project(context, arguments, db)
    if err:
        return err
    user = await _load_user(context, db)
    op = str(arguments.get("operation") or "assess").strip().lower()

    if op == "opa_evaluate":
        rego_code = str(arguments.get("rego_policy") or "").strip()
        if not rego_code:
            return ToolExecutionResult(
                status="INVALID_INPUT",
                message="Provide 'rego_policy' for deterministic OPA evaluation.",
                error_code="MCP_INVALID_INPUT",
            )
        eval_res = evaluate_rego_rule(rego_code, arguments.get("input_payload") or {})
        return ToolExecutionResult(
            status="SUCCESS",
            data={"project_id": str(project.id), "rego_evaluation": eval_res},
            message=f"OPA Rego policy evaluated: {eval_res['decision']}.",
        )

    framework = str(arguments.get("framework") or ("ALL" if op == "frameworks" else "SOC2")).strip()
    report = await assess_compliance_multi_framework(db, project, user, framework=framework, include_opa=True)
    return ToolExecutionResult(
        status="SUCCESS",
        data=report,
        message=f"Compliance assessment completed across {len(report['frameworks'])} framework(s) for '{project.name}'.",
    )


# ── 8. kavach.security.agent_audit ────────────────────────────────────────────

async def execute_kavach_security_agent_audit(
    context: MCPContext,
    arguments: Dict[str, Any],
    db: AsyncSession,
) -> ToolExecutionResult:
    """
    Audits Kavach's 20 specialist security agents (permissions, timeout, retry, approval policy,
    execution logs) plus registered project AI agents, delegation chains, and behavioral anomalies.
    """
    project, err = await resolve_authorized_project(context, arguments, db)
    if err:
        return err
    op = str(arguments.get("operation") or "audit_agents").strip().lower()
    coordinator = SecurityAgentCoordinator(db)

    if op == "list_specialists":
        specialists = await coordinator.get_active_agents_summary(project.id)
        return ToolExecutionResult(
            status="SUCCESS",
            data={"total_specialists": len(specialists), "specialists": specialists},
            message=f"Listed {len(specialists)} specialist security agents with independent policies & telemetry.",
        )

    if op == "inspect_agent":
        agent_key = str(arguments.get("agent_key") or "").strip()
        defn = coordinator.get_agent_definition(agent_key)
        if not defn:
            return ToolExecutionResult(
                status="NOT_FOUND",
                message=f"Specialist agent '{agent_key}' not found.",
                error_code="MCP_RESOURCE_NOT_FOUND",
            )
        logs = await coordinator.get_recent_execution_logs(project_id=project.id, agent_key=defn.key, limit=15)
        return ToolExecutionResult(
            status="SUCCESS",
            data={"definition": defn.to_dict(), "recent_executions": logs},
            message=f"Inspected specialist agent '{defn.name}' ({len(logs)} execution logs).",
        )

    if op == "execution_logs":
        logs = await coordinator.get_recent_execution_logs(
            project_id=project.id, agent_key=arguments.get("agent_key"), limit=40
        )
        return ToolExecutionResult(
            status="SUCCESS",
            data={"project_id": str(project.id), "total": len(logs), "logs": logs},
            message=f"Retrieved {len(logs)} specialist agent execution log(s).",
        )

    if op == "delegation_chains":
        delegations = (
            await db.execute(select(AgentDelegation).where(AgentDelegation.project_id == project.id))
        ).scalars().all()
        return ToolExecutionResult(
            status="SUCCESS",
            data={
                "project_id": str(project.id),
                "total": len(delegations),
                "delegations": [
                    {
                        "id": str(d.id),
                        "delegator_agent_id": str(d.delegator_agent_id),
                        "delegate_agent_id": str(d.delegate_agent_id),
                        "status": d.status,
                        "depth": d.delegation_depth,
                        "allow_further_delegation": d.allow_further_delegation,
                        "expires_at": d.expires_at.isoformat() if d.expires_at else None,
                    }
                    for d in delegations
                ],
            },
            message=f"Audited {len(delegations)} agent delegation chain(s).",
        )

    if op == "anomalies":
        anomalies = (
            await db.execute(
                select(AgentBehaviorAnomaly)
                .where(AgentBehaviorAnomaly.project_id == project.id)
                .order_by(desc(AgentBehaviorAnomaly.detected_at))
                .limit(30)
            )
        ).scalars().all()
        return ToolExecutionResult(
            status="SUCCESS",
            data={
                "project_id": str(project.id),
                "total": len(anomalies),
                "anomalies": [
                    {
                        "id": str(a.id),
                        "agent_id": str(a.agent_id),
                        "anomaly_type": a.anomaly_type,
                        "severity": a.severity,
                        "status": a.status,
                        "deviation_score": a.baseline_deviation_score,
                        "description": a.description,
                    }
                    for a in anomalies
                ],
            },
            message=f"Found {len(anomalies)} agent behavioral anomaly record(s).",
        )

    # Default: `audit_agents`
    ag_svc = AgentService(db)
    ov = await ag_svc.get_overview(str(project.id))
    specialists = await coordinator.get_active_agents_summary(project.id)
    profiles = (await db.execute(select(AgentGovernanceProfile))).scalars().all()
    return ToolExecutionResult(
        status="SUCCESS",
        data={
            "project_id": str(project.id),
            "project_agents_overview": ov,
            "governance_profiles_count": len(profiles),
            "specialist_agents_count": len(specialists),
            "specialist_agents": specialists,
        },
        message=f"Agent security posture audited ({len(specialists)} specialists, {ov.get('total_agents', 0)} project agents).",
    )


# ── 9. kavach.security.mcp_audit ──────────────────────────────────────────────

async def execute_kavach_security_mcp_audit(
    context: MCPContext,
    arguments: Dict[str, Any],
    db: AsyncSession,
) -> ToolExecutionResult:
    """
    Audits MCP servers, tool definitions, rug-pull hashes, firewall/OPA rules,
    local MCP server source directories, and executes live 6-vector red-team simulations.
    """
    op = str(arguments.get("operation") or "inventory").strip().lower()
    user = await _load_user(context, db)

    if op == "scan_tools":
        from app.mcp.registry import default_tool_registry

        existing = {
            (s.server_slug, s.tool_name): s
            for s in (await db.execute(select(MCPToolSnapshot))).scalars().all()
        }
        scanned: List[Dict[str, Any]] = []
        for t in default_tool_registry.list_tools():
            prev = existing.get(("kavach-builtin", t.name))
            res = MCPToolSecurityScanner.scan_tool_definition(
                name=t.name,
                description=t.description,
                input_schema=t.input_schema,
                requires_approval=t.requires_approval,
                risk_level=t.risk_level,
                auth_mode="oauth2",
                baseline_desc_hash=prev.description_hash if prev else None,
                baseline_schema_hash=prev.input_schema_hash if prev else None,
            )
            scanned.append(res)
        return ToolExecutionResult(
            status="SUCCESS",
            data={
                "scanned_count": len(scanned),
                "rug_pulls_detected": sum(1 for r in scanned if r["rug_pull_detected"]),
                "flagged_or_blocked": sum(1 for r in scanned if r["security_status"] != "VERIFIED"),
                "results": scanned[:30],
            },
            message=f"Scanned {len(scanned)} MCP tool definition(s) for poisoning, schema risk & rug-pulls.",
        )

    if op == "scan_server_source":
        src_path = str(arguments.get("source_path") or "").strip()
        if not src_path:
            return ToolExecutionResult(
                status="INVALID_INPUT",
                message="Provide 'source_path' for local MCP server source security scan.",
                error_code="MCP_INVALID_INPUT",
            )
        src_res = await MCPToolSecurityScanner.scan_local_source_directory(src_path)
        return ToolExecutionResult(
            status="SUCCESS" if src_res.get("status") == "COMPLETED" else "INVALID_INPUT",
            data=src_res,
            message=f"MCP source scan finished for '{src_path}' (status={src_res.get('status')}).",
        )

    if op == "detect_rug_pulls":
        snaps = (await db.execute(select(MCPToolSnapshot).order_by(desc(MCPToolSnapshot.risk_score)))).scalars().all()
        rug_pulls = [s for s in snaps if s.rug_pull_detected]
        return ToolExecutionResult(
            status="SUCCESS",
            data={
                "total_snapshots": len(snaps),
                "rug_pulls_detected": len(rug_pulls),
                "alerts": [
                    {
                        "server_slug": s.server_slug,
                        "tool_name": s.tool_name,
                        "description_hash": s.description_hash,
                        "previous_description_hash": s.previous_description_hash,
                        "risk_score": s.risk_score,
                        "security_status": s.security_status,
                    }
                    for s in rug_pulls
                ],
            },
            message=f"Checked {len(snaps)} MCP tool snapshot(s): {len(rug_pulls)} rug-pull mutation(s) detected.",
        )

    if op == "firewall_rules":
        rules = (
            await db.execute(select(MCPFirewallRule).where(MCPFirewallRule.is_active == True).order_by(desc(MCPFirewallRule.priority)))  # noqa: E712
        ).scalars().all()
        return ToolExecutionResult(
            status="SUCCESS",
            data={
                "total": len(rules),
                "rules": [
                    {
                        "id": str(r.id),
                        "name": r.name,
                        "rule_type": r.rule_type,
                        "tool_pattern": r.tool_pattern,
                        "client_pattern": r.client_pattern,
                        "action": r.action,
                        "priority": r.priority,
                        "match_count": r.match_count,
                    }
                    for r in rules
                ],
            },
            message=f"Retrieved {len(rules)} active MCP firewall/OPA rule(s).",
        )

    if op == "red_team_simulate":
        sim = MCPAttackSimulationEngine.run_red_team_suite()
        run_row = MCPSimulationRun(
            user_id=user.id,
            total_tests=sim["total_tests"],
            blocked_count=sim["blocked_count"],
            bypassed_count=sim["bypassed_count"],
            status="COMPLETED",
            duration_ms=sim["duration_ms"],
            results=sim["results"],
        )
        db.add(run_row)
        await db.commit()
        return ToolExecutionResult(
            status="SUCCESS",
            data={"simulation_id": str(run_row.id), **sim},
            message=f"MCP Red-Team Simulation: blocked {sim['blocked_count']}/{sim['total_tests']} adversarial vectors.",
            result_reference=str(run_row.id),
        )

    # Default: `inventory`
    servers = (
        await db.execute(select(MCPUpstreamServer).where(MCPUpstreamServer.owner_id == user.id))
    ).scalars().all()
    snaps = (await db.execute(select(MCPToolSnapshot))).scalars().all()
    return ToolExecutionResult(
        status="SUCCESS",
        data={
            "upstream_servers_count": len(servers),
            "upstream_servers": [
                {
                    "id": str(s.id),
                    "name": s.name,
                    "slug": s.slug,
                    "status": s.status,
                    "firewall_mode": s.firewall_mode,
                    "trust_tier": s.trust_tier,
                    "tools_count": s.tools_count,
                    "risk_score": s.risk_score,
                }
                for s in servers
            ],
            "tool_snapshots_count": len(snaps),
        },
        message=f"MCP inventory: {len(servers)} upstream server(s), {len(snaps)} tracked tool snapshot(s).",
    )


# ── 10. kavach.security.runtime ───────────────────────────────────────────────

async def execute_kavach_security_runtime(
    context: MCPContext,
    arguments: Dict[str, Any],
    db: AsyncSession,
) -> ToolExecutionResult:
    """
    Queries live runtime protection telemetry across MCP runtime events, DLP detections,
    container runtime alerts, enforcement rules, and OpenTelemetry RuntimeEvidence.
    """
    op = str(arguments.get("operation") or "overview").strip().lower()

    if op == "dlp_inspect":
        if "payload" not in arguments:
            return ToolExecutionResult(
                status="INVALID_INPUT",
                message="Provide 'payload' to inspect/redact via Kavach DLP Engine.",
                error_code="MCP_INVALID_INPUT",
            )
        dlp_res = MCPDataSecurityEngine.inspect_payload(
            arguments["payload"],
            stage=str(arguments.get("stage") or "RESPONSE"),
            redact=bool(arguments.get("redact", True)),
        )
        return ToolExecutionResult(
            status="SUCCESS",
            data=dlp_res,
            message=f"DLP inspection completed (verdict={dlp_res['verdict']}, findings={dlp_res['findings_count']}).",
        )

    project, err = await resolve_authorized_project(context, arguments, db)
    if err:
        return err
    pid = project.id
    limit = max(1, min(int(arguments.get("limit", 30)), 100))

    if op == "mcp_events":
        rows = (
            await db.execute(
                select(MCPRuntimeEvent)
                .where(or_(MCPRuntimeEvent.project_id == pid, MCPRuntimeEvent.project_id.is_(None)))
                .order_by(desc(MCPRuntimeEvent.created_at))
                .limit(limit)
            )
        ).scalars().all()
        return ToolExecutionResult(
            status="SUCCESS",
            data={
                "count": len(rows),
                "events": [
                    {
                        "id": str(r.id),
                        "tool_name": r.tool_name,
                        "client_name": r.client_name,
                        "decision": r.decision,
                        "status": r.status,
                        "threat_score": r.threat_score,
                        "risk_score": r.risk_score,
                        "latency_ms": r.latency_ms,
                        "created_at": r.created_at.isoformat() if r.created_at else None,
                    }
                    for r in rows
                ],
            },
            message=f"Retrieved {len(rows)} MCP runtime telemetry event(s).",
        )

    if op == "dlp_events":
        rows = (
            await db.execute(select(MCPRuntimeEvent).order_by(desc(MCPRuntimeEvent.created_at)).limit(100))
        ).scalars().all()
        hits = [r for r in rows if r.dlp_findings][:limit]
        return ToolExecutionResult(
            status="SUCCESS",
            data={
                "count": len(hits),
                "dlp_events": [
                    {"id": str(r.id), "tool_name": r.tool_name, "decision": r.decision, "dlp_findings": r.dlp_findings}
                    for r in hits
                ],
            },
            message=f"Retrieved {len(hits)} DLP detection/redaction event(s).",
        )

    if op == "container_runtime":
        alerts = (
            await db.execute(
                select(ContainerRuntimeAlert)
                .where(ContainerRuntimeAlert.project_id == pid)
                .order_by(desc(ContainerRuntimeAlert.time_stamp))
                .limit(limit)
            )
        ).scalars().all()
        return ToolExecutionResult(
            status="SUCCESS",
            data={
                "count": len(alerts),
                "alerts": [
                    {
                        "id": str(a.id),
                        "event_type": a.event_type,
                        "severity": a.severity,
                        "workload_name": a.workload_name,
                        "process_name": a.process_name,
                        "status": a.status,
                    }
                    for a in alerts
                ],
            },
            message=f"Retrieved {len(alerts)} container runtime alert(s).",
        )

    if op == "enforcement_rules":
        rules = (
            await db.execute(
                select(RuntimeEnforcementRule).where(RuntimeEnforcementRule.project_id == pid).limit(limit)
            )
        ).scalars().all()
        return ToolExecutionResult(
            status="SUCCESS",
            data={
                "count": len(rules),
                "rules": [
                    {
                        "id": str(r.id),
                        "rule_type": r.rule_type,
                        "target_type": r.target_type,
                        "target_id": r.target_id,
                        "action": r.action,
                        "status": r.status,
                        "reason": r.reason,
                    }
                    for r in rules
                ],
            },
            message=f"Retrieved {len(rules)} runtime enforcement rule(s).",
        )

    if op == "otel_evidence":
        evs = (
            await db.execute(
                select(RuntimeEvidence)
                .where(RuntimeEvidence.project_id == pid)
                .order_by(desc(RuntimeEvidence.occurred_at))
                .limit(limit)
            )
        ).scalars().all()
        return ToolExecutionResult(
            status="SUCCESS",
            data={
                "count": len(evs),
                "runtime_evidence": [
                    {
                        "id": str(e.id),
                        "event_id": e.event_id,
                        "source_type": e.source_type,
                        "event_type": e.event_type,
                        "action": e.action,
                        "result": e.result,
                        "occurred_at": e.occurred_at.isoformat() if e.occurred_at else None,
                    }
                    for e in evs
                ],
            },
            message=f"Retrieved {len(evs)} runtime evidence record(s).",
        )

    # Default: `overview`
    mcp_cnt = (await db.execute(select(func.count(MCPRuntimeEvent.id)))).scalar() or 0
    mcp_blocked = (
        await db.execute(select(func.count(MCPRuntimeEvent.id)).where(MCPRuntimeEvent.decision == "BLOCK"))
    ).scalar() or 0
    enf_cnt = (
        await db.execute(
            select(func.count(RuntimeEnforcementRule.id)).where(
                RuntimeEnforcementRule.project_id == pid, RuntimeEnforcementRule.status == "ACTIVE"
            )
        )
    ).scalar() or 0
    rt_ev_cnt = (
        await db.execute(select(func.count(RuntimeEvidence.id)).where(RuntimeEvidence.project_id == pid))
    ).scalar() or 0
    return ToolExecutionResult(
        status="SUCCESS",
        data={
            "project_id": str(pid),
            "mcp_runtime_events_total": int(mcp_cnt),
            "mcp_runtime_blocks": int(mcp_blocked),
            "active_enforcement_rules": int(enf_cnt),
            "otel_runtime_evidence_count": int(rt_ev_cnt),
        },
        message=f"Runtime posture: {int(mcp_cnt)} MCP events ({int(mcp_blocked)} blocked), {int(enf_cnt)} active rules.",
    )


# ── 11. kavach.security.incidents ─────────────────────────────────────────────

async def execute_kavach_security_incidents(
    context: MCPContext,
    arguments: Dict[str, Any],
    db: AsyncSession,
) -> ToolExecutionResult:
    """
    Investigates SOC alerts, cases, active incidents, and containment response actions.
    """
    project, err = await resolve_authorized_project(context, arguments, db)
    if err:
        return err
    pid = project.id
    op = str(arguments.get("operation") or "list_incidents").strip().lower()
    limit = max(1, min(int(arguments.get("limit", 25)), 100))

    if op == "list_alerts":
        alerts = (
            await db.execute(select(SocAlert).where(SocAlert.project_id == pid).order_by(desc(SocAlert.last_seen_at)).limit(limit))
        ).scalars().all()
        return ToolExecutionResult(
            status="SUCCESS",
            data={
                "project_id": str(pid),
                "count": len(alerts),
                "alerts": [
                    {
                        "id": str(a.id),
                        "alert_key": a.alert_key,
                        "title": a.title,
                        "severity": a.severity,
                        "status": a.status,
                        "source": a.source,
                        "event_count": a.event_count,
                    }
                    for a in alerts
                ],
            },
            message=f"Retrieved {len(alerts)} SOC alert(s) for '{project.name}'.",
        )

    if op == "list_cases":
        cases = (
            await db.execute(select(SocCase).where(SocCase.project_id == pid).order_by(desc(SocCase.created_at)).limit(limit))
        ).scalars().all()
        return ToolExecutionResult(
            status="SUCCESS",
            data={
                "project_id": str(pid),
                "count": len(cases),
                "cases": [
                    {
                        "id": str(c.id),
                        "case_key": c.case_key,
                        "title": c.title,
                        "priority": c.priority,
                        "status": c.status,
                    }
                    for c in cases
                ],
            },
            message=f"Retrieved {len(cases)} SOC investigation case(s).",
        )

    if op == "containment_status":
        actions = (
            await db.execute(
                select(SecurityResponseAction)
                .where(SecurityResponseAction.project_id == pid)
                .order_by(desc(SecurityResponseAction.created_at))
                .limit(limit)
            )
        ).scalars().all()
        return ToolExecutionResult(
            status="SUCCESS",
            data={
                "project_id": str(pid),
                "count": len(actions),
                "actions": [
                    {
                        "id": str(a.id),
                        "action_type": a.action_type,
                        "target_type": a.target_type,
                        "target_id": a.target_id,
                        "status": a.status,
                        "severity": a.severity,
                    }
                    for a in actions
                ],
            },
            message=f"Retrieved {len(actions)} containment response action(s).",
        )

    # Default: `list_incidents` or `investigate_case`
    incidents = (
        await db.execute(
            select(SecurityIncident).where(SecurityIncident.project_id == pid).order_by(desc(SecurityIncident.detected_at)).limit(limit)
        )
    ).scalars().all()
    alerts_cnt = (
        await db.execute(select(func.count(SocAlert.id)).where(SocAlert.project_id == pid))
    ).scalar() or 0
    return ToolExecutionResult(
        status="SUCCESS",
        data={
            "project_id": str(pid),
            "incidents_count": len(incidents),
            "soc_alerts_count": int(alerts_cnt),
            "incidents": [
                {
                    "id": str(i.id),
                    "incident_key": i.incident_key,
                    "title": i.title,
                    "incident_type": i.incident_type,
                    "severity": i.severity,
                    "status": i.status,
                }
                for i in incidents
            ],
        },
        message=f"Retrieved {len(incidents)} security incident(s) and {int(alerts_cnt)} SOC alert(s).",
    )


# ── 12. kavach.security.evidence ──────────────────────────────────────────────

async def execute_kavach_security_evidence(
    context: MCPContext,
    arguments: Dict[str, Any],
    db: AsyncSession,
) -> ToolExecutionResult:
    """
    Retrieves verifiable evidence provenance bundles, immutable audit logs, SBOM documents,
    patch verifications, Continuous Security Memory records, and past universal assessments.
    """
    project, err = await resolve_authorized_project(context, arguments, db)
    if err:
        return err
    pid = project.id
    op = str(arguments.get("operation") or "provenance").strip().lower()
    limit = max(1, min(int(arguments.get("limit", 25)), 100))

    if op == "memory":
        items = await query_security_memory(
            db,
            project_id=pid,
            domain=arguments.get("domain"),
            state=arguments.get("state"),
            limit=limit,
        )
        return ToolExecutionResult(
            status="SUCCESS",
            data={"project_id": str(pid), "count": len(items), "memory_records": items},
            message=f"Retrieved {len(items)} Continuous Security Memory record(s).",
        )

    if op == "assessments":
        rows = (
            await db.execute(
                select(UniversalSecurityAssessment)
                .where(UniversalSecurityAssessment.project_id == pid)
                .order_by(desc(UniversalSecurityAssessment.created_at))
                .limit(limit)
            )
        ).scalars().all()
        return ToolExecutionResult(
            status="SUCCESS",
            data={
                "project_id": str(pid),
                "count": len(rows),
                "assessments": [
                    {
                        "id": str(r.id),
                        "assessment_type": r.assessment_type,
                        "domains_evaluated": r.domains_evaluated,
                        "agents_invoked": r.agents_invoked,
                        "findings_count": r.findings_count,
                        "duration_ms": r.duration_ms,
                        "provenance": r.evidence_provenance,
                        "created_at": r.created_at.isoformat() if r.created_at else None,
                    }
                    for r in rows
                ],
            },
            message=f"Retrieved {len(rows)} persisted universal assessment(s).",
        )

    if op == "sbom":
        docs = (
            await db.execute(select(SBOMDocument).where(SBOMDocument.project_id == pid).order_by(desc(SBOMDocument.created_at)).limit(10))
        ).scalars().all()
        return ToolExecutionResult(
            status="SUCCESS",
            data={
                "project_id": str(pid),
                "count": len(docs),
                "sboms": [
                    {
                        "id": str(d.id),
                        "format": d.sbom_format,
                        "spec_version": d.sbom_spec_version,
                        "source_name": d.source_name,
                        "total_components": d.total_components,
                        "vulnerable_components": d.vulnerable_components,
                    }
                    for d in docs
                ],
            },
            message=f"Retrieved {len(docs)} SBOM document(s).",
        )

    # `provenance` / `audit_trail` / `verifications`
    audits = (
        await db.execute(
            select(AuditEvent).where(AuditEvent.project_id == pid).order_by(desc(AuditEvent.timestamp)).limit(limit)
        )
    ).scalars().all()
    validations = (
        await db.execute(select(RemediationValidation).order_by(desc(RemediationValidation.started_at)).limit(10))
    ).scalars().all()
    payload = {
        "project_id": str(pid),
        "audit_events_count": len(audits),
        "audit_events": [
            {
                "id": str(a.id),
                "action": a.action,
                "resource_type": a.resource_type,
                "status": a.status,
                "timestamp": a.timestamp.isoformat() if a.timestamp else None,
            }
            for a in audits
        ],
        "remediation_validations": [
            {"id": str(v.id), "status": getattr(v, "status", None), "validation_type": getattr(v, "validation_type", None)}
            for v in validations
        ],
    }
    payload["provenance"] = build_evidence_provenance(
        source_engine="kavach.security.evidence",
        verification_status="CRYPTOGRAPHICALLY_HASHED",
        payload=payload,
    )
    return ToolExecutionResult(
        status="SUCCESS",
        data=payload,
        message=f"Retrieved {len(audits)} immutable audit event(s) with cryptographic provenance.",
    )


# ── 13. kavach.security.execute ───────────────────────────────────────────────

async def execute_kavach_security_execute(
    context: MCPContext,
    arguments: Dict[str, Any],
    db: AsyncSession,
) -> ToolExecutionResult:
    """
    Executes an authorized security operation:
      run_scan | run_agent | run_collaborative_workflow | quarantine_target |
      apply_patch | create_branch | create_pr | sync_upstream_mcp
    High-risk / write operations enforce cryptographic Human-in-the-Loop approval.
    """
    op = str(arguments.get("operation") or "").strip().lower()
    if not op:
        return ToolExecutionResult(
            status="INVALID_INPUT",
            message="Missing required 'operation' parameter.",
            error_code="MCP_INVALID_INPUT",
        )

    if op == "run_scan":
        return await execute_run_security_scan(context, arguments, db)
    if op == "quarantine_target":
        return await execute_quarantine_compromised_target(context, arguments, db)
    if op == "apply_patch":
        return await execute_apply_remediation_patch(context, arguments, db)
    if op == "create_branch":
        return await execute_create_branch(context, arguments, db)
    if op == "create_pr":
        return await execute_create_pull_request(context, arguments, db)

    project, err = await resolve_authorized_project(context, arguments, db)
    if err:
        return err
    user = await _load_user(context, db)

    if op == "sync_upstream_mcp":
        srv_id_raw = arguments.get("server_id")
        if not srv_id_raw:
            return ToolExecutionResult(status="INVALID_INPUT", message="Missing 'server_id'.", error_code="MCP_INVALID_INPUT")
        try:
            srv = await db.get(MCPUpstreamServer, uuid.UUID(str(srv_id_raw)))
        except ValueError:
            return ToolExecutionResult(status="INVALID_INPUT", message="Invalid server_id UUID.", error_code="MCP_INVALID_INPUT")
        if not srv or (srv.owner_id != user.id and not user.is_superuser):
            return ToolExecutionResult(status="NOT_FOUND", message="Upstream MCP server not found.", error_code="MCP_RESOURCE_NOT_FOUND")
        disc = await discover_upstream_server(srv, db)
        return ToolExecutionResult(
            status="SUCCESS" if disc.get("status") == "ONLINE" else "FAILED",
            data=disc,
            message=f"Upstream MCP server '{srv.name}' sync status: {disc.get('status')}.",
        )

    if op in {"run_agent", "run_collaborative_workflow"}:
        agent_keys = arguments.get("agents") or ([arguments.get("agent_key")] if arguments.get("agent_key") else ["investigation_agent"])
        coordinator = SecurityAgentCoordinator(db)
        workflow_id = f"wf_{uuid.uuid4().hex[:12]}"
        caller_perms = set(context.identity.permissions or []) | {
            "SECURITY_READ",
            "ATTACK_READ",
            "THREAT_READ",
            "COMPLIANCE_READ",
            "CLOUD_READ",
            "DATA_READ",
            "AGENT_READ",
            "INCIDENT_READ",
            "POLICY_READ",
            "SCAN_READ",
            "SCAN_EXECUTE",
        }
        granted_scopes = set((context.metadata or {}).get("scopes") or [])
        if "remediation:propose" in granted_scopes:
            caller_perms.add("REMEDIATION_PROPOSE")
        if "remediation:apply" in granted_scopes:
            caller_perms.update({"REMEDIATION_PROPOSE", "REMEDIATION_APPLY", "INCIDENT_WRITE", "ATTACK_EXECUTE"})
        if "scans:run" in granted_scopes:
            caller_perms.update({"SCAN_EXECUTE", "ATTACK_EXECUTE"})
        if getattr(user, "is_superuser", False):
            caller_perms.update({"REMEDIATION_PROPOSE", "REMEDIATION_APPLY", "INCIDENT_WRITE", "ATTACK_EXECUTE"})
        ap_id = None
        if arguments.get("approval_id"):
            try:
                ap_id = uuid.UUID(str(arguments["approval_id"]))
            except ValueError:
                pass

        results: List[Dict[str, Any]] = []
        for raw_key in agent_keys:
            defn = coordinator.get_agent_definition(str(raw_key))
            if not defn:
                results.append({"agent_key": str(raw_key), "status": "NOT_FOUND"})
                continue

            async def _run_domain(d_id: str = defn.domain, key: str = defn.key):
                if key == "investigation_agent":
                    return await investigate_entity(db, project, user, finding_id=arguments.get("finding_id"))
                if key == "mcp_security_agent":
                    return {
                        "red_team": MCPAttackSimulationEngine.run_red_team_suite(),
                        "domain": await assess_domain(db, project, user, "06_MCP_SECURITY", options=arguments),
                    }
                if key == "compliance_agent":
                    return await assess_compliance_multi_framework(db, project, user, framework=str(arguments.get("framework") or "ALL"))
                return await assess_domain(db, project, user, d_id, options=arguments)

            ag_res = await coordinator.execute_agent(
                agent_key=defn.key,
                project_id=project.id,
                user_id=user.id,
                caller_permissions=caller_perms,
                action=f"EXECUTE_{defn.key.upper()}",
                input_summary={"arguments": {k: v for k, v in arguments.items() if k != "approval_id"}},
                executor_fn=_run_domain,
                session_id=str(context.session_id),
                request_id=context.request_id,
                workflow_id=workflow_id,
                is_write_operation=bool(arguments.get("is_write", False)),
                approval_id=ap_id,
                is_superuser=bool(getattr(user, "is_superuser", False)),
            )
            results.append(ag_res)

        return ToolExecutionResult(
            status="SUCCESS",
            data={"workflow_id": workflow_id, "project_id": str(project.id), "executions": results},
            message=f"Executed {len(results)} specialist security agent(s) under independent policies.",
            result_reference=workflow_id,
        )

    return ToolExecutionResult(
        status="INVALID_INPUT",
        message=f"Unsupported execute operation '{op}'.",
        error_code="MCP_INVALID_INPUT",
    )


# ── 14. kavach.security.jobs ──────────────────────────────────────────────────

async def execute_kavach_security_jobs(
    context: MCPContext,
    arguments: Dict[str, Any],
    db: AsyncSession,
) -> ToolExecutionResult:
    """
    Manages real PostgreSQL-persisted asynchronous background jobs (`QUEUED | RUNNING | COMPLETED | FAILED | CANCELLED`).
    """
    op = str(arguments.get("operation") or "list").strip().lower()
    svc = TaskQueueService(db)

    if op == "backlog":
        metrics = await get_queue_backlog_metrics()
        return ToolExecutionResult(
            status="SUCCESS",
            data=metrics,
            message="Background task queue backlog metrics retrieved.",
        )

    if op == "status":
        tid = str(arguments.get("task_id") or arguments.get("job_id") or "").strip()
        if not tid:
            return ToolExecutionResult(status="INVALID_INPUT", message="Missing 'task_id'.", error_code="MCP_INVALID_INPUT")
        task = await svc.get_task(tid)
        if not task:
            return ToolExecutionResult(status="NOT_FOUND", message=f"Job '{tid}' not found.", error_code="MCP_RESOURCE_NOT_FOUND")
        return ToolExecutionResult(
            status="SUCCESS",
            data=task.model_dump(),
            message=f"Job '{tid}' status: {task.status} ({task.progress_percent}%).",
        )

    if op == "cancel":
        tid = str(arguments.get("task_id") or arguments.get("job_id") or "").strip()
        res = await svc.cancel_task(tid)
        if not res:
            return ToolExecutionResult(status="NOT_FOUND", message=f"Job '{tid}' not found.", error_code="MCP_RESOURCE_NOT_FOUND")
        return ToolExecutionResult(status="SUCCESS", data=res.model_dump(), message=res.message)

    if op == "retry":
        tid = str(arguments.get("task_id") or arguments.get("job_id") or "").strip()
        res = await svc.retry_task(tid)
        if not res:
            return ToolExecutionResult(status="NOT_FOUND", message=f"Job '{tid}' not found.", error_code="MCP_RESOURCE_NOT_FOUND")
        return ToolExecutionResult(status="SUCCESS", data=res.model_dump(), message=res.message)

    project, err = await resolve_authorized_project(context, arguments, db)
    if err:
        return err

    if op == "enqueue":
        task_type = str(arguments.get("task_type") or "UNIVERSAL_SECURITY_SCAN").strip()
        created = await svc.enqueue(
            task_type=task_type,
            project_id=str(project.id),
            payload=dict(arguments.get("payload") or {}),
            priority=int(arguments.get("priority", 1)),
        )
        return ToolExecutionResult(
            status="SUCCESS",
            data=created.model_dump(),
            message=f"Enqueued background job '{created.id}' (type={task_type}, status={created.status}).",
            result_reference=str(created.id),
        )

    # Default: `list`
    listed = await svc.list_tasks(
        project_id=str(project.id),
        task_type=arguments.get("task_type"),
        status=arguments.get("status"),
        page=int(arguments.get("page", 1)),
        page_size=max(1, min(int(arguments.get("page_size", 20)), 50)),
    )
    return ToolExecutionResult(
        status="SUCCESS",
        data=listed.model_dump(),
        message=f"Retrieved {len(listed.items)} job(s) (queued={listed.queued_count}, running={listed.running_count}, completed={listed.completed_count}).",
    )
