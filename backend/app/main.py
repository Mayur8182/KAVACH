import sys
import asyncio
import time
import uuid
from contextlib import asynccontextmanager
from typing import AsyncGenerator

if sys.platform == "win32":
    try:
        asyncio.set_event_loop_policy(asyncio.WindowsProactorEventLoopPolicy())
    except Exception:
        pass

from fastapi import FastAPI, Request, Response, status
from fastapi.middleware.cors import CORSMiddleware
from fastapi.middleware.gzip import GZipMiddleware
from starlette.middleware.base import BaseHTTPMiddleware

from app.api.router import main_router
from app.core.config import get_settings
from app.core.database import close_db_connection, engine, check_database_connection
from app.core.exceptions import register_exception_handlers
from app.core.logging import setup_logging
from app.core.task_worker import start_task_worker, stop_task_worker, reconcile_interrupted_tasks
from app.core.rate_limit import RateLimitingMiddleware
from app.core.idempotency import IdempotencyMiddleware

# Settings initialized with environment
settings = get_settings()
logger = setup_logging(
    service_name="secure-control-plane-backend",
    environment=settings.app_env,
    log_level=settings.log_level,
)


async def _run_startup_migrations() -> None:
    """
    Safely applies any pending schema changes to the SQLite database at startup.
    This avoids breaking the server when model columns are added without a full migration.
    Only adds columns that don't exist yet — never destructive.
    """
    from sqlalchemy import text
    
    # List of (table, column, type) tuples that must exist
    required_columns = [
        ("users", "github_user_id", "VARCHAR(100)"),
        ("users", "google_user_id", "VARCHAR(100)"),
        ("users", "chatgpt_user_id", "VARCHAR(100)"),
        ("users", "chatgpt_issuer", "VARCHAR(255)"),
        ("users", "avatar_url", "VARCHAR(500)"),
        ("users", "auth_provider", "VARCHAR(50) DEFAULT 'oauth'"),
        ("github_security_jobs", "job_number", "VARCHAR(50)"),
        ("github_security_jobs", "job_name", "VARCHAR(100)"),
        ("github_security_jobs", "job_type", "VARCHAR(50)"),
        ("github_security_jobs", "duration_str", "VARCHAR(50)"),
        ("github_security_jobs", "triggered_by", "VARCHAR(50)"),
        ("github_security_jobs", "findings_count", "INTEGER"),
        ("github_security_jobs", "scan_summary", "JSON"),
        ("github_security_jobs", "findings_by_category", "JSON"),
        ("github_security_jobs", "recent_logs", "JSON"),
        ("security_findings", "status", "VARCHAR(50) DEFAULT 'open'"),
        ("security_findings", "category", "VARCHAR(100)"),
        ("security_findings", "line_start", "INTEGER"),
        ("security_findings", "line_end", "INTEGER"),
        ("security_findings", "detected_at", "TIMESTAMP"),
        ("security_findings", "resolved_at", "TIMESTAMP"),
        ("security_findings", "assigned_to", "VARCHAR(255)"),
        ("security_findings", "updated_at", "TIMESTAMP"),
        ("security_findings", "project_id", "VARCHAR(36)"),
        ("security_findings", "organization_id", "VARCHAR(36)"),
        ("security_findings", "repository_id", "VARCHAR(36)"),
        ("security_findings", "repository", "VARCHAR(255)"),
        ("security_findings", "branch", "VARCHAR(255)"),
        ("security_findings", "pull_request_id", "VARCHAR(255)"),
        ("security_findings", "commit_sha", "VARCHAR(100)"),
        ("security_findings", "author", "VARCHAR(255)"),
        ("security_findings", "cwe_id", "VARCHAR(100)"),
        ("security_findings", "owasp_category", "VARCHAR(150)"),
        ("security_findings", "confidence", "VARCHAR(50) DEFAULT 'HIGH'"),
        ("security_findings", "remediation", "TEXT"),
        ("security_findings", "first_seen_at", "TIMESTAMP"),
        ("security_findings", "resolved_by", "VARCHAR(255)"),
        ("security_policies", "organization_id", "VARCHAR(36)"),
        ("security_policies", "domain", "VARCHAR(50) DEFAULT 'APPLICATION'"),
        ("security_policies", "review_date", "TIMESTAMP"),
        ("security_policies", "tags", "JSON"),
        ("security_policy_versions", "status", "VARCHAR(50) DEFAULT 'ACTIVE'"),
        ("security_policy_versions", "policy_content_hash", "VARCHAR(64)"),
        ("security_policy_versions", "policy_language", "VARCHAR(50) DEFAULT 'KAVACH_DSL'"),
        ("security_policy_versions", "reviewer_id", "VARCHAR(36)"),
        ("security_policy_versions", "approver_id", "VARCHAR(36)"),
        ("security_policy_versions", "approved_at", "TIMESTAMP"),
        ("security_policy_versions", "effective_from", "TIMESTAMP"),
        ("security_policy_versions", "effective_until", "TIMESTAMP"),
        ("users", "is_verified", "BOOLEAN DEFAULT 0"),
        ("users", "verification_token", "VARCHAR(255)"),
        ("users", "verification_sent_at", "TIMESTAMP"),
        ("users", "mfa_enabled", "BOOLEAN DEFAULT 0"),
        ("users", "mfa_secret", "VARCHAR(255)"),
        ("users", "mfa_recovery_codes", "JSON"),
        ("users", "mfa_trusted_devices", "JSON"),
        ("users", "is_locked", "BOOLEAN DEFAULT 0"),
        ("users", "locked_until", "TIMESTAMP"),
        ("users", "failed_login_attempts", "INTEGER DEFAULT 0"),
        ("users", "password_reset_token", "VARCHAR(255)"),
        ("users", "password_reset_sent_at", "TIMESTAMP"),
        ("users", "active_sessions", "JSON"),
        ("users", "login_history", "JSON"),
        ("users", "onboarding_completed", "BOOLEAN DEFAULT 0"),
        ("users", "onboarding_state", "JSON"),
        ("users", "completed_tours", "JSON"),
        ("users", "default_workspace_id", "VARCHAR(36)"),
        ("users", "default_project_id", "VARCHAR(36)"),
        ("oauth_clients", "client_type", "VARCHAR(50) DEFAULT 'dynamic'"),
        ("oauth_clients", "metadata_url", "VARCHAR(1000)"),
        ("oauth_clients", "supported_auth_methods", "JSON"),
        ("oauth_clients", "jwks_uri", "VARCHAR(1000)"),
        ("oauth_clients", "jwks", "JSON"),
        ("oauth_clients", "is_verified", "BOOLEAN DEFAULT 0"),
        ("oauth_authorization_codes", "resource", "VARCHAR(500)"),
        ("oauth_authorization_codes", "nonce", "VARCHAR(255)"),
        ("oauth_authorization_codes", "organization_id", "VARCHAR(36)"),
        ("oauth_authorization_codes", "workspace_id", "VARCHAR(36)"),
        ("oauth_authorization_codes", "project_id", "VARCHAR(36)"),
        ("oauth_tokens", "authorization_code_id", "VARCHAR(36)"),
        ("oauth_tokens", "token_family_id", "VARCHAR(36)"),
        ("oauth_tokens", "parent_token_id", "VARCHAR(36)"),
        ("oauth_tokens", "client_name", "VARCHAR(255)"),
        ("oauth_tokens", "organization_id", "VARCHAR(36)"),
        ("oauth_tokens", "workspace_id", "VARCHAR(36)"),
        ("oauth_tokens", "project_id", "VARCHAR(36)"),
        ("oauth_tokens", "resource", "VARCHAR(500)"),
        ("oauth_tokens", "last_used_at", "TIMESTAMP"),
        ("oauth_tokens", "user_agent", "VARCHAR(500)"),
        ("oauth_tokens", "ip_address", "VARCHAR(100)"),
        ("oauth_pending_transactions", "selected_workspace_id", "VARCHAR(36)"),
        ("oauth_pending_transactions", "nonce", "VARCHAR(255)"),
        ("oauth_pending_transactions", "prompt", "VARCHAR(100)"),
        ("oauth_pending_transactions", "error_message", "TEXT"),
        ("organizations", "domain", "VARCHAR(255)"),
        ("organizations", "description", "TEXT"),
        ("organizations", "logo_url", "VARCHAR(500)"),
        ("organizations", "is_maintenance", "BOOLEAN DEFAULT 0"),
        ("organizations", "data_retention_days", "INTEGER DEFAULT 90"),
        ("organization_subscriptions", "price_per_month", "FLOAT DEFAULT 0.0"),
        ("organization_subscriptions", "max_repositories", "INTEGER DEFAULT 5"),
        ("organization_subscriptions", "used_repositories", "INTEGER DEFAULT 0"),
        ("organization_subscriptions", "max_scan_minutes", "INTEGER DEFAULT 1000"),
        ("organization_subscriptions", "used_scan_minutes", "INTEGER DEFAULT 0"),
        ("organization_subscriptions", "max_storage_gb", "INTEGER DEFAULT 50"),
        ("organization_subscriptions", "used_storage_gb", "INTEGER DEFAULT 0"),
        ("organization_subscriptions", "max_api_calls", "INTEGER DEFAULT 10000"),
        ("organization_subscriptions", "used_api_calls", "INTEGER DEFAULT 0"),
        ("organization_subscriptions", "max_runner_nodes", "INTEGER DEFAULT 2"),
        ("organization_subscriptions", "used_runner_nodes", "INTEGER DEFAULT 0"),
        ("organization_subscriptions", "dedicated_runners", "BOOLEAN DEFAULT 0"),
        ("organization_subscriptions", "ai_remediation", "BOOLEAN DEFAULT 0"),
        ("organization_subscriptions", "sso_saml", "BOOLEAN DEFAULT 0"),
        ("organization_subscriptions", "subscription_plan_id", "VARCHAR(36)"),
        ("background_tasks", "organization_id", "VARCHAR(36)"),
        ("background_tasks", "tenant_name", "VARCHAR(255)"),
        ("background_tasks", "provision_type", "VARCHAR(100)"),
        ("background_tasks", "retry_count", "INTEGER DEFAULT 0"),
        ("audit_events", "organization_id", "VARCHAR(36)"),
        ("feature_catalog", "module", "VARCHAR(100) DEFAULT 'Code Security'"),
        ("feature_catalog", "status", "VARCHAR(50) DEFAULT 'ENABLED'"),
        ("feature_catalog", "scope", "VARCHAR(50) DEFAULT 'GLOBAL'"),
        ("feature_catalog", "show_in_ui", "BOOLEAN DEFAULT 1"),
        ("feature_catalog", "requires_org_setup", "BOOLEAN DEFAULT 0"),
        ("feature_catalog", "menu_location", "VARCHAR(100) DEFAULT 'Security'"),
        ("feature_catalog", "icon", "VARCHAR(100) DEFAULT 'Shield'"),
        ("feature_catalog", "config_schema", "JSON"),
        ("feature_catalog", "default_config", "JSON"),
        ("feature_catalog", "external_dependencies", "JSON"),
        ("feature_catalog", "plan_availability", "JSON"),
        ("projects", "environment", "VARCHAR(50) DEFAULT 'production'"),
        ("projects", "application_type", "VARCHAR(100) DEFAULT 'web_service'"),
        ("projects", "default_branch", "VARCHAR(100) DEFAULT 'main'"),
        ("projects", "deleted_at", "TIMESTAMP"),
        ("workspaces", "owner_id", "VARCHAR(36)"),
        ("workspaces", "workspace_type", "VARCHAR(50) DEFAULT 'ORGANIZATION'"),
        ("workspaces", "default_branch", "VARCHAR(100) DEFAULT 'main'"),
        ("projects", "workspace_id", "VARCHAR(36)"),
        ("projects", "organization_id", "VARCHAR(36)"),
        ("github_installations", "workspace_id", "VARCHAR(36)"),
        ("github_installations", "connected_by_user_id", "VARCHAR(36)"),
        ("github_installations", "app_id", "VARCHAR(50)"),
        ("github_installations", "last_synced_at", "TIMESTAMP"),
        ("github_repositories", "workspace_id", "VARCHAR(36)"),
        ("audit_events", "workspace_id", "VARCHAR(36)"),
        ("container_registries", "registry_type", "VARCHAR(50) DEFAULT 'Cloud'"),
        ("container_registries", "images_count", "INTEGER DEFAULT 0"),
        ("container_registries", "repositories_count", "INTEGER DEFAULT 0"),
        ("container_registries", "last_synced_at", "TIMESTAMP"),
        ("container_registries", "sync_status", "VARCHAR(50) DEFAULT 'SUCCESSFUL'"),
        ("kubernetes_clusters", "nodes_count", "INTEGER DEFAULT 0"),
        ("kubernetes_clusters", "namespaces_count", "INTEGER DEFAULT 0"),
        ("kubernetes_clusters", "last_synced_at", "TIMESTAMP"),
        ("kubernetes_clusters", "health_status", "VARCHAR(50) DEFAULT 'Healthy'"),
        ("kubernetes_workloads", "risk_level", "VARCHAR(50) DEFAULT 'Low'"),
        ("kubernetes_workloads", "findings_count", "INTEGER DEFAULT 0"),
        ("kubernetes_workloads", "cluster_name", "VARCHAR(255)"),
        ("kubernetes_workloads", "pods_formatted", "VARCHAR(50) DEFAULT '1/1'"),
        ("kubernetes_security_observations", "category", "VARCHAR(100) DEFAULT 'Misconfigurations'"),
        ("kubernetes_security_observations", "remediation", "TEXT"),
        ("github_repositories", "project_id", "VARCHAR(36)"),
        ("github_repositories", "installation_id", "VARCHAR(36)"),
        ("github_repositories", "github_repository_id", "BIGINT"),
        ("github_repositories", "owner", "VARCHAR(255)"),
        ("github_repositories", "name", "VARCHAR(255)"),
        ("github_repositories", "full_name", "VARCHAR(512)"),
        ("github_repositories", "default_branch", "VARCHAR(100) DEFAULT 'main'"),
        ("github_repositories", "private", "BOOLEAN DEFAULT 0"),
        ("github_repositories", "html_url", "VARCHAR(1000)"),
        ("github_repositories", "clone_url", "VARCHAR(1000)"),
        ("github_repositories", "ssh_url", "VARCHAR(1000)"),
        ("github_repositories", "visibility", "VARCHAR(50) DEFAULT 'public'"),
        ("github_repositories", "archived", "BOOLEAN DEFAULT 0"),
        ("github_repositories", "permissions", "JSON"),
        ("github_repositories", "last_synced_at", "TIMESTAMP"),
        ("github_repositories", "created_at", "TIMESTAMP"),
        ("github_repositories", "updated_at", "TIMESTAMP"),
        ("github_security_jobs", "project_id", "VARCHAR(36)"),
        ("github_security_jobs", "repository_id", "VARCHAR(36)"),
        ("github_security_jobs", "webhook_event_id", "VARCHAR(36)"),
        ("github_security_jobs", "event_type", "VARCHAR(100)"),
        ("github_security_jobs", "commit_sha", "VARCHAR(100)"),
        ("github_security_jobs", "branch", "VARCHAR(255)"),
        ("github_security_jobs", "pull_request_number", "INTEGER"),
        ("github_security_jobs", "status", "VARCHAR(50) DEFAULT 'QUEUED'"),
        ("github_security_jobs", "scan_id", "VARCHAR(36)"),
        ("github_security_jobs", "decision_id", "VARCHAR(36)"),
        ("github_security_jobs", "check_run_id", "BIGINT"),
        ("github_security_jobs", "error_message", "TEXT"),
        ("github_security_jobs", "started_at", "TIMESTAMP"),
        ("github_security_jobs", "completed_at", "TIMESTAMP"),
        ("github_security_jobs", "job_number", "VARCHAR(50)"),
        ("github_security_jobs", "job_name", "VARCHAR(100)"),
        ("github_security_jobs", "job_type", "VARCHAR(50)"),
        ("github_security_jobs", "duration_str", "VARCHAR(50)"),
        ("github_security_jobs", "triggered_by", "VARCHAR(50)"),
        ("github_security_jobs", "findings_count", "INTEGER"),
        ("github_security_jobs", "scan_summary", "JSON"),
        ("github_security_jobs", "findings_by_category", "JSON"),
        ("github_security_jobs", "recent_logs", "JSON"),
        ("github_security_jobs", "current_stage", "VARCHAR(255)"),
        ("github_security_jobs", "current_stage_index", "INTEGER"),
        ("github_security_jobs", "total_stages", "INTEGER"),
        ("github_security_jobs", "stage_progress", "INTEGER"),
        ("github_security_jobs", "files_scanned", "INTEGER"),
        ("github_security_jobs", "rules_evaluated", "INTEGER"),
        ("github_security_jobs", "created_at", "TIMESTAMP"),
        ("github_security_jobs", "updated_at", "TIMESTAMP"),
        ("api_security_scans", "scan_config", "JSON"),
        ("api_security_scans", "tests_skipped", "INTEGER"),
        ("api_security_scans", "tests_errored", "INTEGER"),
        ("users", "hubspot_contact_id", "VARCHAR(100)"),
        ("users", "hubspot_sync_status", "VARCHAR(50) DEFAULT 'PENDING'"),
        ("users", "last_hubspot_sync_at", "TIMESTAMP"),
        ("organizations", "hubspot_company_id", "VARCHAR(100)"),
        ("organizations", "hubspot_sync_status", "VARCHAR(50) DEFAULT 'PENDING'"),
        ("organizations", "last_hubspot_sync_at", "TIMESTAMP"),
        ("sales_leads", "hubspot_contact_id", "VARCHAR(100)"),
        ("sales_leads", "hubspot_deal_id", "VARCHAR(100)"),
        ("sales_leads", "hubspot_sync_status", "VARCHAR(50) DEFAULT 'PENDING'"),
        ("sales_demo_requests", "hubspot_contact_id", "VARCHAR(100)"),
        ("sales_demo_requests", "hubspot_deal_id", "VARCHAR(100)"),
        ("credit_accounts", "billing_company", "VARCHAR(255)"),
        ("credit_accounts", "billing_address", "VARCHAR(500)"),
        ("credit_accounts", "tax_id", "VARCHAR(100)"),
        ("credit_accounts", "auto_renew", "BOOLEAN DEFAULT TRUE"),
        ("credit_accounts", "cancel_at_period_end", "BOOLEAN DEFAULT FALSE"),
        ("credit_accounts", "stripe_customer_id", "VARCHAR(255)"),
        ("credit_accounts", "stripe_payment_method_id", "VARCHAR(255)"),
        ("credit_accounts", "last_payment_reference", "VARCHAR(255)"),
        ("credit_accounts", "last_payment_provider", "VARCHAR(50)"),
        ("attack_pentests", "project_name", "VARCHAR(255)"),
        ("attack_pentests", "organization_name", "VARCHAR(255)"),
        ("attack_pentests", "categories", "JSON"),
        ("attack_pentests", "testing_approach", "VARCHAR(32) DEFAULT 'black_box'"),
        ("attack_pentests", "target_kind", "VARCHAR(32) DEFAULT 'domain'"),
        ("attack_pentests", "target_value", "VARCHAR(512)"),
        ("attack_pentests", "repository_id", "VARCHAR(64)"),
        ("attack_pentests", "branch", "VARCHAR(128) DEFAULT 'main'"),
        ("attack_pentests", "execution_profile", "VARCHAR(32) DEFAULT 'balanced'"),
        ("attack_pentests", "max_concurrency", "INTEGER DEFAULT 4"),
        ("attack_pentests", "rate_limit_rps", "INTEGER DEFAULT 25"),
        ("attack_pentests", "non_destructive_only", "BOOLEAN DEFAULT 1"),
        ("attack_pentests", "pause_on_5xx", "BOOLEAN DEFAULT 1"),
        ("attack_pentests", "maintenance_window_only", "BOOLEAN DEFAULT 0"),
        ("attack_pentests", "selected_test_ids", "JSON"),
        ("attack_pentests", "excluded_assets", "JSON"),
        ("attack_pentests", "notification_settings", "JSON"),
        ("attack_pentests", "current_step", "INTEGER DEFAULT 1"),
        ("attack_pentests", "current_stage", "VARCHAR(64) DEFAULT 'DRAFT'"),
        ("attack_pentests", "progress_percentage", "INTEGER DEFAULT 0"),
        ("attack_pentests", "posture_score", "INTEGER"),
        ("attack_pentests", "paused_at", "TIMESTAMP"),
        ("attack_findings", "pentest_id", "VARCHAR(36)"),
        ("attack_findings", "cwe_id", "VARCHAR(64)"),
        ("attack_findings", "owasp_category", "VARCHAR(128)"),
        ("attack_findings", "confidence", "VARCHAR(32) DEFAULT 'HIGH'"),
        ("attack_findings", "verification_status", "VARCHAR(32) DEFAULT 'NEEDS_REVIEW'"),
        ("attack_findings", "affected_endpoint", "VARCHAR(512)"),
        ("attack_findings", "affected_role", "VARCHAR(128)"),
        ("attack_findings", "technical_explanation", "TEXT"),
        ("attack_findings", "expected_behavior", "TEXT"),
        ("attack_findings", "observed_behavior", "TEXT"),
        ("attack_findings", "business_impact", "TEXT"),
        ("attack_findings", "original_code", "TEXT"),
        ("attack_findings", "patched_code", "TEXT"),
        ("attack_findings", "patch_diff", "TEXT"),
        ("attack_findings", "remediation_status", "VARCHAR(32) DEFAULT 'NONE'"),
        ("attack_findings", "pr_url", "VARCHAR(512)"),
        ("attack_findings", "pr_number", "INTEGER"),
        ("attack_findings", "pr_branch", "VARCHAR(255)"),
        ("attack_findings", "retest_history_json", "JSON"),
        # Pentest execution tables
        ("pentest_target_verifications", "id", "VARCHAR(36)"),
        ("pentest_identities", "last_tested_at", "TIMESTAMP"),
        ("pentest_identities", "verification_detail", "TEXT"),
        ("pentest_agent_executions", "duration_ms", "INTEGER DEFAULT 0"),
        ("pentest_agent_executions", "summary", "TEXT"),
        ("pentest_agent_executions", "details_json", "JSON"),
        ("pentest_execution_logs", "metadata_json", "JSON"),
        ("attack_pentests", "scope", "JSON"),
        ("attack_pentests", "rules_of_engagement", "JSON"),
        ("attack_pentests", "test_modules", "JSON"),
        ("attack_pentests", "requires_approval", "BOOLEAN DEFAULT 0"),
        ("attack_pentests", "approved_by", "VARCHAR(128)"),
        ("attack_pentests", "approved_at", "TIMESTAMP"),
        ("attack_pentests", "findings_count", "INTEGER DEFAULT 0"),
        ("attack_pentests", "attack_paths_count", "INTEGER DEFAULT 0"),
        ("attack_pentests", "executive_summary", "TEXT"),
        ("attack_pentests", "launched_at", "TIMESTAMP"),
        ("attack_pentests", "completed_at", "TIMESTAMP"),
        ("attack_findings", "related_code", "JSON"),
        ("attack_findings", "related_cloud_resource", "JSON"),
        ("attack_findings", "related_runtime_event", "JSON"),
        ("attack_findings", "retest_status", "VARCHAR(32) DEFAULT 'NONE'"),
        ("attack_findings", "verification_evidence_id", "VARCHAR(36)"),
        # Phase 1 — AttackPentest scope enforcement columns
        ("attack_pentests", "emergency_stopped", "BOOLEAN DEFAULT 0"),
        ("attack_pentests", "emergency_stop_reason", "TEXT"),
        ("attack_pentests", "lease_id", "VARCHAR(64)"),
        ("attack_pentests", "lease_revoked_at", "TIMESTAMP"),
        ("attack_pentests", "execution_status", "VARCHAR(32)"),
        ("attack_pentests", "request_budget_max", "INTEGER DEFAULT 5000"),
        ("attack_pentests", "request_budget_used", "INTEGER DEFAULT 0"),
        ("attack_pentests", "max_delegation_depth", "INTEGER DEFAULT 4"),
        # Phase 1 — AttackFindingRecord lifecycle columns
        ("attack_findings", "lifecycle_status", "VARCHAR(32) DEFAULT 'CANDIDATE'"),
        ("attack_findings", "dedup_fingerprint", "VARCHAR(64)"),
        ("attack_findings", "cvss_score", "FLOAT"),
        ("attack_findings", "cvss_vector", "VARCHAR(128)"),
        ("attack_findings", "discovery_agent", "VARCHAR(64)"),
        ("attack_findings", "independent_validator_agent", "VARCHAR(64)"),
        ("attack_findings", "tool_execution_id", "VARCHAR(64)"),
    ]
    
    try:
        from app.models.base import Base
        import app.models  # ensure all models including QA are registered
        async with engine.begin() as conn:
            await conn.run_sync(Base.metadata.create_all)
            
            # Cache table columns to avoid repetitive queries (dialect-aware for SQLite and PostgreSQL)
            table_columns_cache: dict = {}
            is_sqlite = conn.dialect.name == "sqlite"
            is_postgres = conn.dialect.name == "postgresql"
            for table, col, col_type in required_columns:
                if table not in table_columns_cache:
                    if is_sqlite:
                        result = await conn.execute(text(f"PRAGMA table_info({table})"))
                        table_columns_cache[table] = [row[1] for row in result.fetchall()]
                    elif is_postgres:
                        result = await conn.execute(
                            text("SELECT column_name FROM information_schema.columns WHERE table_name = :t"),
                            {"t": table},
                        )
                        table_columns_cache[table] = [row[0] for row in result.fetchall()]
                    else:
                        table_columns_cache[table] = []
                if col not in table_columns_cache[table]:
                    try:
                        await conn.execute(text(f"ALTER TABLE {table} ADD COLUMN {col} {col_type}"))
                        table_columns_cache[table].append(col)
                        logger.info(f"[startup-migration] Added column {col} to {table}")
                    except Exception as col_err:
                        logger.debug(f"[startup-migration] Column {col} on {table}: {col_err}")
    except Exception as exc:
        # Log but don't crash — table may not exist yet (first run before alembic)
        logger.warning(f"[startup-migration] Could not apply schema patch: {exc}")



