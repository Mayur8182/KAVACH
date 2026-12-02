"""
THING MCP Tools — Cloud & Infrastructure Handlers
Provides tools for `cloud_agent` and `container_agent` to audit multi-cloud resources,
IAM principals, container images, and Kubernetes workload security.
"""

from typing import Any, Dict

from sqlalchemy import desc, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.cloud.service import CloudService
from app.mcp.schemas import MCPContext, ToolExecutionResult
from app.mcp.tools.context_helper import resolve_authorized_project
from app.models.docker_models import ContainerImageFinding, DockerImage


async def execute_audit_cloud_posture(
    context: MCPContext,
    arguments: Dict[str, Any],
    db: AsyncSession,
) -> ToolExecutionResult:
    """
    Audits cloud security posture, active observations, and IAM security for the project.
    """
    project, err = await resolve_authorized_project(context, arguments, db)
    if err:
        return err
    proj_str = str(project.id)

    cloud_service = CloudService(db)
    overview = await cloud_service.get_overview(proj_str)
    findings = await cloud_service.get_findings(project_id=proj_str, limit=20)
    iam = await cloud_service.get_iam(project_id=proj_str)

    connected_count = sum(1 for p in overview.providers.values() if p.status == "CONNECTED")
    overprivileged = sum(1 for p in iam.principals if p.is_admin and not p.mfa_enabled)

    data = {
        "project_id": proj_str,
        "project_name": project.name,
        "status": "ANALYZED" if connected_count > 0 or overview.assets_total > 0 else "NOT_CONNECTED",
        "connected_providers_count": connected_count,
        "providers": {k: v.model_dump() for k, v in overview.providers.items()},
        "posture_score": overview.security_score,
        "assets_total": overview.assets_total,
        "critical_issues": overview.critical_findings,
        "high_issues": overview.high_findings,
        "active_findings": [f.model_dump() for f in findings.items],
        "iam_summary": {
            "total_principals": len(iam.principals),
            "admin_principals_count": iam.admin_principals_count,
            "overprivileged_no_mfa_count": overprivileged,
            "roles_count": iam.roles_count,
            "policies_count": iam.policies_count,
        },
    }

    return ToolExecutionResult(
        status="SUCCESS",
        data=data,
        message=(
            f"Cloud posture audited for '{project.name}': {connected_count} connected provider(s), "
            f"{overview.critical_findings} critical finding(s)."
        ),
    )


async def execute_get_cloud_inventory(
    context: MCPContext,
    arguments: Dict[str, Any],
    db: AsyncSession,
) -> ToolExecutionResult:
    """
    Lists real cloud assets and infrastructure resources across connected providers.
    """
    project, err = await resolve_authorized_project(context, arguments, db)
    if err:
        return err
    proj_uuid = project.id

    cloud_service = CloudService(db)
    assets = await cloud_service.get_assets(project_id=str(proj_uuid), limit=arguments.get("limit", 50))

    items_dumped = [a.model_dump() if hasattr(a, "model_dump") else dict(a) for a in assets.items]
    return ToolExecutionResult(
        status="SUCCESS",
        data={
            "project_id": str(proj_uuid),
            "project_name": project.name,
            "total_assets": assets.total,
            "total_resources": assets.total,
            "assets": items_dumped,
            "resources": items_dumped,
        },
        message=f"Retrieved {len(assets.items)} verified cloud asset(s) for project '{project.name}'.",
    )


async def execute_scan_container_image_security(
    context: MCPContext,
    arguments: Dict[str, Any],
    db: AsyncSession,
) -> ToolExecutionResult:
    """
    Inspects Docker container images and CVE vulnerabilities.
    """
    project, err = await resolve_authorized_project(context, arguments, db)
    if err:
        return err
    proj_uuid = project.id

    stmt = select(DockerImage).where(DockerImage.project_id == proj_uuid).order_by(desc(DockerImage.created_at)).limit(20)
    res = await db.execute(stmt)
    images = res.scalars().all()

    findings_summary = []
    for img in images:
        f_stmt = select(ContainerImageFinding).where(ContainerImageFinding.image_id == img.id)
        f_res = await db.execute(f_stmt)
        cves = f_res.scalars().all()
        findings_summary.append({
            "image_id": str(img.id),
            "repository": img.repository,
            "tag": img.tag,
            "total_cves": len(cves),
            "critical_cves": len([c for c in cves if str(c.severity).upper() == "CRITICAL"]),
            "findings": [
                {"cve_id": c.vulnerability_id, "severity": c.severity, "package": c.package}
                for c in cves[:10]
            ],
        })

    return ToolExecutionResult(
        status="SUCCESS",
        data={
            "images_scanned": len(images),
            "images": findings_summary,
        },
        message=f"Container image security audited for {len(images)} image(s).",
    )
