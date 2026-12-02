"""
Kavach MCP Tools — Team Member & Invitation Management.

Persists real `Invitation` and `OrganizationMember` records in PostgreSQL with
RBAC enforcement, cryptographically random tokens, and honest email delivery telemetry.
"""

from __future__ import annotations

import re
import uuid
from datetime import datetime, timezone
from typing import Any, Dict, List

from sqlalchemy import desc, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import get_settings
from app.mcp.schemas import MCPContext, ToolExecutionResult
from app.mcp.tools.context_helper import _extract_token_uuid, resolve_authorized_project
from app.models.audit_event import AuditEvent
from app.models.authorization import Permission, Role, RolePermission
from app.models.invitation import Invitation, OrganizationMember
from app.models.organization import Organization
from app.models.user import User
from app.services.audit_service import AuditService
from app.services.email_service import email_service
from app.services.workspace_resolver import ensure_user_workspace_provisioned, get_user_org_and_workspace_scope

_EMAIL_RE = re.compile(r"^[^@\s]+@[^@\s]+\.[^@\s]+$")
_ALLOWED_ROLES = {"owner", "admin", "member", "developer", "viewer", "auditor"}


async def execute_invite_member(
    context: MCPContext,
    arguments: Dict[str, Any],
    db: AsyncSession,
) -> ToolExecutionResult:
    """
    Invites a user to the authorized organization/project with an explicit role (`admin`, `member`, `viewer`, `auditor`).
    Persists a real `Invitation` in PostgreSQL and dispatches email only if configured.
    """
    user = await db.get(User, context.identity.agent_id)
    if not user:
        return ToolExecutionResult(status="DENIED", message="Authenticated user not found.", error_code="MCP_AUTH_FAILED")

    email = str(arguments.get("email") or "").strip().lower()
    if not email or not _EMAIL_RE.match(email):
        return ToolExecutionResult(
            status="INVALID_INPUT",
            message="Provide a valid recipient 'email' address.",
            error_code="MCP_INVALID_INPUT",
        )

    role = str(arguments.get("role") or "member").strip().lower()
    if role not in _ALLOWED_ROLES:
        return ToolExecutionResult(
            status="INVALID_INPUT",
            message=f"Unsupported role '{role}'. Allowed roles: admin, member, developer, viewer, auditor.",
            error_code="MCP_INVALID_INPUT",
        )

    project, err = await resolve_authorized_project(context, arguments, db)
    if err:
        return err

    scoped_org_id = _extract_token_uuid(context.metadata, "org_id")
    orgs, _ = await ensure_user_workspace_provisioned(user, db)
    _, _, role_map = await get_user_org_and_workspace_scope(user, db, scoped_org_id=scoped_org_id)
    if not user.is_superuser and role_map:
        if all(str(r or "").upper() in {"VIEWER", "AUDITOR"} for r in role_map.values()):
            return ToolExecutionResult(
                status="DENIED",
                message="Viewer/Auditor roles cannot invite workspace members.",
                error_code="MCP_FORBIDDEN",
            )

    target_org_id = project.organization_id or (orgs[0].id if orgs else None)
    if not target_org_id:
        first_org = (await db.execute(select(Organization).limit(1))).scalars().first()
        target_org_id = first_org.id if first_org else None

    invitation = Invitation(
        inviter_id=user.id,
        email=email,
        role=role,
        organization_id=target_org_id,
        project_id=project.id,
        message=str(arguments.get("message") or "").strip() or None,
        status="PENDING",
    )
    db.add(invitation)
    await db.flush()

    frontend_base = (get_settings().frontend_url or "http://localhost:3002").rstrip("/")
    invite_url = f"{frontend_base}/invitations/accept?token={invitation.token}"

    email_dispatched = False
    email_note = "Email backend not configured; share `invite_url` directly."
    try:
        sent = await email_service.send_invitation_email(
            recipient_email=invitation.email,
            role=invitation.role,
            invite_url=invite_url,
            inviter_name=getattr(user, "name", None) or user.email,
            inviter_email=user.email,
            message=invitation.message,
        )
        email_dispatched = bool(sent)
        if email_dispatched:
            email_note = f"Invitation email dispatched to {invitation.email}."
    except Exception as mail_exc:
        email_note = f"Invitation stored in PostgreSQL; email delivery unavailable ({mail_exc})."

    await AuditService(db).log_event(
        action="INVITATION_CREATED",
        resource_type="mcp_tool",
        actor_type="user",
        actor_id=str(user.id),
        resource_id=str(invitation.id),
        organization_id=target_org_id,
        project_id=project.id,
        status="SUCCESS",
        metadata={"email": email, "role": role, "email_dispatched": email_dispatched},
    )
    await db.commit()
    await db.refresh(invitation)

    return ToolExecutionResult(
        status="SUCCESS",
        data={
            "invitation_id": str(invitation.id),
            "email": invitation.email,
            "role": invitation.role,
            "status": invitation.status,
            "organization_id": str(target_org_id) if target_org_id else None,
            "project_id": str(project.id),
            "invite_url": invite_url,
            "expires_at": invitation.expires_at.isoformat() if invitation.expires_at else None,
            "email_dispatched": email_dispatched,
            "email_status_note": email_note,
        },
        message=f"Created team invitation for '{email}' with role '{role}'. {email_note}",
        result_reference=str(invitation.id),
    )


