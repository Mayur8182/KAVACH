"""Authenticated Customer Support Center & Ticket Management Router.

Allows signed-in users to:
- Submit support queries/tickets persisted in PostgreSQL
- Notify founder/support inbox and receive confirmation email via NotificationService
- View their own support ticket history and full admin/user reply thread
- Post follow-up replies that alert the support desk via email
"""

import secrets
import uuid
from datetime import datetime, timezone
from typing import Any, Dict, List, Optional

from fastapi import APIRouter, Depends, HTTPException, Query, Request, status
from pydantic import BaseModel, Field
from sqlalchemy import desc, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import get_frontend_base_url, get_settings, get_support_recipient_email
from app.core.database import get_db
from app.core.security import get_current_user
from app.models.audit_event import AuditEvent
from app.models.support_models import SupportTicket, SupportTicketReply
from app.models.user import User
from app.services.notification_service import notification_service

router = APIRouter(prefix="/support", tags=["Support & Tickets"])

ALLOWED_INQUIRY_LABELS = {
    "technical_support": "Technical Support",
    "security_advisory": "Security Advisory",
    "bug_report": "Bug Report",
    "billing_plan": "Billing & Plan",
    "mcp_integration": "MCP Integration",
    "github_integration": "GitHub Integration",
    "enterprise_sales": "Enterprise Sales",
    "demo_request": "Demo Request",
    "partnership": "Partnership",
    "general": "General Support",
    "support": "Support",
}


class CreateSupportTicketRequest(BaseModel):
    inquiry_type: str = Field(default="technical_support", max_length=80)
    subject: str = Field(min_length=3, max_length=255)
    message: str = Field(min_length=5, max_length=5000)
    priority: str = Field(default="MEDIUM", pattern="^(LOW|MEDIUM|HIGH|URGENT)$")
    company: Optional[str] = Field(default=None, max_length=150)
    phone: Optional[str] = Field(default=None, max_length=40)


class ReplySupportTicketRequest(BaseModel):
    message: str = Field(min_length=2, max_length=5000)


async def create_and_notify_support_ticket(
    *,
    db: AsyncSession,
    name: str,
    email: str,
    subject: str,
    message: str,
    inquiry_type: str = "support",
    priority: str = "MEDIUM",
    company: Optional[str] = None,
    phone: Optional[str] = None,
    user_id: Optional[str] = None,
    source: str = "contact_page",
    client_ip: str = "unknown",
    user_agent: str = "unknown",
    request_id: Optional[str] = None,
) -> Dict[str, Any]:
    """
    Shared transactional ticket persistence + bidirectional email dispatcher used by
    both public /api/v1/contact and authenticated /api/v1/support/tickets.
    """
    settings = get_settings()
    fe_base = get_frontend_base_url(settings)
    now = datetime.now(timezone.utc)
    now_str = now.strftime("%b %d, %Y, %I:%M %p (UTC)")
    ticket_code = f"KAV-{secrets.token_hex(3).upper()}"
    clean_type = inquiry_type.strip().lower().replace(" ", "_") or "support"
    type_label = ALLOWED_INQUIRY_LABELS.get(clean_type, inquiry_type.replace("_", " ").title())
    source_label = "Public Contact Page" if source == "contact_page" else "In-App Support Center"
    sla = "Within 2 business hours" if clean_type in ("security_advisory", "enterprise_sales", "technical_support") else "Within 4 business hours"

    ticket = SupportTicket(
        id=uuid.uuid4(),
        ticket_code=ticket_code,
        user_id=str(user_id) if user_id else None,
        name=name.strip(),
        email=email.strip().lower(),
        company=company.strip() if company else None,
        phone=phone.strip() if phone else None,
        inquiry_type=clean_type,
        subject=subject.strip(),
        message=message.strip(),
        priority=priority.upper(),
        status="OPEN",
        source=source,
        admin_email_status="QUEUED",
        requester_email_status="QUEUED",
        metadata_json={
            "ip_address": client_ip,
            "user_agent": user_agent[:300],
            "request_id": request_id,
        },
    )
    db.add(ticket)

    audit_event = AuditEvent(
        id=uuid.uuid4(),
        action="SUPPORT_TICKET_CREATED",
        resource_type="support_ticket",
        resource_id=ticket_code,
        actor_type="user" if user_id else "visitor",
        actor_id=str(user_id) if user_id else email.strip().lower(),
        status="SUCCESS",
        timestamp=now,
        event_metadata={
            "ticket_id": str(ticket.id),
            "ticket_code": ticket_code,
            "name": ticket.name,
            "email": ticket.email,
            "inquiry_type": clean_type,
            "priority": ticket.priority,
            "source": source,
            "request_id": request_id,
        },
    )
    db.add(audit_event)
    await db.commit()
    await db.refresh(ticket)

    admin_inbox = get_support_recipient_email(settings)
    admin_result: Dict[str, Any] = {"success": False, "status": "NOT_CONFIGURED", "error": "No support recipient inbox configured"}
    if admin_inbox:
        admin_result = await notification_service.dispatch(
            template_id="support_inquiry_admin_alert",
            recipient_email=admin_inbox,
            context={
                "ticket_code": ticket_code,
                "inquiry_type_label": type_label,
                "requester_name": ticket.name,
                "requester_display": f"{ticket.name} <{ticket.email}>",
                "company": ticket.company or "—",
                "phone": ticket.phone or "—",
                "ticket_subject": ticket.subject,
                "inquiry_message": ticket.message,
                "source_label": source_label,
                "submitted_at": now_str,
                "admin_ticket_url": f"{fe_base}/superadmin/support",
            },
            event_id=str(ticket.id),
            idempotency_key=f"support_admin:{ticket.id}",
            reply_to=ticket.email,
            sync_delivery=False,
        )

    requester_result = await notification_service.dispatch(
        template_id="support_inquiry_confirmation",
        recipient_email=ticket.email,
        context={
            "first_name": ticket.name.split()[0] if ticket.name else "there",
            "ticket_code": ticket_code,
            "ticket_subject": ticket.subject,
            "inquiry_type_label": type_label,
            "inquiry_message": ticket.message,
            "ticket_status": "OPEN",
            "estimated_response_sla": sla,
            "submitted_at": now_str,
            "support_portal_url": f"{fe_base}/support" if user_id else f"{fe_base}/contact",
        },
        user_id=user_id,
        event_id=str(ticket.id),
        idempotency_key=f"support_confirm:{ticket.id}",
        reply_to=admin_inbox,
        sync_delivery=False,
    )

    ticket.admin_email_status = str(admin_result.get("status") or ("FAILED" if not admin_result.get("success") else "QUEUED"))
    ticket.requester_email_status = str(requester_result.get("status") or ("FAILED" if not requester_result.get("success") else "QUEUED"))
    await db.commit()
    await db.refresh(ticket)

    return {
        "ticket": ticket,
        "ticket_code": ticket_code,
        "sla": sla,
        "admin_email": admin_result,
        "requester_email": requester_result,
    }


