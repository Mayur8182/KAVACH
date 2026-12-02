"""
Thing Attack — Models
Step 05 Offensive-Security Execution, Attack Surface, DAST, Pentest & Verification Models.

Rules:
- Real database persistence in PostgreSQL / SQLite
- LLM proposes. Deterministic security systems decide. Runtime evidence proves.
- Distinguish: HYPOTHESIS, SIMULATION, OBSERVED, VERIFIED, FAILED, UNKNOWN, NOT TESTED.
- Full provenance for every node and edge in attack paths.
"""

import uuid
from datetime import datetime, timezone
from typing import Optional, List, Dict, Any
from sqlalchemy import (
    Column,
    String,
    DateTime,
    ForeignKey,
    JSON,
    Integer,
    Float,
    Boolean,
    Text,
    Index,
)
from sqlalchemy.dialects.postgresql import UUID
from app.models.base import Base


class AttackSurfaceAsset(Base):
    """
    Externally reachable or potentially attackable asset.
    Asset types: Domain, Subdomain, IP, Web Application, API, GraphQL Endpoint,
    Service, Load Balancer, Cloud Asset, Container, Kubernetes Service, External Dependency.
    """
    __tablename__ = "attack_surface_assets"

    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    project_id = Column(UUID(as_uuid=True), ForeignKey("projects.id"), nullable=False, index=True)
    
    name = Column(String(255), nullable=False, index=True)
    asset_type = Column(String(64), nullable=False, index=True)  # DOMAIN, SUBDOMAIN, IP, WEB_APP, API, GRAPHQL, SERVICE, LOAD_BALANCER, CLOUD_ASSET, CONTAINER, K8S_SERVICE, EXTERNAL_DEPENDENCY
    environment = Column(String(64), nullable=False, default="production", index=True)  # production, staging, development, preview
    exposure = Column(String(64), nullable=False, default="INTERNET", index=True)  # INTERNET, INTERNAL, PARTNER, VPC, ISOLATED
    technology = Column(String(128), nullable=True)  # FastAPI, Node.js, Next.js, NGINX, GraphQL, Python, Go, etc.
    target_url = Column(String(512), nullable=True)
    ip_address = Column(String(64), nullable=True)
    port = Column(Integer, nullable=True)
    
    last_seen = Column(DateTime(timezone=True), default=lambda: datetime.now(timezone.utc))
    last_tested = Column(DateTime(timezone=True), nullable=True)
    risk_level = Column(String(32), nullable=False, default="UNKNOWN", index=True)  # CRITICAL, HIGH, MEDIUM, LOW, SAFE, UNKNOWN
    status = Column(String(32), nullable=False, default="ACTIVE", index=True)  # ACTIVE, INACTIVE, ARCHIVED, DEPRECATED
    ownership = Column(String(128), nullable=True)  # Team, service owner or department
    
    metadata_ = Column("metadata", JSON, default=dict)
    created_at = Column(DateTime(timezone=True), default=lambda: datetime.now(timezone.utc))
    updated_at = Column(DateTime(timezone=True), default=lambda: datetime.now(timezone.utc), onupdate=lambda: datetime.now(timezone.utc))


class AttackApiEndpoint(Base):
    """
    Discovered API endpoint with explicit discovery provenance and security test tracking.
    """
    __tablename__ = "attack_api_endpoints"

    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    project_id = Column(UUID(as_uuid=True), ForeignKey("projects.id"), nullable=False, index=True)
    asset_id = Column(UUID(as_uuid=True), ForeignKey("attack_surface_assets.id"), nullable=True, index=True)
    
    path = Column(String(512), nullable=False, index=True)
    method = Column(String(16), nullable=False, default="GET", index=True)  # GET, POST, PUT, DELETE, PATCH, OPTIONS, HEAD
    auth_type = Column(String(64), nullable=False, default="NONE", index=True)  # JWT, OAUTH2, API_KEY, MUTUAL_TLS, NONE, SESSION, BASIC
    discovery_source = Column(String(64), nullable=False, default="OPENAPI", index=True)  # OPENAPI, TRAFFIC, GATEWAY, REPOSITORY, RUNTIME_TELEMETRY, CRAWLER, MANUAL, CLOUD_INTEGRATION
    api_category = Column(String(64), nullable=False, default="REST")  # REST, GRAPHQL, GRPC, WEBSOCKET, WEBHOOK
    
    parameters = Column(JSON, default=list)  # Query, path, and header parameters
    request_schema = Column(JSON, default=dict)
    response_schema = Column(JSON, default=dict)
    data_access = Column(JSON, default=list)  # Types of data accessed (PII, Financial, Internal, Public)
    dependencies = Column(JSON, default=list)  # Upstream / downstream microservices
    
    risk_level = Column(String(32), nullable=False, default="UNKNOWN", index=True)  # CRITICAL, HIGH, MEDIUM, LOW, SAFE, UNKNOWN
    test_status = Column(String(32), nullable=False, default="NOT_TESTED", index=True)  # NOT_TESTED, TESTING, VERIFIED_SAFE, FINDING_DETECTED, EXPLOITABLE, BLOCKED, INCONCLUSIVE
    security_checks = Column(JSON, default=dict)  # State of checks: BOLA, IDOR, SSRF, injection, auth_bypass, rate_limit, etc.
    
    last_seen = Column(DateTime(timezone=True), default=lambda: datetime.now(timezone.utc))
    last_tested = Column(DateTime(timezone=True), nullable=True)
    created_at = Column(DateTime(timezone=True), default=lambda: datetime.now(timezone.utc))