@asynccontextmanager
async def lifespan(app: FastAPI) -> AsyncGenerator[None, None]:
    """Manages application startup and graceful shutdown lifecycles."""
    logger.info(
        f"Starting {settings.app_name} in {settings.app_env} mode",
        extra={"event": "startup", "version": "1.0.0"},
    )
    try:
        await asyncio.wait_for(_run_startup_migrations(), timeout=25.0)
    except Exception as exc:
        logger.warning(f"[startup] Startup migrations timed out or non-fatal error: {exc}")
    try:
        await asyncio.wait_for(reconcile_interrupted_tasks(), timeout=15.0)
    except Exception as exc:
        logger.warning(f"[startup] Task reconciliation timed out or non-fatal error: {exc}")
    try:
        start_task_worker()
    except Exception as exc:
        logger.warning(f"[startup] Could not start task worker: {exc}")
    yield
    logger.info("Initiating application shutdown", extra={"event": "shutdown"})
    await stop_task_worker()
    await close_db_connection()
    logger.info("Application shutdown complete", extra={"event": "shutdown_complete"})


class RequestAuditMiddleware(BaseHTTPMiddleware):
    """Assigns unique request correlation ID, attaches it to response headers, and logs duration."""

    async def dispatch(self, request: Request, call_next) -> Response:
        request_id = request.headers.get("X-Request-ID", str(uuid.uuid4()))
        request.state.request_id = request_id

        start_time = time.perf_counter()
        response = await call_next(request)
        duration_ms = round((time.perf_counter() - start_time) * 1000, 2)

        response.headers["X-Request-ID"] = request_id

        # Log request metrics
        logger.info(
            f"{request.method} {request.url.path} -> {response.status_code} ({duration_ms}ms)",
            extra={
                "event": "http_request",
                "request_id": request_id,
                "method": request.method,
                "path": request.url.path,
                "status_code": response.status_code,
                "duration_ms": duration_ms,
            },
        )
        return response


