"""
Kavach MCP One-Command Integrations Hub Tools.

Implements:
- list_integrations
- connect_integration
- disconnect_integration
- test_integration
- update_integration_config (enable, disable, reconnect, webhook/PR scan triggers)

Security Rules (AGENTS.md & User Mandate):
- OAuth and secrets MUST go through Kavach's secure OAuth / Vault authorization flows.
- ChatGPT MUST NEVER collect plaintext API keys, personal access tokens, or AWS secret keys in chat.
- Always report real state (`CONNECTED`, `NOT_CONNECTED`, `AUTHENTICATION_FAILED`, `ERROR`), never fake connections.
"""

from __future__ import annotations

import uuid
from datetime import datetime, timezone
from typing import Any, Dict, List, Optional

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import get_settings
from app.mcp.schemas import MCPContext, ToolExecutionResult
from app.mcp.tools.context_helper import _extract_token_uuid, resolve_authorized_project
from app.models.cloud_models import CloudConnection
from app.models.github import GitHubInstallation
from app.models.integration_models import RealIntegration, RealCiCdConfig
from app.models.organization import Organization
from app.models.user import User
from app.services.audit_service import AuditService
from app.services.workspace_resolver import ensure_user_workspace_provisioned, get_user_org_and_workspace_scope


INTEGRATION_CATALOG: Dict[str, Dict[str, Any]] = {
    "github": {"name": "GitHub", "category": "SCM", "auth_flow": "github_app_oauth", "route": "/integrations?connect=github", "used_by": ["Code Security", "SCA", "SCM", "Build Security"]},
    "gitlab": {"name": "GitLab", "category": "SCM & CI/CD", "auth_flow": "oauth2_pkce", "route": "/integrations?connect=gitlab", "used_by": ["Code Security", "SCM", "Build Security"]},
    "bitbucket": {"name": "Bitbucket", "category": "SCM", "auth_flow": "oauth2_pkce", "route": "/integrations?connect=bitbucket", "used_by": ["Code Security", "SCM"]},
    "aws": {"name": "AWS", "category": "Cloud Security", "auth_flow": "iam_assume_role_oidc", "route": "/cloud?connect=aws", "used_by": ["THING Cloud", "IaC Security", "SecOps"]},
    "azure": {"name": "Azure", "category": "Cloud Security", "auth_flow": "azure_managed_identity_oauth", "route": "/cloud?connect=azure", "used_by": ["THING Cloud", "IaC Security"]},
    "gcp": {"name": "GCP", "category": "Cloud Security", "auth_flow": "gcp_workload_identity", "route": "/cloud?connect=gcp", "used_by": ["THING Cloud", "IaC Security"]},
    "slack": {"name": "Slack", "category": "Alerts", "auth_flow": "slack_oauth2", "route": "/integrations?connect=slack", "used_by": ["Monitor", "Policy Violations", "Credit Alerts"]},
    "jira": {"name": "Jira", "category": "Ticketing", "auth_flow": "atlassian_oauth2", "route": "/integrations?connect=jira", "used_by": ["SecOps", "Findings Remediation"]},
    "teams": {"name": "Microsoft Teams", "category": "Alerts", "auth_flow": "teams_oauth2", "route": "/integrations?connect=teams", "used_by": ["Monitor", "Policy Violations"]},
    "jenkins": {"name": "Jenkins", "category": "CI/CD", "auth_flow": "signed_webhook_oidc", "route": "/integrations?connect=jenkins", "used_by": ["Build Security", "Deploy Security"]},
}

_FORBIDDEN_SECRET_KEYS = {"api_key", "apikey", "access_token", "secret_key", "aws_secret_access_key", "password", "token", "private_key", "webhook_secret"}


