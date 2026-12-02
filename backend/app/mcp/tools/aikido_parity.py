"""
Kavach MCP — Developer AI-Coding Workflow, Git Deep Review, Finding Triage & Enterprise Controls.

Implements:
- P0:
  1. scan_file_paths
  2. scan_unsaved_code
  3. scan_dependencies
  4. review_git_changes (uncommitted, staged, untracked, unmerged branch diff)
  5. get_review_status
  8. ignore_finding
  9. unignore_finding
  10. snooze_finding
  11. unsnooze_finding
  12. adjust_finding_severity
  13. get_finding_history
- P1:
  14. ide_sync_security_rules (enforces scan -> fix -> rescan workflow in IDE rule files)
  15. pr_security_gate (deterministic PR & pre-commit gate comparing new vs existing findings)
- P2:
  16. mcp_login_status (MCP auth identity, scopes, & OAuth re-authentication URL)
  17. mcp_enterprise_manage (permissions dashboard, product/role permissions, tool quotas, SLA policy, analytics, history)
"""

from __future__ import annotations

import asyncio
import hashlib
import os
import re
import subprocess
import tempfile
import uuid
from datetime import datetime, timedelta, timezone
from pathlib import Path
from typing import Any, Dict, List, Optional, Set, Tuple

import httpx
from sqlalchemy import desc, func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import get_settings
from app.engines.scanner.models import NormalizedFindingCandidate, ScannerExecutionResult, ScanTarget
from app.engines.scanner.registry import default_scanner_registry
from app.mcp.schemas import MCPContext, ToolExecutionResult
from app.mcp.tools.context_helper import _extract_token_uuid, resolve_authorized_project
from app.mcp.tools.github import ensure_repo_workspace_cloned, resolve_github_token, resolve_project_github_repo
from app.models.audit_event import AuditEvent
from app.models.code_config import CodeSecurityConfig
from app.models.mcp_security import MCPRuntimeEvent
from app.models.organization import Organization
from app.models.policy import SecurityPolicy
from app.models.quota_seat_trial import QuotaPolicy
from app.models.remediation import RemediationPatch, RemediationPlan, RemediationValidation
from app.models.sbom import HIGH_RISK_LICENSES
from app.models.scan import ScannerExecution, SecurityFinding, SecurityScan
from app.models.user import User
from app.services.audit_service import AuditService
from app.services.manifest_scanner import (
    KNOWN_LICENSES,
    KNOWN_VULNERABILITIES,
    parse_go_mod,
    parse_package_json,
    parse_package_lock_json,
    parse_requirements_txt,
)
from app.services.workspace_resolver import get_user_org_and_workspace_scope


DEFAULT_SLA_DAYS: Dict[str, int] = {
    "CRITICAL": 1,
    "HIGH": 7,
    "MEDIUM": 30,
    "LOW": 90,
    "INFORMATIONAL": 180,
}

_OSV_ECOSYSTEM_MAP = {
    "npm": "npm",
    "pypi": "PyPI",
    "go": "Go",
    "golang": "Go",
    "cargo": "crates.io",
    "maven": "Maven",
}


def compute_sla_info(
    finding: SecurityFinding,
    sla_days_map: Optional[Dict[str, int]] = None,
) -> Dict[str, Any]:
    """Deterministically calculates SLA target deadline and overdue/due_soon/on_track status."""
    days_map = sla_days_map or DEFAULT_SLA_DAYS
    sev = str(finding.severity or "MEDIUM").upper()
    target_days = int(days_map.get(sev, DEFAULT_SLA_DAYS.get(sev, 30)))
    anchor = finding.first_seen_at or finding.created_at or datetime.now(timezone.utc)
    if anchor.tzinfo is None:
        anchor = anchor.replace(tzinfo=timezone.utc)
    due_at = anchor + timedelta(days=target_days)
    now = datetime.now(timezone.utc)
    remaining_hours = (due_at - now).total_seconds() / 3600.0
    st = str(finding.status or "open").lower()
    if st in {"resolved", "ignored", "false_positive"}:
        sla_status = "closed"
    elif remaining_hours < 0:
        sla_status = "overdue"
    elif remaining_hours <= 48:
        sla_status = "due_soon"
    else:
        sla_status = "on_track"
    return {
        "target_days": target_days,
        "due_at": due_at.isoformat(),
        "sla_status": sla_status,
        "hours_remaining": round(remaining_hours, 1),
    }


def compute_severity_score_and_reasons(
    finding: SecurityFinding,
    environment: Optional[str] = None,
) -> Tuple[int, List[str]]:
    """Deterministic explainable severity scoring (`score_reasons`) without LLM guesswork."""
    sev = str(finding.severity or "MEDIUM").upper()
    base_map = {"CRITICAL": 75, "HIGH": 55, "MEDIUM": 35, "LOW": 15, "INFORMATIONAL": 5}
    score = base_map.get(sev, 30)
    reasons: List[str] = [f"Base {sev} severity (+{score})"]

    env = str(environment or "").lower()
    if env == "production":
        score += 10
        reasons.append("Production deployment scope (+10)")

    cat = str(finding.category or "").upper()
    if cat in {"SECRETS", "SAST", "KUBERNETES", "CONTAINER"}:
        score += 8
        reasons.append(f"Directly exploitable/high-impact category {cat} (+8)")

    conf = str(finding.confidence or "").upper()
    if conf == "HIGH":
        score += 5
        reasons.append("High scanner confidence (+5)")

    if finding.cwe_id:
        reasons.append(f"Mapped weakness identifier {finding.cwe_id}")
    if finding.owasp_category:
        reasons.append(f"OWASP classification: {finding.owasp_category}")

    return min(100, score), reasons


def _remediation_hint_for_rule(rule_id: str, title: str, file_path: Optional[str]) -> str:
    rid = (rule_id or "").upper()
    tl = (title or "").lower()
    if "SAST-001" in rid or "sql" in tl:
        return "Use parameterized queries (%s, $1, or ORM bind parameters) instead of string concatenation or f-strings."
    if "SAST-006" in rid or "command" in tl or "shell" in tl:
        return "Replace os.system / shell=True with subprocess.run([...], shell=False) and pass argument lists."
    if "SEC-" in rid or "secret" in tl or "aws" in tl or "key" in tl or "token" in tl:
        return "Remove hardcoded credential literals, load secrets from environment/Vault, and rotate the exposed credential."
    if "K8S-001" in rid or "privileged" in tl:
        return "Set securityContext.privileged = false and drop all unnecessary Linux capabilities."
    if "SAST-002" in rid or "eval" in tl or "pickle" in tl:
        return "Avoid eval()/pickle.loads()/unsafe yaml.load(); use json.loads(), ast.literal_eval(), or yaml.safe_load()."
    return f"Review finding {rule_id} in {file_path or 'target'} and apply least-privilege validation before re-scanning."


async def _run_scanners_on_path(
    target_path: str,
    *,
    requested_scanners: Optional[List[str]] = None,
    bypass_cache: bool = True,
) -> List[ScannerExecutionResult]:
    names = requested_scanners or ["seculayer-builtin", "semgrep", "gitleaks", "checkov"]
    if "seculayer-builtin" not in [n.lower() for n in names]:
        names = ["seculayer-builtin"] + list(names)

    scanners = default_scanner_registry.get_scanners_by_names(names)
    target = ScanTarget(
        target_id=str(uuid.uuid4()),
        path=os.path.abspath(target_path),
        metadata={"bypass_cache": bypass_cache},
    )

    async def _exec_one(scanner) -> ScannerExecutionResult:
        try:
            res = await scanner.scan(target)
            # Only keep installed CLI failure notes cleanly without aborting available scanners
            return res
        except Exception as exc:
            return ScannerExecutionResult(
                scanner_name=scanner.scanner_name,
                scanner_type=scanner.scanner_type,
                status="FAILED",
                error_message=str(exc),
                duration_ms=0,
            )

    return list(await asyncio.gather(*[_exec_one(s) for s in scanners]))