def _serialize_ticket(ticket: SupportTicket, replies: Optional[List[SupportTicketReply]] = None) -> Dict[str, Any]:
    return {
        "id": str(ticket.id),
        "ticket_code": ticket.ticket_code,
        "user_id": ticket.user_id,
        "name": ticket.name,
        "email": ticket.email,
        "company": ticket.company,
        "phone": ticket.phone,
        "inquiry_type": ticket.inquiry_type,
        "subject": ticket.subject,
        "message": ticket.message,
        "priority": ticket.priority,
        "status": ticket.status,
        "source": ticket.source,
        "assigned_to": ticket.assigned_to,
        "admin_email_status": ticket.admin_email_status,
        "requester_email_status": ticket.requester_email_status,
        "created_at": ticket.created_at.isoformat() if ticket.created_at else None,
        "updated_at": ticket.updated_at.isoformat() if ticket.updated_at else None,
        "resolved_at": ticket.resolved_at.isoformat() if ticket.resolved_at else None,
        "replies": [
            {
                "id": str(r.id),
                "sender_type": r.sender_type,
                "sender_name": r.sender_name,
                "sender_email": r.sender_email,
                "message": r.message,
                "email_status": r.email_status,
                "created_at": r.created_at.isoformat() if r.created_at else None,
            }
            for r in (replies or [])
        ],
    }


