import uuid
from datetime import datetime, timezone
from typing import Any, Dict, List, Optional

from sqlalchemy import desc, func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.mcp.schemas import MCPContext, ToolExecutionResult
from app.mcp.tools.aikido_parity import compute_severity_score_and_reasons, compute_sla_info
from app.mcp.tools.context_helper import resolve_authorized_project
from app.models.audit_event import AuditEvent
from app.models.organization import Organization
from app.models.policy import SecurityApproval, SecurityDecision
from app.models.project import Project
from app.models.scan import SecurityFinding, SecurityScan
from app.models.user import User
from app.repositories.blueprint_repository import BlueprintRepository
from app.services.audit_service import AuditService
from app.services.workspace_resolver import (
    get_accessible_projects,
    get_user_org_and_workspace_scope,
    user_can_access_project,
)


async def execute_list_project_findings(
    context: MCPContext,
    arguments: Dict[str, Any],
    db: AsyncSession,
) -> ToolExecutionResult:
    """
    Lists real SecurityFinding rows from PostgreSQL for the authorized project
    with optional severity, status, category, scan_id, and deduplicated unique view.
    """
    project, err = await resolve_authorized_project(context, arguments, db)
    if err:
        return err

    try:
        limit = max(1, min(int(arguments.get("limit", 50)), 100))
    except (TypeError, ValueError):
        limit = 50

    severity = str(arguments.get("severity") or "").strip().upper()
    finding_status = str(arguments.get("status") or "").strip().lower()
    category = str(arguments.get("category") or "").strip()
    branch_filter = str(arguments.get("branch") or "").strip()
    sla_status_filter = str(arguments.get("sla_status") or "").strip().lower()
    asset_type_filter = str(arguments.get("asset_type") or "").strip().lower()
    if not asset_type_filter:
        for flag_key in ("cloud", "container", "domain", "vm"):
            if arguments.get(flag_key) is True:
                asset_type_filter = flag_key
                break
    raw_labels = arguments.get("labels")
    required_labels: List[str] = []
    if isinstance(raw_labels, list):
        required_labels = [str(x).strip().lower() for x in raw_labels if str(x).strip()]
    elif isinstance(raw_labels, str) and raw_labels.strip():
        required_labels = [x.strip().lower() for x in raw_labels.split(",") if x.strip()]

    deduplicate = bool(arguments.get("deduplicate", True))
    latest_scan_only = bool(arguments.get("latest_scan_only", False))
    scan_id_arg = arguments.get("scan_id")

    sla_days_map = None
    if getattr(project, "organization_id", None):
        org_obj = (
            await db.execute(select(Organization).where(Organization.id == project.organization_id))
        ).scalar_one_or_none()
        if org_obj and isinstance(org_obj.metadata_json, dict) and isinstance(org_obj.metadata_json.get("sla_policy"), dict):
            sla_days_map = org_obj.metadata_json.get("sla_policy")

    stmt = select(SecurityFinding).where(SecurityFinding.project_id == project.id)
    target_scan_id: Optional[uuid.UUID] = None
    if scan_id_arg:
        try:
            target_scan_id = uuid.UUID(str(scan_id_arg).strip())
            stmt = stmt.where(SecurityFinding.scan_id == target_scan_id)
        except (ValueError, TypeError):
            pass
    elif latest_scan_only:
        latest_scan = (
            await db.execute(
                select(SecurityScan.id)
                .where(SecurityScan.project_id == project.id)
                .order_by(desc(SecurityScan.created_at))
                .limit(1)
            )
        ).scalar_one_or_none()
        if latest_scan:
            target_scan_id = latest_scan
            stmt = stmt.where(SecurityFinding.scan_id == latest_scan)

    if severity:
        stmt = stmt.where(func.upper(SecurityFinding.severity) == severity)
    if finding_status:
        stmt = stmt.where(func.lower(SecurityFinding.status) == finding_status)
    if category:
        stmt = stmt.where(SecurityFinding.category == category)
    if branch_filter:
        stmt = stmt.where(func.lower(SecurityFinding.branch) == branch_filter.lower())

    needs_post_filter = deduplicate or bool(required_labels or sla_status_filter or asset_type_filter)
    stmt = stmt.order_by(desc(SecurityFinding.created_at)).limit(500 if needs_post_filter else limit)
    rows = (await db.execute(stmt)).scalars().all()

    now_utc = datetime.now(timezone.utc)
    snooze_changed = False
    for f in rows:
        meta = dict(f.raw_metadata or {}) if isinstance(f.raw_metadata, dict) else {}
        snooze_until_raw = meta.get("snooze_until")
        if str(f.status or "").lower() == "snoozed" and snooze_until_raw:
            try:
                su = datetime.fromisoformat(str(snooze_until_raw).replace("Z", "+00:00"))
                if su.tzinfo is None:
                    su = su.replace(tzinfo=timezone.utc)
                if su <= now_utc:
                    f.status = "open"
                    meta["snooze_expired_at"] = now_utc.isoformat()
                    meta.pop("snooze_until", None)
                    f.raw_metadata = meta
                    snooze_changed = True
            except ValueError:
                pass
    if snooze_changed:
        await db.commit()

    def _matches_asset_type(f: SecurityFinding, asset_kind: str) -> bool:
        cat = str(f.category or "").upper()
        fp = str(f.file_path or "").lower()
        meta = f.raw_metadata if isinstance(f.raw_metadata, dict) else {}
        if asset_kind == "cloud":
            return cat in {"IAC", "KUBERNETES", "CLOUD"} or any(x in fp for x in (".tf", ".bicep", "cloudformation", "k8s", "helm"))
        if asset_kind == "container":
            return cat in {"CONTAINER", "DOCKER"} or "dockerfile" in fp
        if asset_kind == "domain":
            return cat in {"DAST", "API", "DOMAIN"} or str(meta.get("asset_type") or "").lower() == "domain"
        if asset_kind == "vm":
            return cat in {"VM", "HOST", "INFRA"} or str(meta.get("asset_type") or "").lower() == "vm"
        if asset_kind == "dependency":
            return cat in {"DEPENDENCY", "SCA", "OSV", "LICENSE"}
        return cat.lower() == asset_kind or str(meta.get("asset_type") or "").lower() == asset_kind

    items: List[Dict[str, Any]] = []
    seen_sigs = set()
    for f in rows:
        if finding_status and str(f.status or "").lower() != finding_status:
            continue
        meta = f.raw_metadata if isinstance(f.raw_metadata, dict) else {}
        finding_labels = [str(lb).strip() for lb in (meta.get("labels") or []) if str(lb).strip()]
        if required_labels:
            lower_labels = {lb.lower() for lb in finding_labels}
            if not all(req in lower_labels for req in required_labels):
                continue
        if asset_type_filter and not _matches_asset_type(f, asset_type_filter):
            continue

        sla_info = compute_sla_info(f, sla_days_map=sla_days_map)
        if sla_status_filter and sla_info.get("sla_status") != sla_status_filter:
            continue

        if deduplicate:
            sig = f.fingerprint or f"{f.rule_id}:{f.file_path}:{f.line_number or f.line_start}"
            if sig in seen_sigs:
                continue
            seen_sigs.add(sig)

        sev_score, score_reasons = compute_severity_score_and_reasons(
            f, environment=getattr(project, "environment", None)
        )
        items.append(
            {
                "id": str(f.id),
                "scan_id": str(f.scan_id),
                "scanner": f.scanner_name,
                "rule_id": f.rule_id,
                "title": f.title,
                "severity": f.severity,
                "severity_score": sev_score,
                "score_reasons": score_reasons,
                "status": f.status,
                "category": f.category,
                "repository": f.repository,
                "branch": f.branch,
                "file_path": f.file_path,
                "line_number": f.line_number or f.line_start,
                "snippet": f.snippet,
                "cwe_id": f.cwe_id,
                "owasp_category": f.owasp_category,
                "confidence": f.confidence,
                "remediation": f.remediation,
                "labels": finding_labels,
                "snooze_until": meta.get("snooze_until"),
                "sla": sla_info,
                "created_at": f.created_at.isoformat() if f.created_at else None,
            }
        )
        if len(items) >= limit:
            break

    sev_stmt = (
        select(func.upper(SecurityFinding.severity), func.count(SecurityFinding.id))
        .where(SecurityFinding.project_id == project.id, func.lower(SecurityFinding.status) == "open")
        .group_by(func.upper(SecurityFinding.severity))
    )
    severity_counts = {str(k or "UNKNOWN"): int(v or 0) for k, v in (await db.execute(sev_stmt)).all()}

    return ToolExecutionResult(
        status="SUCCESS",
        data={
            "project_id": str(project.id),
            "project_name": project.name,
            "repository_url": project.repository_url,
            "returned_count": len(items),
            "deduplicated": deduplicate,
            "raw_open_severity_breakdown": severity_counts,
            "open_severity_breakdown": severity_counts,
            "findings": items,
        },
        message=f"Retrieved {len(items)} finding(s) for project '{project.name}'.",
        result_reference=str(project.id),
    )