def _safe_resolve_under_workspace(base_dir: str, rel_or_abs: str) -> str:
    raw = str(rel_or_abs or "").strip()
    if not raw:
        raise ValueError("Empty path provided.")
    norm_parts = raw.replace("\\", "/").split("/")
    if ".." in norm_parts:
        raise ValueError(f"Path traversal forbidden: '{raw}'")
    if os.path.isabs(raw):
        cand = os.path.abspath(raw)
        if base_dir and os.path.isdir(base_dir):
            base_abs = os.path.abspath(base_dir)
            try:
                if os.path.commonpath([base_abs, cand]) == base_abs:
                    return cand
            except ValueError:
                pass
        return cand
    if base_dir:
        return os.path.abspath(os.path.join(base_dir, raw))
    return os.path.abspath(raw)


async def _resolve_project_workspace_dir(
    project: Any, user_id: uuid.UUID, arguments: Dict[str, Any], db: AsyncSession
) -> Tuple[Optional[str], Optional[str], Optional[uuid.UUID], str]:
    explicit_ws = arguments.get("workspace_path") or arguments.get("repo_path")
    repo, _ = await resolve_project_github_repo(project, user_id, db, repository_arg=arguments.get("repository"))
    branch = str(arguments.get("branch") or (repo.default_branch if repo else None) or project.default_branch or "main").strip()
    full_name = repo.full_name if repo else None

    if explicit_ws and os.path.isdir(str(explicit_ws)):
        return os.path.abspath(str(explicit_ws)), full_name, (repo.id if repo else None), branch

    if full_name:
        token = await resolve_github_token(db, repo=repo, project=project, user_id=user_id)
        cloned, _ = await ensure_repo_workspace_cloned(
            repo=repo, project=project, full_name=full_name, branch=branch, token=token
        )
        if cloned and os.path.isdir(cloned):
            return cloned, full_name, (repo.id if repo else None), branch

    return None, full_name, (repo.id if repo else None), branch


def _persist_scan_results_sync_helpers(
    *,
    project_id: uuid.UUID,
    repo_id: Optional[uuid.UUID],
    repo_full: Optional[str],
    branch: str,
    target_path: str,
    target_type: str,
    requested_by: str,
    exec_results: List[ScannerExecutionResult],
    filter_rel_paths: Optional[Set[str]] = None,
    diff_changed_lines: Optional[Dict[str, Set[int]]] = None,
    db: AsyncSession,
) -> Tuple[SecurityScan, List[Dict[str, Any]]]:
    scan = SecurityScan(
        id=uuid.uuid4(),
        project_id=project_id,
        target_type=target_type,
        target_path=target_path[:500],
        target_reference=(repo_full or target_path)[:255],
        requested_by=requested_by[:255],
        status="COMPLETED",
        started_at=datetime.now(timezone.utc),
        completed_at=datetime.now(timezone.utc),
        scanner_count=len(exec_results),
    )
    db.add(scan)

    persisted_findings: List[Dict[str, Any]] = []
    seen_fp: Set[str] = set()
    completed_any = False

    for res in exec_results:
        if res.status == "COMPLETED":
            completed_any = True
        ex = ScannerExecution(
            id=uuid.uuid4(),
            scan_id=scan.id,
            scanner_name=res.scanner_name[:50],
            scanner_type=res.scanner_type[:50],
            status=res.status[:50],
            scanner_version=(res.scanner_version or "")[:50] or None,
            command=(res.command or "")[:500] or None,
            exit_code=res.exit_code,
            stdout_summary=res.stdout_summary,
            stderr_output=res.stderr_output or res.error_message,
            finding_count=len(res.findings),
            duration_ms=res.duration_ms,
            started_at=scan.started_at,
            completed_at=scan.completed_at,
        )
        db.add(ex)

        for cand in res.findings:
            fp_rel = (cand.file_path or "").replace("\\", "/")
            if filter_rel_paths is not None:
                if not any(fp_rel == p or fp_rel.endswith("/" + p) or p.endswith("/" + fp_rel) for p in filter_rel_paths):
                    continue
            line_no = cand.line_number or 1
            fp = cand.fingerprint or hashlib.sha256(f"{cand.rule_id}:{fp_rel}:{line_no}".encode()).hexdigest()
            if fp in seen_fp:
                continue
            seen_fp.add(fp)

            raw_m = cand.raw_metadata if isinstance(cand.raw_metadata, dict) else {}
            is_new_in_diff = None
            if diff_changed_lines is not None:
                matched_lines = diff_changed_lines.get(fp_rel) or diff_changed_lines.get(os.path.basename(fp_rel))
                is_new_in_diff = bool(matched_lines and line_no in matched_lines)

            guidance = raw_m.get("remediation") or _remediation_hint_for_rule(cand.rule_id, cand.title, fp_rel)
            finding_row = SecurityFinding(
                id=uuid.uuid4(),
                scan_id=scan.id,
                scanner_execution_id=ex.id,
                project_id=project_id,
                repository_id=repo_id,
                repository=repo_full,
                branch=branch,
                scanner_name=res.scanner_name,
                rule_id=cand.rule_id[:255],
                title=cand.title[:500],
                description=cand.description or cand.title,
                severity=str(cand.severity or "HIGH").upper(),
                file_path=fp_rel[:500] if fp_rel else None,
                line_number=line_no,
                line_start=line_no,
                line_end=line_no,
                snippet=cand.snippet,
                fingerprint=fp,
                category=cand.category,
                cwe_id=raw_m.get("cwe_id"),
                owasp_category=raw_m.get("owasp_category"),
                confidence=raw_m.get("confidence") or "HIGH",
                remediation=guidance,
                first_seen_at=datetime.now(timezone.utc),
                last_seen_at=datetime.now(timezone.utc),
                raw_metadata={
                    "is_new_in_diff": is_new_in_diff,
                    "source": target_type,
                },
            )
            db.add(finding_row)
            persisted_findings.append({
                "id": str(finding_row.id),
                "rule_id": finding_row.rule_id,
                "title": finding_row.title,
                "severity": finding_row.severity,
                "category": finding_row.category,
                "file_path": finding_row.file_path,
                "line_number": finding_row.line_number,
                "snippet": finding_row.snippet,
                "remediation": guidance,
                "is_new_in_diff": is_new_in_diff,
                "scanner": res.scanner_name,
            })

    if not completed_any and exec_results:
        scan.status = "FAILED"
    scan.finding_count = len(persisted_findings)
    return scan, persisted_findings


# ---------------------------------------------------------------------------
# P0-1: scan_file_paths
# ---------------------------------------------------------------------------

