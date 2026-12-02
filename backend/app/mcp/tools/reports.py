"""
Kavach MCP Tools — Original Dashboard Reports (List, Generate, Export/Download).

Uses the exact authoritative `ReportingEngineService` and PostgreSQL `GeneratedReport`
records powering the Kavach Dashboard (`/reports`), never fabricating separate reports.
Supports PDF, CSV, JSON, HTML, SARIF, and CycloneDX exports with signed download URLs.
"""

from __future__ import annotations

import base64
import json
import uuid
from datetime import datetime, timedelta, timezone
from typing import Any, Dict, List, Optional

from sqlalchemy import desc, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.v1.reports import issue_report_download_token
from app.core.config import get_settings
from app.mcp.schemas import MCPContext, ToolExecutionResult
from app.mcp.tools.context_helper import resolve_authorized_project
from app.mcp.tools.github import _extract_owner_repo, resolve_project_github_repo
from app.models.report import GeneratedReport
from app.models.user import User
from app.services.audit_service import AuditService
from app.services.reporting_engine import REPORT_CATALOGUE, ReportingEngineService

SUPPORTED_EXPORT_FORMATS = {"PDF", "CSV", "JSON", "HTML", "SARIF", "CYCLONEDX", "SPDX"}


def _public_api_base(context: MCPContext) -> str:
    cfg = get_settings()
    base = (
        (context.metadata or {}).get("base_url")
        or getattr(cfg, "mcp_base_url", None)
        or getattr(cfg, "public_app_url", None)
        or f"http://localhost:{cfg.app_port}"
    )
    return str(base).rstrip("/")


def _resolve_repo_filter(project: Any, repo: Any, arguments: Dict[str, Any]) -> Optional[str]:
    if arguments.get("repository"):
        return str(arguments["repository"]).strip()
    if repo and getattr(repo, "full_name", None):
        return repo.full_name
    if getattr(project, "repository_url", None):
        parsed = _extract_owner_repo(project.repository_url)
        if parsed:
            return parsed[2]
    return None


def _build_download_urls(base_url: str, report_uuid: uuid.UUID, user_id: uuid.UUID) -> Dict[str, str]:
    tok = issue_report_download_token(report_uuid=report_uuid, user_id=user_id, ttl_seconds=1800)
    return {
        fmt.lower(): f"{base_url}/api/v1/reports/{report_uuid}/download?format={fmt}&dl_token={tok}"
        for fmt in ("PDF", "CSV", "JSON", "HTML", "SARIF")
    }


async def _create_persisted_report(
    *,
    db: AsyncSession,
    user: User,
    project: Any,
    repo_filter: Optional[str],
    branch: str,
    report_id: str,
    fmt: str,
    timeframe: str,
    sections: Optional[List[str]] = None,
) -> tuple[GeneratedReport, Dict[str, Any], ReportingEngineService]:
    svc = ReportingEngineService(db, user)
    report_data = await svc.aggregate_report_data(
        report_id=report_id,
        project_id=str(project.id),
        repository=repo_filter,
        branch=branch,
        timeframe=timeframe,
        scope_label="Project",
        sections=sections or ["Summary", "Findings", "Severity", "Remediation", "Policies", "Compliance"],
    )
    meta = report_data["metadata"]
    findings = report_data.get("findings_register", [])

    score = None
    for km in report_data.get("key_measures", []):
        if km.get("measure") == "Overall Posture Score":
            val_str = str(km.get("value", "")).split("/")[0]
            if val_str.isdigit():
                score = int(val_str)
            break

    crit = sum(1 for f in findings if str(f.get("severity", "")).lower() == "critical")
    high = sum(1 for f in findings if str(f.get("severity", "")).lower() == "high")
    med = sum(1 for f in findings if str(f.get("severity", "")).lower() == "medium")
    low = sum(1 for f in findings if str(f.get("severity", "")).lower() == "low")
    fixed = sum(1 for f in findings if str(f.get("status", "")).lower() in ("fixed", "resolved", "remediated"))

    gen_row = GeneratedReport(
        report_id=meta["report_id"],
        title=f"{meta['title']} - {repo_filter or project.name} - {datetime.now(timezone.utc).strftime('%b %d, %Y')}",
        report_type=meta.get("category_tag", meta["title"]),
        scope="Project",
        repository=repo_filter or project.name,
        branch=branch,
        timeframe=timeframe,
        format=fmt,
        status="READY",
        progress=100,
        sections=sections or ["Summary", "Findings", "Severity", "Remediation", "Policies", "Compliance"],
        retention_days=90,
        total_findings=len(findings),
        critical_count=crit,
        high_count=high,
        medium_count=med,
        low_count=low,
        fixed_count=fixed,
        executive_posture_score=score,
        provenance_hash=report_data["provenance"]["canonical_payload_hash"],
        report_payload=report_data,
        created_by=getattr(user, "name", None) or user.email,
        expires_at=datetime.now(timezone.utc) + timedelta(days=90),
    )
    db.add(gen_row)
    await db.flush()
    return gen_row, report_data, svc


