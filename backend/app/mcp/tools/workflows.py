"""
Kavach MCP Autonomous Multi-Product Workflow Orchestrator (Section 09).

Implements `workflow_autonomous`:
- complete_security_audit ("Audit my entire application")
- secure_release ("Prepare my application for production")
- autonomous_remediation ("Fix all verified high-risk vulnerabilities")
- integration_setup ("Set up GitHub, Slack and Jira for this project")
- credit_optimization ("Analyze my credit consumption and reduce unnecessary scans")

All workflow steps execute real backend queries, scans, policy checks, and remediation engines.
"""

from __future__ import annotations

from typing import Any, Dict, List

from sqlalchemy.ext.asyncio import AsyncSession

from app.mcp.schemas import MCPContext, ToolExecutionResult
from app.mcp.tools.account_billing import execute_credits_usage
from app.mcp.tools.context_helper import resolve_authorized_project
from app.mcp.tools.integrations_hub import execute_connect_integration, execute_list_integrations
from app.mcp.tools.posture_audit import execute_list_project_findings
from app.mcp.tools.product_controls import execute_product_build_deploy, execute_product_cloud_control, execute_product_dast_api, execute_product_sca_iac
from app.mcp.tools.remediation import execute_propose_remediation_diff
from app.mcp.tools.reports import execute_generate_report
from app.mcp.tools.scans import execute_security_check
from app.models.user import User
from app.services.audit_service import AuditService


async def execute_workflow_autonomous(
    context: MCPContext,
    arguments: Dict[str, Any],
    db: AsyncSession,
) -> ToolExecutionResult:
    """Orchestrates end-to-end multi-product workflows across Kavach backend engines."""
    user = await db.get(User, context.identity.agent_id)
    if not user:
        return ToolExecutionResult(status="DENIED", message="Authenticated user not found.", error_code="MCP_AUTH_FAILED")

    wf = str(arguments.get("workflow") or "").strip().lower()
    supported = {
        "complete_security_audit",
        "secure_release",
        "autonomous_remediation",
        "integration_setup",
        "credit_optimization",
    }
    if wf not in supported:
        return ToolExecutionResult(
            status="INVALID_INPUT",
            data={"supported_workflows": sorted(supported)},
            message=f"Unsupported workflow '{wf}'. Choose one of: {sorted(supported)}.",
            error_code="MCP_INVALID_INPUT",
        )

    project, err = await resolve_authorized_project(context, arguments, db)
    if err and wf != "credit_optimization":
        return err

    steps_output: List[Dict[str, Any]] = []

    if wf == "complete_security_audit":
        assert project is not None
        s1 = await execute_security_check(context, {"project_id": str(project.id)}, db)
        steps_output.append({"step": "code_and_secrets_scan", "status": s1.status, "summary": s1.message})

        s2 = await execute_product_sca_iac(context, {"project_id": str(project.id), "operation": "iac_status"}, db)
        steps_output.append({"step": "sca_and_iac_audit", "status": s2.status, "summary": s2.message})

        s3 = await execute_product_cloud_control(context, {"project_id": str(project.id), "operation": "list_accounts"}, db)
        steps_output.append({"step": "cloud_posture_check", "status": s3.status, "summary": s3.message})

        s4 = await execute_product_dast_api(context, {"project_id": str(project.id), "operation": "list_targets"}, db)
        steps_output.append({"step": "dast_surface_check", "status": s4.status, "summary": s4.message})

        s5 = await execute_generate_report(context, {"project_id": str(project.id), "report_id": "KAV-RPT-01", "format": "JSON"}, db)
        steps_output.append({"step": "executive_report_generated", "status": s5.status, "summary": s5.message, "data": s5.data})

    elif wf == "secure_release":
        assert project is not None
        s1 = await execute_security_check(context, {"project_id": str(project.id)}, db)
        steps_output.append({"step": "repository_dependency_check", "status": s1.status, "summary": s1.message})

        s2 = await execute_product_build_deploy(context, {"project_id": str(project.id), "operation": "audit_deployment"}, db)
        steps_output.append({"step": "release_policy_gate", "status": s2.status, "summary": s2.message, "data": s2.data})

        s3 = await execute_product_sca_iac(context, {"project_id": str(project.id), "operation": "iac_status"}, db)
        steps_output.append({"step": "iac_verification", "status": s3.status, "summary": s3.message})

    elif wf == "autonomous_remediation":
        assert project is not None
        flist = await execute_list_project_findings(context, {"project_id": str(project.id), "status": "open", "limit": 5}, db)
        findings = (flist.data or {}).get("findings") or []
        steps_output.append({"step": "triage_open_findings", "status": flist.status, "count": len(findings)})

        proposals: List[Dict[str, Any]] = []
        for f in findings[:3]:
            fid = f.get("id")
            if not fid:
                continue
            prop = await execute_propose_remediation_diff(context, {"project_id": str(project.id), "finding_id": fid}, db)
            proposals.append({"finding_id": fid, "status": prop.status, "is_fixable": (prop.data or {}).get("is_fixable"), "summary": prop.message})
        steps_output.append({"step": "propose_verified_patches", "proposals": proposals, "next_step": "Review diffs & call `apply_remediation_patch` (requires human approval)."})

    elif wf == "integration_setup":
        cur = await execute_list_integrations(context, {}, db)
        steps_output.append({"step": "check_existing_connections", "status": cur.status, "data": cur.data})
        missing = [i["provider"] for i in (cur.data or {}).get("integrations", []) if not i.get("connected") and i["provider"] in {"github", "slack", "jira"}]
        auth_links = []
        for prov in missing:
            res = await execute_connect_integration(context, {"provider": prov}, db)
            auth_links.append(res.data)
        steps_output.append({"step": "missing_oauth_links", "providers": missing, "authorization_flows": auth_links})

    elif wf == "credit_optimization":
        usage = await execute_credits_usage(context, {"days": 30}, db)
        steps_output.append({"step": "credit_ledger_analysis", "status": usage.status, "data": usage.data})

    await AuditService(db).log_event(
        action=f"WORKFLOW_{wf.upper()}",
        resource_type="autonomous_workflow",
        actor_type="user",
        actor_id=str(user.id),
        resource_id=str(project.id) if project else "workspace",
        project_id=project.id if project else None,
        status="SUCCESS",
        metadata={"workflow": wf, "steps_count": len(steps_output)},
    )
    await db.commit()

    return ToolExecutionResult(
        status="SUCCESS",
        data={
            "workflow": wf,
            "project_id": str(project.id) if project else None,
            "steps": steps_output,
        },
        message=f"Executed autonomous workflow '{wf}' across {len(steps_output)} stage(s).",
    )

