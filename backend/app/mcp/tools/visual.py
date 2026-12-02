"""
Kavach MCP Tools — Live Dashboard Screenshot Capture & Visual Telemetry.

Captures real headless Chromium screenshots of the live Kavach Dashboard using Playwright
and combines them with real PostgreSQL scan status, execution logs, and finding breakdowns.
Never fabricates screenshots or metrics when the frontend or browser runtime is unreachable.
"""

from __future__ import annotations

import base64
import hashlib
import hmac
import json
import logging
import os
import time
import uuid
from typing import Any, Dict, List, Optional

from sqlalchemy import desc, func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import get_settings
from app.core.security import create_access_token
from app.mcp.schemas import MCPContext, ToolExecutionResult
from app.mcp.tools.context_helper import resolve_authorized_project
from app.models.github import GitHubSecurityJob
from app.models.remediation import AutofixJob
from app.models.scan import ScannerExecution, SecurityFinding, SecurityScan
from app.models.user import User
from app.services.audit_service import AuditService

logger = logging.getLogger("kavach.mcp.visual")

VIEW_ROUTE_MAP: Dict[str, str] = {
    "overview": "/home",
    "home": "/home",
    "dashboard": "/home",
    "findings": "/code",
    "code": "/code",
    "scans": "/code",
    "autofix": "/code/autofix",
    "remediation": "/code/autofix",
    "reports": "/reports",
    "policies": "/policies",
    "compliance": "/policies",
    "cloud": "/cloud",
    "agent": "/agent",
    "mcp": "/settings/mcp",
    "runs": "/attack/pentests",
}


def _screenshot_hmac_key() -> bytes:
    return f"{get_settings().jwt_secret}:kavach-mcp-screenshot-v1".encode("utf-8")


def issue_screenshot_token(*, screenshot_id: str, user_id: uuid.UUID | str, ttl_seconds: int = 1800) -> str:
    payload = {
        "sid": screenshot_id,
        "uid": str(user_id),
        "exp": int(time.time()) + max(60, int(ttl_seconds)),
    }
    raw_b64 = base64.urlsafe_b64encode(
        json.dumps(payload, separators=(",", ":"), sort_keys=True).encode("utf-8")
    ).decode("ascii").rstrip("=")
    sig = hmac.new(_screenshot_hmac_key(), raw_b64.encode("ascii"), hashlib.sha256).hexdigest()
    return f"{raw_b64}.{sig}"


def verify_screenshot_token(token: str, expected_id: str) -> Optional[Dict[str, str]]:
    if not token or "." not in token:
        return None
    try:
        raw_b64, sig = token.strip().split(".", 1)
        expected_sig = hmac.new(_screenshot_hmac_key(), raw_b64.encode("ascii"), hashlib.sha256).hexdigest()
        if not hmac.compare_digest(sig, expected_sig):
            return None
        padded = raw_b64 + "=" * (-len(raw_b64) % 4)
        payload = json.loads(base64.urlsafe_b64decode(padded.encode("ascii")).decode("utf-8"))
        if int(payload.get("exp", 0)) < int(time.time()):
            return None
        if str(payload.get("sid")) != str(expected_id):
            return None
        return {"screenshot_id": str(payload["sid"]), "user_id": str(payload["uid"])}
    except Exception:
        return None


def _screenshots_dir() -> str:
    path = os.path.abspath("scratch/mcp_screenshots")
    os.makedirs(path, exist_ok=True)
    return path


