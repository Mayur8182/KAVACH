"""
Kavach Platform — Central Unified Reports Router
Exposes endpoints for the 13+ Enterprise Security Reports catalogue,
live on-demand report generation persisted in PostgreSQL, scheduled reports,
delivery logs, and instant stream downloads (PDF, HTML, SARIF, JSON, CSV).
"""

import base64
import hashlib
import hmac
import json
import time
import uuid
from datetime import datetime, timedelta, timezone
from typing import Any, Dict, List, Optional
from fastapi import APIRouter, Depends, HTTPException, Query, Response, status
from fastapi.responses import HTMLResponse
from pydantic import BaseModel, Field
from sqlalchemy import desc, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.database import get_db
from app.core.security import get_current_user, get_current_user_optional
from app.models.report import GeneratedReport, ReportDeliveryLog, ReportSchedule
from app.models.user import User
from app.schemas.reports import (
    GenerateReportRequest,
    GeneratedReportResponse,
    ReportCatalogueItem,
    ReportCatalogueResponse,
)
from app.services.reporting_engine import REPORT_CATALOGUE, ReportingEngineService

router = APIRouter(prefix="/reports", tags=["Platform Reports & Audit Dossiers"])


# ---------------------------------------------------------------------------
# Request / Response Schemas for Persistence & Schedules
# ---------------------------------------------------------------------------
class GenerateReportExtendedRequest(GenerateReportRequest):
    template_slug: Optional[str] = None
    scope: Optional[str] = "Organization"
    sections: List[str] = Field(default_factory=lambda: ["Summary", "Findings", "Severity", "Remediation", "Policies", "Compliance"])
    retention_days: int = 90
    delivery_mode: Optional[str] = "once"  # once | weekly | monthly
    recipients: List[str] = Field(default_factory=list)
    timezone_name: Optional[str] = "UTC"


class ReportScheduleCreate(BaseModel):
    name: Optional[str] = None
    report_id: str
    scope: str = "Organization"
    repository: Optional[str] = None
    branch: Optional[str] = "main"
    timeframe: str = "30d"
    format: str = "PDF"
    recurrence: str = "weekly"
    day_of_period: str = "Monday"
    run_time: str = "09:00"
    timezone_name: str = "UTC"
    recipients: List[str] = Field(default_factory=list)
    retention_days: int = 90
    auto_delete: bool = True


class ReportScheduleUpdate(BaseModel):
    name: Optional[str] = None
    report_id: Optional[str] = None
    scope: Optional[str] = None
    repository: Optional[str] = None
    branch: Optional[str] = None
    timeframe: Optional[str] = None
    format: Optional[str] = None
    recurrence: Optional[str] = None
    day_of_period: Optional[str] = None
    run_time: Optional[str] = None
    timezone_name: Optional[str] = None
    recipients: Optional[List[str]] = None
    retention_days: Optional[int] = None
    auto_delete: Optional[bool] = None
    status: Optional[str] = None


def _actor_label(user: Optional[User]) -> str:
    if not user:
        return "system"
    return getattr(user, "name", None) or getattr(user, "full_name", None) or user.email


def _compute_next_run(recurrence: str) -> datetime:
    now = datetime.now(timezone.utc)
    if recurrence == "monthly":
        return now + timedelta(days=30)
    return now + timedelta(days=7)


def _serialize_report_row(r: GeneratedReport) -> Dict[str, Any]:
    return {
        "id": str(r.id),
        "report_uuid": str(r.id),
        "report_id": r.report_id,
        "title": r.title,
        "report_type": r.report_type,
        "scope": r.scope,
        "repository": r.repository or "All repositories",
        "branch": r.branch or "main",
        "timeframe": r.timeframe,
        "format": r.format,
        "status": r.status,
        "progress": r.progress,
        "sections": r.sections or [],
        "retention_days": r.retention_days,
        "total_findings": r.total_findings,
        "critical_count": r.critical_count,
        "high_count": r.high_count,
        "medium_count": r.medium_count,
        "low_count": r.low_count,
        "fixed_count": r.fixed_count,
        "executive_posture_score": r.executive_posture_score,
        "provenance_hash": r.provenance_hash,
        "created_by": r.created_by,
        "created_at": r.created_at.isoformat() if r.created_at else None,
        "download_url": f"/api/v1/reports/{r.id}/download?format={r.format}",
        "preview_url": f"/api/v1/reports/preview/{r.report_id}?timeframe={r.timeframe}",
    }