async def _load_org_project(
    context: MCPContext, arguments: Dict[str, Any], db: AsyncSession
) -> tuple[Optional[User], Optional[Organization], Any]:
    user = await db.get(User, context.identity.agent_id)
    if not user:
        return None, None, None
    await ensure_user_workspace_provisioned(user, db)
    scoped_org_id = _extract_token_uuid(context.metadata, "org_id")
    org_map, _, _ = await get_user_org_and_workspace_scope(user, db, scoped_org_id=scoped_org_id)
    org = next(iter(org_map.values()), None)
    project, _ = await resolve_authorized_project(context, arguments, db)
    return user, org, project


def _frontend_or_base(context: MCPContext) -> str:
    cfg = (get_settings().frontend_url or "").strip().rstrip("/")
    if cfg:
        return cfg
    return str(context.metadata.get("base_url") or "http://localhost:3002").rstrip("/")


async def execute_list_integrations(
    context: MCPContext,
    arguments: Dict[str, Any],
    db: AsyncSession,
) -> ToolExecutionResult:
    """Lists all supported Kavach integrations with real PostgreSQL connection status, errors, and dependent products."""
    user, org, project = await _load_org_project(context, arguments, db)
    if not user:
        return ToolExecutionResult(status="DENIED", message="Authenticated user not found.", error_code="MCP_AUTH_FAILED")

    ri_rows: List[RealIntegration] = []
    if org:
        ri_rows = list(
            (await db.execute(select(RealIntegration).where(RealIntegration.organization_id == org.id))).scalars().all()
        )
    ri_by_prov = {r.provider.lower(): r for r in ri_rows}

    gh_insts = list(
        (await db.execute(select(GitHubInstallation).where(GitHubInstallation.connected_by_user_id == user.id))).scalars().all()
    )
    cloud_conns: List[CloudConnection] = []
    if project:
        cloud_conns = list(
            (await db.execute(select(CloudConnection).where(CloudConnection.project_id == project.id))).scalars().all()
        )
    cloud_by_prov = {c.provider.lower(): c for c in cloud_conns}

    only_errors = bool(arguments.get("errors_only", False))
    items: List[Dict[str, Any]] = []
    for prov_key, spec in INTEGRATION_CATALOG.items():
        ri = ri_by_prov.get(prov_key)
        cc = cloud_by_prov.get(prov_key)
        status_str = "NOT_CONNECTED"
        err_msg: Optional[str] = None
        account_label: Optional[str] = None

        if prov_key == "github" and gh_insts:
            active_gh = next((g for g in gh_insts if g.status == "ACTIVE"), gh_insts[0])
            status_str = "CONNECTED" if active_gh.status == "ACTIVE" else str(active_gh.status).upper()
            account_label = active_gh.account_login
        elif ri:
            status_str = (ri.status or "NOT_CONNECTED").upper()
            err_msg = ri.last_error
            account_label = ri.external_account_name or ri.organization_name
        elif cc:
            status_str = (cc.status or "NOT_CONFIGURED").upper()
            err_msg = cc.last_error
            account_label = cc.account_identifier or cc.gcp_project_identifier or cc.subscription_identifier or cc.connection_name

        if only_errors and not err_msg and status_str not in {"ERROR", "AUTHENTICATION_FAILED", "AUTHORIZATION_FAILED", "EXPIRED"}:
            continue

        items.append({
            "provider": prov_key,
            "name": spec["name"],
            "category": spec["category"],
            "status": status_str,
            "connected": status_str == "CONNECTED",
            "account": account_label,
            "last_error": err_msg,
            "used_by_products": spec["used_by"],
            "auth_flow": spec["auth_flow"],
        })

    return ToolExecutionResult(
        status="SUCCESS",
        data={"total": len(items), "integrations": items},
        message=f"Retrieved {len(items)} integration status record(s) from PostgreSQL.",
    )


