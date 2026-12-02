"""
Kavach MCP Universal Settings Engine.

Implements exact actions requested across all 12 platform settings categories:
- get_setting
- update_setting
- toggle_setting
- reset_setting

Categories:
general, security, scanners, notifications, repository, cloud, runtime, ai, mcp, billing, team, privacy

All reads/writes hit authoritative SQL tables (`user_profiles`, `user_account_settings`,
`user_notification_preferences`, `code_security_configs`, `projects`, `organizations`,
`credit_accounts`, `quota_alert_rules`, `container_runtime_policies`, `mcp_firewall_rules`).
"""

from __future__ import annotations

import uuid
from typing import Any, Dict, List, Optional, Tuple

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.mcp.schemas import MCPContext, ToolExecutionResult
from app.mcp.tools.context_helper import _extract_token_uuid, resolve_authorized_project
from app.models.account import (
    UserAccountSettings,
    UserNotificationPreferences,
    UserProfile,
)
from app.models.code_config import CodeSecurityConfig
from app.models.container_runtime_models import ContainerRuntimePolicy
from app.models.mcp_security import MCPFirewallRule
from app.models.organization import Organization
from app.models.project import Project
from app.models.quota_seat_trial import QuotaAlertRule
from app.models.user import User
from app.services.audit_service import AuditService
from app.services.billing_service import BillingService
from app.services.workspace_resolver import get_user_org_and_workspace_scope


SUPPORTED_CATEGORIES = [
    "general",
    "security",
    "scanners",
    "notifications",
    "repository",
    "cloud",
    "runtime",
    "ai",
    "mcp",
    "billing",
    "team",
    "privacy",
]


async def _ensure_profile_and_prefs(
    user: User, db: AsyncSession
) -> Tuple[UserProfile, UserAccountSettings, UserNotificationPreferences]:
    prof = (await db.execute(select(UserProfile).where(UserProfile.user_id == user.id))).scalar_one_or_none()
    if not prof:
        prof = UserProfile(id=uuid.uuid4(), user_id=user.id)
        db.add(prof)
    acct = (await db.execute(select(UserAccountSettings).where(UserAccountSettings.user_id == user.id))).scalar_one_or_none()
    if not acct:
        acct = UserAccountSettings(id=uuid.uuid4(), user_id=user.id)
        db.add(acct)
    notif = (await db.execute(select(UserNotificationPreferences).where(UserNotificationPreferences.user_id == user.id))).scalar_one_or_none()
    if not notif:
        notif = UserNotificationPreferences(id=uuid.uuid4(), user_id=user.id)
        db.add(notif)
    await db.flush()
    return prof, acct, notif


async def _get_or_create_code_cfg(
    project_id: Optional[uuid.UUID], category: str, db: AsyncSession
) -> CodeSecurityConfig:
    stmt = select(CodeSecurityConfig).where(CodeSecurityConfig.category == category)
    if project_id:
        stmt = stmt.where(CodeSecurityConfig.project_id == project_id)
    cfg = (await db.execute(stmt.limit(1))).scalar_one_or_none()
    if not cfg:
        cfg = CodeSecurityConfig(
            id=uuid.uuid4(),
            project_id=project_id,
            category=category,
            status="CONFIGURED",
        )
        db.add(cfg)
        await db.flush()
    return cfg


