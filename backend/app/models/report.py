import uuid
from datetime import datetime, timezone
from typing import Any, Dict, List, Optional
from sqlalchemy import Boolean, DateTime, ForeignKey, Integer, JSON, String, Text
from sqlalchemy.dialects.postgresql import UUID
from sqlalchemy.orm import Mapped, mapped_column

from app.models.base import Base, TimestampMixin


class GeneratedReport(Base, TimestampMixin):
    """
    Persisted security report generated from authoritative PostgreSQL scan & policy data.
    """
    __tablename__ = "generated_reports"

    id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    report_id: Mapped[str] = mapped_column(String(50), nullable=False, index=True)  # e.g. KAV-RPT-01
    title: Mapped[str] = mapped_column(String(255), nullable=False)
    report_type: Mapped[str] = mapped_column(String(100), nullable=False, index=True)
    scope: Mapped[str] = mapped_column(String(100), nullable=False, default="Organization")
    repository: Mapped[Optional[str]] = mapped_column(String(255), nullable=True)
    branch: Mapped[Optional[str]] = mapped_column(String(100), nullable=True, default="main")
    timeframe: Mapped[str] = mapped_column(String(50), nullable=False, default="30d")
    format: Mapped[str] = mapped_column(String(20), nullable=False, default="PDF")
    status: Mapped[str] = mapped_column(String(30), nullable=False, default="READY", index=True)
    progress: Mapped[int] = mapped_column(Integer, nullable=False, default=100)
    sections: Mapped[List[str]] = mapped_column(JSON, nullable=False, default=list)
    retention_days: Mapped[int] = mapped_column(Integer, nullable=False, default=90)
    total_findings: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    critical_count: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    high_count: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    medium_count: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    low_count: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    fixed_count: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    executive_posture_score: Mapped[Optional[int]] = mapped_column(Integer, nullable=True)
    provenance_hash: Mapped[Optional[str]] = mapped_column(String(128), nullable=True)
    report_payload: Mapped[Dict[str, Any]] = mapped_column(JSON, nullable=False, default=dict)
    created_by: Mapped[str] = mapped_column(String(150), nullable=False, default="system")
    expires_at: Mapped[Optional[datetime]] = mapped_column(DateTime(timezone=True), nullable=True)


class ReportSchedule(Base, TimestampMixin):
    """
    Recurring security report schedule persisted in PostgreSQL.
    """
    __tablename__ = "report_schedules"

    id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    name: Mapped[str] = mapped_column(String(255), nullable=False)
    report_id: Mapped[str] = mapped_column(String(50), nullable=False, index=True)
    report_type: Mapped[str] = mapped_column(String(100), nullable=False)
    scope: Mapped[str] = mapped_column(String(100), nullable=False, default="Organization")
    repository: Mapped[Optional[str]] = mapped_column(String(255), nullable=True)
    branch: Mapped[Optional[str]] = mapped_column(String(100), nullable=True, default="main")
    timeframe: Mapped[str] = mapped_column(String(50), nullable=False, default="30d")
    format: Mapped[str] = mapped_column(String(20), nullable=False, default="PDF")
    recurrence: Mapped[str] = mapped_column(String(30), nullable=False, default="weekly")  # weekly | monthly
    day_of_period: Mapped[str] = mapped_column(String(30), nullable=False, default="Monday")
    run_time: Mapped[str] = mapped_column(String(20), nullable=False, default="09:00")
    timezone_name: Mapped[str] = mapped_column(String(80), nullable=False, default="UTC")
    recipients: Mapped[List[str]] = mapped_column(JSON, nullable=False, default=list)
    retention_days: Mapped[int] = mapped_column(Integer, nullable=False, default=90)
    auto_delete: Mapped[bool] = mapped_column(Boolean, nullable=False, default=True)
    status: Mapped[str] = mapped_column(String(30), nullable=False, default="ACTIVE", index=True)  # ACTIVE | PAUSED | FAILED
    next_run_at: Mapped[Optional[datetime]] = mapped_column(DateTime(timezone=True), nullable=True)
    last_run_at: Mapped[Optional[datetime]] = mapped_column(DateTime(timezone=True), nullable=True)
    created_by: Mapped[str] = mapped_column(String(150), nullable=False, default="system")


class ReportDeliveryLog(Base, TimestampMixin):
    """
    Delivery history for scheduled or ad-hoc report deliveries.
    """
    __tablename__ = "report_delivery_logs"

    id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    schedule_id: Mapped[Optional[uuid.UUID]] = mapped_column(
        UUID(as_uuid=True),
        ForeignKey("report_schedules.id", ondelete="SET NULL"),
        nullable=True,
        index=True,
    )
    generated_report_id: Mapped[Optional[uuid.UUID]] = mapped_column(
        UUID(as_uuid=True),
        ForeignKey("generated_reports.id", ondelete="SET NULL"),
        nullable=True,
        index=True,
    )
    report_name: Mapped[str] = mapped_column(String(255), nullable=False)
    recipients: Mapped[List[str]] = mapped_column(JSON, nullable=False, default=list)
    status: Mapped[str] = mapped_column(String(30), nullable=False, default="DELIVERED")  # DELIVERED | FAILED
    details: Mapped[str] = mapped_column(Text, nullable=False, default="")
    error_message: Mapped[Optional[str]] = mapped_column(Text, nullable=True)
    run_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        nullable=False,
        default=lambda: datetime.now(timezone.utc),
    )

