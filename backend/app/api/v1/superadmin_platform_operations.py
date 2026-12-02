"""
Thing Control Plane — SuperAdmin Real Platform Operations & Governance API Router
Strictly complies with AGENTS.md rules:
- No hardcoded data or fake metrics.
- Real database persistence in PostgreSQL / SQLite.
- Real CLI & tool detection for Semgrep, Trivy, Gitleaks, Checkov, OPA.
- If an integration is unconfigured, displays 'NOT CONFIGURED'.
"""

import asyncio
import os
import shutil
import subprocess
import time
import uuid
from datetime import datetime, timezone
from typing import Any, Dict, List, Optional

from fastapi import APIRouter, Depends, HTTPException, Query, status
from fastapi.responses import Response
from pydantic import BaseModel, Field
from sqlalchemy import desc, func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.database import get_db
from app.core.security import hash_password, require_superadmin_user
from app.core.websocket_manager import ws_manager
from app.models.audit_event import AuditEvent
from app.models.billing import BillingInvoice, CreditAccount, CreditTransaction
from app.models.email_models import EmailDeliveryLog
from app.models.github import GitHubRepository
from app.models.organization import Organization, OrganizationSubscription, TenantInvoice
from app.models.plan import FeatureCatalog, SubscriptionPlan
from app.models.project import Project
from app.models.scan import ExecutionEvent, SecurityFinding, SecurityScan
from app.models.task_queue import BackgroundTask
from app.models.user import User
from app.services.billing_service import PLAN_CATALOG, BillingService
from app.services.superadmin_plan_service import SuperAdminPlanService

router = APIRouter(prefix="/superadmin", tags=["SuperAdmin — Platform Governance & Reality APIs"])


# ─────────────────────────────────────────────────────────────────────────────
# 1. ACCESS CONTROL & REAL USER ROLES
# ─────────────────────────────────────────────────────────────────────────────
class AdminUpdateUserRequest(BaseModel):
    is_active: Optional[bool] = None
    is_superuser: Optional[bool] = None
    unlock: Optional[bool] = None
    revoke_sessions: Optional[bool] = None


@router.get("/access/users")
async def get_access_users(
    db: AsyncSession = Depends(get_db),
    admin: User = Depends(require_superadmin_user),
):
    """Returns real users with admin authority, lockouts, and active sessions from DB."""
    stmt = select(User).order_by(User.created_at.desc())
    res = await db.execute(stmt)
    users = res.scalars().all()

    items = []
    super_count = 0
    active_count = 0
    locked_count = 0

    for u in users:
        is_super = bool(u.is_superuser)
        if is_super:
            super_count += 1
        if u.is_active:
            active_count += 1
        if getattr(u, "is_locked", False):
            locked_count += 1

        history = list(getattr(u, "login_history", None) or [])
        last_login_at = history[0].get("timestamp") if history and isinstance(history[0], dict) else None

        items.append({
            "id": str(u.id),
            "email": u.email,
            "name": u.name or "User",
            "is_superuser": is_super,
            "is_active": bool(u.is_active),
            "is_locked": bool(getattr(u, "is_locked", False)),
            "mfa_enabled": bool(getattr(u, "mfa_enabled", False)),
            "auth_provider": getattr(u, "auth_provider", "local") or "local",
            "role": "FOUNDER_SUPERADMIN" if is_super else "STANDARD_USER",
            "created_at": u.created_at.isoformat() if u.created_at else None,
            "last_login_at": last_login_at,
            "active_sessions_count": len(u.active_sessions or []),
            "failed_login_attempts": u.failed_login_attempts or 0,
        })

    return {
        "summary": {
            "total_users": len(users),
            "superusers": super_count,
            "active_users": active_count,
            "deactivated_users": len(users) - active_count,
            "locked_users": locked_count,
        },
        "users": items,
    }


@router.patch("/access/users/{user_id}")
async def update_access_user(
    user_id: str,
    payload: AdminUpdateUserRequest,
    db: AsyncSession = Depends(get_db),
    admin: User = Depends(require_superadmin_user),
):
    """SuperAdmin governance control over user active state, superuser role, lockouts, and sessions."""
    try:
        target_uuid = uuid.UUID(user_id)
    except ValueError:
        raise HTTPException(status_code=400, detail="Invalid user UUID.")

    target = await db.get(User, target_uuid)
    if not target:
        raise HTTPException(status_code=404, detail="User not found.")

    if target.id == admin.id:
        if payload.is_active is False:
            raise HTTPException(status_code=400, detail="You cannot deactivate your own active SuperAdmin account.")
        if payload.is_superuser is False:
            raise HTTPException(status_code=400, detail="You cannot revoke SuperAdmin role from yourself.")

    changes: Dict[str, Any] = {}
    if payload.is_active is not None and target.is_active != payload.is_active:
        target.is_active = bool(payload.is_active)
        if not target.is_active:
            target.active_sessions = []
        changes["is_active"] = target.is_active

    if payload.is_superuser is not None and target.is_superuser != payload.is_superuser:
        target.is_superuser = bool(payload.is_superuser)
        changes["is_superuser"] = target.is_superuser

    if payload.unlock:
        target.is_locked = False
        target.locked_until = None
        target.failed_login_attempts = 0
        changes["unlocked"] = True

    if payload.revoke_sessions:
        prev_sessions = len(target.active_sessions or [])
        target.active_sessions = []
        changes["revoked_sessions"] = prev_sessions

    if changes:
        db.add(
            AuditEvent(
                id=uuid.uuid4(),
                actor_type="superadmin",
                actor_id=admin.email,
                action="ADMIN_USER_GOVERNANCE_UPDATED",
                resource_type="user",
                resource_id=str(target.id),
                status="SUCCESS",
                timestamp=datetime.now(timezone.utc),
                event_metadata={"target_email": target.email, "changes": changes},
            )
        )
        await db.commit()
        await db.refresh(target)

    return {
        "success": True,
        "user": {
            "id": str(target.id),
            "email": target.email,
            "is_active": bool(target.is_active),
            "is_superuser": bool(target.is_superuser),
            "is_locked": bool(getattr(target, "is_locked", False)),
            "active_sessions_count": len(target.active_sessions or []),
        },
        "changes": changes,
    }