async def _snapshot_category(
    cat: str,
    user: User,
    org: Optional[Organization],
    project: Optional[Project],
    db: AsyncSession,
) -> Dict[str, Any]:
    prof, acct, notif = await _ensure_profile_and_prefs(user, db)
    cat = cat.lower()
    if cat == "general":
        return {
            "language": prof.language,
            "timezone": prof.timezone,
            "theme": acct.theme,
            "date_format": acct.date_format,
            "time_format": acct.time_format,
        }
    if cat == "security":
        cfg = await _get_or_create_code_cfg(project.id if project else None, "security_gates", db)
        meta = dict((org.metadata_json or {}).get("security_settings") or {}) if org else {}
        return {
            "default_environment": project.environment if project else "development",
            "severity_threshold": cfg.severity_threshold,
            "fail_ci_threshold": cfg.fail_ci_threshold,
            "automatic_remediation": bool(meta.get("automatic_remediation", True)),
            "status": cfg.status,
        }
    if cat == "scanners":
        pid = project.id if project else None
        rows = (
            await db.execute(
                select(CodeSecurityConfig).where(CodeSecurityConfig.project_id == pid)
                if pid
                else select(CodeSecurityConfig)
            )
        ).scalars().all()
        by_cat = {r.category: {"status": r.status, "severity_threshold": r.severity_threshold, "exclusions": r.exclusions or [], "triggers": r.triggers or []} for r in rows}
        for s_name in ("sast", "secrets", "sca", "iac", "sbom", "dast"):
            by_cat.setdefault(s_name, {"status": "CONFIGURED", "severity_threshold": "HIGH", "exclusions": [], "triggers": ["push", "pull_request"]})
        return {"project_id": str(pid) if pid else None, "scanners": by_cat}
    if cat == "notifications":
        return {
            "email_security_alerts": bool(notif.email_security_alerts),
            "email_weekly_digest": bool(notif.email_weekly_digest),
            "email_login_alerts": bool(notif.email_login_alerts),
            "email_scan_completed": bool(notif.email_scan_completed),
            "email_policy_violations": bool(notif.email_policy_violations),
            "in_app_sound": bool(notif.in_app_sound),
            "slack_notifications_enabled": bool(notif.slack_notifications_enabled),
            "critical_alert_channel": (org.metadata_json or {}).get("critical_alert_channel", "Email, Slack") if org else "Email, Slack",
        }
    if cat == "repository":
        cfg = await _get_or_create_code_cfg(project.id if project else None, "sast", db)
        return {
            "project_id": str(project.id) if project else None,
            "default_branch": project.default_branch if project else "main",
            "exclusions": cfg.exclusions or [],
            "triggers": cfg.triggers or [],
            "severity_threshold": cfg.severity_threshold,
        }
    if cat == "cloud":
        cfg = await _get_or_create_code_cfg(project.id if project else None, "cloud", db)
        return {
            "provider": cfg.provider,
            "cloud_monitoring_enabled": cfg.status == "CONFIGURED",
            "severity_threshold": cfg.severity_threshold,
            "settings": cfg.settings_json or {},
        }
    if cat == "runtime":
        policies = []
        if project:
            policies = list(
                (await db.execute(select(ContainerRuntimePolicy).where(ContainerRuntimePolicy.project_id == project.id)))
                .scalars()
                .all()
            )
        meta = dict((org.metadata_json or {}).get("runtime_settings") or {}) if org else {}
        return {
            "runtime_monitoring_enabled": bool(meta.get("runtime_monitoring_enabled", True)),
            "policies": [{"id": str(p.id), "name": p.name, "status": p.status, "action": p.action} for p in policies],
        }
    if cat == "ai":
        cfg = await _get_or_create_code_cfg(project.id if project else None, "ai_security", db)
        return {
            "ai_security_enabled": cfg.status == "CONFIGURED",
            "severity_threshold": cfg.severity_threshold,
            "settings": cfg.settings_json or {"prompt_injection_guard": True, "pii_redaction": True},
        }
    if cat == "mcp":
        rules = (await db.execute(select(MCPFirewallRule))).scalars().all()
        return {
            "active_rules_count": sum(1 for r in rules if r.is_active),
            "rules": [{"id": str(r.id), "name": r.name, "tool_pattern": r.tool_pattern, "action": r.action, "is_active": r.is_active} for r in rules[:20]],
        }
    if cat == "billing":
        ov = await BillingService(db).get_overview(user=user, org_id=org.id if org else None)
        alert_rule = (await db.execute(select(QuotaAlertRule).where(QuotaAlertRule.quota_type == "Monthly Credits").limit(1))).scalar_one_or_none()
        return {
            "plan_tier": ov["plan_tier"],
            "auto_renew": ov["auto_renew"],
            "monthly_limit": ov["total_credits"],
            "credit_alert": alert_rule.to_dict() if alert_rule else None,
        }
    if cat == "team":
        meta = dict((org.metadata_json or {}).get("team_settings") or {}) if org else {}
        return {
            "organization_id": str(org.id) if org else None,
            "default_member_role": meta.get("default_member_role", "developer"),
            "require_mfa_for_admins": bool(meta.get("require_mfa_for_admins", False)),
        }
    if cat == "privacy":
        return {
            "data_retention_days": org.data_retention_days if org else 90,
            "auto_lockout_minutes": acct.auto_lockout_minutes,
            "session_timeout_hours": acct.session_timeout_hours,
        }
    return {}


