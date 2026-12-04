"""
SQLAlchemy models for the unified Kavach Supply Chain Security workspace.
Persists real asynchronous scan jobs, deterministic findings, CycloneDX SBOM snapshots,
remediation test evidence, GitHub Pull Requests, and full audit trails in PostgreSQL.
"""

import uuid
from datetime import datetime, timezone
from sqlalchemy import Column, String, DateTime, ForeignKey, JSON, Integer, Boolean, Text
from sqlalchemy.dialects.postgresql import UUID
from app.models.base import Base


class SupplyChainScan(Base):
    """Real supply chain scan execution record (QUEUED -> RUNNING -> COMPLETED | FAILED | CANCELLED)."""

    __tablename__ = "supply_chain_scans"

    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    project_id = Column(UUID(as_uuid=True), ForeignKey("projects.id", ondelete="CASCADE"), nullable=False, index=True)
    repository_id = Column(UUID(as_uuid=True), nullable=True, index=True)

    repository_name = Column(String(512), nullable=False, default="")
    branch_name = Column(String(255), nullable=False, default="main")

    status = Column(String(32), nullable=False, default="QUEUED", index=True)
    current_step_index = Column(Integer, nullable=False, default=0)
    current_step_label = Column(String(512), nullable=False, default="Queued")
    checks_status = Column(JSON, default=list)

    packages_scanned = Column(Integer, nullable=False, default=0)
    direct_packages = Column(Integer, nullable=False, default=0)
    transitive_packages = Column(Integer, nullable=False, default=0)
    files_read = Column(JSON, default=list)
    engines_used = Column(JSON, default=list)

    sbom_json = Column(JSON, default=dict)
    scan_logs = Column(JSON, default=list)
    findings_count = Column(Integer, nullable=False, default=0)
    error_message = Column(Text, nullable=True)

    started_at = Column(DateTime(timezone=True), default=lambda: datetime.now(timezone.utc))
    completed_at = Column(DateTime(timezone=True), nullable=True)
    created_at = Column(DateTime(timezone=True), default=lambda: datetime.now(timezone.utc))
    updated_at = Column(DateTime(timezone=True), default=lambda: datetime.now(timezone.utc), onupdate=lambda: datetime.now(timezone.utc))


class SupplyChainPullRequest(Base):
    """Tracks real GitHub Pull Requests created, merged, rolled back, or verified by Supply Chain Auto Fix."""

    __tablename__ = "supply_chain_pull_requests"

    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    project_id = Column(UUID(as_uuid=True), ForeignKey("projects.id", ondelete="CASCADE"), nullable=False, index=True)
    repository_id = Column(UUID(as_uuid=True), nullable=True, index=True)
    scan_id = Column(UUID(as_uuid=True), ForeignKey("supply_chain_scans.id", ondelete="SET NULL"), nullable=True, index=True)

    pr_number = Column(Integer, nullable=False, index=True)
    pr_url = Column(String(1024), nullable=False, default="")
    branch_name = Column(String(512), nullable=False)
    base_branch = Column(String(255), nullable=False, default="main")
    title = Column(String(512), nullable=False)
    status = Column(String(32), nullable=False, default="Open", index=True)  # Open | Merged | Verified | Closed | Rolled back

    finding_ids = Column(JSON, default=list)
    changed_files = Column(JSON, default=list)  # [{file, before, after, title, raw_content, proposed_content}]
    revert_pr_number = Column(Integer, nullable=True)
    error_message = Column(Text, nullable=True)

    created_at = Column(DateTime(timezone=True), default=lambda: datetime.now(timezone.utc))
    updated_at = Column(DateTime(timezone=True), default=lambda: datetime.now(timezone.utc), onupdate=lambda: datetime.now(timezone.utc))


class SupplyChainFinding(Base):
    """Normalized supply chain finding across all 6 checks with real remediation & verification state."""

    __tablename__ = "supply_chain_findings"

    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    scan_id = Column(UUID(as_uuid=True), ForeignKey("supply_chain_scans.id", ondelete="CASCADE"), nullable=False, index=True)
    project_id = Column(UUID(as_uuid=True), ForeignKey("projects.id", ondelete="CASCADE"), nullable=False, index=True)
    repository_id = Column(UUID(as_uuid=True), nullable=True, index=True)
    pr_id = Column(UUID(as_uuid=True), ForeignKey("supply_chain_pull_requests.id", ondelete="SET NULL"), nullable=True, index=True)

    code = Column(String(32), nullable=False, index=True)  # SC-1, SC-2, ...
    severity = Column(String(24), nullable=False, default="Medium", index=True)  # Critical | High | Medium | Low
    finding_type = Column(String(64), nullable=False, index=True)  # Malicious package | Install script | Unpinned version | Lockfile drift | CI pipeline | Provenance | Base image
    check_index = Column(Integer, nullable=False, default=0)  # 0..5

    title = Column(String(512), nullable=False)
    package_ref = Column(String(512), nullable=False)
    file_path = Column(String(512), nullable=False)
    why = Column(Text, nullable=False)
    root_cause = Column(Text, nullable=False)

    dependency_path = Column(JSON, default=list)  # [repo, parent, pkg]
    evidence = Column(JSON, default=list)  # list[str]

    before_snippet = Column(Text, nullable=False, default="")
    after_snippet = Column(Text, nullable=False, default="")
    raw_file_content = Column(Text, nullable=True)
    proposed_file_content = Column(Text, nullable=True)
    fix_available = Column(Boolean, nullable=False, default=True)

    status = Column(String(32), nullable=False, default="open", index=True)  # open | pr | merged | verified | ignored
    assigned_to_id = Column(UUID(as_uuid=True), nullable=True, index=True)
    assigned_to_name = Column(String(255), nullable=True)
    assigned_to_email = Column(String(255), nullable=True)
    analysis_result = Column(JSON, default=dict)
    test_results = Column(JSON, default=dict)
    rescan_result = Column(JSON, default=dict)
    audit_trail = Column(JSON, default=list)

    created_at = Column(DateTime(timezone=True), default=lambda: datetime.now(timezone.utc))
    updated_at = Column(DateTime(timezone=True), default=lambda: datetime.now(timezone.utc), onupdate=lambda: datetime.now(timezone.utc))