def create_application() -> FastAPI:
    """Factory creating and configuring the primary FastAPI control-plane application."""
    app = FastAPI(
        title="SecureAI Control Plane API",
        description=(
            "Deterministic Security Guard and Runtime Control Plane for AI Coding Agents and Engineering Workflows.\n\n"
            "Architecture principle: LLM proposes. Deterministic security systems decide. Runtime evidence proves."
        ),
        version="1.0.0",
        docs_url="/docs",
        redoc_url="/redoc",
        openapi_url="/openapi.json",
        lifespan=lifespan,
    )

    # Register audit middleware (outermost)
    app.add_middleware(RequestAuditMiddleware)

    # Register payload compression (Point 8: Large payloads bina compression)
    app.add_middleware(GZipMiddleware, minimum_size=1000)

    # Register rate limiting & idempotency middleware (Mistakes #83, #84)
    app.add_middleware(IdempotencyMiddleware)
    app.add_middleware(RateLimitingMiddleware)

    # Configure CORS: Allow verified Kavach domains, localhost dev ports, and trusted AI client origins
    origin_regex = (
        r"^https://([a-z0-9-]+\.)*kavachsecurity\.me$"
        r"|^https://([a-z0-9-]+\.)*onrender\.com$"
        r"|^https://(chatgpt\.com|chat\.openai\.com|claude\.ai|grok\.com|x\.ai)$"
        r"|^https?://(localhost|127\.0\.0\.1)(:\d+)?$"
    )

    app.add_middleware(
        CORSMiddleware,
        allow_origins=settings.cors_origins,
        allow_origin_regex=origin_regex,
        allow_credentials=True,
        allow_methods=["*"],
        allow_headers=["*"],
    )

    # Register centralized exception handlers
    register_exception_handlers(app)

    # Root entrypoint redirect to API documentation
    @app.get("/", include_in_schema=False)
    def root_entry():
        from fastapi.responses import RedirectResponse
        return RedirectResponse(url="/docs")

    # Centralized liveness & readiness probes (Mistake #94)
    @app.get("/health", tags=["Health & Readiness"], summary="Root liveness check")
    @app.get("/healthz", tags=["Health & Readiness"], summary="Kubernetes/Render liveness check")
    @app.get("/api/health", tags=["Health & Readiness"], summary="API liveness check")
    @app.get("/api/healthz", tags=["Health & Readiness"], summary="API healthz check")
    def root_health():
        return {"status": "healthy", "service": "secure-control-plane-backend", "version": "1.0.0"}

    @app.get("/ready", tags=["Health & Readiness"], summary="Root readiness check")
    async def root_ready(response: Response):
        """Verifies database connectivity before declaring service ready to accept traffic."""
        db_res = await check_database_connection()
        is_healthy = db_res.get("healthy", False)
        if not is_healthy:
            response.status_code = 503
            return {
                "status": "not_ready",
                "service": "secure-control-plane-backend",
                "version": "1.0.0",
                "dependencies": {
                    "database": {
                        "status": "unhealthy",
                        "latency_ms": db_res.get("latency_ms"),
                        "details": db_res.get("details"),
                    }
                },
            }
        return {
            "status": "ready",
            "service": "secure-control-plane-backend",
            "version": "1.0.0",
            "dependencies": {
                "database": {
                    "status": "healthy",
                    "latency_ms": db_res.get("latency_ms"),
                }
            },
        }

    # Root-level GitHub App OAuth & Webhook Callbacks (as configured in GitHub App)
    from app.api.v1.github import github_installation_callback, receive_github_webhook_standard
    app.add_api_route(
        "/integrations/github/callback",
        github_installation_callback,
        methods=["GET"],
        include_in_schema=True,
        tags=["GitHub Integration Root Callbacks"],
    )
    app.add_api_route(
        "/webhooks/github",
        receive_github_webhook_standard,
        methods=["POST"],
        include_in_schema=True,
        tags=["GitHub Webhook Root"],
    )
    app.add_api_route(
        "/integrations/github/webhooks",
        receive_github_webhook_standard,
        methods=["POST"],
        include_in_schema=True,
        tags=["GitHub Webhook Root"],
    )

    # Root-level Google OAuth Callback (matching GitHub Integration pattern)
    from app.api.v1.auth import google_oauth_redirect_callback
    app.add_api_route(
        "/integrations/google/callback",
        google_oauth_redirect_callback,
        methods=["GET"],
        include_in_schema=True,
        tags=["Google Integration Root Callbacks"],
    )

    # Root-level MCP Gateway Endpoints (Streamable HTTP & SSE for Claude Connectors & AI Agents)
    from app.api.v1.mcp import mcp_unified_endpoint, mcp_sse_transport
    app.add_api_route(
        "/mcp",
        mcp_unified_endpoint,
        methods=["GET", "POST", "DELETE", "OPTIONS", "HEAD"],
        include_in_schema=True,
        tags=["MCP Root Gateway"],
    )
    app.add_api_route(
        "/sse",
        mcp_sse_transport,
        methods=["GET"],
        include_in_schema=True,
        tags=["MCP Root Gateway"],
    )

    # Root-level OAuth 2.1, Discovery, & SSO Endpoints (RFC 9207, RFC 8414, RFC 7591, OIDC)
    from app.api.v1.oauth import router as oauth_router
    app.include_router(oauth_router)

    # Include versioned API routers (/api/v1/...)
    app.include_router(main_router, prefix="/api")

    return app


# Trigger route reload: 2026-10-19 01:28:30 Auto-Migration & Schema-Safe Connect
app = create_application()