async def execute_get_project_posture(
    context: MCPContext,
    arguments: Dict[str, Any],
    db: AsyncSession,
) -> ToolExecutionResult:
    """
    Computes live deterministic security posture for the resolved project from
    PostgreSQL findings, scan runs, security blueprints, and pending approvals.
    """
    project, err = await resolve_authorized_project(context, arguments, db)
    if err:
        return err

    sev_rows = (
        await db.execute(
            select(func.upper(SecurityFinding.severity), func.count(SecurityFinding.id))
            .where(SecurityFinding.project_id == project.id, func.lower(SecurityFinding.status) == "open")
            .group_by(func.upper(SecurityFinding.severity))
        )
    ).all()
    open_by_sev: Dict[str, int] = {"CRITICAL": 0, "HIGH": 0, "MEDIUM": 0, "LOW": 0, "INFORMATIONAL": 0}
    for sev_val, cnt in sev_rows:
        key = str(sev_val or "INFORMATIONAL").upper()
        open_by_sev[key] = open_by_sev.get(key, 0) + int(cnt or 0)

    total_open = sum(open_by_sev.values())

    recent_scans = (
        await db.execute(
            select(SecurityScan)
            .where(SecurityScan.project_id == project.id)
            .order_by(desc(SecurityScan.created_at))
            .limit(5)
        )
    ).scalars().all()

    bp_repo = BlueprintRepository(db)
    latest_bp = await bp_repo.get_latest_for_project(project.id)
    bp_summary: Dict[str, Any] = {"configured": False}
    if latest_bp:
        bp_obj = await bp_repo.get_by_id(latest_bp.id)
        reqs = list(getattr(bp_obj, "requirements", []) or []) if bp_obj else []
        bp_summary = {
            "configured": True,
            "blueprint_id": str(latest_bp.id),
            "version": latest_bp.version,
            "status": latest_bp.status,
            "requirements_count": len(reqs),
        }

    pending_approvals_count = (
        await db.execute(
            select(func.count(SecurityApproval.id))
            .join(SecurityDecision, SecurityApproval.decision_id == SecurityDecision.id)
            .where(
                SecurityDecision.project_id == project.id,
                SecurityApproval.status == "PENDING",
            )
        )
    ).scalar() or 0

    completed_scans = [s for s in recent_scans if str(s.status or "").upper() == "COMPLETED"]
    if open_by_sev["CRITICAL"] > 0:
        posture_rating = "CRITICAL_RISK"
    elif open_by_sev["HIGH"] > 0:
        posture_rating = "HIGH_RISK"
    elif open_by_sev["MEDIUM"] > 0:
        posture_rating = "MODERATE_RISK"
    elif total_open > 0:
        posture_rating = "LOW_RISK"
    elif completed_scans:
        posture_rating = "VERIFIED_CLEAN"
    else:
        posture_rating = "UNSCANNED"

    return ToolExecutionResult(
        status="SUCCESS",
        data={
            "project": {
                "id": str(project.id),
                "name": project.name,
                "repository_url": project.repository_url,
                "default_branch": project.default_branch,
            },
            "posture_rating": posture_rating,
            "open_findings_total": total_open,
            "open_findings_by_severity": open_by_sev,
            "pending_approvals_count": int(pending_approvals_count),
            "blueprint": bp_summary,
            "recent_scans": [
                {
                    "id": str(s.id),
                    "status": s.status,
                    "created_at": s.created_at.isoformat() if s.created_at else None,
                    "completed_at": s.completed_at.isoformat() if s.completed_at else None,
                }
                for s in recent_scans
            ],
        },
        message=f"Project '{project.name}' posture: {posture_rating} ({total_open} open findings, {len(recent_scans)} recent scans).",
        result_reference=str(project.id),
    )


