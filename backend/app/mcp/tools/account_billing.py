"""
Kavach MCP Credits, Usage & Billing Management Tools.

Implements:
- credits_overview: remaining credits, total credits, consumed credits, monthly limits, current plan, upgrade options, checkout portal URL
- credits_usage: product-by-product breakdown, last 30 days history, deterministic scan cost lookup, credit optimization analysis
- billing_invoices: real persisted BillingInvoice list & invoice PDF links
- credits_configure_alert: configure monthly credit alert threshold (%) persisted in QuotaAlertRule

Strict Real-Data Policy (AGENTS.md):
- Credit balances, invoices, transactions, and scan costs come ONLY from BillingService & SQL tables.
- AI NEVER estimates or invents credit balances.
"""

from __future__ import annotations

import uuid
from collections import defaultdict
from datetime import datetime, timedelta, timezone
from typing import Any, Dict, List, Optional

from sqlalchemy import desc, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.mcp.schemas import MCPContext, ToolExecutionResult
from app.mcp.tools.context_helper import _extract_token_uuid
from app.models.quota_seat_trial import QuotaAlertRule
from app.models.scan import SecurityScan
from app.models.user import User
from app.services.audit_service import AuditService
from app.services.billing_service import PLAN_CATALOG, BillingService
from app.services.workspace_resolver import get_user_org_and_workspace_scope


# Authoritative scan credit schedule (matches BillingService.deduct_scan_credits)
SCAN_CREDIT_COSTS: Dict[str, Dict[str, Any]] = {
    "code_security": {"credits": 10, "description": "Full repository SAST + Code Security scan"},
    "sast": {"credits": 10, "description": "Semgrep SAST static analysis scan"},
    "secrets": {"credits": 5, "description": "Gitleaks secrets & credential exposure scan"},
    "dependencies": {"credits": 3, "description": "OSV / Trivy SCA dependency vulnerability scan"},
    "sca": {"credits": 3, "description": "Software Composition Analysis + SBOM lookup"},
    "iac": {"credits": 5, "description": "Terraform / Kubernetes / Dockerfile Checkov IaC scan"},
    "container": {"credits": 5, "description": "Trivy container image vulnerability scan"},
    "cloud_audit": {"credits": 10, "description": "AWS / Azure / GCP posture & IAM audit"},
    "dast": {"credits": 15, "description": "Dynamic Application & API fuzzing assessment"},
    "ai_security": {"credits": 10, "description": "Model artifact, RAG & prompt injection security assessment"},
    "full_audit": {"credits": 25, "description": "Multi-product repository + SCA + Secrets + IaC audit bundle"},
}


async def _resolve_billing_user_org(
    context: MCPContext, db: AsyncSession
) -> tuple[Optional[User], Optional[uuid.UUID]]:
    user = await db.get(User, context.identity.agent_id)
    if not user:
        return None, None
    scoped_org_id = _extract_token_uuid(context.metadata, "org_id")
    org_map, _, _ = await get_user_org_and_workspace_scope(user, db, scoped_org_id=scoped_org_id)
    org = next(iter(org_map.values()), None)
    return user, (org.id if org else None)


