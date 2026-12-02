"""
Kavach Platform — Policies Workspace API
Real PostgreSQL persistence for Policies, Policy Sets, Policy Templates,
Conflict Detection, Dry Runs, and Policy Change History.
"""

import uuid
from datetime import datetime, timezone
from typing import Any, Dict, List, Optional
from fastapi import APIRouter, Depends, HTTPException, Query, status
from pydantic import BaseModel, Field
from sqlalchemy import desc, or_, select, func
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import selectinload

from app.core.database import get_db
from app.core.security import get_current_user
from app.models.audit_event import AuditEvent
from app.models.policy import (
    PolicyException,
    PolicySet,
    SecurityPolicy,
    SecurityPolicyVersion,
)
from app.models.scan import SecurityFinding
from app.models.user import User

router = APIRouter(prefix="/policies", tags=["Policies Workspace"])


# ---------------------------------------------------------------------------
# Authoritative Policy Templates (with real rule definitions)
# ---------------------------------------------------------------------------
POLICY_TEMPLATES: List[Dict[str, Any]] = [
    {
        "id": "tpl-code-sast",
        "name": "Code Security (SAST)",
        "description": "SAST rules for common code vulnerabilities.",
        "category": "Code",
        "framework": "OWASP Top 10",
        "default_scope": "All repositories",
        "enforcement": "warn",
        "version": "1.2.0",
        "rules": [
            {"field": "Severity", "condition": "is at least", "value": "High", "rule": "SQL Injection", "severity": "Critical", "description": "Detected by static analysis of source code."},
            {"field": "Category", "condition": "equals", "value": "Command Injection", "rule": "Command Injection", "severity": "Critical", "description": "Detected by static analysis of source code."},
            {"field": "Category", "condition": "equals", "value": "XSS", "rule": "Cross-Site Scripting (XSS)", "severity": "High", "description": "Detected by static analysis of source code."},
            {"field": "Category", "condition": "equals", "value": "Deserialization", "rule": "Insecure Deserialization", "severity": "High", "description": "Detected by static analysis of source code."},
            {"field": "File path", "condition": "does not match", "value": "tests/**", "rule": "Hardcoded Secret", "severity": "Medium", "description": "Detected by static analysis of source code."},
        ],
        "permissions": [
            {"name": "Read repository contents", "detail": "Needed to scan source code."},
            {"name": "Read pull requests", "detail": "Needed to scan changes on each PR."},
            {"name": "Write checks", "detail": "Needed for Block mode: the policy reports a pass or fail check on the PR."},
        ],
    },
    {
        "id": "tpl-secrets",
        "name": "Secrets Detection",
        "description": "Prevent committing API keys, tokens and credentials.",
        "category": "Secrets",
        "framework": "NIST SSDF",
        "default_scope": "All repositories",
        "enforcement": "block",
        "version": "1.1.0",
        "rules": [
            {"field": "Severity", "condition": "is at least", "value": "Medium", "rule": "AWS / Cloud Credentials", "severity": "Critical", "description": "Blocks commits containing cloud access keys or private keys."},
            {"field": "Scanner", "condition": "equals", "value": "gitleaks", "rule": "API Tokens & JWT Secrets", "severity": "High", "description": "Detects high-entropy tokens and bearer credentials."},
        ],
        "permissions": [
            {"name": "Read repository contents", "detail": "Needed to scan commits and diffs."},
            {"name": "Write checks", "detail": "Needed to block merges when active secrets are detected."},
        ],
    },
    {
        "id": "tpl-dependencies",
        "name": "Dependency Risk (SCA)",
        "description": "Block high-risk CVEs and disallowed open-source licenses.",
        "category": "Dependencies",
        "framework": "SLSA / CWE",
        "default_scope": "All repositories",
        "enforcement": "warn",
        "version": "1.0.4",
        "rules": [
            {"field": "Severity", "condition": "is at least", "value": "High", "rule": "Known Exploited CVE", "severity": "Critical", "description": "Flags dependencies with known critical/high CVEs."},
            {"field": "License", "condition": "matches", "value": "GPL-3.0", "rule": "Restricted License", "severity": "Medium", "description": "Flags copyleft licenses in proprietary services."},
        ],
        "permissions": [
            {"name": "Read manifests & lockfiles", "detail": "Needed to inspect package-lock.json, requirements.txt, go.mod."},
            {"name": "Write checks", "detail": "Needed to warn or block PRs introducing vulnerable packages."},
        ],
    },
    {
        "id": "tpl-container",
        "name": "Container Security",
        "description": "Enforce container image scanning and non-root runtime standards.",
        "category": "Container",
        "framework": "CIS Docker Benchmark",
        "default_scope": "All repositories",
        "enforcement": "warn",
        "version": "1.0.2",
        "rules": [
            {"field": "Severity", "condition": "is at least", "value": "High", "rule": "Base Image Critical CVE", "severity": "Critical", "description": "Flags OS package vulnerabilities in container images."},
            {"field": "Config", "condition": "equals", "value": "root", "rule": "Running as Root User", "severity": "High", "description": "Requires non-root USER instruction in Dockerfiles."},
        ],
        "permissions": [
            {"name": "Read container registries", "detail": "Needed to pull image manifests and layers for Trivy scans."},
        ],
    },
    {
        "id": "tpl-iac",
        "name": "IaC Security",
        "description": "Detect misconfigurations in Terraform, CloudFormation and Kubernetes.",
        "category": "IaC",
        "framework": "CIS / Checkov",
        "default_scope": "infra/*",
        "enforcement": "block",
        "version": "1.3.0",
        "rules": [
            {"field": "Severity", "condition": "is at least", "value": "High", "rule": "Public S3 / Storage Bucket", "severity": "Critical", "description": "Blocks public read/write ACLs on object storage."},
            {"field": "Severity", "condition": "is at least", "value": "High", "rule": "Unencrypted Volume / DB", "severity": "High", "description": "Requires KMS encryption at rest for cloud storage."},
        ],
        "permissions": [
            {"name": "Read IaC manifests", "detail": "Needed to scan .tf, .yaml, and Helm charts."},
            {"name": "Write checks", "detail": "Needed to block infrastructure PRs with critical misconfigurations."},
        ],
    },
    {
        "id": "tpl-compliance-cis",
        "name": "Compliance (CIS)",
        "description": "CIS benchmark controls for common environments.",
        "category": "Compliance",
        "framework": "CIS Benchmarks",
        "default_scope": "All repositories",
        "enforcement": "monitor",
        "version": "2.0.0",
        "rules": [
            {"field": "Control", "condition": "is at least", "value": "Level 1", "rule": "CIS Branch Protection & MFA", "severity": "High", "description": "Verifies branch protection and MFA enforcement."},
            {"field": "Control", "condition": "is at least", "value": "Level 1", "rule": "Audit Logging Enabled", "severity": "Medium", "description": "Verifies immutable audit logs are active."},
        ],
        "permissions": [
            {"name": "Read repository & cloud metadata", "detail": "Needed to evaluate CIS controls."},
        ],
    },
    {
        "id": "tpl-security-baseline",
        "name": "Security Baseline",
        "description": "Baseline security policies for all repositories.",
        "category": "General",
        "framework": "Kavach",
        "default_scope": "All repositories",
        "enforcement": "warn",
        "version": "1.0.0",
        "rules": [
            {"field": "Severity", "condition": "is at least", "value": "Critical", "rule": "Critical Vulnerabilities Across Scanners", "severity": "Critical", "description": "Flags any critical finding across SAST, SCA, Secrets, or IaC."},
        ],
        "permissions": [{"name": "Read repository contents", "detail": "Needed to run baseline security scans."}],
    },
    {
        "id": "tpl-pr-security",
        "name": "Pull Request Security",
        "description": "Security checks and required conditions for every PR.",
        "category": "Code",
        "framework": "Kavach",
        "default_scope": "All repositories",
        "enforcement": "block",
        "version": "1.1.0",
        "rules": [
            {"field": "Severity", "condition": "is at least", "value": "High", "rule": "New High/Critical Finding in Diff", "severity": "High", "description": "Blocks pull request merges that introduce high or critical security findings."},
        ],
        "permissions": [{"name": "Read pull requests", "detail": "Needed to inspect PR diffs."}, {"name": "Write checks", "detail": "Needed to post PR status checks."}],
    },
    {
        "id": "tpl-cloud-security",
        "name": "Cloud Security",
        "description": "Cloud resource, IAM and misconfiguration checks.",
        "category": "Cloud",
        "framework": "Kavach",
        "default_scope": "Cloud accounts",
        "enforcement": "warn",
        "version": "1.0.0",
        "rules": [
            {"field": "Severity", "condition": "is at least", "value": "High", "rule": "Privileged IAM & Public Exposure", "severity": "High", "description": "Detects overly permissive IAM roles and publicly exposed cloud endpoints."},
        ],
        "permissions": [{"name": "Read cloud posture telemetry", "detail": "Needed to evaluate cloud configurations."}],
    },
    {
        "id": "tpl-api-security",
        "name": "API Security",
        "description": "API endpoint, authentication and data exposure checks.",
        "category": "API Security",
        "framework": "OWASP API Top 10",
        "default_scope": "All repositories",
        "enforcement": "warn",
        "version": "1.0.0",
        "rules": [
            {"field": "Category", "condition": "equals", "value": "Auth", "rule": "Unauthenticated Sensitive Route", "severity": "Critical", "description": "Flags API endpoints missing authentication or authorization middleware."},
        ],
        "permissions": [{"name": "Read OpenAPI & route definitions", "detail": "Needed to discover and analyze API routes."}],
    },
    {
        "id": "tpl-repo-hygiene",
        "name": "Repository Security Hygiene",
        "description": "Enforce branch protection, signed commits and CODEOWNERS reviews.",
        "category": "General",
        "framework": "Kavach",
        "default_scope": "All repositories",
        "enforcement": "monitor",
        "version": "1.0.0",
        "rules": [
            {"field": "Control", "condition": "equals", "value": "CODEOWNERS", "rule": "Required Security Reviewer", "severity": "Medium", "description": "Requires security team approval for sensitive config changes."},
        ],
        "permissions": [{"name": "Read repository settings", "detail": "Needed to verify branch protection rules."}],
    },
    {
        "id": "tpl-compliance-soc2",
        "name": "Compliance (SOC 2)",
        "description": "Continuous security and access control verification for SOC 2 Type II.",
        "category": "Compliance",
        "framework": "SOC 2",
        "default_scope": "All repositories",
        "enforcement": "monitor",
        "version": "1.0.0",
        "rules": [
            {"field": "Control", "condition": "is at least", "value": "CC6", "rule": "Change Management & Evidence Trail", "severity": "High", "description": "Tracks PR reviews, scan completion, and policy gates for audit readiness."},
        ],
        "permissions": [{"name": "Read audit events", "detail": "Needed to verify SOC 2 evidence continuity."}],
    },
    {
        "id": "tpl-supply-chain",
        "name": "Supply Chain Provenance",
        "description": "Verify SBOM completeness, signed artifacts and build provenance.",
        "category": "Others",
        "framework": "SLSA v1.0",
        "default_scope": "All repositories",
        "enforcement": "warn",
        "version": "1.0.0",
        "rules": [
            {"field": "Provenance", "condition": "equals", "value": "Unsigned", "rule": "Missing Artifact Attestation", "severity": "Medium", "description": "Flags release artifacts built without verifiable SBOM or provenance."},
        ],
        "permissions": [{"name": "Read SBOM & build artifacts", "detail": "Needed to check artifact signatures and SBOMs."}],
    },
    {
        "id": "tpl-autotriage-gate",
        "name": "AutoTriage Threshold Policy",
        "description": "Prioritize and escalate exploitable reachable vulnerabilities.",
        "category": "Others",
        "framework": "EPSS / KEV",
        "default_scope": "All repositories",
        "enforcement": "warn",
        "version": "1.0.0",
        "rules": [
            {"field": "KEV", "condition": "equals", "value": "true", "rule": "CISA KEV Listed Vulnerability", "severity": "Critical", "description": "Escalates any vulnerability present in CISA Known Exploited Vulnerabilities catalog."},
        ],
        "permissions": [{"name": "Read vulnerability intelligence", "detail": "Needed to correlate findings with EPSS and KEV."}],
    },
]