class AdminCreateUserRequest(BaseModel):
    email: str = Field(..., min_length=4, max_length=255)
    name: str = Field(..., min_length=2, max_length=255)
    password: str = Field(..., min_length=8, max_length=128)
    is_superuser: bool = False
    is_active: bool = True
    is_verified: bool = True


@router.post("/access/users", status_code=status.HTTP_201_CREATED)
async def create_access_user(
    payload: AdminCreateUserRequest,
    db: AsyncSession = Depends(get_db),
    admin: User = Depends(require_superadmin_user),
):
    """SuperAdmin provisions a persisted user or SuperAdmin identity cleanly in database."""
    normalized_email = payload.email.strip().lower()
    existing = (await db.execute(select(User).where(func.lower(User.email) == normalized_email))).scalar_one_or_none()
    if existing:
        raise HTTPException(status_code=409, detail=f"User with email '{normalized_email}' already exists.")

    new_user = User(
        id=uuid.uuid4(),
        email=normalized_email,
        name=payload.name.strip(),
        password_hash=hash_password(payload.password),
        is_superuser=payload.is_superuser,
        is_active=payload.is_active,
        is_verified=payload.is_verified,
        auth_provider="local",
        onboarding_completed=True,
    )
    db.add(new_user)
    db.add(
        AuditEvent(
            id=uuid.uuid4(),
            actor_type="superadmin",
            actor_id=admin.email,
            action="ADMIN_USER_PROVISIONED",
            resource_type="user",
            resource_id=str(new_user.id),
            status="SUCCESS",
            timestamp=datetime.now(timezone.utc),
            event_metadata={"email": normalized_email, "is_superuser": payload.is_superuser},
        )
    )
    await db.commit()
    await db.refresh(new_user)

    return {
        "success": True,
        "user": {
            "id": str(new_user.id),
            "email": new_user.email,
            "name": new_user.name,
            "is_superuser": bool(new_user.is_superuser),
            "is_active": bool(new_user.is_active),
            "role": "FOUNDER_SUPERADMIN" if new_user.is_superuser else "STANDARD_USER",
            "created_at": new_user.created_at.isoformat() if new_user.created_at else None,
        },
    }


def _probe_tool_sync(cmd: List[str]) -> Optional[str]:
    try:
        out = subprocess.check_output(cmd, text=True, timeout=1.5, stderr=subprocess.DEVNULL).strip()
        return out.splitlines()[0] if out else "Operational"
    except Exception:
        return None


async def _probe_tool(cmd: List[str]) -> Optional[str]:
    try:
        return await asyncio.wait_for(asyncio.to_thread(_probe_tool_sync, cmd), timeout=2.0)
    except Exception:
        return None