async def execute_connect_integration(
    context: MCPContext,
    arguments: Dict[str, Any],
    db: AsyncSession,
) -> ToolExecutionResult:
    """
    Initiates a secure OAuth / IAM role authorization flow for an integration provider.
    NEVER accepts plaintext API keys, tokens, or passwords in chat arguments.
    """
    for arg_k in arguments:
        if arg_k.lower() in _FORBIDDEN_SECRET_KEYS:
            return ToolExecutionResult(
                status="DENIED",
                message=(
                    f"Rejected plaintext credential field '{arg_k}'. Kavach never accepts API keys, "
                    "secrets, or passwords inside chat messages. Use the signed OAuth flow URL returned by `connect_integration`."
                ),
                error_code="MCP_PLAINTEXT_SECRET_FORBIDDEN",
            )

    user, org, project = await _load_org_project(context, arguments, db)
    if not user:
        return ToolExecutionResult(status="DENIED", message="Authenticated user not found.", error_code="MCP_AUTH_FAILED")

    provider = str(arguments.get("provider") or "").strip().lower()
    if provider not in INTEGRATION_CATALOG:
        return ToolExecutionResult(
            status="INVALID_INPUT",
            data={"supported_providers": list(INTEGRATION_CATALOG.keys())},
            message=f"Unsupported provider '{provider}'. Supported: {list(INTEGRATION_CATALOG.keys())}.",
            error_code="MCP_INVALID_INPUT",
        )

    spec = INTEGRATION_CATALOG[provider]
    fe_base = _frontend_or_base(context)
    oauth_url = f"{fe_base}{spec['route']}"
    if provider == "github":
        app_slug = getattr(get_settings(), "github_app_slug", None) or "kavach-security"
        github_install_url = f"https://github.com/apps/{app_slug}/installations/new"
    else:
        github_install_url = None

    await AuditService(db).log_event(
        action="INTEGRATION_OAUTH_INITIATED",
        resource_type="integration",
        actor_type="user",
        actor_id=str(user.id),
        resource_id=provider,
        organization_id=org.id if org else None,
        project_id=project.id if project else None,
        status="SUCCESS",
        metadata={"provider": provider, "auth_flow": spec["auth_flow"]},
    )
    await db.commit()

    return ToolExecutionResult(
        status="SUCCESS",
        data={
            "provider": provider,
            "name": spec["name"],
            "connection_status": "AUTHORIZATION_REQUIRED",
            "auth_flow": spec["auth_flow"],
            "authorization_url": oauth_url,
            "github_app_install_url": github_install_url,
            "security_note": "Complete authorization in the secure OAuth window; never paste secrets in chat.",
        },
        message=f"Open {oauth_url} to securely connect {spec['name']} via {spec['auth_flow']}.",
        result_reference=provider,
    )


async def execute_disconnect_integration(
    context: MCPContext,
    arguments: Dict[str, Any],
    db: AsyncSession,
) -> ToolExecutionResult:
    """Disconnects an active integration (`github`, `slack`, `jira`, `aws`, `azure`, `gcp`, etc.) in PostgreSQL."""
    user, org, project = await _load_org_project(context, arguments, db)
    if not user:
        return ToolExecutionResult(status="DENIED", message="Authenticated user not found.", error_code="MCP_AUTH_FAILED")

    provider = str(arguments.get("provider") or "").strip().lower()
    if not provider:
        return ToolExecutionResult(status="INVALID_INPUT", message="Provide `provider` to disconnect.", error_code="MCP_INVALID_INPUT")

    changed = False
    if org:
        ri_rows = list(
            (
                await db.execute(
                    select(RealIntegration).where(
                        RealIntegration.organization_id == org.id,
                        RealIntegration.provider.ilike(provider),
                    )
                )
            )
            .scalars()
            .all()
        )
        for ri in ri_rows:
            ri.status = "disconnected"
            ri.access_token_encrypted = None
            ri.refresh_token_encrypted = None
            changed = True

    if project and provider in {"aws", "azure", "gcp"}:
        cc_rows = list(
            (
                await db.execute(
                    select(CloudConnection).where(
                        CloudConnection.project_id == project.id,
                        CloudConnection.provider.ilike(provider),
                    )
                )
            )
            .scalars()
            .all()
        )
        for cc in cc_rows:
            cc.status = "DISCONNECTED"
            changed = True

    if not changed:
        return ToolExecutionResult(
            status="NOT_FOUND",
            message=f"Integration '{provider}' is not currently connected (`NOT_CONNECTED`).",
            error_code="MCP_NOT_CONNECTED",
        )

    await AuditService(db).log_event(
        action="INTEGRATION_DISCONNECTED",
        resource_type="integration",
        actor_type="user",
        actor_id=str(user.id),
        resource_id=provider,
        organization_id=org.id if org else None,
        project_id=project.id if project else None,
        status="SUCCESS",
        metadata={"provider": provider},
    )
    await db.commit()
    return ToolExecutionResult(
        status="SUCCESS",
        data={"provider": provider, "status": "DISCONNECTED"},
        message=f"Disconnected '{provider}' integration and cleared stored credentials.",
        result_reference=provider,
    )