async def execute_credits_overview(
    context: MCPContext,
    arguments: Dict[str, Any],
    db: AsyncSession,
) -> ToolExecutionResult:
    """Returns authoritative credit balance, monthly limits, current plan, upgrade options, and billing links."""
    user, org_id = await _resolve_billing_user_org(context, db)
    if not user:
        return ToolExecutionResult(status="DENIED", message="Authenticated user not found.", error_code="MCP_AUTH_FAILED")

    billing = BillingService(db)
    overview = await billing.get_overview(user=user, org_id=org_id)

    alert_rules = (
        await db.execute(
            select(QuotaAlertRule)
            .where(QuotaAlertRule.quota_type.ilike("%credit%"))
            .order_by(desc(QuotaAlertRule.created_at))
        )
    ).scalars().all()

    base_url = str(context.metadata.get("base_url") or "").rstrip("/")
    billing_url = f"{base_url}/settings/billing" if base_url else "/settings/billing"

    return ToolExecutionResult(
        status="SUCCESS",
        data={
            "account_id": overview["account_id"],
            "plan_tier": overview["plan_tier"],
            "subscription_status": overview["status"],
            "billing_cycle": overview["billing_cycle"],
            "current_price_usd": overview["current_price_usd"],
            "total_credits": overview["total_credits"],
            "consumed_credits": overview["consumed_credits"],
            "remaining_credits": overview["remaining_credits"],
            "usage_percent": overview["usage_percent"],
            "monthly_limit": overview["total_credits"],
            "days_until_reset": overview["days_until_reset"],
            "cycle_start": overview["cycle_start"],
            "cycle_end": overview["cycle_end"],
            "auto_renew": overview["auto_renew"],
            "usage_alerts": [r.to_dict() for r in alert_rules],
            "upgrade_options": [
                {
                    "plan_key": k,
                    "tier": v["tier"],
                    "credits_per_month": v["credits"],
                    "monthly_usd": v["monthly_usd"],
                    "annual_total_usd": v["annual_total_usd"],
                    "max_seats": v["max_seats"],
                    "max_repositories": v["max_repositories"],
                }
                for k, v in PLAN_CATALOG.items()
            ],
            "payment_gateway": overview["payment_gateway"],
            "add_credits_and_upgrade_url": billing_url,
        },
        message=(
            f"Plan: {overview['plan_tier']} · Remaining credits: {overview['remaining_credits']} / "
            f"{overview['total_credits']} ({overview['consumed_credits']} consumed, {overview['usage_percent']}% used)."
        ),
        result_reference=overview["account_id"],
    )


async def execute_credits_usage(
    context: MCPContext,
    arguments: Dict[str, Any],
    db: AsyncSession,
) -> ToolExecutionResult:
    """Returns database-backed credit consumption by product, 30-day usage history, scan costs, and duplicate-scan optimization."""
    user, org_id = await _resolve_billing_user_org(context, db)
    if not user:
        return ToolExecutionResult(status="DENIED", message="Authenticated user not found.", error_code="MCP_AUTH_FAILED")

    scan_type = str(arguments.get("scan_type") or "").strip().lower()
    if scan_type:
        cost_spec = SCAN_CREDIT_COSTS.get(scan_type)
        if not cost_spec:
            return ToolExecutionResult(
                status="INVALID_INPUT",
                data={"supported_scan_types": SCAN_CREDIT_COSTS},
                message=f"Unknown scan_type '{scan_type}'. Supported types: {list(SCAN_CREDIT_COSTS.keys())}.",
                error_code="MCP_INVALID_INPUT",
            )
        overview = await BillingService(db).get_overview(user=user, org_id=org_id)
        return ToolExecutionResult(
            status="SUCCESS",
            data={
                "scan_type": scan_type,
                "credit_cost": cost_spec["credits"],
                "description": cost_spec["description"],
                "remaining_credits": overview["remaining_credits"],
                "can_afford": overview["remaining_credits"] >= cost_spec["credits"],
            },
            message=f"'{scan_type}' scan consumes {cost_spec['credits']} credit(s). Remaining: {overview['remaining_credits']}.",
        )

    days = max(1, min(int(arguments.get("days") or 30), 90))
    billing = BillingService(db)
    overview = await billing.get_overview(user=user, org_id=org_id)
    transactions = await billing.get_transactions(user=user, org_id=org_id, limit=200)

    cutoff = datetime.now(timezone.utc) - timedelta(days=days)
    recent_txs: List[Dict[str, Any]] = []
    by_product: Dict[str, int] = defaultdict(int)
    by_repo: Dict[str, int] = defaultdict(int)
    duplicate_candidates: List[Dict[str, Any]] = []
    seen_day_target: Dict[tuple, int] = defaultdict(int)

    for tx in transactions:
        created_iso = tx.get("created_at")
        if created_iso:
            try:
                dt = datetime.fromisoformat(created_iso.replace("Z", "+00:00"))
                if dt.tzinfo is None:
                    dt = dt.replace(tzinfo=timezone.utc)
                if dt < cutoff:
                    continue
                day_key = dt.strftime("%Y-%m-%d")
            except Exception:
                day_key = "unknown"
        else:
            day_key = "unknown"
        recent_txs.append(tx)
        amt = int(tx.get("amount") or 0)
        if amt < 0:
            act = str(tx.get("activity_type") or "other")
            repo = str(tx.get("target_repo") or "workspace")
            by_product[act] += abs(amt)
            by_repo[repo] += abs(amt)
            seen_day_target[(day_key, act, repo)] += 1

    for (day_k, act, repo), cnt in seen_day_target.items():
        if cnt > 1:
            duplicate_candidates.append({
                "date": day_k,
                "activity_type": act,
                "target": repo,
                "runs_same_day": cnt,
                "recommendation": f"Use `security_check` cache or schedule daily instead of running {cnt}x per day.",
            })

    return ToolExecutionResult(
        status="SUCCESS",
        data={
            "window_days": days,
            "remaining_credits": overview["remaining_credits"],
            "consumed_credits": overview["consumed_credits"],
            "total_credits": overview["total_credits"],
            "usage_by_product": overview["usage_by_product"],
            "usage_by_activity": dict(by_product),
            "usage_by_repository": dict(by_repo),
            "scan_cost_schedule": SCAN_CREDIT_COSTS,
            "transactions": recent_txs[:50],
            "optimization_opportunities": duplicate_candidates,
        },
        message=f"Retrieved {len(recent_txs)} credit ledger entry(ies) over last {days} day(s).",
    )