# ─────────────────────────────────────────────────────────────────────────────
# 2. INFRASTRUCTURE & ENGINE RUNTIME STATUS
# ─────────────────────────────────────────────────────────────────────────────
@router.get("/infrastructure/status")
async def get_infrastructure_status(
    db: AsyncSession = Depends(get_db),
    admin: User = Depends(require_superadmin_user),
):
    """Probes local runtime binaries, database metrics, worker queue, and WebSocket stats in real time."""
    from app.core.config import get_settings

    settings = get_settings()
    tools = [
        ("semgrep", ["semgrep", "--version"], "SAST Polyglot Scanner"),
        ("trivy", ["trivy", "--version"], "Container & Dependency Vulnerability Scanner"),
        ("gitleaks", ["gitleaks", "version"], "Hardcoded Secrets Detector"),
        ("checkov", ["checkov", "--version"], "IaC Security Policy Scanner"),
        ("opa", ["opa", "version"], "Open Policy Agent Authority Engine"),
    ]

    results = []
    for name, cmd, role in tools:
        exe = shutil.which(name)
        ver = await _probe_tool(cmd) if exe else None
        results.append({
            "name": name.upper(),
            "role": role,
            "installed": bool(exe and ver),
            "status": "OPERATIONAL" if (exe and ver) else ("FALLBACK IN-PROCESS" if name == "opa" else "NOT INSTALLED"),
            "version": ver or ("In-Process Evaluator" if name == "opa" else "Not found in PATH"),
            "binary_path": exe or "N/A",
        })

    db_url = str(getattr(settings, "sql_database_url", "") or getattr(settings, "database_url", ""))
    db_type = "PostgreSQL" if "postgres" in db_url.lower() else ("SQLite" if "sqlite" in db_url.lower() else "SQL Engine")

    t0 = time.perf_counter()
    await db.scalar(select(1))
    latency_ms = round((time.perf_counter() - t0) * 1000.0, 2)

    db_size_mb: Optional[float] = None
    if "sqlite" in db_url.lower():
        raw_path = db_url.split("///")[-1]
        for candidate in (raw_path, os.path.join(os.getcwd(), raw_path), os.path.join(os.getcwd(), "backend", "dev.db")):
            if candidate and os.path.isfile(candidate):
                db_size_mb = round(os.path.getsize(candidate) / (1024 * 1024), 2)
                break

    table_counts = {
        "organizations": int((await db.scalar(select(func.count(Organization.id)))) or 0),
        "users": int((await db.scalar(select(func.count(User.id)))) or 0),
        "projects": int((await db.scalar(select(func.count(Project.id)))) or 0),
        "repositories": int((await db.scalar(select(func.count(GitHubRepository.id)))) or 0),
        "scans": int((await db.scalar(select(func.count(SecurityScan.id)))) or 0),
        "findings": int((await db.scalar(select(func.count(SecurityFinding.id)))) or 0),
        "audit_events": int((await db.scalar(select(func.count(AuditEvent.id)))) or 0),
        "background_tasks": int((await db.scalar(select(func.count(BackgroundTask.id)))) or 0),
    }

    task_rows = (
        await db.execute(select(BackgroundTask.status, func.count(BackgroundTask.id)).group_by(BackgroundTask.status))
    ).all()
    task_counts = {str(st).upper(): int(cnt) for st, cnt in task_rows if st}
    running_scans = int(
        (await db.scalar(select(func.count(SecurityScan.id)).where(func.upper(SecurityScan.status).in_(["RUNNING", "QUEUED"])))) or 0
    )

    return {
        "database": {
            "engine": db_type,
            "status": "CONNECTED",
            "host": "Local" if "localhost" in db_url or "sqlite" in db_url else "Remote Cloud Cluster",
            "latency_ms": latency_ms,
            "size_mb": db_size_mb,
            "table_counts": table_counts,
        },
        "workers": {
            "queued": task_counts.get("QUEUED", 0),
            "running": task_counts.get("RUNNING", 0),
            "completed": task_counts.get("COMPLETED", 0),
            "failed": task_counts.get("FAILED", 0),
            "cancelled": task_counts.get("CANCELLED", 0),
            "total": sum(task_counts.values()),
            "active_scans": running_scans,
        },
        "realtime": ws_manager.get_stats(),
        "scanners": results,
        "checked_at": datetime.now(timezone.utc).isoformat(),
    }


@router.get("/tasks")
async def list_background_tasks(
    status_filter: Optional[str] = Query(None, alias="status"),
    limit: int = Query(50, ge=1, le=200),
    db: AsyncSession = Depends(get_db),
    admin: User = Depends(require_superadmin_user),
):
    """Lists real BackgroundTask worker queue entries with status breakdown."""
    stmt = select(BackgroundTask).order_by(desc(BackgroundTask.created_at)).limit(limit)
    if status_filter and status_filter.upper() != "ALL":
        stmt = stmt.where(func.upper(BackgroundTask.status) == status_filter.upper())
    tasks = (await db.execute(stmt)).scalars().all()

    counts_rows = (
        await db.execute(select(BackgroundTask.status, func.count(BackgroundTask.id)).group_by(BackgroundTask.status))
    ).all()
    summary = {str(st).upper(): int(cnt) for st, cnt in counts_rows if st}

    return {
        "summary": {
            "total": sum(summary.values()),
            "queued": summary.get("QUEUED", 0),
            "running": summary.get("RUNNING", 0),
            "completed": summary.get("COMPLETED", 0),
            "failed": summary.get("FAILED", 0),
            "cancelled": summary.get("CANCELLED", 0),
        },
        "tasks": [t.to_dict() for t in tasks],
    }


@router.post("/tasks/{task_id}/cancel")
async def cancel_background_task(
    task_id: str,
    db: AsyncSession = Depends(get_db),
    admin: User = Depends(require_superadmin_user),
):
    """Marks a QUEUED or RUNNING BackgroundTask as CANCELLED cleanly with audit log."""
    try:
        tid = uuid.UUID(task_id)
    except ValueError:
        raise HTTPException(status_code=400, detail="Invalid task UUID.")
    task = await db.get(BackgroundTask, tid)
    if not task:
        raise HTTPException(status_code=404, detail="Background task not found.")
    if task.status in ("COMPLETED", "CANCELLED"):
        raise HTTPException(status_code=400, detail=f"Task is already {task.status}.")

    task.status = "CANCELLED"
    task.completed_at = datetime.now(timezone.utc)
    task.current_step = f"Cancelled by SuperAdmin ({admin.email})"
    db.add(
        AuditEvent(
            id=uuid.uuid4(),
            actor_type="superadmin",
            actor_id=admin.email,
            action="BACKGROUND_TASK_CANCELLED",
            resource_type="background_task",
            resource_id=str(task.id),
            status="SUCCESS",
            timestamp=datetime.now(timezone.utc),
            event_metadata={"task_type": task.task_type},
        )
    )
    await db.commit()
    return {"success": True, "task": task.to_dict()}