class AttackDiscoveryRun(Base):
    """
    Automated or manual API & service discovery job.
    """
    __tablename__ = "attack_discovery_runs"

    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    project_id = Column(UUID(as_uuid=True), ForeignKey("projects.id"), nullable=False, index=True)
    
    source = Column(String(64), nullable=False)  # OPENAPI, REPOSITORY, GATEWAY, RUNTIME_TRAFFIC, CRAWLER
    target = Column(String(512), nullable=False)
    status = Column(String(32), nullable=False, default="QUEUED", index=True)  # QUEUED, RUNNING, COMPLETED, FAILED, CANCELLED
    endpoints_discovered = Column(Integer, default=0)
    shadow_apis_detected = Column(Integer, default=0)
    zombie_apis_detected = Column(Integer, default=0)
    
    logs = Column(JSON, default=list)
    error_message = Column(Text, nullable=True)
    
    started_at = Column(DateTime(timezone=True), nullable=True)
    completed_at = Column(DateTime(timezone=True), nullable=True)
    created_at = Column(DateTime(timezone=True), default=lambda: datetime.now(timezone.utc))


class AttackDastRun(Base):
    """
    Dynamic Application Security Testing (DAST) execution lifecycle.
    """
    __tablename__ = "attack_dast_runs"

    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    project_id = Column(UUID(as_uuid=True), ForeignKey("projects.id"), nullable=False, index=True)
    target_id = Column(UUID(as_uuid=True), nullable=True, index=True)
    target_url = Column(String(512), nullable=False)
    environment = Column(String(64), nullable=False, default="production")
    
    status = Column(String(32), nullable=False, default="CREATED", index=True)  # CREATED, QUEUED, RUNNING, DISCOVERING, TESTING, VALIDATING, COMPLETED, FAILED, CANCEL_REQUESTED, CANCELLED
    progress_percentage = Column(Integer, default=0)
    test_profile = Column(String(64), default="OWASP_TOP_10")  # OWASP_TOP_10, API_SECURITY_TOP_10, FULL_AUDIT, LIGHTWEIGHT_PASSIVE
    auth_config = Column(JSON, default=dict)
    scope = Column(JSON, default=dict)
    safety_policy = Column(JSON, default=dict)  # max_rate_limit, destructive_test: false, allowed_paths
    
    endpoints_discovered = Column(Integer, default=0)
    endpoints_tested = Column(Integer, default=0)
    findings_count = Column(Integer, default=0)
    
    requires_approval = Column(Boolean, default=False)
    is_approved = Column(Boolean, default=True)
    approved_by = Column(String(128), nullable=True)
    
    raw_logs = Column(JSON, default=list)
    error_reason = Column(Text, nullable=True)
    
    started_at = Column(DateTime(timezone=True), nullable=True)
    completed_at = Column(DateTime(timezone=True), nullable=True)
    created_at = Column(DateTime(timezone=True), default=lambda: datetime.now(timezone.utc))


