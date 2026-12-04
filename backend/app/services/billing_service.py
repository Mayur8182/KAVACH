import io
import logging
import re
import uuid
import zipfile
from datetime import datetime, timedelta, timezone
from typing import Any, Dict, List, Optional, Tuple

logger = logging.getLogger("kavach.billing")

import httpx
from fastapi import HTTPException, status
from sqlalchemy import desc, func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import get_settings
from app.models.audit_event import AuditEvent
from app.models.billing import BillingInvoice, CreditAccount, CreditTransaction
from app.models.invitation import Invitation, OrganizationMember
from app.models.organization import Organization, OrganizationSubscription, TenantInvoice
from app.models.scan import SecurityFinding
from app.models.user import User

try:
    from reportlab.lib import colors
    from reportlab.lib.pagesizes import A4
    from reportlab.lib.styles import ParagraphStyle, getSampleStyleSheet
    from reportlab.platypus import Paragraph, SimpleDocTemplate, Spacer, Table, TableStyle

    REPORTLAB_OK = True
except ImportError:
    REPORTLAB_OK = False


PLAN_CATALOG: Dict[str, Dict[str, Any]] = {
    "free": {
        "key": "free",
        "tier": "Free",
        "org_plan": "FREE_TIER",
        "credits": 100,
        "credits_label": "100 one-time",
        "monthly_usd": 0.0,
        "annual_monthly_usd": 0.0,
        "annual_total_usd": 0.0,
        "max_seats": 1,
        "seat_limit_label": "1 seat",
        "max_repositories": 1,
        "project_limit_label": "1 project",
        "support_level": "Community",
        "tagline": "For trying Kavach",
        "cta_label": "Start using Free",
        "is_custom": False,
        "included_addons": [],
    },
    "pro": {
        "key": "pro",
        "tier": "Pro",
        "org_plan": "PRO",
        "credits": 2000,
        "credits_label": "2,000 / month",
        "monthly_usd": 29.0,
        "annual_monthly_usd": 23.0,
        "annual_total_usd": 276.0,
        "max_seats": 5,
        "seat_limit_label": "5 seats",
        "max_repositories": 25,
        "project_limit_label": "Unlimited",
        "support_level": "Email",
        "tagline": "For small teams",
        "cta_label": "Upgrade to Pro",
        "is_custom": False,
        "included_addons": [],
    },
    "team": {
        "key": "team",
        "tier": "Team",
        "org_plan": "TEAM",
        "credits": 10000,
        "credits_label": "10,000 / month",
        "monthly_usd": 99.0,
        "annual_monthly_usd": 79.0,
        "annual_total_usd": 948.0,
        "max_seats": 10,
        "seat_limit_label": "10 seats",
        "max_repositories": 100,
        "project_limit_label": "Unlimited",
        "support_level": "Priority",
        "tagline": "For growing teams",
        "cta_label": "Upgrade to Team",
        "is_custom": False,
        "included_addons": ["dashboards", "priority"],
    },
    "enterprise": {
        "key": "enterprise",
        "tier": "Enterprise",
        "org_plan": "ENTERPRISE",
        "credits": 50000,
        "credits_label": "Custom",
        "monthly_usd": 299.0,
        "annual_monthly_usd": 239.0,
        "annual_total_usd": 2868.0,
        "max_seats": 50,
        "seat_limit_label": "Custom",
        "max_repositories": 500,
        "project_limit_label": "Unlimited",
        "support_level": "Dedicated manager",
        "tagline": "For large organisations",
        "cta_label": "Contact Sales",
        "is_custom": True,
        "included_addons": ["credits", "seats", "dashboards", "priority", "sso"],
    },
}

ADDON_CATALOG: Dict[str, Dict[str, Any]] = {
    "credits": {
        "id": "credits",
        "name": "Extra credits",
        "description": "+2,000 scan credits per billing month",
        "monthly_usd": 15.0,
        "annual_monthly_usd": 12.0,
        "credits_bonus": 2000,
        "seats_bonus": 0,
        "eligible_plans": ["pro", "team"],
        "included_in": ["enterprise"],
        "upgrade_requirement": "Pro or higher",
    },
    "seats": {
        "id": "seats",
        "name": "Extra seats",
        "description": "+5 team seats with RBAC role assignment",
        "monthly_usd": 20.0,
        "annual_monthly_usd": 16.0,
        "credits_bonus": 0,
        "seats_bonus": 5,
        "eligible_plans": ["pro", "team"],
        "included_in": ["enterprise"],
        "upgrade_requirement": "Pro or higher",
    },
    "dashboards": {
        "id": "dashboards",
        "name": "Shared dashboards",
        "description": "Cross-repository security posture dashboard",
        "monthly_usd": 12.0,
        "annual_monthly_usd": 9.6,
        "credits_bonus": 0,
        "seats_bonus": 0,
        "eligible_plans": ["pro"],
        "included_in": ["team", "enterprise"],
        "upgrade_requirement": "Included in Team · Add-on for Pro",
    },
    "priority": {
        "id": "priority",
        "name": "Priority support",
        "description": "Expedited security engineering SLA queue",
        "monthly_usd": 15.0,
        "annual_monthly_usd": 12.0,
        "credits_bonus": 0,
        "seats_bonus": 0,
        "eligible_plans": ["pro"],
        "included_in": ["team", "enterprise"],
        "upgrade_requirement": "Included in Team · Add-on for Pro",
    },
    "sso": {
        "id": "sso",
        "name": "SSO & audit logs",
        "description": "SAML 2.0 single sign-on and compliance audit trail",
        "monthly_usd": 40.0,
        "annual_monthly_usd": 32.0,
        "credits_bonus": 0,
        "seats_bonus": 0,
        "eligible_plans": ["pro", "team"],
        "included_in": ["enterprise"],
        "upgrade_requirement": "Pro or Team add-on · Included in Enterprise",
    },
}