async def execute_scan_file_paths(
    context: MCPContext,
    arguments: Dict[str, Any],
    db: AsyncSession,
) -> ToolExecutionResult:
    """
    Scans individual local file paths directly (for AI coding scan -> fix -> rescan loops).
    Executes real scanners (`seculayer-builtin` + available CLIs) against exact file targets.
    """
    project, err = await resolve_authorized_project(context, arguments, db)
    if err:
        return err
    assert project is not None

    raw_paths = arguments.get("paths") or ([arguments["file_path"]] if arguments.get("file_path") else [])
    if not raw_paths or not isinstance(raw_paths, list):
        return ToolExecutionResult(
            status="INVALID_INPUT",
            message="Provide `paths` (list of file paths) or `file_path` to scan.",
            error_code="MCP_INVALID_INPUT",
        )

    ws_dir, repo_full, repo_id, branch = await _resolve_project_workspace_dir(
        project, context.identity.agent_id, arguments, db
    )
    resolved_files: List[Tuple[str, str]] = []
    missing_files: List[str] = []

    for rp in raw_paths[:50]:
        try:
            abs_p = _safe_resolve_under_workspace(ws_dir or "", str(rp))
        except ValueError as ve:
            return ToolExecutionResult(status="INVALID_INPUT", message=str(ve), error_code="MCP_INVALID_INPUT")
        if os.path.isfile(abs_p):
            rel = str(rp).replace("\\", "/")
            resolved_files.append((abs_p, rel))
        else:
            missing_files.append(str(rp))

    if not resolved_files:
        return ToolExecutionResult(
            status="NOT_FOUND",
            data={"missing_paths": missing_files},
            message=f"None of the requested paths exist on disk: {missing_files}",
            error_code="MCP_FILE_NOT_FOUND",
        )

    # Scan each file concurrently using real scanner engines with cache bypassed
    all_findings: List[Dict[str, Any]] = []
    scanner_reports: List[Dict[str, Any]] = []
    requested_scanners = arguments.get("scanners")

    if bool(arguments.get("persist", True)):
        # Persist one scan covering all individual file paths cleanly
        combined_results: List[ScannerExecutionResult] = []
        for abs_p, rel in resolved_files:
            res_list = await _run_scanners_on_path(abs_p, requested_scanners=requested_scanners, bypass_cache=True)
            for r in res_list:
                for cand in r.findings:
                    cand.file_path = rel
                scanner_reports.append({"file": rel, "scanner": r.scanner_name, "status": r.status, "findings": len(r.findings)})
            combined_results.extend(res_list)

        user_obj = await db.get(User, context.identity.agent_id)
        scan, persisted_findings = _persist_scan_results_sync_helpers(
            project_id=project.id,
            repo_id=repo_id,
            repo_full=repo_full,
            branch=branch,
            target_path=", ".join(rel for _, rel in resolved_files[:5]),
            target_type="FILE_PATHS_SCAN",
            requested_by=user_obj.email if user_obj else str(context.identity.agent_id),
            exec_results=combined_results,
            db=db,
        )
        all_findings = persisted_findings
        await AuditService(db).log_event(
            action="SCAN_FILE_PATHS",
            resource_type="scan",
            actor_type="user",
            actor_id=str(context.identity.agent_id),
            resource_id=str(scan.id),
            project_id=project.id,
            status="SUCCESS",
            metadata={"paths": [r for _, r in resolved_files], "findings_count": len(all_findings)},
        )
        await db.commit()
        scan_id = str(scan.id)
    else:
        scan_id = None
        for abs_p, rel in resolved_files:
            res_list = await _run_scanners_on_path(abs_p, requested_scanners=requested_scanners, bypass_cache=True)
            for r in res_list:
                scanner_reports.append({"file": rel, "scanner": r.scanner_name, "status": r.status, "findings": len(r.findings)})
                for c in r.findings:
                    raw_m = c.raw_metadata if isinstance(c.raw_metadata, dict) else {}
                    all_findings.append({
                        "rule_id": c.rule_id,
                        "title": c.title,
                        "severity": c.severity,
                        "category": c.category,
                        "file_path": rel,
                        "line_number": c.line_number or 1,
                        "snippet": c.snippet,
                        "remediation": raw_m.get("remediation") or _remediation_hint_for_rule(c.rule_id, c.title, rel),
                        "scanner": r.scanner_name,
                    })

    return ToolExecutionResult(
        status="SUCCESS",
        data={
            "scan_id": scan_id,
            "scanned_paths": [r for _, r in resolved_files],
            "missing_paths": missing_files,
            "total_findings": len(all_findings),
            "clean": len(all_findings) == 0,
            "findings": all_findings,
            "scanner_executions": scanner_reports,
        },
        message=f"Scanned {len(resolved_files)} file path(s): found {len(all_findings)} security issue(s).",
        result_reference=scan_id,
    )


# ---------------------------------------------------------------------------
# P0-2: scan_unsaved_code
# ---------------------------------------------------------------------------

async def execute_scan_unsaved_code(
    context: MCPContext,
    arguments: Dict[str, Any],
    db: AsyncSession,
) -> ToolExecutionResult:
    """
    Scans unsaved/in-memory/AI-generated code buffers BEFORE committing or saving to disk.
    Materializes code in an isolated temp workspace, executes real scanners, and cleans up.
    """
    files = arguments.get("files")
    if not files:
        fpath = str(arguments.get("file_path") or "snippet.py").strip()
        content = arguments.get("content") or arguments.get("code")
        if content is None:
            return ToolExecutionResult(
                status="INVALID_INPUT",
                message="Provide `files` (`[{path, content}]`) or `file_path` + `content`.",
                error_code="MCP_INVALID_INPUT",
            )
        files = [{"path": fpath, "content": str(content)}]

    if not isinstance(files, list) or len(files) == 0:
        return ToolExecutionResult(status="INVALID_INPUT", message="`files` must be a non-empty list.", error_code="MCP_INVALID_INPUT")

    requested_scanners = arguments.get("scanners") or ["seculayer-builtin", "semgrep", "gitleaks", "checkov"]
    findings_out: List[Dict[str, Any]] = []
    executions_out: List[Dict[str, Any]] = []

    with tempfile.TemporaryDirectory(prefix="kavach_unsaved_") as tmp_dir:
        written_files: List[str] = []
        for entry in files[:30]:
            rel = str(entry.get("path") or "code.py").replace("\\", "/").lstrip("/")
            if ".." in rel.split("/"):
                return ToolExecutionResult(status="INVALID_INPUT", message=f"Invalid path '{rel}'.", error_code="MCP_INVALID_INPUT")
            target_f = os.path.join(tmp_dir, rel)
            os.makedirs(os.path.dirname(target_f), exist_ok=True)
            with open(target_f, "w", encoding="utf-8") as fh:
                fh.write(str(entry.get("content") or ""))
            written_files.append(rel)

        exec_results = await _run_scanners_on_path(tmp_dir, requested_scanners=requested_scanners, bypass_cache=True)
        seen: Set[str] = set()
        for res in exec_results:
            executions_out.append({
                "scanner": res.scanner_name,
                "status": res.status,
                "findings_count": len(res.findings),
                "error_message": res.error_message,
            })
            for c in res.findings:
                rel_p = (c.file_path or "").replace("\\", "/")
                line_no = c.line_number or 1
                fp = f"{c.rule_id}:{rel_p}:{line_no}"
                if fp in seen:
                    continue
                seen.add(fp)
                raw_m = c.raw_metadata if isinstance(c.raw_metadata, dict) else {}
                findings_out.append({
                    "rule_id": c.rule_id,
                    "title": c.title,
                    "severity": c.severity,
                    "category": c.category,
                    "file_path": rel_p,
                    "line_number": line_no,
                    "snippet": c.snippet,
                    "remediation": raw_m.get("remediation") or _remediation_hint_for_rule(c.rule_id, c.title, rel_p),
                    "scanner": res.scanner_name,
                })

    return ToolExecutionResult(
        status="SUCCESS",
        data={
            "scanned_files": written_files,
            "total_findings": len(findings_out),
            "clean": len(findings_out) == 0,
            "findings": findings_out,
            "scanner_executions": executions_out,
        },
        message=f"Scanned {len(written_files)} unsaved code buffer(s): found {len(findings_out)} security finding(s).",
    )


# ---------------------------------------------------------------------------
# P0-3: scan_dependencies
# ---------------------------------------------------------------------------

def _parse_manifest_file(fpath: str) -> List[Dict[str, Any]]:
    base = os.path.basename(fpath).lower()
    if base == "package.json":
        return parse_package_json(fpath)
    if base == "package-lock.json":
        return parse_package_lock_json(fpath)
    if base in {"requirements.txt", "requirements-dev.txt", "constraints.txt"}:
        return parse_requirements_txt(fpath)
    if base == "go.mod":
        return parse_go_mod(fpath)
    if base == "cargo.toml":
        pkgs: List[Dict[str, Any]] = []
        try:
            in_deps = False
            with open(fpath, "r", encoding="utf-8", errors="ignore") as f:
                for line in f:
                    s = line.strip()
                    if s.startswith("["):
                        in_deps = "dependencies" in s.lower()
                        continue
                    if in_deps and "=" in s and not s.startswith("#"):
                        n, v = [x.strip() for x in s.split("=", 1)]
                        ver = re.sub(r'[^0-9A-Za-z.\-]', "", v.split(",")[0])
                        pkgs.append({"name": n, "version": ver or "0.0.0", "ecosystem": "cargo", "license": "MIT"})
        except Exception:
            pass
        return pkgs
    return []