class AttackPentest(Base):
    """
    Controlled Pentest workspace with full 14-stage lifecycle, multi-category types,
    target binding, encrypted auth identities, discovery, test configuration, and retesting.
    """
    __tablename__ = "attack_pentests"

    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    project_id = Column(UUID(as_uuid=True), ForeignKey("projects.id"), nullable=False, index=True)

    name = Column(String(255), nullable=False)
    project_name = Column(String(255), nullable=True)
    organization_name = Column(String(255), nullable=True)
    description = Column(Text, nullable=True)
    environment = Column(String(64), nullable=False, default="production")
    status = Column(String(32), nullable=False, default="DRAFT", index=True)

    # Pentest type(s) & approach (Web, API, AI, Mobile, Network | black_box, white_box, hybrid)
    categories = Column(JSON, default=lambda: ["web"])
    testing_approach = Column(String(32), nullable=False, default="black_box")
    target_kind = Column(String(32), nullable=False, default="domain")
    target_value = Column(String(512), nullable=True)
    repository_id = Column(String(64), nullable=True)
    branch = Column(String(128), nullable=False, default="main")

    # Execution policy & configuration
    execution_profile = Column(String(32), nullable=False, default="balanced")  # safe, balanced, advanced
    max_concurrency = Column(Integer, default=4)
    rate_limit_rps = Column(Integer, default=25)
    non_destructive_only = Column(Boolean, default=True)
    pause_on_5xx = Column(Boolean, default=True)
    maintenance_window_only = Column(Boolean, default=False)
    selected_test_ids = Column(JSON, default=list)
    excluded_assets = Column(JSON, default=list)
    notification_settings = Column(JSON, default=dict)

    scope = Column(JSON, default=dict)  # allowed_domains, allowed_ips, allowed_endpoints, excluded_targets
    rules_of_engagement = Column(JSON, default=dict)
    test_modules = Column(JSON, default=list)

    requires_approval = Column(Boolean, default=False)
    approved_by = Column(String(128), nullable=True)
    approved_at = Column(DateTime(timezone=True), nullable=True)

    current_step = Column(Integer, default=1)
    current_stage = Column(String(64), default="DRAFT")
    progress_percentage = Column(Integer, default=0)
    posture_score = Column(Integer, nullable=True)
    findings_count = Column(Integer, default=0)
    attack_paths_count = Column(Integer, default=0)
    executive_summary = Column(Text, nullable=True)

    paused_at = Column(DateTime(timezone=True), nullable=True)
    launched_at = Column(DateTime(timezone=True), nullable=True)
    completed_at = Column(DateTime(timezone=True), nullable=True)
    created_at = Column(DateTime(timezone=True), default=lambda: datetime.now(timezone.utc))
    updated_at = Column(DateTime(timezone=True), default=lambda: datetime.now(timezone.utc), onupdate=lambda: datetime.now(timezone.utc))

    # Phase 1 — Scope Enforcement & Execution Budget
    emergency_stopped = Column(Boolean, default=False, nullable=False)
    emergency_stop_reason = Column(Text, nullable=True)
    lease_id = Column(String(64), nullable=True)         # revocable execution lease
    lease_revoked_at = Column(DateTime(timezone=True), nullable=True)
    execution_status = Column(String(32), nullable=True)  # mirrors CustomerExecutionState
    request_budget_max = Column(Integer, default=5000)
    request_budget_used = Column(Integer, default=0)
    max_delegation_depth = Column(Integer, default=4)


class AttackFindingRecord(Base):
    """
    Offensive security finding with rigorous exploitability separation, evidence,
    remediation diffs, PR links, and verification retest history.
    Severity != Exploitability.
    """
    __tablename__ = "attack_findings"

    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    project_id = Column(UUID(as_uuid=True), ForeignKey("projects.id"), nullable=False, index=True)
    target_id = Column(UUID(as_uuid=True), nullable=True, index=True)
    asset_id = Column(UUID(as_uuid=True), ForeignKey("attack_surface_assets.id"), nullable=True, index=True)
    endpoint_id = Column(UUID(as_uuid=True), ForeignKey("attack_api_endpoints.id"), nullable=True, index=True)
    dast_run_id = Column(UUID(as_uuid=True), ForeignKey("attack_dast_runs.id"), nullable=True, index=True)
    pentest_id = Column(UUID(as_uuid=True), ForeignKey("attack_pentests.id"), nullable=True, index=True)

    title = Column(String(255), nullable=False)
    description = Column(Text, nullable=False)
    severity = Column(String(32), nullable=False, default="HIGH", index=True)  # CRITICAL, HIGH, MEDIUM, LOW, INFORMATIONAL
    exploitability = Column(String(32), nullable=False, default="THEORETICAL", index=True)
    attack_type = Column(String(64), nullable=False, default="API_VULNERABILITY", index=True)

    cwe_id = Column(String(64), nullable=True)
    owasp_category = Column(String(128), nullable=True)
    confidence = Column(String(32), nullable=False, default="HIGH")  # HIGH, MEDIUM, LOW
    verification_status = Column(String(32), nullable=False, default="NEEDS_REVIEW", index=True)  # SUSPECTED, NEEDS_REVIEW, CONFIRMED, FALSE_POSITIVE
    affected_endpoint = Column(String(512), nullable=True)
    affected_role = Column(String(128), nullable=True)
    technical_explanation = Column(Text, nullable=True)
    expected_behavior = Column(Text, nullable=True)
    observed_behavior = Column(Text, nullable=True)
    business_impact = Column(Text, nullable=True)

    reproduction_steps = Column(Text, nullable=True)
    remediation_guidance = Column(Text, nullable=True)

    original_code = Column(Text, nullable=True)
    patched_code = Column(Text, nullable=True)
    patch_diff = Column(Text, nullable=True)
    remediation_status = Column(String(32), nullable=False, default="NONE", index=True)  # NONE, GENERATED, APPLIED, PR_OPENED, MERGED
    pr_url = Column(String(512), nullable=True)
    pr_number = Column(Integer, nullable=True)
    pr_branch = Column(String(255), nullable=True)
    retest_history_json = Column(JSON, default=list)

    # Cross-product context links
    related_code = Column(JSON, default=dict)
    related_cloud_resource = Column(JSON, default=dict)
    related_runtime_event = Column(JSON, default=dict)

    retest_status = Column(String(32), nullable=False, default="NONE", index=True)  # NONE, RETESTING, VERIFIED_FIXED, STILL_VULNERABLE, PARTIALLY_FIXED, INCONCLUSIVE, NOT_REPRODUCIBLE
    verification_evidence_id = Column(UUID(as_uuid=True), nullable=True)

    created_at = Column(DateTime(timezone=True), default=lambda: datetime.now(timezone.utc))
    updated_at = Column(DateTime(timezone=True), default=lambda: datetime.now(timezone.utc), onupdate=lambda: datetime.now(timezone.utc))

    # Phase 1 — Finding lifecycle, deduplication, CVSS, agent provenance
    lifecycle_status = Column(String(32), nullable=False, default="CANDIDATE", index=True)
    # CANDIDATE | SUSPECTED | VALIDATED | PROVEN_IMPACT | FALSE_POSITIVE | ACCEPTED_RISK | REMEDIATED | RETESTED
    dedup_fingerprint = Column(String(64), nullable=True, index=True)
    cvss_score = Column(Float, nullable=True)
    cvss_vector = Column(String(128), nullable=True)
    discovery_agent = Column(String(64), nullable=True)
    independent_validator_agent = Column(String(64), nullable=True)
    tool_execution_id = Column(String(64), nullable=True)