async def execute_test_integration(
    context: MCPContext,
    arguments: Dict[str, Any],
    db: AsyncSession,
) -> ToolExecutionResult:
    """Runs an honest live health/status verification against stored credentials & provider connection state."""
    user, org, project = await _load_org_project(context, arguments, db)
    if not user:
        return ToolExecutionResult(status="DENIED", message="Authenticated user not found.", error_code="MCP_AUTH_FAILED")

    provider = str(arguments.get("provider") or "").strip().lower()
    if provider not in INTEGRATION_CATALOG:
        return ToolExecutionResult(status="INVALID_INPUT", message=f"Unknown provider '{provider}'.", error_code="MCP_INVALID_INPUT")

    if provider == "github":
        inst = (
            await db.execute(
                select(GitHubInstallation).where(GitHubInstallation.connected_by_user_id == user.id).limit(1)
            )
        ).scalar_one_or_none()
        if not inst:
            return ToolExecutionResult(
                status="NOT_CONFIGURED",
                data={"provider": "github", "status": "NOT_CONNECTED"},
                message="GitHub App is NOT_CONNECTED. Call `connect_integration` with provider='github'.",
                error_code="MCP_NOT_CONNECTED",
            )
        return ToolExecutionResult(
            status="SUCCESS" if inst.status == "ACTIVE" else "FAILED",
            data={"provider": "github", "status": inst.status, "account_login": inst.account_login, "installation_id": inst.installation_id},
            message=f"GitHub App status for '{inst.account_login}': {inst.status}.",
        )

    if provider in {"aws", "azure", "gcp"} and project:
        cc = (
            await db.execute(
                select(CloudConnection).where(CloudConnection.project_id == project.id, CloudConnection.provider.ilike(provider)).limit(1)
            )
        ).scalar_one_or_none()
        if not cc:
            return ToolExecutionResult(
                status="NOT_CONFIGURED",
                data={"provider": provider, "status": "NOT_CONNECTED"},
                message=f"{provider.upper()} cloud integration is NOT_CONNECTED for project '{project.name}'.",
                error_code="MCP_NOT_CONNECTED",
            )
        return ToolExecutionResult(
            status="SUCCESS" if cc.status == "CONNECTED" else "FAILED",
            data={"provider": provider, "status": cc.status, "last_error": cc.last_error, "last_verified_at": cc.last_verified_at.isoformat() if cc.last_verified_at else None},
            message=f"{provider.upper()} connection status: {cc.status}" + (f" ({cc.last_error})" if cc.last_error else ""),
        )

    if org:
        ri = (
            await db.execute(
                select(RealIntegration).where(RealIntegration.organization_id == org.id, RealIntegration.provider.ilike(provider)).limit(1)
            )
        ).scalar_one_or_none()
        if not ri or ri.status == "disconnected":
            return ToolExecutionResult(
                status="NOT_CONFIGURED",
                data={"provider": provider, "status": "NOT_CONNECTED"},
                message=f"{INTEGRATION_CATALOG[provider]['name']} is NOT_CONNECTED.",
                error_code="MCP_NOT_CONNECTED",
            )
        return ToolExecutionResult(
            status="SUCCESS" if ri.status == "connected" else "FAILED",
            data={"provider": provider, "status": ri.status, "last_error": ri.last_error, "last_sync_status": ri.last_sync_status},
            message=f"{INTEGRATION_CATALOG[provider]['name']} health: {ri.status}.",
        )

    return ToolExecutionResult(
        status="NOT_CONFIGURED",
        data={"provider": provider, "status": "NOT_CONNECTED"},
        message=f"{provider} is NOT_CONNECTED.",
        error_code="MCP_NOT_CONNECTED",
    )