async def execute_list_members(
    context: MCPContext,
    arguments: Dict[str, Any],
    db: AsyncSession,
) -> ToolExecutionResult:
    """
    Lists active organization members and pending invitations for the authorized project scope.
    """
    project, err = await resolve_authorized_project(context, arguments, db)
    if err:
        return err

    target_org_id = project.organization_id
    members_data: List[Dict[str, Any]] = []
    if target_org_id:
        mem_rows = (
            await db.execute(
                select(OrganizationMember, User)
                .join(User, OrganizationMember.user_id == User.id, isouter=True)
                .where(OrganizationMember.organization_id == target_org_id)
                .order_by(desc(OrganizationMember.joined_at))
                .limit(100)
            )
        ).all()
        for mem, u in mem_rows:
            members_data.append(
                {
                    "member_id": str(mem.id),
                    "user_id": str(mem.user_id),
                    "email": u.email if u else None,
                    "name": u.name if u else None,
                    "role": mem.role,
                    "is_active": bool(mem.is_active),
                    "joined_at": mem.joined_at.isoformat() if mem.joined_at else None,
                }
            )

    inv_stmt = select(Invitation).where(Invitation.project_id == project.id).order_by(desc(Invitation.created_at)).limit(50)
    invs = (await db.execute(inv_stmt)).scalars().all()
    now_utc = datetime.now(timezone.utc)
    invitations_data = []
    for inv in invs:
        exp = inv.expires_at
        if exp and exp.tzinfo is None:
            exp = exp.replace(tzinfo=timezone.utc)
        eff_status = "EXPIRED" if (inv.status == "PENDING" and exp and exp < now_utc) else inv.status
        invitations_data.append(
            {
                "invitation_id": str(inv.id),
                "email": inv.email,
                "role": inv.role,
                "status": eff_status,
                "created_at": inv.created_at.isoformat() if inv.created_at else None,
                "expires_at": inv.expires_at.isoformat() if inv.expires_at else None,
            }
        )

    return ToolExecutionResult(
        status="SUCCESS",
        data={
            "project_id": str(project.id),
            "organization_id": str(target_org_id) if target_org_id else None,
            "members_count": len(members_data),
            "members": members_data,
            "invitations_count": len(invitations_data),
            "invitations": invitations_data,
        },
        message=f"Retrieved {len(members_data)} member(s) and {len(invitations_data)} invitation(s) for '{project.name}'.",
        result_reference=str(project.id),
    )