async def execute_billing_invoices(
    context: MCPContext,
    arguments: Dict[str, Any],
    db: AsyncSession,
) -> ToolExecutionResult:
    """Lists all real billing invoices persisted for the user/organization."""
    user, org_id = await _resolve_billing_user_org(context, db)
    if not user:
        return ToolExecutionResult(status="DENIED", message="Authenticated user not found.", error_code="MCP_AUTH_FAILED")

    invoices = await BillingService(db).get_invoices(user=user, org_id=org_id)
    base_url = str(context.metadata.get("base_url") or "").rstrip("/")
    for inv in invoices:
        rel = inv.get("pdf_url") or ""
        if rel and base_url and rel.startswith("/"):
            inv["download_url"] = f"{base_url}{rel}"

    return ToolExecutionResult(
        status="SUCCESS",
        data={"total_invoices": len(invoices), "invoices": invoices},
        message=f"Retrieved {len(invoices)} billing invoice(s) from database.",
    )


async def execute_credits_configure_alert(
    context: MCPContext,
    arguments: Dict[str, Any],
    db: AsyncSession,
) -> ToolExecutionResult:
    """Configures a real database-persisted credit consumption alert threshold (e.g., alert when 20% left / 80% used)."""
    user, org_id = await _resolve_billing_user_org(context, db)
    if not user:
        return ToolExecutionResult(status="DENIED", message="Authenticated user not found.", error_code="MCP_AUTH_FAILED")

    raw_pct = arguments.get("threshold_percent")
    remaining_pct = arguments.get("remaining_percent")
    if remaining_pct is not None and raw_pct is None:
        threshold_pct = max(1, min(99, 100 - int(remaining_pct)))
        rule_note = f"Alert when <= {int(remaining_pct)}% credits remaining ({threshold_pct}% consumed)"
    elif raw_pct is not None:
        threshold_pct = max(1, min(100, int(raw_pct)))
        rule_note = f"Alert at {threshold_pct}% credit usage threshold"
    else:
        return ToolExecutionResult(
            status="INVALID_INPUT",
            message="Provide `threshold_percent` (1-100 consumed) or `remaining_percent` (e.g., 20).",
            error_code="MCP_INVALID_INPUT",
        )

    channels = str(arguments.get("channels") or "Email, Slack").strip()[:255]
    existing = (
        await db.execute(
            select(QuotaAlertRule).where(QuotaAlertRule.quota_type == "Monthly Credits").limit(1)
        )
    ).scalar_one_or_none()

    if existing:
        existing.threshold_percent = threshold_pct
        existing.channels = channels
        existing.status = "Active"
        existing.rule_name = rule_note
        rule = existing
    else:
        rule = QuotaAlertRule(
            id=uuid.uuid4(),
            rule_name=rule_note,
            quota_type="Monthly Credits",
            threshold_percent=threshold_pct,
            channels=channels,
            status="Active",
        )
        db.add(rule)

    await AuditService(db).log_event(
        action="CREDIT_ALERT_CONFIGURED",
        resource_type="quota_alert_rule",
        actor_type="user",
        actor_id=str(user.id),
        resource_id=str(rule.id),
        organization_id=org_id,
        status="SUCCESS",
        metadata={"threshold_percent": threshold_pct, "channels": channels},
    )
    await db.commit()
    return ToolExecutionResult(
        status="SUCCESS",
        data=rule.to_dict(),
        message=f"Configured credit usage alert: {rule_note} via {channels}.",
        result_reference=str(rule.id),
    )