async def _load_context_entities(
    context: MCPContext, arguments: Dict[str, Any], db: AsyncSession
) -> Tuple[Optional[User], Optional[Organization], Optional[Project]]:
    user = await db.get(User, context.identity.agent_id)
    if not user:
        return None, None, None
    scoped_org_id = _extract_token_uuid(context.metadata, "org_id")
    org_map, _, _ = await get_user_org_and_workspace_scope(user, db, scoped_org_id=scoped_org_id)
    org = next(iter(org_map.values()), None)
    project, _ = await resolve_authorized_project(context, arguments, db)
    return user, org, project


async def execute_get_setting(
    context: MCPContext,
    arguments: Dict[str, Any],
    db: AsyncSession,
) -> ToolExecutionResult:
    """Reads real database settings for any of the 12 Kavach settings categories."""
    user, org, project = await _load_context_entities(context, arguments, db)
    if not user:
        return ToolExecutionResult(status="DENIED", message="Authenticated user not found.", error_code="MCP_AUTH_FAILED")

    category = str(arguments.get("category") or "").strip().lower()
    if category and category not in SUPPORTED_CATEGORIES:
        return ToolExecutionResult(
            status="INVALID_INPUT",
            data={"supported_categories": SUPPORTED_CATEGORIES},
            message=f"Unknown settings category '{category}'. Supported: {SUPPORTED_CATEGORIES}.",
            error_code="MCP_INVALID_INPUT",
        )

    if not category:
        all_cats = {
            c: await _snapshot_category(c, user, org, project, db)
            for c in SUPPORTED_CATEGORIES
        }
        return ToolExecutionResult(
            status="SUCCESS",
            data={"categories": all_cats},
            message="Retrieved settings across all 12 Kavach categories.",
        )

    snap = await _snapshot_category(category, user, org, project, db)
    key = arguments.get("key")
    if key and key in snap:
        return ToolExecutionResult(
            status="SUCCESS",
            data={"category": category, "key": key, "value": snap[key]},
            message=f"Setting {category}.{key} = {snap[key]}.",
        )
    return ToolExecutionResult(
        status="SUCCESS",
        data={"category": category, "settings": snap},
        message=f"Retrieved '{category}' settings.",
    )