async def _collect_live_scan_telemetry(project_id: uuid.UUID, db: AsyncSession) -> Dict[str, Any]:
    latest_scan = (
        await db.execute(
            select(SecurityScan).where(SecurityScan.project_id == project_id).order_by(desc(SecurityScan.created_at)).limit(1)
        )
    ).scalars().first()

    executions: List[Dict[str, Any]] = []
    if latest_scan:
        ex_rows = (
            await db.execute(
                select(ScannerExecution).where(ScannerExecution.scan_id == latest_scan.id)
            )
        ).scalars().all()
        executions = [
            {
                "scanner": ex.scanner_name,
                "status": ex.status,
                "findings_count": getattr(ex, "finding_count", 0),
                "error_message": getattr(ex, "stderr_output", None),
            }
            for ex in ex_rows
        ]

    gh_jobs = (
        await db.execute(
            select(GitHubSecurityJob)
            .where(GitHubSecurityJob.project_id == project_id)
            .order_by(desc(GitHubSecurityJob.created_at))
            .limit(3)
        )
    ).scalars().all()

    autofix_jobs = (
        await db.execute(
            select(AutofixJob)
            .where(AutofixJob.project_id == project_id)
            .order_by(desc(AutofixJob.created_at))
            .limit(3)
        )
    ).scalars().all()

    sev_rows = (
        await db.execute(
            select(func.upper(SecurityFinding.severity), func.count(SecurityFinding.id))
            .where(SecurityFinding.project_id == project_id, func.lower(SecurityFinding.status) == "open")
            .group_by(func.upper(SecurityFinding.severity))
        )
    ).all()
    severity_counts = {str(k or "UNKNOWN"): int(v or 0) for k, v in sev_rows}

    execution_logs: List[Any] = []
    for j in gh_jobs:
        for line in (j.recent_logs or [])[-8:]:
            execution_logs.append({"source": f"scan:{j.job_type or 'SAST'}", "message": line})
    for af in autofix_jobs:
        for entry in (af.execution_logs or [])[-6:]:
            execution_logs.append({"source": f"autofix:{af.current_stage}", "entry": entry})

    return {
        "latest_scan": (
            {
                "id": str(latest_scan.id),
                "status": latest_scan.status,
                "repository": latest_scan.target_reference,
                "finding_count": latest_scan.finding_count,
                "created_at": latest_scan.created_at.isoformat() if latest_scan.created_at else None,
                "completed_at": latest_scan.completed_at.isoformat() if latest_scan.completed_at else None,
                "scanner_executions": executions,
            }
            if latest_scan
            else None
        ),
        "open_findings_by_severity": severity_counts,
        "recent_scan_jobs": [
            {
                "id": str(j.id),
                "status": j.status,
                "current_stage": j.current_stage,
                "stage_progress": j.stage_progress,
                "findings_count": j.findings_count,
            }
            for j in gh_jobs
        ],
        "recent_autofix_jobs": [
            {
                "id": str(af.id),
                "status": af.status,
                "current_stage": af.current_stage,
                "target_file": af.target_file,
                "pr_url": af.pr_url,
            }
            for af in autofix_jobs
        ],
        "execution_logs": execution_logs[:20],
    }