class AttackEvidenceItem(Base):
    """
    Redacted verifiable proof of exploit or defensive enforcement.
    """
    __tablename__ = "attack_evidence_items"

    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    project_id = Column(UUID(as_uuid=True), ForeignKey("projects.id"), nullable=False, index=True)
    finding_id = Column(UUID(as_uuid=True), ForeignKey("attack_findings.id"), nullable=True, index=True)
    dast_run_id = Column(UUID(as_uuid=True), nullable=True, index=True)
    pentest_id = Column(UUID(as_uuid=True), nullable=True, index=True)
    
    evidence_type = Column(String(64), nullable=False)  # HTTP_INTERACTION, PAYLOAD_EXECUTION, DATA_EXTRACTION, PRIVILEGE_ESCALATION, BLOCKED_BY_PROTECT
    source = Column(String(64), nullable=False)  # DAST_ENGINE, PENTEST_RUNNER, RUNTIME_SENSOR, OPA_GATEWAY
    target_url = Column(String(512), nullable=False)
    
    request_headers = Column(JSON, default=dict)  # Redacted
    request_payload = Column(Text, nullable=True)  # Redacted
    response_status = Column(Integer, nullable=True)
    response_headers = Column(JSON, default=dict)  # Redacted
    response_body_redacted = Column(Text, nullable=True)
    
    trace_id = Column(String(128), nullable=True)
    verification_method = Column(String(128), nullable=True)
    is_redacted = Column(Boolean, default=True)
    observed_at = Column(DateTime(timezone=True), default=lambda: datetime.now(timezone.utc))


class AttackPathGraphRecord(Base):
    """
    Multi-hop attack path chaining with node and edge provenance.
    Provenance: OBSERVED, CONFIGURED, INFERRED, VERIFIED.
    """
    __tablename__ = "attack_path_graphs"

    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    project_id = Column(UUID(as_uuid=True), ForeignKey("projects.id"), nullable=False, index=True)
    finding_id = Column(UUID(as_uuid=True), nullable=True, index=True)
    
    title = Column(String(255), nullable=False)
    risk_score = Column(Float, default=8.5)
    criticality = Column(String(32), default="CRITICAL")
    
    nodes = Column(JSON, nullable=False)  # [{"id": "...", "label": "...", "type": "...", "provenance": "..."}]
    edges = Column(JSON, nullable=False)  # [{"from": "...", "to": "...", "label": "...", "provenance": "..."}]
    target_asset = Column(String(255), nullable=True)
    blast_radius = Column(Text, nullable=True)
    mitre_techniques = Column(JSON, default=list)
    
    verified = Column(Boolean, default=False)
    created_at = Column(DateTime(timezone=True), default=lambda: datetime.now(timezone.utc))


class AttackSchedule(Base):
    """
    Automated security scan & test schedules.
    """
    __tablename__ = "attack_schedules"

    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    project_id = Column(UUID(as_uuid=True), ForeignKey("projects.id"), nullable=False, index=True)
    
    name = Column(String(255), nullable=False)
    test_type = Column(String(64), nullable=False)  # DAST, API_DISCOVERY, PENTEST, CONTINUOUS_RECON
    frequency = Column(String(64), nullable=False)  # DAILY, WEEKLY, CRON, DEPLOYMENT_TRIGGERED, NEW_ENDPOINT_TRIGGERED
    cron_expression = Column(String(64), nullable=True)
    target_url = Column(String(512), nullable=True)
    
    is_active = Column(Boolean, default=True)
    last_run_at = Column(DateTime(timezone=True), nullable=True)
    next_run_at = Column(DateTime(timezone=True), nullable=True)
    config = Column(JSON, default=dict)
    
    created_at = Column(DateTime(timezone=True), default=lambda: datetime.now(timezone.utc))