async def execute_scan_dependencies(
    context: MCPContext,
    arguments: Dict[str, Any],
    db: AsyncSession,
) -> ToolExecutionResult:
    """
    Directly scans dependency manifests & lockfiles (`package.json`, `package-lock.json`, `requirements.txt`, `go.mod`, `Cargo.toml`)
    against live OSV API + installed `osv-scanner` CLI + license risk classification + safe upgrade versions.
    """
    project, err = await resolve_authorized_project(context, arguments, db)
    if err:
        return err
    assert project is not None

    manifests_inline = arguments.get("manifests")
    target_paths = arguments.get("paths") or []
    packages: List[Dict[str, Any]] = []
    scanned_manifests: List[str] = []

    with tempfile.TemporaryDirectory(prefix="kavach_deps_") as tmp_dir:
        if manifests_inline and isinstance(manifests_inline, list):
            for m in manifests_inline[:20]:
                rel = os.path.basename(str(m.get("path") or "requirements.txt"))
                dest = os.path.join(tmp_dir, rel)
                with open(dest, "w", encoding="utf-8") as fh:
                    fh.write(str(m.get("content") or ""))
                scanned_manifests.append(rel)
                for p in _parse_manifest_file(dest):
                    p["source_file"] = rel
                    packages.append(p)
        else:
            ws_dir, _, _, _ = await _resolve_project_workspace_dir(project, context.identity.agent_id, arguments, db)
            cand_files: List[Tuple[str, str]] = []
            if target_paths:
                for tp in target_paths:
                    abs_p = _safe_resolve_under_workspace(ws_dir or "", str(tp))
                    if os.path.isfile(abs_p):
                        cand_files.append((abs_p, str(tp)))
            elif ws_dir:
                for root, dirs, files in os.walk(ws_dir):
                    dirs[:] = [d for d in dirs if d not in {"node_modules", ".git", "venv", ".venv", "__pycache__"}]
                    for fn in files:
                        if fn.lower() in {"package.json", "package-lock.json", "requirements.txt", "go.mod", "cargo.toml"}:
                            fp = os.path.join(root, fn)
                            cand_files.append((fp, os.path.relpath(fp, ws_dir).replace("\\", "/")))
            for abs_p, rel in cand_files[:20]:
                scanned_manifests.append(rel)
                for p in _parse_manifest_file(abs_p):
                    p["source_file"] = rel
                    packages.append(p)

        if not scanned_manifests:
            return ToolExecutionResult(
                status="NOT_FOUND",
                message="No dependency manifests found to scan. Pass `manifests` or `paths` (`package.json`, `requirements.txt`, `go.mod`).",
                error_code="MCP_NO_MANIFESTS",
            )

        # Query live OSV.dev batch API for real CVE/GHSA advisories
        osv_status = "NOT_QUERIED"
        osv_vulns_by_idx: Dict[int, List[Dict[str, Any]]] = {}
        queries = []
        idx_map: List[int] = []
        for idx, pkg in enumerate(packages[:100]):
            eco = _OSV_ECOSYSTEM_MAP.get(str(pkg.get("ecosystem") or "").lower())
            ver = str(pkg.get("version") or "").strip()
            if eco and ver and ver[0].isdigit():
                queries.append({"package": {"name": pkg["name"], "ecosystem": eco}, "version": ver})
                idx_map.append(idx)

        include_live_osv = bool(arguments.get("include_live_osv", True))
        if queries and include_live_osv:
            try:
                async with httpx.AsyncClient(timeout=10.0) as client:
                    resp = await client.post("https://api.osv.dev/v1/querybatch", json={"queries": queries})
                if resp.status_code == 200:
                    osv_status = "CONNECTED"
                    results = (resp.json() or {}).get("results") or []
                    for pos, entry in enumerate(results):
                        vulns = entry.get("vulns") or []
                        if vulns:
                            osv_vulns_by_idx[idx_map[pos]] = vulns
                else:
                    osv_status = f"HTTP_{resp.status_code}"
            except Exception as exc:
                osv_status = f"OFFLINE ({exc})"

    vuln_items: List[Dict[str, Any]] = []
    license_risks: List[Dict[str, Any]] = []

    for idx, pkg in enumerate(packages):
        name = pkg["name"]
        ver = pkg.get("version") or "unknown"
        lic = pkg.get("license") or KNOWN_LICENSES.get(name.lower()) or KNOWN_LICENSES.get(name) or "UNKNOWN"
        if lic in HIGH_RISK_LICENSES:
            license_risks.append({
                "package": name,
                "version": ver,
                "license": lic,
                "risk": "COPYLEFT_HIGH_RISK",
                "source_file": pkg.get("source_file"),
            })

        # Merge live OSV advisories + known curated CVE advisories
        for ov in osv_vulns_by_idx.get(idx, []):
            vuln_items.append({
                "package": name,
                "installed_version": ver,
                "ecosystem": pkg.get("ecosystem"),
                "cve": ov.get("id"),
                "severity": "HIGH",
                "source": "OSV_LIVE_API",
                "license": lic,
                "source_file": pkg.get("source_file"),
                "recommended_version": "Upgrade to latest patched release outside affected range",
            })
        for kv in KNOWN_VULNERABILITIES.get(name, []):
            vuln_items.append({
                "package": name,
                "installed_version": ver,
                "ecosystem": pkg.get("ecosystem"),
                "cve": kv.get("cve"),
                "title": kv.get("title"),
                "severity": kv.get("severity", "HIGH"),
                "source": "KAVACH_ADVISORY_INDEX",
                "license": lic,
                "source_file": pkg.get("source_file"),
                "recommended_version": kv.get("fixed_version"),
            })

    return ToolExecutionResult(
        status="SUCCESS",
        data={
            "manifests_scanned": scanned_manifests,
            "packages_analyzed": len(packages),
            "osv_api_status": osv_status,
            "vulnerabilities_count": len(vuln_items),
            "vulnerabilities": vuln_items,
            "high_risk_licenses_count": len(license_risks),
            "license_risks": license_risks,
        },
        message=f"Scanned {len(scanned_manifests)} dependency manifest(s) ({len(packages)} packages): {len(vuln_items)} advisory match(es), {len(license_risks)} license risk(s).",
    )


# ---------------------------------------------------------------------------
# P0-4 & P0-5: review_git_changes & get_review_status
# ---------------------------------------------------------------------------

def _run_git(cwd: str, args: List[str]) -> Tuple[int, str, str]:
    proc = subprocess.run(
        ["git", "-C", cwd] + args,
        capture_output=True,
        text=True,
        timeout=20,
        encoding="utf-8",
        errors="replace",
    )
    return proc.returncode, proc.stdout or "", proc.stderr or ""


def _parse_changed_lines_from_unified_diff(diff_text: str) -> Dict[str, Set[int]]:
    changed: Dict[str, Set[int]] = {}
    cur_file: Optional[str] = None
    cur_new_line = 0
    for line in diff_text.splitlines():
        if line.startswith("+++ "):
            raw = line[4:].strip()
            if raw == "/dev/null":
                cur_file = None
            else:
                cur_file = raw[2:] if raw.startswith("b/") else raw
                changed.setdefault(cur_file, set())
        elif line.startswith("@@ "):
            m = re.search(r"\+(\d+)(?:,(\d+))?", line)
            if m:
                cur_new_line = int(m.group(1))
        elif cur_file is not None:
            if line.startswith("+") and not line.startswith("+++"):
                changed.setdefault(cur_file, set()).add(cur_new_line)
                cur_new_line += 1
            elif line.startswith("-") and not line.startswith("---"):
                continue
            else:
                cur_new_line += 1
    return changed