# ---------------------------------------------------------------------------
# Pydantic Schemas
# ---------------------------------------------------------------------------
class PolicyRuleInput(BaseModel):
    field: str = "Severity"
    condition: str = "is at least"
    value: str = "High"
    rule: Optional[str] = None
    severity: Optional[str] = None
    description: Optional[str] = None


class PolicyExceptionInput(BaseModel):
    target: str
    scope: str = "All repositories"
    reason: str
    expires_at: Optional[str] = None


class WorkspacePolicyCreate(BaseModel):
    name: str = Field(..., min_length=1, max_length=100)
    description: str = ""
    policy_type: str = "Code Security"
    domain: str = "APPLICATION"
    scope: str = "All repositories"
    status: str = "DRAFT"  # ACTIVE | DRAFT | DISABLED
    enforcement: str = "monitor"  # monitor | warn | block
    min_severity: str = "High"
    applies_to: str = "Pull requests and scheduled scans"
    match_logic: str = "all"  # all | any
    repositories: List[str] = Field(default_factory=list)
    branches: str = "Default branch only"
    paths_scope: str = "All paths"
    excluded_paths: List[str] = Field(default_factory=list)
    rules: List[PolicyRuleInput] = Field(default_factory=list)
    exceptions: List[PolicyExceptionInput] = Field(default_factory=list)
    project_id: Optional[str] = None