async def execute_manage_member(
    context: MCPContext,
    arguments: Dict[str, Any],
    db: AsyncSession,
) -> ToolExecutionResult:
    """
    Enterprise member & organization governance:
    operation = remove_member | change_role | team_activity | access_audit | org_settings
    """
    user = await db.get(User, context.identity.agent_id)
    if not user:
        return ToolExecutionResult(status="DENIED", message="Authenticated user not found.", error_code="MCP_AUTH_FAILED")

    op = str(arguments.get("operation") or "").strip().lower()
    scoped_org_id = _extract_token_uuid(context.metadata, "org_id")
    orgs, _ = await ensure_user_workspace_provisioned(user, db)
    org_map, _, role_map = await get_user_org_and_workspace_scope(user, db, scoped_org_id=scoped_org_id)
    org = next(iter(org_map.values()), orgs[0] if orgs else None)
    if not org:
        return ToolExecutionResult(status="NOT_FOUND", message="No organization found.", error_code="MCP_NOT_FOUND")

    caller_role = role_map.get(org.id, "OWNER").upper()

    if op in {"team_activity", "access_audit"}:
        q = select(AuditEvent).where(AuditEvent.organization_id == org.id)
        if op == "access_audit":
            q = q.where(AuditEvent.action.in_(["SETTING_UPDATED", "SETTING_TOGGLED", "SETTING_RESET", "MEMBER_ROLE_CHANGED", "MEMBER_REMOVED", "INVITATION_CREATED", "ROLE_CREATED"]))
        evts = (await db.execute(q.order_by(desc(AuditEvent.timestamp)).limit(40))).scalars().all()
        return ToolExecutionResult(
            status="SUCCESS",
            data={
                "organization_id": str(org.id),
                "events_count": len(evts),
                "events": [
                    {
                        "id": str(e.id),
                        "action": e.action,
                        "actor_id": e.actor_id,
                        "resource_type": e.resource_type,
                        "resource_id": e.resource_id,
                        "status": e.status,
                        "metadata": e.event_metadata,
                        "created_at": e.timestamp.isoformat() if e.timestamp else None,
                    }
                    for e in evts
                ],
            },
            message=f"Retrieved {len(evts)} organization {op.replace('_', ' ')} record(s).",
        )

    if op == "org_settings":
        return ToolExecutionResult(
            status="SUCCESS",
            data={
                "organization_id": str(org.id),
                "name": org.name,
                "slug": org.slug,
                "status": org.status,
                "data_retention_days": org.data_retention_days,
                "region": org.region,
                "security_settings": (org.metadata_json or {}).get("security_settings", {}),
                "team_settings": (org.metadata_json or {}).get("team_settings", {}),
            },
            message=f"Retrieved organization security settings for '{org.name}'.",
        )

    if caller_role not in {"OWNER", "ADMIN", "SUPERUSER"} and not user.is_superuser:
        return ToolExecutionResult(status="DENIED", message="Only Owner or Admin roles can modify organization members.", error_code="MCP_FORBIDDEN")

    member_email = str(arguments.get("email") or "").strip().lower()
    member_uid = str(arguments.get("user_id") or arguments.get("member_id") or "").strip()

    target_member = None
    if member_uid:
        try:
            u_uid = uuid.UUID(member_uid)
            target_member = (
                await db.execute(
                    select(OrganizationMember).where(
                        OrganizationMember.organization_id == org.id,
                        (OrganizationMember.id == u_uid) | (OrganizationMember.user_id == u_uid),
                    )
                )
            ).scalar_one_or_none()
        except (ValueError, TypeError):
            pass
    if not target_member and member_email:
        u_obj = (await db.execute(select(User).where(User.email == member_email))).scalar_one_or_none()
        if u_obj:
            target_member = (
                await db.execute(
                    select(OrganizationMember).where(
                        OrganizationMember.organization_id == org.id,
                        OrganizationMember.user_id == u_obj.id,
                    )
                )
            ).scalar_one_or_none()

    if not target_member:
        return ToolExecutionResult(status="NOT_FOUND", message="Target organization member not found.", error_code="MCP_NOT_FOUND")

    if op == "remove_member":
        if target_member.user_id == user.id:
            return ToolExecutionResult(status="DENIED", message="Cannot remove yourself from your own workspace.", error_code="MCP_FORBIDDEN")
        target_member.is_active = False
        await AuditService(db).log_event(
            action="MEMBER_REMOVED",
            resource_type="organization_member",
            actor_type="user",
            actor_id=str(user.id),
            resource_id=str(target_member.id),
            organization_id=org.id,
            status="SUCCESS",
        )
        await db.commit()
        return ToolExecutionResult(status="SUCCESS", data={"member_id": str(target_member.id), "is_active": False}, message="Removed member from workspace.")

    if op == "change_role":
        new_role = str(arguments.get("role") or "").strip().lower()
        if new_role not in (_ALLOWED_ROLES | {"security_analyst", "read_only"}):
            return ToolExecutionResult(status="INVALID_INPUT", message=f"Unsupported role '{new_role}'.", error_code="MCP_INVALID_INPUT")
        prev = target_member.role
        target_member.role = new_role
        await AuditService(db).log_event(
            action="MEMBER_ROLE_CHANGED",
            resource_type="organization_member",
            actor_type="user",
            actor_id=str(user.id),
            resource_id=str(target_member.id),
            organization_id=org.id,
            status="SUCCESS",
            metadata={"previous_role": prev, "new_role": new_role},
        )
        await db.commit()
        return ToolExecutionResult(status="SUCCESS", data={"member_id": str(target_member.id), "previous_role": prev, "role": new_role}, message=f"Changed member role from '{prev}' to '{new_role}'.")

    return ToolExecutionResult(status="INVALID_INPUT", message=f"Unknown operation '{op}'.", error_code="MCP_INVALID_INPUT")


