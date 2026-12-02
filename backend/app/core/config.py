import json
import os
from functools import lru_cache
from typing import Any, List, Union, Optional
from pydantic import Field, field_validator
from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    """Centralized application settings loaded from environment variables."""

    model_config = SettingsConfigDict(
        env_file=(".env", "backend/.env"),
        env_file_encoding="utf-8",
        extra="ignore",
        case_sensitive=False,
    )

    # Application settings
    app_name: str = Field(default="SecureAI Control Plane", description="Human-readable application name")
    app_env: str = Field(default="development", description="Runtime environment: development | staging | production")
    app_host: str = Field(default="0.0.0.0", description="Host to bind server")
    app_port: int = Field(default=8000, description="Port to bind server")
    api_v1_prefix: str = Field(default="/api/v1", description="Prefix for v1 REST endpoints")
    public_app_url: str = Field(default="http://localhost:8000", description="Public URL for frontend portal or local API")
    mcp_base_url: Optional[str] = Field(default=None, description="Explicit base URL for MCP gateway endpoints (e.g. http://localhost:8000)")
    log_level: str = Field(default="INFO", description="Logging verbosity")

    # MCP Gateway settings
    mcp_enabled: bool = Field(default=True, description="Enable Kavach MCP Security Gateway")
    mcp_server_name: str = Field(default="kavach-security-gateway", description="Canonical MCP server name")
    mcp_server_version: str = Field(default="2.5.0", description="MCP server version")
    mcp_transport: str = Field(default="streamable-http", description="Primary MCP transport protocol")
    mcp_session_ttl_seconds: int = Field(default=3600, description="MCP session TTL in seconds")

    # Security settings
    jwt_secret: str = Field(
        default="development-secret-key-change-in-production-min-32-chars-long",
        description="Secret key for signing tokens",
    )
    jwt_algorithm: str = Field(default="HS256", description="JWT hashing algorithm")
    access_token_expire_minutes: int = Field(default=10080, description="Access token expiration window (7 days)")
    oauth_rsa_private_key: Optional[str] = Field(default=None, description="Optional PEM-encoded RSA private key for OAuth 2.1 RS256 JWTs")
    oauth_rsa_public_key: Optional[str] = Field(default=None, description="Optional PEM-encoded RSA public key for OAuth 2.1 JWKS")
    oauth_rsa_key_id: Optional[str] = Field(default=None, description="Optional key ID (kid) for OAuth 2.1 JWKS")
    oauth_access_token_ttl_seconds: int = Field(default=3600, description="OAuth 2.1 access token lifetime in seconds")
    oauth_refresh_token_ttl_days: int = Field(default=30, description="OAuth 2.1 refresh token lifetime in days")

    # Database settings
    postgres_user: str = Field(default="postgres", description="PostgreSQL username")
    postgres_password: str = Field(default="secure_dev_password", description="PostgreSQL password")
    postgres_db: str = Field(default="secure_control_plane", description="PostgreSQL database name")
    postgres_host: str = Field(default="localhost", description="PostgreSQL host")
    postgres_port: int = Field(default=5432, description="PostgreSQL port")
    database_url: Optional[str] = Field(
        default=None,
        description="Database connection URL from environment",
    )
    mongodb_url: Optional[str] = Field(
        default=None,
        description="MongoDB connection string for Thing Code & system persistence from environment",
    )
    mongodb_db_name: str = Field(default="secure_control_plane", description="MongoDB database name")
    sql_database_url: str = Field(
        default="sqlite+aiosqlite:///backend/dev.db",
        description="Fallback relational SQLite/PostgreSQL connection string",
    )

    # Mail / Invitation SMTP Configuration (Loaded from environment)
    mail_username: Optional[str] = Field(default=None, description="SMTP username / email from environment")
    mail_password: Optional[str] = Field(default=None, description="SMTP password / app password from environment")
    mail_default_sender: Optional[str] = Field(default=None, description="Default sender address")
    mail_alerts_sender: str = Field(default="alerts@kavachsecurity.me", description="Security alerts sender address")
    mail_server: str = Field(default="smtp.gmail.com", description="SMTP server host")
    mail_port: int = Field(default=587, description="SMTP server port")
    mail_starttls: bool = Field(default=True, description="Enable STARTTLS for SMTP")
    mail_ssl_tls: bool = Field(default=False, description="Enable SSL/TLS directly for SMTP")
    resend_api_key: Optional[str] = Field(default=None, description="Optional Resend HTTPS API key for transactional email delivery")
    support_notification_email: Optional[str] = Field(default=None, description="Inbox receiving Contact & Support ticket alerts")
    founder_name: str = Field(default="Mayur Bharvad", description="Founder display name for welcome and executive emails")
    founder_title: str = Field(default="Founder, Kavach Security", description="Founder signature title")
    founder_email: Optional[str] = Field(default=None, description="Optional founder reply-to email address")
    founder_superadmin_emails: Union[List[str], str] = Field(
        default="admin@kavachsecurity.me,mkbharvad7174@gmail.com,mkbharvad534@gmail.com,mkbharvad8080@gmail.com,mayurbharvad7174@gmail.com,mayur.k@seculayer.io,mayur.k.bharvad@gmail.com,dev@antigravity.security",
        description="Verified email allowlist for Founder SuperAdmin platform access",
    )

    @field_validator("semgrep_bin", "gitleaks_bin", "trivy_bin", "osv_bin", "checkov_bin", "syft_bin", mode="before")
    @classmethod
    def sanitize_scanner_bin(cls, v: Optional[str]) -> str:
        if not v:
            return ""
        import sys, os
        # If running on Linux/Render and received a Windows-style path (e.g., C:\tools\scanners\gitleaks.exe)
        if sys.platform != "win32" and (":\\" in v or ":/" in v or v.lower().endswith(".exe") or "\\" in v):
            basename = os.path.basename(v.replace("\\", "/"))
            if basename.lower().endswith(".exe"):
                basename = basename[:-4]
            return basename
        return v

    # CORS settings
    cors_origins: Union[List[str], str] = Field(
        default=[
            "http://localhost:3000",
            "http://127.0.0.1:3000",
            "http://localhost:3001",
            "http://127.0.0.1:3001",
            "http://localhost:3002",
            "http://127.0.0.1:3002",
            "http://localhost:5173",
            "http://127.0.0.1:5173",
            "http://localhost:8000",
            "http://127.0.0.1:8000",
        ],
        description="Allowed CORS origin domains",
    )

    @field_validator("cors_origins", mode="before")
    @classmethod
    def assemble_cors_origins(cls, v: Union[str, List[str]]) -> List[str]:
        origins: List[str] = []
        if isinstance(v, str):
            if v.startswith("[") and v.endswith("]"):
                try:
                    parsed = json.loads(v)
                    if isinstance(parsed, list):
                        origins = [str(i).strip() for i in parsed if str(i).strip()]
                except Exception:
                    origins = [i.strip() for i in v.split(",") if i.strip()]
            else:
                origins = [i.strip() for i in v.split(",") if i.strip()]
        elif isinstance(v, (list, set)):
            origins = [str(i).strip() for i in v if str(i).strip()]

        # Only append production domains if running in production mode
        if os.environ.get("APP_ENV", "development").lower() == "production":
            essential = [
                "https://kavachsecurity.me",
                "https://www.kavachsecurity.me",
                "https://app.kavachsecurity.me",
                "https://api.kavachsecurity.me",
            ]
            for e in essential:
                if e not in origins:
                    origins.append(e)
        return origins

    # Redis Cache Settings
    redis_url: str = Field(default="redis://localhost:6379/0", description="Redis connection URL")

    # OPA Settings
    opa_url: str = Field(default="http://localhost:8181", description="Open Policy Agent endpoint")

    # Scanners execution binaries
    semgrep_bin: str = Field(default="semgrep", description="Executable path for Semgrep")
    gitleaks_bin: str = Field(default="gitleaks", description="Executable path for Gitleaks")
    trivy_bin: str = Field(default="trivy", description="Executable path for Trivy")
    osv_bin: str = Field(default="osv-scanner", description="Executable path for OSV Scanner")
    checkov_bin: str = Field(default="checkov", description="Executable path for Checkov")
    syft_bin: str = Field(default="syft", description="Executable path for Syft SBOM generator")

    # LLM Settings
    ai_primary_provider: str = Field(default="auto", description="Primary LLM provider: auto | groq | openrouter | gemini | ollama")
    ollama_base_url: str = Field(default="http://localhost:11434", description="Ollama local LLM API base URL")
    llm_model: str = Field(default="llama3.2", description="Default model name for Ollama reasoning")
    gemini_api_key: Optional[str] = Field(default=None, description="Google Gemini API Key for Auto-Fix remediation")
    gemini_model: str = Field(default="gemini-2.5-flash-lite", description="Gemini model identifier")
    groq_api_key: Optional[str] = Field(default=None, description="Groq OpenAI-compatible API key")
    groq_base_url: str = Field(default="https://api.groq.com/openai/v1", description="Groq API base URL")
    groq_model: str = Field(default="openai/gpt-oss-120b", description="Default Groq model identifier")
    openrouter_api_key: Optional[str] = Field(default=None, description="OpenRouter OpenAI-compatible API key")
    openrouter_base_url: str = Field(default="https://openrouter.ai/api/v1", description="OpenRouter API base URL")
    openrouter_model: str = Field(default="openrouter/free", description="Default OpenRouter model identifier")

    # GitHub Integration & Native App Settings
    github_app_id: Optional[str] = Field(
        default=None,
        description="GitHub App ID for RS256 JWT generation",
    )
    github_token: Optional[str] = Field(
        default=None,
        description="GitHub Personal Access Token for remote git operations and PR creation",
    )
    github_client_id: Optional[str] = Field(
        default=None,
        description="GitHub App / OAuth Client ID",
    )
    github_client_secret: Optional[str] = Field(
        default=None,
        description="GitHub App / OAuth Client Secret",
    )
    github_app_slug: str = Field(
        default="kavach-security",
        description="GitHub App Slug name used for installation URL",
    )
    github_app_name: Optional[str] = Field(
        default="kavach-security",
        description="GitHub App Display Name / Slug",
    )

    @field_validator("github_app_slug", "github_app_name", mode="before")
    @classmethod
    def normalize_github_slug(cls, v: Any) -> str:
        if not v or not isinstance(v, str):
            return "kavach-security"
        cleaned = v.strip().lower().replace(" ", "-").replace("_", "-")
        if "kavach" in cleaned:
            return "kavach-security"
        return cleaned or "kavach-security"
    github_app_private_key: Optional[str] = Field(
        default=None,
        description="GitHub App Private Key in PEM format (or escaped newlines)",
    )
    github_private_key_path: Optional[str] = Field(
        default=None,
        description="Path to GitHub App Private Key PEM file",
    )
    github_webhook_secret: Optional[str] = Field(
        default=None,
        description="GitHub Webhook Secret for HMAC SHA-256 signature verification",
    )
    github_callback_url: str = Field(
        default="http://localhost:8000/integrations/github/callback",
        description="GitHub App installation and OAuth callback URL",
    )
    github_webhook_url: str = Field(
        default="http://localhost:8000/webhooks/github",
        description="GitHub Webhook receiver URL",
    )
    frontend_url: str = Field(
        default="http://localhost:3002",
        description="Frontend application root URL for user redirects",
    )
    github_redirect_uri: str = Field(
        default="http://localhost:8000/integrations/github/callback",
        description="GitHub OAuth Redirect URI",
    )
    github_workspace_dir: str = Field(
        default="scratch/github_workspaces",
        description="Base directory for temporary clone checkouts for scanning",
    )

    # Cal.com Scheduling Integration (Loaded from environment)
    cal_api_key: Optional[str] = Field(
        default=None,
        description="Cal.com API key for booking integration",
    )
    cal_event_type_id: Optional[int] = Field(
        default=None,
        description="Cal.com Event Type ID for walkthrough bookings",
    )
    cal_event_slug: str = Field(
        default="15min",
        description="Cal.com Event Slug",
    )
    cal_username: Optional[str] = Field(
        default="mayur-4bo7cv",
        description="Cal.com Username",
    )
    cal_api_version: str = Field(
        default="2024-08-13",
        description="Cal.com API Version",
    )

    # Google OAuth Settings
    google_client_id: Optional[str] = Field(
        default=None,
        description="Google OAuth Client ID",
    )
    google_client_secret: Optional[str] = Field(
        default=None,
        description="Google OAuth Client Secret",
    )
    google_redirect_uri: str = Field(
        default="https://kavachsecurity.me/auth/callback/google",
        description="Google OAuth Redirect URI",
    )

    # OpenAI Sign in with ChatGPT (SIWC) Settings
    openai_siwc_enabled: bool = Field(
        default=False,
        description="Whether Sign in with ChatGPT (SIWC) is enabled for Kavach",
    )
    openai_siwc_client_id: Optional[str] = Field(
        default=None,
        description="Approved OpenAI SIWC Client ID",
    )
    openai_siwc_client_secret: Optional[str] = Field(
        default=None,
        description="Approved OpenAI SIWC Client Secret",
    )
    openai_siwc_issuer: str = Field(
        default="https://auth.openai.com",
        description="OpenAI OIDC Issuer URL",
    )
    openai_siwc_auth_url: str = Field(
        default="https://auth.openai.com/oauth/authorize",
        description="OpenAI SIWC Authorization URL",
    )
    openai_siwc_token_url: str = Field(
        default="https://auth.openai.com/oauth/token",
        description="OpenAI SIWC Token Exchange URL",
    )
    openai_siwc_jwks_uri: str = Field(
        default="https://auth.openai.com/oauth/jwks",
        description="OpenAI SIWC JWKS URI for token signature verification",
    )
    openai_siwc_scopes: str = Field(
        default="openid profile email",
        description="Scopes requested from OpenAI for SIWC",
    )
    openai_siwc_redirect_uri: Optional[str] = Field(
        default=None,
        description="Kavach callback URL registered with OpenAI SIWC application",
    )

    # Enterprise SSO (SAML 2.0 / OIDC)
    sso_entrypoint_url: Optional[str] = Field(
        default=None,
        description="Enterprise SSO SAML 2.0 Identity Provider entrypoint URL",
    )
    sso_issuer: str = Field(
        default="kavach-control-plane",
        description="SSO Entity ID / Issuer",
    )
    sso_redirect_uri: str = Field(
        default="https://kavachsecurity.me/auth/callback/sso",
        description="SSO SAML / OIDC Callback URI",
    )

    # HubSpot CRM Integration Settings
    hubspot_access_token: Optional[str] = Field(
        default=None,
        description="HubSpot Private App Access Token or Service Key",
    )
    hubspot_portal_id: Optional[str] = Field(
        default=None,
        description="HubSpot Hub / Portal ID",
    )
    hubspot_client_id: Optional[str] = Field(
        default=None,
        description="HubSpot OAuth Client ID (for multi-tenant OAuth)",
    )
    hubspot_client_secret: Optional[str] = Field(
        default=None,
        description="HubSpot OAuth Client Secret",
    )
    hubspot_redirect_uri: str = Field(
        default="http://localhost:8000/api/v1/integrations/hubspot/oauth/callback",
        description="HubSpot OAuth Redirect Callback URL",
    )
    hubspot_sync_enabled: bool = Field(
        default=True,
        description="Master switch for automated HubSpot CRM background synchronization",
    )
    hubspot_api_base_url: str = Field(
        default="https://api.hubapi.com",
        description="HubSpot REST API v3 Base URL",
    )

    # Multi-Provider Founder OAuth App Credentials & Trust Account Settings
    gitlab_client_id: Optional[str] = Field(default=None, description="GitLab OAuth Application ID")
    gitlab_client_secret: Optional[str] = Field(default=None, description="GitLab OAuth Application Secret")
    gitlab_redirect_uri: Optional[str] = Field(default=None, description="GitLab OAuth Redirect URI")
    gitlab_base_url: str = Field(default="https://gitlab.com", description="Default GitLab host URL")

    bitbucket_client_id: Optional[str] = Field(default=None, description="Bitbucket OAuth Consumer Key")
    bitbucket_client_secret: Optional[str] = Field(default=None, description="Bitbucket OAuth Consumer Secret")
    bitbucket_redirect_uri: Optional[str] = Field(default=None, description="Bitbucket OAuth Redirect URI")

    microsoft_client_id: Optional[str] = Field(default=None, description="Microsoft Entra Multi-Tenant App Client ID (Azure, Azure DevOps, Teams, Entra ID, Sentinel, ACR)")
    microsoft_client_secret: Optional[str] = Field(default=None, description="Microsoft Entra Multi-Tenant App Client Secret")
    microsoft_tenant_id: str = Field(default="common", description="Microsoft Entra Tenant ID (common for multi-tenant SaaS)")
    microsoft_redirect_uri: Optional[str] = Field(default=None, description="Microsoft OAuth Redirect URI")

    slack_client_id: Optional[str] = Field(default=None, description="Slack App Client ID")
    slack_client_secret: Optional[str] = Field(default=None, description="Slack App Client Secret")
    slack_signing_secret: Optional[str] = Field(default=None, description="Slack App Signing Secret")
    slack_redirect_uri: Optional[str] = Field(default=None, description="Slack OAuth v2 Redirect URI")

    atlassian_client_id: Optional[str] = Field(default=None, description="Atlassian OAuth 2.0 (3LO) Client ID for Jira Cloud")
    atlassian_client_secret: Optional[str] = Field(default=None, description="Atlassian OAuth 2.0 (3LO) Client Secret")
    atlassian_redirect_uri: Optional[str] = Field(default=None, description="Atlassian OAuth 2.0 Callback URL")

    linear_client_id: Optional[str] = Field(default=None, description="Linear OAuth 2.0 Client ID")
    linear_client_secret: Optional[str] = Field(default=None, description="Linear OAuth 2.0 Client Secret")
    linear_redirect_uri: Optional[str] = Field(default=None, description="Linear OAuth 2.0 Callback URL")

    pagerduty_client_id: Optional[str] = Field(default=None, description="PagerDuty OAuth 2.0 Client ID")
    pagerduty_client_secret: Optional[str] = Field(default=None, description="PagerDuty OAuth 2.0 Client Secret")
    pagerduty_redirect_uri: Optional[str] = Field(default=None, description="PagerDuty OAuth 2.0 Callback URL")

    servicenow_client_id: Optional[str] = Field(default=None, description="ServiceNow OAuth 2.0 Client ID")
    servicenow_client_secret: Optional[str] = Field(default=None, description="ServiceNow OAuth 2.0 Client Secret")
    servicenow_redirect_uri: Optional[str] = Field(default=None, description="ServiceNow OAuth 2.0 Callback URL")

    okta_client_id: Optional[str] = Field(default=None, description="Okta OIDC Application Client ID")
    okta_client_secret: Optional[str] = Field(default=None, description="Okta OIDC Application Client Secret")
    okta_domain: Optional[str] = Field(default=None, description="Default Okta Authorization Domain")
    okta_redirect_uri: Optional[str] = Field(default=None, description="Okta OAuth Callback URL")

    kavach_aws_account_id: Optional[str] = Field(default=None, description="Kavach Platform AWS Account ID trusted by customer IAM Roles")
    kavach_aws_access_key_id: Optional[str] = Field(default=None, description="Kavach Platform IAM Access Key ID for STS AssumeRole")
    kavach_aws_secret_access_key: Optional[str] = Field(default=None, description="Kavach Platform IAM Secret Access Key for STS AssumeRole")
    kavach_aws_region: str = Field(default="us-east-1", description="Default AWS STS region")

    # Payment Gateway Configuration (Stripe / Razorpay)
    stripe_secret_key: Optional[str] = Field(default=None, description="Stripe Secret API key (sk_test_... / sk_live_...)")
    stripe_publishable_key: Optional[str] = Field(default=None, description="Stripe Publishable Key")
    stripe_webhook_secret: Optional[str] = Field(default=None, description="Stripe Webhook Signing Secret")
    razorpay_key_id: Optional[str] = Field(default=None, description="Razorpay Key ID")
    razorpay_key_secret: Optional[str] = Field(default=None, description="Razorpay Key Secret")


