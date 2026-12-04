"""Notification & Email Delivery API Router.

Provides:
- Template Catalog & HTML Preview for all 38 approved templates
- Administrative Email Delivery Monitoring & Audit Logs
- Delivery Retry for Failed Emails
- User Notification Preference Management
- Live Test Dispatching
"""

import uuid
from typing import Any, Dict, List, Optional
from fastapi import APIRouter, Depends, HTTPException, Query, status
from fastapi.responses import HTMLResponse
from pydantic import BaseModel, EmailStr
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.database import get_db
from app.core.security import get_current_user, require_superadmin_user
from app.models.account import UserNotificationPreferences
from app.models.email_models import EmailDeliveryLog
from app.models.support_models import PlatformAnnouncement
from app.models.user import User
from app.services.email_service import email_service
from app.services.email_template_service import email_template_service, EMAIL_TEMPLATES
from app.services.notification_service import NotificationService, notification_service

router = APIRouter(prefix="/notifications", tags=["Notifications & Email Delivery"])


# =============================================================================
# Schemas
# =============================================================================

class NotificationPreferencesUpdate(BaseModel):
    email_security_alerts: Optional[bool] = None
    email_weekly_digest: Optional[bool] = None
    email_login_alerts: Optional[bool] = None
    email_scan_completed: Optional[bool] = None
    email_policy_violations: Optional[bool] = None
    slack_notifications_enabled: Optional[bool] = None
    slack_webhook_url: Optional[str] = None


class TestSendPayload(BaseModel):
    template_id: str
    recipient_email: EmailStr
    context_override: Optional[Dict[str, Any]] = None


# =============================================================================
# 1. Template Catalog & Live Preview
# =============================================================================

@router.get("/templates")
async def list_email_templates():
    """Lists all 38 approved email templates in the Kavach template library."""
    result = []
    for tid, tpl in EMAIL_TEMPLATES.items():
        result.append({
            "id": tid,
            "category": tpl["category"],
            "category_label": tpl.get("category_label"),
            "subject": tpl["subject_template"],
            "headline": tpl["headline"],
            "badge": tpl.get("badge"),
            "cta_label": tpl.get("cta_label"),
            "detail_fields": [f[0] for f in tpl.get("detail_fields", [])],
        })
    return {"total": len(result), "templates": result}


@router.get("/templates/{template_id}")
async def get_template_detail(template_id: str):
    """Retrieves full specification for a specific template."""
    try:
        tpl = email_template_service.get_template_def(template_id)
        return tpl
    except KeyError as e:
        raise HTTPException(status_code=404, detail=str(e))


@router.get("/templates/{template_id}/preview", response_class=HTMLResponse)
async def preview_template_html(
    template_id: str,
    project_name: str = "kavach-core-api",
    user_name: str = "Mayur",
    recipient: str = "mayur@kavachsecurity.me",
):
    """Renders live HTML preview of any of the 38 email templates with realistic sample data."""
    sample_context = {
        "first_name": user_name,
        "user_email": recipient,
        "workspace_name": "Kavach Engineering",
        "plan_name": "Enterprise",
        "project_name": project_name,
        "project_id": "proj_8f92a10b",
        "created_at": "Nov 15, 2026, 02:17 PM (IST)",
        "repository_name": "kavach-security/control-plane",
        "branch": "main",
        "default_branch": "main",
        "commit_hash": "a7d3f2e",
        "actor_email": recipient,
        "scan_id": "scan_4f92d81a",
        "scan_type": "SAST & Container Reachability",
        "scan_target": "kavach-security/control-plane:main",
        "started_at": "Nov 15, 2026, 02:15 PM (IST)",
        "completed_at": "Nov 15, 2026, 02:17 PM (IST)",
        "duration": "1m 42s",
        "critical_count": 2,
        "high_count": 5,
        "medium_count": 9,
        "low_count": 4,
        "new_findings_count": 3,
        "baseline_label": "commit 8e91f0a (Nov 14)",
        "finding_id": "API-01",
        "finding_title": "Broken Object Level Authorization (BOLA)",
        "severity": "Critical",
        "affected_asset": "/api/v1/users/{id}",
        "detected_at": "Nov 15, 2026, 02:17 PM (IST)",
        "report_type": "API Security Assessment",
        "report_id": "rep_991823",
        "format_display": "PDF (2.8 MB)",
        "file_size": "2.8 MB",
        "api_count": 14,
        "endpoint_count": 48,
        "discovery_source": "OpenAPI / Traffic Inspection",
        "discovered_at": "Nov 15, 2026, 02:10 PM",
        "api_target": "https://api.kavachsecurity.me/v1",
        "endpoints_tested": 48,
        "http_method": "POST",
        "api_endpoint": "/api/v1/users",
        "impact_summary": "An authenticated user can access or modify other users' data by manipulating the user ID.",
        "image_name": "kavach/security-gateway:latest",
        "image_digest_short": "sha256:7b18e9a",
        "registry_name": "ghcr.io/kavach-security",
        "finding_count": 4,
        "amount": "249",
        "amount_due": "249",
        "invoice_number": "INV-2026-0819",
        "paid_at": "Nov 15, 2026",
        "payment_method_label": "Visa ending in 4242",
        "access_until": "Nov 22, 2026",
        "renewal_date": "Dec 15, 2026",
        "safe_decline_reason": "Card declined: insufficient funds",
        "maintenance_date": "Sunday, Nov 22, 2026",
        "maintenance_start": "02:00 UTC",
        "maintenance_end": "03:30 UTC",
        "timezone": "UTC",
        "affected_services": "Scheduled background scanners",
        "service_name": "Container Registry Webhooks",
        "incident_id": "INC-8192",
        "incident_start": "13:20 UTC",
        "resolved_at": "14:05 UTC",
        "deletion_request_id": "DEL-991823",
    }
    try:
        _, html_content, _ = email_template_service.render(template_id, sample_context)
        return HTMLResponse(content=html_content)
    except KeyError as e:
        raise HTTPException(status_code=404, detail=str(e))


