import uuid
from datetime import datetime, timedelta, timezone
from typing import Any, Dict, List, Optional, Tuple
from sqlalchemy import desc, func, select, or_
from sqlalchemy.ext.asyncio import AsyncSession

from app.models.audit_event import AuditEvent
from app.models.invitation import Invitation, OrganizationMember
from app.models.organization import Organization, OrganizationSubscription, Workspace
from app.models.plan import SubscriptionPlan
from app.models.project import Project
from app.models.github import GitHubRepository
from app.models.scan import SecurityScan
from app.models.tenant_plan import TenantLimitOverride, TenantPlanAuditEvent
from app.models.quota_seat_trial import (
    QuotaPolicy,
    QuotaAlertRule,
    QuotaAlertEvent,
    SeatPolicy,
    SeatLimitOverride,
    OrganizationTrial,
    TrialEvent,
)


PLAN_LIMIT_DEFAULTS: Dict[str, Dict[str, Any]] = {
    "starter": {"label": "Starter", "repos": 5, "scan_mins": 2000, "concurrent_scans": 3, "api_calls": 100000, "storage_gb": 50, "seats": 5, "dev_seats": 5, "sec_seats": 2, "auditor_seats": 1},
    "free": {"label": "Starter", "repos": 5, "scan_mins": 2000, "concurrent_scans": 3, "api_calls": 100000, "storage_gb": 50, "seats": 5, "dev_seats": 5, "sec_seats": 2, "auditor_seats": 1},
    "free_tier": {"label": "Starter", "repos": 5, "scan_mins": 2000, "concurrent_scans": 3, "api_calls": 100000, "storage_gb": 50, "seats": 5, "dev_seats": 5, "sec_seats": 2, "auditor_seats": 1},
    "pro": {"label": "Pro", "repos": 25, "scan_mins": 10000, "concurrent_scans": 5, "api_calls": 500000, "storage_gb": 100, "seats": 25, "dev_seats": 15, "sec_seats": 5, "auditor_seats": 3},
    "pro_trial": {"label": "Pro", "repos": 25, "scan_mins": 10000, "concurrent_scans": 5, "api_calls": 500000, "storage_gb": 100, "seats": 25, "dev_seats": 15, "sec_seats": 5, "auditor_seats": 3},
    "team": {"label": "Pro", "repos": 25, "scan_mins": 25000, "concurrent_scans": 10, "api_calls": 1000000, "storage_gb": 200, "seats": 50, "dev_seats": 35, "sec_seats": 10, "auditor_seats": 5},
    "enterprise": {"label": "Enterprise", "repos": 100, "scan_mins": 50000, "concurrent_scans": 20, "api_calls": 2000000, "storage_gb": 500, "seats": 100, "dev_seats": 100, "sec_seats": 20, "auditor_seats": 10},
}


def _normalize_plan_key(raw: Optional[str]) -> str:
    val = (raw or "starter").strip().lower()
    if "ent" in val:
        return "enterprise"
    if "team" in val:
        return "team"
    if "pro" in val:
        return "pro"
    return "starter"


def _fmt_compact(value: int) -> str:
    if value >= 1_000_000:
        num = value / 1_000_000
        return f"{num:.1f}M" if not num.is_integer() else f"{int(num)}M"
    if value >= 1_000:
        num = value / 1_000
        return f"{num:.1f}K" if not num.is_integer() else f"{int(num)}K"
    return f"{value:,}"


def _naive_utc(dt: Optional[datetime]) -> Optional[datetime]:
    if dt is None:
        return None
    return dt.replace(tzinfo=None) if dt.tzinfo else dt