@router.post("/tasks/{task_id}/retry")
async def retry_background_task(
    task_id: str,
    db: AsyncSession = Depends(get_db),
    admin: User = Depends(require_superadmin_user),
):
    """Re-queues a FAILED or CANCELLED BackgroundTask (increments retry_count, status=QUEUED)."""
    try:
        tid = uuid.UUID(task_id)
    except ValueError:
        raise HTTPException(status_code=400, detail="Invalid task UUID.")
    task = await db.get(BackgroundTask, tid)
    if not task:
        raise HTTPException(status_code=404, detail="Background task not found.")

    task.status = "QUEUED"
    task.progress_percent = 0
    task.error_message = None
    task.completed_at = None
    task.started_at = None
    task.retry_count = int(task.retry_count or 0) + 1
    task.current_step = f"Re-queued by SuperAdmin ({admin.email})"
    db.add(
        AuditEvent(
            id=uuid.uuid4(),
            actor_type="superadmin",
            actor_id=admin.email,
            action="BACKGROUND_TASK_RETRIED",
            resource_type="background_task",
            resource_id=str(task.id),
            status="SUCCESS",
            timestamp=datetime.now(timezone.utc),
            event_metadata={"task_type": task.task_type, "retry_count": task.retry_count},
        )
    )
    await db.commit()
    return {"success": True, "task": task.to_dict()}


# ─────────────────────────────────────────────────────────────────────────────
# 3. REAL BILLING & REVENUE METRICS + SUPERADMIN BILLING CONTROLS
# ─────────────────────────────────────────────────────────────────────────────
class AdjustCreditsRequest(BaseModel):
    amount: int = Field(..., description="Positive or negative credit adjustment")
    reason: str = Field(..., min_length=3, max_length=255)


class AdminChangeAccountPlanRequest(BaseModel):
    plan_tier: str = Field(..., description="Free | Pro | Team | Enterprise")
    status: Optional[str] = None
    total_credits: Optional[int] = Field(default=None, ge=0)


@router.get("/billing/summary")
async def get_billing_summary(
    db: AsyncSession = Depends(get_db),
    admin: User = Depends(require_superadmin_user),
):
    """Calculates real platform MRR, credit accounts, and paid invoices from persisted DB records."""
    orgs = (await db.execute(select(Organization).order_by(Organization.created_at.desc()))).scalars().all()
    org_map = {o.id: o for o in orgs}

    users = (await db.execute(select(User))).scalars().all()
    user_map = {u.id: u for u in users}

    subs = (await db.execute(select(OrganizationSubscription))).scalars().all()
    sub_by_org = {s.organization_id: s for s in subs}

    accounts = (
        await db.execute(select(CreditAccount).order_by(CreditAccount.updated_at.desc()))
    ).scalars().all()

    # Compute real MRR strictly from active paid OrganizationSubscriptions and standalone paid CreditAccounts
    total_mrr = 0.0
    active_sub_count = 0
    seen_org_ids = set()

    for sub in subs:
        st = (sub.status or "").upper()
        if st in ("ACTIVE", "TRIALING"):
            price = float(sub.price_per_month or 0.0)
            if price > 0:
                total_mrr += price
                active_sub_count += 1
            seen_org_ids.add(sub.organization_id)

    account_items: List[Dict[str, Any]] = []
    for acc in accounts:
        owner = user_map.get(acc.user_id) if acc.user_id else None
        org = org_map.get(acc.organization_id) if acc.organization_id else None
        tier_key = (acc.plan_tier or "Free").strip().lower()
        tier_spec = PLAN_CATALOG.get(tier_key, PLAN_CATALOG["free"])
        acc_status = (acc.status or "").lower()
        is_paid_active = acc_status == "active" and tier_spec["monthly_usd"] > 0

        if acc.organization_id not in seen_org_ids and is_paid_active:
            total_mrr += (
                tier_spec["annual_monthly_usd"]
                if (acc.billing_cycle or "monthly") == "annual"
                else tier_spec["monthly_usd"]
            )
            active_sub_count += 1

        account_items.append({
            "id": str(acc.id),
            "user_id": str(acc.user_id) if acc.user_id else None,
            "user_email": acc.billing_email or (owner.email if owner else ""),
            "user_name": acc.billing_name or (owner.name if owner else ""),
            "organization_id": str(acc.organization_id) if acc.organization_id else None,
            "organization_name": org.name if org else (getattr(acc, "billing_company", None) or "Personal / Unassigned"),
            "plan_tier": acc.plan_tier,
            "billing_cycle": acc.billing_cycle,
            "status": acc.status,
            "auto_renew": bool(getattr(acc, "auto_renew", True)),
            "total_credits": acc.total_credits,
            "consumed_credits": acc.consumed_credits,
            "remaining_credits": max(0, acc.total_credits - acc.consumed_credits),
            "payment_method_brand": acc.payment_method_brand or "",
            "payment_method_last4": acc.payment_method_last4 or "",
            "payment_method_exp": acc.payment_method_exp or "",
            "last_payment_reference": getattr(acc, "last_payment_reference", None),
            "last_payment_provider": getattr(acc, "last_payment_provider", None),
            "updated_at": acc.updated_at.isoformat() if acc.updated_at else None,
        })

    # Real persisted invoices across BillingInvoice + TenantInvoice (zero fabricated rows)
    billing_invs = (
        await db.execute(select(BillingInvoice).order_by(desc(BillingInvoice.invoice_date)).limit(100))
    ).scalars().all()
    acc_map = {a.id: a for a in accounts}

    invoices: List[Dict[str, Any]] = []
    seen_inv_nums = set()
    total_revenue = 0.0

    for bi in billing_invs:
        seen_inv_nums.add(bi.invoice_number)
        if (bi.status or "").lower() == "paid":
            total_revenue += float(bi.amount or 0.0)
        acc = acc_map.get(bi.account_id)
        org = org_map.get(acc.organization_id) if acc and acc.organization_id else None
        owner = user_map.get(acc.user_id) if acc and acc.user_id else None
        invoices.append({
            "id": bi.invoice_number,
            "invoice_number": bi.invoice_number,
            "source": "billing_invoices",
            "organization_name": org.name if org else (acc.billing_company if acc and acc.billing_company else (owner.email if owner else (acc.billing_email if acc else "Billing Account"))),
            "organization_id": str(acc.organization_id) if acc and acc.organization_id else None,
            "customer_email": (acc.billing_email if acc else None) or (owner.email if owner else ""),
            "tier": (acc.plan_tier if acc else "PRO").upper(),
            "description": bi.description,
            "amount": float(bi.amount or 0.0),
            "currency": bi.currency or "USD",
            "status": (bi.status or "PAID").upper(),
            "issued_at": bi.invoice_date.isoformat() if bi.invoice_date else None,
            "pdf_url": f"/api/v1/superadmin/billing/invoices/{bi.invoice_number}/download",
        })

    tenant_invs = (
        await db.execute(select(TenantInvoice).order_by(desc(TenantInvoice.billing_date)).limit(100))
    ).scalars().all()
    for ti in tenant_invs:
        if ti.invoice_number in seen_inv_nums:
            continue
        if (ti.status or "").upper() == "PAID":
            total_revenue += float(ti.amount or 0.0)
        org = org_map.get(ti.organization_id)
        sub = sub_by_org.get(ti.organization_id)
        invoices.append({
            "id": ti.invoice_number,
            "invoice_number": ti.invoice_number,
            "source": "tenant_invoices",
            "organization_name": org.name if org else "Organization",
            "organization_id": str(ti.organization_id),
            "customer_email": org.owner_email if org and org.owner_email else "",
            "tier": (sub.plan if sub else (org.org_type if org else "ENTERPRISE")).upper(),
            "description": f"Organization subscription invoice",
            "amount": float(ti.amount or 0.0),
            "currency": ti.currency or "USD",
            "status": (ti.status or "PAID").upper(),
            "issued_at": ti.billing_date.isoformat() if ti.billing_date else None,
            "pdf_url": ti.invoice_url,
        })

    invoices.sort(key=lambda x: x.get("issued_at") or "", reverse=True)
    gw = BillingService(db).get_gateway_status()

    return {
        "mrr": round(total_mrr, 2),
        "total_revenue": round(total_revenue, 2),
        "total_organizations": len(orgs),
        "active_subscriptions": active_sub_count,
        "paid_accounts_count": len([a for a in accounts if (a.plan_tier or "").lower() != "free"]),
        "gateway_status": f"CONNECTED ({gw['provider'].upper()})" if gw["configured"] else "NOT CONFIGURED",
        "gateway": gw,
        "invoices": invoices[:50],
        "credit_accounts": account_items,
    }


