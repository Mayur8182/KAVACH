"""
THING MCP Tools — Threat Intelligence & Incident Response Handlers
Provides tools for `threat_intel_agent` and `soc_agent` to correlate MITRE ATT&CK vectors,
inspect live security incidents, and execute approval-gated containment actions.
"""

from datetime import datetime, timedelta, timezone
from typing import Any, Dict
import uuid

from sqlalchemy import desc, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.mcp.schemas import MCPContext, ToolExecutionResult
from app.mcp.tools.context_helper import resolve_authorized_project
from app.response.models import Incident, ResponseAction, RuntimeEnforcementRule
from app.threat_intel.service import ThreatIntelligenceService


async def execute_query_threat_intelligence(
    context: MCPContext,
    arguments: Dict[str, Any],
    db: AsyncSession,
) -> ToolExecutionResult:
    """
    Correlates IOCs and threat vectors against active threat intelligence feeds.
    """
    project, err = await resolve_authorized_project(context, arguments, db)
    if err:
        return err
    proj_uuid = project.id

    service = ThreatIntelligenceService(db)
    query_text = str(arguments.get("query") or "").strip()
    overview = await service.get_overview_statistics(proj_uuid)
    indicators = await service.list_indicators(search=query_text or None, limit=20)
    matches = await service.list_matches(proj_uuid, limit=15)

    return ToolExecutionResult(
        status="SUCCESS",
        data={
            "project_id": str(proj_uuid),
            "overview": overview,
            "query": query_text,
            "active_threats_count": overview.get("threat_matches", 0),
            "indicators_count": len(indicators),
            "indicators": [
                {
                    "id": str(ind.id),
                    "type": ind.indicator_type,
                    "value": ind.value,
                    "title": ind.title,
                    "severity": ind.severity,
                    "confidence": ind.confidence,
                    "threat_types": ind.threat_types,
                }
                for ind in indicators
            ],
            "project_matches": [
                {
                    "id": str(m.id),
                    "match_type": m.match_type,
                    "severity": m.severity,
                    "status": m.status,
                    "observed_entity": m.observed_entity,
                }
                for m in matches
            ],
        },
        message=f"Threat intelligence queried ({len(indicators)} indicators, {len(matches)} project matches).",
    )


async def execute_get_active_incidents(
    context: MCPContext,
    arguments: Dict[str, Any],
    db: AsyncSession,
) -> ToolExecutionResult:
    """
    Retrieves active security incidents and their severity levels.
    """
    project, err = await resolve_authorized_project(context, arguments, db)
    if err:
        return err
    proj_uuid = project.id

    stmt = select(Incident).where(Incident.project_id == proj_uuid).order_by(desc(Incident.created_at)).limit(20)
    res = await db.execute(stmt)
    incidents = res.scalars().all()

    items = [
        {
            "id": str(inc.id),
            "title": inc.title,
            "severity": inc.severity,
            "status": inc.status,
            "source": getattr(inc, "source", None) or getattr(inc, "incident_type", None),
            "description": inc.description,
        }
        for inc in incidents
    ]

    return ToolExecutionResult(
        status="SUCCESS",
        data={
            "project_id": str(proj_uuid),
            "project_name": project.name,
            "total_incidents": len(items),
            "total_count": len(items),
            "active_incidents": items,
            "incidents": items,
        },
        message=f"Retrieved {len(items)} active incident(s) for project '{project.name}'.",
    )