PRODUCT_ACCESS_MATRIX: List[Dict[str, Any]] = [
    {
        "category": "CODE SECURITY",
        "product_key": "thing_code",
        "items": [
            {
                "id": "sast",
                "name": "SAST",
                "engine": "Semgrep OSS",
                "plans": {
                    "free": {"status": "Limited", "note": "1 project · 100 credits"},
                    "pro": {"status": "Included", "note": "All supported languages"},
                    "team": {"status": "Included", "note": "All supported languages"},
                    "enterprise": {"status": "Included", "note": "Custom rule packs"},
                },
            },
            {
                "id": "sca",
                "name": "SCA",
                "engine": "OSV / Trivy",
                "plans": {
                    "free": {"status": "Limited", "note": "1 project · 100 credits"},
                    "pro": {"status": "Included", "note": "Continuous lockfile scans"},
                    "team": {"status": "Included", "note": "Continuous + reachability"},
                    "enterprise": {"status": "Included", "note": "SBOM + custom feeds"},
                },
            },
            {
                "id": "secrets_security",
                "name": "Secrets Security",
                "engine": "Gitleaks",
                "plans": {
                    "free": {"status": "Limited", "note": "1 project · 100 credits"},
                    "pro": {"status": "Included", "note": "Commit & PR detection"},
                    "team": {"status": "Included", "note": "Commit, history & PR checks"},
                    "enterprise": {"status": "Included", "note": "Custom secret patterns"},
                },
            },
        ],
    },
    {
        "category": "APPLICATION SECURITY",
        "product_key": "thing_attack",
        "items": [
            {
                "id": "dast",
                "name": "DAST",
                "engine": "Live DAST Engine",
                "plans": {
                    "free": {"status": "Unavailable", "note": "Requires Pro"},
                    "pro": {"status": "Limited", "note": "Standard web checks"},
                    "team": {"status": "Included", "note": "Full authenticated scans"},
                    "enterprise": {"status": "Included", "note": "Dedicated scan runners"},
                },
            },
            {
                "id": "api_security",
                "name": "API Security",
                "engine": "OpenAPI Fuzzer",
                "plans": {
                    "free": {"status": "Unavailable", "note": "Requires Pro"},
                    "pro": {"status": "Limited", "note": "Schema discovery"},
                    "team": {"status": "Included", "note": "Active fuzzing & retest"},
                    "enterprise": {"status": "Included", "note": "Unlimited API targets"},
                },
            },
        ],
    },
    {
        "category": "CLOUD SECURITY",
        "product_key": "thing_cloud",
        "items": [
            {
                "id": "cspm",
                "name": "CSPM",
                "engine": "Multi-Cloud Posture",
                "plans": {
                    "free": {"status": "Unavailable", "note": "Requires Pro"},
                    "pro": {"status": "Included", "note": "AWS / GCP / Azure checks"},
                    "team": {"status": "Included", "note": "Multi-account posture"},
                    "enterprise": {"status": "Included", "note": "Custom policy packs"},
                },
            },
            {
                "id": "cloud_security",
                "name": "Cloud Security",
                "engine": "IAM & Exposure",
                "plans": {
                    "free": {"status": "Unavailable", "note": "Requires Pro"},
                    "pro": {"status": "Limited", "note": "Single cloud connection"},
                    "team": {"status": "Included", "note": "IAM & blast radius"},
                    "enterprise": {"status": "Included", "note": "Cross-org topology"},
                },
            },
            {
                "id": "iac_security",
                "name": "IaC Security",
                "engine": "Checkov / Drift",
                "plans": {
                    "free": {"status": "Limited", "note": "Baseline template scan"},
                    "pro": {"status": "Included", "note": "Terraform, K8s & Helm"},
                    "team": {"status": "Included", "note": "Drift alerts + baselines"},
                    "enterprise": {"status": "Included", "note": "Enforced PR gates"},
                },
            },
            {
                "id": "container_security",
                "name": "Container Security",
                "engine": "Trivy Image & K8s",
                "plans": {
                    "free": {"status": "Limited", "note": "Registry scan in quota"},
                    "pro": {"status": "Included", "note": "CVE & Dockerfile checks"},
                    "team": {"status": "Included", "note": "Cluster & CIS posture"},
                    "enterprise": {"status": "Included", "note": "Private registry runners"},
                },
            },
        ],
    },
    {
        "category": "AI & MCP SECURITY",
        "product_key": "thing_agent",
        "items": [
            {
                "id": "mcp_security",
                "name": "MCP Security",
                "engine": "MCP Policy Gateway",
                "plans": {
                    "free": {"status": "Unavailable", "note": "Requires Pro"},
                    "pro": {"status": "Included", "note": "Tool auth & schema checks"},
                    "team": {"status": "Included", "note": "Org-wide MCP registry"},
                    "enterprise": {"status": "Included", "note": "Custom OPA & HSM signing"},
                },
            },
            {
                "id": "ai_agent_security",
                "name": "AI Agent Security",
                "engine": "Authority Ceilings",
                "plans": {
                    "free": {"status": "Unavailable", "note": "Requires Pro"},
                    "pro": {"status": "Limited", "note": "Core guardrails"},
                    "team": {"status": "Included", "note": "Delegation matrix & audit"},
                    "enterprise": {"status": "Included", "note": "Auto session revocation"},
                },
            },
            {
                "id": "model_security",
                "name": "Model Security",
                "engine": "Prompt & Model Policy",
                "plans": {
                    "free": {"status": "Unavailable", "note": "Requires Team"},
                    "pro": {"status": "Unavailable", "note": "Requires Team"},
                    "team": {"status": "Included", "note": "Prompt injection checks"},
                    "enterprise": {"status": "Included", "note": "Custom red-teaming"},
                },
            },
            {
                "id": "ai_runtime_protection",
                "name": "AI Runtime Protection",
                "engine": "Runtime eBPF & DLP",
                "plans": {
                    "free": {"status": "Enterprise", "note": "Enterprise plan"},
                    "pro": {"status": "Enterprise", "note": "Enterprise plan"},
                    "team": {"status": "Enterprise", "note": "Enterprise plan"},
                    "enterprise": {"status": "Included", "note": "Full runtime protection"},
                },
            },
        ],
    },
    {
        "category": "DEVSECOPS",
        "product_key": "thing_code",
        "items": [
            {
                "id": "cicd_security",
                "name": "CI/CD Security",
                "engine": "PR & Pipeline Gates",
                "plans": {
                    "free": {"status": "Unavailable", "note": "Requires Pro"},
                    "pro": {"status": "Included", "note": "GitHub check runs"},
                    "team": {"status": "Included", "note": "Blocking policy gates"},
                    "enterprise": {"status": "Included", "note": "Dedicated VPC runners"},
                },
            },
            {
                "id": "scm_security",
                "name": "SCM Security",
                "engine": "GitHub Integration",
                "plans": {
                    "free": {"status": "Limited", "note": "1 repository"},
                    "pro": {"status": "Included", "note": "GitHub App + webhooks"},
                    "team": {"status": "Included", "note": "Org-wide repo sync"},
                    "enterprise": {"status": "Included", "note": "Multi-org & branch rules"},
                },
            },
        ],
    },
    {
        "category": "SECURITY OPERATIONS",
        "product_key": "thing_protect",
        "items": [
            {
                "id": "security_monitoring",
                "name": "Security Monitoring",
                "engine": "Unified Findings Feed",
                "plans": {
                    "free": {"status": "Limited", "note": "Basic open findings"},
                    "pro": {"status": "Included", "note": "Real-time alerting"},
                    "team": {"status": "Included", "note": "Shared triage queues"},
                    "enterprise": {"status": "Included", "note": "SIEM export & webhooks"},
                },
            },
            {
                "id": "investigation",
                "name": "Investigation",
                "engine": "Evidence Graph",
                "plans": {
                    "free": {"status": "Limited", "note": "Finding detail view"},
                    "pro": {"status": "Included", "note": "Traceability & evidence"},
                    "team": {"status": "Included", "note": "Collaborative investigations"},
                    "enterprise": {"status": "Included", "note": "Immutable SOC ledger"},
                },
            },
            {
                "id": "remediation",
                "name": "Remediation",
                "engine": "Verified Fix Diffs",
                "plans": {
                    "free": {"status": "Unavailable", "note": "Requires Pro"},
                    "pro": {"status": "Limited", "note": "Patch diffs + rescan"},
                    "team": {"status": "Included", "note": "PR remediation workflow"},
                    "enterprise": {"status": "Included", "note": "Policy-gated auto-PRs"},
                },
            },
            {
                "id": "compliance_reporting",
                "name": "Compliance and Reporting",
                "engine": "Audit Logs & PDF",
                "plans": {
                    "free": {"status": "Unavailable", "note": "Requires Pro or Enterprise"},
                    "pro": {"status": "Add-on", "addon_id": "sso", "note": "SSO & audit logs (+$40/mo)"},
                    "team": {"status": "Add-on", "addon_id": "sso", "note": "SSO & audit logs (+$40/mo)"},
                    "enterprise": {"status": "Included", "note": "Full compliance & SLA reports"},
                },
            },
        ],
    },
]

COMPARISON_GROUPS: List[Dict[str, Any]] = [
    {
        "group": "Code Security",
        "rows": [
            {"feature": "SAST (Semgrep OSS)", "free": "Limited (1 project)", "pro": "Included", "team": "Included", "enterprise": "Included + Custom rules"},
            {"feature": "SCA (OSV & Lockfiles)", "free": "Limited (1 project)", "pro": "Included", "team": "Included", "enterprise": "Included + Custom feeds"},
            {"feature": "Secrets Security (Gitleaks)", "free": "Limited (1 project)", "pro": "Included", "team": "Included", "enterprise": "Included + Custom patterns"},
            {"feature": "SBOM (CycloneDX / SPDX)", "free": "Unavailable", "pro": "Included", "team": "Included", "enterprise": "Included"},
        ],
    },
    {
        "group": "Application Security",
        "rows": [
            {"feature": "DAST Scan Engine", "free": "Unavailable", "pro": "Limited", "team": "Included", "enterprise": "Included (Dedicated)"},
            {"feature": "API Security & Schema Testing", "free": "Unavailable", "pro": "Limited", "team": "Included", "enterprise": "Included"},
        ],
    },
    {
        "group": "Cloud Security",
        "rows": [
            {"feature": "CSPM Posture Monitoring", "free": "Unavailable", "pro": "Included", "team": "Included", "enterprise": "Included"},
            {"feature": "Cloud Security (IAM & Assets)", "free": "Unavailable", "pro": "Limited (1 account)", "team": "Included", "enterprise": "Included"},
            {"feature": "IaC Security (Checkov & Drift)", "free": "Limited", "pro": "Included", "team": "Included", "enterprise": "Included"},
            {"feature": "Container Security (Trivy & K8s)", "free": "Limited", "pro": "Included", "team": "Included", "enterprise": "Included"},
        ],
    },
    {
        "group": "AI & MCP Security",
        "rows": [
            {"feature": "MCP Security Gateway", "free": "Unavailable", "pro": "Included", "team": "Included", "enterprise": "Included + OPA/HSM"},
            {"feature": "AI Agent Security & Ceilings", "free": "Unavailable", "pro": "Limited", "team": "Included", "enterprise": "Included"},
            {"feature": "Model Security", "free": "Unavailable", "pro": "Unavailable", "team": "Included", "enterprise": "Included"},
            {"feature": "AI Runtime Protection", "free": "Enterprise", "pro": "Enterprise", "team": "Enterprise", "enterprise": "Included"},
        ],
    },
    {
        "group": "DevSecOps",
        "rows": [
            {"feature": "CI/CD Security & PR Gates", "free": "Unavailable", "pro": "Included", "team": "Included", "enterprise": "Included + VPC runners"},
            {"feature": "SCM Security (GitHub App)", "free": "Limited (1 repo)", "pro": "Included", "team": "Included", "enterprise": "Included"},
        ],
    },
    {
        "group": "Team & Governance",
        "rows": [
            {"feature": "Shared Dashboards", "free": "Unavailable", "pro": "Add-on (+$12/mo)", "team": "Included", "enterprise": "Included"},
            {"feature": "RBAC Roles & Approvals", "free": "Unavailable", "pro": "Basic roles", "team": "Included", "enterprise": "Included"},
            {"feature": "SSO & Immutable Audit Logs", "free": "Unavailable", "pro": "Add-on (+$40/mo)", "team": "Add-on (+$40/mo)", "enterprise": "Included"},
        ],
    },
    {
        "group": "Usage & Limits",
        "rows": [
            {"feature": "Scan Credits", "free": "100 one-time", "pro": "2,000 / month", "team": "10,000 / month", "enterprise": "Custom"},
            {"feature": "Projects", "free": "1 project", "pro": "Unlimited", "team": "Unlimited", "enterprise": "Unlimited"},
            {"feature": "Team Seats", "free": "1 seat", "pro": "5 seats (+$20/5 add-on)", "team": "10 seats (+$20/5 add-on)", "enterprise": "Custom"},
        ],
    },
    {
        "group": "Support",
        "rows": [
            {"feature": "Support Channel", "free": "Community", "pro": "Email support", "team": "Priority support", "enterprise": "Dedicated manager"},
            {"feature": "Onboarding & Custom SLA", "free": "Unavailable", "pro": "Unavailable", "team": "Optional Priority SLA", "enterprise": "Included"},
        ],
    },
]


def now_utc() -> datetime:
    return datetime.now(timezone.utc).replace(tzinfo=None)


def to_naive(dt: Optional[datetime]) -> Optional[datetime]:
    if dt is None:
        return None
    if dt.tzinfo is not None:
        return dt.replace(tzinfo=None)
    return dt


def detect_card_brand(digits: str) -> str:
    if digits.startswith("4"):
        return "Visa"
    if len(digits) >= 2 and (51 <= int(digits[:2]) <= 55):
        return "Mastercard"
    if len(digits) >= 4 and (2221 <= int(digits[:4]) <= 2720):
        return "Mastercard"
    if digits.startswith(("34", "37")):
        return "American Express"
    if digits.startswith(("6011", "65")) or (len(digits) >= 3 and 644 <= int(digits[:3]) <= 649):
        return "Discover"
    if len(digits) >= 4 and (3528 <= int(digits[:4]) <= 3589):
        return "JCB"
    return "Card"