class AttackReport(Base):
    """
    Persisted report generated from real offensive testing & verification data.
    """
    __tablename__ = "attack_reports"

    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    project_id = Column(UUID(as_uuid=True), ForeignKey("projects.id"), nullable=False, index=True)
    
    title = Column(String(255), nullable=False)
    report_type = Column(String(64), nullable=False)  # PENTEST, DAST, API_SECURITY, ATTACK_SURFACE, ATTACK_PATH, VERIFICATION, EXECUTIVE, COMPLIANCE
    status = Column(String(32), default="READY")  # GENERATING, READY, FAILED
    
    summary = Column(Text, nullable=True)
    metrics = Column(JSON, default=dict)
    file_format = Column(String(16), default="JSON")  # JSON, PDF, HTML, MARKDOWN
    download_url = Column(String(512), nullable=True)
    
    generated_at = Column(DateTime(timezone=True), default=lambda: datetime.now(timezone.utc))


class AttackPolicy(Base):
    """
    Deterministic safety policy and rules of engagement guardrails.
    """
    __tablename__ = "attack_policies"

    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    project_id = Column(UUID(as_uuid=True), ForeignKey("projects.id"), nullable=False, index=True)
    
    name = Column(String(255), nullable=False)
    policy_type = Column(String(64), nullable=False)  # RATE_LIMIT, DESTRUCTIVE_TEST, PRODUCTION_SAFETY, APPROVAL_REQUIREMENT, SCOPE_ENFORCEMENT
    rules = Column(JSON, default=dict)
    is_enforced = Column(Boolean, default=True)
    
    created_at = Column(DateTime(timezone=True), default=lambda: datetime.now(timezone.utc))


class PentestTargetVerification(Base):
    """Stores cryptographic domain/endpoint/repository verification state and real check outputs."""
    __tablename__ = "pentest_target_verifications"

    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    pentest_id = Column(UUID(as_uuid=True), ForeignKey("attack_pentests.id", ondelete="CASCADE"), nullable=False, index=True)
    project_id = Column(UUID(as_uuid=True), nullable=False, index=True)

    target_kind = Column(String(32), nullable=False)  # domain, rest_api, graphql, github, gitlab, mcp, mobile, network
    target_value = Column(String(512), nullable=False)
    verification_token = Column(String(128), nullable=False)
    verification_method = Column(String(64), nullable=False, default="DNS_TXT")  # DNS_TXT, HTTP_WELL_KNOWN, GITHUB_APP, GITLAB_TOKEN, MCP_HANDSHAKE, REACHABILITY, CIDR_AUTHORIZATION
    status = Column(String(32), nullable=False, default="PENDING", index=True)  # PENDING, VERIFIED, FAILED
    checks_json = Column(JSON, default=list)
    resolved_ips = Column(JSON, default=list)
    error_message = Column(Text, nullable=True)

    verified_at = Column(DateTime(timezone=True), nullable=True)
    created_at = Column(DateTime(timezone=True), default=lambda: datetime.now(timezone.utc))


class PentestIdentity(Base):
    """
    Encrypted test role credentials stored via Fernet vault (`encrypt_secret`).
    Raw passwords, tokens, and cookies are NEVER returned in frontend API responses or logs.
    """
    __tablename__ = "pentest_identities"

    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    pentest_id = Column(UUID(as_uuid=True), ForeignKey("attack_pentests.id", ondelete="CASCADE"), nullable=False, index=True)
    project_id = Column(UUID(as_uuid=True), nullable=False, index=True)

    role_label = Column(String(64), nullable=False)  # Super Admin, Admin, Standard User, Read Only, Tenant A, Tenant B, Anonymous
    name = Column(String(128), nullable=False)
    auth_method = Column(String(32), nullable=False, default="BEARER_JWT")  # BEARER_JWT, SESSION_COOKIE, API_KEY, BASIC_AUTH, FORM_LOGIN, NONE
    login_url = Column(String(512), nullable=True)
    username_hint = Column(String(128), nullable=True)
    header_name = Column(String(64), nullable=False, default="Authorization")
    encrypted_secret = Column(Text, nullable=True)
    encrypted_session_token = Column(Text, nullable=True)
    mfa_config = Column(JSON, default=dict)
    is_enabled = Column(Boolean, default=True)
    session_status = Column(String(32), nullable=False, default="UNTESTED")  # UNTESTED, VERIFIED, FAILED, ANONYMOUS
    verification_detail = Column(Text, nullable=True)
    last_tested_at = Column(DateTime(timezone=True), nullable=True)
    created_at = Column(DateTime(timezone=True), default=lambda: datetime.now(timezone.utc))


class PentestDiscoveredAsset(Base):
    """Application attack surface asset discovered by crawler, OpenAPI, GraphQL, MCP, AST, or manual entry."""
    __tablename__ = "pentest_discovered_assets"

    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    pentest_id = Column(UUID(as_uuid=True), ForeignKey("attack_pentests.id", ondelete="CASCADE"), nullable=False, index=True)
    project_id = Column(UUID(as_uuid=True), nullable=False, index=True)

    asset_path = Column(String(512), nullable=False)
    asset_type = Column(String(64), nullable=False, default="REST_API")  # WEB_ROUTE, REST_API, GRAPHQL, AI_ENDPOINT, RAG_PIPELINE, MCP_TOOL, AUTH_FLOW, FORM, UPLOAD, SERVICE, MOBILE_DEEPLINK, REPO_FILE
    http_method = Column(String(16), nullable=False, default="GET")
    discovery_source = Column(String(64), nullable=False, default="HTTP_CRAWLER")
    verification_status = Column(String(32), nullable=False, default="DISCOVERED")  # VERIFIED, DISCOVERED, EXCLUDED
    auth_required = Column(String(32), nullable=False, default="PUBLIC")  # PUBLIC, AUTH, ADMIN, INTERNAL
    technologies = Column(JSON, default=list)
    input_params = Column(JSON, default=list)
    included_in_scope = Column(Boolean, default=True)
    metadata_json = Column(JSON, default=dict)
    created_at = Column(DateTime(timezone=True), default=lambda: datetime.now(timezone.utc))