@router.post("/tickets", status_code=status.HTTP_201_CREATED, summary="Submit authenticated support ticket")
async def submit_support_ticket(
    payload: CreateSupportTicketRequest,
    request: Request,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    client_ip = request.client.host if request.client else "unknown"
    user_agent = request.headers.get("User-Agent", "unknown")
    request_id = getattr(request.state, "request_id", None)

    outcome = await create_and_notify_support_ticket(
        db=db,
        name=current_user.name or current_user.email.split("@")[0],
        email=current_user.email,
        subject=payload.subject,
        message=payload.message,
        inquiry_type=payload.inquiry_type,
        priority=payload.priority,
        company=payload.company,
        phone=payload.phone,
        user_id=str(current_user.id),
        source="in_app_support",
        client_ip=client_ip,
        user_agent=user_agent,
        request_id=request_id,
    )
    ticket = outcome["ticket"]
    return {
        "status": "success",
        "ticket_id": str(ticket.id),
        "ticket_code": ticket.ticket_code,
        "estimated_response_sla": outcome["sla"],
        "email_delivery": {
            "support_inbox_notified": outcome["admin_email"].get("status"),
            "confirmation_email": outcome["requester_email"].get("status"),
        },
        "ticket": _serialize_ticket(ticket, []),
    }


@router.get("/tickets", summary="List current user's support tickets")
async def list_my_support_tickets(
    status_filter: Optional[str] = Query(None, alias="status"),
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    stmt = (
        select(SupportTicket)
        .where(
            (SupportTicket.user_id == str(current_user.id)) | (SupportTicket.email == current_user.email.lower())
        )
        .order_by(desc(SupportTicket.created_at))
    )
    if status_filter and status_filter.upper() != "ALL":
        stmt = stmt.where(SupportTicket.status == status_filter.upper())

    tickets = (await db.execute(stmt)).scalars().all()
    items = []
    for t in tickets:
        rep_stmt = (
            select(SupportTicketReply)
            .where(SupportTicketReply.ticket_id == t.id)
            .order_by(SupportTicketReply.created_at.asc())
        )
        replies = (await db.execute(rep_stmt)).scalars().all()
        items.append(_serialize_ticket(t, replies))
    return {"total": len(items), "tickets": items}


@router.get("/tickets/{ticket_id}", summary="Get support ticket details & thread")
async def get_my_support_ticket(
    ticket_id: str,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    try:
        tid = uuid.UUID(ticket_id)
    except ValueError:
        raise HTTPException(status_code=400, detail="Invalid ticket UUID format")

    ticket = await db.get(SupportTicket, tid)
    if not ticket:
        raise HTTPException(status_code=404, detail="Support ticket not found")

    is_owner = (ticket.user_id == str(current_user.id)) or (ticket.email.lower() == current_user.email.lower())
    if not is_owner and not current_user.is_superuser:
        raise HTTPException(status_code=403, detail="Not authorized to access this support ticket")

    rep_stmt = (
        select(SupportTicketReply)
        .where(SupportTicketReply.ticket_id == ticket.id)
        .order_by(SupportTicketReply.created_at.asc())
    )
    replies = (await db.execute(rep_stmt)).scalars().all()
    return _serialize_ticket(ticket, replies)


@router.post("/tickets/{ticket_id}/reply", summary="Add customer follow-up reply to support ticket")
async def add_customer_ticket_reply(
    ticket_id: str,
    payload: ReplySupportTicketRequest,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    try:
        tid = uuid.UUID(ticket_id)
    except ValueError:
        raise HTTPException(status_code=400, detail="Invalid ticket UUID format")

    ticket = await db.get(SupportTicket, tid)
    if not ticket:
        raise HTTPException(status_code=404, detail="Support ticket not found")

    is_owner = (ticket.user_id == str(current_user.id)) or (ticket.email.lower() == current_user.email.lower())
    if not is_owner and not current_user.is_superuser:
        raise HTTPException(status_code=403, detail="Not authorized to reply to this support ticket")

    settings = get_settings()
    fe_base = get_frontend_base_url(settings)
    admin_inbox = get_support_recipient_email(settings)
    now_str = datetime.now(timezone.utc).strftime("%b %d, %Y, %I:%M %p (UTC)")

    reply = SupportTicketReply(
        id=uuid.uuid4(),
        ticket_id=ticket.id,
        sender_type="USER",
        sender_user_id=str(current_user.id),
        sender_name=current_user.name or current_user.email.split("@")[0],
        sender_email=current_user.email,
        message=payload.message.strip(),
        email_status="QUEUED",
    )
    if ticket.status == "RESOLVED":
        ticket.status = "OPEN"
    db.add(reply)
    await db.commit()
    await db.refresh(reply)

    email_status = "NOT_CONFIGURED"
    if admin_inbox:
        dispatch_res = await notification_service.dispatch(
            template_id="support_inquiry_admin_alert",
            recipient_email=admin_inbox,
            context={
                "ticket_code": ticket.ticket_code,
                "inquiry_type_label": f"Customer Reply ({ticket.inquiry_type})",
                "requester_name": reply.sender_name,
                "requester_display": f"{reply.sender_name} <{reply.sender_email}>",
                "company": ticket.company or "—",
                "phone": ticket.phone or "—",
                "ticket_subject": ticket.subject,
                "inquiry_message": reply.message,
                "source_label": "In-App Support Thread",
                "submitted_at": now_str,
                "admin_ticket_url": f"{fe_base}/superadmin/support",
            },
            event_id=str(reply.id),
            idempotency_key=f"support_user_reply:{reply.id}",
            reply_to=reply.sender_email,
            sync_delivery=False,
        )
        email_status = str(dispatch_res.get("status") or "FAILED")
        reply.email_delivery_log_id = dispatch_res.get("delivery_log_id")
        reply.email_status = email_status
        await db.commit()

    return {
        "status": "success",
        "reply": {
            "id": str(reply.id),
            "sender_type": reply.sender_type,
            "sender_name": reply.sender_name,
            "sender_email": reply.sender_email,
            "message": reply.message,
            "email_status": reply.email_status,
            "created_at": reply.created_at.isoformat() if reply.created_at else None,
        },
    }