def luhn_check(digits: str) -> bool:
    if not digits.isdigit() or not (13 <= len(digits) <= 19):
        return False
    if len(set(digits)) == 1:
        return False
    total = 0
    reverse_digits = digits[::-1]
    for idx, ch in enumerate(reverse_digits):
        n = int(ch)
        if idx % 2 == 1:
            n *= 2
            if n > 9:
                n -= 9
        total += n
    return total % 10 == 0


def validate_card_inputs(
    card_number: str,
    exp: str,
    cvc: str,
    card_name: str,
    billing_email: str,
) -> Tuple[str, str, str, str]:
    """
    Deterministic card validation (Luhn, IIN brand, expiry date, CVC, email).
    Returns (brand, last4, normalized_exp, clean_digits).
    """
    clean_digits = re.sub(r"[\s\-]", "", card_number or "")
    if not luhn_check(clean_digits):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Invalid card number: Luhn checksum verification failed.",
        )

    brand = detect_card_brand(clean_digits)
    last4 = clean_digits[-4:]

    exp_clean = (exp or "").strip()
    m = re.match(r"^(0?[1-9]|1[0-2])\s*/\s*(\d{2}|\d{4})$", exp_clean)
    if not m:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Invalid expiry date. Use MM/YY format.",
        )
    exp_month = int(m.group(1))
    yr_raw = m.group(2)
    exp_year = int(yr_raw) if len(yr_raw) == 4 else (2000 + int(yr_raw))
    now = datetime.now(timezone.utc)
    if exp_year < now.year or (exp_year == now.year and exp_month < now.month):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Card has expired. Enter a valid future expiration date.",
        )
    normalized_exp = f"{exp_month:02d}/{str(exp_year)[-2:]}"

    cvc_clean = (cvc or "").strip()
    expected_cvc_len = 4 if brand == "American Express" else 3
    if not cvc_clean.isdigit() or (len(cvc_clean) not in (expected_cvc_len, 3, 4)):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"Invalid security code (CVC). Expected {expected_cvc_len} digits.",
        )

    if not (card_name or "").strip():
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Cardholder name is required.",
        )

    if not billing_email or "@" not in billing_email or "." not in billing_email.split("@")[-1]:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="A valid billing email address is required.",
        )

    return brand, last4, normalized_exp, clean_digits


