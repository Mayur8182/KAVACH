"""
Unified Container Security Workspace Service.

Handles:
- Target & check configuration persistence (`ContainerTargetConfig`)
- Real repository file discovery for Dockerfiles & Kubernetes YAML manifests
- Asynchronous real multi-target container scan execution (`ContainerWorkspaceScan`)
- Workspace overview, targets, layers, findings list, and finding detail serialization
"""

from __future__ import annotations

import asyncio
import logging
import os
import time
import uuid
from datetime import datetime, timezone
from typing import Any, Dict, List, Optional, Tuple

import httpx
from sqlalchemy import desc, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import get_settings
from app.core.database import AsyncSessionLocal
from app.engines.container.workspace_scanner import ContainerWorkspaceScanner
from app.integrations.github.workspace import GitHubWorkspaceManager
from app.models.container_scan_models import (
    ContainerTargetConfig,
    ContainerWorkspaceFinding,
    ContainerWorkspaceScan,
)
from app.models.github import GitHubInstallation, GitHubRepository
from app.models.project import Project
from app.models.user import User
from app.services.audit_service import AuditService

logger = logging.getLogger("kavach.container.workspace_service")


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


def serialize_config(cfg: ContainerTargetConfig) -> Dict[str, Any]:
    return {
        "id": str(cfg.id),
        "project_id": str(cfg.project_id),
        "repository_id": str(cfg.repository_id) if cfg.repository_id else None,
        "targets": {
            "image": bool(cfg.target_image_enabled),
            "registry": bool(cfg.target_registry_enabled),
            "dockerfile": bool(cfg.target_dockerfile_enabled),
            "k8s": bool(cfg.target_k8s_enabled),
        },
        "image_ref": cfg.image_ref or "",
        "registry_provider": cfg.registry_provider or "Docker Hub",
        "registry_repo": cfg.registry_repo or "",
        "dockerfile_path": cfg.dockerfile_path or "Dockerfile",
        "k8s_path": cfg.k8s_path or "k8s/",
        "checks": {
            "cve": bool(cfg.check_cve),
            "dockerfile": bool(cfg.check_dockerfile),
            "misconfig": bool(cfg.check_misconfig),
            "secrets": bool(cfg.check_secrets),
            "base": bool(cfg.check_base),
        },
        "auto_pr": bool(cfg.auto_pr),
        "auto_merge": bool(cfg.auto_merge),
    }


def serialize_finding(f: ContainerWorkspaceFinding) -> Dict[str, Any]:
    return {
        "id": str(f.id),
        "scan_id": str(f.scan_id),
        "project_id": str(f.project_id),
        "repository_id": str(f.repository_id) if f.repository_id else None,
        "target_kind": f.target_kind,
        "target_name": f.target_name,
        "finding_type": f.finding_type,
        "check_key": f.check_key,
        "severity": f.severity,
        "rule_id": f.rule_id,
        "title": f.title,
        "description": f.description,
        "cvss_score": f.cvss_score or "",
        "cwe_id": f.cwe_id or "n/a",
        "package_name": f.package_name or "",
        "installed_version": f.installed_version or "",
        "fixed_version": f.fixed_version or "",
        "fix_available": bool(f.fix_available),
        "fix_label": f.fix_label or ("Fix available" if f.fix_available else "No patched version"),
        "file_path": f.file_path or "",
        "line_number": f.line_number,
        "layer_index": f.layer_index or 0,
        "layer_cmd": f.layer_cmd or "",
        "breadcrumbs": f.breadcrumbs or [],
        "pkg_details": f.pkg_details or [],
        "cve_details": f.cve_details or [],
        "impact_list": f.impact_list or [],
        "references_list": f.references_list or [],
        "evidence_file": f.evidence_file or f.file_path or "",
        "evidence_lines": f.evidence_lines or [],
        "scanner_engine": f.scanner_engine,
        "policy_decision": f.policy_decision,
        "audit_proof_hash": f.audit_proof_hash or "",
        "ai_analysis": f.ai_analysis or "",
        "recommendation": f.recommendation or "",
        "mitigation_cmd": f.mitigation_cmd or "",
        "behavior_impact": f.behavior_impact or "",
        "diff_file": f.diff_file or f.file_path or "",
        "diff_lines": f.diff_lines or [],
        "status": f.status,
        "analysis_result": f.analysis_result or {},
        "test_results": f.test_results or {},
        "pr_number": f.pr_number,
        "pr_url": f.pr_url or "",
        "pr_branch": f.pr_branch or "",
        "pr_merged": bool(f.pr_merged),
        "pr_state": f.pr_state or "",
        "rescan_result": f.rescan_result or {},
        "audit_trail": f.audit_trail or [],
        "created_at": f.created_at.isoformat() if f.created_at else None,
    }