async def _apply_setting_change(
    *,
    category: str,
    key: str,
    value: Any,
    user: User,
    org: Optional[Organization],
    project: Optional[Project],
    db: AsyncSession,
) -> Tuple[bool, str, Any]:
    prof, acct, notif = await _ensure_profile_and_prefs(user, db)
    k = key.strip().lower()
    cat = category.strip().lower()

    if cat == "general":
        if k in {"language", "timezone"}:
            setattr(prof, k, str(value))
            return True, f"general.{k}", getattr(prof, k)
        if k in {"theme", "date_format", "time_format"}:
            setattr(acct, k, str(value))
            return True, f"general.{k}", getattr(acct, k)
    elif cat == "security":
        if k in {"default_environment", "environment"} and project:
            project.environment = str(value).lower()
            return True, "security.default_environment", project.environment
        if k in {"severity_threshold", "fail_ci_threshold"}:
            cfg = await _get_or_create_code_cfg(project.id if project else None, "security_gates", db)
            setattr(cfg, k, str(value).upper())
            return True, f"security.{k}", getattr(cfg, k)
        if k == "automatic_remediation" and org:
            meta = dict(org.metadata_json or {})
            sec = dict(meta.get("security_settings") or {})
            sec["automatic_remediation"] = bool(value)
            meta["security_settings"] = sec
            org.metadata_json = meta
            return True, "security.automatic_remediation", sec["automatic_remediation"]
    elif cat == "scanners":
        scanner_key = k.replace("_enabled", "").replace("scanner_", "").lower()
        cfg = await _get_or_create_code_cfg(project.id if project else None, scanner_key, db)
        if isinstance(value, bool):
            cfg.status = "CONFIGURED" if value else "DISABLED"
            return True, f"scanners.{scanner_key}", cfg.status
        cfg.status = str(value).upper()
        return True, f"scanners.{scanner_key}", cfg.status
    elif cat == "notifications":
        if hasattr(notif, k):
            setattr(notif, k, bool(value))
            return True, f"notifications.{k}", getattr(notif, k)
        if k == "critical_alert_channel" and org:
            meta = dict(org.metadata_json or {})
            meta["critical_alert_channel"] = str(value)
            org.metadata_json = meta
            return True, "notifications.critical_alert_channel", str(value)
    elif cat == "repository":
        if k == "default_branch" and project:
            project.default_branch = str(value).strip()
            return True, "repository.default_branch", project.default_branch
        cfg = await _get_or_create_code_cfg(project.id if project else None, "sast", db)
        if k in {"exclusions", "triggers"} and isinstance(value, list):
            setattr(cfg, k, value)
            return True, f"repository.{k}", value
        if k == "severity_threshold":
            cfg.severity_threshold = str(value).upper()
            return True, "repository.severity_threshold", cfg.severity_threshold
    elif cat == "cloud":
        cfg = await _get_or_create_code_cfg(project.id if project else None, "cloud", db)
        if k in {"cloud_monitoring", "cloud_monitoring_enabled", "enabled"}:
            cfg.status = "CONFIGURED" if bool(value) else "DISABLED"
            return True, "cloud.cloud_monitoring_enabled", cfg.status == "CONFIGURED"
        sjson = dict(cfg.settings_json or {})
        sjson[k] = value
        cfg.settings_json = sjson
        return True, f"cloud.{k}", value
    elif cat == "runtime":
        if org:
            meta = dict(org.metadata_json or {})
            rt = dict(meta.get("runtime_settings") or {})
            rt[k] = value
            meta["runtime_settings"] = rt
            org.metadata_json = meta
            return True, f"runtime.{k}", value
    elif cat == "ai":
        cfg = await _get_or_create_code_cfg(project.id if project else None, "ai_security", db)
        if k in {"ai_security_enabled", "enabled"}:
            cfg.status = "CONFIGURED" if bool(value) else "DISABLED"
            return True, "ai.ai_security_enabled", cfg.status == "CONFIGURED"
        sjson = dict(cfg.settings_json or {})
        sjson[k] = value
        cfg.settings_json = sjson
        return True, f"ai.{k}", value
    elif cat == "mcp":
        if k == "disable_high_risk_tools" and org:
            rule = MCPFirewallRule(
                id=uuid.uuid4(),
                organization_id=org.id,
                project_id=project.id if project else None,
                created_by=user.email,
                name="Require approval on high-risk MCP tools",
                rule_type="FIREWALL",
                tool_pattern="*",
                client_pattern="*",
                action="REQUIRE_APPROVAL" if bool(value) else "ALLOW",
                priority=1000,
                is_active=bool(value),
            )
            db.add(rule)
            return True, "mcp.disable_high_risk_tools", bool(value)
    elif cat == "billing":
        if k == "auto_renew":
            acct_res = await BillingService(db).update_billing_profile(user=user, org_id=org.id if org else None, auto_renew=bool(value))
            return True, "billing.auto_renew", acct_res["auto_renew"]
        if k in {"credit_alert_remaining_percent", "credit_alert_threshold_percent"}:
            pct = int(value)
            threshold = max(1, min(99, 100 - pct)) if "remaining" in k else max(1, min(100, pct))
            existing = (await db.execute(select(QuotaAlertRule).where(QuotaAlertRule.quota_type == "Monthly Credits").limit(1))).scalar_one_or_none()
            if existing:
                existing.threshold_percent = threshold
            else:
                db.add(QuotaAlertRule(id=uuid.uuid4(), rule_name=f"Credit threshold {threshold}%", quota_type="Monthly Credits", threshold_percent=threshold))
            return True, f"billing.{k}", threshold
    elif cat == "team" and org:
        meta = dict(org.metadata_json or {})
        tmeta = dict(meta.get("team_settings") or {})
        tmeta[k] = value
        meta["team_settings"] = tmeta
        org.metadata_json = meta
        return True, f"team.{k}", value
    elif cat == "privacy":
        if k == "data_retention_days" and org:
            org.data_retention_days = max(7, min(3650, int(value)))
            return True, "privacy.data_retention_days", org.data_retention_days
        if k in {"auto_lockout_minutes", "session_timeout_hours"}:
            setattr(acct, k, max(1, int(value)))
            return True, f"privacy.{k}", getattr(acct, k)

    return False, f"{cat}.{k}", None