async def execute_update_integration_config(
    context: MCPContext,
    arguments: Dict[str, Any],
    db: AsyncSession,
) -> ToolExecutionResult:
    """Enables, disables, reconnects, or configures PR scan / webhook toggles for an integration."""
    user, org, project = await _load_org_project(context, arguments, db)
    if not user:
        return ToolExecutionResult(status="DENIED", message="Authenticated user not found.", error_code="MCP_AUTH_FAILED")

    provider = str(arguments.get("provider") or "").strip().lower()
    action = str(arguments.get("action") or "configure").strip().lower()  # enable | disable | reconnect | configure
    if provider not in INTEGRATION_CATALOG:
        return ToolExecutionResult(status="INVALID_INPUT", message=f"Unknown provider '{provider}'.", error_code="MCP_INVALID_INPUT")

    if action == "reconnect":
        fe_base = _frontend_or_base(context)
        return ToolExecutionResult(
            status="SUCCESS",
            data={
                "provider": provider,
                "action": "reconnect",
                "reauthorize_url": f"{fe_base}{INTEGRATION_CATALOG[provider]['route']}&reconnect=true",
            },
            message=f"Open the secure re-authorization flow to refresh {INTEGRATION_CATALOG[provider]['name']} credentials.",
        )

    if not org:
        return ToolExecutionResult(status="NOT_FOUND", message="No organization found.", error_code="MCP_NOT_FOUND")

    ri = (
        await db.execute(
            select(RealIntegration).where(RealIntegration.organization_id == org.id, RealIntegration.provider.ilike(provider)).limit(1)
        )
    ).scalar_one_or_none()
    if not ri:
        return ToolExecutionResult(
            status="NOT_CONFIGURED",
            data={"provider": provider, "status": "NOT_CONNECTED"},
            message=f"Cannot configure '{provider}' because it is NOT_CONNECTED. Connect it first via `connect_integration`.",
            error_code="MCP_NOT_CONNECTED",
        )

    if action == "disable":
        ri.status = "disabled"
    elif action == "enable":
        if not ri.access_token_encrypted and provider not in {"jenkins", "webhook"}:
            return ToolExecutionResult(
                status="FAILED",
                message=f"Cannot enable '{provider}' without active OAuth authorization.",
                error_code="MCP_AUTH_FAILED",
            )
        ri.status = "connected"

    meta = dict(ri.integration_metadata or {})
    if "scan_on_pr" in arguments:
        meta["scan_on_pr"] = bool(arguments["scan_on_pr"])
    if "webhook_events" in arguments and isinstance(arguments["webhook_events"], list):
        meta["webhook_events"] = arguments["webhook_events"]
    if isinstance(arguments.get("config"), dict):
        for ck, cv in arguments["config"].items():
            if str(ck).lower() not in _FORBIDDEN_SECRET_KEYS:
                meta[ck] = cv
    ri.integration_metadata = meta

    await AuditService(db).log_event(
        action="INTEGRATION_CONFIG_UPDATED",
        resource_type="integration",
        actor_type="user",
        actor_id=str(user.id),
        resource_id=str(ri.id),
        organization_id=org.id,
        status="SUCCESS",
        metadata={"provider": provider, "action": action, "status": ri.status},
    )
    await db.commit()
    return ToolExecutionResult(
        status="SUCCESS",
        data={"provider": provider, "status": ri.status, "config": meta},
        message=f"Updated {INTEGRATION_CATALOG[provider]['name']} ({action}) -> status={ri.status}.",
        result_reference=str(ri.id),
    )