async def execute_list_reports(
    context: MCPContext,
    arguments: Dict[str, Any],
    db: AsyncSession,
) -> ToolExecutionResult:
    """
    Lists persisted original Kavach dashboard reports from PostgreSQL plus the 13 report templates.
    """
    project, err = await resolve_authorized_project(context, arguments, db)
    if err:
        return err

    repo, _ = await resolve_project_github_repo(project, context.identity.agent_id, db)
    repo_filter = _resolve_repo_filter(project, repo, arguments)
    limit = max(1, min(int(arguments.get("limit", 20)), 50))

    stmt = select(GeneratedReport).order_by(desc(GeneratedReport.created_at)).limit(100)
    all_rows = (await db.execute(stmt)).scalars().all()

    matched: List[GeneratedReport] = []
    for r in all_rows:
        if repo_filter and r.repository and r.repository not in ("All repositories", repo_filter, project.name):
            if repo_filter.lower() not in r.repository.lower():
                continue
        matched.append(r)
        if len(matched) >= limit:
            break

    base_url = _public_api_base(context)
    items = []
    for r in matched:
        urls = _build_download_urls(base_url, r.id, context.identity.agent_id)
        items.append(
            {
                "report_uuid": str(r.id),
                "report_id": r.report_id,
                "title": r.title,
                "report_type": r.report_type,
                "repository": r.repository,
                "branch": r.branch,
                "format": r.format,
                "status": r.status,
                "total_findings": r.total_findings,
                "critical_count": r.critical_count,
                "high_count": r.high_count,
                "medium_count": r.medium_count,
                "low_count": r.low_count,
                "fixed_count": r.fixed_count,
                "executive_posture_score": r.executive_posture_score,
                "provenance_hash": r.provenance_hash,
                "created_at": r.created_at.isoformat() if r.created_at else None,
                "download_urls": urls,
            }
        )

    catalogue = [
        {
            "report_id": spec["report_id"],
            "name": spec["name"],
            "subtitle": spec["subtitle"],
            "supported_formats": spec["supported_formats"],
        }
        for spec in REPORT_CATALOGUE.values()
    ]

    return ToolExecutionResult(
        status="SUCCESS",
        data={
            "project_id": str(project.id),
            "project_name": project.name,
            "repository": repo_filter,
            "persisted_reports_count": len(items),
            "reports": items,
            "available_report_types": catalogue,
        },
        message=f"Retrieved {len(items)} persisted Kavach report(s) and {len(catalogue)} report template(s).",
        result_reference=str(project.id),
    )