async def execute_update_setting(
    context: MCPContext,
    arguments: Dict[str, Any],
    db: AsyncSession,
) -> ToolExecutionResult:
    """Updates any supported setting key within a Kavach settings category in PostgreSQL."""
    user, org, project = await _load_context_entities(context, arguments, db)
    if not user:
        return ToolExecutionResult(status="DENIED", message="Authenticated user not found.", error_code="MCP_AUTH_FAILED")

    category = str(arguments.get("category") or "").strip().lower()
    key = str(arguments.get("key") or "").strip()
    if category not in SUPPORTED_CATEGORIES or not key or "value" not in arguments:
        return ToolExecutionResult(
            status="INVALID_INPUT",
            data={"supported_categories": SUPPORTED_CATEGORIES},
            message="Provide `category`, `key`, and `value`.",
            error_code="MCP_INVALID_INPUT",
        )

    ok, norm_key, new_val = await _apply_setting_change(
        category=category, key=key, value=arguments["value"], user=user, org=org, project=project, db=db
    )
    if not ok:
        return ToolExecutionResult(
            status="INVALID_INPUT",
            message=f"Setting key '{key}' is not writable in category '{category}'.",
            error_code="MCP_INVALID_SETTING_KEY",
        )

    await AuditService(db).log_event(
        action="SETTING_UPDATED",
        resource_type="kavach_setting",
        actor_type="user",
        actor_id=str(user.id),
        resource_id=norm_key,
        organization_id=org.id if org else None,
        project_id=project.id if project else None,
        status="SUCCESS",
        metadata={"key": norm_key, "value": new_val},
    )
    await db.commit()
    return ToolExecutionResult(
        status="SUCCESS",
        data={"setting": norm_key, "value": new_val},
        message=f"Updated {norm_key} = {new_val}.",
        result_reference=norm_key,
    )