class WorkspacePolicyUpdate(BaseModel):
    name: Optional[str] = None
    description: Optional[str] = None
    policy_type: Optional[str] = None
    scope: Optional[str] = None
    status: Optional[str] = None
    enforcement: Optional[str] = None
    min_severity: Optional[str] = None
    applies_to: Optional[str] = None
    match_logic: Optional[str] = None
    repositories: Optional[List[str]] = None
    branches: Optional[str] = None
    paths_scope: Optional[str] = None
    excluded_paths: Optional[List[str]] = None
    rules: Optional[List[PolicyRuleInput]] = None
    change_reason: Optional[str] = None


class PolicySetCreate(BaseModel):
    name: str = Field(..., min_length=1, max_length=150)
    description: str = ""
    scope: str = "Selected repositories"
    status: str = "DRAFT"
    target_repos: List[str] = Field(default_factory=list)
    policy_ids: List[str] = Field(default_factory=list)
    enforcement_overrides: Dict[str, str] = Field(default_factory=dict)
    conflict_resolution: str = "stricter"


class PolicySetUpdate(BaseModel):
    name: Optional[str] = None
    description: Optional[str] = None
    scope: Optional[str] = None
    status: Optional[str] = None
    target_repos: Optional[List[str]] = None
    policy_ids: Optional[List[str]] = None
    enforcement_overrides: Optional[Dict[str, str]] = None
    conflict_resolution: Optional[str] = None


class DryRunRequest(BaseModel):
    repository: Optional[str] = None
    branch: str = "main"


class DryRunPreviewRequest(BaseModel):
    name: Optional[str] = None
    policy_type: str = "Code Security"
    min_severity: str = "High"
    scope: str = "All repositories"
    repositories: List[str] = Field(default_factory=list)
    branches: Optional[str] = "Default branch only"
    rules: List[PolicyRuleInput] = Field(default_factory=list)
    repository: Optional[str] = None
    branch: str = "main"