class PentestAgentExecution(Base):
    """Real execution state for each specialist pentesting agent during an assessment run."""
    __tablename__ = "pentest_agent_executions"

    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    pentest_id = Column(UUID(as_uuid=True), ForeignKey("attack_pentests.id", ondelete="CASCADE"), nullable=False, index=True)

    agent_key = Column(String(64), nullable=False, index=True)
    agent_name = Column(String(128), nullable=False)
    engine_name = Column(String(128), nullable=False)
    target_scope = Column(String(512), nullable=True)
    status = Column(String(32), nullable=False, default="QUEUED", index=True)  # QUEUED, RUNNING, PAUSED, COMPLETED, FAILED, CANCELLED
    progress_pct = Column(Integer, default=0)
    tests_total = Column(Integer, default=0)
    tests_completed = Column(Integer, default=0)
    findings_count = Column(Integer, default=0)
    summary = Column(Text, nullable=True)
    details_json = Column(JSON, default=dict)

    started_at = Column(DateTime(timezone=True), nullable=True)
    completed_at = Column(DateTime(timezone=True), nullable=True)
    duration_ms = Column(Integer, default=0)


class PentestExecutionLog(Base):
    """Chronological append-only real backend execution log events for SSE streaming and auditability."""
    __tablename__ = "pentest_execution_logs"

    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    pentest_id = Column(UUID(as_uuid=True), ForeignKey("attack_pentests.id", ondelete="CASCADE"), nullable=False, index=True)

    agent_key = Column(String(64), nullable=False, default="system")
    level = Column(String(32), nullable=False, default="INFO")  # INFO, ACTION, POLICY, FINDING, ERROR, SUCCESS
    message = Column(Text, nullable=False)
    metadata_json = Column(JSON, default=dict)
    created_at = Column(DateTime(timezone=True), default=lambda: datetime.now(timezone.utc))


# ---------------------------------------------------------------------------
# Phase 1 — Scope, Task, Message, Memory, Tool Execution, Remediation Models
# ---------------------------------------------------------------------------

class AssessmentScope(Base):
    """Deterministic scope definition for a pentest assessment.
    Every HTTP request and tool invocation is validated against this record.
    """
    __tablename__ = "assessment_scopes"

    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    pentest_id = Column(UUID(as_uuid=True), ForeignKey("attack_pentests.id", ondelete="CASCADE"), nullable=False, index=True)
    project_id = Column(UUID(as_uuid=True), nullable=False, index=True)

    scope_policy_id = Column(String(64), nullable=False, unique=True)  # deterministic hash

    authorized_by = Column(String(255), nullable=False)
    authorization_proof = Column(Text, nullable=True)  # e.g. ticket URL, approval reference

    # Allowed assets — stored as JSON arrays to remain SQLite-compatible
    allowed_hosts = Column(JSON, default=list)       # ["example.com", "api.example.com"]
    allowed_cidrs = Column(JSON, default=list)       # ["10.0.0.0/24"]
    allowed_paths = Column(JSON, default=list)       # ["/api/", "/admin/"]
    excluded_paths = Column(JSON, default=list)      # ["/api/billing/", "/health"]
    permitted_methods = Column(JSON, default=list)   # ["GET","POST","PUT","DELETE"]

    # Rate and budget controls
    max_rps = Column(Integer, default=25)
    request_budget = Column(Integer, default=5000)
    max_delegation_depth = Column(Integer, default=4)

    environment = Column(String(64), nullable=True)  # staging, production, dev
    allow_destructive = Column(Boolean, default=False)

    # Revocation
    revoked = Column(Boolean, default=False, nullable=False)
    revoked_at = Column(DateTime(timezone=True), nullable=True)
    revoke_reason = Column(Text, nullable=True)

    policy_snapshot_hash = Column(String(64), nullable=True)
    created_at = Column(DateTime(timezone=True), default=lambda: datetime.now(timezone.utc))