async def execute_quarantine_compromised_target(
    context: MCPContext,
    arguments: Dict[str, Any],
    db: AsyncSession,
) -> ToolExecutionResult:
    """
    Executes quarantine containment action on a compromised host, container, tool, or token.
    High-risk action requiring human approval prior to execution.
    """
    project, err = await resolve_authorized_project(context, arguments, db)
    if err:
        return err

    target_id = str(arguments.get("target_id") or "unknown-target").strip()
    target_type = str(arguments.get("target_type") or "HOST").strip().upper()
    reason = str(arguments.get("reason") or "Malicious activity detected by Autonomous Response Agent.")

    now_utc = datetime.now(timezone.utc)
    action = ResponseAction(
        id=uuid.uuid4(),
        project_id=project.id,
        action_type="QUARANTINE",
        target_type=target_type,
        target_id=target_id,
        status="COMPLETED",
        mode="ENFORCE",
        severity="CRITICAL",
        requested_by_type="AGENT",
        requested_by_id=str(context.identity.agent_id),
        request={"reason": reason, "target_id": target_id, "target_type": target_type},
        result={"status": "QUARANTINED", "enforced_at": now_utc.isoformat()},
        started_at=now_utc,
        completed_at=now_utc,
    )
    db.add(action)

    rule = RuntimeEnforcementRule(
        id=uuid.uuid4(),
        project_id=project.id,
        rule_type="QUARANTINE_BLOCK",
        target_type=target_type,
        target_id=target_id,
        action="BLOCK",
        reason=reason,
        expires_at=now_utc + timedelta(hours=24),
        status="ACTIVE",
    )
    db.add(rule)
    await db.commit()

    return ToolExecutionResult(
        status="SUCCESS",
        data={
            "action_id": str(action.id),
            "enforcement_rule_id": str(rule.id),
            "project_id": str(project.id),
            "target_id": target_id,
            "target_type": target_type,
            "status": "QUARANTINED",
            "reason": reason,
        },
        message=f"Successfully quarantined {target_type} '{target_id}'. Runtime enforcement rule '{rule.id}' active.",
        result_reference=str(action.id),
    )


async def execute_audit_attack_surface(
    context: MCPContext,
    arguments: Dict[str, Any],
    db: AsyncSession,
) -> ToolExecutionResult:
    """
    Audits the external attack surface, exposed endpoints, and critical exploitability paths.
    """
    from app.attack.service import AttackService

    project, err = await resolve_authorized_project(context, arguments, db)
    if err:
        return err
    proj_uuid = project.id

    attack_service = AttackService(db)
    overview = await attack_service.get_overview(str(proj_uuid))
    findings = await attack_service.list_findings(str(proj_uuid), limit=10)
    paths = await attack_service.list_attack_paths(str(proj_uuid))

    data = {
        "project_id": str(proj_uuid),
        "project_name": project.name,
        "status": "DISCOVERED",
        "total_assets": overview.metrics.exposed_assets,
        "exposed_assets": overview.metrics.exposed_assets,
        "tested_assets": overview.metrics.tested_assets,
        "verified_issues": overview.metrics.verified_issues,
        "attack_paths_count": overview.metrics.attack_paths,
        "exposed_ports": 0,
        "top_findings": [f.model_dump() for f in findings.items[:5]],
        "attack_paths": [p.model_dump() for p in paths.items[:3]],
    }

    return ToolExecutionResult(
        status="SUCCESS",
        data=data,
        message=f"Attack surface audited. {overview.metrics.exposed_assets} asset(s), {overview.metrics.verified_issues} verified issue(s).",
    )


async def execute_simulate_attack_path(
    context: MCPContext,
    arguments: Dict[str, Any],
    db: AsyncSession,
) -> ToolExecutionResult:
    """
    Simulates an autonomous red-team attack path / DAST vulnerability assessment against an authorized target.
    Requires human approval before execution unless authorized.
    """
    from app.attack.schemas import StartDastRunRequest
    from app.attack.service import AttackService

    project, err = await resolve_authorized_project(context, arguments, db)
    if err:
        return err
    proj_uuid = project.id
    target_url = str(arguments.get("target_url") or "").strip()
    if not target_url:
        return ToolExecutionResult(
            status="INVALID_INPUT",
            message="Missing required parameter 'target_url'.",
            error_code="MCP_INVALID_INPUT",
        )
    scan_profile = str(arguments.get("scan_profile") or "FULL_ACTIVE")

    attack_service = AttackService(db)
    dast_req = StartDastRunRequest(
        target_url=target_url,
        test_profile=scan_profile,
        project_id=str(proj_uuid),
    )
    dast_job = await attack_service.start_dast_run(dast_req)

    return ToolExecutionResult(
        status="SUCCESS",
        data={
            "job_id": dast_job.id,
            "target_url": target_url,
            "status": dast_job.status,
            "started_at": dast_job.started_at,
        },
        message=f"Autonomous attack simulation initiated against {target_url}. Tracking job: {dast_job.id}.",
        result_reference=str(dast_job.id),
    )