async def execute_list_pending_approvals(
    context: MCPContext,
    arguments: Dict[str, Any],
    db: AsyncSession,
) -> ToolExecutionResult:
    """
    Lists real pending SecurityApproval requests in PostgreSQL awaiting human sign-off.
    """
    user_id = context.identity.agent_id
    token_org_id = context.metadata.get("org_id")
    org_uuid = None
    if token_org_id:
        try:
            org_uuid = uuid.UUID(str(token_org_id))
        except ValueError:
            pass

    from app.models.user import User

    user = await db.get(User, user_id)
    if not user:
        return ToolExecutionResult(
            status="FAILED",
            message="Authenticated user not found.",
            error_code="MCP_USER_NOT_FOUND",
        )

    projects = await get_accessible_projects(user, db, org_id=org_uuid)
    explicit_pid = arguments.get("project_id") or arguments.get("projectId")
    target_project_ids = [p.id for p in projects]
    if explicit_pid:
        try:
            target_uid = uuid.UUID(str(explicit_pid))
            if target_uid not in target_project_ids:
                return ToolExecutionResult(
                    status="DENIED",
                    message="Access denied to the requested project approvals.",
                    error_code="MCP_TENANT_ACCESS_DENIED",
                )
            target_project_ids = [target_uid]
        except ValueError:
            return ToolExecutionResult(
                status="INVALID_INPUT",
                message="Invalid project_id format.",
                error_code="MCP_INVALID_INPUT",
            )

    if not target_project_ids:
        return ToolExecutionResult(
            status="SUCCESS",
            data={"total_pending": 0, "approvals": []},
            message="No accessible projects found.",
        )

    stmt = (
        select(SecurityApproval, SecurityDecision)
        .join(SecurityDecision, SecurityApproval.decision_id == SecurityDecision.id)
        .where(
            SecurityDecision.project_id.in_(target_project_ids),
            SecurityApproval.status == "PENDING",
        )
        .order_by(desc(SecurityApproval.requested_at))
        .limit(50)
    )
    rows = (await db.execute(stmt)).all()
    project_name_map = {str(p.id): p.name for p in projects}

    from app.mcp.widgets import issue_widget_approval_token

    items: List[Dict[str, Any]] = []
    for ap, dec in rows:
        snap = dec.context_snapshot if isinstance(dec.context_snapshot, dict) else {}
        items.append(
            {
                "approval_id": str(ap.id),
                "decision_id": str(dec.id),
                "project_id": str(dec.project_id),
                "project_name": project_name_map.get(str(dec.project_id), "Unknown"),
                "operation_type": dec.operation_type,
                "tool_name": snap.get("tool_name"),
                "client_name": snap.get("agent_name"),
                "arguments": snap.get("arguments") or {},
                "status": ap.status,
                "reason": ap.reason,
                "requested_by": ap.requested_by,
                "requested_at": ap.requested_at.isoformat() if ap.requested_at else None,
                "expires_at": ap.expires_at.isoformat() if ap.expires_at else None,
                "widget_approval_token": issue_widget_approval_token(
                    approval_id=ap.id,
                    user_id=user.id,
                ),
            }
        )

    return ToolExecutionResult(
        status="SUCCESS",
        data={"total_pending": len(items), "approvals": items},
        message=f"Found {len(items)} pending security approval request(s).",
    )