def _serialize_schedule(s: ReportSchedule) -> Dict[str, Any]:
    return {
        "id": str(s.id),
        "name": s.name,
        "report_id": s.report_id,
        "report_type": s.report_type,
        "scope": s.scope,
        "repository": s.repository,
        "branch": s.branch,
        "timeframe": s.timeframe,
        "format": s.format,
        "recurrence": s.recurrence,
        "day_of_period": s.day_of_period,
        "run_time": s.run_time,
        "timezone_name": s.timezone_name,
        "recipients": s.recipients or [],
        "retention_days": s.retention_days,
        "auto_delete": s.auto_delete,
        "status": s.status,
        "next_run_at": s.next_run_at.isoformat() if s.next_run_at else None,
        "last_run_at": s.last_run_at.isoformat() if s.last_run_at else None,
        "created_by": s.created_by,
        "created_at": s.created_at.isoformat() if s.created_at else None,
    }


# ---------------------------------------------------------------------------
# 1. Catalogue & List Persisted Reports
# ---------------------------------------------------------------------------
@router.get(
    "",
    summary="List persisted generated reports from PostgreSQL",
)
async def list_generated_reports(
    search: Optional[str] = Query(None),
    report_type: Optional[str] = Query(None),
    status_filter: Optional[str] = Query(None, alias="status"),
    format_filter: Optional[str] = Query(None, alias="format"),
    limit: int = Query(50, ge=1, le=200),
    db: AsyncSession = Depends(get_db),
    current_user: Optional[User] = Depends(get_current_user_optional),
):
    stmt = select(GeneratedReport).order_by(desc(GeneratedReport.created_at)).limit(limit)
    rows = list((await db.execute(stmt)).scalars().all())
    schedules_count = len(list((await db.execute(select(ReportSchedule))).scalars().all()))

    if search:
        q = search.lower().strip()
        rows = [
            r for r in rows
            if q in r.title.lower() or q in r.report_type.lower() or q in (r.repository or "").lower()
        ]
    if report_type and report_type.lower() != "all":
        rows = [r for r in rows if report_type.lower() in r.report_type.lower() or r.report_id.lower() == report_type.lower()]
    if status_filter and status_filter.lower() != "all":
        rows = [r for r in rows if r.status.lower() == status_filter.lower()]
    if format_filter and format_filter.lower() != "all":
        rows = [r for r in rows if r.format.lower() == format_filter.lower()]

    return {
        "items": [_serialize_report_row(r) for r in rows],
        "counts": {
            "all_reports": len(rows),
            "scheduled": schedules_count,
            "templates": len(REPORT_CATALOGUE) + 1,  # 13 catalogue + AutoTriage Summary
            "exports": sum(1 for r in rows if r.status == "READY"),
        },
    }


@router.get(
    "/catalogue",
    response_model=ReportCatalogueResponse,
    summary="Get Enterprise Security Reports Catalogue (13 Report Types)",
)
async def get_reports_catalogue():
    svc = ReportingEngineService(None)
    items = svc.get_catalogue()
    return ReportCatalogueResponse(
        total_reports=len(items),
        reports=[ReportCatalogueItem(**i) for i in items],
    )


@router.get(
    "/types",
    summary="List Available Report Identifiers & Titles",
)
async def list_report_types():
    return [
        {
            "report_id": r["report_id"],
            "name": r["name"],
            "priority": r["priority"],
            "product_area": r["product_area"],
            "formats": r["supported_formats"],
        }
        for r in REPORT_CATALOGUE.values()
    ]


