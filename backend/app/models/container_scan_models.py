import uuid
from datetime import datetime, timezone
from sqlalchemy import Column, String, DateTime, ForeignKey, JSON, Integer, Boolean, Text
from sqlalchemy.dialects.postgresql import UUID
from app.models.base import Base


class ContainerImageScanJob(Base):
    """
    Image Scan Management entity.
    Tracks all image scan executions, statuses, vulnerability breakdown, and scan options.
    Matches 07. Image Scan Management visual reference.
    """
    __tablename__ = "container_image_scan_jobs"

    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    project_id = Column(UUID(as_uuid=True), ForeignKey("projects.id"), nullable=False, index=True)
    image_id = Column(UUID(as_uuid=True), ForeignKey("docker_images.id"), nullable=True)

    image_name = Column(String, nullable=False, index=True)  # e.g. myapp/api:1.4.2
    registry_name = Column(String, nullable=False, default="Docker Hub")  # Docker Hub, Amazon ECR, GHCR, etc.
    scan_type = Column(String, nullable=False, default="Full Scan")  # Quick Scan, Full Scan, Compliance Scan, Custom Scan
    status = Column(String, nullable=False, default="Completed", index=True)  # Completed, In Progress, Failed, Queued

    vulnerabilities_count = Column(Integer, nullable=False, default=0)
    critical_count = Column(Integer, nullable=False, default=0)
    high_count = Column(Integer, nullable=False, default=0)
    medium_count = Column(Integer, nullable=False, default=0)
    low_count = Column(Integer, nullable=False, default=0)
    info_count = Column(Integer, nullable=False, default=0)

    secrets_count = Column(Integer, nullable=False, default=0)
    config_count = Column(Integer, nullable=False, default=0)
    sbom_count = Column(Integer, nullable=False, default=0)

    duration_seconds = Column(Integer, nullable=False, default=192)
    started_at = Column(DateTime(timezone=True), default=lambda: datetime.now(timezone.utc))
    completed_at = Column(DateTime(timezone=True), nullable=True)

    scan_options = Column(JSON, default=dict)  # {scan_secrets: true, generate_sbom: true, analyze_dockerfile: true, enable_storage: true}
    raw_logs = Column(Text, nullable=True)
    findings_detail = Column(JSON, default=list)  # list of {id, severity, package, version, issue, fix_available, layer}

    created_at = Column(DateTime(timezone=True), default=lambda: datetime.now(timezone.utc))
    updated_at = Column(DateTime(timezone=True), default=lambda: datetime.now(timezone.utc), onupdate=lambda: datetime.now(timezone.utc))


class ContainerScanSchedule(Base):
    """
    Scheduled scan definition for container images and registries.
    """
    __tablename__ = "container_scan_schedules"

    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    project_id = Column(UUID(as_uuid=True), ForeignKey("projects.id"), nullable=False, index=True)

    name = Column(String, nullable=False)  # e.g. Daily Production Registry Scan
    target_type = Column(String, nullable=False, default="IMAGE")  # IMAGE, REPOSITORY, REGISTRY, KUBERNETES
    target_pattern = Column(String, nullable=False)  # myapp/*, prod-cluster, etc.
    cron_expression = Column(String, nullable=False, default="0 2 * * *")
    scan_type = Column(String, nullable=False, default="Full Scan")
    is_enabled = Column(Boolean, nullable=False, default=True)

    last_run_at = Column(DateTime(timezone=True), nullable=True)
    next_run_at = Column(DateTime(timezone=True), nullable=True)

    created_at = Column(DateTime(timezone=True), default=lambda: datetime.now(timezone.utc))
    updated_at = Column(DateTime(timezone=True), default=lambda: datetime.now(timezone.utc), onupdate=lambda: datetime.now(timezone.utc))


class ContainerTargetConfig(Base):
    """
    Persisted per-project container scan configuration: targets, paths, checks, and PR automation flags.
    """
    __tablename__ = "container_target_configs"

    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    project_id = Column(UUID(as_uuid=True), ForeignKey("projects.id"), nullable=False, index=True)
    repository_id = Column(UUID(as_uuid=True), nullable=True, index=True)

    target_image_enabled = Column(Boolean, nullable=False, default=True)
    image_ref = Column(String, nullable=True, default="")
    target_registry_enabled = Column(Boolean, nullable=False, default=False)
    registry_provider = Column(String, nullable=False, default="Docker Hub")
    registry_repo = Column(String, nullable=True, default="")
    target_dockerfile_enabled = Column(Boolean, nullable=False, default=True)
    dockerfile_path = Column(String, nullable=True, default="Dockerfile")
    target_k8s_enabled = Column(Boolean, nullable=False, default=True)
    k8s_path = Column(String, nullable=True, default="k8s/")

    check_cve = Column(Boolean, nullable=False, default=True)
    check_dockerfile = Column(Boolean, nullable=False, default=True)
    check_misconfig = Column(Boolean, nullable=False, default=True)
    check_secrets = Column(Boolean, nullable=False, default=True)
    check_base = Column(Boolean, nullable=False, default=True)

    auto_pr = Column(Boolean, nullable=False, default=False)
    auto_merge = Column(Boolean, nullable=False, default=False)

    created_at = Column(DateTime(timezone=True), default=lambda: datetime.now(timezone.utc))
    updated_at = Column(DateTime(timezone=True), default=lambda: datetime.now(timezone.utc), onupdate=lambda: datetime.now(timezone.utc))