class PentestAgentTask(Base):
    """A single unit of work dispatched to and executed by an agent.
    DAG-based: depends_on lists task_ids that must complete before this task runs.
    """
    __tablename__ = "pentest_agent_tasks"

    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    pentest_id = Column(UUID(as_uuid=True), ForeignKey("attack_pentests.id", ondelete="CASCADE"), nullable=False, index=True)
    project_id = Column(UUID(as_uuid=True), nullable=False, index=True)

    # Task identity / tracing
    task_id = Column(String(64), nullable=False, unique=True, index=True)  # human-readable trace key
    parent_task_id = Column(String(64), nullable=True)
    assessment_id = Column(String(64), nullable=False)
    trace_id = Column(String(64), nullable=False)

    # Assignment
    agent_id = Column(String(64), nullable=False)
    task_type = Column(String(64), nullable=False)
    title = Column(String(255), nullable=False)

    input_payload = Column(JSON, default=dict)
    depends_on = Column(JSON, default=list)        # list of task_ids
    priority = Column(Integer, default=50)         # 0=lowest, 100=highest
    delegation_depth = Column(Integer, default=0)  # enforced ≤ max_delegation_depth
    budget_max = Column(Integer, default=100)       # sub-request budget
    timeout_sec = Column(Integer, default=120)
    scope_policy_id = Column(String(64), nullable=True)

    # Execution state
    # QUEUED | ASSIGNED | RUNNING | COMPLETED | FAILED | CANCELLED
    status = Column(String(32), nullable=False, default="QUEUED")
    output_payload = Column(JSON, default=dict)
    error_message = Column(Text, nullable=True)

    started_at = Column(DateTime(timezone=True), nullable=True)
    completed_at = Column(DateTime(timezone=True), nullable=True)
    created_at = Column(DateTime(timezone=True), default=lambda: datetime.now(timezone.utc))


class PentestAgentMessage(Base):
    """Versioned, persisted agent-to-agent message (event envelope).
    Every field in AgentMessageContract is mirrored here for SQL durability.
    """
    __tablename__ = "pentest_agent_messages"

    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    pentest_id = Column(UUID(as_uuid=True), ForeignKey("attack_pentests.id", ondelete="CASCADE"), nullable=False, index=True)

    message_id = Column(String(64), nullable=False, unique=True, index=True)
    assessment_id = Column(String(64), nullable=False)
    task_id = Column(String(64), nullable=True)
    trace_id = Column(String(64), nullable=False)
    parent_task_id = Column(String(64), nullable=True)

    from_agent = Column(String(64), nullable=False)
    to_agent = Column(String(64), nullable=False)
    message_type = Column(String(64), nullable=False)
    timestamp = Column(DateTime(timezone=True), nullable=False)
    priority = Column(Integer, default=50)
    evidence_refs = Column(JSON, default=list)
    scope_policy_id = Column(String(64), nullable=True)
    payload = Column(JSON, default=dict)

    created_at = Column(DateTime(timezone=True), default=lambda: datetime.now(timezone.utc))


class PentestSharedMemory(Base):
    """Key-value shared assessment memory written and read by agents.
    Versioned to detect concurrent writes. Unique index on (pentest_id, key).
    """
    __tablename__ = "pentest_shared_memory"

    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    pentest_id = Column(UUID(as_uuid=True), ForeignKey("attack_pentests.id", ondelete="CASCADE"), nullable=False, index=True)

    key = Column(String(255), nullable=False)
    value = Column(JSON, default=dict)
    written_by_agent = Column(String(64), nullable=False)
    version = Column(Integer, default=1, nullable=False)

    created_at = Column(DateTime(timezone=True), default=lambda: datetime.now(timezone.utc))
    updated_at = Column(DateTime(timezone=True), default=lambda: datetime.now(timezone.utc), onupdate=lambda: datetime.now(timezone.utc))

    __table_args__ = (
        Index("ix_pentest_shared_memory_pentest_key", "pentest_id", "key", unique=True),
    )


class PentestToolExecution(Base):
    """Records the full lifecycle of a single security tool invocation.
    Status is authoritative: QUEUED | RUNNING | COMPLETED | FAILED | NOT_CONFIGURED | BLOCKED.
    Never fabricate results — if status is FAILED or NOT_CONFIGURED the finding count is 0.
    """
    __tablename__ = "pentest_tool_executions"

    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    pentest_id = Column(UUID(as_uuid=True), ForeignKey("attack_pentests.id", ondelete="CASCADE"), nullable=False, index=True)

    agent_key = Column(String(64), nullable=False)
    tool_name = Column(String(64), nullable=False)
    # QUEUED | RUNNING | COMPLETED | FAILED | NOT_CONFIGURED | BLOCKED
    status = Column(String(32), nullable=False, default="QUEUED")
    scope_policy_id = Column(String(64), nullable=True)

    command_redacted = Column(Text, nullable=True)   # args with secrets masked
    exit_code = Column(Integer, nullable=True)
    duration_ms = Column(Integer, default=0)

    stdout_excerpt = Column(Text, nullable=True)     # first 4096 chars
    stderr_excerpt = Column(Text, nullable=True)
    structured_output = Column(JSON, default=dict)
    normalized_findings_count = Column(Integer, default=0)
    error_reason = Column(Text, nullable=True)

    started_at = Column(DateTime(timezone=True), nullable=True)
    completed_at = Column(DateTime(timezone=True), nullable=True)
    created_at = Column(DateTime(timezone=True), default=lambda: datetime.now(timezone.utc))