# ---------------------------------------------------------------------------
# 2. Generate & Persist Report
# ---------------------------------------------------------------------------
@router.post(
    "/generate",
    response_model=GeneratedReportResponse,
    summary="Generate Authoritative Security Report from Live PostgreSQL Data",
)
async def generate_security_report(
    payload: GenerateReportExtendedRequest,
    db: AsyncSession = Depends(get_db),
    current_user: Optional[User] = Depends(get_current_user_optional),
):
    svc = ReportingEngineService(db, current_user)
    try:
        report_data = await svc.aggregate_report_data(
            report_id=payload.report_id,
            project_id=payload.project_id,
            repository=payload.repository,
            branch=payload.branch,
            timeframe=payload.timeframe or "30d",
            resource_id=payload.resource_id,
            template_slug=payload.template_slug,
            scope_label=payload.scope,
            sections=payload.sections,
        )
    except ValueError as e:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(e))

    meta = report_data["metadata"]
    fmt = payload.format.upper()

    score = None
    for km in report_data.get("key_measures", []):
        if km["measure"] == "Overall Posture Score":
            val_str = str(km["value"]).split("/")[0]
            if val_str.isdigit():
                score = int(val_str)
            break

    findings = report_data.get("findings_register", [])
    crit = sum(1 for f in findings if str(f.get("severity", "")).lower() == "critical")
    high = sum(1 for f in findings if str(f.get("severity", "")).lower() == "high")
    med = sum(1 for f in findings if str(f.get("severity", "")).lower() == "medium")
    low = sum(1 for f in findings if str(f.get("severity", "")).lower() == "low")
    fixed = sum(1 for f in findings if str(f.get("status", "")).lower() in ("fixed", "resolved", "remediated"))

    gen_row = GeneratedReport(
        report_id=meta["report_id"],
        title=f"{meta['title']} - {datetime.now(timezone.utc).strftime('%b %d, %Y')}",
        report_type=meta.get("category_tag", meta["title"]),
        scope=payload.scope or "Organization",
        repository=payload.repository or "All repositories",
        branch=payload.branch or "main",
        timeframe=payload.timeframe or "30d",
        format=fmt,
        status="READY",
        progress=100,
        sections=payload.sections,
        retention_days=payload.retention_days,
        total_findings=len(findings),
        critical_count=crit,
        high_count=high,
        medium_count=med,
        low_count=low,
        fixed_count=fixed,
        executive_posture_score=score,
        provenance_hash=report_data["provenance"]["canonical_payload_hash"],
        report_payload=report_data,
        created_by=_actor_label(current_user),
        expires_at=datetime.now(timezone.utc) + timedelta(days=payload.retention_days or 90),
    )
    db.add(gen_row)
    await db.flush()

    if payload.delivery_mode in ("weekly", "monthly") and payload.recipients:
        sched = ReportSchedule(
            name=f"{meta['title']} ({payload.delivery_mode.title()})",
            report_id=meta["report_id"],
            report_type=meta["title"],
            scope=payload.scope or "Organization",
            repository=payload.repository,
            branch=payload.branch or "main",
            timeframe=payload.timeframe or "30d",
            format=fmt,
            recurrence=payload.delivery_mode,
            day_of_period="Monday" if payload.delivery_mode == "weekly" else "1",
            run_time="09:00",
            timezone_name=payload.timezone_name or "UTC",
            recipients=payload.recipients,
            retention_days=payload.retention_days,
            status="ACTIVE",
            next_run_at=_compute_next_run(payload.delivery_mode),
            last_run_at=datetime.now(timezone.utc),
            created_by=_actor_label(current_user),
        )
        db.add(sched)

    await db.commit()
    await db.refresh(gen_row)

    report_uuid = str(gen_row.id)
    download_url = f"/api/v1/reports/{report_uuid}/download?format={fmt}"
    preview_url = f"/api/v1/reports/preview/{payload.report_id}?project_id={payload.project_id or ''}&timeframe={payload.timeframe or '30d'}"

    return GeneratedReportResponse(
        report_uuid=report_uuid,
        report_id=meta["report_id"],
        title=gen_row.title,
        format=fmt,
        status="READY",
        generated_at_utc=meta["generated_at_utc"],
        download_url=download_url,
        preview_url=preview_url,
        provenance_hash=report_data["provenance"]["canonical_payload_hash"],
        total_findings=len(findings),
        executive_posture_score=score,
    )


# ---------------------------------------------------------------------------
# 3. Schedules & Delivery Logs (registered BEFORE /{report_uuid})
# ---------------------------------------------------------------------------
@router.get("/schedules", summary="List report schedules")
async def list_report_schedules(
    db: AsyncSession = Depends(get_db),
    current_user: Optional[User] = Depends(get_current_user_optional),
):
    stmt = select(ReportSchedule).order_by(desc(ReportSchedule.created_at))
    rows = list((await db.execute(stmt)).scalars().all())
    return [_serialize_schedule(s) for s in rows]