class ConflictCheckRequest(BaseModel):
    policy_id: Optional[str] = None
    scope: str = "All repositories"
    repositories: List[str] = Field(default_factory=list)
    enforcement: str = "monitor"
    policy_ids: List[str] = Field(default_factory=list)


# ---------------------------------------------------------------------------
# Helpers
# ---------------------------------------------------------------------------
def _serialize_policy(pol: SecurityPolicy) -> Dict[str, Any]:
    versions = sorted(pol.__dict__.get("versions") or [], key=lambda v: getattr(v, "version", 0) or 0, reverse=True)
    latest_def: Dict[str, Any] = {}
    if versions:
        latest_def = versions[0].definition or {}
    return {
        "id": str(pol.id),
        "project_id": str(pol.project_id) if pol.project_id else None,
        "name": pol.name,
        "description": pol.description,
        "policy_type": pol.policy_type,
        "domain": pol.domain,
        "scope": pol.scope,
        "status": pol.status,
        "priority": pol.priority,
        "current_version": pol.current_version,
        "created_by": pol.created_by,
        "created_at": pol.created_at.isoformat() if pol.created_at else None,
        "updated_at": pol.updated_at.isoformat() if pol.updated_at else None,
        "enforcement": latest_def.get("enforcement", "monitor"),
        "min_severity": latest_def.get("min_severity", "High"),
        "applies_to": latest_def.get("applies_to", "Pull requests and scheduled scans"),
        "match_logic": latest_def.get("match_logic", "all"),
        "repositories": latest_def.get("repositories", []),
        "branches": latest_def.get("branches", "Default branch only"),
        "paths_scope": latest_def.get("paths_scope", "All paths"),
        "excluded_paths": latest_def.get("excluded_paths", []),
        "rules": latest_def.get("rules", []),
        "last_dry_run": latest_def.get("last_dry_run"),
        "versions": [
            {
                "id": str(v.id),
                "version": v.version,
                "change_reason": v.change_reason,
                "created_by": v.created_by,
                "created_at": v.created_at.isoformat() if v.created_at else None,
                "active": v.active,
            }
            for v in versions
        ],
    }


def _serialize_policy_set(ps: PolicySet) -> Dict[str, Any]:
    return {
        "id": str(ps.id),
        "name": ps.name,
        "description": ps.description,
        "scope": ps.scope,
        "status": ps.status,
        "target_repos": ps.target_repos or [],
        "policy_ids": ps.policy_ids or [],
        "policies_count": len(ps.policy_ids or []),
        "enforcement_overrides": ps.enforcement_overrides or {},
        "conflict_resolution": ps.conflict_resolution,
        "created_by": ps.created_by,
        "created_at": ps.created_at.isoformat() if ps.created_at else None,
        "updated_at": ps.updated_at.isoformat() if ps.updated_at else None,
    }


async def _record_policy_audit(
    db: AsyncSession,
    user: User,
    action: str,
    resource_type: str,
    resource_id: str,
    resource_name: str,
    details: Dict[str, Any],
) -> None:
    ev = AuditEvent(
        actor_type="USER",
        actor_id=str(user.id),
        action=action,
        resource_type=resource_type,
        resource_id=resource_id,
        status="SUCCESS",
        event_metadata={"actor_email": user.email, "resource_name": resource_name, **details},
    )
    db.add(ev)