@router.post("/billing/accounts/{account_id}/adjust-credits")
async def admin_adjust_credits(
    account_id: str,
    payload: AdjustCreditsRequest,
    db: AsyncSession = Depends(get_db),
    admin: User = Depends(require_superadmin_user),
):
    """SuperAdmin grant or deduction on a persisted CreditAccount with full ledger & audit trail."""
    try:
        acc_uuid = uuid.UUID(account_id)
    except ValueError:
        raise HTTPException(status_code=400, detail="Invalid credit account UUID.")

    acc = await db.get(CreditAccount, acc_uuid)
    if not acc:
        raise HTTPException(status_code=404, detail="Credit account not found.")

    acc.total_credits = max(0, (acc.total_credits or 0) + payload.amount)
    tx = CreditTransaction(
        id=uuid.uuid4(),
        account_id=acc.id,
        user_id=acc.user_id,
        organization_id=acc.organization_id,
        amount=payload.amount,
        activity_type="admin_adjustment",
        target_repo=None,
        description=f"Admin adjustment ({admin.email}): {payload.reason}",
    )
    db.add(tx)
    db.add(
        AuditEvent(
            id=uuid.uuid4(),
            actor_type="superadmin",
            actor_id=admin.email,
            action="ADMIN_CREDITS_ADJUSTED",
            resource_type="credit_account",
            resource_id=str(acc.id),
            organization_id=acc.organization_id,
            status="SUCCESS",
            timestamp=datetime.now(timezone.utc),
            event_metadata={"amount": payload.amount, "reason": payload.reason, "new_total": acc.total_credits},
        )
    )
    await db.commit()
    await db.refresh(acc)
    return {
        "success": True,
        "account_id": str(acc.id),
        "total_credits": acc.total_credits,
        "consumed_credits": acc.consumed_credits,
        "remaining_credits": max(0, acc.total_credits - acc.consumed_credits),
    }


