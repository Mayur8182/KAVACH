"""
Unified Kavach Supply Chain Workspace Service.

Handles:
- Workspace / connected GitHub repository resolution & discovery
- Live file acquisition via local git workspace clone (ephemeral mkdtemp) or GitHub Contents API
- Asynchronous real 6-stage Supply Chain Scan execution persisted in PostgreSQL
- Real CycloneDX 1.5 JSON SBOM serialization & download
- Workspace state serialization for UI hydration & live polling
"""

from __future__ import annotations

import asyncio
import hashlib
import logging
import os
import shutil
import tempfile
import time
import uuid
from datetime import datetime, timedelta, timezone
from typing import Any, Dict, List, Optional, Tuple

import httpx
from sqlalchemy import desc, select
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import defer

from app.core.config import get_settings
from app.core.database import AsyncSessionLocal
from app.engines.supply_chain.workspace_scanner import (
    SUPPLY_CHAIN_CHECKS,
    SUPPLY_CHAIN_CHECK_ENGINES,
    SupplyChainWorkspaceScanner,
    is_supply_chain_file,
)
from app.integrations.github.workspace import GitHubWorkspaceManager, _safe_run_subprocess
from app.models.github import GitHubInstallation, GitHubRepository
from app.models.project import Project
from app.models.supply_chain_models import (
    SupplyChainFinding,
    SupplyChainPullRequest,
    SupplyChainScan,
)
from app.models.user import User
from app.services.audit_service import AuditService

logger = logging.getLogger("kavach.supply_chain.workspace_service")

# Process-wide short cache: sha256(token) -> (is_valid, checked_monotonic_ts)
_GITHUB_TOKEN_VALIDITY_CACHE: Dict[str, Tuple[bool, float]] = {}
_SC_ASSIGNEE_COLS_READY = False


async def _ensure_sc_assignee_columns(db: AsyncSession) -> None:
    global _SC_ASSIGNEE_COLS_READY
    if _SC_ASSIGNEE_COLS_READY:
        return
    from sqlalchemy import inspect as _sa_inspect, text as _sql_text

    conn = await db.connection()
    existing_cols = await conn.run_sync(
        lambda sync_conn: {c["name"] for c in _sa_inspect(sync_conn).get_columns("supply_chain_findings")}
    )
    dialect_name = conn.dialect.name
    id_col_type = "UUID" if "postgres" in dialect_name else "VARCHAR(36)"
    needed = [
        ("assigned_to_id", id_col_type),
        ("assigned_to_name", "VARCHAR(255)"),
        ("assigned_to_email", "VARCHAR(255)"),
    ]
    for col_name, col_type in needed:
        if col_name not in existing_cols:
            await db.execute(_sql_text(f"ALTER TABLE supply_chain_findings ADD COLUMN {col_name} {col_type}"))
    await db.commit()
    _SC_ASSIGNEE_COLS_READY = True


def _human_elapsed(dt: Optional[datetime]) -> str:
    if not dt:
        return "Never"
    if dt.tzinfo is None:
        dt = dt.replace(tzinfo=timezone.utc)
    diff = int((datetime.now(timezone.utc) - dt).total_seconds())
    if diff < 15:
        return "Just now"
    if diff < 60:
        return f"{diff}s ago"
    if diff < 3600:
        return f"{diff // 60}m ago"
    if diff < 86400:
        return f"{diff // 3600}h ago"
    return f"{diff // 86400}d ago"


def serialize_sc_scan(scan: Optional[SupplyChainScan]) -> Optional[Dict[str, Any]]:
    if not scan:
        return None
    checks_list = list(scan.checks_status or [])
    total_checks = len(checks_list) if checks_list else len(SUPPLY_CHAIN_CHECKS)
    done_checks = sum(1 for c in checks_list if isinstance(c, dict) and c.get("status") == "done")

    now = datetime.now(timezone.utc)
    start_dt = scan.started_at
    if start_dt and start_dt.tzinfo is None:
        start_dt = start_dt.replace(tzinfo=timezone.utc)
    end_dt = scan.completed_at or now
    if end_dt.tzinfo is None:
        end_dt = end_dt.replace(tzinfo=timezone.utc)

    elapsed_seconds = round(max(0.0, (end_dt - start_dt).total_seconds()), 1) if start_dt else 0.0

    # Weighted remaining time estimation from actual workspace size + observed per-check velocity
    weights = [2.0, 3.0, 0.6, 1.5, 0.7, 1.6, 1.6, 0.6]
    if len(weights) != total_checks:
        weights = [1.0] * total_checks
    files_cnt = len(scan.files_read or [])
    pkgs_cnt = scan.packages_scanned or 0

    if scan.status in ("COMPLETED", "FAILED", "CANCELLED"):
        estimated_total = elapsed_seconds
        estimated_remaining = 0.0
    else:
        baseline_total = max(6.0, round(4.0 + files_cnt * 0.35 + (pkgs_cnt / 200.0) * 1.4, 1))
        if done_checks > 0 and elapsed_seconds > 0.2:
            done_w = max(0.5, sum(weights[:done_checks]))
            rem_w = sum(weights[done_checks:])
            pace_rem = round((elapsed_seconds / done_w) * rem_w, 1)
            estimated_remaining = max(1.0, min(90.0, pace_rem))
            estimated_total = round(elapsed_seconds + estimated_remaining, 1)
        else:
            estimated_total = max(baseline_total, elapsed_seconds + 3.0)
            estimated_remaining = max(1.0, round(estimated_total - elapsed_seconds, 1))

    return {
        "id": str(scan.id),
        "project_id": str(scan.project_id),
        "repository_id": str(scan.repository_id) if scan.repository_id else None,
        "repository_name": scan.repository_name or "",
        "branch_name": scan.branch_name or "main",
        "status": scan.status,
        "current_step_index": scan.current_step_index or 0,
        "total_checks": total_checks,
        "current_step_label": scan.current_step_label or "Queued",
        "checks_status": checks_list,
        "packages_scanned": pkgs_cnt,
        "direct_packages": scan.direct_packages or 0,
        "transitive_packages": scan.transitive_packages or 0,
        "files_read": scan.files_read or [],
        "engines_used": scan.engines_used or [],
        "scan_logs": scan.scan_logs or [],
        "findings_count": scan.findings_count or 0,
        "has_sbom": bool(scan.sbom_json and (scan.sbom_json.get("components") or scan.sbom_json.get("bomFormat"))),
        "error_message": scan.error_message,
        "elapsed_seconds": elapsed_seconds,
        "estimated_total_seconds": estimated_total,
        "estimated_remaining_seconds": estimated_remaining,
        "last_scan_human": _human_elapsed(scan.completed_at or scan.started_at),
        "started_at": scan.started_at.isoformat() if scan.started_at else None,
        "completed_at": scan.completed_at.isoformat() if scan.completed_at else None,
    }