async def execute_generate_report(
    context: MCPContext,
    arguments: Dict[str, Any],
    db: AsyncSession,
) -> ToolExecutionResult:
    """
    Generates and persists an original Kavach dashboard security report in PostgreSQL
    using `ReportingEngineService` (identical to the `/reports` UI).
    """
    project, err = await resolve_authorized_project(context, arguments, db)
    if err:
        return err

    user = await db.get(User, context.identity.agent_id)
    if not user:
        user = User(
            id=context.identity.agent_id,
            email=context.identity.authenticated_principal or "mcp@kavach.local",
            name=context.identity.agent_name,
            password_hash="",
            is_active=True,
        )

    repo, _ = await resolve_project_github_repo(project, user.id, db, repository_arg=arguments.get("repository"))
    repo_filter = _resolve_repo_filter(project, repo, arguments)
    branch = str(arguments.get("branch") or (repo.default_branch if repo else None) or project.default_branch or "main")
    report_id = str(arguments.get("report_id") or "KAV-RPT-01").strip()
    fmt = str(arguments.get("format") or "PDF").upper().strip()
    if fmt not in SUPPORTED_EXPORT_FORMATS:
        return ToolExecutionResult(
            status="INVALID_INPUT",
            message=f"Unsupported format '{fmt}'. Choose one of: PDF, CSV, JSON, HTML, SARIF, CYCLONEDX.",
            error_code="MCP_INVALID_INPUT",
        )
    timeframe = str(arguments.get("timeframe") or "30d").strip()

    try:
        gen_row, report_data, _ = await _create_persisted_report(
            db=db,
            user=user,
            project=project,
            repo_filter=repo_filter,
            branch=branch,
            report_id=report_id,
            fmt=fmt,
            timeframe=timeframe,
            sections=arguments.get("sections"),
        )
    except ValueError as ve:
        return ToolExecutionResult(
            status="INVALID_INPUT",
            message=str(ve),
            error_code="MCP_INVALID_INPUT",
        )

    await AuditService(db).log_event(
        action="REPORT_GENERATED",
        resource_type="mcp_tool",
        actor_type="user",
        actor_id=str(user.id),
        resource_id=str(gen_row.id),
        project_id=project.id,
        status="SUCCESS",
        metadata={
            "report_id": gen_row.report_id,
            "format": fmt,
            "repository": repo_filter,
            "total_findings": gen_row.total_findings,
        },
    )
    await db.commit()
    await db.refresh(gen_row)

    base_url = _public_api_base(context)
    urls = _build_download_urls(base_url, gen_row.id, user.id)
    primary_url = urls.get(fmt.lower(), urls["pdf"])

    return ToolExecutionResult(
        status="SUCCESS",
        data={
            "report_uuid": str(gen_row.id),
            "report_id": gen_row.report_id,
            "title": gen_row.title,
            "project_id": str(project.id),
            "repository": gen_row.repository,
            "branch": gen_row.branch,
            "format": fmt,
            "status": gen_row.status,
            "total_findings": gen_row.total_findings,
            "critical_count": gen_row.critical_count,
            "high_count": gen_row.high_count,
            "medium_count": gen_row.medium_count,
            "low_count": gen_row.low_count,
            "fixed_count": gen_row.fixed_count,
            "executive_posture_score": gen_row.executive_posture_score,
            "provenance_hash": gen_row.provenance_hash,
            "download_url": primary_url,
            "download_urls": urls,
            "dashboard_url": f"{(get_settings().frontend_url or 'http://localhost:3002').rstrip('/')}/reports/{gen_row.id}",
        },
        message=f"Generated original Kavach report '{gen_row.title}' ({fmt}, {gen_row.total_findings} findings).",
        result_reference=str(gen_row.id),
    )