async def execute_get_mcp_audit_trail(
    context: MCPContext,
    arguments: Dict[str, Any],
    db: AsyncSession,
) -> ToolExecutionResult:
    """
    Returns real immutable AuditEvent entries recorded for MCP tool and resource actions.
    """
    project, err = await resolve_authorized_project(context, arguments, db)
    if err:
        return err

    try:
        limit = max(1, min(int(arguments.get("limit", 25)), 100))
    except (TypeError, ValueError):
        limit = 25

    stmt = (
        select(AuditEvent)
        .where(
            AuditEvent.project_id == project.id,
            AuditEvent.resource_type.in_(["mcp_tool", "mcp_resource", "mcp_approval", "mcp_gateway"]),
        )
        .order_by(desc(AuditEvent.timestamp))
        .limit(limit)
    )
    events = (await db.execute(stmt)).scalars().all()

    items: List[Dict[str, Any]] = [
        {
            "id": str(e.id),
            "action": e.action,
            "resource_type": e.resource_type,
            "resource_id": e.resource_id,
            "actor_id": e.actor_id,
            "status": e.status,
            "metadata": e.event_metadata if isinstance(e.event_metadata, dict) else {},
            "created_at": e.timestamp.isoformat() if e.timestamp else None,
        }
        for e in events
    ]

    return ToolExecutionResult(
        status="SUCCESS",
        data={
            "project_id": str(project.id),
            "project_name": project.name,
            "events_count": len(items),
            "audit_events": items,
        },
        message=f"Retrieved {len(items)} immutable MCP audit event(s) for '{project.name}'.",
        result_reference=str(project.id),
    )