def serialize_scan(scan: Optional[ContainerWorkspaceScan]) -> Optional[Dict[str, Any]]:
    if not scan:
        return None
    return {
        "id": str(scan.id),
        "project_id": str(scan.project_id),
        "repository_id": str(scan.repository_id) if scan.repository_id else None,
        "status": scan.status,
        "progress_pct": scan.progress_pct,
        "current_step": scan.current_step,
        "steps_status": scan.steps_status or [],
        "scan_logs": scan.scan_logs or [],
        "engines_used": scan.engines_used or [],
        "config_snapshot": scan.config_snapshot or {},
        "targets_summary": scan.targets_summary or [],
        "layers_snapshot": scan.layers_snapshot or [],
        "primary_target": scan.primary_target or "",
        "repository_name": scan.repository_name or "",
        "branch_name": scan.branch_name or "main",
        "duration_seconds": scan.duration_seconds or 0,
        "last_scan_human": _human_elapsed(scan.completed_at or scan.started_at),
        "findings_count": scan.findings_count or 0,
        "error_message": scan.error_message,
        "started_at": scan.started_at.isoformat() if scan.started_at else None,
        "completed_at": scan.completed_at.isoformat() if scan.completed_at else None,
    }


class ContainerWorkspaceService:
    """Service layer orchestrating Container Security workspace scans, config, and findings."""

    def __init__(self, db: AsyncSession) -> None:
        self.db = db
        self.settings = get_settings()
        self.scanner = ContainerWorkspaceScanner()
        self.ws_manager = GitHubWorkspaceManager()
        self.audit = AuditService(db)

    async def resolve_project_id(self, project_id: Optional[str], current_user: Optional[User] = None) -> uuid.UUID:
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
                    select(Project).where(Project.owner_id == current_user.id).order_by(Project.created_at.desc()).limit(1)
                )
            ).scalar_one_or_none()
            if p:
                return p.id
        first = (await self.db.execute(select(Project).order_by(Project.created_at.asc()).limit(1))).scalar_one_or_none()
        if first:
            return first.id
        if current_user:
            p = Project(id=uuid.uuid4(), name="Container Workspace", owner_id=current_user.id)
            self.db.add(p)
            await self.db.flush()
            return p.id
        raise ValueError("No active project available for Container Security workspace.")

    async def _resolve_repo(self, project_id: uuid.UUID, repository_id: Optional[str] = None) -> Optional[GitHubRepository]:
        if repository_id:
            try:
                r = await self.db.get(GitHubRepository, uuid.UUID(repository_id))
                if r:
                    return r
            except ValueError:
                pass
        stmt = (
            select(GitHubRepository)
            .where(GitHubRepository.project_id == project_id)
            .order_by(desc(GitHubRepository.created_at))
            .limit(1)
        )
        repo = (await self.db.execute(stmt)).scalar_one_or_none()
        if not repo:
            repo = (await self.db.execute(select(GitHubRepository).order_by(desc(GitHubRepository.created_at)).limit(1))).scalar_one_or_none()
        return repo

    async def _get_github_token(self, repo: Optional[GitHubRepository]) -> Optional[str]:
        token = getattr(self.settings, "github_token", None) or os.getenv("GITHUB_TOKEN")
        if token:
            return token
        try:
            from app.core.encryption import decrypt_secret
            from app.models.integration_models import RealIntegration

            r_stmt = (
                select(RealIntegration)
                .where(RealIntegration.provider == "github", RealIntegration.status == "connected")
                .order_by(desc(RealIntegration.updated_at))
                .limit(1)
            )
            r_integ = (await self.db.execute(r_stmt)).scalar_one_or_none()
            if r_integ and r_integ.access_token_encrypted:
                try:
                    return decrypt_secret(r_integ.access_token_encrypted)
                except Exception:
                    return r_integ.access_token_encrypted
        except Exception:
            pass
        if repo and repo.installation_id:
            try:
                from app.integrations.github.client import GitHubClient

                inst = await self.db.get(GitHubInstallation, repo.installation_id)
                if inst and inst.github_installation_id:
                    client = GitHubClient()
                    if client.auth.is_configured():
                        return await client.get_installation_token(inst.github_installation_id)
            except Exception:
                pass
        return None

    async def _find_local_repo_dir(self, repo: Optional[GitHubRepository]) -> Optional[str]:
        if not repo:
            return None
        clean_name = (repo.name or "repo").replace(".git", "")
        for cand in [
            os.path.join(self.ws_manager.base_dir, f"repo_{repo.id}"),
            os.path.join(self.ws_manager.base_dir, clean_name),
            os.path.join(self.ws_manager.base_dir, f"repo_{clean_name}"),
            os.path.join(self.ws_manager.base_dir, str(repo.id)),
        ]:
            if os.path.isdir(cand):
                return cand
        return None

    async def discover_repo_files(self, project_id: uuid.UUID, repository_id: Optional[str] = None) -> Dict[str, Any]:
        """Discovers real Dockerfiles & Kubernetes manifests from local workspace clone or GitHub API tree."""
        repo = await self._resolve_repo(project_id, repository_id)
        if not repo:
            return {"connected": False, "repository_name": None, "dockerfiles": [], "k8s_files": []}

        dockerfiles: List[str] = []
        k8s_files: List[str] = []

        local_dir = await self._find_local_repo_dir(repo)
        ignored = {".git", "node_modules", ".next", "venv", ".venv", "__pycache__", "dist", "build"}
        if local_dir:
            for root, dirs, files in os.walk(local_dir):
                dirs[:] = [d for d in dirs if d not in ignored]
                for fn in files:
                    rel = os.path.relpath(os.path.join(root, fn), local_dir).replace("\\", "/")
                    fl = fn.lower()
                    if fl == "dockerfile" or fl.startswith("dockerfile.") or fl.endswith(".dockerfile"):
                        dockerfiles.append(rel)
                    elif fl.endswith((".yaml", ".yml")) and (
                        "k8s" in rel.lower()
                        or "kube" in rel.lower()
                        or "deploy" in rel.lower()
                        or "manifest" in rel.lower()
                        or "helm" in rel.lower()
                    ):
                        k8s_files.append(rel)
            return {
                "connected": True,
                "repository_id": str(repo.id),
                "repository_name": repo.full_name,
                "branch": repo.default_branch or "main",
                "dockerfiles": sorted(dockerfiles)[:25],
                "k8s_files": sorted(k8s_files)[:25],
            }

        token = await self._get_github_token(repo)
        if token and repo.full_name:
            try:
                branch = repo.default_branch or "main"
                async with httpx.AsyncClient(timeout=12.0) as client:
                    resp = await client.get(
                        f"https://api.github.com/repos/{repo.full_name}/git/trees/{branch}?recursive=1",
                        headers={"Authorization": f"Bearer {token}", "Accept": "application/vnd.github+json"},
                    )
                    if resp.status_code == 200:
                        for item in (resp.json() or {}).get("tree") or []:
                            if item.get("type") != "blob":
                                continue
                            path = str(item.get("path") or "")
                            base = os.path.basename(path).lower()
                            if base == "dockerfile" or base.startswith("dockerfile.") or base.endswith(".dockerfile"):
                                dockerfiles.append(path)
                            elif base.endswith((".yaml", ".yml")) and any(
                                k in path.lower() for k in ("k8s", "kube", "deploy", "manifest")
                            ):
                                k8s_files.append(path)
            except Exception as exc:
                logger.warning("GitHub tree inspect warning: %s", exc)

        return {
            "connected": True,
            "repository_id": str(repo.id),
            "repository_name": repo.full_name,
            "branch": repo.default_branch or "main",
            "dockerfiles": sorted(dockerfiles)[:25],
            "k8s_files": sorted(k8s_files)[:25],
        }

    async def get_or_create_config(self, project_id: uuid.UUID, repository_id: Optional[str] = None) -> ContainerTargetConfig:
        stmt = select(ContainerTargetConfig).where(ContainerTargetConfig.project_id == project_id).limit(1)
        cfg = (await self.db.execute(stmt)).scalar_one_or_none()
        if not cfg:
            r_uuid = None
            if repository_id:
                try:
                    r_uuid = uuid.UUID(repository_id)
                except ValueError:
                    pass
            cfg = ContainerTargetConfig(
                id=uuid.uuid4(),
                project_id=project_id,
                repository_id=r_uuid,
                target_image_enabled=True,
                image_ref="",
                target_registry_enabled=False,
                registry_provider="Docker Hub",
                registry_repo="",
                target_dockerfile_enabled=True,
                dockerfile_path="Dockerfile",
                target_k8s_enabled=True,
                k8s_path="k8s/",
                check_cve=True,
                check_dockerfile=True,
                check_misconfig=True,
                check_secrets=True,
                check_base=True,
                auto_pr=False,
                auto_merge=False,
            )
            self.db.add(cfg)
            await self.db.commit()
            await self.db.refresh(cfg)
        return cfg

    async def save_config(
        self,
        project_id: uuid.UUID,
        payload: Dict[str, Any],
    ) -> ContainerTargetConfig:
        cfg = await self.get_or_create_config(project_id, payload.get("repository_id"))
        targets = payload.get("targets") or {}
        if "image" in targets:
            cfg.target_image_enabled = bool(targets["image"])
        if "registry" in targets:
            cfg.target_registry_enabled = bool(targets["registry"])
        if "dockerfile" in targets:
            cfg.target_dockerfile_enabled = bool(targets["dockerfile"])
        if "k8s" in targets:
            cfg.target_k8s_enabled = bool(targets["k8s"])

        for key in ("image_ref", "registry_provider", "registry_repo", "dockerfile_path", "k8s_path"):
            if key in payload and payload[key] is not None:
                setattr(cfg, key, str(payload[key]).strip())

        checks = payload.get("checks") or {}
        for k_src, col in [
            ("cve", "check_cve"),
            ("dockerfile", "check_dockerfile"),
            ("misconfig", "check_misconfig"),
            ("secrets", "check_secrets"),
            ("base", "check_base"),
        ]:
            if k_src in checks:
                setattr(cfg, col, bool(checks[k_src]))

        if "auto_pr" in payload:
            cfg.auto_pr = bool(payload["auto_pr"])
        if "auto_merge" in payload:
            cfg.auto_merge = bool(payload["auto_merge"])
        if payload.get("repository_id"):
            try:
                cfg.repository_id = uuid.UUID(str(payload["repository_id"]))
            except ValueError:
                pass

        await self.db.commit()
        await self.db.refresh(cfg)
        return cfg

    async def get_workspace_state(
        self,
        project_id: uuid.UUID,
        repository_id: Optional[str] = None,
    ) -> Dict[str, Any]:
        cfg = await self.get_or_create_config(project_id, repository_id)
        repo = await self._resolve_repo(project_id, repository_id or (str(cfg.repository_id) if cfg.repository_id else None))

        scan_stmt = (
            select(ContainerWorkspaceScan)
            .where(ContainerWorkspaceScan.project_id == project_id)
            .order_by(desc(ContainerWorkspaceScan.created_at))
            .limit(1)
        )
        latest_scan = (await self.db.execute(scan_stmt)).scalar_one_or_none()

        findings_stmt = (
            select(ContainerWorkspaceFinding)
            .where(ContainerWorkspaceFinding.project_id == project_id)
            .order_by(desc(ContainerWorkspaceFinding.created_at))
        )
        if latest_scan:
            scan_findings = (
                await self.db.execute(
                    select(ContainerWorkspaceFinding)
                    .where(ContainerWorkspaceFinding.scan_id == latest_scan.id)
                    .order_by(ContainerWorkspaceFinding.created_at.asc())
                )
            ).scalars().all()
        else:
            scan_findings = (await self.db.execute(findings_stmt.limit(100))).scalars().all()

        f_list = [serialize_finding(f) for f in scan_findings]
        total = len(f_list)
        verified = sum(1 for f in f_list if f["status"] == "verified")
        pending = sum(1 for f in f_list if f["status"] in ("generated", "pr"))
        avail = sum(1 for f in f_list if f["status"] == "open" and f["fix_available"])
        unavail = sum(1 for f in f_list if f["status"] == "open" and not f["fix_available"])

        severity_counts = {
            "Critical": sum(1 for f in f_list if f["severity"] == "Critical" and f["status"] != "verified"),
            "High": sum(1 for f in f_list if f["severity"] == "High" and f["status"] != "verified"),
            "Medium": sum(1 for f in f_list if f["severity"] == "Medium" and f["status"] != "verified"),
            "Low": sum(1 for f in f_list if f["severity"] == "Low" and f["status"] != "verified"),
        }

        discovery = await self.discover_repo_files(project_id, str(repo.id) if repo else None)

        return {
            "config": serialize_config(cfg),
            "repository": discovery,
            "tools": self.scanner.detect_tools(),
            "latest_scan": serialize_scan(latest_scan),
            "findings": f_list,
            "summary": {
                "total": total,
                "verified": verified,
                "pending": pending,
                "fix_available": avail,
                "fix_unavailable": unavail,
                "coverage_pct": round((verified / total) * 100) if total > 0 else 0,
                "targets_count": len((latest_scan.targets_summary or []) if latest_scan else []),
                "severity": severity_counts,
            },
        }

    # ------------------------------------------------------------------
    # Real Scan Dispatch + Async Execution Worker
    # ------------------------------------------------------------------

    async def trigger_scan(
        self,
        project_id: uuid.UUID,
        payload: Dict[str, Any],
        actor_id: str = "system",
    ) -> Dict[str, Any]:
        cfg = await self.save_config(project_id, payload)
        targets = payload.get("targets") or {
            "image": cfg.target_image_enabled,
            "registry": cfg.target_registry_enabled,
            "dockerfile": cfg.target_dockerfile_enabled,
            "k8s": cfg.target_k8s_enabled,
        }
        checks = payload.get("checks") or {
            "cve": cfg.check_cve,
            "dockerfile": cfg.check_dockerfile,
            "misconfig": cfg.check_misconfig,
            "secrets": cfg.check_secrets,
            "base": cfg.check_base,
        }

        if not any(bool(targets.get(k)) for k in ("image", "registry", "dockerfile", "k8s")):
            raise ValueError("Select at least one container scan target.")
        if not any(bool(checks.get(k)) for k in ("cve", "dockerfile", "misconfig", "secrets", "base")):
            raise ValueError("Select at least one security check to execute.")

        repo = await self._resolve_repo(project_id, str(cfg.repository_id) if cfg.repository_id else payload.get("repository_id"))
        image_ref = (payload.get("image_ref") if "image_ref" in payload else cfg.image_ref) or ""
        reg_repo = (payload.get("registry_repo") if "registry_repo" in payload else cfg.registry_repo) or ""
        df_path = (payload.get("dockerfile_path") if "dockerfile_path" in payload else cfg.dockerfile_path) or "Dockerfile"
        k8s_path = (payload.get("k8s_path") if "k8s_path" in payload else cfg.k8s_path) or "k8s/"

        if targets.get("image") and not image_ref.strip() and not (targets.get("registry") and reg_repo.strip()):
            raise ValueError("Provide a container image reference (e.g. nginx:1.27 or ghcr.io/org/app:tag).")

        primary = image_ref or reg_repo or (df_path if targets.get("dockerfile") else k8s_path)

        initial_steps = [
            {"label": "Resolving targets and repository files", "status": "active", "detail": primary},
            {"label": "Inspecting container image & layers", "status": "pending", "detail": image_ref or reg_repo or "Skipped"},
            {"label": "Scanning packages & OS CVEs", "status": "pending", "detail": "Syft / OSV / Trivy"},
            {"label": "Checking Dockerfile instructions & secrets", "status": "pending", "detail": df_path if targets.get("dockerfile") else "Skipped"},
            {"label": "Auditing Kubernetes YAML manifests", "status": "pending", "detail": k8s_path if targets.get("k8s") else "Skipped"},
            {"label": "Correlating findings & persistence", "status": "pending", "detail": "Saving evidence"},
        ]

        scan = ContainerWorkspaceScan(
            id=uuid.uuid4(),
            project_id=project_id,
            repository_id=repo.id if repo else None,
            status="QUEUED",
            progress_pct=5,
            current_step=initial_steps[0]["label"],
            steps_status=initial_steps,
            scan_logs=[f"[{datetime.now(timezone.utc).strftime('%H:%M:%S')}] Queued real container security scan for {primary}"],
            engines_used=[],
            config_snapshot={
                "targets": targets,
                "checks": checks,
                "image_ref": image_ref,
                "registry_provider": cfg.registry_provider,
                "registry_repo": reg_repo,
                "dockerfile_path": df_path,
                "k8s_path": k8s_path,
                "inline_dockerfile": payload.get("inline_dockerfile"),
                "inline_k8s": payload.get("inline_k8s"),
                "workspace_root": payload.get("workspace_root"),
            },
            targets_summary=[],
            layers_snapshot=[],
            primary_target=primary,
            repository_name=repo.full_name if repo else "Local Workspace",
            branch_name=(repo.default_branch if repo else None) or payload.get("branch") or "main",
            started_at=datetime.now(timezone.utc),
        )
        self.db.add(scan)
        await self.audit.log_event(
            action="CONTAINER_SCAN_STARTED",
            resource_type="CONTAINER_SCAN",
            actor_type="USER",
            actor_id=actor_id,
            resource_id=str(scan.id),
            project_id=project_id,
            metadata={"primary_target": primary, "targets": targets, "checks": checks},
        )
        await self.db.commit()
        await self.db.refresh(scan)

        if payload.get("run_sync"):
            await self._execute_scan_worker(scan.id)
            await self.db.refresh(scan)
        else:
            asyncio.create_task(self._run_scan_detached(scan.id))

        return serialize_scan(scan)  # type: ignore[return-value]

    async def _run_scan_detached(self, scan_id: uuid.UUID) -> None:
        async with AsyncSessionLocal() as bg_db:
            svc = ContainerWorkspaceService(bg_db)
            await svc._execute_scan_worker(scan_id)

    async def _is_cancelled(self, scan_id: uuid.UUID) -> bool:
        row = (
            await self.db.execute(select(ContainerWorkspaceScan.status).where(ContainerWorkspaceScan.id == scan_id))
        ).scalar_one_or_none()
        return row == "CANCELLED"

    async def _read_repo_file(
        self,
        rel_path: str,
        repo: Optional[GitHubRepository],
        workspace_root: Optional[str],
        github_token: Optional[str],
    ) -> Optional[str]:
        clean = (rel_path or "").strip().lstrip("./").replace("\\", "/")
        if not clean:
            return None

        # 1. Explicit workspace root override (used in tests/local CLI) or connected clone dir
        search_dirs: List[str] = []
        if workspace_root and os.path.isdir(workspace_root):
            search_dirs.append(workspace_root)
        local_repo = await self._find_local_repo_dir(repo)
        if local_repo:
            search_dirs.append(local_repo)

        for root in search_dirs:
            full = os.path.abspath(os.path.join(root, clean))
            if full.startswith(os.path.abspath(root)) and os.path.isfile(full):
                with open(full, "r", encoding="utf-8", errors="replace") as fp:
                    return fp.read()

        # 2. GitHub API live raw file fetch if repo connected
        if repo and repo.full_name and github_token:
            branch = repo.default_branch or "main"
            try:
                async with httpx.AsyncClient(timeout=12.0) as client:
                    resp = await client.get(
                        f"https://api.github.com/repos/{repo.full_name}/contents/{clean}?ref={branch}",
                        headers={"Authorization": f"Bearer {github_token}", "Accept": "application/vnd.github.raw"},
                    )
                    if resp.status_code == 200:
                        return resp.text
            except Exception as exc:
                logger.warning("GitHub raw fetch failed for %s: %s", clean, exc)

        return None

    async def _list_k8s_files(
        self,
        k8s_path: str,
        repo: Optional[GitHubRepository],
        workspace_root: Optional[str],
        github_token: Optional[str],
    ) -> List[Tuple[str, str]]:
        """Resolves a single YAML file or directory of manifests into [(rel_path, content)]."""
        clean = (k8s_path or "").strip().lstrip("./").replace("\\", "/")
        if not clean:
            return []

        if clean.lower().endswith((".yaml", ".yml")):
            content = await self._read_repo_file(clean, repo, workspace_root, github_token)
            return [(clean, content)] if content else []

        results: List[Tuple[str, str]] = []
        search_dirs: List[str] = []
        if workspace_root and os.path.isdir(workspace_root):
            search_dirs.append(workspace_root)
        local_repo = await self._find_local_repo_dir(repo)
        if local_repo:
            search_dirs.append(local_repo)

        for root in search_dirs:
            folder = os.path.abspath(os.path.join(root, clean))
            if folder.startswith(os.path.abspath(root)) and os.path.isdir(folder):
                for r, _, files in os.walk(folder):
                    for fn in sorted(files):
                        if fn.lower().endswith((".yaml", ".yml")):
                            fp_abs = os.path.join(r, fn)
                            rel = os.path.relpath(fp_abs, root).replace("\\", "/")
                            with open(fp_abs, "r", encoding="utf-8", errors="replace") as fobj:
                                results.append((rel, fobj.read()))
                if results:
                    return results

        if repo and repo.full_name and github_token:
            branch = repo.default_branch or "main"
            try:
                async with httpx.AsyncClient(timeout=15.0) as client:
                    resp = await client.get(
                        f"https://api.github.com/repos/{repo.full_name}/contents/{clean.rstrip('/')}?ref={branch}",
                        headers={"Authorization": f"Bearer {token}", "Accept": "application/vnd.github+json"} if (token := github_token) else {},
                    )
                    if resp.status_code == 200 and isinstance(resp.json(), list):
                        for item in resp.json():
                            name = str(item.get("name") or "")
                            if name.lower().endswith((".yaml", ".yml")) and item.get("download_url"):
                                raw_r = await client.get(item["download_url"])
                                if raw_r.status_code == 200:
                                    results.append((str(item.get("path") or name), raw_r.text))
            except Exception as exc:
                logger.warning("GitHub directory listing failed for %s: %s", clean, exc)

        return results

    async def _execute_scan_worker(self, scan_id: uuid.UUID) -> None:
        start_ts = time.monotonic()
        scan = await self.db.get(ContainerWorkspaceScan, scan_id)
        if not scan:
            return

        cfg = scan.config_snapshot or {}
        targets = cfg.get("targets") or {}
        checks = cfg.get("checks") or {}
        steps = list(scan.steps_status or [])
        logs = list(scan.scan_logs or [])

        def _log(msg: str) -> None:
            ts = datetime.now(timezone.utc).strftime("%H:%M:%S")
            logs.append(f"[{ts}] {msg}")

        def _set_step(idx: int, pct: int, current_label: str) -> None:
            for i, s in enumerate(steps):
                if i < idx:
                    s["status"] = "done"
                elif i == idx:
                    s["status"] = "active"
                else:
                    s["status"] = "pending"
            scan.steps_status = [dict(x) for x in steps]
            scan.progress_pct = pct
            scan.current_step = current_label
            scan.scan_logs = list(logs)

        scan.status = "RUNNING"
        _set_step(0, 12, "Resolving targets and repository files")
        await self.db.commit()

        repo = await self.db.get(GitHubRepository, scan.repository_id) if scan.repository_id else None
        gh_token = await self._get_github_token(repo)
        ws_root = cfg.get("workspace_root")

        collected_findings: List[Dict[str, Any]] = []
        collected_layers: List[Dict[str, Any]] = []
        targets_summary: List[Dict[str, Any]] = []
        engines_used: List[str] = []
        target_errors: List[str] = []

        try:
            # Resolve Dockerfile upfront so image CVEs can also attach real Dockerfile diff patches
            df_path = (cfg.get("dockerfile_path") or "Dockerfile").strip()
            df_content: Optional[str] = cfg.get("inline_dockerfile")
            if df_content is None and targets.get("dockerfile"):
                df_content = await self._read_repo_file(df_path, repo, ws_root, gh_token)

            # 1. Image / Registry target
            img_ref = ""
            if targets.get("image") and (cfg.get("image_ref") or "").strip():
                img_ref = cfg["image_ref"].strip()
            elif targets.get("registry") and (cfg.get("registry_repo") or "").strip():
                prov = str(cfg.get("registry_provider") or "Docker Hub")
                r_repo = cfg["registry_repo"].strip()
                if prov == "GHCR" and not r_repo.startswith("ghcr.io/"):
                    img_ref = f"ghcr.io/{r_repo}"
                else:
                    img_ref = r_repo

            if img_ref:
                if await self._is_cancelled(scan_id):
                    return
                _log(f"Inspecting container image target: {img_ref}")
                _set_step(1, 30, f"Inspecting {img_ref}")
                await self.db.commit()

                _set_step(2, 52, f"Scanning packages & OS CVEs for {img_ref}")
                await self.db.commit()

                img_findings, img_layers, img_meta, img_err = await self.scanner.scan_image_real(
                    img_ref, checks, dockerfile_path=df_path if df_content else None, dockerfile_content=df_content
                )
                for eng in img_meta.get("engines") or []:
                    if eng not in engines_used:
                        engines_used.append(eng)
                if img_layers:
                    collected_layers = img_layers
                if img_err:
                    _log(f"ERROR [{img_ref}]: {img_err}")
                    target_errors.append(img_err)
                    targets_summary.append({
                        "kind": "img",
                        "name": img_ref,
                        "sub": "Container image",
                        "status": "FAILED",
                        "error": img_err,
                        "info": [{"k": "Image", "v": img_ref}, {"k": "Error", "v": img_err[:90]}],
                    })
                else:
                    collected_findings.extend(img_findings)
                    _log(f"Scanned {img_ref}: {len(img_findings)} findings, {len(img_layers)} layers via {', '.join(img_meta.get('engines') or ['OCI'])}")
                    targets_summary.append({
                        "kind": "img",
                        "name": img_ref,
                        "sub": "Container image",
                        "status": "COMPLETED",
                        "info": [
                            {"k": "Image", "v": img_ref},
                            {"k": "Registry", "v": cfg.get("registry_provider") or "Docker Hub"},
                            {"k": "OS / Distro", "v": img_meta.get("os") or "Detected"},
                            {"k": "Digest", "v": (img_meta.get("digest") or "n/a")[:28]},
                        ],
                    })

            # 2. Dockerfile target
            if targets.get("dockerfile"):
                if await self._is_cancelled(scan_id):
                    return
                _set_step(3, 68, f"Analyzing {df_path}")
                await self.db.commit()

                if df_content is None:
                    msg = f"Dockerfile not found at '{df_path}' in connected repository/workspace."
                    _log(f"WARN: {msg}")
                    target_errors.append(msg)
                    targets_summary.append({
                        "kind": "df",
                        "name": df_path,
                        "sub": "Dockerfile",
                        "status": "NOT_FOUND",
                        "error": msg,
                        "info": [{"k": "Path", "v": df_path}, {"k": "Status", "v": "File not found"}],
                    })
                else:
                    df_findings, df_layers = self.scanner.analyze_dockerfile_content(
                        df_path,
                        df_content,
                        checks,
                        repository_name=scan.repository_name or "",
                        branch_name=scan.branch_name or "main",
                    )
                    if "Dockerfile AST" not in engines_used:
                        engines_used.append("Dockerfile AST")
                    if self.scanner.checkov_bin:
                        ckv_df = await self.scanner.run_checkov_on_file(df_path, df_content, "dockerfile")
                        if "Checkov" not in engines_used:
                            engines_used.append("Checkov")
                        _log(f"Checkov Dockerfile scan on {df_path}: {len(ckv_df)} checks flagged")
                    collected_findings.extend(df_findings)
                    if not collected_layers and df_layers:
                        collected_layers = df_layers
                    _log(f"Analyzed {df_path}: {len(df_findings)} findings")
                    targets_summary.append({
                        "kind": "df",
                        "name": df_path,
                        "sub": "Dockerfile",
                        "status": "COMPLETED",
                        "info": [
                            {"k": "Repository", "v": scan.repository_name or "Workspace"},
                            {"k": "Branch", "v": scan.branch_name or "main"},
                            {"k": "Path", "v": df_path},
                        ],
                    })

            # 3. Kubernetes YAML target
            if targets.get("k8s"):
                if await self._is_cancelled(scan_id):
                    return
                k8s_path = (cfg.get("k8s_path") or "k8s/").strip()
                _set_step(4, 84, f"Auditing Kubernetes YAML ({k8s_path})")
                await self.db.commit()

                k8s_items: List[Tuple[str, str]] = []
                if cfg.get("inline_k8s") is not None:
                    k8s_items = [(k8s_path or "k8s/deployment.yaml", cfg["inline_k8s"])]
                else:
                    k8s_items = await self._list_k8s_files(k8s_path, repo, ws_root, gh_token)

                if not k8s_items:
                    msg = f"No Kubernetes YAML files found at '{k8s_path}'."
                    _log(f"WARN: {msg}")
                    target_errors.append(msg)
                    targets_summary.append({
                        "kind": "k8s",
                        "name": k8s_path,
                        "sub": "Kubernetes YAML",
                        "status": "NOT_FOUND",
                        "error": msg,
                        "info": [{"k": "Path", "v": k8s_path}, {"k": "Status", "v": "No YAML found"}],
                    })
                else:
                    k_total = 0
                    for rel_yaml, yaml_txt in k8s_items:
                        k_findings = self.scanner.analyze_k8s_content(rel_yaml, yaml_txt, checks)
                        collected_findings.extend(k_findings)
                        k_total += len(k_findings)
                        if self.scanner.checkov_bin:
                            ckv_k = await self.scanner.run_checkov_on_file(rel_yaml, yaml_txt, "kubernetes")
                            if "Checkov" not in engines_used:
                                engines_used.append("Checkov")
                            _log(f"Checkov K8s scan on {rel_yaml}: {len(ckv_k)} checks flagged")
                    if "K8s YAML Analyzer" not in engines_used:
                        engines_used.append("K8s YAML Analyzer")
                    _log(f"Audited {len(k8s_items)} Kubernetes manifest(s): {k_total} findings")
                    targets_summary.append({
                        "kind": "k8s",
                        "name": k8s_path,
                        "sub": "Kubernetes YAML",
                        "status": "COMPLETED",
                        "info": [
                            {"k": "Manifests", "v": f"{len(k8s_items)} file(s)"},
                            {"k": "Repository", "v": scan.repository_name or "Workspace"},
                        ],
                    })

            if await self._is_cancelled(scan_id):
                return

            # If NO target succeeded at all, fail the scan honestly with exact error reason
            succeeded_targets = [t for t in targets_summary if t.get("status") == "COMPLETED"]
            if not succeeded_targets:
                err_summary = " | ".join(target_errors) if target_errors else "No accessible scan targets found."
                scan.status = "FAILED"
                scan.error_message = err_summary
                scan.progress_pct = 100
                scan.current_step = "Scan failed"
                for s in steps:
                    if s["status"] == "active":
                        s["status"] = "failed"
                scan.steps_status = steps
                scan.targets_summary = targets_summary
                scan.scan_logs = logs
                scan.engines_used = engines_used
                scan.completed_at = datetime.now(timezone.utc)
                scan.duration_seconds = max(1, int(time.monotonic() - start_ts))
                await self.db.commit()
                return

            _set_step(5, 95, "Persisting normalized container findings")
            await self.db.commit()

            for item in collected_findings:
                f_row = ContainerWorkspaceFinding(
                    id=uuid.uuid4(),
                    scan_id=scan.id,
                    project_id=scan.project_id,
                    repository_id=scan.repository_id,
                    target_kind=item.get("target_kind", "df"),
                    target_name=item.get("target_name", scan.primary_target),
                    finding_type=item.get("finding_type", "dockerfile"),
                    check_key=item.get("check_key", "dockerfile"),
                    severity=item.get("severity", "Medium"),
                    rule_id=item.get("rule_id", "CONT-001"),
                    title=item.get("title", "Container security finding"),
                    description=item.get("description", ""),
                    cvss_score=item.get("cvss_score"),
                    cwe_id=item.get("cwe_id"),
                    package_name=item.get("package_name"),
                    installed_version=item.get("installed_version"),
                    fixed_version=item.get("fixed_version"),
                    fix_available=bool(item.get("fix_available")),
                    fix_label=item.get("fix_label"),
                    file_path=item.get("file_path"),
                    line_number=item.get("line_number"),
                    layer_index=int(item.get("layer_index") or 0),
                    layer_cmd=item.get("layer_cmd"),
                    breadcrumbs=item.get("breadcrumbs") or [],
                    pkg_details=item.get("pkg_details") or [],
                    cve_details=item.get("cve_details") or [],
                    impact_list=item.get("impact_list") or [],
                    references_list=item.get("references_list") or [],
                    evidence_file=item.get("evidence_file"),
                    evidence_lines=item.get("evidence_lines") or [],
                    raw_file_content=item.get("raw_file_content"),
                    scanner_engine=item.get("scanner_engine", "Kavach Container Scanner"),
                    policy_decision=f"FAIL (container-{str(item.get('severity', 'medium')).lower()}-enforce)",
                    audit_proof_hash=item.get("audit_proof_hash"),
                    ai_analysis=item.get("ai_analysis"),
                    recommendation=item.get("recommendation"),
                    mitigation_cmd=item.get("mitigation_cmd"),
                    behavior_impact=item.get("behavior_impact"),
                    diff_file=item.get("diff_file"),
                    diff_lines=item.get("diff_lines") or [],
                    proposed_file_content=item.get("proposed_file_content"),
                    status="open",
                    audit_trail=[{
                        "event": "DETECTED",
                        "actor": item.get("scanner_engine", "Kavach Container Scanner"),
                        "detail": f"Detected {item.get('rule_id')} on {item.get('target_name')}",
                        "timestamp": datetime.now(timezone.utc).isoformat(),
                    }],
                )
                self.db.add(f_row)

            for s in steps:
                s["status"] = "done"
            scan.steps_status = [dict(x) for x in steps]
            scan.status = "COMPLETED"
            scan.progress_pct = 100
            scan.current_step = "Scan complete"
            scan.targets_summary = targets_summary
            scan.layers_snapshot = collected_layers
            scan.engines_used = engines_used
            scan.findings_count = len(collected_findings)
            scan.error_message = " | ".join(target_errors) if target_errors else None
            scan.completed_at = datetime.now(timezone.utc)
            scan.duration_seconds = max(1, int(time.monotonic() - start_ts))
            _log(f"Completed container scan in {scan.duration_seconds}s: {len(collected_findings)} real findings across {len(succeeded_targets)} target(s).")
            scan.scan_logs = logs

            await self.audit.log_event(
                action="CONTAINER_SCAN_COMPLETED",
                resource_type="CONTAINER_SCAN",
                actor_type="SYSTEM",
                actor_id="container-workspace-scanner",
                resource_id=str(scan.id),
                project_id=scan.project_id,
                status="SUCCESS",
                metadata={"findings_count": len(collected_findings), "engines": engines_used, "duration_seconds": scan.duration_seconds},
            )
            await self.db.commit()
        except Exception as exc:
            logger.exception("Container workspace scan worker failed for %s: %s", scan_id, exc)
            scan.status = "FAILED"
            scan.error_message = f"Container scanner execution error: {exc}"
            scan.progress_pct = 100
            scan.current_step = "Scan failed"
            _log(f"FATAL SCANNER ERROR: {exc}")
            scan.scan_logs = logs
            scan.completed_at = datetime.now(timezone.utc)
            scan.duration_seconds = max(1, int(time.monotonic() - start_ts))
            await self.db.commit()

    async def cancel_scan(self, scan_id: str) -> Dict[str, Any]:
        try:
            s_uuid = uuid.UUID(scan_id)
        except ValueError:
            raise ValueError("Invalid scan ID")
        scan = await self.db.get(ContainerWorkspaceScan, s_uuid)
        if not scan:
            raise ValueError("Scan job not found")
        if scan.status in ("QUEUED", "RUNNING"):
            scan.status = "CANCELLED"
            scan.current_step = "Cancelled by user"
            scan.completed_at = datetime.now(timezone.utc)
            logs = list(scan.scan_logs or [])
            logs.append(f"[{datetime.now(timezone.utc).strftime('%H:%M:%S')}] Scan cancelled by user.")
            scan.scan_logs = logs
            await self.db.commit()
        return serialize_scan(scan)  # type: ignore[return-value]