async def execute_download_report(
    context: MCPContext,
    arguments: Dict[str, Any],
    db: AsyncSession,
) -> ToolExecutionResult:
    """
    Exports/downloads the original Kavach dashboard scan report (PDF, CSV, JSON, HTML, SARIF, CycloneDX).
    Uses an existing persisted `GeneratedReport` by `report_uuid`, or the latest matching report for
    the project, or generates a fresh authoritative report via `ReportingEngineService` if none exists.
    """
    project, err = await resolve_authorized_project(context, arguments, db)
    if err:
        return err

    user = await db.get(User, context.identity.agent_id)
    if not user:
        user = User(
            id=context.identity.agent_id,
            email=context.identity.authenticated_principal or "mcp@kavach.local",
            name=context.identity.agent_name,
            password_hash="",
            is_active=True,
        )

    fmt = str(arguments.get("format") or "PDF").upper().strip()
    if fmt not in SUPPORTED_EXPORT_FORMATS:
        return ToolExecutionResult(
            status="INVALID_INPUT",
            message=f"Unsupported export format '{fmt}'. Supported: PDF, CSV, JSON, HTML, SARIF, CYCLONEDX.",
            error_code="MCP_INVALID_INPUT",
        )

    repo, _ = await resolve_project_github_repo(project, user.id, db, repository_arg=arguments.get("repository"))
    repo_filter = _resolve_repo_filter(project, repo, arguments)
    branch = str(arguments.get("branch") or (repo.default_branch if repo else None) or project.default_branch or "main")
    report_id_spec = str(arguments.get("report_id") or "KAV-RPT-01").strip()
    generate_fresh = bool(arguments.get("generate_fresh", False))

    gen_row: Optional[GeneratedReport] = None
    raw_uuid = arguments.get("report_uuid")
    if raw_uuid:
        try:
            gen_row = await db.get(GeneratedReport, uuid.UUID(str(raw_uuid).strip()))
        except (ValueError, TypeError):
            return ToolExecutionResult(
                status="INVALID_INPUT",
                message=f"Invalid 'report_uuid': '{raw_uuid}'.",
                error_code="MCP_INVALID_INPUT",
            )
        if not gen_row:
            return ToolExecutionResult(
                status="NOT_FOUND",
                message=f"Report '{raw_uuid}' not found.",
                error_code="MCP_RESOURCE_NOT_FOUND",
            )

    if not gen_row and not generate_fresh:
        stmt = select(GeneratedReport).order_by(desc(GeneratedReport.created_at)).limit(30)
        for cand in (await db.execute(stmt)).scalars().all():
            if repo_filter and cand.repository and cand.repository not in (repo_filter, project.name):
                continue
            if arguments.get("report_id") and cand.report_id.upper() != report_id_spec.upper():
                continue
            gen_row = cand
            break

    svc = ReportingEngineService(db, user)
    if not gen_row:
        try:
            gen_row, report_data, svc = await _create_persisted_report(
                db=db,
                user=user,
                project=project,
                repo_filter=repo_filter,
                branch=branch,
                report_id=report_id_spec,
                fmt=fmt,
                timeframe=str(arguments.get("timeframe") or "30d"),
            )
        except ValueError as ve:
            return ToolExecutionResult(status="INVALID_INPUT", message=str(ve), error_code="MCP_INVALID_INPUT")
    else:
        report_data = dict(gen_row.report_payload or {})
        if not report_data or "preview_model" not in report_data:
            report_data = await svc.aggregate_report_data(
                report_id=gen_row.report_id,
                project_id=str(project.id),
                repository=None if gen_row.repository == "All repositories" else gen_row.repository,
                branch=gen_row.branch or branch,
                timeframe=gen_row.timeframe or "30d",
                scope_label=gen_row.scope,
                sections=gen_row.sections or None,
            )

    include_base64 = bool(arguments.get("include_base64", False))
    exported_text: Optional[str] = None
    exported_b64: Optional[str] = None
    byte_size = 0
    mime_type = "application/pdf"

    if fmt == "PDF":
        pdf_bytes = svc.generate_pdf(report_data)
        byte_size = len(pdf_bytes)
        mime_type = "application/pdf"
        if include_base64:
            exported_b64 = base64.b64encode(pdf_bytes).decode("ascii")
    elif fmt == "CSV":
        exported_text = svc.generate_csv(report_data)
        byte_size = len(exported_text.encode("utf-8"))
        mime_type = "text/csv"
    elif fmt == "HTML":
        exported_text = svc.generate_html(report_data)
        byte_size = len(exported_text.encode("utf-8"))
        mime_type = "text/html"
    elif fmt == "SARIF":
        exported_text = svc.generate_sarif(report_data)
        byte_size = len(exported_text.encode("utf-8"))
        mime_type = "application/sarif+json"
    elif fmt in ("CYCLONEDX", "SPDX"):
        exported_text = svc.generate_cyclonedx(report_data)
        byte_size = len(exported_text.encode("utf-8"))
        mime_type = "application/json"
    else:  # JSON
        exported_text = json.dumps(report_data, indent=2, default=str)
        byte_size = len(exported_text.encode("utf-8"))
        mime_type = "application/json"

    await AuditService(db).log_event(
        action="REPORT_EXPORTED",
        resource_type="mcp_tool",
        actor_type="user",
        actor_id=str(user.id),
        resource_id=str(gen_row.id),
        project_id=project.id,
        status="SUCCESS",
        metadata={"report_id": gen_row.report_id, "format": fmt, "byte_size": byte_size},
    )
    await db.commit()

    base_url = _public_api_base(context)
    urls = _build_download_urls(base_url, gen_row.id, user.id)
    primary_url = urls.get(fmt.lower(), urls["pdf"])

    data_out: Dict[str, Any] = {
        "report_uuid": str(gen_row.id),
        "report_id": gen_row.report_id,
        "title": gen_row.title,
        "repository": gen_row.repository,
        "branch": gen_row.branch,
        "format": fmt,
        "mime_type": mime_type,
        "byte_size": byte_size,
        "total_findings": gen_row.total_findings,
        "critical_count": gen_row.critical_count,
        "high_count": gen_row.high_count,
        "medium_count": gen_row.medium_count,
        "low_count": gen_row.low_count,
        "fixed_count": gen_row.fixed_count,
        "executive_posture_score": gen_row.executive_posture_score,
        "provenance_hash": gen_row.provenance_hash,
        "download_url": primary_url,
        "download_urls": urls,
        "dashboard_url": f"{(get_settings().frontend_url or 'http://localhost:3002').rstrip('/')}/reports/{gen_row.id}",
    }
    if exported_text is not None:
        data_out["content"] = exported_text[:120000]
        data_out["truncated"] = len(exported_text) > 120000
    if exported_b64 is not None:
        data_out["pdf_base64"] = exported_b64

    return ToolExecutionResult(
        status="SUCCESS",
        data=data_out,
        message=(
            f"Prepared original Kavach dashboard report '{gen_row.title}' ({fmt}, {byte_size} bytes). "
            f"Download directly from `download_url`."
        ),
        result_reference=str(gen_row.id),
    )