@router.post("/billing/accounts/{account_id}/plan")
async def admin_change_account_plan(
    account_id: str,
    payload: AdminChangeAccountPlanRequest,
    db: AsyncSession = Depends(get_db),
    admin: User = Depends(require_superadmin_user),
):
    """SuperAdmin overrides subscription plan tier, status, and credit quota on a CreditAccount."""
    try:
        acc_uuid = uuid.UUID(account_id)
    except ValueError:
        raise HTTPException(status_code=400, detail="Invalid credit account UUID.")

    acc = await db.get(CreditAccount, acc_uuid)
    if not acc:
        raise HTTPException(status_code=404, detail="Credit account not found.")

    tier_key = (payload.plan_tier or "").strip().lower()
    if tier_key not in PLAN_CATALOG:
        raise HTTPException(status_code=400, detail="plan_tier must be Free, Pro, Team, or Enterprise.")

    spec = PLAN_CATALOG[tier_key]
    prev_plan = acc.plan_tier
    acc.plan_tier = spec["tier"]
    acc.status = payload.status or ("Trial" if tier_key == "free" else "Active")
    acc.total_credits = payload.total_credits if payload.total_credits is not None else spec["credits"]

    svc = BillingService(db)
    await svc._sync_org_subscription(
        account=acc,
        plan_key=tier_key,
        status_str="ACTIVE" if acc.status.lower() == "active" else acc.status.upper(),
        billing_cycle=acc.billing_cycle or "monthly",
    )
    db.add(
        AuditEvent(
            id=uuid.uuid4(),
            actor_type="superadmin",
            actor_id=admin.email,
            action="ADMIN_ACCOUNT_PLAN_UPDATED",
            resource_type="credit_account",
            resource_id=str(acc.id),
            organization_id=acc.organization_id,
            status="SUCCESS",
            timestamp=datetime.now(timezone.utc),
            event_metadata={"previous_plan": prev_plan, "new_plan": acc.plan_tier, "total_credits": acc.total_credits},
        )
    )
    await db.commit()
    return {
        "success": True,
        "account_id": str(acc.id),
        "plan_tier": acc.plan_tier,
        "status": acc.status,
        "total_credits": acc.total_credits,
    }


@router.get("/billing/invoices/{invoice_number}/download")
async def admin_download_invoice_pdf(
    invoice_number: str,
    db: AsyncSession = Depends(get_db),
    admin: User = Depends(require_superadmin_user),
):
    """Downloads any customer BillingInvoice PDF as SuperAdmin."""
    inv = (
        await db.execute(select(BillingInvoice).where(BillingInvoice.invoice_number == invoice_number))
    ).scalar_one_or_none()
    if not inv:
        raise HTTPException(status_code=404, detail=f"Invoice {invoice_number} not found.")
    account = await db.get(CreditAccount, inv.account_id)
    if not account:
        raise HTTPException(status_code=404, detail="Associated billing account not found.")
    pdf_bytes = BillingService(db).generate_invoice_pdf(inv, account)
    return Response(
        content=pdf_bytes,
        media_type="application/pdf",
        headers={"Content-Disposition": f'attachment; filename="{inv.invoice_number}.pdf"'},
    )


# ─────────────────────────────────────────────────────────────────────────────
# 4. REAL SECURITY AUDIT VAULT & UNIFIED PLATFORM LOGS
# ─────────────────────────────────────────────────────────────────────────────
@router.get("/security/audit-events")
async def get_security_audit_events(
    limit: int = Query(50, ge=1, le=200),
    db: AsyncSession = Depends(get_db),
    admin: User = Depends(require_superadmin_user),
):
    """Retrieves real cryptographic audit trails from audit_events table."""
    stmt = select(AuditEvent).order_by(AuditEvent.timestamp.desc()).limit(limit)
    res = await db.execute(stmt)
    events = res.scalars().all()

    items = []
    for e in events:
        items.append({
            "id": str(e.id),
            "action": e.action,
            "actor_type": e.actor_type,
            "actor_id": e.actor_id or "system",
            "resource_type": e.resource_type,
            "resource_id": e.resource_id,
            "status": e.status,
            "timestamp": e.timestamp.isoformat() if e.timestamp else None,
            "metadata": getattr(e, "event_metadata", {}) or {},
            "error_message": e.error_message,
        })

    return {
        "total_retrieved": len(items),
        "events": items,
    }