class BillingService:
    def __init__(self, db: AsyncSession):
        self.db = db

    def get_gateway_status(self) -> Dict[str, Any]:
        settings = get_settings()
        stripe_key = (getattr(settings, "stripe_secret_key", None) or "").strip()
        rp_key = (getattr(settings, "razorpay_key_id", None) or "").strip()
        rp_secret = (getattr(settings, "razorpay_key_secret", None) or "").strip()

        stripe_ok = bool(stripe_key)
        razorpay_ok = bool(rp_key and rp_secret)
        provider = "stripe" if stripe_ok else ("razorpay" if razorpay_ok else None)
        mode = (
            ("live" if stripe_key.startswith("sk_live_") else "test")
            if stripe_ok
            else ("configured" if razorpay_ok else "NOT_CONFIGURED")
        )
        return {
            "configured": stripe_ok or razorpay_ok,
            "provider": provider,
            "mode": mode,
            "stripe_configured": stripe_ok,
            "razorpay_configured": razorpay_ok,
            "publishable_key": (getattr(settings, "stripe_publishable_key", None) or "") if stripe_ok else "",
            "message": (
                f"Connected to {provider.title()} ({mode})"
                if provider
                else "NOT CONFIGURED: Set STRIPE_SECRET_KEY or RAZORPAY_KEY_ID + RAZORPAY_KEY_SECRET in backend/.env to enable live charges."
            ),
        }

    async def _resolve_org_id(
        self, user: Optional[User] = None, org_id: Optional[uuid.UUID] = None
    ) -> Optional[uuid.UUID]:
        if org_id:
            return org_id
        if not user or not getattr(user, "id", None):
            return None
        member_org = (
            await self.db.execute(
                select(OrganizationMember.organization_id)
                .where(OrganizationMember.user_id == user.id, OrganizationMember.is_active == True)
                .limit(1)
            )
        ).scalar_one_or_none()
        if member_org:
            return member_org
        owned_org = (
            await self.db.execute(
                select(Organization.id)
                .where(Organization.owner_id == user.id)
                .order_by(desc(Organization.created_at))
                .limit(1)
            )
        ).scalar_one_or_none()
        return owned_org

    async def _log_audit(
        self,
        user: Optional[User],
        account: CreditAccount,
        action: str,
        status_str: str = "SUCCESS",
        metadata: Optional[Dict[str, Any]] = None,
    ) -> None:
        event = AuditEvent(
            action=action,
            resource_type="billing_account",
            actor_type="user" if user else "system",
            actor_id=str(user.id) if user else None,
            resource_id=str(account.id),
            organization_id=account.organization_id,
            status=status_str,
            event_metadata=metadata or {},
        )
        self.db.add(event)

    async def _sync_org_subscription(
        self,
        account: CreditAccount,
        plan_key: str,
        status_str: str,
        billing_cycle: str,
        invoice_number: Optional[str] = None,
        invoice_amount: float = 0.0,
    ) -> None:
        if not account.organization_id:
            return
        spec = PLAN_CATALOG.get(plan_key.lower(), PLAN_CATALOG["free"])
        sub = (
            await self.db.execute(
                select(OrganizationSubscription).where(
                    OrganizationSubscription.organization_id == account.organization_id
                )
            )
        ).scalar_one_or_none()
        price_monthly = (
            spec["annual_monthly_usd"] if billing_cycle == "annual" else spec["monthly_usd"]
        )
        if not sub:
            sub = OrganizationSubscription(
                id=uuid.uuid4(),
                organization_id=account.organization_id,
                plan=spec["org_plan"],
                status=status_str,
                billing_cycle=billing_cycle,
                price_per_month=price_monthly,
                current_period_end=account.cycle_end,
                max_seats=spec["max_seats"],
                max_repositories=spec["max_repositories"],
            )
            self.db.add(sub)
        else:
            sub.plan = spec["org_plan"]
            sub.status = status_str
            sub.billing_cycle = billing_cycle
            sub.price_per_month = price_monthly
            sub.current_period_end = account.cycle_end
            sub.max_seats = spec["max_seats"]
            sub.max_repositories = spec["max_repositories"]

        if invoice_number and invoice_amount > 0:
            now = now_utc()
            t_inv = TenantInvoice(
                id=uuid.uuid4(),
                organization_id=account.organization_id,
                invoice_number=invoice_number,
                amount=invoice_amount,
                currency="USD",
                status="PAID",
                billing_date=now,
                paid_at=now,
                invoice_url=f"/api/v1/billing/invoices/download/{invoice_number}",
            )
            self.db.add(t_inv)

    async def get_or_create_account(
        self, user: Optional[User] = None, org_id: Optional[uuid.UUID] = None
    ) -> CreditAccount:
        """
        Retrieves the authenticated user's / organization's CreditAccount strictly isolated
        by user_id / organization_id, or creates a fresh Free Trial account (never leaking another user's row).
        """
        resolved_org_id = await self._resolve_org_id(user, org_id)
        account: Optional[CreditAccount] = None

        if user and getattr(user, "id", None):
            res = await self.db.execute(
                select(CreditAccount).where(CreditAccount.user_id == user.id).limit(1)
            )
            account = res.scalar_one_or_none()
            if not account and resolved_org_id:
                res = await self.db.execute(
                    select(CreditAccount).where(CreditAccount.organization_id == resolved_org_id).limit(1)
                )
                account = res.scalar_one_or_none()
                if account and not account.user_id:
                    account.user_id = user.id
                    await self.db.flush()
        elif resolved_org_id:
            res = await self.db.execute(
                select(CreditAccount).where(CreditAccount.organization_id == resolved_org_id).limit(1)
            )
            account = res.scalar_one_or_none()
        else:
            res = await self.db.execute(
                select(CreditAccount)
                .where(CreditAccount.user_id.is_(None), CreditAccount.organization_id.is_(None))
                .limit(1)
            )
            account = res.scalar_one_or_none()

        if account and resolved_org_id and not account.organization_id:
            account.organization_id = resolved_org_id
            await self.db.flush()

        if not account:
            now = now_utc()
            account = CreditAccount(
                id=uuid.uuid4(),
                user_id=user.id if user else None,
                organization_id=resolved_org_id,
                total_credits=100,
                consumed_credits=0,
                plan_tier="Free",
                status="Trial",
                billing_cycle="monthly",
                auto_renew=False,
                cancel_at_period_end=False,
                cycle_start=now,
                cycle_end=now + timedelta(days=30),
                payment_method_brand="",
                payment_method_last4="",
                payment_method_exp="",
                billing_email=user.email if user else None,
                billing_name=(user.name if user and user.name else None),
            )
            self.db.add(account)
            await self.db.commit()
            await self.db.refresh(account)

        return account

    async def get_overview(
        self, user: Optional[User] = None, org_id: Optional[uuid.UUID] = None
    ) -> Dict[str, Any]:
        """Calculates authoritative billing & usage overview purely from SQL records."""
        account = await self.get_or_create_account(user, org_id)

        open_sec_count = (
            await self.db.execute(
                select(func.count(SecurityFinding.id)).where(
                    SecurityFinding.status.in_(["open", "OPEN", "triaged", "TRIAGED"])
                )
            )
        ).scalar() or 0
        from app.models.supply_chain_models import SupplyChainFinding as _SCFinding
        open_sc_count = (
            await self.db.execute(
                select(func.count(_SCFinding.id)).where(_SCFinding.status.in_(["open", "pr", "merged"]))
            )
        ).scalar() or 0
        open_findings_count = int(open_sec_count) + int(open_sc_count)
        critical_sec_count = (
            await self.db.execute(
                select(func.count(SecurityFinding.id)).where(
                    SecurityFinding.status.in_(["open", "OPEN", "triaged", "TRIAGED"]),
                    SecurityFinding.severity.ilike("critical"),
                )
            )
        ).scalar() or 0
        critical_sc_count = (
            await self.db.execute(
                select(func.count(_SCFinding.id)).where(
                    _SCFinding.status.in_(["open", "pr", "merged"]),
                    _SCFinding.severity.ilike("critical"),
                )
            )
        ).scalar() or 0
        critical_findings_count = int(critical_sec_count) + int(critical_sc_count)

        remaining_credits = max(0, account.total_credits - account.consumed_credits)
        usage_pct = (
            round((account.consumed_credits / account.total_credits) * 100)
            if account.total_credits > 0
            else 0
        )

        now = now_utc()
        c_end = to_naive(account.cycle_end)
        c_start = to_naive(account.cycle_start) or now
        reset_delta = c_end - now if c_end else timedelta(days=30)
        days_until_reset = max(0, reset_delta.days)
        elapsed_days = max(1, (now - c_start).days)

        burn_rate = (account.consumed_credits / elapsed_days) if account.consumed_credits > 0 else 0.0
        days_remaining_pace = (
            max(1, round(remaining_credits / burn_rate)) if burn_rate > 0 else days_until_reset
        )

        total_scans_count = (
            await self.db.execute(
                select(func.count(CreditTransaction.id)).where(
                    CreditTransaction.account_id == account.id,
                    CreditTransaction.amount < 0,
                )
            )
        ).scalar() or 0

        async def _sum_product(activity_types: List[str]) -> int:
            val = (
                await self.db.execute(
                    select(func.sum(CreditTransaction.amount)).where(
                        CreditTransaction.account_id == account.id,
                        CreditTransaction.amount < 0,
                        CreditTransaction.activity_type.in_(activity_types),
                    )
                )
            ).scalar()
            return abs(int(val or 0))

        cs_used = await _sum_product(["code_scan", "code_security_scan", "sast_scan", "CODE_SECURITY_SCAN"])
        sec_used = await _sum_product(["secrets_scan", "gitleaks_scan", "SECRETS_SCAN"])
        dep_used = await _sum_product(["dependencies_scan", "sca_scan", "trivy_scan", "DEPENDENCIES_SCAN"])
        sc_used = await _sum_product(["supply_chain_scan", "sbom_scan", "SUPPLY_CHAIN_SCAN"])
        ctr_used = await _sum_product(["container_scan", "docker_scan", "CONTAINER_SCAN"])
        cld_used = await _sum_product(["cloud_scan", "aws_scan", "gcp_scan", "azure_scan", "CLOUD_SCAN"])
        iac_used = await _sum_product(["iac_scan", "checkov_scan", "terraform_scan", "IAC_SCAN"])
        api_used = await _sum_product(["api_security_scan", "dast_scan", "API_SECURITY_SCAN"])
        mcp_used = await _sum_product(["mcp_security_scan", "mcp_scan", "MCP_SECURITY_SCAN"])

        has_card = bool(account.payment_method_last4 and account.payment_method_last4.strip())
        gw = self.get_gateway_status()
        tier_key = (account.plan_tier or "free").strip().lower()
        plan_spec = PLAN_CATALOG.get(tier_key, PLAN_CATALOG["free"])
        cycle = (account.billing_cycle or "monthly").strip().lower()
        current_price_usd = (
            plan_spec["annual_total_usd"] if cycle == "annual" else plan_spec["monthly_usd"]
        )

        return {
            "account_id": str(account.id),
            "organization_id": str(account.organization_id) if account.organization_id else None,
            "plan_tier": account.plan_tier,
            "status": account.status,
            "billing_cycle": cycle,
            "auto_renew": bool(getattr(account, "auto_renew", True)),
            "cancel_at_period_end": bool(getattr(account, "cancel_at_period_end", False)),
            "current_price_usd": current_price_usd,
            "total_credits": account.total_credits,
            "consumed_credits": account.consumed_credits,
            "remaining_credits": remaining_credits,
            "usage_percent": usage_pct,
            "total_scans_count": total_scans_count,
            "open_findings_count": open_findings_count,
            "critical_findings_count": critical_findings_count,
            "days_until_reset": days_until_reset,
            "days_remaining_pace": days_remaining_pace,
            "cycle_start": account.cycle_start.isoformat() if account.cycle_start else None,
            "cycle_end": account.cycle_end.isoformat() if account.cycle_end else None,
            "has_payment_method": has_card,
            "payment_method": {
                "brand": account.payment_method_brand or "",
                "last4": account.payment_method_last4 or "",
                "exp": account.payment_method_exp or "",
                "gateway_tokenized": bool(getattr(account, "stripe_payment_method_id", None)),
            }
            if has_card
            else None,
            "billing_email": account.billing_email or (user.email if user else ""),
            "billing_name": account.billing_name or (user.name if user and user.name else ""),
            "billing_company": getattr(account, "billing_company", None) or "",
            "billing_address": getattr(account, "billing_address", None) or "",
            "tax_id": getattr(account, "tax_id", None) or "",
            "last_payment_reference": getattr(account, "last_payment_reference", None),
            "last_payment_provider": getattr(account, "last_payment_provider", None),
            "payment_gateway": gw,
            "plan_catalog": PLAN_CATALOG,
            "usage_by_product": {
                "code_security": cs_used,
                "secrets": sec_used,
                "dependencies": dep_used,
                "supply_chain": sc_used,
                "container": ctr_used,
                "cloud": cld_used,
                "iac": iac_used,
                "api_security": api_used,
                "mcp_security": mcp_used,
            },
        }

    async def get_transactions(
        self, user: Optional[User] = None, org_id: Optional[uuid.UUID] = None, limit: int = 50
    ) -> List[Dict[str, Any]]:
        account = await self.get_or_create_account(user, org_id)
        result = await self.db.execute(
            select(CreditTransaction)
            .where(CreditTransaction.account_id == account.id)
            .order_by(desc(CreditTransaction.created_at))
            .limit(limit)
        )
        transactions = result.scalars().all()
        return [
            {
                "id": str(tx.id),
                "date": tx.created_at.strftime("%b %d"),
                "created_at": tx.created_at.isoformat(),
                "activity": tx.description,
                "amount": tx.amount,
                "activity_type": tx.activity_type,
                "target_repo": tx.target_repo,
            }
            for tx in transactions
        ]

    async def get_invoices(
        self, user: Optional[User] = None, org_id: Optional[uuid.UUID] = None
    ) -> List[Dict[str, Any]]:
        account = await self.get_or_create_account(user, org_id)
        result = await self.db.execute(
            select(BillingInvoice)
            .where(BillingInvoice.account_id == account.id)
            .order_by(desc(BillingInvoice.invoice_date))
        )
        invoices = result.scalars().all()
        return [
            {
                "id": str(inv.id),
                "invoice_number": inv.invoice_number,
                "date": inv.invoice_date.strftime("%b %d, %Y"),
                "description": inv.description,
                "amount": f"${inv.amount:.2f}",
                "raw_amount": inv.amount,
                "currency": inv.currency,
                "status": inv.status,
                "pdf_url": f"/api/v1/billing/invoices/download/{inv.invoice_number}",
            }
            for inv in invoices
        ]

    async def _attach_stripe_payment_method(
        self,
        account: CreditAccount,
        clean_digits: str,
        exp: str,
        cvc: str,
        card_name: str,
        billing_email: str,
    ) -> Tuple[Optional[str], Optional[str]]:
        settings = get_settings()
        stripe_key = (getattr(settings, "stripe_secret_key", None) or "").strip()
        if not stripe_key:
            return None, None

        exp_m, exp_y = exp.split("/")
        full_year = f"20{exp_y}" if len(exp_y) == 2 else exp_y
        async with httpx.AsyncClient(timeout=20.0) as client:
            customer_id = getattr(account, "stripe_customer_id", None)
            if not customer_id:
                cus_resp = await client.post(
                    "https://api.stripe.com/v1/customers",
                    auth=(stripe_key, ""),
                    data={
                        "name": card_name,
                        "email": billing_email,
                        "metadata[account_id]": str(account.id),
                    },
                )
                cus_json = cus_resp.json()
                if cus_resp.status_code >= 400:
                    raise HTTPException(
                        status_code=status.HTTP_402_PAYMENT_REQUIRED,
                        detail=cus_json.get("error", {}).get("message") or "Stripe customer setup failed.",
                    )
                customer_id = cus_json["id"]

            pm_resp = await client.post(
                "https://api.stripe.com/v1/payment_methods",
                auth=(stripe_key, ""),
                data={
                    "type": "card",
                    "card[number]": clean_digits,
                    "card[exp_month]": str(int(exp_m)),
                    "card[exp_year]": full_year,
                    "card[cvc]": cvc,
                    "billing_details[name]": card_name,
                    "billing_details[email]": billing_email,
                },
            )
            pm_json = pm_resp.json()
            if pm_resp.status_code >= 400:
                raise HTTPException(
                    status_code=status.HTTP_402_PAYMENT_REQUIRED,
                    detail=pm_json.get("error", {}).get("message") or "Stripe rejected card details.",
                )
            pm_id = pm_json["id"]

            att_resp = await client.post(
                f"https://api.stripe.com/v1/payment_methods/{pm_id}/attach",
                auth=(stripe_key, ""),
                data={"customer": customer_id},
            )
            if att_resp.status_code >= 400:
                att_json = att_resp.json()
                raise HTTPException(
                    status_code=status.HTTP_402_PAYMENT_REQUIRED,
                    detail=att_json.get("error", {}).get("message") or "Could not attach card to Stripe customer.",
                )
            return customer_id, pm_id

    async def save_payment_method(
        self,
        user: Optional[User],
        org_id: Optional[uuid.UUID],
        card_number: str,
        exp: str,
        cvc: str,
        card_name: str,
        billing_email: str,
        billing_company: Optional[str] = None,
        billing_address: Optional[str] = None,
        tax_id: Optional[str] = None,
    ) -> Dict[str, Any]:
        brand, last4, normalized_exp, clean_digits = validate_card_inputs(
            card_number=card_number,
            exp=exp,
            cvc=cvc,
            card_name=card_name,
            billing_email=billing_email,
        )
        account = await self.get_or_create_account(user, org_id)
        stripe_cus_id, stripe_pm_id = await self._attach_stripe_payment_method(
            account=account,
            clean_digits=clean_digits,
            exp=normalized_exp,
            cvc=cvc.strip(),
            card_name=card_name.strip(),
            billing_email=billing_email.strip().lower(),
        )

        account.payment_method_brand = brand
        account.payment_method_last4 = last4
        account.payment_method_exp = normalized_exp
        account.billing_name = card_name.strip()
        account.billing_email = billing_email.strip().lower()
        if billing_company is not None:
            account.billing_company = billing_company.strip() or None
        if billing_address is not None:
            account.billing_address = billing_address.strip() or None
        if tax_id is not None:
            account.tax_id = tax_id.strip() or None
        if stripe_cus_id:
            account.stripe_customer_id = stripe_cus_id
        account.stripe_payment_method_id = stripe_pm_id

        await self._log_audit(
            user=user,
            account=account,
            action="BILLING_PAYMENT_METHOD_SAVED",
            metadata={"brand": brand, "last4": last4, "exp": normalized_exp, "stripe_tokenized": bool(stripe_pm_id)},
        )
        await self.db.commit()
        await self.db.refresh(account)
        return {
            "saved": True,
            "payment_method": {
                "brand": brand,
                "last4": last4,
                "exp": normalized_exp,
                "gateway_tokenized": bool(stripe_pm_id),
            },
            "billing_name": account.billing_name,
            "billing_email": account.billing_email,
            "billing_company": account.billing_company,
            "billing_address": account.billing_address,
            "tax_id": account.tax_id,
            "payment_gateway": self.get_gateway_status(),
        }

    async def remove_payment_method(
        self,
        user: Optional[User],
        org_id: Optional[uuid.UUID],
    ) -> Dict[str, Any]:
        account = await self.get_or_create_account(user, org_id)
        old_last4 = account.payment_method_last4
        account.payment_method_brand = ""
        account.payment_method_last4 = ""
        account.payment_method_exp = ""
        account.stripe_payment_method_id = None
        await self._log_audit(
            user=user,
            account=account,
            action="BILLING_PAYMENT_METHOD_REMOVED",
            metadata={"previous_last4": old_last4},
        )
        await self.db.commit()
        return {"removed": True}

    async def update_billing_profile(
        self,
        user: Optional[User],
        org_id: Optional[uuid.UUID],
        billing_name: Optional[str] = None,
        billing_email: Optional[str] = None,
        billing_company: Optional[str] = None,
        billing_address: Optional[str] = None,
        tax_id: Optional[str] = None,
        auto_renew: Optional[bool] = None,
    ) -> Dict[str, Any]:
        account = await self.get_or_create_account(user, org_id)
        if billing_email is not None:
            cleaned_email = billing_email.strip().lower()
            if cleaned_email and ("@" not in cleaned_email or "." not in cleaned_email.split("@")[-1]):
                raise HTTPException(status_code=400, detail="Invalid billing email address.")
            account.billing_email = cleaned_email or None
        if billing_name is not None:
            account.billing_name = billing_name.strip() or None
        if billing_company is not None:
            account.billing_company = billing_company.strip() or None
        if billing_address is not None:
            account.billing_address = billing_address.strip() or None
        if tax_id is not None:
            account.tax_id = tax_id.strip() or None
        if auto_renew is not None:
            account.auto_renew = bool(auto_renew)
            account.cancel_at_period_end = not bool(auto_renew)

        await self._log_audit(
            user=user,
            account=account,
            action="BILLING_PROFILE_UPDATED",
            metadata={"auto_renew": account.auto_renew, "billing_email": account.billing_email},
        )
        await self.db.commit()
        await self.db.refresh(account)
        return {
            "updated": True,
            "billing_name": account.billing_name,
            "billing_email": account.billing_email,
            "billing_company": account.billing_company,
            "billing_address": account.billing_address,
            "tax_id": account.tax_id,
            "auto_renew": account.auto_renew,
        }

    async def _charge_live_gateway(
        self,
        plan_tier: str,
        billing_cycle: str,
        amount_usd: float,
        card_number: str = "",
        exp: str = "",
        cvc: str = "",
        card_name: str = "",
        billing_email: str = "",
        stripe_customer_id: Optional[str] = None,
        stripe_payment_method_id: Optional[str] = None,
    ) -> Dict[str, str]:
        """Executes a real charge against configured Stripe or Razorpay APIs."""
        settings = get_settings()
        stripe_key = (getattr(settings, "stripe_secret_key", None) or "").strip()
        rp_key = (getattr(settings, "razorpay_key_id", None) or "").strip()
        rp_secret = (getattr(settings, "razorpay_key_secret", None) or "").strip()

        if stripe_key:
            async with httpx.AsyncClient(timeout=20.0) as client:
                pm_id = stripe_payment_method_id
                cus_id = stripe_customer_id
                if not pm_id:
                    exp_m, exp_y = exp.split("/")
                    full_year = f"20{exp_y}" if len(exp_y) == 2 else exp_y
                    pm_resp = await client.post(
                        "https://api.stripe.com/v1/payment_methods",
                        auth=(stripe_key, ""),
                        data={
                            "type": "card",
                            "card[number]": card_number,
                            "card[exp_month]": str(int(exp_m)),
                            "card[exp_year]": full_year,
                            "card[cvc]": cvc,
                            "billing_details[name]": card_name,
                            "billing_details[email]": billing_email,
                        },
                    )
                    pm_json = pm_resp.json()
                    if pm_resp.status_code >= 400:
                        err_msg = pm_json.get("error", {}).get("message") or "Stripe rejected card details."
                        raise HTTPException(status_code=status.HTTP_402_PAYMENT_REQUIRED, detail=err_msg)
                    pm_id = pm_json["id"]

                pi_data: Dict[str, str] = {
                    "amount": str(int(round(amount_usd * 100))),
                    "currency": "usd",
                    "payment_method": pm_id,
                    "confirm": "true",
                    "automatic_payment_methods[enabled]": "true",
                    "automatic_payment_methods[allow_redirects]": "never",
                    "receipt_email": billing_email,
                    "description": f"Kavach {plan_tier} subscription ({billing_cycle})",
                }
                if cus_id:
                    pi_data["customer"] = cus_id

                pi_resp = await client.post(
                    "https://api.stripe.com/v1/payment_intents",
                    auth=(stripe_key, ""),
                    data=pi_data,
                )
                pi_json = pi_resp.json()
                if pi_resp.status_code >= 400 or pi_json.get("status") not in ("succeeded", "requires_capture"):
                    err_msg = (
                        pi_json.get("error", {}).get("message")
                        or f"Stripe payment status: {pi_json.get('status', 'failed')}"
                    )
                    raise HTTPException(status_code=status.HTTP_402_PAYMENT_REQUIRED, detail=err_msg)

                return {"provider": "stripe", "reference_id": pi_json["id"]}

        if rp_key and rp_secret:
            async with httpx.AsyncClient(timeout=20.0) as client:
                ord_resp = await client.post(
                    "https://api.razorpay.com/v1/orders",
                    auth=(rp_key, rp_secret),
                    json={
                        "amount": int(round(amount_usd * 100)),
                        "currency": "USD",
                        "receipt": f"kavach_{plan_tier.lower()}_{uuid.uuid4().hex[:8]}",
                        "notes": {
                            "billing_email": billing_email,
                            "cardholder": card_name,
                            "billing_cycle": billing_cycle,
                        },
                    },
                )
                ord_json = ord_resp.json()
                if ord_resp.status_code >= 400:
                    err_msg = ord_json.get("error", {}).get("description") or "Razorpay order creation failed."
                    raise HTTPException(status_code=status.HTTP_402_PAYMENT_REQUIRED, detail=err_msg)
                return {"provider": "razorpay", "reference_id": ord_json.get("id", "")}

        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail=(
                "NOT CONFIGURED: Live payment processor credentials missing. "
                "Card format & Luhn check succeeded, and your card metadata can be saved, "
                "but charging a paid plan requires STRIPE_SECRET_KEY or RAZORPAY_KEY_ID + RAZORPAY_KEY_SECRET in backend/.env."
            ),
        )

    async def get_pricing_catalog(
        self, user: Optional[User] = None, org_id: Optional[uuid.UUID] = None
    ) -> Dict[str, Any]:
        """Returns server-authoritative pricing plans, configurable add-ons, product entitlement matrix, and comparison rows."""
        active_plan = "Free"
        active_cycle = "monthly"
        if user is not None:
            account = await self.get_or_create_account(user, org_id)
            active_plan = account.plan_tier or "Free"
            active_cycle = account.billing_cycle or "monthly"

        return {
            "plans": [PLAN_CATALOG[k] for k in ("free", "pro", "team", "enterprise")],
            "addons": list(ADDON_CATALOG.values()),
            "product_matrix": PRODUCT_ACCESS_MATRIX,
            "comparison_groups": COMPARISON_GROUPS,
            "active_subscription": {
                "plan_tier": active_plan,
                "billing_cycle": active_cycle,
                "authenticated": user is not None,
            },
        }

    def calculate_quote(
        self,
        plan_tier: str,
        billing_cycle: str = "monthly",
        addon_ids: Optional[List[str]] = None,
    ) -> Dict[str, Any]:
        """Authoritative server-side price, quota, add-on, and entitlement calculation."""
        tier_norm = (plan_tier or "free").strip().lower()
        if tier_norm not in PLAN_CATALOG:
            raise HTTPException(status_code=400, detail="Unsupported plan tier.")
        cycle_norm = (billing_cycle or "monthly").strip().lower()
        if cycle_norm not in ("monthly", "annual"):
            raise HTTPException(status_code=400, detail="Invalid billing_cycle. Choose 'monthly' or 'annual'.")

        plan_spec = PLAN_CATALOG[tier_norm]
        req_addons: List[str] = []
        seen = set()
        for raw_id in (addon_ids or []):
            aid = str(raw_id or "").strip().lower()
            if not aid or aid in seen:
                continue
            if aid not in ADDON_CATALOG:
                raise HTTPException(status_code=400, detail=f"Unknown billing add-on: '{aid}'.")
            seen.add(aid)
            req_addons.append(aid)

        if tier_norm == "free" and req_addons:
            raise HTTPException(
                status_code=400,
                detail="Add-ons require Pro or Team tier. Upgrade from Free first.",
            )

        is_annual = cycle_norm == "annual"
        base_monthly = 0.0 if plan_spec["is_custom"] else float(
            plan_spec["annual_monthly_usd"] if is_annual else plan_spec["monthly_usd"]
        )
        line_items: List[Dict[str, Any]] = [
            {
                "id": f"plan_{tier_norm}",
                "label": f"{plan_spec['tier']} plan",
                "monthly_usd": None if plan_spec["is_custom"] else base_monthly,
                "is_custom": plan_spec["is_custom"],
            }
        ]

        selected_addon_objs: List[Dict[str, Any]] = []
        addons_monthly = 0.0
        credits_bonus = 0
        seats_bonus = 0
        has_priority = tier_norm in ("team", "enterprise")

        for aid in req_addons:
            addon = ADDON_CATALOG[aid]
            if tier_norm in addon["included_in"]:
                continue
            if tier_norm not in addon["eligible_plans"]:
                raise HTTPException(
                    status_code=400,
                    detail=f"Add-on '{addon['name']}' is not eligible for the {plan_spec['tier']} plan.",
                )
            unit_monthly = float(addon["annual_monthly_usd"] if is_annual else addon["monthly_usd"])
            addons_monthly += unit_monthly
            credits_bonus += int(addon.get("credits_bonus", 0))
            seats_bonus += int(addon.get("seats_bonus", 0))
            if aid == "priority":
                has_priority = True
            selected_addon_objs.append({
                "id": addon["id"],
                "name": addon["name"],
                "monthly_usd": round(unit_monthly, 2),
            })
            line_items.append({
                "id": addon["id"],
                "label": addon["name"],
                "monthly_usd": round(unit_monthly, 2),
                "is_custom": False,
            })

        total_monthly = None if plan_spec["is_custom"] else round(base_monthly + addons_monthly, 2)
        due_today = (
            None
            if plan_spec["is_custom"]
            else round((total_monthly * 12.0) if is_annual else total_monthly, 2)
        )
        total_credits = None if plan_spec["is_custom"] else int(plan_spec["credits"]) + credits_bonus
        seat_limit = None if plan_spec["is_custom"] else int(plan_spec["max_seats"]) + seats_bonus

        counts = {"Included": 0, "Limited": 0, "Add-on": 0, "Enterprise": 0, "Unavailable": 0}
        active_addon_set = set(a["id"] for a in selected_addon_objs)
        for grp in PRODUCT_ACCESS_MATRIX:
            for item in grp["items"]:
                p_info = item["plans"][tier_norm]
                st = p_info["status"]
                if st == "Add-on" and p_info.get("addon_id") in active_addon_set:
                    counts["Included"] += 1
                else:
                    counts[st] = counts.get(st, 0) + 1

        return {
            "plan_tier": plan_spec["tier"],
            "plan_key": tier_norm,
            "billing_cycle": cycle_norm,
            "is_custom": plan_spec["is_custom"],
            "base_monthly_usd": None if plan_spec["is_custom"] else base_monthly,
            "addons_monthly_usd": round(addons_monthly, 2),
            "total_monthly_usd": total_monthly,
            "due_today_usd": due_today,
            "selected_addons": selected_addon_objs,
            "line_items": line_items,
            "total_credits": total_credits,
            "credits_label": (
                "Custom"
                if total_credits is None
                else (f"{total_credits:,} one-time" if tier_norm == "free" else f"{total_credits:,} / month")
            ),
            "project_limit": plan_spec["project_limit_label"],
            "seat_limit": "Custom" if seat_limit is None else f"{seat_limit} {'seat' if seat_limit == 1 else 'seats'}",
            "support_level": "Priority" if (has_priority and tier_norm != "enterprise") else plan_spec["support_level"],
            "cta_label": plan_spec["cta_label"],
            "product_access_summary": counts,
        }

    async def process_checkout(
        self,
        user: Optional[User],
        org_id: Optional[uuid.UUID],
        plan_tier: str,
        billing_cycle: str = "monthly",
        addon_ids: Optional[List[str]] = None,
        use_saved_card: bool = False,
        card_name: str = "",
        billing_email: str = "",
        card_number: str = "",
        exp: str = "",
        cvc: str = "",
        billing_company: Optional[str] = None,
        billing_address: Optional[str] = None,
        tax_id: Optional[str] = None,
    ) -> Dict[str, Any]:
        """
        Validates card & cycle, charges real Stripe/Razorpay API (failing honestly with HTTP 503
        NOT CONFIGURED if gateway keys are unset), persists plan, add-ons, invoices & org subscription on success.
        """
        tier_norm = (plan_tier or "").strip().lower()
        if tier_norm not in ("pro", "team"):
            raise HTTPException(status_code=400, detail="Unsupported plan tier. Choose 'Pro' or 'Team'.")

        quote = self.calculate_quote(plan_tier=tier_norm, billing_cycle=billing_cycle, addon_ids=addon_ids)
        cycle_norm = quote["billing_cycle"]
        plan_spec = PLAN_CATALOG[tier_norm]
        plan_credits = int(quote["total_credits"])
        plan_amount = float(quote["due_today_usd"])
        applied_addons = [a["id"] for a in quote["selected_addons"]]

        account = await self.get_or_create_account(user, org_id)

        if use_saved_card:
            if not (account.payment_method_last4 and account.payment_method_last4.strip()):
                raise HTTPException(status_code=400, detail="No saved card found on your billing account.")
            resolved_email = (billing_email or account.billing_email or (user.email if user else "")).strip().lower()
            resolved_name = (card_name or account.billing_name or (user.name if user else "Cardholder")).strip()

            gw = self.get_gateway_status()
            if not gw["configured"]:
                raise HTTPException(
                    status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
                    detail=gw["message"],
                )
            if gw["provider"] == "stripe" and account.stripe_payment_method_id and account.stripe_customer_id:
                charge_ref = await self._charge_live_gateway(
                    plan_tier=plan_spec["tier"],
                    billing_cycle=cycle_norm,
                    amount_usd=plan_amount,
                    card_name=resolved_name,
                    billing_email=resolved_email,
                    stripe_customer_id=account.stripe_customer_id,
                    stripe_payment_method_id=account.stripe_payment_method_id,
                )
            else:
                raise HTTPException(
                    status_code=status.HTTP_400_BAD_REQUEST,
                    detail="Saved card has no active gateway token. Please enter full card details to authorize payment.",
                )
            brand = account.payment_method_brand
            last4 = account.payment_method_last4
            normalized_exp = account.payment_method_exp
        else:
            brand, last4, normalized_exp, clean_digits = validate_card_inputs(
                card_number=card_number,
                exp=exp,
                cvc=cvc,
                card_name=card_name,
                billing_email=billing_email,
            )
            resolved_name = card_name.strip()
            resolved_email = billing_email.strip().lower()
            charge_ref = await self._charge_live_gateway(
                plan_tier=plan_spec["tier"],
                billing_cycle=cycle_norm,
                amount_usd=plan_amount,
                card_number=clean_digits,
                exp=normalized_exp,
                cvc=cvc.strip(),
                card_name=resolved_name,
                billing_email=resolved_email,
            )

        now = now_utc()
        cycle_days = 365 if cycle_norm == "annual" else 30
        account.plan_tier = plan_spec["tier"]
        account.status = "Active"
        account.billing_cycle = cycle_norm
        account.auto_renew = True
        account.cancel_at_period_end = False
        account.total_credits = plan_credits
        account.consumed_credits = 0
        account.billing_email = resolved_email
        account.billing_name = resolved_name
        if billing_company is not None:
            account.billing_company = billing_company.strip() or None
        if billing_address is not None:
            account.billing_address = billing_address.strip() or None
        if tax_id is not None:
            account.tax_id = tax_id.strip() or None
        account.payment_method_brand = brand
        account.payment_method_last4 = last4
        account.payment_method_exp = normalized_exp
        account.last_payment_reference = charge_ref["reference_id"]
        account.last_payment_provider = charge_ref["provider"]
        account.cycle_start = now
        account.cycle_end = now + timedelta(days=cycle_days)

        inv_num = f"INV-{datetime.now(timezone.utc).strftime('%Y')}-{uuid.uuid4().hex[:6].upper()}"
        addon_suffix = f" + addons({', '.join(applied_addons)})" if applied_addons else ""
        invoice = BillingInvoice(
            id=uuid.uuid4(),
            account_id=account.id,
            invoice_number=inv_num,
            description=f"{account.plan_tier} plan · {cycle_norm}{addon_suffix} ({charge_ref['provider']}: {charge_ref['reference_id']})",
            amount=plan_amount,
            currency="USD",
            status="Paid",
            invoice_date=now,
            pdf_url=f"/api/v1/billing/invoices/download/{inv_num}",
        )
        self.db.add(invoice)

        tx = CreditTransaction(
            id=uuid.uuid4(),
            account_id=account.id,
            user_id=user.id if user else None,
            organization_id=account.organization_id,
            amount=plan_credits,
            activity_type=f"{cycle_norm}_grant",
            target_repo=None,
            description=f"{account.plan_tier} plan ({cycle_norm}) credit allocation",
            created_at=now,
        )
        self.db.add(tx)

        await self._sync_org_subscription(
            account=account,
            plan_key=tier_norm,
            status_str="ACTIVE",
            billing_cycle=cycle_norm,
            invoice_number=inv_num,
            invoice_amount=plan_amount,
        )
        await self._log_audit(
            user=user,
            account=account,
            action="BILLING_CHECKOUT_COMPLETED",
            metadata={
                "plan_tier": account.plan_tier,
                "billing_cycle": cycle_norm,
                "amount_usd": plan_amount,
                "invoice_number": inv_num,
                "provider": charge_ref["provider"],
                "payment_reference": charge_ref["reference_id"],
            },
        )

        await self.db.commit()
        await self.db.refresh(account)

        return {
            "success": True,
            "message": f"Payment authorized via {charge_ref['provider'].title()} and upgraded to {account.plan_tier} ({cycle_norm}).",
            "plan_tier": account.plan_tier,
            "billing_cycle": account.billing_cycle,
            "total_credits": account.total_credits,
            "consumed_credits": account.consumed_credits,
            "invoice_number": inv_num,
            "payment_reference": charge_ref["reference_id"],
        }

    async def downgrade_to_free(
        self, user: Optional[User] = None, org_id: Optional[uuid.UUID] = None
    ) -> Dict[str, Any]:
        account = await self.get_or_create_account(user, org_id)
        prev_plan = account.plan_tier
        now = now_utc()
        account.plan_tier = "Free"
        account.status = "Active"
        account.billing_cycle = "monthly"
        account.total_credits = PLAN_CATALOG["free"]["credits"]
        account.auto_renew = False
        account.cancel_at_period_end = False
        account.cycle_start = now
        account.cycle_end = now + timedelta(days=30)

        await self._sync_org_subscription(
            account=account,
            plan_key="free",
            status_str="ACTIVE",
            billing_cycle="monthly",
        )
        await self._log_audit(
            user=user,
            account=account,
            action="BILLING_PLAN_DOWNGRADED",
            metadata={"previous_plan": prev_plan, "new_plan": "Free"},
        )
        await self.db.commit()
        await self.db.refresh(account)
        return {
            "success": True,
            "message": "Subscription downgraded to Free tier.",
            "plan_tier": account.plan_tier,
            "status": account.status,
            "total_credits": account.total_credits,
        }

    async def cancel_subscription(
        self, user: Optional[User] = None, org_id: Optional[uuid.UUID] = None
    ) -> Dict[str, Any]:
        account = await self.get_or_create_account(user, org_id)
        account.status = "Cancelled"
        account.auto_renew = False
        account.cancel_at_period_end = True
        await self._sync_org_subscription(
            account=account,
            plan_key=(account.plan_tier or "free").lower(),
            status_str="CANCELLED",
            billing_cycle=account.billing_cycle or "monthly",
        )
        await self._log_audit(
            user=user,
            account=account,
            action="BILLING_SUBSCRIPTION_CANCELLED",
            metadata={"plan_tier": account.plan_tier},
        )
        await self.db.commit()
        await self.db.refresh(account)
        return {
            "success": True,
            "message": "Subscription status updated to Cancelled",
            "status": account.status,
            "auto_renew": account.auto_renew,
        }

    async def resume_subscription(
        self, user: Optional[User] = None, org_id: Optional[uuid.UUID] = None
    ) -> Dict[str, Any]:
        account = await self.get_or_create_account(user, org_id)
        if account.plan_tier == "Free":
            account.status = "Trial"
            account.auto_renew = False
        else:
            account.status = "Active"
            account.auto_renew = True
        account.cancel_at_period_end = False
        await self._sync_org_subscription(
            account=account,
            plan_key=(account.plan_tier or "free").lower(),
            status_str="ACTIVE" if account.plan_tier != "Free" else "TRIALING",
            billing_cycle=account.billing_cycle or "monthly",
        )
        await self._log_audit(
            user=user,
            account=account,
            action="BILLING_SUBSCRIPTION_RESUMED",
            metadata={"plan_tier": account.plan_tier},
        )
        await self.db.commit()
        await self.db.refresh(account)
        return {
            "success": True,
            "message": f"Subscription renewal resumed for {account.plan_tier} tier.",
            "status": account.status,
            "auto_renew": account.auto_renew,
        }

    async def deduct_scan_credits(
        self,
        user: Optional[User],
        org_id: Optional[uuid.UUID],
        scan_type: str,
        target_repo: str,
    ) -> Dict[str, Any]:
        norm_type = (scan_type or "code_security").strip().lower()
        amount_map = {
            "code_security": -10,
            "sast": -10,
            "secrets": -5,
            "gitleaks": -5,
            "dependencies": -3,
            "sca": -3,
            "trivy": -3,
            "supply_chain": -5,
            "sbom": -5,
            "container": -5,
            "docker": -5,
            "cloud": -5,
            "aws": -5,
            "gcp": -5,
            "azure": -5,
            "iac": -5,
            "checkov": -5,
            "terraform": -5,
            "api_security": -8,
            "dast": -8,
            "mcp_security": -5,
            "mcp": -5,
        }
        canonical_type_map = {
            "sast": "code_security",
            "gitleaks": "secrets",
            "sca": "dependencies",
            "trivy": "dependencies",
            "sbom": "supply_chain",
            "docker": "container",
            "aws": "cloud",
            "gcp": "cloud",
            "azure": "cloud",
            "checkov": "iac",
            "terraform": "iac",
            "dast": "api_security",
            "mcp": "mcp_security",
        }
        canon = canonical_type_map.get(norm_type, norm_type)
        amount = amount_map.get(norm_type, -5)
        desc_map = {
            "code_security": f"Code Security scan · {target_repo}",
            "secrets": f"Secrets scan · {target_repo}",
            "dependencies": f"Dependencies (SCA) scan · {target_repo}",
            "supply_chain": f"Supply Chain scan · {target_repo}",
            "container": f"Container Security scan · {target_repo}",
            "cloud": f"Cloud Security scan · {target_repo}",
            "iac": f"IaC Security scan · {target_repo}",
            "api_security": f"API Security scan · {target_repo}",
            "mcp_security": f"MCP Security scan · {target_repo}",
        }
        description = desc_map.get(canon, f"{canon.replace('_', ' ').title()} scan · {target_repo}")

        account = await self.get_or_create_account(user, org_id)
        account.consumed_credits = int(account.consumed_credits or 0) + abs(amount)

        tx = CreditTransaction(
            id=uuid.uuid4(),
            account_id=account.id,
            user_id=user.id if user else None,
            organization_id=account.organization_id,
            amount=amount,
            activity_type=f"{canon}_scan",
            target_repo=target_repo,
            description=description,
            created_at=now_utc(),
        )
        self.db.add(tx)
        await self.db.commit()
        await self.db.refresh(account)

        return {
            "remaining_credits": max(0, account.total_credits - account.consumed_credits),
            "consumed_credits": account.consumed_credits,
            "amount_deducted": amount,
            "transaction_id": str(tx.id),
        }

    def generate_invoice_pdf(self, invoice: BillingInvoice, account: CreditAccount) -> bytes:
        if not REPORTLAB_OK:
            raise HTTPException(status_code=500, detail="ReportLab PDF engine unavailable.")
        buf = io.BytesIO()
        doc = SimpleDocTemplate(buf, pagesize=A4, leftMargin=40, rightMargin=40, topMargin=40, bottomMargin=40)
        styles = getSampleStyleSheet()
        title_st = ParagraphStyle(
            "InvTitle", parent=styles["Normal"], fontName="Helvetica-Bold", fontSize=18, textColor=colors.HexColor("#111827")
        )
        sub_st = ParagraphStyle(
            "InvSub", parent=styles["Normal"], fontName="Helvetica", fontSize=9.5, textColor=colors.HexColor("#6B7280")
        )
        cell_st = ParagraphStyle(
            "InvCell", parent=styles["Normal"], fontName="Helvetica", fontSize=9.5, leading=13, textColor=colors.HexColor("#111827")
        )

        inv_date = invoice.invoice_date.strftime("%b %d, %Y") if invoice.invoice_date else now_utc().strftime("%b %d, %Y")
        billed_party = account.billing_name or "Workspace Owner"
        if getattr(account, "billing_company", None):
            billed_party = f"{account.billing_company} ({billed_party})"
        story = [
            Paragraph("kavach", ParagraphStyle("Brand", fontName="Helvetica-Bold", fontSize=14, textColor=colors.HexColor("#4F46E5"))),
            Spacer(1, 10),
            Paragraph(f"Invoice {invoice.invoice_number}", title_st),
            Paragraph(f"Issued {inv_date} · Status: {invoice.status}", sub_st),
            Spacer(1, 18),
            Paragraph(f"<b>Billed to:</b> {billed_party} ({account.billing_email or 'Not set'})", cell_st),
        ]
        if getattr(account, "billing_address", None):
            story.append(Paragraph(f"<b>Address:</b> {account.billing_address}", cell_st))
        if getattr(account, "tax_id", None):
            story.append(Paragraph(f"<b>Tax ID / GST:</b> {account.tax_id}", cell_st))
        story.append(Paragraph(f"<b>Plan tier:</b> {account.plan_tier} ({account.billing_cycle})", cell_st))
        story.append(Spacer(1, 16))

        tbl = Table(
            [
                [Paragraph("<b>DESCRIPTION</b>", sub_st), Paragraph("<b>STATUS</b>", sub_st), Paragraph("<b>AMOUNT</b>", sub_st)],
                [Paragraph(invoice.description, cell_st), Paragraph(invoice.status, cell_st), Paragraph(f"${invoice.amount:.2f} {invoice.currency}", cell_st)],
                [Paragraph("<b>Total</b>", cell_st), Paragraph("", cell_st), Paragraph(f"<b>${invoice.amount:.2f} {invoice.currency}</b>", cell_st)],
            ],
            colWidths=[310, 95, 110],
        )
        tbl.setStyle(
            TableStyle([
                ("BACKGROUND", (0, 0), (-1, 0), colors.HexColor("#F9FAFB")),
                ("LINEBELOW", (0, 0), (-1, -1), 0.6, colors.HexColor("#E5E7EB")),
                ("TOPPADDING", (0, 0), (-1, -1), 8),
                ("BOTTOMPADDING", (0, 0), (-1, -1), 8),
                ("LEFTPADDING", (0, 0), (-1, -1), 8),
                ("RIGHTPADDING", (0, 0), (-1, -1), 8),
            ])
        )
        story.append(tbl)
        story.append(Spacer(1, 20))
        story.append(Paragraph("Generated from Kavach billing database records.", sub_st))
        doc.build(story)
        return buf.getvalue()

    async def download_invoice_pdf(
        self, invoice_number: str, user: Optional[User] = None, org_id: Optional[uuid.UUID] = None
    ) -> Tuple[bytes, str]:
        account = await self.get_or_create_account(user, org_id)
        inv = (
            await self.db.execute(
                select(BillingInvoice).where(
                    BillingInvoice.account_id == account.id,
                    BillingInvoice.invoice_number == invoice_number,
                )
            )
        ).scalar_one_or_none()
        if not inv:
            raise HTTPException(status_code=404, detail=f"Invoice {invoice_number} not found.")
        return self.generate_invoice_pdf(inv, account), f"{inv.invoice_number}.pdf"

    async def download_all_invoices_zip(
        self, user: Optional[User] = None, org_id: Optional[uuid.UUID] = None
    ) -> bytes:
        account = await self.get_or_create_account(user, org_id)
        invoices = list(
            (
                await self.db.execute(
                    select(BillingInvoice)
                    .where(BillingInvoice.account_id == account.id)
                    .order_by(desc(BillingInvoice.invoice_date))
                )
            )
            .scalars()
            .all()
        )
        if not invoices:
            raise HTTPException(status_code=404, detail="No billing invoices found to export.")

        zbuf = io.BytesIO()
        with zipfile.ZipFile(zbuf, mode="w", compression=zipfile.ZIP_DEFLATED) as zf:
            for inv in invoices:
                pdf_bytes = self.generate_invoice_pdf(inv, account)
                zf.writestr(f"{inv.invoice_number}.pdf", pdf_bytes)
        return zbuf.getvalue()

    async def get_team(
        self, user: Optional[User] = None, org_id: Optional[uuid.UUID] = None
    ) -> Dict[str, Any]:
        """Returns real team members & pending invitations strictly from SQL records."""
        resolved_org_id = await self._resolve_org_id(user, org_id)
        query = select(OrganizationMember).where(OrganizationMember.is_active == True)
        if resolved_org_id:
            query = query.where(OrganizationMember.organization_id == resolved_org_id)
        elif user:
            query = query.where(OrganizationMember.user_id == user.id)
        members = list((await self.db.execute(query.limit(50))).scalars().all())

        from sqlalchemy import or_ as _or

        inv_query = select(Invitation).where(Invitation.status.in_(["pending", "PENDING"]))
        if resolved_org_id and user:
            inv_query = inv_query.where(
                _or(Invitation.organization_id == resolved_org_id, Invitation.inviter_id == user.id)
            )
        elif resolved_org_id:
            inv_query = inv_query.where(Invitation.organization_id == resolved_org_id)
        elif user:
            inv_query = inv_query.where(Invitation.inviter_id == user.id)
        invites_raw = list((await self.db.execute(inv_query.order_by(desc(Invitation.created_at)).limit(50))).scalars().all())
        seen_inv_emails = set()
        invites: List[Invitation] = []
        for inv in invites_raw:
            em = (inv.email or "").strip().lower()
            if em and em not in seen_inv_emails:
                seen_inv_emails.add(em)
                invites.append(inv)

        member_list: List[Dict[str, Any]] = []
        for m in members:
            u_obj = await self.db.get(User, m.user_id)
            u_name = (u_obj.name if u_obj and u_obj.name else None) or "Member"
            u_email = u_obj.email if u_obj else ""
            initials = "".join([part[0].upper() for part in u_name.split()[:2]]) or "M"
            member_list.append({
                "id": str(m.id),
                "name": u_name,
                "email": u_email,
                "initials": initials,
                "role": (m.role or "member").capitalize(),
                "status": "Active",
                "last_active": m.joined_at.strftime("%b %d") if getattr(m, "joined_at", None) else "Active",
            })

        if not member_list and user:
            u_name = user.name or user.email.split("@")[0]
            initials = "".join([part[0].upper() for part in u_name.split()[:2]]) or user.email[0].upper()
            member_list = [
                {
                    "id": str(user.id),
                    "name": u_name,
                    "email": user.email,
                    "initials": initials,
                    "role": "Owner" if user.is_superuser else "Admin",
                    "status": "Active",
                    "last_active": "Current session",
                }
            ]

        invite_list = [
            {
                "id": str(inv.id),
                "name": inv.email.split("@")[0].replace(".", " ").title() if inv.email else "Invited teammate",
                "email": inv.email,
                "initials": (inv.email[:2].upper() if inv.email else "?"),
                "role": (inv.role or "member").capitalize(),
                "status": "Pending",
                "last_active": inv.created_at.strftime("Invited %b %d") if getattr(inv, "created_at", None) else "Invited",
                "invite_url": f"/accept-invitation?token={inv.token}",
                "can_revoke": True,
            }
            for inv in invites
        ]

        account = await self.get_or_create_account(user, resolved_org_id)
        tier_key = (account.plan_tier or "free").lower()
        total_seats = PLAN_CATALOG.get(tier_key, PLAN_CATALOG["free"])["max_seats"]

        return {
            "members": member_list + invite_list,
            "total_seats": total_seats,
            "used_seats": len(member_list),
            "pending_invites_count": len(invite_list),
            "team_plan_seats": PLAN_CATALOG["team"]["max_seats"],
        }

    async def invite_teammate(
        self, inviter: Optional[User], org_id: Optional[uuid.UUID], email: str, role: str
    ) -> Dict[str, Any]:
        inv_email = (email or "").strip().lower()
        if not inv_email or "@" not in inv_email or "." not in inv_email.split("@")[-1]:
            raise HTTPException(status_code=400, detail="Valid teammate email address is required.")
        resolved_org_id = await self._resolve_org_id(inviter, org_id)
        clean_role = (role or "member").strip().lower()
        if clean_role not in ("admin", "member", "viewer", "auditor"):
            clean_role = "member"

        # Update existing pending invite rather than failing or duplicating
        existing_q = select(Invitation).where(
            Invitation.email == inv_email,
            Invitation.status.in_(["pending", "PENDING"]),
        )
        if resolved_org_id:
            existing_q = existing_q.where(Invitation.organization_id == resolved_org_id)
        elif inviter:
            existing_q = existing_q.where(Invitation.inviter_id == inviter.id)
        inv = (await self.db.execute(existing_q.limit(1))).scalar_one_or_none()
        if inv:
            inv.role = clean_role
            inv.expires_at = now_utc() + timedelta(days=7)
            inv.status = "PENDING"
        else:
            inv = Invitation(
                id=uuid.uuid4(),
                inviter_id=inviter.id if inviter else uuid.uuid4(),
                organization_id=resolved_org_id,
                email=inv_email,
                role=clean_role,
                status="PENDING",
            )
            self.db.add(inv)
        await self.db.commit()
        await self.db.refresh(inv)

        # Dispatch real invitation email when SMTP is configured (never fail DB invite persistence)
        invite_url = f"/accept-invitation?token={inv.token}"
        email_sent = False
        try:
            from app.services.notification_service import notification_service
            settings = get_settings()
            frontend_origin = (getattr(settings, "frontend_url", None) or "http://localhost:3002").rstrip("/")
            full_invite_url = f"{frontend_origin}{invite_url}"
            inviter_display = (getattr(inviter, "name", None) or getattr(inviter, "email", None) or "A teammate") if inviter else "Kavach Security"
            email_sent = await notification_service.send_email(
                to_email=inv_email,
                subject=f"{inviter_display} invited you to Kavach Security",
                template_name="team_invitation",
                context={
                    "inviter_name": inviter_display,
                    "role": clean_role.capitalize(),
                    "accept_invitation_url": full_invite_url,
                    "invite_url": full_invite_url,
                },
                user_id=inviter.id if inviter else None,
                db=self.db,
            )
        except Exception as exc:
            logger.info("Invitation DB row %s saved cleanly (email skipped: %s)", inv.id, exc)

        return {
            "success": True,
            "message": f"Added {inv_email} to team invitations ({clean_role.capitalize()}).",
            "invitation_id": str(inv.id),
            "invite_url": invite_url,
            "email_sent": bool(email_sent),
            "member": {
                "id": str(inv.id),
                "name": inv_email.split("@")[0].replace(".", " ").title(),
                "email": inv_email,
                "initials": inv_email[:2].upper(),
                "role": clean_role.capitalize(),
                "status": "Pending",
                "last_active": "Invited just now",
                "invite_url": invite_url,
                "can_revoke": True,
            },
        }

    async def revoke_invitation(self, user: Optional[User], invitation_id: str) -> Dict[str, Any]:
        try:
            inv_uuid = uuid.UUID(invitation_id)
        except ValueError:
            raise HTTPException(status_code=400, detail="Invalid invitation ID.")
        inv = await self.db.get(Invitation, inv_uuid)
        if not inv:
            raise HTTPException(status_code=404, detail="Invitation not found.")
        inv.status = "CANCELLED"
        await self.db.commit()
        return {"success": True, "id": str(inv.id)}


async def safe_deduct_scan_credits(
    db: AsyncSession,
    *,
    user: Optional[User] = None,
    org_id: Optional[uuid.UUID] = None,
    scan_type: str,
    target_repo: str,
) -> Optional[Dict[str, Any]]:
    """Shared atomic credit debit helper with structured warning logging (never suppresses silently)."""
    try:
        return await BillingService(db).deduct_scan_credits(
            user=user,
            org_id=org_id,
            scan_type=scan_type,
            target_repo=target_repo,
        )
    except Exception as exc:
        logger.warning("Scan credit debit warning (%s / %s): %s", scan_type, target_repo, exc)
        return None