async def execute_review_git_changes(
    context: MCPContext,
    arguments: Dict[str, Any],
    db: AsyncSession,
) -> ToolExecutionResult:
    """
    AI Deep Review of Git Changes: inspects uncommitted, staged, untracked, and/or unmerged branch diffs,
    scans every changed file, compares diff lines vs pre-existing issues, and persists a trackable review job.
    """
    project, err = await resolve_authorized_project(context, arguments, db)
    if err:
        return err
    assert project is not None

    ws_dir, repo_full, repo_id, branch = await _resolve_project_workspace_dir(
        project, context.identity.agent_id, arguments, db
    )
    if not ws_dir or not os.path.isdir(os.path.join(ws_dir, ".git")):
        return ToolExecutionResult(
            status="NOT_CONFIGURED",
            message="No local `.git` repository workspace found. Connect a repo or pass `workspace_path` pointing to a git checkout.",
            error_code="MCP_GIT_WORKSPACE_REQUIRED",
        )

    mode = str(arguments.get("mode") or "all").strip().lower()  # all | uncommitted | staged | untracked | branch_diff
    base_branch = str(arguments.get("base_branch") or project.default_branch or "main").strip()

    changed_files: Set[str] = set()
    changed_lines: Dict[str, Set[int]] = {}
    git_summary: Dict[str, Any] = {"mode": mode, "base_branch": base_branch}
    buckets: Dict[str, List[str]] = {"uncommitted": [], "staged": [], "untracked": [], "branch_diff": []}

    if mode in {"all", "uncommitted", "staged"}:
        rc_s, st_out, _ = _run_git(ws_dir, ["status", "--porcelain"])
        if rc_s == 0:
            git_summary["porcelain_lines"] = [ln for ln in st_out.splitlines() if ln.strip()][:50]

    if mode in {"all", "uncommitted"}:
        _, diff_u, _ = _run_git(ws_dir, ["diff", "--unified=0"])
        parsed_u = _parse_changed_lines_from_unified_diff(diff_u)
        buckets["uncommitted"] = sorted(parsed_u.keys())
        for f, lines in parsed_u.items():
            changed_files.add(f)
            changed_lines.setdefault(f, set()).update(lines)

    if mode in {"all", "staged", "uncommitted"}:
        _, diff_c, _ = _run_git(ws_dir, ["diff", "--cached", "--unified=0"])
        parsed_c = _parse_changed_lines_from_unified_diff(diff_c)
        buckets["staged"] = sorted(parsed_c.keys())
        for f, lines in parsed_c.items():
            changed_files.add(f)
            changed_lines.setdefault(f, set()).update(lines)

    if mode in {"all", "untracked"}:
        _, unt_out, _ = _run_git(ws_dir, ["ls-files", "--others", "--exclude-standard"])
        untracked = [ln.strip() for ln in unt_out.splitlines() if ln.strip()]
        git_summary["untracked_files"] = untracked
        buckets["untracked"] = sorted(untracked)
        for uf in untracked:
            changed_files.add(uf)
            # Mark all lines of an untracked file as new
            full_u = os.path.join(ws_dir, uf)
            if os.path.isfile(full_u):
                try:
                    with open(full_u, "r", encoding="utf-8", errors="ignore") as fh:
                        cnt = sum(1 for _ in fh)
                    changed_lines[uf] = set(range(1, cnt + 2))
                except OSError:
                    pass

    if mode in {"all", "branch_diff"}:
        rc_b, diff_b, _ = _run_git(ws_dir, ["diff", "--unified=0", f"{base_branch}...HEAD"])
        if rc_b == 0 and diff_b:
            parsed_b = _parse_changed_lines_from_unified_diff(diff_b)
            buckets["branch_diff"] = sorted(parsed_b.keys())
            for f, lines in parsed_b.items():
                changed_files.add(f)
                changed_lines.setdefault(f, set()).update(lines)
        rc_log, log_out, _ = _run_git(ws_dir, ["log", f"{base_branch}..HEAD", "--oneline", "-n", "20"])
        if rc_log == 0:
            git_summary["unmerged_commits"] = [ln for ln in log_out.splitlines() if ln.strip()]

    requested_scanners = arguments.get("scanners")
    target_abs = [os.path.join(ws_dir, f) for f in sorted(changed_files) if os.path.isfile(os.path.join(ws_dir, f))]
    all_execs: List[ScannerExecutionResult] = []
    for abs_f in target_abs[:60]:
        rel = os.path.relpath(abs_f, ws_dir).replace("\\", "/")
        res_list = await _run_scanners_on_path(abs_f, requested_scanners=requested_scanners, bypass_cache=True)
        for r in res_list:
            for cand in r.findings:
                cand.file_path = rel
        all_execs.extend(res_list)

    user_obj = await db.get(User, context.identity.agent_id)
    scan, findings = _persist_scan_results_sync_helpers(
        project_id=project.id,
        repo_id=repo_id,
        repo_full=repo_full,
        branch=branch,
        target_path=ws_dir,
        target_type="GIT_DEEP_REVIEW",
        requested_by=user_obj.email if user_obj else str(context.identity.agent_id),
        exec_results=all_execs,
        diff_changed_lines=changed_lines,
        db=db,
    )
    new_findings = [f for f in findings if f.get("is_new_in_diff")]
    existing_findings = [f for f in findings if not f.get("is_new_in_diff")]

    await AuditService(db).log_event(
        action="GIT_DEEP_REVIEW_COMPLETED",
        resource_type="scan",
        actor_type="user",
        actor_id=str(context.identity.agent_id),
        resource_id=str(scan.id),
        project_id=project.id,
        status="SUCCESS",
        metadata={
            "mode": mode,
            "changed_files": sorted(changed_files),
            "new_findings": len(new_findings),
            "pre_existing_findings": len(existing_findings),
        },
    )
    await db.commit()

    return ToolExecutionResult(
        status="SUCCESS",
        data={
            "review_id": str(scan.id),
            "status": scan.status,
            "git_summary": git_summary,
            "buckets": buckets,
            "changed_files": sorted(changed_files),
            "files_scanned": len(target_abs),
            "total_findings": len(findings),
            "new_findings_count": len(new_findings),
            "pre_existing_findings_count": len(existing_findings),
            "new_findings": new_findings,
            "pre_existing_findings": existing_findings,
        },
        message=f"Git deep review ({mode}) scanned {len(target_abs)} changed file(s): {len(new_findings)} new issue(s) in diff, {len(existing_findings)} pre-existing.",
        result_reference=str(scan.id),
    )


async def execute_get_review_status(
    context: MCPContext,
    arguments: Dict[str, Any],
    db: AsyncSession,
) -> ToolExecutionResult:
    """Retrieves execution status and finding breakdown for a `review_git_changes` deep review run."""
    project, err = await resolve_authorized_project(context, arguments, db)
    if err:
        return err
    assert project is not None

    raw_rid = arguments.get("review_id") or arguments.get("scan_id")
    if raw_rid:
        try:
            scan = await db.get(SecurityScan, uuid.UUID(str(raw_rid)))
        except (ValueError, TypeError):
            return ToolExecutionResult(status="INVALID_INPUT", message="Invalid review_id UUID.", error_code="MCP_INVALID_INPUT")
    else:
        scan = (
            await db.execute(
                select(SecurityScan)
                .where(SecurityScan.project_id == project.id, SecurityScan.target_type == "GIT_DEEP_REVIEW")
                .order_by(desc(SecurityScan.created_at))
                .limit(1)
            )
        ).scalar_one_or_none()

    if not scan or scan.project_id != project.id:
        return ToolExecutionResult(status="NOT_FOUND", message="No Git deep review run found for this project.", error_code="MCP_NOT_FOUND")

    rows = (await db.execute(select(SecurityFinding).where(SecurityFinding.scan_id == scan.id))).scalars().all()
    new_cnt = sum(1 for r in rows if (r.raw_metadata or {}).get("is_new_in_diff") is True)
    return ToolExecutionResult(
        status="SUCCESS",
        data={
            "review_id": str(scan.id),
            "status": scan.status,
            "target_type": scan.target_type,
            "finding_count": len(rows),
            "new_findings_count": new_cnt,
            "pre_existing_findings_count": len(rows) - new_cnt,
            "started_at": scan.started_at.isoformat() if scan.started_at else None,
            "completed_at": scan.completed_at.isoformat() if scan.completed_at else None,
            "findings": [
                {
                    "id": str(f.id),
                    "rule_id": f.rule_id,
                    "title": f.title,
                    "severity": f.severity,
                    "file_path": f.file_path,
                    "line_number": f.line_number,
                    "is_new_in_diff": (f.raw_metadata or {}).get("is_new_in_diff"),
                }
                for f in rows
            ],
        },
        message=f"Git review '{scan.id}' status={scan.status} ({len(rows)} findings, {new_cnt} new in diff).",
        result_reference=str(scan.id),
    )


# ---------------------------------------------------------------------------
# P0-8..13: Finding Triage & History
# ---------------------------------------------------------------------------

async def _load_finding_in_project(
    finding_id_raw: Any, project_id: uuid.UUID, db: AsyncSession
) -> Optional[SecurityFinding]:
    try:
        fid = uuid.UUID(str(finding_id_raw).strip())
    except (ValueError, TypeError):
        return None
    f = await db.get(SecurityFinding, fid)
    if not f or (f.project_id and f.project_id != project_id):
        return None
    return f


def _append_finding_history(finding: SecurityFinding, *, event: str, actor: str, details: Dict[str, Any]) -> None:
    meta = dict(finding.raw_metadata or {}) if isinstance(finding.raw_metadata, dict) else {}
    hist = list(meta.get("history") or [])
    hist.append({
        "timestamp": datetime.now(timezone.utc).isoformat(),
        "event": event,
        "actor": actor,
        **details,
    })
    meta["history"] = hist
    finding.raw_metadata = meta