async def execute_decide_approval(
    context: MCPContext,
    arguments: Dict[str, Any],
    db: AsyncSession,
) -> ToolExecutionResult:
    """
    Records an explicit human-confirmed approval or rejection (`APPROVED` | `REJECTED`)
    for a pending `SecurityApproval` ticket, enforcing RBAC, tenant isolation, expiry,
    separation of duties, and immutable audit logging.
    """
    if not bool(arguments.get("confirm_human_decision", False)):
        return ToolExecutionResult(
            status="INVALID_INPUT",
            message=(
                "Approval decisions require explicit human confirmation (`confirm_human_decision=true`). "
                "Ask the operator to confirm before approving or rejecting gated actions."
            ),
            error_code="MCP_HUMAN_CONFIRMATION_REQUIRED",
        )

    raw_aid = str(arguments.get("approval_id") or "").strip()
    decision_val = str(arguments.get("decision") or "").strip().upper()
    notes = str(arguments.get("notes") or "").strip() or None

    if not raw_aid:
        return ToolExecutionResult(status="INVALID_INPUT", message="Missing required 'approval_id'.", error_code="MCP_INVALID_INPUT")
    if decision_val not in {"APPROVED", "REJECTED"}:
        return ToolExecutionResult(status="INVALID_INPUT", message="Decision must be 'APPROVED' or 'REJECTED'.", error_code="MCP_INVALID_INPUT")

    try:
        ap_uuid = uuid.UUID(raw_aid)
    except (ValueError, TypeError):
        return ToolExecutionResult(status="INVALID_INPUT", message=f"Invalid approval_id UUID: '{raw_aid}'.", error_code="MCP_INVALID_INPUT")

    user = await db.get(User, context.identity.agent_id)
    if not user or not user.is_active:
        return ToolExecutionResult(status="DENIED", message="Authenticated operator not found.", error_code="MCP_AUTH_FAILED")

    ap = await db.get(SecurityApproval, ap_uuid)
    if not ap:
        return ToolExecutionResult(status="NOT_FOUND", message=f"Security approval '{ap_uuid}' not found.", error_code="MCP_RESOURCE_NOT_FOUND")
    dec = await db.get(SecurityDecision, ap.decision_id)
    if not dec:
        return ToolExecutionResult(status="NOT_FOUND", message="Parent security decision not found.", error_code="MCP_RESOURCE_NOT_FOUND")

    if dec.project_id:
        proj = await db.get(Project, dec.project_id)
        if not proj or not await user_can_access_project(user, proj, db):
            return ToolExecutionResult(status="DENIED", message="Access denied to target project approval.", error_code="MCP_TENANT_ACCESS_DENIED")

    _, _, role_map = await get_user_org_and_workspace_scope(user, db)
    if not user.is_superuser and role_map:
        if all(str(r or "").upper() in {"VIEWER", "AUDITOR"} for r in role_map.values()):
            return ToolExecutionResult(status="DENIED", message="Viewer/Auditor role cannot approve or reject actions.", error_code="MCP_FORBIDDEN")

    if ap.status != "PENDING":
        return ToolExecutionResult(status="INVALID_INPUT", message=f"Approval is already in '{ap.status}' state.", error_code="MCP_INVALID_INPUT")

    now_utc = datetime.now(timezone.utc)
    exp_utc = ap.expires_at
    if exp_utc and exp_utc.tzinfo is None:
        exp_utc = exp_utc.replace(tzinfo=timezone.utc)
    if exp_utc and exp_utc < now_utc:
        ap.status = "EXPIRED"
        await db.commit()
        return ToolExecutionResult(status="FAILED", message="Approval request has expired.", error_code="MCP_APPROVAL_EXPIRED")

    if decision_val == "APPROVED" and ap.requested_by.lower() == user.email.lower():
        return ToolExecutionResult(
            status="DENIED",
            message="Separation of duties violation: requester cannot self-approve.",
            error_code="MCP_SEPARATION_OF_DUTIES",
        )

    ap.status = decision_val
    ap.approved_by = user.email
    ap.approved_at = now_utc
    ap.approval_notes = notes or "Confirmed by operator via Kavach MCP"

    snap = dec.context_snapshot if isinstance(dec.context_snapshot, dict) else {}
    await AuditService(db).log_event(
        action=f"MCP_APPROVAL_{decision_val}",
        resource_type="mcp_approval",
        actor_type="user",
        actor_id=str(user.id),
        resource_id=str(ap.id),
        project_id=dec.project_id,
        status="SUCCESS",
        metadata={
            "approval_id": str(ap.id),
            "decision_id": str(dec.id),
            "tool_name": snap.get("tool_name"),
            "approved_by": user.email,
            "notes": ap.approval_notes,
        },
    )
    await db.commit()
    await db.refresh(ap)

    return ToolExecutionResult(
        status="SUCCESS",
        data={
            "approval_id": str(ap.id),
            "status": ap.status,
            "tool_name": snap.get("tool_name"),
            "pending_arguments": snap.get("arguments") or {},
            "approved_by": ap.approved_by,
            "approved_at": ap.approved_at.isoformat() if ap.approved_at else None,
            "approval_notes": ap.approval_notes,
            "next_step": (
                f"Re-invoke `{snap.get('tool_name')}` with `approval_id='{ap.id}'` to execute."
                if decision_val == "APPROVED" and snap.get("tool_name")
                else "Action rejected."
            ),
        },
        message=f"SecurityApproval '{ap.id}' marked {ap.status} by {user.email}.",
        result_reference=str(ap.id),
    )