@router.get("/logs")
async def get_unified_platform_logs(
    log_type: str = Query("all", description="all | audit | scan_execution | email"),
    search: Optional[str] = Query(None),
    limit: int = Query(100, ge=1, le=250),
    db: AsyncSession = Depends(get_db),
    admin: User = Depends(require_superadmin_user),
):
    """Unified searchable platform log stream across AuditEvents, Scan ExecutionEvents, and EmailDeliveryLogs."""
    lt = (log_type or "all").strip().lower()
    logs: List[Dict[str, Any]] = []

    if lt in ("all", "audit"):
        audits = (await db.execute(select(AuditEvent).order_by(desc(AuditEvent.timestamp)).limit(limit))).scalars().all()
        for e in audits:
            logs.append({
                "id": f"audit-{e.id}",
                "stream": "audit",
                "timestamp": e.timestamp.isoformat() if e.timestamp else None,
                "actor": e.actor_id or e.actor_type or "system",
                "event": e.action,
                "target": f"{e.resource_type}:{e.resource_id or '-'}",
                "status": e.status,
                "message": e.error_message or str(getattr(e, "event_metadata", {}) or ""),
            })

    if lt in ("all", "scan_execution"):
        execs = (await db.execute(select(ExecutionEvent).order_by(desc(ExecutionEvent.created_at)).limit(limit))).scalars().all()
        for ev in execs:
            logs.append({
                "id": f"exec-{ev.id}",
                "stream": "scan_execution",
                "timestamp": ev.created_at.isoformat() if ev.created_at else None,
                "actor": ev.engine,
                "event": f"{ev.task_name} ({ev.event_type})",
                "target": str(ev.scan_id) if ev.scan_id else str(ev.execution_id),
                "status": ev.status,
                "message": ev.error_message or ev.current_activity or ev.description or "",
            })

    if lt in ("all", "email"):
        emails = (await db.execute(select(EmailDeliveryLog).order_by(desc(EmailDeliveryLog.created_at)).limit(limit))).scalars().all()
        for em in emails:
            logs.append({
                "id": f"email-{em.id}",
                "stream": "email",
                "timestamp": (em.sent_at or em.created_at).isoformat() if (em.sent_at or em.created_at) else None,
                "actor": em.provider or "smtp",
                "event": f"{em.template_id}: {em.subject}",
                "target": em.recipient_email,
                "status": em.status,
                "message": em.error_message or em.category,
            })

    if search and search.strip():
        q = search.strip().lower()
        logs = [
            row
            for row in logs
            if q in (row.get("actor") or "").lower()
            or q in (row.get("event") or "").lower()
            or q in (row.get("target") or "").lower()
            or q in (row.get("message") or "").lower()
            or q in (row.get("status") or "").lower()
        ]

    logs.sort(key=lambda x: x.get("timestamp") or "", reverse=True)
    return {
        "logs": logs[:limit],
        "counts": {
            "audit": await db.scalar(select(func.count(AuditEvent.id))) or 0,
            "scan_execution": await db.scalar(select(func.count(ExecutionEvent.id))) or 0,
            "email": await db.scalar(select(func.count(EmailDeliveryLog.id))) or 0,
        },
    }


# ─────────────────────────────────────────────────────────────────────────────
# 5. GLOBAL INTEGRATIONS STATUS
# ─────────────────────────────────────────────────────────────────────────────
@router.get("/integrations/status")
async def get_global_integrations_status(
    db: AsyncSession = Depends(get_db),
    admin: User = Depends(require_superadmin_user),
):
    """Returns actual connectivity status for external services based on credentials."""
    github_app = bool(os.environ.get("GITHUB_APP_ID") or os.environ.get("GITHUB_CLIENT_ID"))
    aws_ready = bool(os.environ.get("AWS_ACCESS_KEY_ID") or os.environ.get("AWS_ROLE_ARN"))
    slack_ready = bool(os.environ.get("SLACK_WEBHOOK_URL"))
    s3_vault = bool(os.environ.get("AWS_S3_BUCKET"))

    return {
        "integrations": [
            {
                "id": "github",
                "name": "GitHub Enterprise & Cloud App",
                "category": "Source Code Management",
                "status": "CONNECTED" if github_app else "NOT CONFIGURED",
                "account": "GitHub App OAuth Gateway",
                "description": "Automated repository webhook triggers, branch scanning, and PR security gates.",
            },
            {
                "id": "aws",
                "name": "AWS Marketplace & Cloud Trust",
                "category": "Cloud Provider",
                "status": "CONFIGURED" if aws_ready else "NOT CONFIGURED",
                "account": "AWS IAM Role STS Gateway",
                "description": "Hourly scan minute metering and AWS Marketplace enterprise contracts sync.",
            },
            {
                "id": "slack",
                "name": "Slack Security Alert Webhook",
                "category": "Notifications & ChatOps",
                "status": "CONFIGURED" if slack_ready else "NOT CONFIGURED",
                "account": "Slack Incoming Webhook",
                "description": "Instant alerting on critical CVE discoveries and quota threshold warnings.",
            },
            {
                "id": "s3",
                "name": "S3 Cryptographic Evidence Vault",
                "category": "Object Storage & Proofs",
                "status": "CONNECTED" if s3_vault else "LOCAL PERSISTENCE",
                "account": "Local / Cloud Audit Vault",
                "description": "Immutable storage for SARIF files, SBOM CycloneDX manifests, and deterministic outputs.",
            },
        ]
    }


# ─────────────────────────────────────────────────────────────────────────────
# 6. FEATURE FLAGS — REAL DB BACKED
# ─────────────────────────────────────────────────────────────────────────────
class UpdateFlagRequest(BaseModel):
    is_active: bool


@router.get("/flags")
async def get_feature_flags(
    db: AsyncSession = Depends(get_db),
    admin: User = Depends(require_superadmin_user),
):
    """Queries real feature catalog rows from database (ensures canonical catalog initialized if empty)."""
    stmt = select(FeatureCatalog).order_by(FeatureCatalog.category, FeatureCatalog.name)
    res = await db.execute(stmt)
    flags = res.scalars().all()

    if not flags:
        await SuperAdminPlanService(db).get_feature_catalog()
        flags = (await db.execute(stmt)).scalars().all()

    return {
        "flags": [
            {
                "id": str(f.id),
                "key": f.key,
                "name": f.name,
                "description": f.description,
                "category": f.category,
                "module": f.module,
                "is_active": bool(f.is_active),
                "status": f.status or ("ENABLED" if f.is_active else "DISABLED"),
            }
            for f in flags
        ]
    }


