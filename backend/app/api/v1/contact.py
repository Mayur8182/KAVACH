"""Contact and inquiry submission endpoints.

Real inquiry processing with PostgreSQL SupportTicket + AuditEvent persistence
and real transactional email alerts to Support/Founder inbox and requester.
"""

import asyncio
from datetime import datetime
from typing import Any, Dict, List, Optional
from fastapi import APIRouter, Depends, Request, status
from pydantic import BaseModel, EmailStr, Field
from sqlalchemy import desc, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.v1.support import create_and_notify_support_ticket
from app.core.database import get_db
from app.core.security import require_superadmin_user
from app.models.support_models import SupportTicket
from app.models.user import User
from app.services.hubspot_service import hubspot_service

router = APIRouter(prefix="/contact", tags=["Contact & Inquiries"])


class ContactInquiryPayload(BaseModel):
    """Payload for submitting a contact or security advisory inquiry."""
    name: str = Field(min_length=2, max_length=120, description="Full name")
    email: EmailStr = Field(description="Work or contact email address")
    company: Optional[str] = Field(default=None, max_length=150, description="Company or organization name")
    phone: Optional[str] = Field(default=None, max_length=40, description="Contact phone number")
    inquiry_type: Optional[str] = Field(
        default="general",
        description="Type of inquiry: enterprise_sales, security_advisory, demo_request, partnership, support, general",
    )
    subject: Optional[str] = Field(default=None, max_length=255, description="Inquiry subject or topic")
    message: str = Field(min_length=10, max_length=5000, description="Detailed message or requirements")


class ContactInquiryResponse(BaseModel):
    """Response returned upon successful inquiry submission."""
    status: str
    message: str
    inquiry_id: str
    ticket_code: Optional[str] = None
    received_at: datetime
    estimated_response_sla: str
    email_notifications: Dict[str, Any] = Field(default_factory=dict)


class InquiryItem(BaseModel):
    """Summary of a recorded contact inquiry."""
    inquiry_id: str
    ticket_code: Optional[str] = None
    name: str
    email: str
    company: Optional[str] = None
    phone: Optional[str] = None
    inquiry_type: str
    subject: Optional[str] = None
    message: Optional[str] = None
    timestamp: datetime
    status: str
    admin_email_status: Optional[str] = None
    requester_email_status: Optional[str] = None


@router.post(
    "",
    response_model=ContactInquiryResponse,
    status_code=status.HTTP_201_CREATED,
    summary="Submit contact inquiry",
    description="Records a real contact/support ticket in PostgreSQL and dispatches email notifications to Kavach support and requester.",
)
async def submit_contact_inquiry(
    payload: ContactInquiryPayload,
    request: Request,
    db: AsyncSession = Depends(get_db),
) -> ContactInquiryResponse:
    request_id = getattr(request.state, "request_id", None)
    client_ip = request.client.host if request.client else "unknown"
    user_agent = request.headers.get("User-Agent", "unknown")
    clean_subject = (payload.subject or "").strip() or f"Inquiry: {(payload.inquiry_type or 'general').replace('_', ' ').title()}"

    outcome = await create_and_notify_support_ticket(
        db=db,
        name=payload.name,
        email=str(payload.email),
        subject=clean_subject,
        message=payload.message,
        inquiry_type=payload.inquiry_type or "general",
        priority="HIGH" if (payload.inquiry_type or "").lower() == "security_advisory" else "MEDIUM",
        company=payload.company,
        phone=payload.phone,
        user_id=None,
        source="contact_page",
        client_ip=client_ip,
        user_agent=user_agent,
        request_id=request_id,
    )
    ticket = outcome["ticket"]

    # Asynchronously synchronize contact inquiry with HubSpot CRM
    asyncio.create_task(hubspot_service.sync_contact_inquiry(payload.model_dump(), str(ticket.id)))

    return ContactInquiryResponse(
        status="success",
        message=f"Thank you for contacting Kavach Security. Ticket {outcome['ticket_code']} has been logged and our support team notified.",
        inquiry_id=str(ticket.id),
        ticket_code=outcome["ticket_code"],
        received_at=ticket.created_at,
        estimated_response_sla=outcome["sla"],
        email_notifications={
            "support_inbox_status": outcome["admin_email"].get("status"),
            "requester_confirmation_status": outcome["requester_email"].get("status"),
            "provider_error": outcome["admin_email"].get("error") or outcome["requester_email"].get("error"),
        },
    )


@router.get(
    "",
    response_model=List[InquiryItem],
    summary="List contact inquiries (SuperAdmin only)",
    description="Retrieves contact and support inquiries from PostgreSQL. Restricted to SuperAdmin operators.",
)
async def list_contact_inquiries(
    db: AsyncSession = Depends(get_db),
    admin: User = Depends(require_superadmin_user),
) -> List[InquiryItem]:
    stmt = (
        select(SupportTicket)
        .order_by(desc(SupportTicket.created_at))
        .limit(100)
    )
    result = await db.execute(stmt)
    rows = result.scalars().all()

    return [
        InquiryItem(
            inquiry_id=str(row.id),
            ticket_code=row.ticket_code,
            name=row.name,
            email=row.email,
            company=row.company,
            phone=row.phone,
            inquiry_type=row.inquiry_type,
            subject=row.subject,
            message=row.message,
            timestamp=row.created_at,
            status=row.status,
            admin_email_status=row.admin_email_status,
            requester_email_status=row.requester_email_status,
        )
        for row in rows
    ]