async def execute_ignore_finding(context: MCPContext, arguments: Dict[str, Any], db: AsyncSession) -> ToolExecutionResult:
    project, err = await resolve_authorized_project(context, arguments, db)
    if err:
        return err
    assert project is not None
    reason = str(arguments.get("reason") or "").strip()
    if not reason:
        return ToolExecutionResult(status="INVALID_INPUT", message="Provide `reason` when ignoring a finding.", error_code="MCP_INVALID_INPUT")
    finding = await _load_finding_in_project(arguments.get("finding_id"), project.id, db)
    if not finding:
        return ToolExecutionResult(status="NOT_FOUND", message="Finding not found.", error_code="MCP_NOT_FOUND")

    actor = str(context.identity.authenticated_principal or context.identity.agent_id)
    prev = finding.status
    finding.status = "ignored"
    meta = dict(finding.raw_metadata or {})
    meta["triage_reason"] = reason
    if arguments.get("label"):
        labels = list(meta.get("labels") or [])
        if str(arguments["label"]) not in labels:
            labels.append(str(arguments["label"]))
        meta["labels"] = labels
    finding.raw_metadata = meta
    _append_finding_history(finding, event="IGNORED", actor=actor, details={"previous_status": prev, "reason": reason})
    await AuditService(db).log_event(action="FINDING_IGNORED", resource_type="security_finding", actor_type="user", actor_id=str(context.identity.agent_id), resource_id=str(finding.id), project_id=project.id, status="SUCCESS", metadata={"reason": reason})
    await db.commit()
    return ToolExecutionResult(status="SUCCESS", data={"finding_id": str(finding.id), "status": "ignored", "reason": reason}, message=f"Ignored finding '{finding.title}'.", result_reference=str(finding.id))


async def execute_unignore_finding(context: MCPContext, arguments: Dict[str, Any], db: AsyncSession) -> ToolExecutionResult:
    project, err = await resolve_authorized_project(context, arguments, db)
    if err:
        return err
    assert project is not None
    finding = await _load_finding_in_project(arguments.get("finding_id"), project.id, db)
    if not finding:
        return ToolExecutionResult(status="NOT_FOUND", message="Finding not found.", error_code="MCP_NOT_FOUND")
    actor = str(context.identity.authenticated_principal or context.identity.agent_id)
    prev = finding.status
    finding.status = "open"
    reason = str(arguments.get("reason") or "Reopened via MCP").strip()
    _append_finding_history(finding, event="UNIGNORED", actor=actor, details={"previous_status": prev, "reason": reason})
    await AuditService(db).log_event(action="FINDING_UNIGNORED", resource_type="security_finding", actor_type="user", actor_id=str(context.identity.agent_id), resource_id=str(finding.id), project_id=project.id, status="SUCCESS", metadata={"reason": reason})
    await db.commit()
    return ToolExecutionResult(status="SUCCESS", data={"finding_id": str(finding.id), "status": "open"}, message=f"Unignored finding '{finding.title}' -> status=open.", result_reference=str(finding.id))


async def execute_snooze_finding(context: MCPContext, arguments: Dict[str, Any], db: AsyncSession) -> ToolExecutionResult:
    project, err = await resolve_authorized_project(context, arguments, db)
    if err:
        return err
    assert project is not None
    finding = await _load_finding_in_project(arguments.get("finding_id"), project.id, db)
    if not finding:
        return ToolExecutionResult(status="NOT_FOUND", message="Finding not found.", error_code="MCP_NOT_FOUND")
    reason = str(arguments.get("reason") or "").strip()
    if not reason:
        return ToolExecutionResult(status="INVALID_INPUT", message="Provide `reason` when snoozing a finding.", error_code="MCP_INVALID_INPUT")

    if arguments.get("until"):
        try:
            snooze_until = datetime.fromisoformat(str(arguments["until"]).replace("Z", "+00:00"))
        except Exception:
            return ToolExecutionResult(status="INVALID_INPUT", message="Invalid `until` ISO-8601 timestamp.", error_code="MCP_INVALID_INPUT")
    else:
        days = max(1, min(int(arguments.get("duration_days") or arguments.get("days") or 7), 365))
        snooze_until = datetime.now(timezone.utc) + timedelta(days=days)

    actor = str(context.identity.authenticated_principal or context.identity.agent_id)
    prev = finding.status
    finding.status = "snoozed"
    meta = dict(finding.raw_metadata or {})
    meta["snooze_until"] = snooze_until.isoformat()
    meta["snooze_reason"] = reason
    finding.raw_metadata = meta
    _append_finding_history(finding, event="SNOOZED", actor=actor, details={"previous_status": prev, "snooze_until": meta["snooze_until"], "reason": reason})
    await AuditService(db).log_event(action="FINDING_SNOOZED", resource_type="security_finding", actor_type="user", actor_id=str(context.identity.agent_id), resource_id=str(finding.id), project_id=project.id, status="SUCCESS", metadata={"snooze_until": meta["snooze_until"], "reason": reason})
    await db.commit()
    return ToolExecutionResult(status="SUCCESS", data={"finding_id": str(finding.id), "status": "snoozed", "snooze_until": meta["snooze_until"], "reason": reason}, message=f"Snoozed '{finding.title}' until {meta['snooze_until']}.", result_reference=str(finding.id))


async def execute_unsnooze_finding(context: MCPContext, arguments: Dict[str, Any], db: AsyncSession) -> ToolExecutionResult:
    project, err = await resolve_authorized_project(context, arguments, db)
    if err:
        return err
    assert project is not None
    finding = await _load_finding_in_project(arguments.get("finding_id"), project.id, db)
    if not finding:
        return ToolExecutionResult(status="NOT_FOUND", message="Finding not found.", error_code="MCP_NOT_FOUND")
    actor = str(context.identity.authenticated_principal or context.identity.agent_id)
    prev = finding.status
    finding.status = "open"
    meta = dict(finding.raw_metadata or {})
    meta.pop("snooze_until", None)
    finding.raw_metadata = meta
    reason = str(arguments.get("reason") or "Unsnoozed via MCP").strip()
    _append_finding_history(finding, event="UNSNOOZED", actor=actor, details={"previous_status": prev, "reason": reason})
    await AuditService(db).log_event(action="FINDING_UNSNOOZED", resource_type="security_finding", actor_type="user", actor_id=str(context.identity.agent_id), resource_id=str(finding.id), project_id=project.id, status="SUCCESS", metadata={"reason": reason})
    await db.commit()
    return ToolExecutionResult(status="SUCCESS", data={"finding_id": str(finding.id), "status": "open"}, message=f"Unsnoozed finding '{finding.title}' -> status=open.", result_reference=str(finding.id))


async def execute_adjust_finding_severity(context: MCPContext, arguments: Dict[str, Any], db: AsyncSession) -> ToolExecutionResult:
    project, err = await resolve_authorized_project(context, arguments, db)
    if err:
        return err
    assert project is not None
    finding = await _load_finding_in_project(arguments.get("finding_id"), project.id, db)
    if not finding:
        return ToolExecutionResult(status="NOT_FOUND", message="Finding not found.", error_code="MCP_NOT_FOUND")

    new_sev = str(arguments.get("severity") or arguments.get("new_severity") or "").strip().upper()
    if new_sev not in {"CRITICAL", "HIGH", "MEDIUM", "LOW", "INFORMATIONAL"}:
        return ToolExecutionResult(status="INVALID_INPUT", message="Severity must be CRITICAL, HIGH, MEDIUM, LOW, or INFORMATIONAL.", error_code="MCP_INVALID_INPUT")
    reason = str(arguments.get("reason") or "").strip()
    if not reason:
        return ToolExecutionResult(status="INVALID_INPUT", message="Provide concrete `reason` for severity adjustment.", error_code="MCP_INVALID_INPUT")

    actor = str(context.identity.authenticated_principal or context.identity.agent_id)
    prev_sev = finding.severity
    meta = dict(finding.raw_metadata or {})
    meta.setdefault("original_severity", prev_sev)
    meta["severity_adjustment_reason"] = reason
    finding.raw_metadata = meta
    finding.severity = new_sev
    sev_score, score_reasons = compute_severity_score_and_reasons(
        finding, environment=getattr(project, "environment", None)
    )
    _append_finding_history(finding, event="SEVERITY_ADJUSTED", actor=actor, details={"previous_severity": prev_sev, "new_severity": new_sev, "reason": reason})
    await AuditService(db).log_event(action="FINDING_SEVERITY_ADJUSTED", resource_type="security_finding", actor_type="user", actor_id=str(context.identity.agent_id), resource_id=str(finding.id), project_id=project.id, status="SUCCESS", metadata={"previous_severity": prev_sev, "new_severity": new_sev, "reason": reason})
    await db.commit()
    return ToolExecutionResult(
        status="SUCCESS",
        data={
            "finding_id": str(finding.id),
            "previous_severity": prev_sev,
            "severity": new_sev,
            "new_severity": new_sev,
            "severity_score": sev_score,
            "score_reasons": score_reasons,
            "reason": reason,
        },
        message=f"Adjusted finding severity {prev_sev} -> {new_sev}.",
        result_reference=str(finding.id),
    )