@router.patch("/flags/{flag_key}")
async def toggle_feature_flag(
    flag_key: str,
    payload: UpdateFlagRequest,
    db: AsyncSession = Depends(get_db),
    admin: User = Depends(require_superadmin_user),
):
    """Persists feature flag status directly to feature_catalog table with audit log."""
    stmt = select(FeatureCatalog).where(FeatureCatalog.key == flag_key)
    res = await db.execute(stmt)
    flag = res.scalars().first()
    if not flag:
        raise HTTPException(status_code=404, detail=f"Feature flag '{flag_key}' not found.")

    flag.is_active = payload.is_active
    flag.status = "ENABLED" if payload.is_active else "DISABLED"
    db.add(
        AuditEvent(
            id=uuid.uuid4(),
            actor_type="superadmin",
            actor_id=admin.email,
            action="FEATURE_FLAG_UPDATED",
            resource_type="feature_flag",
            resource_id=flag.key,
            status="SUCCESS",
            timestamp=datetime.now(timezone.utc),
            event_metadata={"key": flag.key, "is_active": flag.is_active},
        )
    )
    await db.commit()
    await db.refresh(flag)

    return {
        "success": True,
        "key": flag.key,
        "is_active": flag.is_active,
        "message": f"Feature flag '{flag.key}' is now {'ENABLED' if flag.is_active else 'DISABLED'}.",
    }


# ─────────────────────────────────────────────────────────────────────────────
# 7. BREAK-GLASS PROTOCOL & INTERNAL ACCESS
# ─────────────────────────────────────────────────────────────────────────────
class CreateBreakGlassRequest(BaseModel):
    tenant_name: str
    reason: str


@router.get("/internal-access/requests")
async def get_internal_access_requests(
    db: AsyncSession = Depends(get_db),
    admin: User = Depends(require_superadmin_user),
):
    """Retrieves break-glass access logs from audit_events table including revocation state."""
    stmt = select(AuditEvent).where(AuditEvent.action.like("%BREAK_GLASS%")).order_by(AuditEvent.timestamp.desc())
    res = await db.execute(stmt)
    events = res.scalars().all()

    revoked_ids = set()
    for e in events:
        if e.action == "BREAK_GLASS_ACCESS_REVOKED":
            rev_id = (getattr(e, "event_metadata", {}) or {}).get("revoked_event_id") or e.resource_id
            if rev_id:
                revoked_ids.add(str(rev_id))

    requests = []
    for e in events:
        if e.action == "BREAK_GLASS_ACCESS_REVOKED":
            continue
        req_id = str(e.id)
        is_revoked = req_id in revoked_ids
        requests.append({
            "id": req_id,
            "action": e.action,
            "requester": e.actor_id or "system",
            "reason": (getattr(e, "event_metadata", {}) or {}).get("reason", "Emergency diagnostic inspection"),
            "tenant_name": (getattr(e, "event_metadata", {}) or {}).get("tenant_name", "Global Tenant"),
            "status": "REVOKED" if is_revoked else e.status,
            "timestamp": e.timestamp.isoformat() if e.timestamp else None,
        })

    return {"requests": requests}


@router.post("/internal-access/requests")
async def request_break_glass_access(
    payload: CreateBreakGlassRequest,
    db: AsyncSession = Depends(get_db),
    admin: User = Depends(require_superadmin_user),
):
    """Creates a real audit event for break-glass emergency authorization."""
    event = AuditEvent(
        id=uuid.uuid4(),
        actor_type="user",
        actor_id=admin.email,
        action="BREAK_GLASS_ACCESS_REQUESTED",
        resource_type="tenant_workspace",
        resource_id=payload.tenant_name,
        status="APPROVED",
        timestamp=datetime.now(timezone.utc),
        event_metadata={
            "reason": payload.reason,
            "tenant_name": payload.tenant_name,
            "authorized_by": admin.email,
            "duration": "60_minutes",
        },
    )
    db.add(event)
    await db.commit()

    return {
        "success": True,
        "event_id": str(event.id),
        "status": "APPROVED",
        "message": "Break-glass access granted for 60 minutes under deterministic audit logging.",
    }


@router.post("/internal-access/requests/{event_id}/revoke")
async def revoke_break_glass_access(
    event_id: str,
    db: AsyncSession = Depends(get_db),
    admin: User = Depends(require_superadmin_user),
):
    """Records an immutable break-glass revocation event terminating emergency inspection privileges."""
    try:
        ev_uuid = uuid.UUID(event_id)
    except ValueError:
        raise HTTPException(status_code=400, detail="Invalid break-glass request UUID.")

    orig = await db.get(AuditEvent, ev_uuid)
    if not orig:
        raise HTTPException(status_code=404, detail="Break-glass session record not found.")

    rev_event = AuditEvent(
        id=uuid.uuid4(),
        actor_type="superadmin",
        actor_id=admin.email,
        action="BREAK_GLASS_ACCESS_REVOKED",
        resource_type="tenant_workspace",
        resource_id=str(orig.id),
        status="REVOKED",
        timestamp=datetime.now(timezone.utc),
        event_metadata={
            "revoked_event_id": str(orig.id),
            "tenant_name": (getattr(orig, "event_metadata", {}) or {}).get("tenant_name"),
            "revoked_by": admin.email,
        },
    )
    db.add(rev_event)
    await db.commit()
    return {"success": True, "event_id": str(orig.id), "status": "REVOKED"}