def serialize_sc_finding(f: SupplyChainFinding) -> Dict[str, Any]:
    return {
        "id": str(f.id),
        "code": f.code,
        "scan_id": str(f.scan_id),
        "project_id": str(f.project_id),
        "repository_id": str(f.repository_id) if f.repository_id else None,
        "pr_id": str(f.pr_id) if f.pr_id else None,
        "sev": f.severity,
        "type": f.finding_type,
        "check_index": f.check_index or 0,
        "title": f.title,
        "pkg": f.package_ref,
        "file": f.file_path,
        "why": f.why,
        "root_cause": f.root_cause,
        "path": f.dependency_path or [],
        "ev": f.evidence or [],
        "before": f.before_snippet or "",
        "after": f.after_snippet or "",
        "fix_available": bool(f.fix_available),
        "status": f.status,
        "assignee": (
            {
                "id": str(f.assigned_to_id) if getattr(f, "assigned_to_id", None) else None,
                "name": getattr(f, "assigned_to_name", None) or getattr(f, "assigned_to_email", None),
                "email": getattr(f, "assigned_to_email", None) or "",
                "initials": "".join(
                    p[0].upper()
                    for p in ((getattr(f, "assigned_to_name", None) or getattr(f, "assigned_to_email", None) or "?").split())[:2]
                    if p
                ) or "?",
            }
            if (getattr(f, "assigned_to_name", None) or getattr(f, "assigned_to_email", None))
            else None
        ),
        "analysis_result": f.analysis_result or {},
        "test_results": f.test_results or {},
        "rescan_result": f.rescan_result or {},
        "audit_trail": f.audit_trail or [],
        "created_at": f.created_at.isoformat() if f.created_at else None,
    }


def serialize_sc_pr(pr: SupplyChainPullRequest) -> Dict[str, Any]:
    return {
        "id": str(pr.id),
        "num": pr.pr_number,
        "url": pr.pr_url or "",
        "branch": pr.branch_name,
        "base_branch": pr.base_branch or "main",
        "title": pr.title,
        "status": pr.status,
        "ids": pr.finding_ids or [],
        "changes": [
            {
                "file": c.get("file", ""),
                "before": c.get("before", ""),
                "after": c.get("after", ""),
                "title": c.get("title", ""),
            }
            for c in (pr.changed_files or [])
        ],
        "revert_pr_number": pr.revert_pr_number,
        "error_message": pr.error_message,
        "created_at": pr.created_at.isoformat() if pr.created_at else None,
    }