# ---------------------------------------------------------------------------
# 1. Policies List & CRUD
# ---------------------------------------------------------------------------
@router.get("", summary="List all workspace policies with stats")
async def list_workspace_policies(
    search: Optional[str] = Query(None),
    scope: Optional[str] = Query(None),
    policy_type: Optional[str] = Query(None),
    status_filter: Optional[str] = Query(None, alias="status"),
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    stmt = (
        select(SecurityPolicy)
        .options(selectinload(SecurityPolicy.versions))
        .order_by(desc(SecurityPolicy.updated_at))
    )
    policies = list((await db.execute(stmt)).scalars().all())

    sets_count = (await db.execute(select(func.count(PolicySet.id)))).scalar() or 0

    filtered = policies
    if search:
        q = search.lower().strip()
        filtered = [
            p for p in filtered
            if q in (p.name or "").lower() or q in (p.description or "").lower() or q in (p.policy_type or "").lower()
        ]
    if scope and scope.lower() != "all":
        filtered = [p for p in filtered if (p.scope or "").lower() == scope.lower()]
    if policy_type and policy_type.lower() != "all":
        filtered = [p for p in filtered if (p.policy_type or "").lower() == policy_type.lower()]
    if status_filter and status_filter.lower() != "all":
        filtered = [p for p in filtered if (p.status or "").lower() == status_filter.lower()]

    last_updated = None
    if policies:
        top = policies[0]
        last_updated = {
            "name": top.name,
            "updated_at": top.updated_at.isoformat() if top.updated_at else None,
        }

    return {
        "items": [_serialize_policy(p) for p in filtered],
        "stats": {
            "total_policies": len(policies),
            "active_policies": sum(1 for p in policies if p.status == "ACTIVE"),
            "draft_policies": sum(1 for p in policies if p.status == "DRAFT"),
            "policy_sets": sets_count,
            "templates": len(POLICY_TEMPLATES),
            "last_updated": last_updated,
        },
    }


@router.post("", status_code=status.HTTP_201_CREATED, summary="Create a workspace policy")
async def create_workspace_policy(
    payload: WorkspacePolicyCreate,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    proj_uuid = None
    if payload.project_id:
        try:
            proj_uuid = uuid.UUID(payload.project_id)
        except ValueError:
            proj_uuid = None

    pol = SecurityPolicy(
        project_id=proj_uuid,
        name=payload.name.strip(),
        description=payload.description.strip() or f"Security rules for {payload.policy_type}.",
        scope=payload.scope,
        domain=payload.domain,
        status=payload.status.upper(),
        policy_type=payload.policy_type,
        current_version=1,
        created_by=getattr(current_user, "name", None) or current_user.email,
    )
    db.add(pol)
    await db.flush()

    definition = {
        "enforcement": payload.enforcement,
        "min_severity": payload.min_severity,
        "applies_to": payload.applies_to,
        "match_logic": payload.match_logic,
        "repositories": payload.repositories,
        "branches": payload.branches,
        "paths_scope": payload.paths_scope,
        "excluded_paths": payload.excluded_paths,
        "rules": [r.model_dump() for r in payload.rules],
    }
    ver = SecurityPolicyVersion(
        policy_id=pol.id,
        version=1,
        definition=definition,
        created_by=getattr(current_user, "name", None) or current_user.email,
        change_reason="Created policy",
        active=(pol.status == "ACTIVE"),
    )
    db.add(ver)

    for exc in payload.exceptions:
        exp_dt = None
        if exc.expires_at:
            try:
                exp_dt = datetime.fromisoformat(exc.expires_at.replace("Z", "+00:00"))
            except ValueError:
                exp_dt = None
        db.add(PolicyException(
            policy_id=pol.id,
            resource_scope=exc.scope,
            justification=exc.reason,
            risk_owner=current_user.email,
            requested_by=current_user.email,
            status="APPROVED",
            expires_at=exp_dt,
        ))

    await _record_policy_audit(
        db,
        current_user,
        action="POLICY_CREATED",
        resource_type="Policy",
        resource_id=str(pol.id),
        resource_name=pol.name,
        details={"status": pol.status, "enforcement": payload.enforcement, "scope": pol.scope},
    )
    await db.commit()

    stmt = select(SecurityPolicy).options(selectinload(SecurityPolicy.versions)).where(SecurityPolicy.id == pol.id)
    pol = (await db.execute(stmt)).scalar_one()
    return _serialize_policy(pol)


# ---------------------------------------------------------------------------
# 2. Policy Sets CRUD (registered before /{policy_id})
# ---------------------------------------------------------------------------
@router.get("/sets", summary="List policy sets")
async def list_policy_sets(
    search: Optional[str] = Query(None),
    scope: Optional[str] = Query(None),
    status_filter: Optional[str] = Query(None, alias="status"),
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    stmt = select(PolicySet).order_by(desc(PolicySet.updated_at))
    sets = list((await db.execute(stmt)).scalars().all())
    if search:
        q = search.lower().strip()
        sets = [s for s in sets if q in s.name.lower() or q in (s.description or "").lower()]
    if scope and scope.lower() != "all":
        sets = [s for s in sets if s.scope.lower() == scope.lower()]
    if status_filter and status_filter.lower() != "all":
        sets = [s for s in sets if s.status.lower() == status_filter.lower()]
    return [_serialize_policy_set(s) for s in sets]


@router.post("/sets", status_code=status.HTTP_201_CREATED, summary="Create a policy set")
async def create_policy_set(
    payload: PolicySetCreate,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    ps = PolicySet(
        name=payload.name.strip(),
        description=payload.description.strip(),
        scope=payload.scope,
        status=payload.status.upper(),
        target_repos=payload.target_repos,
        policy_ids=payload.policy_ids,
        enforcement_overrides=payload.enforcement_overrides,
        conflict_resolution=payload.conflict_resolution,
        created_by=getattr(current_user, "name", None) or current_user.email,
    )
    db.add(ps)
    await db.flush()
    await _record_policy_audit(
        db,
        current_user,
        action="POLICY_SET_CREATED",
        resource_type="PolicySet",
        resource_id=str(ps.id),
        resource_name=ps.name,
        details={"status": ps.status, "policies_count": len(ps.policy_ids)},
    )
    await db.commit()
    await db.refresh(ps)
    return _serialize_policy_set(ps)


@router.get("/sets/{set_id}", summary="Get a policy set")
async def get_policy_set(
    set_id: uuid.UUID,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    ps = (await db.execute(select(PolicySet).where(PolicySet.id == set_id))).scalar_one_or_none()
    if not ps:
        raise HTTPException(status_code=404, detail="Policy set not found")
    return _serialize_policy_set(ps)


@router.patch("/sets/{set_id}", summary="Update a policy set")
async def update_policy_set(
    set_id: uuid.UUID,
    payload: PolicySetUpdate,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    ps = (await db.execute(select(PolicySet).where(PolicySet.id == set_id))).scalar_one_or_none()
    if not ps:
        raise HTTPException(status_code=404, detail="Policy set not found")
    prev_status = ps.status
    for field in ("name", "description", "scope", "target_repos", "policy_ids", "enforcement_overrides", "conflict_resolution"):
        val = getattr(payload, field)
        if val is not None:
            setattr(ps, field, val)
    if payload.status is not None:
        ps.status = payload.status.upper()
    await _record_policy_audit(
        db,
        current_user,
        action="POLICY_SET_UPDATED",
        resource_type="PolicySet",
        resource_id=str(ps.id),
        resource_name=ps.name,
        details={"status_change": f"{prev_status} -> {ps.status}" if payload.status else None},
    )
    await db.commit()
    await db.refresh(ps)
    return _serialize_policy_set(ps)


@router.delete("/sets/{set_id}", summary="Delete a policy set")
async def delete_policy_set(
    set_id: uuid.UUID,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    ps = (await db.execute(select(PolicySet).where(PolicySet.id == set_id))).scalar_one_or_none()
    if not ps:
        raise HTTPException(status_code=404, detail="Policy set not found")
    name = ps.name
    await db.delete(ps)
    await _record_policy_audit(
        db,
        current_user,
        action="POLICY_SET_DELETED",
        resource_type="PolicySet",
        resource_id=str(set_id),
        resource_name=name,
        details={},
    )
    await db.commit()
    return {"deleted": True, "id": str(set_id)}


# ---------------------------------------------------------------------------
# 3. Policy Templates
# ---------------------------------------------------------------------------
@router.get("/templates", summary="List policy templates")
async def list_policy_templates(
    category: Optional[str] = Query(None),
    search: Optional[str] = Query(None),
):
    items = POLICY_TEMPLATES
    if category and category.lower() != "all":
        items = [t for t in items if t["category"].lower() == category.lower()]
    if search:
        q = search.lower().strip()
        items = [t for t in items if q in t["name"].lower() or q in t["description"].lower()]
    return items


@router.get("/templates/{template_id}", summary="Get a policy template")
async def get_policy_template(template_id: str):
    for t in POLICY_TEMPLATES:
        if t["id"] == template_id:
            return t
    raise HTTPException(status_code=404, detail="Template not found")


@router.post("/templates/{template_id}/use", status_code=status.HTTP_201_CREATED, summary="Create policy from template")
async def use_policy_template(
    template_id: str,
    activate: bool = Query(False),
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    tpl = next((t for t in POLICY_TEMPLATES if t["id"] == template_id), None)
    if not tpl:
        raise HTTPException(status_code=404, detail="Template not found")

    target_status = "ACTIVE" if activate else "DRAFT"
    pol = SecurityPolicy(
        name=tpl["name"],
        description=tpl["description"],
        scope=tpl["default_scope"],
        domain="APPLICATION",
        status=target_status,
        policy_type=tpl["category"],
        current_version=1,
        created_by=getattr(current_user, "name", None) or current_user.email,
    )
    db.add(pol)
    await db.flush()

    ver = SecurityPolicyVersion(
        policy_id=pol.id,
        version=1,
        definition={
            "enforcement": tpl["enforcement"],
            "min_severity": "High",
            "applies_to": "Pull requests and scheduled scans",
            "match_logic": "all",
            "repositories": [],
            "branches": "Default branch only",
            "paths_scope": "All paths",
            "excluded_paths": [],
            "rules": tpl["rules"],
            "template_id": tpl["id"],
        },
        created_by=getattr(current_user, "name", None) or current_user.email,
        change_reason=f"Created from template {tpl['name']}" + (" (activated)" if activate else ""),
        active=activate,
    )
    db.add(ver)
    await _record_policy_audit(
        db,
        current_user,
        action="POLICY_CREATED",
        resource_type="Policy",
        resource_id=str(pol.id),
        resource_name=pol.name,
        details={"template": tpl["id"], "status": target_status},
    )
    await db.commit()
    stmt = select(SecurityPolicy).options(selectinload(SecurityPolicy.versions)).where(SecurityPolicy.id == pol.id)
    pol = (await db.execute(stmt)).scalar_one()
    return _serialize_policy(pol)


async def _evaluate_policy_dry_run(
    db: AsyncSession,
    policy_type: str,
    min_severity: str,
    repository: Optional[str],
    branch: str,
) -> Dict[str, Any]:
    sev_order = {"critical": 4, "high": 3, "medium": 2, "low": 1, "info": 0}
    threshold = sev_order.get((min_severity or "High").lower(), 3)

    stmt = select(SecurityFinding).order_by(desc(SecurityFinding.created_at))
    if repository and repository.strip() and repository.strip() != "All repositories":
        stmt = stmt.where(SecurityFinding.repository.ilike(f"%{repository.strip()}%"))
    findings = list((await db.execute(stmt.limit(300))).scalars().all())

    pt = (policy_type or "").lower()
    type_keywords: Dict[str, tuple[str, ...]] = {
        "secrets": ("secret", "gitleaks", "token", "key", "credential"),
        "dependencies": ("dep", "sca", "trivy", "osv", "sbom", "cve"),
        "container": ("container", "docker", "image", "trivy"),
        "iac": ("iac", "checkov", "terraform", "k8s", "kubernetes"),
    }
    kw = None
    for k, words in type_keywords.items():
        if k in pt:
            kw = words
            break

    matched = []
    for f in findings:
        if sev_order.get((f.severity or "low").lower(), 1) < threshold:
            continue
        if kw:
            hay = f"{f.category or ''} {f.scanner_name or ''} {f.title or ''}".lower()
            if not any(w in hay for w in kw):
                continue
        matched.append({
            "id": str(f.id),
            "title": f.title,
            "severity": f.severity,
            "file_path": f.file_path,
            "repository": f.repository,
            "status": f.status,
        })

    return {
        "ran_at": datetime.now(timezone.utc).isoformat(),
        "repository": repository or "All repositories",
        "branch": branch or "main",
        "total_evaluated": len(findings),
        "matched_count": len(matched),
        "sample_matches": matched[:10],
    }


@router.get("/repositories-options", summary="List real workspace repositories for policy scoping")
async def list_policy_repository_options(
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    from app.models.github import GitHubRepository
    from app.models.project import Project

    names: List[str] = []
    gh_rows = list((await db.execute(select(GitHubRepository.full_name).limit(100))).scalars().all())
    for n in gh_rows:
        if n and n not in names:
            names.append(n)
    proj_rows = list((await db.execute(select(Project.name).limit(100))).scalars().all())
    for n in proj_rows:
        if n and n not in names:
            names.append(n)
    finding_repos = list((await db.execute(select(SecurityFinding.repository).distinct().limit(100))).scalars().all())
    for n in finding_repos:
        if n and n not in names:
            names.append(n)
    return names


@router.post("/dry-run-preview", summary="Evaluate a policy configuration against real findings before saving")
async def run_policy_dry_run_preview(
    payload: DryRunPreviewRequest,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    res = await _evaluate_policy_dry_run(
        db=db,
        policy_type=payload.policy_type,
        min_severity=payload.min_severity,
        repository=payload.repository,
        branch=payload.branch,
    )
    res["policy_name"] = payload.name or "Draft policy"
    res["status"] = "COMPLETED"
    return res


# ---------------------------------------------------------------------------
# 4. Policy History & Conflict Check
# ---------------------------------------------------------------------------
@router.get("/history", summary="List policy audit history")
async def get_policy_history(
    search: Optional[str] = Query(None),
    resource_type: Optional[str] = Query(None),
    action: Optional[str] = Query(None),
    limit: int = Query(50, ge=1, le=200),
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    stmt = (
        select(AuditEvent)
        .where(
            or_(
                AuditEvent.resource_type.in_(["Policy", "PolicySet", "PolicyException"]),
                AuditEvent.action.like("POLICY%"),
            )
        )
        .order_by(desc(AuditEvent.timestamp))
        .limit(limit)
    )
    events = list((await db.execute(stmt)).scalars().all())
    items = []
    for ev in events:
        det = ev.event_metadata or {}
        res_name = det.get("resource_name") or ev.resource_id or "Policy"
        actor_email = det.get("actor_email") or ev.actor_id or "system"
        summary = det.get("status_change") or det.get("change_reason") or ev.action.replace("_", " ").title()
        item = {
            "id": str(ev.id),
            "action": ev.action,
            "resource_type": ev.resource_type,
            "resource_id": ev.resource_id,
            "resource_name": res_name,
            "actor_email": actor_email,
            "timestamp": ev.timestamp.isoformat() if ev.timestamp else None,
            "summary": summary,
            "details": det,
        }
        items.append(item)

    if search:
        q = search.lower().strip()
        items = [i for i in items if q in i["resource_name"].lower() or q in i["actor_email"].lower() or q in i["action"].lower()]
    if resource_type and resource_type.lower() != "all":
        items = [i for i in items if i["resource_type"].lower() == resource_type.lower()]
    if action and action.lower() != "all":
        items = [i for i in items if action.lower() in i["action"].lower()]

    return {"items": items, "total": len(items)}


@router.post("/check-conflicts", summary="Check for overlapping policy conflicts")
async def check_policy_conflicts(
    payload: ConflictCheckRequest,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    stmt = select(SecurityPolicy).options(selectinload(SecurityPolicy.versions)).where(SecurityPolicy.status == "ACTIVE")
    active_policies = list((await db.execute(stmt)).scalars().all())

    conflicts = []
    for p in active_policies:
        if payload.policy_id and str(p.id) == payload.policy_id:
            continue
        latest_def = (p.versions[0].definition if p.versions else {}) or {}
        p_enf = latest_def.get("enforcement", "monitor")
        same_scope = p.scope == payload.scope or p.scope == "All repositories" or payload.scope == "All repositories"
        if same_scope and p_enf != payload.enforcement:
            conflicts.append({
                "policy_id": str(p.id),
                "policy_name": p.name,
                "scope": p.scope,
                "existing_enforcement": p_enf,
                "proposed_enforcement": payload.enforcement,
                "message": f"Overlaps with active policy '{p.name}' on {p.scope}, and enforcement differs ({p_enf} vs {payload.enforcement}).",
            })
    return {"conflicts": conflicts, "has_conflicts": len(conflicts) > 0}


# ---------------------------------------------------------------------------
# 5. Workspace Policy Get, Update, Delete & Dry Run
# ---------------------------------------------------------------------------
@router.get("/{policy_id}", summary="Get a workspace policy")
async def get_workspace_policy(
    policy_id: uuid.UUID,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    stmt = select(SecurityPolicy).options(selectinload(SecurityPolicy.versions)).where(SecurityPolicy.id == policy_id)
    pol = (await db.execute(stmt)).scalar_one_or_none()
    if not pol:
        raise HTTPException(status_code=404, detail="Policy not found")
    return _serialize_policy(pol)


@router.patch("/{policy_id}", summary="Update a workspace policy")
async def update_workspace_policy(
    policy_id: uuid.UUID,
    payload: WorkspacePolicyUpdate,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    stmt = select(SecurityPolicy).options(selectinload(SecurityPolicy.versions)).where(SecurityPolicy.id == policy_id)
    pol = (await db.execute(stmt)).scalar_one_or_none()
    if not pol:
        raise HTTPException(status_code=404, detail="Policy not found")

    prev_status = pol.status
    if payload.name is not None:
        pol.name = payload.name.strip()
    if payload.description is not None:
        pol.description = payload.description.strip()
    if payload.policy_type is not None:
        pol.policy_type = payload.policy_type
    if payload.scope is not None:
        pol.scope = payload.scope
    if payload.status is not None:
        pol.status = payload.status.upper()

    prev_def = (pol.versions[0].definition if pol.versions else {}) or {}
    new_def = {
        "enforcement": payload.enforcement if payload.enforcement is not None else prev_def.get("enforcement", "monitor"),
        "min_severity": payload.min_severity if payload.min_severity is not None else prev_def.get("min_severity", "High"),
        "applies_to": payload.applies_to if payload.applies_to is not None else prev_def.get("applies_to", "Pull requests and scheduled scans"),
        "match_logic": payload.match_logic if payload.match_logic is not None else prev_def.get("match_logic", "all"),
        "repositories": payload.repositories if payload.repositories is not None else prev_def.get("repositories", []),
        "branches": payload.branches if payload.branches is not None else prev_def.get("branches", "Default branch only"),
        "paths_scope": payload.paths_scope if payload.paths_scope is not None else prev_def.get("paths_scope", "All paths"),
        "excluded_paths": payload.excluded_paths if payload.excluded_paths is not None else prev_def.get("excluded_paths", []),
        "rules": [r.model_dump() for r in payload.rules] if payload.rules is not None else prev_def.get("rules", []),
        "last_dry_run": prev_def.get("last_dry_run"),
    }

    pol.current_version = (pol.current_version or 1) + 1
    ver = SecurityPolicyVersion(
        policy_id=pol.id,
        version=pol.current_version,
        definition=new_def,
        created_by=getattr(current_user, "name", None) or current_user.email,
        change_reason=payload.change_reason or f"Updated policy (v{pol.current_version})",
        active=(pol.status == "ACTIVE"),
    )
    db.add(ver)

    action = "POLICY_UPDATED"
    if payload.status and payload.status.upper() != prev_status:
        action = "POLICY_ACTIVATED" if pol.status == "ACTIVE" else "POLICY_DEACTIVATED"

    await _record_policy_audit(
        db,
        current_user,
        action=action,
        resource_type="Policy",
        resource_id=str(pol.id),
        resource_name=pol.name,
        details={
            "status_change": f"{prev_status} -> {pol.status}" if payload.status else None,
            "change_reason": payload.change_reason or "Updated policy configuration",
        },
    )
    await db.commit()
    stmt = select(SecurityPolicy).options(selectinload(SecurityPolicy.versions)).where(SecurityPolicy.id == pol.id)
    pol = (await db.execute(stmt)).scalar_one()
    return _serialize_policy(pol)


@router.delete("/{policy_id}", summary="Delete a workspace policy")
async def delete_workspace_policy(
    policy_id: uuid.UUID,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    pol = (await db.execute(select(SecurityPolicy).where(SecurityPolicy.id == policy_id))).scalar_one_or_none()
    if not pol:
        raise HTTPException(status_code=404, detail="Policy not found")
    name = pol.name
    await db.delete(pol)
    await _record_policy_audit(
        db,
        current_user,
        action="POLICY_DELETED",
        resource_type="Policy",
        resource_id=str(policy_id),
        resource_name=name,
        details={},
    )
    await db.commit()
    return {"deleted": True, "id": str(policy_id)}


@router.post("/{policy_id}/dry-run", summary="Run a dry run of policy against real findings")
async def run_policy_dry_run(
    policy_id: uuid.UUID,
    payload: DryRunRequest,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    stmt = select(SecurityPolicy).options(selectinload(SecurityPolicy.versions)).where(SecurityPolicy.id == policy_id)
    pol = (await db.execute(stmt)).scalar_one_or_none()
    if not pol:
        raise HTTPException(status_code=404, detail="Policy not found")

    latest_def = (pol.versions[0].definition if pol.versions else {}) or {}
    min_sev = latest_def.get("min_severity") or "High"
    result = await _evaluate_policy_dry_run(
        db=db,
        policy_type=pol.policy_type or "Code Security",
        min_severity=min_sev,
        repository=payload.repository,
        branch=payload.branch,
    )

    if pol.versions:
        ver = pol.versions[0]
        updated_def = dict(ver.definition or {})
        updated_def["last_dry_run"] = result
        ver.definition = updated_def
        await db.commit()

    return result