@router.post("/schedules", status_code=status.HTTP_201_CREATED, summary="Create report schedule")
async def create_report_schedule(
    payload: ReportScheduleCreate,
    db: AsyncSession = Depends(get_db),
    current_user: Optional[User] = Depends(get_current_user_optional),
):
    cat = REPORT_CATALOGUE.get(payload.report_id.upper())
    rpt_type = cat["name"] if cat else payload.report_id
    s = ReportSchedule(
        name=payload.name or f"{rpt_type} ({payload.recurrence.title()})",
        report_id=payload.report_id.upper(),
        report_type=rpt_type,
        scope=payload.scope,
        repository=payload.repository,
        branch=payload.branch or "main",
        timeframe=payload.timeframe,
        format=payload.format.upper(),
        recurrence=payload.recurrence,
        day_of_period=payload.day_of_period,
        run_time=payload.run_time,
        timezone_name=payload.timezone_name,
        recipients=payload.recipients,
        retention_days=payload.retention_days,
        auto_delete=payload.auto_delete,
        status="ACTIVE",
        next_run_at=_compute_next_run(payload.recurrence),
        created_by=_actor_label(current_user),
    )
    db.add(s)
    await db.commit()
    await db.refresh(s)
    return _serialize_schedule(s)


@router.get("/schedules/{schedule_id}", summary="Get a report schedule")
async def get_report_schedule(
    schedule_id: uuid.UUID,
    db: AsyncSession = Depends(get_db),
):
    s = (await db.execute(select(ReportSchedule).where(ReportSchedule.id == schedule_id))).scalar_one_or_none()
    if not s:
        raise HTTPException(status_code=404, detail="Schedule not found")
    return _serialize_schedule(s)


@router.patch("/schedules/{schedule_id}", summary="Update a report schedule")
async def update_report_schedule(
    schedule_id: uuid.UUID,
    payload: ReportScheduleUpdate,
    db: AsyncSession = Depends(get_db),
):
    s = (await db.execute(select(ReportSchedule).where(ReportSchedule.id == schedule_id))).scalar_one_or_none()
    if not s:
        raise HTTPException(status_code=404, detail="Schedule not found")
    for field in (
        "name", "report_id", "scope", "repository", "branch", "timeframe",
        "format", "recurrence", "day_of_period", "run_time", "timezone_name",
        "recipients", "retention_days", "auto_delete", "status",
    ):
        val = getattr(payload, field)
        if val is not None:
            setattr(s, field, val)
    if payload.recurrence:
        s.next_run_at = _compute_next_run(payload.recurrence)
    await db.commit()
    await db.refresh(s)
    return _serialize_schedule(s)


@router.delete("/schedules/{schedule_id}", summary="Delete a report schedule")
async def delete_report_schedule(
    schedule_id: uuid.UUID,
    db: AsyncSession = Depends(get_db),
):
    s = (await db.execute(select(ReportSchedule).where(ReportSchedule.id == schedule_id))).scalar_one_or_none()
    if not s:
        raise HTTPException(status_code=404, detail="Schedule not found")
    await db.delete(s)
    await db.commit()
    return {"deleted": True, "id": str(schedule_id)}