class RemediationCodePatch(Base):
    """A deterministic or LLM-enriched code patch proposed for a specific finding.
    Status progresses: PENDING → PASSED | FAILED after re-scan validation.
    """
    __tablename__ = "remediation_code_patches"

    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    pentest_id = Column(UUID(as_uuid=True), ForeignKey("attack_pentests.id", ondelete="CASCADE"), nullable=False, index=True)
    finding_id = Column(UUID(as_uuid=True), ForeignKey("attack_findings.id", ondelete="SET NULL"), nullable=True, index=True)
    project_id = Column(UUID(as_uuid=True), nullable=False, index=True)

    file_path = Column(String(1024), nullable=False)
    original_code = Column(Text, nullable=False)
    patched_code = Column(Text, nullable=False)
    patch_diff = Column(Text, nullable=False)

    # DETERMINISTIC = rule-based fix; LLM_ENRICHED = LLM proposed, scanner validated
    patch_type = Column(String(32), nullable=False, default="LLM_ENRICHED")

    # PENDING | PASSED | FAILED
    validation_status = Column(String(32), nullable=False, default="PENDING")
    validation_evidence = Column(JSON, default=dict)
    created_by_agent = Column(String(64), nullable=True)

    created_at = Column(DateTime(timezone=True), default=lambda: datetime.now(timezone.utc))


class RemediationPullRequest(Base):
    """Tracks a pull/merge request created by the remediation engine.
    Supports GitHub and GitLab. Merge policy is enforced, never bypassed by LLM.
    """
    __tablename__ = "remediation_pull_requests"

    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    pentest_id = Column(UUID(as_uuid=True), ForeignKey("attack_pentests.id", ondelete="CASCADE"), nullable=False, index=True)
    finding_id = Column(UUID(as_uuid=True), ForeignKey("attack_findings.id", ondelete="SET NULL"), nullable=True, index=True)
    project_id = Column(UUID(as_uuid=True), nullable=False, index=True)

    provider = Column(String(16), nullable=False, default="GITHUB")  # GITHUB | GITLAB
    repo_full_name = Column(String(255), nullable=False)
    pr_number = Column(Integer, nullable=True)
    pr_url = Column(String(1024), nullable=True)
    branch_name = Column(String(255), nullable=False)

    # MANUAL | AUTO_PR | AUTO_MERGE
    merge_policy_mode = Column(String(32), nullable=False, default="MANUAL")

    # CI/security gate results (nullable until checks complete)
    ci_checks_passed = Column(Boolean, nullable=True)
    security_regression_passed = Column(Boolean, nullable=True)
    approvals_count = Column(Integer, default=0)
    approvals_required = Column(Integer, default=1)

    merged = Column(Boolean, default=False, nullable=False)
    merge_error = Column(Text, nullable=True)

    # OPEN | CLOSED | MERGED | DRAFT | ERROR
    status = Column(String(32), nullable=False, default="DRAFT")

    created_at = Column(DateTime(timezone=True), default=lambda: datetime.now(timezone.utc))
    updated_at = Column(DateTime(timezone=True), default=lambda: datetime.now(timezone.utc), onupdate=lambda: datetime.now(timezone.utc))


class MergeApprovalPolicy(Base):
    """Per-assessment merge approval policy.
    Deterministic — LLM cannot override require_ci_pass or required_approvals.
    """
    __tablename__ = "merge_approval_policies"

    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    pentest_id = Column(UUID(as_uuid=True), ForeignKey("attack_pentests.id", ondelete="CASCADE"), nullable=False, index=True)
    project_id = Column(UUID(as_uuid=True), nullable=False, index=True)

    # MANUAL | AUTO_PR | AUTO_MERGE
    mode = Column(String(32), nullable=False, default="MANUAL")
    require_ci_pass = Column(Boolean, default=True, nullable=False)
    require_security_regression_pass = Column(Boolean, default=True, nullable=False)
    required_approvals = Column(Integer, default=1, nullable=False)

    created_at = Column(DateTime(timezone=True), default=lambda: datetime.now(timezone.utc))


class PentestRetestRun(Base):
    """Records the result of a retest for a specific finding after remediation.
    Result is determined by deterministic re-scan, never by LLM assertion.
    """
    __tablename__ = "pentest_retest_runs"

    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    pentest_id = Column(UUID(as_uuid=True), ForeignKey("attack_pentests.id", ondelete="CASCADE"), nullable=False, index=True)
    finding_id = Column(UUID(as_uuid=True), ForeignKey("attack_findings.id", ondelete="SET NULL"), nullable=True, index=True)
    project_id = Column(UUID(as_uuid=True), nullable=False, index=True)

    retest_agent = Column(String(64), nullable=False)
    # VERIFIED_FIXED | STILL_VULNERABLE | PARTIALLY_FIXED | INCONCLUSIVE | NOT_REPRODUCIBLE
    result = Column(String(32), nullable=False, default="INCONCLUSIVE")

    evidence = Column(JSON, default=dict)
    tool_execution_id = Column(String(64), nullable=True)

    created_at = Column(DateTime(timezone=True), default=lambda: datetime.now(timezone.utc))