_BUILTIN_ROLE_PERMS: Dict[str, List[str]] = {
    "owner": ["*:*"],
    "admin": ["projects:*", "scans:run", "findings:*", "remediation:apply", "policies:manage", "team:manage", "reports:export"],
    "security_analyst": ["projects:read", "scans:run", "findings:read", "remediation:propose", "policies:simulate", "reports:export"],
    "developer": ["projects:read", "scans:run", "findings:read", "remediation:propose", "reports:export"],
    "auditor": ["projects:read", "scans:read", "findings:read", "audit:read", "reports:export"],
    "viewer": ["projects:read", "scans:read", "findings:read"],
}


async def execute_rbac_manage(
    context: MCPContext,
    arguments: Dict[str, Any],
    db: AsyncSession,
) -> ToolExecutionResult:
    """Lists RBAC roles/permissions and creates custom security roles persisted in PostgreSQL (`roles` + `permissions`)."""
    user = await db.get(User, context.identity.agent_id)
    if not user:
        return ToolExecutionResult(status="DENIED", message="Authenticated user not found.", error_code="MCP_AUTH_FAILED")

    op = str(arguments.get("operation") or "list_roles").strip().lower()
    if op == "list_roles":
        db_roles = (await db.execute(select(Role))).scalars().all()
        return ToolExecutionResult(
            status="SUCCESS",
            data={
                "builtin_roles": _BUILTIN_ROLE_PERMS,
                "custom_roles": [{"id": str(r.id), "name": r.name, "description": r.description, "status": r.status} for r in db_roles],
            },
            message=f"Retrieved {len(_BUILTIN_ROLE_PERMS)} standard and {len(db_roles)} custom RBAC role(s).",
        )

    if op == "get_role_permissions":
        rname = str(arguments.get("role") or "developer").strip().lower()
        if rname in _BUILTIN_ROLE_PERMS:
            return ToolExecutionResult(
                status="SUCCESS",
                data={"role": rname, "is_system": True, "permissions": _BUILTIN_ROLE_PERMS[rname]},
                message=f"Permissions for '{rname}': {', '.join(_BUILTIN_ROLE_PERMS[rname])}.",
            )
        db_r = (await db.execute(select(Role).where(Role.name.ilike(rname)).limit(1))).scalar_one_or_none()
        if not db_r:
            return ToolExecutionResult(status="NOT_FOUND", message=f"Role '{rname}' not found.", error_code="MCP_NOT_FOUND")
        return ToolExecutionResult(
            status="SUCCESS",
            data={"id": str(db_r.id), "role": db_r.name, "description": db_r.description, "status": db_r.status},
            message=f"Retrieved custom role '{db_r.name}'.",
        )

    if op == "create_role":
        name = str(arguments.get("name") or "").strip()[:100]
        if not name:
            return ToolExecutionResult(status="INVALID_INPUT", message="Provide `name` for the custom role.", error_code="MCP_INVALID_INPUT")
        existing = (await db.execute(select(Role).where(Role.name.ilike(name)).limit(1))).scalar_one_or_none()
        if existing:
            return ToolExecutionResult(status="SUCCESS", data={"id": str(existing.id), "name": existing.name}, message=f"Role '{existing.name}' already exists.")
        desc_text = str(arguments.get("description") or "Custom security role created via MCP").strip()
        role_row = Role(id=uuid.uuid4(), name=name, description=desc_text, status="ACTIVE", is_system=False)
        db.add(role_row)
        await db.flush()
        perms = arguments.get("permissions") or ["projects:read", "findings:read"]
        for p_str in perms:
            p_name = str(p_str).strip()[:100]
            p_obj = (await db.execute(select(Permission).where(Permission.name == p_name).limit(1))).scalar_one_or_none()
            if not p_obj:
                res_t, act = (p_name.split(":", 1) + ["READ"])[:2]
                p_obj = Permission(id=uuid.uuid4(), name=p_name, resource_type=res_t.upper()[:50], action=act.upper()[:50], risk_level="LOW")
                db.add(p_obj)
                await db.flush()
            db.add(RolePermission(role_id=role_row.id, permission_id=p_obj.id))

        await AuditService(db).log_event(action="ROLE_CREATED", resource_type="rbac_role", actor_type="user", actor_id=str(user.id), resource_id=str(role_row.id), status="SUCCESS", metadata={"name": name, "permissions": perms})
        await db.commit()
        return ToolExecutionResult(
            status="SUCCESS",
            data={"role_id": str(role_row.id), "name": role_row.name, "permissions": perms},
            message=f"Created RBAC role '{role_row.name}' with {len(perms)} permission(s).",
            result_reference=str(role_row.id),
        )

    return ToolExecutionResult(status="INVALID_INPUT", message=f"Unknown rbac operation '{op}'.", error_code="MCP_INVALID_INPUT")