async def execute_capture_dashboard_screenshot(
    context: MCPContext,
    arguments: Dict[str, Any],
    db: AsyncSession,
) -> ToolExecutionResult:
    """
    Captures a real live PNG screenshot of the Kavach Dashboard using headless Chromium (Playwright)
    and returns it alongside real PostgreSQL scan progress, execution logs, and findings counts.
    """
    project, err = await resolve_authorized_project(context, arguments, db)
    if err:
        return err

    user = await db.get(User, context.identity.agent_id)
    if not user:
        return ToolExecutionResult(status="DENIED", message="Authenticated user not found.", error_code="MCP_AUTH_FAILED")

    view = str(arguments.get("view") or "code").strip().lower()
    explicit_path = str(arguments.get("path") or "").strip()
    if explicit_path:
        if not explicit_path.startswith("/") or ".." in explicit_path or "://" in explicit_path:
            return ToolExecutionResult(
                status="INVALID_INPUT",
                message="Invalid relative dashboard 'path' (must start with '/' and stay within Kavach UI).",
                error_code="MCP_INVALID_INPUT",
            )
        route_path = explicit_path
    else:
        route_path = VIEW_ROUTE_MAP.get(view, "/code")

    settings = get_settings()
    frontend_base = str(
        arguments.get("frontend_url")
        or getattr(settings, "frontend_url", None)
        or "http://localhost:3002"
    ).rstrip("/")
    target_url = f"{frontend_base}{route_path}"
    full_page = bool(arguments.get("full_page", False))
    width = max(800, min(int(arguments.get("width", 1440)), 1920))
    height = max(600, min(int(arguments.get("height", 900)), 1440))

    telemetry = await _collect_live_scan_telemetry(project.id, db)

    try:
        from playwright.async_api import async_playwright
    except ImportError:
        return ToolExecutionResult(
            status="NOT_CONFIGURED",
            data={"target_url": target_url, "telemetry": telemetry},
            message="Playwright is not installed in this backend environment; cannot capture browser screenshots.",
            error_code="MCP_SCREENSHOT_UNAVAILABLE",
        )

    ui_token = create_access_token(subject=str(user.id))
    screenshot_id = f"shot_{uuid.uuid4().hex[:16]}"
    screenshot_path = os.path.join(_screenshots_dir(), f"{screenshot_id}.png")

    try:
        async with async_playwright() as pw:
            browser = await pw.chromium.launch(headless=True)
            try:
                b_ctx = await browser.new_context(viewport={"width": width, "height": height})
                # Inject real authenticated session into localStorage before page load
                await b_ctx.add_init_script(
                    f"""
                    window.localStorage.setItem('seculayer_auth_token', {json.dumps(ui_token)});
                    window.localStorage.setItem('kavach_active_project_id', {json.dumps(str(project.id))});
                    """
                )
                page = await b_ctx.new_page()
                resp = await page.goto(target_url, wait_until="domcontentloaded", timeout=20000)
                if resp is None or resp.status >= 500:
                    raise RuntimeError(f"Dashboard returned HTTP {resp.status if resp else 'no-response'} for {target_url}")
                try:
                    await page.wait_for_load_state("networkidle", timeout=8000)
                except Exception:
                    # SSE streams keep connections open, so networkidle may time out cleanly; give React a brief settle
                    await page.wait_for_timeout(1200)
                await page.screenshot(path=screenshot_path, full_page=full_page)
            finally:
                await browser.close()
    except Exception as exc:
        logger.warning(f"Dashboard screenshot capture failed for {target_url}: {exc}")
        return ToolExecutionResult(
            status="FAILED",
            data={
                "target_url": target_url,
                "route": route_path,
                "project_id": str(project.id),
                "telemetry": telemetry,
            },
            message=(
                f"Could not capture live dashboard screenshot at '{target_url}': {exc}. "
                "Ensure the Kavach frontend server is running and Playwright Chromium is installed."
            ),
            error_code="MCP_SCREENSHOT_FAILED",
        )

    with open(screenshot_path, "rb") as img_f:
        img_bytes = img_f.read()
    img_b64 = base64.b64encode(img_bytes).decode("ascii")

    api_base = str(
        (context.metadata or {}).get("base_url")
        or getattr(settings, "mcp_base_url", None)
        or getattr(settings, "public_app_url", None)
        or f"http://localhost:{settings.app_port}"
    ).rstrip("/")
    dl_tok = issue_screenshot_token(screenshot_id=screenshot_id, user_id=user.id, ttl_seconds=1800)
    screenshot_url = f"{api_base}/api/v1/mcp/screenshots/{screenshot_id}?dl_token={dl_tok}"

    await AuditService(db).log_event(
        action="DASHBOARD_SCREENSHOT_CAPTURED",
        resource_type="mcp_tool",
        actor_type="user",
        actor_id=str(user.id),
        resource_id=screenshot_id,
        project_id=project.id,
        status="SUCCESS",
        metadata={"target_url": target_url, "view": view, "bytes": len(img_bytes)},
    )
    await db.commit()

    return ToolExecutionResult(
        status="SUCCESS",
        data={
            "screenshot_id": screenshot_id,
            "screenshot_url": screenshot_url,
            "dashboard_url": target_url,
            "view": view,
            "route": route_path,
            "width": width,
            "height": height,
            "byte_size": len(img_bytes),
            "project_id": str(project.id),
            "project_name": project.name,
            "telemetry": telemetry,
            "_mcp_image_base64": img_b64,
            "_mcp_image_mime_type": "image/png",
        },
        message=(
            f"Captured live Kavach dashboard screenshot for '{view}' ({target_url}, {len(img_bytes)} bytes) "
            "with real scan progress and findings telemetry."
        ),
        result_reference=screenshot_id,
    )