async def execute_get_finding_history(context: MCPContext, arguments: Dict[str, Any], db: AsyncSession) -> ToolExecutionResult:
    project, err = await resolve_authorized_project(context, arguments, db)
    if err:
        return err
    assert project is not None
    finding = await _load_finding_in_project(arguments.get("finding_id"), project.id, db)
    if not finding:
        return ToolExecutionResult(status="NOT_FOUND", message="Finding not found.", error_code="MCP_NOT_FOUND")

    meta = dict(finding.raw_metadata or {})
    triage_hist = list(meta.get("history") or [])
    audits = (
        await db.execute(
            select(AuditEvent).where(AuditEvent.resource_id == str(finding.id)).order_by(AuditEvent.timestamp)
        )
    ).scalars().all()
    audit_items = [
        {"timestamp": a.timestamp.isoformat() if a.timestamp else None, "event": a.action, "actor": a.actor_id, "status": a.status, "metadata": a.event_metadata}
        for a in audits
    ]
    return ToolExecutionResult(
        status="SUCCESS",
        data={
            "finding_id": str(finding.id),
            "title": finding.title,
            "current_status": finding.status,
            "current_severity": finding.severity,
            "triage_history": triage_hist,
            "audit_events": audit_items,
        },
        message=f"Retrieved {len(triage_hist)} triage event(s) and {len(audit_items)} audit log(s) for finding '{finding.title}'.",
        result_reference=str(finding.id),
    )


# ---------------------------------------------------------------------------
# P1: IDE Rules Sync & PR/Pre-commit Security Gate
# ---------------------------------------------------------------------------

_IDE_RULE_TEMPLATES = {
    "cursor": ".cursor/rules/kavach-security.mdc",
    "windsurf": ".windsurfrules",
    "copilot": ".github/copilot-instructions.md",
    "agents": "AGENTS.md",
}

_KAVACH_IDE_RULE_CONTENT = """# Kavach Mandatory AI Coding Security Workflow
When generating or modifying source code or dependencies:
1. Run `scan_file_paths` (or `scan_unsaved_code` before saving) on every created or edited file.
2. When modifying `package.json`, `requirements.txt`, `go.mod`, `Cargo.toml`, or lockfiles, run `scan_dependencies`.
3. Never mark code complete with unresolved CRITICAL or HIGH findings: inspect remediation guidance via `get_finding_detail` or `propose_remediation_diff`, fix the code, and re-run `scan_file_paths` / `verify_patch` to verify zero remaining issues.
4. Before creating a commit or PR, run `review_git_changes` and `pr_security_gate`.
"""


async def execute_ide_sync_security_rules(context: MCPContext, arguments: Dict[str, Any], db: AsyncSession) -> ToolExecutionResult:
    """Generates or writes Kavach scan -> fix -> rescan enforcement rules into IDE config files."""
    project, err = await resolve_authorized_project(context, arguments, db)
    if err:
        return err
    assert project is not None

    ide = str(arguments.get("ide") or "cursor").strip().lower()
    dry_run = bool(arguments.get("dry_run", False))
    rel_target = _IDE_RULE_TEMPLATES.get(ide, ".cursor/rules/kavach-security.mdc")

    ws_dir, _, _, _ = await _resolve_project_workspace_dir(project, context.identity.agent_id, arguments, db)
    written_path: Optional[str] = None
    if not dry_run and ws_dir and os.path.isdir(ws_dir):
        abs_target = os.path.join(ws_dir, rel_target)
        os.makedirs(os.path.dirname(abs_target), exist_ok=True)
        existing = ""
        if os.path.isfile(abs_target):
            with open(abs_target, "r", encoding="utf-8", errors="ignore") as f:
                existing = f.read()
        if "Kavach Mandatory AI Coding Security Workflow" not in existing:
            new_body = (existing.rstrip() + "\n\n" + _KAVACH_IDE_RULE_CONTENT).lstrip()
            with open(abs_target, "w", encoding="utf-8") as f:
                f.write(new_body)
        written_path = abs_target

    return ToolExecutionResult(
        status="SUCCESS",
        data={
            "ide": ide,
            "target_file": rel_target,
            "written_path": written_path,
            "dry_run": dry_run or written_path is None,
            "rules_content": _KAVACH_IDE_RULE_CONTENT,
        },
        message=f"Generated Kavach AI-coding scan->fix->rescan rule for {ide} ({rel_target}).",
    )


async def execute_pr_security_gate(context: MCPContext, arguments: Dict[str, Any], db: AsyncSession) -> ToolExecutionResult:
    """Runs deterministic PR / pre-commit gate comparing new diff findings against security gate thresholds."""
    project, err = await resolve_authorized_project(context, arguments, db)
    if err:
        return err
    assert project is not None

    mode = str(arguments.get("mode") or "branch_diff").strip().lower()
    rev = await execute_review_git_changes(
        context,
        {
            "project_id": str(project.id),
            "mode": mode,
            "base_branch": arguments.get("base_branch") or project.default_branch or "main",
            "workspace_path": arguments.get("workspace_path"),
            "scanners": arguments.get("scanners"),
        },
        db,
    )
    if rev.status != "SUCCESS":
        return rev

    gate_cfg = (
        await db.execute(
            select(CodeSecurityConfig).where(
                CodeSecurityConfig.project_id == project.id,
                CodeSecurityConfig.category == "security_gates",
            ).limit(1)
        )
    ).scalar_one_or_none()
    fail_threshold = gate_cfg.fail_ci_threshold if gate_cfg else "CRITICAL_AND_HIGH"

    new_findings = list((rev.data or {}).get("new_findings") or [])
    blocking = [
        f for f in new_findings
        if (str(f.get("severity") or "").upper() == "CRITICAL")
        or (fail_threshold != "CRITICAL_ONLY" and str(f.get("severity") or "").upper() == "HIGH")
    ]
    verdict = "BLOCK" if blocking else ("WARN" if new_findings else "PASS")
    return ToolExecutionResult(
        status="SUCCESS",
        data={
            "verdict": verdict,
            "fail_threshold": fail_threshold,
            "blocking_new_findings_count": len(blocking),
            "new_findings_count": len(new_findings),
            "pre_existing_findings_count": (rev.data or {}).get("pre_existing_findings_count", 0),
            "blocking_findings": blocking,
            "review_id": (rev.data or {}).get("review_id"),
        },
        message=f"PR Security Gate verdict: {verdict} ({len(blocking)} blocking new finding(s), threshold={fail_threshold}).",
    )


# ---------------------------------------------------------------------------
# P2: MCP Login / Re-auth, Permissions Dashboard, Quotas, SLA & Analytics
# ---------------------------------------------------------------------------

