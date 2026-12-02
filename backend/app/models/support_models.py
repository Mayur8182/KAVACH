"""
Kavach Platform Support & Announcement Models
Authoritative PostgreSQL persistence for platform announcements, recipient targeting, and delivery records.
"""

import uuid
from datetime import datetime, timezone
from typing import Any, Dict, Optional
from sqlalchemy import Column, String, DateTime, ForeignKey, Text, JSON, Boolean
from sqlalchemy.dialects.postgresql import UUID
from sqlalchemy.orm import relationship

from app.models.base import Base, TimestampMixin


class PlatformAnnouncement(Base, TimestampMixin):
    """
    Authoritative broadcast announcements published by Founder / SuperAdmin.
    Pushed to tenant workspaces and transactional email channels.
    """
    __tablename__ = "platform_announcements"

    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    title = Column(String(255), nullable=False)
    message = Column(Text, nullable=False)
    priority = Column(String(50), nullable=False, default="INFO")  # INFO, WARNING, CRITICAL
    target_audience = Column(String(50), nullable=False, default="ALL_TENANTS")  # ALL_TENANTS, PRO_USERS, ENTERPRISE
    status = Column(String(50), nullable=False, default="PUBLISHED")  # DRAFT, PUBLISHED, ARCHIVED
    author_id = Column(UUID(as_uuid=True), ForeignKey("users.id", ondelete="SET NULL"), nullable=True)
    author_email = Column(String(255), nullable=True)
    published_at = Column(DateTime(timezone=True), default=lambda: datetime.now(timezone.utc))
    is_dismissible = Column(Boolean, default=True)
    metadata_json = Column(JSON, default=dict)

    # Relationships
    delivery_logs = relationship("AnnouncementDeliveryLog", back_populates="announcement", cascade="all, delete-orphan")


class AnnouncementDeliveryLog(Base, TimestampMixin):
    """Delivery confirmation record per recipient or tenant organization."""
    __tablename__ = "announcement_delivery_logs"

    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    announcement_id = Column(UUID(as_uuid=True), ForeignKey("platform_announcements.id", ondelete="CASCADE"), nullable=False, index=True)
    organization_id = Column(UUID(as_uuid=True), ForeignKey("organizations.id", ondelete="CASCADE"), nullable=True, index=True)
    recipient_email = Column(String(255), nullable=True)
    delivery_channel = Column(String(50), default="IN_APP")  # IN_APP, EMAIL, WEBHOOK
    status = Column(String(50), default="DELIVERED")  # QUEUED, DELIVERED, FAILED
    delivered_at = Column(DateTime(timezone=True), default=lambda: datetime.now(timezone.utc))
    error_message = Column(Text, nullable=True)

    announcement = relationship("PlatformAnnouncement", back_populates="delivery_logs")


class SupportTicket(Base, TimestampMixin):
    """
    Persistent customer support and /contact inquiry ticket.
    Tracked end-to-end across public inquiries, logged-in support requests,
    email delivery status, and SuperAdmin responses.
    """
    __tablename__ = "support_tickets"

    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    ticket_code = Column(String(32), nullable=False, unique=True, index=True)
    user_id = Column(String(36), nullable=True, index=True)
    name = Column(String(120), nullable=False)
    email = Column(String(255), nullable=False, index=True)
    company = Column(String(150), nullable=True)
    phone = Column(String(40), nullable=True)
    inquiry_type = Column(String(80), nullable=False, default="support", index=True)
    subject = Column(String(255), nullable=False)
    message = Column(Text, nullable=False)
    priority = Column(String(32), nullable=False, default="MEDIUM")  # LOW, MEDIUM, HIGH, URGENT
    status = Column(String(32), nullable=False, default="OPEN", index=True)  # OPEN, IN_PROGRESS, RESOLVED, CLOSED
    source = Column(String(50), nullable=False, default="contact_page")  # contact_page, in_app_support
    assigned_to = Column(String(255), nullable=True)
    admin_email_status = Column(String(50), nullable=False, default="QUEUED")
    requester_email_status = Column(String(50), nullable=False, default="QUEUED")
    resolved_at = Column(DateTime(timezone=True), nullable=True)
    metadata_json = Column(JSON, default=dict)

    replies = relationship(
        "SupportTicketReply",
        back_populates="ticket",
        cascade="all, delete-orphan",
        order_by="SupportTicketReply.created_at.asc()",
    )


class SupportTicketReply(Base, TimestampMixin):
    """Conversation reply on a SupportTicket (requester follow-up or SuperAdmin response)."""
    __tablename__ = "support_ticket_replies"

    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    ticket_id = Column(UUID(as_uuid=True), ForeignKey("support_tickets.id", ondelete="CASCADE"), nullable=False, index=True)
    sender_type = Column(String(20), nullable=False, default="ADMIN")  # USER, ADMIN
    sender_user_id = Column(String(36), nullable=True)
    sender_name = Column(String(120), nullable=False)
    sender_email = Column(String(255), nullable=False)
    message = Column(Text, nullable=False)
    email_delivery_log_id = Column(String(64), nullable=True)
    email_status = Column(String(50), nullable=False, default="NOT_APPLICABLE")

    ticket = relationship("SupportTicket", back_populates="replies")