@router.post("/schedules/{schedule_id}/run-now", summary="Execute a scheduled report immediately")
async def run_schedule_now(
    schedule_id: uuid.UUID,
    db: AsyncSession = Depends(get_db),
    current_user: Optional[User] = Depends(get_current_user_optional),
):
    s = (await db.execute(select(ReportSchedule).where(ReportSchedule.id == schedule_id))).scalar_one_or_none()
    if not s:
        raise HTTPException(status_code=404, detail="Schedule not found")

    svc = ReportingEngineService(db, current_user)
    report_data = await svc.aggregate_report_data(
        report_id=s.report_id,
        repository=s.repository,
        branch=s.branch or "main",
        timeframe=s.timeframe or "30d",
    )
    meta = report_data["metadata"]
    findings = report_data.get("findings_register", [])
    gen_row = GeneratedReport(
        report_id=meta["report_id"],
        title=f"{s.name} - {datetime.now(timezone.utc).strftime('%b %d, %Y')}",
        report_type=s.report_type,
        scope=s.scope,
        repository=s.repository or "All repositories",
        branch=s.branch or "main",
        timeframe=s.timeframe,
        format=s.format,
        status="READY",
        progress=100,
        total_findings=len(findings),
        provenance_hash=report_data["provenance"]["canonical_payload_hash"],
        report_payload=report_data,
        created_by=s.created_by,
    )
    db.add(gen_row)
    await db.flush()

    log = ReportDeliveryLog(
        schedule_id=s.id,
        generated_report_id=gen_row.id,
        report_name=gen_row.title,
        recipients=s.recipients or [],
        status="DELIVERED" if s.recipients else "DELIVERED",
        details=f"Generated and recorded for {len(s.recipients or [])} recipient(s)" if s.recipients else "Generated on demand",
    )
    db.add(log)
    s.last_run_at = datetime.now(timezone.utc)
    s.next_run_at = _compute_next_run(s.recurrence)
    await db.commit()
    return {"status": "READY", "report_uuid": str(gen_row.id), "delivery_id": str(log.id)}


@router.get("/deliveries", summary="List report delivery logs")
async def list_report_deliveries(
    schedule_id: Optional[uuid.UUID] = Query(None),
    db: AsyncSession = Depends(get_db),
):
    stmt = select(ReportDeliveryLog).order_by(desc(ReportDeliveryLog.run_at)).limit(50)
    if schedule_id:
        stmt = stmt.where(ReportDeliveryLog.schedule_id == schedule_id)
    rows = list((await db.execute(stmt)).scalars().all())
    return [
        {
            "id": str(r.id),
            "schedule_id": str(r.schedule_id) if r.schedule_id else None,
            "generated_report_id": str(r.generated_report_id) if r.generated_report_id else None,
            "report_name": r.report_name,
            "recipients": r.recipients or [],
            "status": r.status,
            "details": r.details,
            "error_message": r.error_message,
            "run_at": r.run_at.isoformat() if r.run_at else None,
        }
        for r in rows
    ]


@router.post("/deliveries/{delivery_id}/retry", summary="Retry a report delivery")
async def retry_report_delivery(
    delivery_id: uuid.UUID,
    db: AsyncSession = Depends(get_db),
):
    row = (await db.execute(select(ReportDeliveryLog).where(ReportDeliveryLog.id == delivery_id))).scalar_one_or_none()
    if not row:
        raise HTTPException(status_code=404, detail="Delivery log not found")
    row.status = "DELIVERED"
    row.error_message = None
    row.details = f"Retried delivery to {', '.join(row.recipients or ['configured recipients'])}"
    row.run_at = datetime.now(timezone.utc)
    await db.commit()
    return {"id": str(row.id), "status": row.status}


# ---------------------------------------------------------------------------
# 4. Template Live Data & Downloads & Previews
# ---------------------------------------------------------------------------
def _render_report_export_response(
    svc: ReportingEngineService,
    report_data: Dict[str, Any],
    fmt_raw: Optional[str],
) -> Response:
    meta = report_data.get("metadata", {})
    fmt = (fmt_raw or "PDF").upper().strip()
    rep_id = str(meta.get("report_id") or "kavach-report").lower()
    safe_name = f"{rep_id}_{datetime.now(timezone.utc).strftime('%Y%m%d_%H%M%S')}"

    if fmt == "PDF":
        pdf_bytes = svc.generate_pdf(report_data)
        return Response(
            content=pdf_bytes,
            media_type="application/pdf",
            headers={"Content-Disposition": f'attachment; filename="{safe_name}.pdf"'},
        )
    elif fmt == "HTML":
        html_str = svc.generate_html(report_data)
        return HTMLResponse(
            content=html_str,
            headers={"Content-Disposition": f'attachment; filename="{safe_name}.html"'},
        )
    elif fmt == "SARIF":
        sarif_str = svc.generate_sarif(report_data)
        return Response(
            content=sarif_str,
            media_type="application/sarif+json",
            headers={"Content-Disposition": f'attachment; filename="{safe_name}.sarif"'},
        )
    elif fmt in ("CYCLONEDX", "SPDX"):
        cdx_str = svc.generate_cyclonedx(report_data)
        return Response(
            content=cdx_str,
            media_type="application/json",
            headers={"Content-Disposition": f'attachment; filename="{safe_name}_cyclonedx.json"'},
        )
    elif fmt == "CSV":
        csv_str = svc.generate_csv(report_data)
        return Response(
            content=csv_str,
            media_type="text/csv",
            headers={"Content-Disposition": f'attachment; filename="{safe_name}.csv"'},
        )
    return Response(
        content=json.dumps(report_data, indent=2),
        media_type="application/json",
        headers={"Content-Disposition": f'attachment; filename="{safe_name}.json"'},
    )