async def execute_mcp_login_status(context: MCPContext, arguments: Dict[str, Any], db: AsyncSession) -> ToolExecutionResult:
    """Returns MCP identity, active scopes, and OAuth force-reauthentication URL (Aikido `aikido_login` parity)."""
    user = await db.get(User, context.identity.agent_id)
    base_url = str(context.metadata.get("base_url") or get_settings().frontend_url or "http://localhost:3002").rstrip("/")
    fe_url = (get_settings().frontend_url or base_url).rstrip("/")
    force_reauth = bool(arguments.get("force_reauth", False))
    return ToolExecutionResult(
        status="SUCCESS",
        data={
            "authenticated": user is not None,
            "user": {"id": str(user.id), "email": user.email, "name": user.name} if user else None,
            "client_id": context.metadata.get("client_id") or context.client_name,
            "granted_scopes": context.metadata.get("scopes", []),
            "reauth_required": force_reauth or user is None,
            "oauth_login_url": f"{fe_url}/integrations?mcp_reauth=true",
            "mcp_settings_url": f"{fe_url}/settings/mcp",
        },
        message=(
            f"Authenticated as {user.email}; open {fe_url}/integrations?mcp_reauth=true if re-authentication is needed."
            if user
            else "Not authenticated; complete OAuth sign-in."
        ),
    )


async def execute_mcp_enterprise_manage(context: MCPContext, arguments: Dict[str, Any], db: AsyncSession) -> ToolExecutionResult:
    """
    P2 Enterprise MCP Management:
    action = permissions_dashboard | set_product_permission | get_quotas | set_tool_quota |
             sla_get_policy | sla_set_policy | usage_analytics | execution_history
    """
    user = await db.get(User, context.identity.agent_id)
    if not user:
        return ToolExecutionResult(status="DENIED", message="Authenticated user not found.", error_code="MCP_AUTH_FAILED")

    scoped_org_id = _extract_token_uuid(context.metadata, "org_id")
    org_map, _, role_map = await get_user_org_and_workspace_scope(user, db, scoped_org_id=scoped_org_id)
    org = next(iter(org_map.values()), None)
    caller_role = role_map.get(org.id, "OWNER").upper() if org else "OWNER"
    action = str(arguments.get("action") or "permissions_dashboard").strip().lower()

    if action == "permissions_dashboard":
        from app.mcp.tools.catalog import KAVACH_PRODUCTS
        from app.api.v1.mcp import TOOL_REQUIRED_SCOPES
        prod_perms = dict((org.metadata_json or {}).get("mcp_product_permissions") or {}) if org else {}
        return ToolExecutionResult(
            status="SUCCESS",
            data={
                "caller_role": caller_role,
                "granted_scopes": context.metadata.get("scopes", []),
                "product_permissions": {
                    p["key"]: prod_perms.get(p["key"], {"enabled_roles": ["OWNER", "ADMIN", "DEVELOPER", "SECURITY_ANALYST"]})
                    for p in KAVACH_PRODUCTS
                },
                "registered_tool_scopes_count": len(TOOL_REQUIRED_SCOPES),
            },
            message=f"Loaded MCP permissions dashboard for role '{caller_role}'.",
        )

    if action == "set_product_permission":
        if not org:
            return ToolExecutionResult(status="NOT_FOUND", message="No organization found.", error_code="MCP_NOT_FOUND")
        pkey = str(arguments.get("product") or "").strip().lower()
        roles = arguments.get("enabled_roles") or ["OWNER", "ADMIN"]
        meta = dict(org.metadata_json or {})
        pp = dict(meta.get("mcp_product_permissions") or {})
        pp[pkey] = {"enabled_roles": [str(r).upper() for r in roles], "updated_by": user.email}
        meta["mcp_product_permissions"] = pp
        org.metadata_json = meta
        await db.commit()
        return ToolExecutionResult(status="SUCCESS", data={"product": pkey, **pp[pkey]}, message=f"Updated product-level MCP permissions for '{pkey}'.")

    if action == "get_quotas":
        qp = (await db.execute(select(QuotaPolicy).where(QuotaPolicy.category == "mcp_tools").limit(1))).scalar_one_or_none()
        calls_today = int(
            (
                await db.execute(
                    select(func.count(MCPRuntimeEvent.id)).where(
                        MCPRuntimeEvent.user_id == user.id,
                        MCPRuntimeEvent.created_at >= datetime.now(timezone.utc) - timedelta(days=1),
                    )
                )
            ).scalar()
            or 0
        )
        rules = dict(qp.rules_json) if qp else {"daily_tool_calls_limit": 5000, "per_minute_limit": 120}
        return ToolExecutionResult(
            status="SUCCESS",
            data={"quotas": rules, "calls_last_24h": calls_today},
            message=f"MCP tool calls in last 24h: {calls_today} / {rules.get('daily_tool_calls_limit', 5000)}.",
        )

    if action == "set_tool_quota":
        daily = max(10, int(arguments.get("daily_limit") or 5000))
        per_min = max(1, int(arguments.get("per_minute_limit") or 120))
        qp = (await db.execute(select(QuotaPolicy).where(QuotaPolicy.category == "mcp_tools").limit(1))).scalar_one_or_none()
        if not qp:
            qp = QuotaPolicy(id=uuid.uuid4(), category="mcp_tools", rules_json={"daily_tool_calls_limit": daily, "per_minute_limit": per_min}, updated_by=user.email)
            db.add(qp)
        else:
            qp.rules_json = {"daily_tool_calls_limit": daily, "per_minute_limit": per_min}
            qp.updated_by = user.email
        await db.commit()
        return ToolExecutionResult(status="SUCCESS", data=qp.to_dict(), message=f"Updated MCP tool execution quota (daily={daily}, per_minute={per_min}).")

    if action == "sla_get_policy":
        sla_map = dict((org.metadata_json or {}).get("sla_policy") or DEFAULT_SLA_DAYS) if org else dict(DEFAULT_SLA_DAYS)
        return ToolExecutionResult(status="SUCCESS", data={"sla_days_by_severity": sla_map}, message="Retrieved SLA policy thresholds.")

    if action == "sla_set_policy":
        if not org:
            return ToolExecutionResult(status="NOT_FOUND", message="No organization found.", error_code="MCP_NOT_FOUND")
        meta = dict(org.metadata_json or {})
        sla = dict(meta.get("sla_policy") or DEFAULT_SLA_DAYS)
        override_map = arguments.get("sla_policy") if isinstance(arguments.get("sla_policy"), dict) else {}
        for sev in ("CRITICAL", "HIGH", "MEDIUM", "LOW", "INFORMATIONAL"):
            val = override_map.get(sev) if sev in override_map else (override_map.get(sev.lower()) if sev.lower() in override_map else (arguments.get(sev.lower()) or arguments.get(sev)))
            if val is not None:
                sla[sev] = max(1, int(val))
        meta["sla_policy"] = sla
        org.metadata_json = meta
        await db.commit()
        return ToolExecutionResult(status="SUCCESS", data={"sla_days_by_severity": sla}, message=f"Updated SLA policy: {sla}.")

    if action in {"usage_analytics", "execution_history"}:
        rows = (await db.execute(select(MCPRuntimeEvent).where(MCPRuntimeEvent.user_id == user.id).order_by(desc(MCPRuntimeEvent.created_at)).limit(100))).scalars().all()
        if action == "execution_history":
            return ToolExecutionResult(
                status="SUCCESS",
                data={
                    "events_count": len(rows),
                    "events": [
                        {
                            "tool": r.tool_name,
                            "decision": r.decision,
                            "status": r.status,
                            "latency_ms": r.latency_ms,
                            "created_at": r.created_at.isoformat() if r.created_at else None,
                        }
                        for r in rows[:40]
                    ],
                },
                message=f"Retrieved {len(rows)} MCP execution history record(s).",
            )
        by_decision: Dict[str, int] = {}
        by_tool: Dict[str, int] = {}
        for r in rows:
            by_decision[r.decision] = by_decision.get(r.decision, 0) + 1
            by_tool[r.tool_name] = by_tool.get(r.tool_name, 0) + 1
        avg_lat = round(sum(float(r.latency_ms or 0) for r in rows) / max(1, len(rows)), 2)
        return ToolExecutionResult(
            status="SUCCESS",
            data={
                "total_calls_sampled": len(rows),
                "avg_latency_ms": avg_lat,
                "decisions_breakdown": by_decision,
                "top_tools": sorted(by_tool.items(), key=lambda x: x[1], reverse=True)[:10],
            },
            message=f"Computed live MCP analytics over {len(rows)} execution(s) (avg latency {avg_lat}ms).",
        )

    return ToolExecutionResult(status="INVALID_INPUT", message=f"Unknown mcp_enterprise_manage action '{action}'.", error_code="MCP_INVALID_INPUT")