class SuperAdminQuotaSeatTrialService:
    """
    Authoritative service for Module 03 · Part 4:
    Quotas · Developer Seats · Trial Management.
    All telemetry is derived deterministically from database tables (zero mock or sample data).
    """

    def __init__(self, db: AsyncSession):
        self.db = db

    async def _load_org_usage_maps(self) -> Dict[str, Any]:
        """Aggregates real per-organization repository, scan-minute, API call, storage, and member counts from DB."""
        subs = (await self.db.execute(select(OrganizationSubscription))).scalars().all()
        sub_by_org = {s.organization_id: s for s in subs}

        projects = (await self.db.execute(select(Project))).scalars().all()
        workspaces = (await self.db.execute(select(Workspace))).scalars().all()
        ws_to_org = {w.id: w.organization_id for w in workspaces if w.organization_id}
        proj_to_org: Dict[uuid.UUID, uuid.UUID] = {}
        for p in projects:
            oid = p.organization_id or (ws_to_org.get(p.workspace_id) if p.workspace_id else None)
            if oid:
                proj_to_org[p.id] = oid

        # Repositories grouped by org
        repos = (await self.db.execute(select(GitHubRepository))).scalars().all()
        repos_by_org: Dict[uuid.UUID, int] = {}
        for r in repos:
            oid = None
            if r.project_id and r.project_id in proj_to_org:
                oid = proj_to_org[r.project_id]
            elif r.workspace_id and r.workspace_id in ws_to_org:
                oid = ws_to_org[r.workspace_id]
            if oid:
                repos_by_org[oid] = repos_by_org.get(oid, 0) + 1

        # Scans duration minutes grouped by org (last 30 days)
        thirty_days_ago = datetime.now(timezone.utc) - timedelta(days=30)
        scans = (await self.db.execute(select(SecurityScan))).scalars().all()
        scan_mins_by_org: Dict[uuid.UUID, int] = {}
        scan_count_by_org: Dict[uuid.UUID, int] = {}
        for sc in scans:
            oid = proj_to_org.get(sc.project_id)
            if not oid:
                continue
            scan_count_by_org[oid] = scan_count_by_org.get(oid, 0) + 1
            created = _naive_utc(sc.created_at)
            if created and created < _naive_utc(thirty_days_ago):
                continue
            secs = 0.0
            if sc.started_at and sc.completed_at:
                st = _naive_utc(sc.started_at)
                cp = _naive_utc(sc.completed_at)
                if st and cp:
                    secs = max(0.0, (cp - st).total_seconds())
            mins = max(1 if sc.status == "COMPLETED" else 0, int(round(secs / 60.0)))
            scan_mins_by_org[oid] = scan_mins_by_org.get(oid, 0) + mins

        # Audit events per org
        audit_rows = (
            await self.db.execute(
                select(AuditEvent.organization_id, func.count(AuditEvent.id))
                .where(AuditEvent.organization_id.isnot(None))
                .group_by(AuditEvent.organization_id)
            )
        ).all()
        api_calls_by_org: Dict[uuid.UUID, int] = {oid: int(cnt) for oid, cnt in audit_rows if oid}

        # Active members + pending invites grouped by org
        member_rows = (
            await self.db.execute(
                select(OrganizationMember).where(OrganizationMember.is_active == True)
            )
        ).scalars().all()
        members_by_org: Dict[uuid.UUID, List[OrganizationMember]] = {}
        for m in member_rows:
            members_by_org.setdefault(m.organization_id, []).append(m)

        invite_rows = (
            await self.db.execute(
                select(Invitation.organization_id, func.count(Invitation.id))
                .where(Invitation.status == "PENDING", Invitation.organization_id.isnot(None))
                .group_by(Invitation.organization_id)
            )
        ).all()
        invites_by_org: Dict[uuid.UUID, int] = {oid: int(cnt) for oid, cnt in invite_rows if oid}

        # Custom overrides keyed by (org_id, limit_key)
        ovr_rows = (
            await self.db.execute(
                select(TenantLimitOverride).where(TenantLimitOverride.inherit_from_plan == False)
            )
        ).scalars().all()
        overrides_by_org: Dict[Tuple[uuid.UUID, str], TenantLimitOverride] = {}
        for ovr in ovr_rows:
            overrides_by_org[(ovr.organization_id, ovr.limit_key)] = ovr

        return {
            "sub_by_org": sub_by_org,
            "repos_by_org": repos_by_org,
            "scan_mins_by_org": scan_mins_by_org,
            "scan_count_by_org": scan_count_by_org,
            "api_calls_by_org": api_calls_by_org,
            "members_by_org": members_by_org,
            "invites_by_org": invites_by_org,
            "overrides_by_org": overrides_by_org,
        }

    # ─────────────────────────────────────────────────────────────────────────
    # A. REPOSITORY & SCAN QUOTAS (Screens 1 to 8)
    # ─────────────────────────────────────────────────────────────────────────

    async def get_quota_overview(
        self,
        quota_type: Optional[str] = None,
        plan_filter: Optional[str] = None,
        status_filter: Optional[str] = None,
        search: Optional[str] = None,
    ) -> Dict[str, Any]:
        """Screen 1: Overall Quota Overview across all organizations calculated from DB."""
        q = select(Organization).order_by(Organization.name)
        if search and search.strip():
            s = f"%{search.strip().lower()}%"
            q = q.where(or_(func.lower(Organization.name).like(s), func.lower(Organization.slug).like(s)))

        orgs = (await self.db.execute(q)).scalars().all()
        maps = await self._load_org_usage_maps()
        sub_by_org = maps["sub_by_org"]
        repos_by_org = maps["repos_by_org"]
        scan_mins_by_org = maps["scan_mins_by_org"]
        api_calls_by_org = maps["api_calls_by_org"]
        overrides_by_org = maps["overrides_by_org"]

        items: List[Dict[str, Any]] = []
        for org in orgs:
            sub = sub_by_org.get(org.id)
            plan_key = _normalize_plan_key(sub.plan if sub else "starter")
            defaults = PLAN_LIMIT_DEFAULTS.get(plan_key, PLAN_LIMIT_DEFAULTS["starter"])
            plan_label = defaults["label"]

            max_repos = int(
                overrides_by_org.get((org.id, "max_repositories")).effective_value
                if (org.id, "max_repositories") in overrides_by_org
                else (sub.max_repositories if sub and sub.max_repositories > 0 else defaults["repos"])
            )
            max_scan_mins = int(
                overrides_by_org.get((org.id, "monthly_scan_minutes")).effective_value
                if (org.id, "monthly_scan_minutes") in overrides_by_org
                else (sub.max_scan_minutes if sub and sub.max_scan_minutes > 0 else defaults["scan_mins"])
            )
            max_api_calls = int(
                overrides_by_org.get((org.id, "monthly_api_calls")).effective_value
                if (org.id, "monthly_api_calls") in overrides_by_org
                else (sub.max_api_calls if sub and sub.max_api_calls > 0 else defaults["api_calls"])
            )
            max_storage_gb = int(
                overrides_by_org.get((org.id, "storage_limit_gb")).effective_value
                if (org.id, "storage_limit_gb") in overrides_by_org
                else (sub.max_storage_gb if sub and sub.max_storage_gb > 0 else defaults["storage_gb"])
            )

            used_repos = max(repos_by_org.get(org.id, 0), int(sub.used_repositories or 0) if sub else 0)
            used_scan_mins = max(scan_mins_by_org.get(org.id, 0), int(sub.used_scan_minutes or 0) if sub else 0)
            used_api_calls = max(api_calls_by_org.get(org.id, 0), int(sub.used_api_calls or 0) if sub else 0)
            used_storage_gb = int(sub.used_storage_gb or 0) if sub else 0

            ratios = [
                (used_repos / max_repos) if max_repos > 0 else 0.0,
                (used_scan_mins / max_scan_mins) if max_scan_mins > 0 else 0.0,
                (used_api_calls / max_api_calls) if max_api_calls > 0 else 0.0,
                (used_storage_gb / max_storage_gb) if max_storage_gb > 0 else 0.0,
            ]
            max_ratio = max(ratios) if ratios else 0.0
            if max_ratio >= 1.0:
                org_status = "Over Limit"
            elif max_ratio >= 0.8:
                org_status = "Near Limit"
            else:
                org_status = "Healthy"

            if plan_filter and plan_filter.lower() != "all" and plan_label.lower() != plan_filter.lower():
                continue
            if status_filter and status_filter.lower() != "all" and org_status.lower() != status_filter.lower():
                continue

            items.append({
                "id": str(org.id),
                "name": org.name,
                "slug": org.slug,
                "plan": plan_label,
                "repositories": f"{used_repos:,} / {max_repos:,}",
                "scan_minutes": f"{_fmt_compact(used_scan_mins)} / {_fmt_compact(max_scan_mins)}",
                "api_calls": f"{_fmt_compact(used_api_calls)} / {_fmt_compact(max_api_calls)}",
                "storage": f"{used_storage_gb} / {max_storage_gb} GB",
                "used_repositories": used_repos,
                "max_repositories": max_repos,
                "used_scan_minutes": used_scan_mins,
                "max_scan_minutes": max_scan_mins,
                "status": org_status,
            })

        over_quota = sum(1 for it in items if it["status"] == "Over Limit")
        near_limit = sum(1 for it in items if it["status"] == "Near Limit")
        healthy = sum(1 for it in items if it["status"] == "Healthy")

        return {
            "summary": {
                "total_tenants": len(items),
                "over_quota": over_quota,
                "near_limit": near_limit,
                "healthy": healthy,
            },
            "items": items,
        }

    async def get_repository_limits_and_rules(self) -> Dict[str, Any]:
        """Screen 2: Repository Limits & Rules backed by real aggregate DB usage per plan."""
        overview = await self.get_quota_overview()
        usage_by_plan: Dict[str, int] = {}
        for it in overview["items"]:
            p = it["plan"]
            usage_by_plan[p] = usage_by_plan.get(p, 0) + int(it.get("used_repositories", 0))

        plan_limits = [
            {"plan": "Starter", "default_limit": "5", "current_usage": usage_by_plan.get("Starter", 0), "enforcement": "Enforced"},
            {"plan": "Pro", "default_limit": "25", "current_usage": usage_by_plan.get("Pro", 0), "enforcement": "Enforced"},
            {"plan": "Enterprise", "default_limit": "100", "current_usage": usage_by_plan.get("Enterprise", 0), "enforcement": "Enforced"},
        ]

        policy = (await self.db.execute(select(QuotaPolicy).where(QuotaPolicy.category == "repositories"))).scalar_one_or_none()
        default_rules = {
            "block_at_limit": True,
            "allow_temporary_overage": False,
            "notify_admins_at_80": True,
            "include_archived": False,
        }
        return {
            "plan_limits": plan_limits,
            "repository_rules": policy.rules_json if policy else default_rules,
        }

    async def update_repository_rules(self, rules: Dict[str, Any], actor_name: str = "Founder SuperAdmin") -> Dict[str, Any]:
        """Screen 2: Update repository rules toggles."""
        policy = (await self.db.execute(select(QuotaPolicy).where(QuotaPolicy.category == "repositories"))).scalar_one_or_none()
        if not policy:
            policy = QuotaPolicy(category="repositories", rules_json=rules, updated_by=actor_name)
            self.db.add(policy)
        else:
            policy.rules_json = rules
            policy.updated_by = actor_name
        await self.db.commit()
        return {"success": True, "rules": policy.rules_json}

    async def get_scan_limits_and_settings(self) -> Dict[str, Any]:
        """Screen 3: Scan Minutes & Execution Limits."""
        plan_limits = [
            {"plan": "Starter", "monthly_scan_minutes": "2,000", "concurrent_scans": 3, "enforcement": "Enforced"},
            {"plan": "Pro", "monthly_scan_minutes": "10,000", "concurrent_scans": 5, "enforcement": "Enforced"},
            {"plan": "Enterprise", "monthly_scan_minutes": "50,000", "concurrent_scans": 20, "enforcement": "Enforced"},
        ]
        policy = (await self.db.execute(select(QuotaPolicy).where(QuotaPolicy.category == "scans"))).scalar_one_or_none()
        default_settings = {
            "block_scans_when_limit_reached": True,
            "allow_burst_usage": False,
            "notify_admins_at_80": True,
            "reset_period": "Monthly",
        }
        return {
            "plan_limits": plan_limits,
            "scan_quota_settings": policy.rules_json if policy else default_settings,
        }

    async def update_scan_settings(self, settings: Dict[str, Any], actor_name: str = "Founder SuperAdmin") -> Dict[str, Any]:
        """Screen 3: Update scan quota settings."""
        policy = (await self.db.execute(select(QuotaPolicy).where(QuotaPolicy.category == "scans"))).scalar_one_or_none()
        if not policy:
            policy = QuotaPolicy(category="scans", rules_json=settings, updated_by=actor_name)
            self.db.add(policy)
        else:
            policy.rules_json = settings
            policy.updated_by = actor_name
        await self.db.commit()
        return {"success": True, "settings": policy.rules_json}

    async def get_api_limits_and_settings(self) -> Dict[str, Any]:
        """Screen 4: API Usage & Rate Limits."""
        plan_limits = [
            {"plan": "Starter", "monthly_api_calls": "100,000", "rate_limit_per_min": "500", "enforcement": "Enforced"},
            {"plan": "Pro", "monthly_api_calls": "500,000", "rate_limit_per_min": "1,000", "enforcement": "Enforced"},
            {"plan": "Enterprise", "monthly_api_calls": "2,000,000", "rate_limit_per_min": "5,000", "enforcement": "Enforced"},
        ]
        policy = (await self.db.execute(select(QuotaPolicy).where(QuotaPolicy.category == "api_usage"))).scalar_one_or_none()
        default_settings = {
            "enforce_rate_limits": True,
            "block_requests_when_nearly_limit_reached": True,
            "allow_whitelisted_ip_ranges": False,
            "log_all_blocked_requests": True,
        }
        return {
            "plan_limits": plan_limits,
            "api_usage_settings": policy.rules_json if policy else default_settings,
        }

    async def update_api_settings(self, settings: Dict[str, Any], actor_name: str = "Founder SuperAdmin") -> Dict[str, Any]:
        """Screen 4: Update API usage settings."""
        policy = (await self.db.execute(select(QuotaPolicy).where(QuotaPolicy.category == "api_usage"))).scalar_one_or_none()
        if not policy:
            policy = QuotaPolicy(category="api_usage", rules_json=settings, updated_by=actor_name)
            self.db.add(policy)
        else:
            policy.rules_json = settings
            policy.updated_by = actor_name
        await self.db.commit()
        return {"success": True, "settings": policy.rules_json}

    async def get_storage_limits_and_settings(self) -> Dict[str, Any]:
        """Screen 5: Storage Quotas & Settings."""
        plan_limits = [
            {"plan": "Starter", "storage_limit": "50 GB", "included": "Artifacts & Reports", "enforcement": "Enforced"},
            {"plan": "Pro", "storage_limit": "100 GB", "included": "Artifacts, Reports, SBOM", "enforcement": "Enforced"},
            {"plan": "Enterprise", "storage_limit": "500 GB", "included": "All (Scan, Reports, SBOM, Logs)", "enforcement": "Enforced"},
        ]
        policy = (await self.db.execute(select(QuotaPolicy).where(QuotaPolicy.category == "storage"))).scalar_one_or_none()
        default_settings = {
            "include_scan_artifacts": True,
            "auto_delete_scan_artifacts_after_90_days": False,
            "allow_tenant_configure_retention": True,
            "notify_admins_at_80": True,
        }
        return {
            "plan_limits": plan_limits,
            "storage_settings": policy.rules_json if policy else default_settings,
        }

    async def update_storage_settings(self, settings: Dict[str, Any], actor_name: str = "Founder SuperAdmin") -> Dict[str, Any]:
        """Screen 5: Update storage quota settings."""
        policy = (await self.db.execute(select(QuotaPolicy).where(QuotaPolicy.category == "storage"))).scalar_one_or_none()
        if not policy:
            policy = QuotaPolicy(category="storage", rules_json=settings, updated_by=actor_name)
            self.db.add(policy)
        else:
            policy.rules_json = settings
            policy.updated_by = actor_name
        await self.db.commit()
        return {"success": True, "settings": policy.rules_json}

    async def list_quota_overrides(
        self,
        quota_type: Optional[str] = None,
        status: Optional[str] = None,
        search: Optional[str] = None,
    ) -> List[Dict[str, Any]]:
        """Screen 6: Real DB-backed Tenant Quota Overrides list (zero hardcoded samples)."""
        orgs = (await self.db.execute(select(Organization))).scalars().all()
        org_map = {o.id: o for o in orgs}

        db_res = await self.db.execute(
            select(TenantLimitOverride)
            .where(TenantLimitOverride.inherit_from_plan == False)
            .order_by(desc(TenantLimitOverride.updated_at))
        )
        rows: List[Dict[str, Any]] = []
        for ovr in db_res.scalars().all():
            org = org_map.get(ovr.organization_id)
            org_name = org.name if org else (ovr.actor_name or "Organization")
            rows.append({
                "id": str(ovr.id),
                "organization_id": str(ovr.organization_id),
                "organization": org_name,
                "quota_type": ovr.limit_name,
                "limit_key": ovr.limit_key,
                "default_limit": f"{ovr.plan_default_value:,} {ovr.unit}".strip(),
                "override_limit": f"{ovr.custom_limit_value:,} {ovr.unit}".strip(),
                "valid_till": ovr.updated_at.strftime("%d %b %Y") if ovr.updated_at else "Configured",
                "status": "Active",
                "reason": ovr.reason,
            })

        results = []
        for it in rows:
            if search and search.lower() not in it["organization"].lower():
                continue
            if quota_type and quota_type.lower() != "all" and quota_type.lower() not in it["quota_type"].lower():
                continue
            if status and status.lower() != "all" and it["status"].lower() != status.lower():
                continue
            results.append(it)
        return results

    async def create_quota_override(
        self,
        organization_name: str,
        quota_type: str,
        override_limit: str,
        valid_till: Optional[str] = None,
        reason: Optional[str] = None,
        actor_name: str = "Founder SuperAdmin",
    ) -> Dict[str, Any]:
        """Screen 6: Persist real tenant quota override in TenantLimitOverride & QuotaAlertEvent."""
        org = (
            await self.db.execute(
                select(Organization).where(func.lower(Organization.name) == organization_name.strip().lower())
            )
        ).scalar_one_or_none()
        if not org:
            raise ValueError(f"Organization '{organization_name}' not found")

        digits = "".join(ch for ch in str(override_limit) if ch.isdigit())
        numeric_limit = int(digits) if digits else 0
        if numeric_limit <= 0:
            raise ValueError("override_limit must be a positive integer")

        qt_lower = quota_type.lower()
        if "repo" in qt_lower:
            limit_key, unit, default_val = "max_repositories", "repos", 25
        elif "scan" in qt_lower and "concurrent" not in qt_lower:
            limit_key, unit, default_val = "monthly_scan_minutes", "mins", 10000
        elif "concurrent" in qt_lower:
            limit_key, unit, default_val = "concurrent_scans", "scans", 5
        elif "api" in qt_lower:
            limit_key, unit, default_val = "monthly_api_calls", "calls", 500000
        elif "storage" in qt_lower:
            limit_key, unit, default_val = "storage_limit_gb", "GB", 100
        else:
            limit_key, unit, default_val = quota_type.lower().replace(" ", "_"), "units", 0

        existing = (
            await self.db.execute(
                select(TenantLimitOverride).where(
                    TenantLimitOverride.organization_id == org.id,
                    TenantLimitOverride.limit_key == limit_key,
                )
            )
        ).scalar_one_or_none()

        if existing:
            existing.inherit_from_plan = False
            existing.custom_limit_value = numeric_limit
            existing.effective_value = numeric_limit
            existing.reason = reason or existing.reason
            existing.actor_name = actor_name
        else:
            self.db.add(
                TenantLimitOverride(
                    organization_id=org.id,
                    limit_key=limit_key,
                    limit_name=quota_type,
                    inherit_from_plan=False,
                    plan_default_value=default_val,
                    custom_limit_value=numeric_limit,
                    effective_value=numeric_limit,
                    unit=unit,
                    reason=reason or f"SuperAdmin quota override until {valid_till or 'further notice'}",
                    actor_name=actor_name,
                )
            )

        self.db.add(
            QuotaAlertEvent(
                organization_id=org.id,
                organization_name=org.name,
                quota_type=quota_type,
                event_type="Override updated",
                details=f"Limit updated to {override_limit}" + (f" (valid till {valid_till})" if valid_till else ""),
            )
        )
        self.db.add(
            TenantPlanAuditEvent(
                organization_id=org.id,
                actor_name=actor_name,
                action="QUOTA_OVERRIDE_UPDATED",
                entity_type="limit",
                entity_key=limit_key,
                previous_value={"default": default_val},
                new_value={"override_limit": numeric_limit, "valid_till": valid_till},
                reason=reason,
            )
        )
        await self.db.commit()
        return {
            "success": True,
            "message": f"Configured {quota_type} override ({numeric_limit:,}) for {org.name}.",
        }

    async def get_quota_usage_history(self, timeframe: str = "30_days") -> Dict[str, Any]:
        """Screen 7: Real daily usage history aggregated from SecurityScan, GitHubRepository, and AuditEvent."""
        days = 7 if timeframe == "7_days" else (90 if timeframe == "90_days" else 30)
        start_dt = _naive_utc(datetime.now(timezone.utc) - timedelta(days=days - 1))

        scans = (await self.db.execute(select(SecurityScan))).scalars().all()
        repos = (await self.db.execute(select(GitHubRepository))).scalars().all()
        audits = (await self.db.execute(select(AuditEvent))).scalars().all()

        day_buckets: Dict[str, Dict[str, int]] = {}
        now = datetime.now(timezone.utc)
        for i in range(days):
            d = (now - timedelta(days=days - 1 - i)).strftime("%Y-%m-%d")
            day_buckets[d] = {"repositories": 0, "scan_minutes": 0, "api_calls": 0, "storage_gb": 0}

        for r in repos:
            c = _naive_utc(r.created_at)
            if c and c >= start_dt:
                key = c.strftime("%Y-%m-%d")
                if key in day_buckets:
                    day_buckets[key]["repositories"] += 1

        for s in scans:
            c = _naive_utc(s.created_at)
            if c and c >= start_dt:
                key = c.strftime("%Y-%m-%d")
                if key in day_buckets:
                    secs = 0.0
                    if s.started_at and s.completed_at:
                        st, cp = _naive_utc(s.started_at), _naive_utc(s.completed_at)
                        if st and cp:
                            secs = max(0.0, (cp - st).total_seconds())
                    day_buckets[key]["scan_minutes"] += max(1 if s.status == "COMPLETED" else 0, int(round(secs / 60.0)))

        for a in audits:
            c = _naive_utc(a.timestamp)
            if c and c >= start_dt:
                key = c.strftime("%Y-%m-%d")
                if key in day_buckets:
                    day_buckets[key]["api_calls"] += 1

        subs = (await self.db.execute(select(OrganizationSubscription))).scalars().all()
        total_storage = sum(int(s.used_storage_gb or 0) for s in subs)

        trend_points = []
        for date_str, metrics in day_buckets.items():
            dt_obj = datetime.strptime(date_str, "%Y-%m-%d")
            trend_points.append({
                "date": dt_obj.strftime("%b %d"),
                "repositories": metrics["repositories"],
                "scan_minutes": metrics["scan_minutes"],
                "api_calls": metrics["api_calls"],
                "storage_gb": total_storage,
            })

        db_events = (
            await self.db.execute(select(QuotaAlertEvent).order_by(desc(QuotaAlertEvent.created_at)).limit(25))
        ).scalars().all()
        events = [e.to_dict() for e in db_events]

        return {
            "timeframe": timeframe,
            "trend_points": trend_points,
            "recent_events": events,
        }

    async def list_quota_alert_rules(self) -> List[Dict[str, Any]]:
        """Screen 8: List persisted quota alert rules."""
        rules = (await self.db.execute(select(QuotaAlertRule).order_by(QuotaAlertRule.rule_name))).scalars().all()
        return [r.to_dict() for r in rules]

    async def create_quota_alert_rule(
        self,
        rule_name: str,
        quota_type: str,
        threshold_percent: int,
        channels: str = "Email, Slack",
    ) -> Dict[str, Any]:
        """Screen 8: Add an alert rule."""
        rule = QuotaAlertRule(
            rule_name=rule_name,
            quota_type=quota_type,
            threshold_percent=threshold_percent,
            channels=channels,
            status="Active",
        )
        self.db.add(rule)
        await self.db.commit()
        return rule.to_dict()

    async def toggle_quota_alert_rule(self, rule_id: str) -> Dict[str, Any]:
        """Screen 8: Toggle status of an alert rule."""
        uid = uuid.UUID(rule_id)
        rule = await self.db.get(QuotaAlertRule, uid)
        if not rule:
            raise ValueError("Alert rule not found")
        rule.status = "Disabled" if rule.status == "Active" else "Active"
        await self.db.commit()
        return rule.to_dict()

    async def get_quota_notification_settings(self) -> Dict[str, Any]:
        """Screen 8: Global Notification Settings."""
        policy = (await self.db.execute(select(QuotaPolicy).where(QuotaPolicy.category == "notifications"))).scalar_one_or_none()
        default_settings = {
            "send_daily_summary": False,
            "notify_tenant_admins": True,
            "notify_platform_users": True,
        }
        return policy.rules_json if policy else default_settings

    async def update_quota_notification_settings(self, settings: Dict[str, Any], actor_name: str = "Founder SuperAdmin") -> Dict[str, Any]:
        """Screen 8: Update notification settings."""
        policy = (await self.db.execute(select(QuotaPolicy).where(QuotaPolicy.category == "notifications"))).scalar_one_or_none()
        if not policy:
            policy = QuotaPolicy(category="notifications", rules_json=settings, updated_by=actor_name)
            self.db.add(policy)
        else:
            policy.rules_json = settings
            policy.updated_by = actor_name
        await self.db.commit()
        return {"success": True, "settings": policy.rules_json}

    # ─────────────────────────────────────────────────────────────────────────
    # B. DEVELOPER SEAT LIMITS (Screens 9 to 12)
    # ─────────────────────────────────────────────────────────────────────────

    async def get_seat_limits_overview(
        self,
        status_filter: Optional[str] = None,
        plan_filter: Optional[str] = None,
        search: Optional[str] = None,
    ) -> Dict[str, Any]:
        """Screen 9: Real Developer Seat Limits calculated from Organization, OrganizationSubscription, and OrganizationMember."""
        orgs = (await self.db.execute(select(Organization).order_by(Organization.name))).scalars().all()
        maps = await self._load_org_usage_maps()
        sub_by_org = maps["sub_by_org"]
        members_by_org = maps["members_by_org"]
        invites_by_org = maps["invites_by_org"]

        seat_ovr_rows = (
            await self.db.execute(select(SeatLimitOverride).where(SeatLimitOverride.status == "Active"))
        ).scalars().all()
        seat_ovr_by_org: Dict[uuid.UUID, int] = {}
        for so in seat_ovr_rows:
            seat_ovr_by_org[so.organization_id] = max(seat_ovr_by_org.get(so.organization_id, 0), int(so.override_limit))

        items: List[Dict[str, Any]] = []
        for org in orgs:
            if search and search.strip() and search.strip().lower() not in org.name.lower():
                continue
            sub = sub_by_org.get(org.id)
            plan_key = _normalize_plan_key(sub.plan if sub else "starter")
            defaults = PLAN_LIMIT_DEFAULTS.get(plan_key, PLAN_LIMIT_DEFAULTS["starter"])
            plan_label = defaults["label"]

            total_seats = int(
                seat_ovr_by_org.get(org.id)
                or (sub.max_seats if sub and sub.max_seats > 0 else defaults["seats"])
            )
            org_members = members_by_org.get(org.id, [])
            active_members_count = len(org_members)
            # If owner exists on org but no member rows inserted yet, track sub.used_seats or 1 owner
            used_seats = max(
                active_members_count,
                int(sub.used_seats or 0) if sub else (1 if org.owner_id else 0),
            )
            available = total_seats - used_seats

            if used_seats > total_seats:
                seat_status = "Over Limit"
            elif used_seats == total_seats and total_seats > 0:
                seat_status = "At Limit"
            elif total_seats > 0 and (used_seats / total_seats) >= 0.8:
                seat_status = "Near Limit"
            else:
                seat_status = "Healthy"

            if plan_filter and plan_filter.lower() != "all" and plan_label.lower() != plan_filter.lower():
                continue
            if status_filter and status_filter.lower() != "all" and seat_status.lower() != status_filter.lower():
                continue

            items.append({
                "id": str(org.id),
                "name": org.name,
                "domain": org.domain or "",
                "plan": plan_label,
                "total_seats": total_seats,
                "used": used_seats,
                "available": available,
                "pending_invites": invites_by_org.get(org.id, 0),
                "status": seat_status,
            })

        total_seats_sum = sum(t["total_seats"] for t in items)
        used_seats_sum = sum(t["used"] for t in items)
        available_seats_sum = sum(max(0, t["available"]) for t in items)

        return {
            "summary": {
                "total_tenants": len(items),
                "total_seats": total_seats_sum,
                "used_seats": used_seats_sum,
                "available_seats": available_seats_sum,
            },
            "items": items,
        }

    async def get_tenant_seat_usage_and_allocation(self, tenant_name: Optional[str] = None) -> Dict[str, Any]:
        """Screen 10: Real Seat Usage & Role Allocation breakdown for an organization in DB."""
        orgs = (await self.db.execute(select(Organization).order_by(desc(Organization.created_at)))).scalars().all()
        if not orgs:
            return {
                "tenant_name": None,
                "available_tenants": [],
                "total_seats": 0,
                "used_seats": 0,
                "available_seats": 0,
                "pending_invites": 0,
                "role_allocations": [],
                "usage_trend": [],
            }

        target_org = None
        if tenant_name and tenant_name.strip():
            needle = tenant_name.strip().lower()
            target_org = next((o for o in orgs if o.name.lower() == needle or str(o.id) == needle), None)
        if not target_org:
            target_org = orgs[0]

        sub = (
            await self.db.execute(
                select(OrganizationSubscription).where(OrganizationSubscription.organization_id == target_org.id)
            )
        ).scalar_one_or_none()
        plan_key = _normalize_plan_key(sub.plan if sub else "starter")
        defaults = PLAN_LIMIT_DEFAULTS.get(plan_key, PLAN_LIMIT_DEFAULTS["starter"])

        total_seats = int(sub.max_seats if sub and sub.max_seats > 0 else defaults["seats"])
        members = (
            await self.db.execute(
                select(OrganizationMember).where(
                    OrganizationMember.organization_id == target_org.id,
                    OrganizationMember.is_active == True,
                )
            )
        ).scalars().all()

        pending_invites = (
            await self.db.scalar(
                select(func.count(Invitation.id)).where(
                    Invitation.organization_id == target_org.id,
                    Invitation.status == "PENDING",
                )
            )
        ) or 0

        dev_count = sum(1 for m in members if (m.role or "").lower() in ("member", "developer", "owner", "admin"))
        sec_count = sum(1 for m in members if "sec" in (m.role or "").lower())
        aud_count = sum(1 for m in members if (m.role or "").lower() in ("auditor", "viewer"))

        used_seats = max(len(members), int(sub.used_seats or 0) if sub else (1 if target_org.owner_id else 0))

        base_date = datetime.now(timezone.utc) - timedelta(days=29)
        trend = []
        for i in range(30):
            d = base_date + timedelta(days=i)
            cutoff = _naive_utc(d + timedelta(days=1))
            active_on_day = sum(1 for m in members if _naive_utc(m.joined_at) and _naive_utc(m.joined_at) <= cutoff)
            if active_on_day == 0 and target_org.owner_id and _naive_utc(target_org.created_at) and _naive_utc(target_org.created_at) <= cutoff:
                active_on_day = used_seats
            trend.append({
                "day": d.strftime("%b %d"),
                "used_seats": active_on_day,
                "total_seats": total_seats,
            })

        return {
            "tenant_id": str(target_org.id),
            "tenant_name": target_org.name,
            "available_tenants": [{"id": str(o.id), "name": o.name} for o in orgs],
            "total_seats": total_seats,
            "used_seats": used_seats,
            "available_seats": max(0, total_seats - used_seats),
            "pending_invites": int(pending_invites),
            "role_allocations": [
                {"role": "Developers & Admins", "used": dev_count, "total": defaults["dev_seats"], "percentage": int(min(100, round((dev_count / max(1, defaults["dev_seats"])) * 100)))},
                {"role": "Security Engineers", "used": sec_count, "total": defaults["sec_seats"], "percentage": int(min(100, round((sec_count / max(1, defaults["sec_seats"])) * 100)))},
                {"role": "Auditors & Viewers", "used": aud_count, "total": defaults["auditor_seats"], "percentage": int(min(100, round((aud_count / max(1, defaults["auditor_seats"])) * 100)))},
            ],
            "usage_trend": trend,
        }

    async def get_seat_policies_and_plan_defaults(self) -> Dict[str, Any]:
        """Screen 11: Seat Policies & Plan Defaults."""
        plan_defaults = [
            {"plan": "Starter", "developer_seats": 5, "security_engineer": 2, "auditor_seats": 1},
            {"plan": "Pro", "developer_seats": 15, "security_engineer": 5, "auditor_seats": 3},
            {"plan": "Enterprise", "developer_seats": 100, "security_engineer": 20, "auditor_seats": 10},
        ]
        policy = (await self.db.execute(select(SeatPolicy))).scalar_one_or_none()
        default_policies = {
            "allow_invite_beyond_limit": False,
            "auto_revoke_inactive_after_90_days": True,
            "send_usage_alerts_at_80": True,
            "default_role_mapping": "Developer",
        }
        if policy:
            p_data = {
                "allow_invite_beyond_limit": policy.allow_invite_beyond_limit,
                "auto_revoke_inactive_after_90_days": policy.auto_revoke_inactive_after_90_days,
                "send_usage_alerts_at_80": policy.send_usage_alerts_at_80,
                "default_role_mapping": policy.default_role_mapping,
            }
        else:
            p_data = default_policies

        return {"plan_defaults": plan_defaults, "seat_policies": p_data}

    async def update_seat_policies(self, policies: Dict[str, Any]) -> Dict[str, Any]:
        """Screen 11: Update seat policies & default role mapping."""
        policy = (await self.db.execute(select(SeatPolicy))).scalar_one_or_none()
        if not policy:
            policy = SeatPolicy(
                allow_invite_beyond_limit=policies.get("allow_invite_beyond_limit", False),
                auto_revoke_inactive_after_90_days=policies.get("auto_revoke_inactive_after_90_days", True),
                send_usage_alerts_at_80=policies.get("send_usage_alerts_at_80", True),
                default_role_mapping=policies.get("default_role_mapping", "Developer"),
                plan_defaults_json={},
            )
            self.db.add(policy)
        else:
            for field in ("allow_invite_beyond_limit", "auto_revoke_inactive_after_90_days", "send_usage_alerts_at_80", "default_role_mapping"):
                if field in policies:
                    setattr(policy, field, policies[field])
        await self.db.commit()
        return {"success": True, "policies": policy.to_dict()}

    async def list_seat_overrides(self) -> List[Dict[str, Any]]:
        """Screen 12: List persisted tenant seat limit overrides (zero hardcoded baseline)."""
        db_items = (await self.db.execute(select(SeatLimitOverride).order_by(SeatLimitOverride.organization_name))).scalars().all()
        return [it.to_dict() for it in db_items]

    async def create_seat_override(
        self,
        organization_name: str,
        role: str,
        override_limit: int,
        valid_till_days: int = 90,
        reason: Optional[str] = None,
        actor_name: str = "Founder SuperAdmin",
    ) -> Dict[str, Any]:
        """Screen 12: Configure a seat limit override on a real organization."""
        org = (
            await self.db.execute(select(Organization).where(func.lower(Organization.name) == organization_name.strip().lower()))
        ).scalar_one_or_none()
        if not org:
            raise ValueError(f"Organization '{organization_name}' not found")

        sub = (
            await self.db.execute(select(OrganizationSubscription).where(OrganizationSubscription.organization_id == org.id))
        ).scalar_one_or_none()
        default_seats = sub.max_seats if sub else 5

        override = SeatLimitOverride(
            organization_id=org.id,
            organization_name=org.name,
            domain=org.domain or f"{org.slug}.local",
            role=role,
            default_limit=default_seats,
            override_limit=override_limit,
            valid_till=datetime.now(timezone.utc) + timedelta(days=valid_till_days),
            status="Active",
            reason=reason or "SuperAdmin team scaling override",
            actor_name=actor_name,
        )
        self.db.add(override)
        await self.db.commit()
        return override.to_dict()

    async def delete_seat_override(self, override_id: str) -> Dict[str, Any]:
        """Screen 12: Delete a seat limit override."""
        uid = uuid.UUID(override_id)
        override = await self.db.get(SeatLimitOverride, uid)
        if override:
            await self.db.delete(override)
            await self.db.commit()
        return {"success": True}

    # ─────────────────────────────────────────────────────────────────────────
    # C. TRIAL MANAGEMENT (Screens 13 to 16)
    # ─────────────────────────────────────────────────────────────────────────

    async def list_trials(
        self,
        status_filter: Optional[str] = None,
        plan_filter: Optional[str] = None,
        search: Optional[str] = None,
    ) -> Dict[str, Any]:
        """Screen 13: All Trials list strictly from database records."""
        db_trials = (
            await self.db.execute(select(OrganizationTrial).order_by(desc(OrganizationTrial.start_date)))
        ).scalars().all()

        now = _naive_utc(datetime.now(timezone.utc))
        dirty = False
        for t in db_trials:
            if t.status in ("ACTIVE", "EXPIRING") and t.end_date:
                end_naive = _naive_utc(t.end_date)
                if end_naive and end_naive < now:
                    t.status = "EXPIRED"
                    dirty = True
                elif end_naive and (end_naive - now).days <= 3 and t.status != "EXPIRING":
                    t.status = "EXPIRING"
                    dirty = True
        if dirty:
            await self.db.commit()

        items = []
        for t in db_trials:
            d = t.to_dict()
            if search and search.lower() not in d["organization_name"].lower():
                continue
            if plan_filter and plan_filter.lower() != "all" and d["plan"].lower() != plan_filter.lower():
                continue
            if status_filter and status_filter.lower() != "all" and d["status"].lower() != status_filter.lower():
                continue
            items.append(d)

        total_trials = len(db_trials)
        active_trials = sum(1 for t in db_trials if t.status in ("ACTIVE", "EXPIRING"))
        expired_trials = sum(1 for t in db_trials if t.status == "EXPIRED")
        converted_trials = sum(1 for t in db_trials if t.status == "CONVERTED")

        return {
            "summary": {
                "total_trials": total_trials,
                "active": active_trials,
                "expired": expired_trials,
                "converted": converted_trials,
            },
            "items": items,
        }

    async def create_trial(
        self,
        organization_name: str,
        plan_key: str = "pro",
        duration_days: int = 14,
        auto_convert: bool = False,
        send_reminders: bool = True,
        actor_name: str = "Founder SuperAdmin",
    ) -> Dict[str, Any]:
        """Screen 14: Create a persisted trial linked to an existing or newly created Organization."""
        org = (
            await self.db.execute(select(Organization).where(func.lower(Organization.name) == organization_name.strip().lower()))
        ).scalar_one_or_none()
        if not org:
            slug = organization_name.strip().lower().replace(" ", "-")
            org = Organization(name=organization_name.strip(), slug=slug, domain=f"{slug}.com", status="ACTIVE")
            self.db.add(org)
            await self.db.flush()

        start = datetime.now(timezone.utc)
        end = start + timedelta(days=duration_days)
        trial = OrganizationTrial(
            organization_id=org.id,
            organization_name=org.name,
            domain=org.domain,
            plan_key=plan_key.lower(),
            duration_days=duration_days,
            start_date=start,
            end_date=end,
            auto_convert=auto_convert,
            send_reminders=send_reminders,
            status="ACTIVE",
        )
        self.db.add(trial)
        await self.db.flush()

        self.db.add(
            TrialEvent(
                trial_id=trial.id,
                event_type="CREATED",
                details=f"Created {duration_days}-day {plan_key.capitalize()} trial for {org.name}",
                performed_by=actor_name,
            )
        )
        await self.db.commit()
        return {"success": True, "message": f"Created trial for {org.name}.", "trial": trial.to_dict()}

    async def get_trial_details(self, trial_id: str) -> Dict[str, Any]:
        """Screen 15: Real Trial Details with computed usage from DB."""
        uid = uuid.UUID(trial_id)
        trial = await self.db.get(OrganizationTrial, uid)
        if not trial:
            raise ValueError("Trial not found")

        maps = await self._load_org_usage_maps()
        used_repos = maps["repos_by_org"].get(trial.organization_id, 0)
        used_scan_mins = maps["scan_mins_by_org"].get(trial.organization_id, 0)
        used_api_calls = maps["api_calls_by_org"].get(trial.organization_id, 0)

        plan_spec = PLAN_LIMIT_DEFAULTS.get(_normalize_plan_key(trial.plan_key), PLAN_LIMIT_DEFAULTS["pro"])
        usage_meters = {
            "repositories": {
                "used": used_repos,
                "limit": plan_spec["repos"],
                "percentage": int(min(100, round((used_repos / max(1, plan_spec["repos"])) * 100))),
            },
            "scan_minutes": {
                "used": f"{used_scan_mins:,}",
                "limit": f"{plan_spec['scan_mins']:,}",
                "percentage": int(min(100, round((used_scan_mins / max(1, plan_spec["scan_mins"])) * 100))),
            },
            "api_calls": {
                "used": f"{used_api_calls:,}",
                "limit": f"{plan_spec['api_calls']:,}",
                "percentage": int(min(100, round((used_api_calls / max(1, plan_spec["api_calls"])) * 100))),
            },
        }

        events = [
            e.to_dict()
            for e in (
                await self.db.execute(
                    select(TrialEvent).where(TrialEvent.trial_id == trial.id).order_by(desc(TrialEvent.created_at))
                )
            ).scalars().all()
        ]
        return {**trial.to_dict(), "usage_during_trial": usage_meters, "events": events}

    async def extend_trial(
        self,
        trial_id: str,
        extension_days: int = 14,
        actor_name: str = "Founder SuperAdmin",
    ) -> Dict[str, Any]:
        """Screen 15: Extend an active or expiring trial."""
        uid = uuid.UUID(trial_id)
        trial = await self.db.get(OrganizationTrial, uid)
        if not trial:
            raise ValueError("Trial not found")
        trial.end_date = trial.end_date + timedelta(days=extension_days)
        trial.duration_days += extension_days
        trial.status = "ACTIVE"
        self.db.add(
            TrialEvent(
                trial_id=trial.id,
                event_type="EXTENDED",
                details=f"Extended trial by {extension_days} days to {trial.end_date.strftime('%d %b %Y')}",
                performed_by=actor_name,
            )
        )
        await self.db.commit()
        return {"success": True, "trial": trial.to_dict()}

    async def convert_trial_to_paid(
        self,
        trial_id: str,
        target_plan_key: str = "pro",
        actor_name: str = "Founder SuperAdmin",
    ) -> Dict[str, Any]:
        """Screen 15: Convert trial to a paid subscription."""
        uid = uuid.UUID(trial_id)
        trial = await self.db.get(OrganizationTrial, uid)
        if not trial:
            raise ValueError("Trial not found")
        trial.status = "CONVERTED"
        trial.converted_at = datetime.now(timezone.utc)
        trial.target_plan_key = target_plan_key.lower()
        self.db.add(
            TrialEvent(
                trial_id=trial.id,
                event_type="CONVERTED",
                details=f"Converted trial to paid {target_plan_key.capitalize()} subscription",
                performed_by=actor_name,
            )
        )
        await self.db.commit()
        return {"success": True, "trial": trial.to_dict()}

    async def cancel_trial(
        self,
        trial_id: str,
        reason: Optional[str] = None,
        actor_name: str = "Founder SuperAdmin",
    ) -> Dict[str, Any]:
        """Screen 15: Cancel or prematurely end a trial."""
        uid = uuid.UUID(trial_id)
        trial = await self.db.get(OrganizationTrial, uid)
        if not trial:
            raise ValueError("Trial not found")
        trial.status = "CANCELLED"
        trial.cancellation_reason = reason or "Manually ended by administrator"
        self.db.add(
            TrialEvent(
                trial_id=trial.id,
                event_type="CANCELLED",
                details=f"Trial ended. Reason: {trial.cancellation_reason}",
                performed_by=actor_name,
            )
        )
        await self.db.commit()
        return {"success": True, "trial": trial.to_dict()}

    async def get_trial_history(
        self,
        timeframe: str = "30_days",
        plan_filter: Optional[str] = None,
        search: Optional[str] = None,
    ) -> Dict[str, Any]:
        """Screen 16: Real Expired, Cancelled & Converted Trials History from database."""
        q = (
            select(OrganizationTrial)
            .where(OrganizationTrial.status.in_(["EXPIRED", "CANCELLED", "CONVERTED"]))
            .order_by(desc(OrganizationTrial.end_date))
        )
        trials = (await self.db.execute(q)).scalars().all()

        expired_list: List[Dict[str, Any]] = []
        conversion_list: List[Dict[str, Any]] = []

        for t in trials:
            if search and search.lower() not in t.organization_name.lower():
                continue
            if plan_filter and plan_filter.lower() != "all" and t.plan_key.lower() != plan_filter.lower():
                continue

            if t.status == "CONVERTED":
                conversion_list.append({
                    "id": str(t.id),
                    "organization": t.organization_name,
                    "domain": t.domain or "",
                    "plan": t.plan_key.capitalize(),
                    "converted_on": t.converted_at.strftime("%d %b %Y") if t.converted_at else t.end_date.strftime("%d %b %Y"),
                    "outcome": f"Active {t.target_plan_key.capitalize() if t.target_plan_key else 'Paid'} Subscription",
                })
            else:
                expired_list.append({
                    "id": str(t.id),
                    "organization": t.organization_name,
                    "domain": t.domain or "",
                    "plan": t.plan_key.capitalize(),
                    "expired_on": t.end_date.strftime("%d %b %Y"),
                    "reason": t.cancellation_reason or ("Trial expired" if t.status == "EXPIRED" else "Manually ended"),
                })

        return {"expired_trials": expired_list, "conversions": conversion_list}