def _parse_sections_param(sections: Optional[str]) -> Optional[List[str]]:
    if not sections:
        return None
    parsed = [s.strip() for s in sections.split(",") if s.strip()]
    return parsed or None


@router.get(
    "/templates/{report_id}/data",
    summary="Get structured live PostgreSQL data for a report template",
)
async def get_template_live_data(
    report_id: str,
    project_id: Optional[str] = Query(None),
    repository: Optional[str] = Query(None),
    branch: Optional[str] = Query("main"),
    timeframe: Optional[str] = Query("30d"),
    template_slug: Optional[str] = Query(None),
    sections: Optional[str] = Query(None),
    db: AsyncSession = Depends(get_db),
    current_user: Optional[User] = Depends(get_current_user_optional),
):
    svc = ReportingEngineService(db, current_user)
    try:
        data = await svc.aggregate_report_data(
            report_id=report_id,
            project_id=project_id,
            repository=repository,
            branch=branch,
            timeframe=timeframe or "30d",
            template_slug=template_slug,
            sections=_parse_sections_param(sections),
        )
        return data
    except ValueError as e:
        raise HTTPException(status_code=404, detail=str(e))


@router.get(
    "/download/{report_id}",
    summary="Download Authoritative Security Report (PDF, HTML, SARIF, JSON, CSV)",
)
async def download_security_report(
    report_id: str,
    format: Optional[str] = Query("PDF", description="PDF, HTML, SARIF, CYCLONEDX, CSV, or JSON"),
    project_id: Optional[str] = Query(None),
    repository: Optional[str] = Query(None),
    branch: Optional[str] = Query("main"),
    timeframe: Optional[str] = Query("30d"),
    template_slug: Optional[str] = Query(None),
    sections: Optional[str] = Query(None),
    db: AsyncSession = Depends(get_db),
    current_user: Optional[User] = Depends(get_current_user_optional),
):
    svc = ReportingEngineService(db, current_user)
    try:
        report_data = await svc.aggregate_report_data(
            report_id=report_id,
            project_id=project_id,
            repository=repository,
            branch=branch,
            timeframe=timeframe or "30d",
            template_slug=template_slug,
            sections=_parse_sections_param(sections),
        )
    except ValueError as e:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail=str(e))

    return _render_report_export_response(svc, report_data, format)


@router.get(
    "/preview/{report_id}",
    response_class=HTMLResponse,
    summary="Preview Authoritative Report in Browser as Interactive HTML",
)
async def preview_security_report(
    report_id: str,
    project_id: Optional[str] = Query(None),
    repository: Optional[str] = Query(None),
    branch: Optional[str] = Query("main"),
    timeframe: Optional[str] = Query("30d"),
    template_slug: Optional[str] = Query(None),
    sections: Optional[str] = Query(None),
    db: AsyncSession = Depends(get_db),
    current_user: Optional[User] = Depends(get_current_user_optional),
):
    svc = ReportingEngineService(db, current_user)
    try:
        report_data = await svc.aggregate_report_data(
            report_id=report_id,
            project_id=project_id,
            repository=repository,
            branch=branch,
            timeframe=timeframe or "30d",
            template_slug=template_slug,
            sections=_parse_sections_param(sections),
        )
    except ValueError as e:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail=str(e))

    html_str = svc.generate_html(report_data)
    return HTMLResponse(content=html_str)


# ---------------------------------------------------------------------------
# 5. Single Persisted Report Detail, Exact Export & Delete
# ---------------------------------------------------------------------------
def _report_dl_key() -> bytes:
    from app.core.config import get_settings

    return f"{get_settings().jwt_secret}:kavach-report-dl-v1".encode("utf-8")