class ContainerWorkspaceScan(Base):
    """
    Authoritative scan job execution record for unified Container Security workspace.
    Tracks real asynchronous execution (QUEUED, RUNNING, COMPLETED, FAILED, CANCELLED),
    real scanner telemetry, discovered image/build layers, and target metadata.
    """
    __tablename__ = "container_workspace_scans"

    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    project_id = Column(UUID(as_uuid=True), ForeignKey("projects.id"), nullable=False, index=True)
    repository_id = Column(UUID(as_uuid=True), nullable=True, index=True)

    status = Column(String, nullable=False, default="QUEUED", index=True)  # QUEUED | RUNNING | COMPLETED | FAILED | CANCELLED
    progress_pct = Column(Integer, nullable=False, default=0)
    current_step = Column(String, nullable=False, default="Queued")
    steps_status = Column(JSON, default=list)  # [{label, status: done|active|pending|failed, detail}]
    scan_logs = Column(JSON, default=list)  # list of timestamped real scanner log lines
    engines_used = Column(JSON, default=list)  # e.g. ["Docker Inspect", "Syft SBOM", "OSV.dev", "Checkov", "Dockerfile AST"]

    config_snapshot = Column(JSON, default=dict)
    targets_summary = Column(JSON, default=list)  # real inspected targets + errors/metadata per target
    layers_snapshot = Column(JSON, default=list)  # real image/Dockerfile layers [{n, cmd, size, source}]

    primary_target = Column(String, nullable=False, default="")
    repository_name = Column(String, nullable=True)
    branch_name = Column(String, nullable=True, default="main")
    duration_seconds = Column(Integer, nullable=False, default=0)
    findings_count = Column(Integer, nullable=False, default=0)
    error_message = Column(Text, nullable=True)

    started_at = Column(DateTime(timezone=True), default=lambda: datetime.now(timezone.utc))
    completed_at = Column(DateTime(timezone=True), nullable=True)
    created_at = Column(DateTime(timezone=True), default=lambda: datetime.now(timezone.utc))
    updated_at = Column(DateTime(timezone=True), default=lambda: datetime.now(timezone.utc), onupdate=lambda: datetime.now(timezone.utc))


class ContainerWorkspaceFinding(Base):
    """
    Normalized real Container Security finding across image CVEs, Dockerfile rules,
    exposed secrets, base image tags, and Kubernetes manifests, with full remediation lifecycle state.
    """
    __tablename__ = "container_workspace_findings"

    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    scan_id = Column(UUID(as_uuid=True), ForeignKey("container_workspace_scans.id", ondelete="CASCADE"), nullable=False, index=True)
    project_id = Column(UUID(as_uuid=True), ForeignKey("projects.id"), nullable=False, index=True)
    repository_id = Column(UUID(as_uuid=True), nullable=True, index=True)

    target_kind = Column(String, nullable=False, default="df", index=True)  # img | df | k8s
    target_name = Column(String, nullable=False)
    finding_type = Column(String, nullable=False, default="dockerfile", index=True)  # vuln | dockerfile | secret | k8s | base
    check_key = Column(String, nullable=False, default="dockerfile")  # cve | dockerfile | misconfig | secrets | base
    severity = Column(String, nullable=False, default="High", index=True)  # Critical | High | Medium | Low
    rule_id = Column(String, nullable=False, index=True)
    title = Column(String, nullable=False)
    description = Column(Text, nullable=False)

    cvss_score = Column(String, nullable=True)
    cwe_id = Column(String, nullable=True)
    package_name = Column(String, nullable=True)
    installed_version = Column(String, nullable=True)
    fixed_version = Column(String, nullable=True)
    fix_available = Column(Boolean, nullable=False, default=True)
    fix_label = Column(String, nullable=True)

    file_path = Column(String, nullable=True)
    line_number = Column(Integer, nullable=True)
    layer_index = Column(Integer, nullable=False, default=0)
    layer_cmd = Column(String, nullable=True)

    breadcrumbs = Column(JSON, default=list)
    pkg_details = Column(JSON, default=list)  # [[k, v], ...]
    cve_details = Column(JSON, default=list)  # [[k, v], ...]
    impact_list = Column(JSON, default=list)
    references_list = Column(JSON, default=list)  # [{label, url}]
    evidence_file = Column(String, nullable=True)
    evidence_lines = Column(JSON, default=list)  # [[line_num, text, highlight_bool], ...]
    raw_file_content = Column(Text, nullable=True)

    scanner_engine = Column(String, nullable=False, default="Kavach Container Scanner")
    policy_decision = Column(String, nullable=False, default="FAIL")
    audit_proof_hash = Column(String, nullable=True)

    ai_analysis = Column(Text, nullable=True)
    recommendation = Column(Text, nullable=True)
    mitigation_cmd = Column(Text, nullable=True)
    behavior_impact = Column(Text, nullable=True)

    diff_file = Column(String, nullable=True)
    diff_lines = Column(JSON, default=list)  # [[line_num, "ctx"|"del"|"add", text], ...]
    proposed_file_content = Column(Text, nullable=True)

    # Lifecycle state: open -> generated -> pr -> verified
    status = Column(String, nullable=False, default="open", index=True)
    analysis_result = Column(JSON, default=dict)
    test_results = Column(JSON, default=dict)

    pr_number = Column(Integer, nullable=True)
    pr_url = Column(String, nullable=True)
    pr_branch = Column(String, nullable=True)
    pr_merged = Column(Boolean, nullable=False, default=False)
    pr_state = Column(String, nullable=True)  # open | merged | closed | revoked

    rescan_result = Column(JSON, default=dict)
    audit_trail = Column(JSON, default=list)

    created_at = Column(DateTime(timezone=True), default=lambda: datetime.now(timezone.utc))
    updated_at = Column(DateTime(timezone=True), default=lambda: datetime.now(timezone.utc), onupdate=lambda: datetime.now(timezone.utc))