# =============================================================================
# 2. Administrative Delivery Monitoring
# =============================================================================

@router.get("/health")
async def get_notification_provider_health(
    db: AsyncSession = Depends(get_db),
    admin: User = Depends(require_superadmin_user),
):
    """Returns real SMTP/Resend configuration readiness and aggregate delivery counts."""
    from sqlalchemy import func

    cfg_status = email_service.get_delivery_config_status()
    rows = (
        await db.execute(
            select(EmailDeliveryLog.status, func.count(EmailDeliveryLog.id)).group_by(EmailDeliveryLog.status)
        )
    ).all()
    counts = {str(st): int(cnt) for st, cnt in rows if st}
    return {
        "provider": cfg_status,
        "counts": {
            "total": sum(counts.values()),
            "sent": counts.get("SENT", 0) + counts.get("DELIVERED", 0),
            "failed": counts.get("FAILED", 0),
            "not_configured": counts.get("NOT_CONFIGURED", 0),
            "queued": counts.get("QUEUED", 0),
            "skipped": counts.get("SKIPPED_PREFERENCE", 0),
        },
    }


@router.get("/my")
async def list_my_notifications(
    limit: int = Query(20, ge=1, le=50),
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    """Returns real recent email notifications, support ticket replies, and active platform announcements."""
    from app.models.support_models import SupportTicket, SupportTicketReply

    email_stmt = (
        select(EmailDeliveryLog)
        .where(
            (EmailDeliveryLog.user_id == str(current_user.id))
            | (EmailDeliveryLog.recipient_email == current_user.email.lower())
        )
        .order_by(EmailDeliveryLog.created_at.desc())
        .limit(limit)
    )
    email_logs = (await db.execute(email_stmt)).scalars().all()

    ann_stmt = (
        select(PlatformAnnouncement)
        .where(PlatformAnnouncement.status == "PUBLISHED")
        .order_by(PlatformAnnouncement.published_at.desc())
        .limit(10)
    )
    announcements = (await db.execute(ann_stmt)).scalars().all()

    ticket_stmt = (
        select(SupportTicket)
        .where(
            (SupportTicket.user_id == str(current_user.id))
            | (SupportTicket.email == current_user.email.lower())
        )
        .order_by(SupportTicket.updated_at.desc(), SupportTicket.created_at.desc())
        .limit(10)
    )
    user_tickets = (await db.execute(ticket_stmt)).scalars().all()

    items: List[Dict[str, Any]] = []
    for a in announcements:
        items.append({
            "id": f"ann-{a.id}",
            "kind": "announcement",
            "title": a.title,
            "message": a.message,
            "priority": a.priority,
            "created_at": a.published_at.isoformat() if a.published_at else None,
        })
    for t in user_tickets:
        rep_stmt = (
            select(SupportTicketReply)
            .where(SupportTicketReply.ticket_id == t.id)
            .order_by(SupportTicketReply.created_at.desc())
        )
        replies = (await db.execute(rep_stmt)).scalars().all()
        admin_replies = [r for r in replies if str(r.sender_type or "").upper() == "ADMIN"]
        latest_admin = admin_replies[0] if admin_replies else None
        event_ts = (
            latest_admin.created_at
            if latest_admin and latest_admin.created_at
            else (t.updated_at or t.created_at)
        )
        items.append({
            "id": f"ticket-{t.id}",
            "kind": "support_reply" if latest_admin else "support_ticket",
            "ticket_id": str(t.id),
            "ticket_code": t.ticket_code,
            "href": f"/support?ticket={t.ticket_code}",
            "title": (
                f"[{t.ticket_code}] Reply from {latest_admin.sender_name}: {t.subject}"
                if latest_admin
                else f"[{t.ticket_code}] Ticket {t.status}: {t.subject}"
            ),
            "message": (
                latest_admin.message[:140]
                if latest_admin
                else f"Status: {t.status} · Priority: {t.priority} · {len(replies)} {'reply' if len(replies) == 1 else 'replies'}"
            ),
            "status": t.status,
            "created_at": event_ts.isoformat() if event_ts else None,
        })
    for l in email_logs:
        items.append({
            "id": str(l.id),
            "kind": "email",
            "title": l.subject or l.template_id,
            "message": f"{l.category} · {l.status}",
            "status": l.status,
            "template_id": l.template_id,
            "created_at": l.created_at.isoformat() if l.created_at else None,
        })

    items.sort(key=lambda x: x.get("created_at") or "", reverse=True)
    return {
        "total": len(items[:limit]),
        "open_tickets": sum(1 for t in user_tickets if (t.status or "OPEN").upper() in {"OPEN", "IN_PROGRESS"}),
        "items": items[:limit],
    }


@router.get("/logs")
async def list_delivery_logs(
    recipient: Optional[str] = Query(None, description="Filter by recipient email"),
    template_id: Optional[str] = Query(None, description="Filter by template ID"),
    category: Optional[str] = Query(None, description="Filter by category"),
    status_filter: Optional[str] = Query(None, alias="status", description="Filter by status: QUEUED, SENT, FAILED, NOT_CONFIGURED, SKIPPED_PREFERENCE"),
    project_id: Optional[str] = Query(None, description="Filter by project ID"),
    limit: int = Query(50, ge=1, le=200),
    offset: int = Query(0, ge=0),
    db: AsyncSession = Depends(get_db),
    admin: User = Depends(require_superadmin_user),
):
    """Administrative email delivery audit ledger."""
    service = NotificationService(db)
    return await service.list_logs(
        recipient=recipient,
        template_id=template_id,
        category=category,
        status=status_filter,
        project_id=project_id,
        limit=limit,
        offset=offset,
    )


@router.post("/logs/{log_id}/retry")
async def retry_delivery(
    log_id: str,
    db: AsyncSession = Depends(get_db),
    admin: User = Depends(require_superadmin_user),
):
    """Retries a failed email delivery attempt."""
    stmt = select(EmailDeliveryLog).where(EmailDeliveryLog.id == log_id)
    log_entry = (await db.execute(stmt)).scalar_one_or_none()
    if not log_entry:
        raise HTTPException(status_code=404, detail="Email delivery log not found")

    service = NotificationService(db)
    res = await service.dispatch(
        template_id=log_entry.template_id,
        recipient_email=log_entry.recipient_email,
        context=log_entry.context_data or {},
        user_id=log_entry.user_id,
        project_id=log_entry.project_id,
        workspace_id=log_entry.workspace_id,
        event_id=log_entry.event_id,
        idempotency_key=f"retry:{log_id}:{uuid.uuid4().hex[:6]}",
        sync_delivery=True,
    )
    return {"status": "retry_completed", "result": res}


# =============================================================================
# 3. User Notification Preferences
# =============================================================================

@router.get("/preferences/{user_id}")
async def get_user_preferences(
    user_id: str,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    """Retrieves notification preferences for a user."""
    try:
        u_uuid = uuid.UUID(str(user_id))
    except ValueError:
        raise HTTPException(status_code=400, detail="Invalid user UUID format")

    if current_user.id != u_uuid and not current_user.is_superuser:
        raise HTTPException(status_code=403, detail="Not authorized to read another user's preferences")

    stmt = select(UserNotificationPreferences).where(UserNotificationPreferences.user_id == u_uuid)
    prefs = (await db.execute(stmt)).scalar_one_or_none()
    if not prefs:
        return {
            "user_id": str(user_id),
            "email_security_alerts": True,
            "email_weekly_digest": True,
            "email_login_alerts": True,
            "email_scan_completed": True,
            "email_policy_violations": True,
            "slack_notifications_enabled": False,
            "slack_webhook_url": None,
        }
    return {
        "user_id": str(prefs.user_id),
        "email_security_alerts": prefs.email_security_alerts,
        "email_weekly_digest": prefs.email_weekly_digest,
        "email_login_alerts": prefs.email_login_alerts,
        "email_scan_completed": prefs.email_scan_completed,
        "email_policy_violations": prefs.email_policy_violations,
        "slack_notifications_enabled": prefs.slack_notifications_enabled,
        "slack_webhook_url": prefs.slack_webhook_url,
    }


@router.put("/preferences/{user_id}")
async def update_user_preferences(
    user_id: str,
    payload: NotificationPreferencesUpdate,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    """Updates notification preferences for a user."""
    try:
        u_uuid = uuid.UUID(str(user_id))
    except ValueError:
        raise HTTPException(status_code=400, detail="Invalid user UUID format")

    if current_user.id != u_uuid and not current_user.is_superuser:
        raise HTTPException(status_code=403, detail="Not authorized to modify another user's preferences")

    stmt = select(UserNotificationPreferences).where(UserNotificationPreferences.user_id == u_uuid)
    prefs = (await db.execute(stmt)).scalar_one_or_none()
    if not prefs:
        prefs = UserNotificationPreferences(
            user_id=u_uuid,
            email_security_alerts=payload.email_security_alerts if payload.email_security_alerts is not None else True,
            email_weekly_digest=payload.email_weekly_digest if payload.email_weekly_digest is not None else True,
            email_login_alerts=payload.email_login_alerts if payload.email_login_alerts is not None else True,
            email_scan_completed=payload.email_scan_completed if payload.email_scan_completed is not None else True,
            email_policy_violations=payload.email_policy_violations if payload.email_policy_violations is not None else True,
            slack_notifications_enabled=payload.slack_notifications_enabled if payload.slack_notifications_enabled is not None else False,
            slack_webhook_url=payload.slack_webhook_url,
        )
        db.add(prefs)
    else:
        if payload.email_security_alerts is not None:
            prefs.email_security_alerts = payload.email_security_alerts
        if payload.email_weekly_digest is not None:
            prefs.email_weekly_digest = payload.email_weekly_digest
        if payload.email_login_alerts is not None:
            prefs.email_login_alerts = payload.email_login_alerts
        if payload.email_scan_completed is not None:
            prefs.email_scan_completed = payload.email_scan_completed
        if payload.email_policy_violations is not None:
            prefs.email_policy_violations = payload.email_policy_violations
        if payload.slack_notifications_enabled is not None:
            prefs.slack_notifications_enabled = payload.slack_notifications_enabled
        if payload.slack_webhook_url is not None:
            prefs.slack_webhook_url = payload.slack_webhook_url

    await db.commit()
    return {"status": "success", "preferences": {
        "user_id": str(prefs.user_id),
        "email_security_alerts": prefs.email_security_alerts,
        "email_weekly_digest": prefs.email_weekly_digest,
        "email_login_alerts": prefs.email_login_alerts,
        "email_scan_completed": prefs.email_scan_completed,
        "email_policy_violations": prefs.email_policy_violations,
        "slack_notifications_enabled": prefs.slack_notifications_enabled,
        "slack_webhook_url": prefs.slack_webhook_url,
    }}


# =============================================================================
# 4. Live Test Dispatch
# =============================================================================

@router.post("/test-send")
async def send_test_email(
    payload: TestSendPayload,
    db: AsyncSession = Depends(get_db),
    admin: User = Depends(require_superadmin_user),
):
    """Dispatches a live test email using the selected template to the requested address."""
    from datetime import datetime, timezone
    from app.core.config import get_frontend_base_url, get_settings

    settings = get_settings()
    fe_base = get_frontend_base_url(settings)
    now_str = datetime.now(timezone.utc).strftime("%b %d, %Y, %I:%M %p (UTC)")

    # Validate template existence up front
    email_template_service.get_template_def(payload.template_id)

    recipient_local = str(payload.recipient_email).split("@")[0]
    context: Dict[str, Any] = {
        "first_name": (admin.name or recipient_local).split()[0],
        "user_email": str(payload.recipient_email),
        "actor_email": admin.email,
        "workspace_name": "Kavach Platform Workspace",
        "workspace_url": f"{fe_base}/overview",
        "created_at": now_str,
        "sign_in_time": now_str,
        "device": "SuperAdmin Diagnostics",
        "coarse_location": "Operator Console",
        "masked_ip": "Verified Session",
        "sessions_url": f"{fe_base}/settings?tab=security",
        "founder_name": getattr(settings, "founder_name", "Mayur Bharvad"),
        "founder_title": getattr(settings, "founder_title", "Founder, Kavach Security"),
    }
    if payload.context_override:
        context.update(payload.context_override)

    svc = NotificationService(db)
    res = await svc.dispatch(
        template_id=payload.template_id,
        recipient_email=str(payload.recipient_email),
        context=context,
        user_id=str(admin.id),
        idempotency_key=f"test:{payload.template_id}:{payload.recipient_email}:{uuid.uuid4().hex[:6]}",
        sync_delivery=True,
    )
    return {"status": res.get("status", "dispatched"), "result": res}