@lru_cache()
def get_settings() -> Settings:
    """Returns cached application settings."""
    return Settings()


def get_founder_superadmin_emails(settings: Optional[Settings] = None) -> set[str]:
    """Parses the configured Founder SuperAdmin email allowlist cleanly."""
    s = settings or get_settings()
    raw = getattr(s, "founder_superadmin_emails", "")
    if isinstance(raw, (list, set, tuple)):
        return {str(e).strip().lower() for e in raw if str(e).strip()}
    if isinstance(raw, str):
        return {e.strip().lower() for e in raw.split(",") if e.strip()}
    return set()


def is_founder_superadmin_email(
    email: Optional[str],
    email_verified: bool = True,
    settings: Optional[Settings] = None,
) -> bool:
    """Authoritative check verifying whether a verified email is a Founder SuperAdmin."""
    if not email or not email_verified:
        return False
    return email.strip().lower() in get_founder_superadmin_emails(settings)


def get_frontend_base_url(settings: Optional[Settings] = None) -> str:
    """Resolves authoritative frontend portal base URL (never returns backend API port by mistake)."""
    s = settings or get_settings()
    fe = (getattr(s, "frontend_url", None) or "").strip().rstrip("/")
    pub = (getattr(s, "public_app_url", None) or "").strip().rstrip("/")
    if getattr(s, "app_env", "").lower() == "production":
        if fe and "localhost" not in fe and "127.0.0.1" not in fe:
            return fe
        if pub and "kavachsecurity.me" in pub and "api." not in pub:
            return pub
        return "https://kavachsecurity.me"
    return fe or "http://localhost:3002"


def get_support_recipient_email(settings: Optional[Settings] = None) -> Optional[str]:
    """Resolves destination inbox for support and contact inquiries without hardcoded fallbacks."""
    s = settings or get_settings()
    for candidate in (
        getattr(s, "support_notification_email", None),
        getattr(s, "founder_email", None),
        getattr(s, "mail_default_sender", None),
        getattr(s, "mail_username", None),
    ):
        if candidate and "@" in str(candidate):
            return str(candidate).strip()
    return None
