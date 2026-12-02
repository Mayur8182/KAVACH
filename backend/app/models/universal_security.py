"""
Kavach Universal Security Intelligence & Execution Gateway Models.

Persists real operational state in PostgreSQL/SQLite for:
- `SpecialistAgentExecution`: Per-agent execution logs, retries, timeouts, permissions & approval bindings
- `SecurityMemoryRecord`: Continuous Security Memory across scans, investigations & verified remediations
- `UniversalSecurityAssessment`: Multi-domain assessment & compliance provenance snapshots
"""

from __future__ import annotations

import uuid
from datetime import datetime, timezone
from typing import Any, Dict, List, Optional

from sqlalchemy import DateTime, Float, ForeignKey, Integer, JSON, String, Text
from sqlalchemy.dialects.postgresql import UUID
from sqlalchemy.orm import Mapped, mapped_column

from app.models.base import Base, TimestampMixin


class SpecialistAgentExecution(Base, TimestampMixin):
    """
    Immutable execution log for each of Kavach's 20 specialist security agents.
    Tracks independent permissions, timeout, retry attempts, approval policy, and evidence refs.
    """

    __tablename__ = "specialist_agent_executions"

    id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    project_id: Mapped[Optional[uuid.UUID]] = mapped_column(
        UUID(as_uuid=True), ForeignKey("projects.id", ondelete="CASCADE"), nullable=True, index=True
    )
    user_id: Mapped[Optional[uuid.UUID]] = mapped_column(
        UUID(as_uuid=True), ForeignKey("users.id", ondelete="SET NULL"), nullable=True, index=True
    )
    session_id: Mapped[Optional[str]] = mapped_column(String(120), nullable=True, index=True)
    request_id: Mapped[str] = mapped_column(String(120), nullable=False, index=True)
    workflow_id: Mapped[Optional[str]] = mapped_column(String(120), nullable=True, index=True)

    agent_key: Mapped[str] = mapped_column(String(80), nullable=False, index=True)
    agent_name: Mapped[str] = mapped_column(String(160), nullable=False)
    domain: Mapped[str] = mapped_column(String(80), nullable=False, index=True)
    action: Mapped[str] = mapped_column(String(120), nullable=False, default="ASSESS")

    status: Mapped[str] = mapped_column(
        String(40),
        nullable=False,
        default="RUNNING",
        index=True,
        comment="QUEUED | RUNNING | COMPLETED | FAILED | TIMEOUT | DENIED | REQUIRES_APPROVAL",
    )
    attempt_count: Mapped[int] = mapped_column(Integer, nullable=False, default=1)
    max_retries: Mapped[int] = mapped_column(Integer, nullable=False, default=1)
    timeout_seconds: Mapped[int] = mapped_column(Integer, nullable=False, default=60)
    approval_policy: Mapped[str] = mapped_column(String(64), nullable=False, default="AUTO")
    approval_id: Mapped[Optional[uuid.UUID]] = mapped_column(UUID(as_uuid=True), nullable=True, index=True)

    required_permissions: Mapped[List[str]] = mapped_column(JSON, default=list, nullable=False)
    input_summary: Mapped[Dict[str, Any]] = mapped_column(JSON, default=dict, nullable=False)
    output_summary: Mapped[Dict[str, Any]] = mapped_column(JSON, default=dict, nullable=False)
    evidence_refs: Mapped[List[Dict[str, Any]]] = mapped_column(JSON, default=list, nullable=False)
    error_message: Mapped[Optional[str]] = mapped_column(Text, nullable=True)

    duration_ms: Mapped[float] = mapped_column(Float, nullable=False, default=0.0)
    started_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=lambda: datetime.now(timezone.utc), nullable=False
    )
    completed_at: Mapped[Optional[datetime]] = mapped_column(DateTime(timezone=True), nullable=True)


class SecurityMemoryRecord(Base, TimestampMixin):
    """
    Continuous Security Memory entry linking historical findings, investigations,
    remediations, and regression checks with cryptographic provenance.
    """

    __tablename__ = "security_memory_records"

    id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    project_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), ForeignKey("projects.id", ondelete="CASCADE"), nullable=False, index=True
    )
    memory_type: Mapped[str] = mapped_column(
        String(64),
        nullable=False,
        index=True,
        comment="FINDING_HISTORY | INVESTIGATION | REMEDIATION | REGRESSION | POSTURE_SNAPSHOT",
    )
    domain: Mapped[str] = mapped_column(String(80), nullable=False, index=True)
    entity_key: Mapped[str] = mapped_column(String(255), nullable=False, index=True)
    canonical_fingerprint: Mapped[str] = mapped_column(String(128), nullable=False, index=True)
    title: Mapped[str] = mapped_column(String(500), nullable=False)
    state: Mapped[str] = mapped_column(
        String(40),
        nullable=False,
        default="OPEN",
        index=True,
        comment="OPEN | INVESTIGATED | PATCH_PROPOSED | VERIFIED_FIXED | REGRESSED | ACCEPTED_RISK",
    )
    severity: Mapped[str] = mapped_column(String(32), nullable=False, default="MEDIUM")
    occurrence_count: Mapped[int] = mapped_column(Integer, nullable=False, default=1)
    source_engine: Mapped[str] = mapped_column(String(120), nullable=False, default="kavach-gateway")
    evidence_provenance: Mapped[Dict[str, Any]] = mapped_column(JSON, default=dict, nullable=False)
    summary_data: Mapped[Dict[str, Any]] = mapped_column(JSON, default=dict, nullable=False)

    first_seen_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=lambda: datetime.now(timezone.utc), nullable=False
    )
    last_seen_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=lambda: datetime.now(timezone.utc), nullable=False
    )


class UniversalSecurityAssessment(Base, TimestampMixin):
    """
    Persisted multi-domain security assessment snapshot produced by `kavach.security.assess`
    or `kavach.security.compliance`.
    """

    __tablename__ = "universal_security_assessments"

    id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    project_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), ForeignKey("projects.id", ondelete="CASCADE"), nullable=False, index=True
    )
    requested_by: Mapped[str] = mapped_column(String(255), nullable=False)
    assessment_type: Mapped[str] = mapped_column(String(64), nullable=False, default="UNIVERSAL_ASSESSMENT")
    domains_evaluated: Mapped[List[str]] = mapped_column(JSON, default=list, nullable=False)
    agents_invoked: Mapped[List[str]] = mapped_column(JSON, default=list, nullable=False)
    status: Mapped[str] = mapped_column(String(40), nullable=False, default="COMPLETED")
    findings_count: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    risk_summary: Mapped[Dict[str, Any]] = mapped_column(JSON, default=dict, nullable=False)
    domain_results: Mapped[Dict[str, Any]] = mapped_column(JSON, default=dict, nullable=False)
    evidence_provenance: Mapped[Dict[str, Any]] = mapped_column(JSON, default=dict, nullable=False)
    duration_ms: Mapped[float] = mapped_column(Float, nullable=False, default=0.0)