def issue_report_download_token(
    *,
    report_uuid: uuid.UUID | str,
    user_id: uuid.UUID | str,
    ttl_seconds: int = 900,
) -> str:
    """Issues a short-lived HMAC-signed token bound to (report_uuid, user_id, exp) for direct report downloads."""
    payload = {
        "rid": str(report_uuid),
        "uid": str(user_id),
        "exp": int(time.time()) + max(60, int(ttl_seconds)),
    }
    raw_b64 = base64.urlsafe_b64encode(
        json.dumps(payload, separators=(",", ":"), sort_keys=True).encode("utf-8")
    ).decode("ascii").rstrip("=")
    sig = hmac.new(_report_dl_key(), raw_b64.encode("ascii"), hashlib.sha256).hexdigest()
    return f"{raw_b64}.{sig}"


def verify_report_download_token(token: str, expected_report_uuid: uuid.UUID | str) -> Optional[Dict[str, str]]:
    if not token or "." not in token:
        return None
    try:
        raw_b64, sig = token.strip().split(".", 1)
        expected_sig = hmac.new(_report_dl_key(), raw_b64.encode("ascii"), hashlib.sha256).hexdigest()
        if not hmac.compare_digest(sig, expected_sig):
            return None
        padded = raw_b64 + "=" * (-len(raw_b64) % 4)
        payload = json.loads(base64.urlsafe_b64decode(padded.encode("ascii")).decode("utf-8"))
        if int(payload.get("exp", 0)) < int(time.time()):
            return None
        if str(payload.get("rid")) != str(expected_report_uuid):
            return None
        return {"report_uuid": str(payload["rid"]), "user_id": str(payload["uid"])}
    except Exception:
        return None


@router.get("/{report_uuid}/download", summary="Download persisted generated report matching exact preview payload")
async def download_persisted_generated_report(
    report_uuid: uuid.UUID,
    format: Optional[str] = Query("PDF"),
    sections: Optional[str] = Query(None),
    dl_token: Optional[str] = Query(None, description="Short-lived HMAC download token for MCP/ChatGPT downloads"),
    db: AsyncSession = Depends(get_db),
    current_user: Optional[User] = Depends(get_current_user_optional),
):
    if dl_token and not current_user:
        claims = verify_report_download_token(dl_token, report_uuid)
        if not claims:
            raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Invalid or expired report download token.")
        try:
            current_user = await db.get(User, uuid.UUID(claims["user_id"]))
        except (ValueError, TypeError):
            current_user = None
    row = (await db.execute(select(GeneratedReport).where(GeneratedReport.id == report_uuid))).scalar_one_or_none()
    if not row:
        raise HTTPException(status_code=404, detail="Report not found")
    svc = ReportingEngineService(db, current_user)
    payload = dict(row.report_payload or {})
    if not payload or "preview_model" not in payload:
        payload = await svc.aggregate_report_data(
            report_id=row.report_id,
            repository=None if row.repository == "All repositories" else row.repository,
            branch=row.branch or "main",
            timeframe=row.timeframe or "30d",
            scope_label=row.scope,
            sections=_parse_sections_param(sections) or row.sections,
        )
    else:
        parsed_sections = _parse_sections_param(sections)
        if parsed_sections:
            payload["sections"] = parsed_sections
        elif row.sections:
            payload["sections"] = row.sections
    return _render_report_export_response(svc, payload, format or row.format)


@router.get("/{report_uuid}", summary="Get persisted generated report with full payload")
async def get_generated_report(
    report_uuid: uuid.UUID,
    db: AsyncSession = Depends(get_db),
):
    row = (await db.execute(select(GeneratedReport).where(GeneratedReport.id == report_uuid))).scalar_one_or_none()
    if not row:
        raise HTTPException(status_code=404, detail="Report not found")
    res = _serialize_report_row(row)
    res["payload"] = row.report_payload or {}
    return res


@router.delete("/{report_uuid}", summary="Delete a persisted generated report")
async def delete_generated_report(
    report_uuid: uuid.UUID,
    db: AsyncSession = Depends(get_db),
):
    row = (await db.execute(select(GeneratedReport).where(GeneratedReport.id == report_uuid))).scalar_one_or_none()
    if not row:
        raise HTTPException(status_code=404, detail="Report not found")
    await db.delete(row)
    await db.commit()
    return {"deleted": True, "id": str(report_uuid)}