async def execute_toggle_setting(
    context: MCPContext,
    arguments: Dict[str, Any],
    db: AsyncSession,
) -> ToolExecutionResult:
    """Flips or sets a boolean toggle (`enabled`) across scanners, notifications, runtime, AI, cloud, or security gates."""
    user, org, project = await _load_context_entities(context, arguments, db)
    if not user:
        return ToolExecutionResult(status="DENIED", message="Authenticated user not found.", error_code="MCP_AUTH_FAILED")

    category = str(arguments.get("category") or "").strip().lower()
    key = str(arguments.get("key") or "").strip()
    if category not in SUPPORTED_CATEGORIES or not key:
        return ToolExecutionResult(status="INVALID_INPUT", message="Provide `category` and `key`.", error_code="MCP_INVALID_INPUT")

    if "enabled" in arguments and arguments["enabled"] is not None:
        target_val = bool(arguments["enabled"])
    else:
        snap = await _snapshot_category(category, user, org, project, db)
        curr = snap.get(key)
        if isinstance(curr, bool):
            target_val = not curr
        elif category == "scanners":
            sc_map = snap.get("scanners") or {}
            sc_info = sc_map.get(key.replace("_enabled", "").lower(), {})
            target_val = sc_info.get("status") != "CONFIGURED"
        else:
            target_val = True

    ok, norm_key, new_val = await _apply_setting_change(
        category=category, key=key, value=target_val, user=user, org=org, project=project, db=db
    )
    if not ok:
        return ToolExecutionResult(
            status="INVALID_INPUT",
            message=f"Cannot toggle '{category}.{key}'.",
            error_code="MCP_INVALID_SETTING_KEY",
        )

    await AuditService(db).log_event(
        action="SETTING_TOGGLED",
        resource_type="kavach_setting",
        actor_type="user",
        actor_id=str(user.id),
        resource_id=norm_key,
        organization_id=org.id if org else None,
        project_id=project.id if project else None,
        status="SUCCESS",
        metadata={"key": norm_key, "value": new_val},
    )
    await db.commit()
    return ToolExecutionResult(
        status="SUCCESS",
        data={"setting": norm_key, "value": new_val},
        message=f"Toggled {norm_key} -> {new_val}.",
        result_reference=norm_key,
    )


async def execute_reset_setting(
    context: MCPContext,
    arguments: Dict[str, Any],
    db: AsyncSession,
) -> ToolExecutionResult:
    """Resets a setting category (`general`, `notifications`, `privacy`, `repository`, etc.) back to secure defaults."""
    user, org, project = await _load_context_entities(context, arguments, db)
    if not user:
        return ToolExecutionResult(status="DENIED", message="Authenticated user not found.", error_code="MCP_AUTH_FAILED")

    category = str(arguments.get("category") or "").strip().lower()
    if category not in SUPPORTED_CATEGORIES:
        return ToolExecutionResult(status="INVALID_INPUT", message=f"Specify valid `category`: {SUPPORTED_CATEGORIES}.", error_code="MCP_INVALID_INPUT")

    defaults: Dict[str, Dict[str, Any]] = {
        "general": {"language": "en", "timezone": "UTC", "theme": "system", "date_format": "YYYY-MM-DD", "time_format": "24h"},
        "security": {"severity_threshold": "HIGH", "fail_ci_threshold": "CRITICAL_AND_HIGH"},
        "notifications": {"email_security_alerts": True, "email_weekly_digest": True, "email_scan_completed": True, "email_policy_violations": True, "slack_notifications_enabled": False},
        "repository": {"default_branch": "main", "exclusions": [], "triggers": ["push", "pull_request"]},
        "privacy": {"data_retention_days": 90, "auto_lockout_minutes": 30, "session_timeout_hours": 24},
    }
    reset_map = defaults.get(category, {})
    for k, v in reset_map.items():
        await _apply_setting_change(category=category, key=k, value=v, user=user, org=org, project=project, db=db)

    await AuditService(db).log_event(
        action="SETTING_RESET",
        resource_type="kavach_setting",
        actor_type="user",
        actor_id=str(user.id),
        resource_id=category,
        organization_id=org.id if org else None,
        project_id=project.id if project else None,
        status="SUCCESS",
        metadata={"category": category, "defaults": reset_map},
    )
    await db.commit()
    return ToolExecutionResult(
        status="SUCCESS",
        data={"category": category, "reset_values": reset_map},
        message=f"Reset '{category}' settings to secure defaults.",
        result_reference=category,
    )