class SupplyChainWorkspaceService:
    """Orchestrates real Supply Chain scanning, discovery, SBOM generation, and DB persistence."""

    def __init__(self, db: AsyncSession) -> None:
        self.db = db
        self.settings = get_settings()
        self.scanner = SupplyChainWorkspaceScanner()
        self.ws_manager = GitHubWorkspaceManager()
        self.audit = AuditService(db)
        self.last_token_error: Optional[str] = None
        self._last_repo_accessible: bool = False

    async def resolve_project_id(
        self, project_id: Optional[str], current_user: Optional[User] = None
    ) -> uuid.UUID:
        if project_id:
            try:
                pid = uuid.UUID(project_id)
                proj = await self.db.get(Project, pid)
                if proj:
                    return proj.id
            except ValueError:
                pass
        if current_user:
            p = (
                await self.db.execute(
                    select(Project)
                    .where(Project.owner_id == current_user.id)
                    .order_by(Project.created_at.desc())
                    .limit(1)
                )
            ).scalar_one_or_none()
            if p:
                return p.id
        first = (
            await self.db.execute(select(Project).order_by(Project.created_at.asc()).limit(1))
        ).scalar_one_or_none()
        if first:
            return first.id
        if current_user:
            p = Project(id=uuid.uuid4(), name="Supply Chain Workspace", owner_id=current_user.id)
            self.db.add(p)
            await self.db.flush()
            return p.id
        raise ValueError("No active project available for Supply Chain workspace.")

    async def _is_github_token_usable(self, token: str) -> bool:
        """Validates a candidate GitHub token against /rate_limit (cached 90s); rejects 401 tokens."""
        if not token or token.startswith("gAAAAA"):
            return False
        thash = hashlib.sha256(token.encode("utf-8", errors="ignore")).hexdigest()
        now = time.monotonic()
        cached = _GITHUB_TOKEN_VALIDITY_CACHE.get(thash)
        if cached and (now - cached[1]) < 90.0:
            return cached[0]
        try:
            async with httpx.AsyncClient(timeout=4.0) as client:
                r = await client.get(
                    "https://api.github.com/rate_limit",
                    headers={"Authorization": f"Bearer {token}", "User-Agent": "Kavach-SupplyChain"},
                )
                valid = r.status_code != 401
                _GITHUB_TOKEN_VALIDITY_CACHE[thash] = (valid, now)
                return valid
        except Exception:
            # Offline/transient timeout: don't discard candidate solely due to local network hiccup
            return True

    async def _try_refresh_github_oauth_token(self, r_integ: Any) -> Optional[str]:
        """Refreshes an expired GitHub App user-to-server token using saved refresh_token."""
        from app.core.encryption import decrypt_secret, encrypt_secret

        enc_ref = getattr(r_integ, "refresh_token_encrypted", None)
        client_id = getattr(self.settings, "github_client_id", None) or os.getenv("GITHUB_CLIENT_ID")
        client_secret = getattr(self.settings, "github_client_secret", None) or os.getenv("GITHUB_CLIENT_SECRET")
        if not enc_ref or not client_id or not client_secret:
            return None
        ref_tok = decrypt_secret(enc_ref)
        if not ref_tok or ref_tok.startswith("gAAAAA"):
            return None
        try:
            async with httpx.AsyncClient(timeout=10.0) as client:
                r = await client.post(
                    "https://github.com/login/oauth/access_token",
                    headers={"Accept": "application/json"},
                    data={
                        "client_id": client_id,
                        "client_secret": client_secret,
                        "grant_type": "refresh_token",
                        "refresh_token": ref_tok,
                    },
                )
                if r.status_code != 200:
                    return None
                data = r.json() or {}
                new_tok = data.get("access_token")
                if not new_tok:
                    return None
                r_integ.access_token_encrypted = encrypt_secret(new_tok) or new_tok
                if data.get("refresh_token"):
                    r_integ.refresh_token_encrypted = encrypt_secret(data["refresh_token"]) or data["refresh_token"]
                if data.get("expires_in"):
                    r_integ.token_expires_at = datetime.now(timezone.utc) + timedelta(seconds=int(data["expires_in"]))
                r_integ.updated_at = datetime.now(timezone.utc)
                await self.db.commit()
                return str(new_tok)
        except Exception as exc:
            logger.debug("GitHub OAuth refresh token exchange failed: %s", exc)
            return None

    async def get_github_token(
        self, repo: Optional[GitHubRepository] = None, verify_online: bool = True
    ) -> Optional[str]:
        self.last_token_error = None
        candidates: List[Tuple[str, str, Optional[Any]]] = []

        # 1. Prefer short-lived GitHub App installation token when App PEM key is configured
        if repo and repo.installation_id:
            try:
                from app.integrations.github.client import GitHubClient

                inst = await self.db.get(GitHubInstallation, repo.installation_id)
                if inst and inst.github_installation_id:
                    client = GitHubClient()
                    if client.auth.is_configured():
                        inst_tok = await client.get_installation_token(inst.github_installation_id)
                        if inst_tok:
                            candidates.append(("GitHub App installation", inst_tok, None))
            except Exception as exc:
                logger.debug("GitHub App installation token lookup failed: %s", exc)

        # 2. Connected user OAuth integration tokens in DB (with auto-refresh support)
        try:
            import json as _json
            from app.core.encryption import decrypt_secret
            from app.models.integration_models import RealIntegration
            from app.models.integration import Integration

            r_stmt = (
                select(RealIntegration)
                .where(RealIntegration.provider == "github", RealIntegration.status == "connected")
                .order_by(desc(RealIntegration.updated_at))
                .limit(3)
            )
            for r_integ in (await self.db.execute(r_stmt)).scalars().all():
                if r_integ.access_token_encrypted:
                    dec = decrypt_secret(r_integ.access_token_encrypted)
                    if dec and not dec.startswith("gAAAAA"):
                        candidates.append(("RealIntegration", dec, r_integ))

            i_stmt = (
                select(Integration)
                .where(Integration.provider == "github", Integration.is_connected == True)
                .order_by(desc(Integration.updated_at))
                .limit(3)
            )
            for i_integ in (await self.db.execute(i_stmt)).scalars().all():
                if i_integ.credentials_json:
                    creds = _json.loads(i_integ.credentials_json)
                    if creds.get("access_token"):
                        candidates.append(("Integration", creds["access_token"], None))
        except Exception as exc:
            logger.debug("GitHub integration token lookup notice: %s", exc)

        # 3. Environment GITHUB_TOKEN fallback
        env_tok = getattr(self.settings, "github_token", None) or os.getenv("GITHUB_TOKEN")
        if env_tok:
            candidates.append(("GITHUB_TOKEN", env_tok, None))

        if not verify_online:
            for _, tok, _ in candidates:
                if tok and not tok.startswith("gAAAAA"):
                    return tok
            return None

        saw_expired = False
        for src, tok, r_integ_obj in candidates:
            if await self._is_github_token_usable(tok):
                return tok
            if r_integ_obj is not None:
                refreshed = await self._try_refresh_github_oauth_token(r_integ_obj)
                if refreshed and await self._is_github_token_usable(refreshed):
                    return refreshed
            saw_expired = True
            logger.warning("Ignoring expired/invalid GitHub token from %s (HTTP 401)", src)

        if saw_expired:
            self.last_token_error = (
                "AUTHENTICATION FAILED (GitHub 401): The saved GitHub OAuth token expired (8h lifetime) and no refresh_token or GITHUB_PRIVATE_KEY is stored yet. "
                "Reconnect GitHub once in Integrations (to persist an auto-refreshing token) or set GITHUB_PRIVATE_KEY in backend/.env."
            )
        return None

    async def list_repositories(self, project_id: uuid.UUID) -> List[GitHubRepository]:
        stmt = (
            select(GitHubRepository)
            .where(GitHubRepository.project_id == project_id)
            .order_by(desc(GitHubRepository.created_at))
        )
        repos = list((await self.db.execute(stmt)).scalars().all())
        if not repos:
            repos = list(
                (await self.db.execute(select(GitHubRepository).order_by(desc(GitHubRepository.created_at)).limit(25)))
                .scalars()
                .all()
            )
        return repos

    async def resolve_repository(
        self, project_id: uuid.UUID, repository_id: Optional[str] = None
    ) -> Optional[GitHubRepository]:
        if repository_id:
            try:
                repo = await self.db.get(GitHubRepository, uuid.UUID(repository_id))
                if repo:
                    return repo
            except ValueError:
                # Try lookup by full_name or name
                repo = (
                    await self.db.execute(
                        select(GitHubRepository).where(
                            (GitHubRepository.full_name == repository_id) | (GitHubRepository.name == repository_id)
                        ).limit(1)
                    )
                ).scalar_one_or_none()
                if repo:
                    return repo
        repos = await self.list_repositories(project_id)
        return repos[0] if repos else None

    async def collect_repo_files(
        self, repo: GitHubRepository, gh_token: Optional[str], workspace_root: Optional[str] = None
    ) -> Tuple[Dict[str, str], List[str]]:
        """
        Fetches real supply-chain-relevant files from:
          1. Local mirror / workspace_root (if provided)
          2. GitHub Git Trees + Contents API (fast & zero leftover disk clone)
          3. Ephemeral git clone into tempfile.mkdtemp(prefix='kavach_sc_') with automatic cleanup
        """
        ignored_dirs = {".git", "node_modules", ".next", "venv", ".venv", "__pycache__", "dist", "build", "scratch"}
        files_map: Dict[str, str] = {}
        self._last_repo_accessible = False
        self._last_gitlink_paths: List[str] = []

        def _walk_dir(root_dir: str) -> None:
            for root, dirs, filenames in os.walk(root_dir):
                dirs[:] = [d for d in dirs if d not in ignored_dirs]
                for fn in sorted(filenames):
                    full_p = os.path.join(root, fn)
                    rel_p = os.path.relpath(full_p, root_dir).replace("\\", "/")
                    if not is_supply_chain_file(rel_p):
                        continue
                    if os.path.getsize(full_p) > 4_000_000:
                        continue
                    with open(full_p, "r", encoding="utf-8-sig", errors="replace") as fp:
                        files_map[rel_p] = fp.read()
                    if len(files_map) >= 300:
                        return

        # 1. Explicit workspace root
        if workspace_root and os.path.isdir(workspace_root):
            self._last_repo_accessible = True
            _walk_dir(workspace_root)
            if files_map:
                return files_map, sorted(files_map.keys())

        # 2. Cached local clone mirror if present
        clean_name = (repo.name or "repo").replace(".git", "")
        for cand in [
            os.path.join(self.ws_manager.base_dir, f"repo_{repo.id}"),
            os.path.join(self.ws_manager.base_dir, clean_name),
            os.path.join(self.ws_manager.base_dir, f"repo_{clean_name}"),
        ]:
            if os.path.isdir(cand):
                self._last_repo_accessible = True
                _walk_dir(cand)
                if files_map:
                    return files_map, sorted(files_map.keys())

        # 3. GitHub REST Git Trees + raw files across ENTIRE repository (no tight 40-file cap)
        if repo.full_name:
            branch = repo.default_branch or "main"
            base_headers = {"Accept": "application/vnd.github+json", "User-Agent": "Kavach-SupplyChain"}
            headers = dict(base_headers)
            if gh_token:
                headers["Authorization"] = f"Bearer {gh_token}"
            try:
                async with httpx.AsyncClient(timeout=25.0) as client:
                    tree_resp = await client.get(
                        f"https://api.github.com/repos/{repo.full_name}/git/trees/{branch}?recursive=1",
                        headers=headers,
                    )
                    if tree_resp.status_code == 401 and "Authorization" in headers:
                        headers = dict(base_headers)
                        tree_resp = await client.get(
                            f"https://api.github.com/repos/{repo.full_name}/git/trees/{branch}?recursive=1",
                            headers=headers,
                        )
                    if tree_resp.status_code == 200:
                        self._last_repo_accessible = True
                        raw_tree = (tree_resp.json() or {}).get("tree") or []
                        gitlink_paths = [
                            str(item.get("path") or "")
                            for item in raw_tree
                            if item.get("type") == "commit" or str(item.get("mode") or "") == "160000"
                        ]
                        has_gitmodules = any(
                            str(item.get("path") or "").lower() == ".gitmodules" for item in raw_tree
                        )
                        if gitlink_paths:
                            self._last_gitlink_paths = [p for p in gitlink_paths if p]

                        candidates = [
                            item.get("path")
                            for item in raw_tree
                            if item.get("type") == "blob" and is_supply_chain_file(str(item.get("path") or ""))
                        ][:300]

                        blob_sem = asyncio.Semaphore(16)

                        async def _fetch_blob(rel: str) -> Optional[Tuple[str, str]]:
                            async with blob_sem:
                                raw_url = f"https://raw.githubusercontent.com/{repo.full_name}/{branch}/{rel}"
                                if "Authorization" not in headers:
                                    r_raw = await client.get(raw_url, headers={"User-Agent": "Kavach-SupplyChain"})
                                    if r_raw.status_code == 200:
                                        return rel, r_raw.text.lstrip("\ufeff")
                                r = await client.get(
                                    f"https://api.github.com/repos/{repo.full_name}/contents/{rel}?ref={branch}",
                                    headers={**headers, "Accept": "application/vnd.github.raw"},
                                )
                                if r.status_code == 401 and "Authorization" in headers:
                                    r = await client.get(
                                        raw_url,
                                        headers={"User-Agent": "Kavach-SupplyChain"},
                                    )
                                elif r.status_code == 403:
                                    r = await client.get(
                                        raw_url,
                                        headers={"User-Agent": "Kavach-SupplyChain"},
                                    )
                                if r.status_code == 200:
                                    return rel, r.text.lstrip("\ufeff")
                                return None

                        fetched = await asyncio.gather(*(_fetch_blob(p) for p in candidates if p), return_exceptions=True)
                        for res in fetched:
                            if isinstance(res, tuple):
                                files_map[res[0]] = res[1]
                        if files_map or (not candidates and not has_gitmodules):
                            return files_map, sorted(files_map.keys())
                        if not files_map:
                            logger.warning(
                                "GitHub blob/submodule fallback to git clone for %s (candidates=%d, gitmodules=%s)",
                                repo.full_name,
                                len(candidates),
                                has_gitmodules,
                            )
            except Exception as exc:
                logger.warning("GitHub API tree acquisition warning for %s: %s", repo.full_name, exc)

        # 4. Isolated ephemeral shallow clone (unique tempfile.mkdtemp, always cleaned up)
        clone_url = repo.clone_url or (f"https://github.com/{repo.full_name}.git" if repo.full_name else None)
        if clone_url:
            if gh_token and clone_url.startswith("https://"):
                prefix = f"https://{gh_token}@" if gh_token.startswith(("ghp_", "github_pat_")) else f"https://x-access-token:{gh_token}@"
                auth_url = clone_url.replace("https://", prefix, 1)
            else:
                auth_url = clone_url

            tmp_dir = tempfile.mkdtemp(prefix="kavach_sc_")
            try:
                branch = repo.default_branch or "main"
                code, _, stderr = await _safe_run_subprocess(
                    ["git", "clone", "--depth", "1", "--recurse-submodules", "--shallow-submodules", "--branch", branch, auth_url, tmp_dir],
                    timeout=90.0,
                )
                if code != 0 and auth_url != clone_url:
                    # Retry anonymous shallow clone if public repo and auth_url token failed
                    shutil.rmtree(tmp_dir, ignore_errors=True)
                    tmp_dir = tempfile.mkdtemp(prefix="kavach_sc_anon_")
                    code, _, stderr = await _safe_run_subprocess(
                        ["git", "clone", "--depth", "1", "--recurse-submodules", "--shallow-submodules", "--branch", branch, clone_url, tmp_dir],
                        timeout=90.0,
                    )
                if code != 0:
                    shutil.rmtree(tmp_dir, ignore_errors=True)
                    tmp_dir = tempfile.mkdtemp(prefix="kavach_sc_fb_")
                    code, _, stderr = await _safe_run_subprocess(
                        ["git", "clone", "--depth", "1", "--recurse-submodules", "--shallow-submodules", clone_url, tmp_dir],
                        timeout=90.0,
                    )
                if code == 0 and os.path.isdir(tmp_dir):
                    self._last_repo_accessible = True
                    _walk_dir(tmp_dir)
                    if not files_map and not self._last_gitlink_paths:
                        ls_c, ls_out, _ = await _safe_run_subprocess(["git", "-C", tmp_dir, "ls-files", "--stage"], timeout=10.0)
                        if ls_c == 0 and ls_out:
                            gitlinks = []
                            for ln in ls_out.decode("utf-8", errors="replace").splitlines():
                                if ln.startswith("160000 ") and "\t" in ln:
                                    gitlinks.append(ln.split("\t", 1)[1].strip())
                            if gitlinks:
                                self._last_gitlink_paths = gitlinks
                elif not files_map:
                    err_txt = (stderr or b"").decode("utf-8", errors="replace").strip()
                    raise RuntimeError(
                        f"Could not access repository '{repo.full_name}': {err_txt or 'git clone failed'}"
                    )
            finally:
                shutil.rmtree(tmp_dir, ignore_errors=True)

        return files_map, sorted(files_map.keys())

    async def get_workspace_state(
        self, project_id: uuid.UUID, repository_id: Optional[str] = None, user: Optional[User] = None
    ) -> Dict[str, Any]:
        await _ensure_sc_assignee_columns(self.db)
        repos = await self.list_repositories(project_id)
        active_repo = await self.resolve_repository(project_id, repository_id)
        project = await self.db.get(Project, project_id)
        gh_token = await self.get_github_token(active_repo, verify_online=False)
        owner_user = user or (await self.db.get(User, project.owner_id) if project and project.owner_id else None)
        team_members: List[Dict[str, Any]] = []
        try:
            from app.services.billing_service import BillingService

            team_payload = await BillingService(self.db).get_team(user=owner_user)
            team_members = list(team_payload.get("members") or [])
        except Exception as exc:
            logger.debug("Team members lookup skipped: %s", exc)

        # Resolve latest scan for selected repository (or project if no repo selected)
        scan_q = select(SupplyChainScan).where(SupplyChainScan.project_id == project_id)
        if active_repo:
            scan_q = scan_q.where(SupplyChainScan.repository_id == active_repo.id)
        scan_q = scan_q.order_by(desc(SupplyChainScan.created_at)).limit(1)
        latest_scan = (await self.db.execute(scan_q)).scalar_one_or_none()

        findings: List[SupplyChainFinding] = []
        if latest_scan:
            f_stmt = (
                select(SupplyChainFinding)
                .options(
                    defer(SupplyChainFinding.raw_file_content),
                    defer(SupplyChainFinding.proposed_file_content),
                )
                .where(SupplyChainFinding.scan_id == latest_scan.id)
                .order_by(SupplyChainFinding.check_index.asc(), SupplyChainFinding.created_at.asc())
            )
            findings = list((await self.db.execute(f_stmt)).scalars().all())

        pr_q = select(SupplyChainPullRequest).where(SupplyChainPullRequest.project_id == project_id)
        if active_repo:
            pr_q = pr_q.where(SupplyChainPullRequest.repository_id == active_repo.id)
        pr_q = pr_q.order_by(desc(SupplyChainPullRequest.created_at)).limit(25)
        prs = list((await self.db.execute(pr_q)).scalars().all())

        # Discover readable files preview for idle card cleanly from GitHub tree / local repo when repo connected
        preview_files: List[str] = []
        if latest_scan and latest_scan.files_read:
            preview_files = list(latest_scan.files_read)

        notifications: List[Dict[str, Any]] = []
        for p in prs[:5]:
            notifications.append({
                "id": f"pr-{p.id}",
                "text": f"PR #{p.pr_number} · {p.status}",
                "timestamp": p.created_at.isoformat() if p.created_at else None,
            })
        if latest_scan and latest_scan.status == "COMPLETED":
            notifications.append({
                "id": f"scan-{latest_scan.id}",
                "text": f"Scan finished: {len(findings)} issues found in {latest_scan.repository_name or (active_repo.full_name if active_repo else 'repo')}",
                "timestamp": latest_scan.completed_at.isoformat() if latest_scan.completed_at else None,
            })
        elif latest_scan and latest_scan.status == "FAILED":
            notifications.append({
                "id": f"scan-err-{latest_scan.id}",
                "text": f"Scan failed: {latest_scan.error_message or 'Unknown error'}",
                "timestamp": latest_scan.completed_at.isoformat() if latest_scan.completed_at else None,
            })

        return {
            "workspace": {
                "project_id": str(project_id),
                "name": project.name if project else "KAVACH",
            },
            "repository": {
                "connected": bool(active_repo),
                "id": str(active_repo.id) if active_repo else None,
                "name": active_repo.name if active_repo else None,
                "full_name": active_repo.full_name if active_repo else None,
                "branch": (active_repo.default_branch or "main") if active_repo else "main",
            },
            "repositories": [
                {
                    "id": str(r.id),
                    "name": r.name,
                    "full_name": r.full_name,
                    "branch": r.default_branch or "main",
                }
                for r in repos
            ],
            "tools": {
                "github_connected": bool(active_repo and gh_token),
                "has_token": bool(gh_token),
                "osv_api": True,
                "git_cli": bool(shutil.which("git")),
                "npm_cli": bool(shutil.which("npm")),
            },
            "preview_files": preview_files,
            "latest_scan": serialize_sc_scan(latest_scan),
            "findings": [serialize_sc_finding(f) for f in findings],
            "prs": [serialize_sc_pr(p) for p in prs],
            "notifications": notifications,
            "team_members": team_members,
        }

    async def trigger_scan(
        self,
        project_id: uuid.UUID,
        payload: Dict[str, Any],
        actor_id: str = "system",
    ) -> Dict[str, Any]:
        repo = await self.resolve_repository(project_id, payload.get("repository_id"))
        if not repo:
            raise ValueError(
                "NOT CONNECTED: No GitHub repository is linked to this workspace. Connect a repository in Integrations first."
            )

        checks_init = [
            {
                "label": lbl,
                "engine": SUPPLY_CHAIN_CHECK_ENGINES[i] if i < len(SUPPLY_CHAIN_CHECK_ENGINES) else "Kavach Scanner",
                "status": "pending",
                "detail": "",
                "duration_ms": 0,
            }
            for i, lbl in enumerate(SUPPLY_CHAIN_CHECKS)
        ]
        scan = SupplyChainScan(
            id=uuid.uuid4(),
            project_id=project_id,
            repository_id=repo.id,
            repository_name=repo.full_name or repo.name,
            branch_name=repo.default_branch or "main",
            status="QUEUED",
            current_step_index=0,
            current_step_label="Queued for full-repository inspection",
            checks_status=checks_init,
            scan_logs=[f"Queued 8-check multi-engine supply chain scan for {repo.full_name or repo.name}"],
            engines_used=[
                "Kavach AST Parser",
                "OSV.dev Batch API",
                "SupplyChainEngine",
                "ReachabilityEngine",
                "SecretPatternDetector",
                "CycloneDX 1.5",
            ],
        )
        self.db.add(scan)
        await self.audit.log_event(
            action="SUPPLY_CHAIN_SCAN_TRIGGERED",
            resource_type="SUPPLY_CHAIN_SCAN",
            actor_type="USER",
            actor_id=actor_id,
            resource_id=str(scan.id),
            project_id=project_id,
            metadata={"repository": repo.full_name, "branch": repo.default_branch or "main"},
        )
        await self.db.commit()
        await self.db.refresh(scan)

        workspace_root = payload.get("workspace_root")
        if payload.get("run_sync"):
            await self._execute_scan_worker(scan.id, workspace_root=workspace_root, actor_id=actor_id)
            await self.db.refresh(scan)
        else:
            asyncio.create_task(self._run_scan_detached(scan.id, workspace_root=workspace_root, actor_id=actor_id))

        return serialize_sc_scan(scan) or {}

    async def _run_scan_detached(
        self, scan_id: uuid.UUID, workspace_root: Optional[str] = None, actor_id: str = "system"
    ) -> None:
        async with AsyncSessionLocal() as bg_db:
            svc = SupplyChainWorkspaceService(bg_db)
            await svc._execute_scan_worker(scan_id, workspace_root=workspace_root, actor_id=actor_id)

    async def _is_cancelled(self, scan_id: uuid.UUID) -> bool:
        status_val = (
            await self.db.execute(select(SupplyChainScan.status).where(SupplyChainScan.id == scan_id))
        ).scalar_one_or_none()
        return status_val == "CANCELLED"

    async def _execute_scan_worker(
        self, scan_id: uuid.UUID, workspace_root: Optional[str] = None, actor_id: str = "system"
    ) -> None:
        await _ensure_sc_assignee_columns(self.db)
        scan = await self.db.get(SupplyChainScan, scan_id)
        if not scan:
            return

        repo = await self.db.get(GitHubRepository, scan.repository_id) if scan.repository_id else None
        if not repo:
            scan.status = "FAILED"
            scan.error_message = "Target GitHub repository record not found."
            scan.completed_at = datetime.now(timezone.utc)
            await self.db.commit()
            return

        gh_token = await self.get_github_token(repo)
        scan.status = "RUNNING"
        scan.current_step_index = 0
        scan.current_step_label = "Fetching manifests, lockfiles & Dockerfiles"
        checks = list(scan.checks_status or [])
        if checks:
            checks[0]["status"] = "active"
            scan.checks_status = checks
        await self.db.commit()

        try:
            files_map, files_read = await self.collect_repo_files(repo, gh_token, workspace_root=workspace_root)
            repo_short = (repo.name or repo.full_name.split("/")[-1]).strip()

            if not files_map:
                if getattr(self, "_last_gitlink_paths", None):
                    dirs_str = ", ".join(self._last_gitlink_paths[:6])
                    raise RuntimeError(
                        f"Repository '{repo.full_name}' pushed {dirs_str} as embedded gitlink pointer(s) (mode 160000) without a .gitmodules file or tracked blobs on GitHub. Remove nested '.git' directories inside those folders, git add & push them to '{repo.full_name}', then re-scan."
                    )
                if self._last_repo_accessible:
                    # Accessible repository genuinely contains zero supported manifests/workflows/Dockerfiles -> clean 0 findings
                    cur_checks = [
                        {**dict(c), "status": "done", "detail": "0 finding(s)"}
                        for c in (scan.checks_status or [])
                    ]
                    scan.checks_status = cur_checks
                    scan.files_read = []
                    scan.packages_scanned = 0
                    scan.direct_packages = 0
                    scan.transitive_packages = 0
                    scan.findings_count = 0
                    scan.status = "COMPLETED"
                    scan.current_step_index = len(SUPPLY_CHAIN_CHECKS)
                    scan.current_step_label = "Completed"
                    scan.completed_at = datetime.now(timezone.utc)
                    scan.scan_logs = list(scan.scan_logs or []) + [
                        f"Inspected '{repo.full_name}': repository is reachable and contains 0 package manifests, CI workflows, or Dockerfiles."
                    ]
                    await self.db.commit()
                    return
                raise RuntimeError(
                    f"Could not access repository '{repo.full_name}': verify GitHub repository visibility or token."
                )

            # Immediately extract AST packages & commit counts within <1s so UI shows real package count cleanly
            pkg_info = self.scanner.extract_packages_and_sbom(repo.full_name or repo_short, files_map)
            engines_list = list(scan.engines_used or [])

            scan.files_read = files_read
            scan.packages_scanned = pkg_info["total_count"]
            scan.direct_packages = pkg_info["direct_count"]
            scan.transitive_packages = pkg_info["transitive_count"]
            scan.sbom_json = pkg_info["sbom"]
            scan.current_step_label = f"Checking: {SUPPLY_CHAIN_CHECKS[2]}"
            scan.scan_logs = list(scan.scan_logs or []) + [
                f"Inspected all {len(files_read)} supply chain files; parsed {pkg_info['total_count']} packages ({pkg_info['direct_count']} direct, {pkg_info['transitive_count']} transitive)"
            ]
            await self.db.commit()

            # Launch optional real Syft CLI SBOM scan concurrently so it never blocks streaming checks!
            syft_bin = shutil.which("syft") or (r"C:\Users\USER\bin\syft.EXE" if os.path.exists(r"C:\Users\USER\bin\syft.EXE") else None)

            async def _run_syft() -> List[Dict[str, Any]]:
                if not syft_bin:
                    return []
                tmp_syft = tempfile.mkdtemp(prefix="kavach_syft_")
                try:
                    for rel_p, raw_txt in files_map.items():
                        dest = os.path.abspath(os.path.join(tmp_syft, rel_p))
                        if dest.startswith(os.path.abspath(tmp_syft)):
                            os.makedirs(os.path.dirname(dest), exist_ok=True)
                            with open(dest, "w", encoding="utf-8", errors="ignore") as fp:
                                fp.write(raw_txt)
                    s_code, s_out, _ = await _safe_run_subprocess(
                        [syft_bin, f"dir:{tmp_syft}", "-o", "cyclonedx-json", "-q"],
                        timeout=16.0,
                    )
                    if s_code == 0 and s_out:
                        import json as _syft_json
                        syft_bom = _syft_json.loads(s_out.decode("utf-8", errors="replace"))
                        return list(syft_bom.get("components") or [])
                except Exception as exc:
                    logger.debug("Syft SBOM enrichment skipped: %s", exc)
                finally:
                    shutil.rmtree(tmp_syft, ignore_errors=True)
                return []

            syft_task = asyncio.create_task(_run_syft())
            finding_counter = 0

            async def _on_step(
                check_idx: int,
                label: str,
                stage_findings: List[Dict[str, Any]],
                _: Dict[str, Any],
                dur_ms: float = 0.0,
            ) -> None:
                nonlocal finding_counter
                if await self._is_cancelled(scan_id):
                    raise asyncio.CancelledError("Scan cancelled by operator")

                for raw_f in stage_findings:
                    finding_counter += 1
                    f_row = SupplyChainFinding(
                        id=uuid.uuid4(),
                        scan_id=scan.id,
                        project_id=scan.project_id,
                        repository_id=scan.repository_id,
                        code=f"SC-{finding_counter}",
                        severity=raw_f["severity"],
                        finding_type=raw_f["finding_type"],
                        check_index=raw_f["check_index"],
                        title=raw_f["title"],
                        package_ref=raw_f["package_ref"],
                        file_path=raw_f["file_path"],
                        why=raw_f["why"],
                        root_cause=raw_f["root_cause"],
                        dependency_path=raw_f.get("dependency_path") or [],
                        evidence=raw_f.get("evidence") or [],
                        before_snippet=raw_f.get("before_snippet") or "",
                        after_snippet=raw_f.get("after_snippet") or "",
                        raw_file_content=raw_f.get("raw_file_content") or "",
                        fix_available=bool(raw_f.get("fix_available")),
                        status="open",
                        audit_trail=[{
                            "t": "Detected by supply chain scan",
                            "when": datetime.now(timezone.utc).strftime("%Y-%m-%d %H:%M UTC"),
                        }],
                    )
                    self.db.add(f_row)

                cur_checks = [dict(c) for c in (scan.checks_status or [])]
                for c in cur_checks:
                    if c.get("status") == "active":
                        c["status"] = "pending"
                if 0 <= check_idx < len(cur_checks):
                    cur_checks[check_idx]["status"] = "done"
                    cur_checks[check_idx]["detail"] = f"{len(stage_findings)} finding(s)"
                    cur_checks[check_idx]["duration_ms"] = dur_ms

                next_pending = next((c for c in cur_checks if c.get("status") == "pending"), None)
                if next_pending is not None:
                    next_pending["status"] = "active"
                done_count = sum(1 for c in cur_checks if c.get("status") == "done")

                scan.checks_status = cur_checks
                scan.current_step_index = done_count
                scan.current_step_label = (
                    f"Checking: {next_pending['label']}" if next_pending else "Finalizing SBOM & triage"
                )
                scan.findings_count = finding_counter
                scan.scan_logs = list(scan.scan_logs or []) + [
                    f"Completed check '{label}' in {round(dur_ms / 1000.0, 2)}s: {len(stage_findings)} finding(s)"
                ]
                await self.db.commit()

            scan_res = await self.scanner.execute_all_checks(
                repo_short=repo_short,
                files_map=files_map,
                gh_token=gh_token,
                syft_components=None,
                workspace_dir=workspace_root if (workspace_root and os.path.isdir(workspace_root)) else None,
                on_check_progress=_on_step,
            )

            # Merge Syft CycloneDX SBOM components if Syft completed cleanly
            syft_components = await syft_task
            if syft_components:
                enriched = self.scanner.extract_packages_and_sbom(
                    repo.full_name or repo_short, files_map, syft_components=syft_components
                )
                scan.sbom_json = enriched["sbom"]
                scan.packages_scanned = enriched["total_count"]
                scan.transitive_packages = enriched["transitive_count"]
                if "Syft SBOM CLI" not in engines_list:
                    engines_list.append("Syft SBOM CLI")
                scan.engines_used = engines_list

            # Non-blocking AI risk prioritization note via configured LLMGateway (never alters deterministic verdicts)
            if scan_res.get("findings"):
                try:
                    from app.services.llm_gateway import LLMGateway

                    gw = LLMGateway()
                    top_sample = [
                        f"{x['severity']} [{x['finding_type']}] {x['title']} ({x['file_path']})"
                        for x in scan_res["findings"][:6]
                    ]
                    ai_out = await asyncio.wait_for(
                        gw.chat_completion(
                            [
                                {"role": "system", "content": "You are a concise AppSec remediation advisor. Output 1 sentence summarizing the highest-priority fix order based strictly on the provided scan findings."},
                                {"role": "user", "content": f"Repo {repo.full_name} ({len(files_read)} files, {pkg_info['total_count']} packages). Top findings:\n" + "\n".join(top_sample)},
                            ],
                            db=self.db,
                            max_tokens=450,
                            temperature=0.1,
                        ),
                        timeout=6.0,
                    )
                    ai_txt = (ai_out.get("content") or ai_out.get("reasoning") or "").strip() if ai_out else ""
                    if ai_txt:
                        engines_list = list(scan.engines_used or [])
                        engines_list.append(f"LLM ({ai_out.get('provider')}/{ai_out.get('model')})")
                        scan.engines_used = engines_list
                        scan.scan_logs = list(scan.scan_logs or []) + [
                            f"AI Triage ({ai_out.get('model')}): {ai_txt[:240]}"
                        ]
                except Exception as exc:
                    logger.debug("Optional LLM scan summary skipped: %s", exc)

            scan.status = "COMPLETED"
            scan.current_step_index = len(SUPPLY_CHAIN_CHECKS)
            scan.current_step_label = "Completed"
            scan.completed_at = datetime.now(timezone.utc)
            await self.audit.log_event(
                action="SUPPLY_CHAIN_SCAN_COMPLETED",
                resource_type="SUPPLY_CHAIN_SCAN",
                actor_type="SYSTEM",
                actor_id="supply-chain-scanner",
                resource_id=str(scan.id),
                project_id=scan.project_id,
                metadata={"findings": finding_counter, "packages": pkg_info["total_count"]},
            )
            try:
                from app.services.billing_service import BillingService

                credit_user: Optional[User] = None
                if actor_id and actor_id != "system":
                    try:
                        credit_user = await self.db.get(User, uuid.UUID(str(actor_id)))
                    except Exception:
                        credit_user = None
                if not credit_user and scan.project_id:
                    proj = await self.db.get(Project, scan.project_id)
                    if proj and proj.owner_id:
                        credit_user = await self.db.get(User, proj.owner_id)
                if credit_user:
                    debit = await BillingService(self.db).deduct_scan_credits(
                        user=credit_user,
                        org_id=None,
                        scan_type="supply_chain",
                        target_repo=repo.full_name or repo.name or repo_short,
                    )
                    scan.scan_logs = list(scan.scan_logs or []) + [
                        f"Debited {abs(debit.get('amount_deducted', 5))} scan credit(s) · Remaining: {debit.get('remaining_credits', 0)}"
                    ]
            except Exception as credit_exc:
                logger.warning("Credit deduction warning for scan %s: %s", scan.id, credit_exc)
            await self.db.commit()
        except asyncio.CancelledError:
            scan.status = "CANCELLED"
            scan.current_step_label = "Cancelled"
            scan.completed_at = datetime.now(timezone.utc)
            await self.db.commit()
        except Exception as exc:
            logger.exception("Supply chain scan %s failed: %s", scan.id, exc)
            scan.status = "FAILED"
            scan.error_message = str(exc)
            scan.current_step_label = "Scan failed"
            scan.completed_at = datetime.now(timezone.utc)
            await self.db.commit()

    async def cancel_scan(self, scan_id: str) -> Dict[str, Any]:
        try:
            s_uuid = uuid.UUID(scan_id)
        except ValueError:
            raise ValueError("Invalid scan ID")
        scan = await self.db.get(SupplyChainScan, s_uuid)
        if not scan:
            raise ValueError("Supply chain scan not found")
        if scan.status in ("QUEUED", "RUNNING"):
            scan.status = "CANCELLED"
            scan.completed_at = datetime.now(timezone.utc)
            await self.db.commit()
        return serialize_sc_scan(scan) or {}

    async def assign_finding(
        self,
        finding_id: str,
        actor_user: User,
        assignee_id: Optional[str] = None,
        assignee_name: Optional[str] = None,
        assignee_email: Optional[str] = None,
    ) -> Dict[str, Any]:
        await _ensure_sc_assignee_columns(self.db)
        try:
            f_uuid = uuid.UUID(finding_id)
        except ValueError:
            raise ValueError("Invalid finding ID")
        finding = await self.db.get(SupplyChainFinding, f_uuid)
        if not finding:
            raise ValueError("Supply chain finding not found")

        clean_name = (assignee_name or "").strip() or None
        clean_email = (assignee_email or "").strip() or None
        parsed_assignee_uuid: Optional[uuid.UUID] = None
        if assignee_id:
            try:
                parsed_assignee_uuid = uuid.UUID(str(assignee_id))
            except ValueError:
                parsed_assignee_uuid = None

        finding.assigned_to_id = parsed_assignee_uuid if (clean_name or clean_email) else None
        finding.assigned_to_name = clean_name
        finding.assigned_to_email = clean_email

        actor_lbl = actor_user.name or actor_user.email or str(actor_user.id)
        trail = list(finding.audit_trail or [])
        target_lbl = clean_name or clean_email or "Unassigned"
        trail.append({
            "t": f"Assigned to {target_lbl} by {actor_lbl}" if (clean_name or clean_email) else f"Unassigned by {actor_lbl}",
            "when": datetime.now(timezone.utc).strftime("%Y-%m-%d %H:%M UTC"),
        })
        finding.audit_trail = trail
        await self.audit.log_event(
            action="SUPPLY_CHAIN_FINDING_ASSIGNED",
            resource_type="SUPPLY_CHAIN_FINDING",
            actor_type="USER",
            actor_id=str(actor_user.id),
            resource_id=str(finding.id),
            project_id=finding.project_id,
            metadata={"assignee": target_lbl, "assignee_email": clean_email},
        )
        await self.db.commit()
        await self.db.refresh(finding)
        return serialize_sc_finding(finding)

