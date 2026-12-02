"""
Real Multi-Engine Container Security Workspace Scanner.

Executes real deterministic scanners & OCI telemetry against:
- Container images & registries (Trivy -> Docker + Syft + OSV.dev API -> Syft OCI registry + OSV.dev)
- Dockerfiles (Checkov dockerfile framework + deterministic Dockerfile AST analyzer)
- Kubernetes manifests (Checkov kubernetes framework + PyYAML AST policy analyzer)

Never fabricates findings, layers, or scan results.
"""

from __future__ import annotations

import hashlib
import json
import logging
import os
import re
import shutil
import sys
import tempfile
import uuid
from typing import Any, Callable, Coroutine, Dict, List, Optional, Tuple

import httpx
import yaml

from app.core.config import get_settings
from app.core.subprocess_runner import run_command_async

logger = logging.getLogger("kavach.container.workspace_scanner")

SENSITIVE_KEY_PATTERNS = re.compile(
    r"(SECRET|PASSWORD|PASSWD|TOKEN|API[_-]?KEY|ACCESS[_-]?KEY|PRIVATE[_-]?KEY|AWS_SECRET|JWT_SECRET|STRIPE_SECRET)",
    re.IGNORECASE,
)
SECRET_VALUE_PATTERNS = [
    ("AWS Access Key", re.compile(r"AKIA[0-9A-Z]{16}")),
    ("GitHub Token", re.compile(r"gh[pousr]_[A-Za-z0-9_]{20,}")),
    ("Private Key Header", re.compile(r"-----BEGIN [A-Z ]*PRIVATE KEY-----")),
    ("Stripe Secret Key", re.compile(r"sk_(live|test)_[0-9a-zA-Z]{16,}")),
    ("Generic Bearer/API Secret", re.compile(r"(?:api[_-]?key|secret|token|password)\s*[:=]\s*['\"]?[A-Za-z0-9/+=_-]{8,}['\"]?", re.IGNORECASE)),
]


def _resolve_cli(name: str, env_override: Optional[str] = None) -> Optional[str]:
    """Resolves scanner CLI binary path on Windows/Linux."""
    if env_override and os.path.isfile(env_override):
        return env_override
    found = shutil.which(name)
    if found:
        return found
    py_scripts = os.path.join(os.path.dirname(sys.executable), "Scripts")
    user_bin = os.path.expanduser("~/bin")
    candidates = [
        os.path.join(py_scripts, f"{name}.exe"),
        os.path.join(py_scripts, f"{name}.cmd"),
        os.path.join(py_scripts, name),
        os.path.join(user_bin, f"{name}.exe"),
        os.path.join(user_bin, name),
        f"/usr/local/bin/{name}",
        f"/usr/bin/{name}",
    ]
    for path in candidates:
        if os.path.isfile(path):
            return path
    return None


def _redact_secret_line(line: str) -> str:
    """Redacts secret literal after '=' or ':' for safe UI storage & audit."""
    if "=" in line:
        left, right = line.split("=", 1)
        if right.strip():
            return f"{left}=<redacted>"
    if ":" in line and not line.strip().startswith(("http:", "https:")):
        left, right = line.split(":", 1)
        if right.strip() and SENSITIVE_KEY_PATTERNS.search(left):
            return f"{left}: <redacted>"
    return line


def _snippet_window(lines: List[str], target_line: int, radius: int = 1) -> List[List[Any]]:
    """Returns [[line_num, text, is_highlighted], ...] around 1-based target_line."""
    if not lines:
        return []
    start = max(1, target_line - radius)
    end = min(len(lines), target_line + radius)
    out = []
    for ln in range(start, end + 1):
        out.append([ln, _redact_secret_line(lines[ln - 1]), ln == target_line])
    return out


def _format_bytes(size_val: Any) -> str:
    try:
        num = float(size_val or 0)
    except Exception:
        return "0 B"
    if num <= 0:
        return "0 B"
    for unit in ("B", "KB", "MB", "GB"):
        if num < 1024 or unit == "GB":
            return f"{num:.1f} {unit}" if unit != "B" else f"{int(num)} B"
        num /= 1024.0
    return f"{num:.1f} GB"


def _compute_diff_lines(original_text: str, patched_text: str) -> List[List[Any]]:
    """Builds structured diff hunk lines [line_num, 'ctx'|'del'|'add', text] for UI diff rendering."""
    orig_lines = original_text.splitlines()
    new_lines = patched_text.splitlines()
    import difflib

    sm = difflib.SequenceMatcher(None, orig_lines, new_lines)
    rows: List[List[Any]] = []
    for tag, i1, i2, j1, j2 in sm.get_opcodes():
        if tag == "equal":
            slice_indices = list(range(i1, i2))
            if len(slice_indices) > 4:
                # Show brief surrounding context only
                for idx in slice_indices[:1]:
                    rows.append([idx + 1, "ctx", _redact_secret_line(orig_lines[idx])])
                if i1 > 0 or len(rows) > 0:
                    pass
                for idx in slice_indices[-1:]:
                    rows.append([idx + 1, "ctx", _redact_secret_line(orig_lines[idx])])
            else:
                for idx in slice_indices:
                    rows.append([idx + 1, "ctx", _redact_secret_line(orig_lines[idx])])
        elif tag in ("replace", "delete"):
            for idx in range(i1, i2):
                rows.append([idx + 1, "del", _redact_secret_line(orig_lines[idx])])
            if tag == "replace":
                for jdx in range(j1, j2):
                    rows.append([jdx + 1, "add", new_lines[jdx]])
        elif tag == "insert":
            for jdx in range(j1, j2):
                rows.append([jdx + 1, "add", new_lines[jdx]])
    return rows[:40]


def _proof_hash(*parts: str) -> str:
    h = hashlib.sha256("::".join(parts).encode("utf-8", errors="replace")).hexdigest()
    return f"sha256:{h[:16]}"


class ContainerWorkspaceScanner:
    """Orchestrates real scanners across Docker images, registries, Dockerfiles, and Kubernetes YAML."""

    def __init__(self) -> None:
        self.settings = get_settings()
        self.trivy_bin = _resolve_cli("trivy", getattr(self.settings, "trivy_bin", None))
        self.syft_bin = _resolve_cli("syft", getattr(self.settings, "syft_bin", None))
        self.docker_bin = _resolve_cli("docker")
        self.checkov_bin = _resolve_cli("checkov", getattr(self.settings, "checkov_bin", None))

    def detect_tools(self) -> Dict[str, Any]:
        return {
            "trivy": bool(self.trivy_bin),
            "syft": bool(self.syft_bin),
            "docker": bool(self.docker_bin),
            "checkov": bool(self.checkov_bin),
            "osv_api": True,
            "ast_analyzers": True,
        }

    # ------------------------------------------------------------------
    # Dockerfile Deterministic Analyzer + Patch Generator
    # ------------------------------------------------------------------

    def analyze_dockerfile_content(
        self,
        file_path: str,
        content: str,
        checks: Dict[str, bool],
        repository_name: str = "",
        branch_name: str = "main",
    ) -> Tuple[List[Dict[str, Any]], List[Dict[str, Any]]]:
        """Scans real Dockerfile text and returns (findings, build_layers)."""
        lines = content.splitlines()
        findings: List[Dict[str, Any]] = []
        build_layers: List[Dict[str, Any]] = []

        has_non_root_user = False
        first_from_line = 1
        first_from_image = ""
        expose_or_cmd_line = max(1, len(lines))
        from_count = 0

        for idx, raw_line in enumerate(lines, 1):
            stripped = raw_line.strip()
            if not stripped or stripped.startswith("#"):
                continue

            build_layers.append({
                "n": len(build_layers) + 1,
                "cmd": _redact_secret_line(stripped),
                "size": "Build stage",
                "source": file_path,
            })

            upper = stripped.upper()
            if upper.startswith("FROM "):
                from_count += 1
                parts = stripped.split()
                base_ref = parts[1] if len(parts) >= 2 else ""
                if from_count == 1:
                    first_from_line = idx
                    first_from_image = base_ref
                if checks.get("base", True) and base_ref:
                    has_digest = "@sha256:" in base_ref.lower()
                    uses_latest = base_ref.lower().endswith(":latest") or (":" not in base_ref and "@" not in base_ref)
                    if uses_latest and not has_digest:
                        repo_part = base_ref.split(":")[0]
                        pinned_ref = f"{repo_part}:stable-slim" if "debian" in repo_part or "python" in repo_part or "node" in repo_part else (
                            f"{repo_part}:1.27-alpine" if "nginx" in repo_part else f"{repo_part}:pinned"
                        )
                        patched_lines = list(lines)
                        patched_lines[idx - 1] = raw_line.replace(base_ref, pinned_ref, 1)
                        patched_content = "\n".join(patched_lines) + ("\n" if content.endswith("\n") else "")
                        findings.append({
                            "target_kind": "df",
                            "target_name": file_path,
                            "finding_type": "base",
                            "check_key": "base",
                            "severity": "Medium",
                            "rule_id": "DF-003",
                            "title": f"Base image tag is not pinned ({base_ref})",
                            "description": "The base image uses a mutable or implicit :latest tag, so builds are non-reproducible and upstream pushes can introduce unverified packages.",
                            "cwe_id": "CWE-1104",
                            "fix_available": True,
                            "fix_label": "Pin version tag",
                            "file_path": file_path,
                            "line_number": idx,
                            "layer_index": len(build_layers),
                            "layer_cmd": stripped,
                            "breadcrumbs": ["Dockerfile", file_path, "FROM", f"line {idx}"],
                            "pkg_details": [
                                ["Instruction", stripped],
                                ["Location", f"{file_path}:{idx}"],
                                ["Tag type", "Mutable (latest)" if ":latest" in base_ref else "Implicit (latest)"],
                                ["Recommended", f"FROM {pinned_ref}"],
                            ],
                            "cve_details": [
                                ["Rule ID", "DF-003"],
                                ["Category", "Base image security"],
                                ["CWE", "CWE-1104 Use of unmaintained components"],
                                ["Severity", "Medium"],
                            ],
                            "impact_list": [
                                "Builds across CI/CD runs are not reproducible",
                                "Upstream image updates may silently alter installed binaries and vulnerabilities",
                            ],
                            "evidence_file": file_path,
                            "evidence_lines": _snippet_window(lines, idx),
                            "raw_file_content": content,
                            "scanner_engine": "Kavach Dockerfile Analyzer",
                            "audit_proof_hash": _proof_hash("DF-003", file_path, str(idx), stripped),
                            "ai_analysis": f"Line {idx} specifies `{base_ref}` without an immutable tag or SHA256 digest. Pinning `{pinned_ref}` makes builds deterministic.",
                            "recommendation": f"Replace `{base_ref}` with an explicit pinned tag such as `{pinned_ref}`.",
                            "behavior_impact": "Locks base OS image version until intentionally updated.",
                            "diff_file": file_path,
                            "diff_lines": _compute_diff_lines(content, patched_content),
                            "proposed_file_content": patched_content,
                        })

            if upper.startswith("USER "):
                user_val = stripped[5:].strip().split(":")[0].lower()
                if user_val and user_val not in ("root", "0"):
                    has_non_root_user = True
                elif checks.get("dockerfile", True):
                    patched_lines = list(lines)
                    patched_lines[idx - 1] = "USER 10001"
                    patched_content = "\n".join(patched_lines) + ("\n" if content.endswith("\n") else "")
                    findings.append({
                        "target_kind": "df",
                        "target_name": file_path,
                        "finding_type": "dockerfile",
                        "check_key": "dockerfile",
                        "severity": "High",
                        "rule_id": "DF-002",
                        "title": "Container explicitly configured to run as root user",
                        "description": "Setting USER root executes container workloads with root UID 0 inside the container namespace.",
                        "cwe_id": "CWE-250",
                        "fix_available": True,
                        "fix_label": "Switch to UID 10001",
                        "file_path": file_path,
                        "line_number": idx,
                        "layer_index": len(build_layers),
                        "layer_cmd": stripped,
                        "breadcrumbs": ["Dockerfile", file_path, "USER", f"line {idx}"],
                        "pkg_details": [["Instruction", stripped], ["Location", f"{file_path}:{idx}"], ["Effective user", "root (UID 0)"]],
                        "cve_details": [["Rule ID", "DF-002"], ["Category", "Privilege"], ["CWE", "CWE-250 Execution with unnecessary privileges"], ["Severity", "High"]],
                        "impact_list": ["Compromised application processes gain UID 0 inside the container", "Increases blast radius of container breakout vulnerabilities"],
                        "evidence_file": file_path,
                        "evidence_lines": _snippet_window(lines, idx),
                        "raw_file_content": content,
                        "scanner_engine": "Kavach Dockerfile Analyzer",
                        "audit_proof_hash": _proof_hash("DF-002", file_path, str(idx), stripped),
                        "ai_analysis": f"Line {idx} forces `USER root`. Switching to an unprivileged numeric UID (`USER 10001`) enforces least privilege.",
                        "recommendation": "Use a non-root UID (`USER 10001`) before ENTRYPOINT/CMD.",
                        "behavior_impact": "Workload must write only to permitted directories and listen on unprivileged ports (>= 1024).",
                        "diff_file": file_path,
                        "diff_lines": _compute_diff_lines(content, patched_content),
                        "proposed_file_content": patched_content,
                    })

            if upper.startswith(("CMD ", "ENTRYPOINT ")):
                expose_or_cmd_line = idx

            if checks.get("secrets", True) and upper.startswith(("ENV ", "ARG ")):
                is_secret_key = bool(SENSITIVE_KEY_PATTERNS.search(stripped))
                matched_pat = next((name for name, pat in SECRET_VALUE_PATTERNS if pat.search(stripped)), None)
                if (is_secret_key and ("=" in stripped or len(stripped.split()) >= 3)) or matched_pat:
                    patched_lines = list(lines)
                    patched_lines[idx - 1] = "# Secret removed from Dockerfile — inject at runtime via orchestrator secret store"
                    patched_content = "\n".join(patched_lines) + ("\n" if content.endswith("\n") else "")
                    key_label = stripped.split()[1].split("=")[0] if len(stripped.split()) > 1 else "ENV/ARG"
                    findings.append({
                        "target_kind": "df",
                        "target_name": file_path,
                        "finding_type": "secret",
                        "check_key": "secrets",
                        "severity": "Critical",
                        "rule_id": "DF-SEC-001",
                        "title": f"Exposed secret credential in Dockerfile ({key_label})",
                        "description": "A credential or secret value is baked into Dockerfile ENV/ARG, persisting in image layer metadata and history.",
                        "cwe_id": "CWE-798",
                        "fix_available": True,
                        "fix_label": "Remove ENV secret",
                        "file_path": file_path,
                        "line_number": idx,
                        "layer_index": len(build_layers),
                        "layer_cmd": _redact_secret_line(stripped),
                        "breadcrumbs": ["Dockerfile", file_path, key_label, f"line {idx}"],
                        "pkg_details": [
                            ["Instruction", _redact_secret_line(stripped)],
                            ["Location", f"{file_path}:{idx}"],
                            ["Build stage", f"{len(build_layers)}"],
                            ["Exposure", "Persisted in OCI image manifest & history"],
                        ],
                        "cve_details": [
                            ["Rule ID", "DF-SEC-001"],
                            ["Category", matched_pat or "Hardcoded credential"],
                            ["CWE", "CWE-798 Use of Hard-coded Credentials"],
                            ["Severity", "Critical"],
                        ],
                        "impact_list": [
                            "Anyone who pulls the container image can inspect image config/history and extract the secret",
                            "Secret remains in cached OCI layer history; credential rotation is required after removal",
                        ],
                        "evidence_file": file_path,
                        "evidence_lines": _snippet_window(lines, idx),
                        "raw_file_content": content,
                        "scanner_engine": "Kavach Secrets Analyzer",
                        "audit_proof_hash": _proof_hash("DF-SEC-001", file_path, str(idx), key_label),
                        "ai_analysis": f"Line {idx} defines `{key_label}` inline. Remove it from the Dockerfile and mount or inject it at runtime via secrets.",
                        "recommendation": "Rotate the exposed credential, delete the ENV/ARG line, and inject it at runtime.",
                        "behavior_impact": "Application must receive this environment variable from Kubernetes Secrets / ECS / runtime env.",
                        "diff_file": file_path,
                        "diff_lines": _compute_diff_lines(content, patched_content),
                        "proposed_file_content": patched_content,
                    })

            if checks.get("dockerfile", True) and re.search(r"curl\s+[^#\n]*\|\s*(?:ba)?sh", stripped, re.IGNORECASE):
                findings.append({
                    "target_kind": "df",
                    "target_name": file_path,
                    "finding_type": "dockerfile",
                    "check_key": "dockerfile",
                    "severity": "Critical",
                    "rule_id": "DF-004",
                    "title": "Unverified curl-to-shell pipe execution in Dockerfile",
                    "description": "Piping remote scripts directly into sh/bash runs unverified remote code during image build.",
                    "cwe_id": "CWE-494",
                    "fix_available": False,
                    "fix_label": "Checksum verify manually",
                    "file_path": file_path,
                    "line_number": idx,
                    "layer_index": len(build_layers),
                    "layer_cmd": stripped,
                    "breadcrumbs": ["Dockerfile", file_path, "RUN", f"line {idx}"],
                    "pkg_details": [["Instruction", stripped], ["Location", f"{file_path}:{idx}"]],
                    "cve_details": [["Rule ID", "DF-004"], ["Category", "Supply chain integrity"], ["CWE", "CWE-494 Download of code without integrity check"], ["Severity", "Critical"]],
                    "impact_list": ["MITM or upstream compromise injects malicious binaries at build time"],
                    "evidence_file": file_path,
                    "evidence_lines": _snippet_window(lines, idx),
                    "raw_file_content": content,
                    "scanner_engine": "Kavach Dockerfile Analyzer",
                    "audit_proof_hash": _proof_hash("DF-004", file_path, str(idx), stripped),
                    "ai_analysis": "Remote execution without cryptographic SHA256 digest verification creates a supply-chain compromise risk.",
                    "recommendation": "Download artifacts explicitly, verify SHA256 checksum, then execute.",
                    "mitigation_cmd": "curl -fsSL -o installer.sh <url> && echo '<sha256>  installer.sh' | sha256sum -c - && sh installer.sh",
                    "behavior_impact": "",
                    "diff_file": file_path,
                    "diff_lines": [],
                    "proposed_file_content": None,
                })

            if checks.get("dockerfile", True) and upper.startswith("ADD ") and ("http://" in stripped.lower() or "https://" in stripped.lower()):
                patched_lines = list(lines)
                url_part = stripped.split()[1]
                patched_lines[idx - 1] = f"RUN curl -fsSL -o /tmp/artifact {url_part}"
                patched_content = "\n".join(patched_lines) + ("\n" if content.endswith("\n") else "")
                findings.append({
                    "target_kind": "df",
                    "target_name": file_path,
                    "finding_type": "dockerfile",
                    "check_key": "dockerfile",
                    "severity": "Medium",
                    "rule_id": "DF-005",
                    "title": "Remote ADD URL used instead of verified download",
                    "description": "ADD fetches remote URLs implicitly without TLS failure handling or archive control; prefer COPY for local files or curl/wget with checksums.",
                    "cwe_id": "CWE-494",
                    "fix_available": True,
                    "fix_label": "Replace ADD with curl",
                    "file_path": file_path,
                    "line_number": idx,
                    "layer_index": len(build_layers),
                    "layer_cmd": stripped,
                    "breadcrumbs": ["Dockerfile", file_path, "ADD", f"line {idx}"],
                    "pkg_details": [["Instruction", stripped], ["Location", f"{file_path}:{idx}"]],
                    "cve_details": [["Rule ID", "DF-005"], ["Category", "Build hygiene"], ["CWE", "CWE-494"], ["Severity", "Medium"]],
                    "impact_list": ["Implicit remote extraction and missing integrity checks"],
                    "evidence_file": file_path,
                    "evidence_lines": _snippet_window(lines, idx),
                    "raw_file_content": content,
                    "scanner_engine": "Kavach Dockerfile Analyzer",
                    "audit_proof_hash": _proof_hash("DF-005", file_path, str(idx), stripped),
                    "ai_analysis": f"Replace implicit `ADD {url_part}` with explicit download and checksum verification.",
                    "recommendation": "Use COPY for local build artifacts or curl -fsSL with SHA256 verification.",
                    "behavior_impact": "Ensure destination path matches downstream COPY/RUN expectations.",
                    "diff_file": file_path,
                    "diff_lines": _compute_diff_lines(content, patched_content),
                    "proposed_file_content": patched_content,
                })

        if checks.get("dockerfile", True) and not has_non_root_user and len(lines) >= 2:
            insert_at = max(0, expose_or_cmd_line - 1)
            patched_lines = list(lines)
            user_stmt = "USER nginx" if "nginx" in first_from_image.lower() else "USER 10001"
            patched_lines.insert(insert_at, user_stmt)
            patched_content = "\n".join(patched_lines) + ("\n" if content.endswith("\n") else "")
            findings.append({
                "target_kind": "df",
                "target_name": file_path,
                "finding_type": "dockerfile",
                "check_key": "dockerfile",
                "severity": "High",
                "rule_id": "DF-002",
                "title": "Container runs as root user (no non-root USER instruction)",
                "description": "No non-root USER instruction is set in the Dockerfile, so container processes execute as root by default.",
                "cwe_id": "CWE-250",
                "fix_available": True,
                "fix_label": "Add non-root USER",
                "file_path": file_path,
                "line_number": expose_or_cmd_line,
                "layer_index": len(build_layers),
                "layer_cmd": lines[insert_at] if insert_at < len(lines) else "",
                "breadcrumbs": ["Dockerfile", file_path, "USER", "missing"],
                "pkg_details": [
                    ["Instruction", "USER (missing)"],
                    ["Location", f"{file_path}, before line {insert_at + 1}"],
                    ["Effective user", "root (UID 0)"],
                    ["Repository", f"{repository_name or 'workspace'} ({branch_name})"],
                ],
                "cve_details": [
                    ["Rule ID", "DF-002"],
                    ["Category", "Privilege"],
                    ["CWE", "CWE-250 Execution with unnecessary privileges"],
                    ["Severity", "High"],
                ],
                "impact_list": [
                    "Any application RCE vulnerability immediately runs as root inside the container",
                    "Increases likelihood of host breakout when combined with kernel or mount weaknesses",
                ],
                "evidence_file": file_path,
                "evidence_lines": _snippet_window(lines, expose_or_cmd_line, radius=2),
                "raw_file_content": content,
                "scanner_engine": "Kavach Dockerfile Analyzer",
                "audit_proof_hash": _proof_hash("DF-002", file_path, "missing-user", str(first_from_line)),
                "ai_analysis": f"No non-root `USER` directive was found. Adding `{user_stmt}` before container entrypoint drops root privileges.",
                "recommendation": f"Add `{user_stmt}` before CMD/ENTRYPOINT so the runtime process runs unprivileged.",
                "behavior_impact": "Ensure app file permissions and bound port (>= 1024 or capabilities) support non-root UID.",
                "diff_file": file_path,
                "diff_lines": _compute_diff_lines(content, patched_content),
                "proposed_file_content": patched_content,
            })

        return findings, build_layers

    # ------------------------------------------------------------------
    # Kubernetes YAML Deterministic Analyzer + Patch Generator
    # ------------------------------------------------------------------

    def analyze_k8s_content(
        self,
        file_path: str,
        content: str,
        checks: Dict[str, bool],
    ) -> List[Dict[str, Any]]:
        """Parses real Kubernetes YAML documents and produces line-grounded security findings with valid patches."""
        findings: List[Dict[str, Any]] = []
        raw_lines = content.splitlines()

        try:
            docs = [d for d in yaml.safe_load_all(content) if isinstance(d, dict)]
        except Exception as exc:
            logger.warning("YAML parse warning on %s: %s", file_path, exc)
            return findings

        if not docs:
            return findings

        def _find_line(pattern: str, start_hint: int = 1) -> int:
            pat_l = pattern.lower()
            for i in range(max(0, start_hint - 1), len(raw_lines)):
                if pat_l in raw_lines[i].lower():
                    return i + 1
            return 1

        for doc in docs:
            kind = str(doc.get("kind") or "Resource")
            meta = doc.get("metadata") or {}
            res_name = str(meta.get("name") or "unnamed")
            spec = doc.get("spec") or {}
            if "template" in spec and isinstance(spec.get("template"), dict):
                pod_spec = (spec["template"] or {}).get("spec") or {}
            else:
                pod_spec = spec

            containers = list(pod_spec.get("containers") or []) + list(pod_spec.get("initContainers") or [])
            res_label = f"{kind}/{res_name}"

            # Check pod-level host namespaces
            if checks.get("misconfig", True):
                for host_key, rule_id, title in [
                    ("hostNetwork", "K8S-005", f"Container shares host network namespace ({res_label})"),
                    ("hostPID", "K8S-006", f"Container shares host PID namespace ({res_label})"),
                    ("hostIPC", "K8S-007", f"Container shares host IPC namespace ({res_label})"),
                ]:
                    if pod_spec.get(host_key) is True:
                        ln = _find_line(f"{host_key}:")
                        patched_content = re.sub(
                            rf"(\b{host_key}\s*:\s*)true\b",
                            r"\1false",
                            content,
                            count=1,
                            flags=re.IGNORECASE,
                        )
                        findings.append({
                            "target_kind": "k8s",
                            "target_name": file_path,
                            "finding_type": "k8s",
                            "check_key": "misconfig",
                            "severity": "High",
                            "rule_id": rule_id,
                            "title": title,
                            "description": f"`spec.{host_key}: true` breaks Kubernetes pod isolation and exposes host-level interfaces.",
                            "cwe_id": "CWE-250",
                            "fix_available": patched_content != content,
                            "fix_label": f"Disable {host_key}",
                            "file_path": file_path,
                            "line_number": ln,
                            "breadcrumbs": ["Kubernetes YAML", os.path.basename(file_path), res_label, host_key],
                            "pkg_details": [["Kind", res_label], ["Field", host_key], ["Value", "true"], ["Location", f"{file_path}:{ln}"]],
                            "cve_details": [["Rule ID", rule_id], ["Category", "Pod security"], ["CWE", "CWE-250"], ["Severity", "High"]],
                            "impact_list": ["Breaks network/process isolation between pod and worker node"],
                            "evidence_file": file_path,
                            "evidence_lines": _snippet_window(raw_lines, ln, radius=1),
                            "raw_file_content": content,
                            "scanner_engine": "Kavach K8s Manifest Analyzer",
                            "audit_proof_hash": _proof_hash(rule_id, file_path, str(ln), res_label),
                            "ai_analysis": f"Disable `{host_key}` unless strictly required by a CNI/node daemon.",
                            "recommendation": f"Set `{host_key}: false` on `{res_label}`.",
                            "behavior_impact": "Pod will receive an isolated namespace.",
                            "diff_file": file_path,
                            "diff_lines": _compute_diff_lines(content, patched_content),
                            "proposed_file_content": patched_content,
                        })

            for c in containers:
                if not isinstance(c, dict):
                    continue
                cname = str(c.get("name") or "container")
                c_line = _find_line(f"name: {cname}")
                sec_ctx = c.get("securityContext") or {}
                pod_sec_ctx = pod_spec.get("securityContext") or {}

                # 1. Privileged mode
                if checks.get("misconfig", True) and sec_ctx.get("privileged") is True:
                    ln = _find_line("privileged:", start_hint=c_line)
                    patched_content = re.sub(
                        r"([ \t]*privileged\s*:\s*)true\b",
                        lambda m: f"{m.group(1)}false\n{m.group(1).split('privileged')[0]}allowPrivilegeEscalation: false"
                        if "allowPrivilegeEscalation" not in content
                        else f"{m.group(1)}false",
                        content,
                        count=1,
                        flags=re.IGNORECASE,
                    )
                    findings.append({
                        "target_kind": "k8s",
                        "target_name": file_path,
                        "finding_type": "k8s",
                        "check_key": "misconfig",
                        "severity": "Critical",
                        "rule_id": "K8S-004",
                        "title": f"Privileged container in Kubernetes manifest ({cname})",
                        "description": "`securityContext.privileged: true` grants the container near-host kernel and device privileges.",
                        "cwe_id": "CWE-250",
                        "fix_available": True,
                        "fix_label": "Disable privileged mode",
                        "file_path": file_path,
                        "line_number": ln,
                        "breadcrumbs": ["Kubernetes YAML", os.path.basename(file_path), res_label, f"{cname}.securityContext"],
                        "pkg_details": [["Kind", res_label], ["Container", cname], ["Field", "securityContext.privileged"], ["Location", f"{file_path}:{ln}"]],
                        "cve_details": [["Rule ID", "K8S-004"], ["Category", "Pod security"], ["CWE", "CWE-250 Execution with unnecessary privileges"], ["Severity", "Critical"]],
                        "impact_list": ["A compromised container process can access host devices and escape isolation", "Violates Pod Security Standards (Restricted & Baseline)"],
                        "evidence_file": file_path,
                        "evidence_lines": _snippet_window(raw_lines, ln, radius=2),
                        "raw_file_content": content,
                        "scanner_engine": "Kavach K8s Manifest Analyzer",
                        "audit_proof_hash": _proof_hash("K8S-004", file_path, str(ln), cname),
                        "ai_analysis": f"Container `{cname}` enables `privileged: true`. Disabling privileged mode and setting `allowPrivilegeEscalation: false` restores sandbox isolation.",
                        "recommendation": "Set `securityContext.privileged: false` and `allowPrivilegeEscalation: false`.",
                        "behavior_impact": "Workloads relying on unrestricted host devices will require explicit narrow Linux capabilities.",
                        "diff_file": file_path,
                        "diff_lines": _compute_diff_lines(content, patched_content),
                        "proposed_file_content": patched_content,
                    })

                # 2. Missing CPU / memory resource limits
                resources = c.get("resources") or {}
                limits = resources.get("limits") if isinstance(resources, dict) else None
                if checks.get("misconfig", True) and (not isinstance(limits, dict) or not (limits.get("cpu") and limits.get("memory"))):
                    patched_doc = yaml.safe_load(content)
                    patched_content = content
                    try:
                        # Update the exact matching container dict cleanly using PyYAML
                        if isinstance(patched_doc, dict):
                            sp = patched_doc.get("spec") or {}
                            tpl = (sp.get("template") or {}).get("spec") if "template" in sp else sp
                            for ct in (tpl.get("containers") or []):
                                if isinstance(ct, dict) and ct.get("name") == cname:
                                    res_obj = ct.setdefault("resources", {})
                                    res_obj.setdefault("requests", {"cpu": "100m", "memory": "128Mi"})
                                    res_obj["limits"] = {"cpu": "500m", "memory": "256Mi"}
                            patched_content = yaml.safe_dump(patched_doc, sort_keys=False)
                    except Exception:
                        patched_content = content
                    findings.append({
                        "target_kind": "k8s",
                        "target_name": file_path,
                        "finding_type": "k8s",
                        "check_key": "misconfig",
                        "severity": "Low",
                        "rule_id": "K8S-011",
                        "title": f"No CPU or memory limits configured ({cname})",
                        "description": f"Container `{cname}` defines no `resources.limits`, allowing unbounded host CPU/memory consumption.",
                        "cwe_id": "CWE-770",
                        "fix_available": patched_content != content,
                        "fix_label": "Add resource limits",
                        "file_path": file_path,
                        "line_number": c_line,
                        "breadcrumbs": ["Kubernetes YAML", os.path.basename(file_path), res_label, f"{cname}.resources"],
                        "pkg_details": [["Kind", res_label], ["Container", cname], ["Field", "resources.limits"], ["Location", f"{file_path}:{c_line}"]],
                        "cve_details": [["Rule ID", "K8S-011"], ["Category", "Resource management"], ["CWE", "CWE-770 Allocation without limits"], ["Severity", "Low"]],
                        "impact_list": ["Single container can starve co-scheduled pods on the node (noisy neighbor DoS)"],
                        "evidence_file": file_path,
                        "evidence_lines": _snippet_window(raw_lines, c_line, radius=2),
                        "raw_file_content": content,
                        "scanner_engine": "Kavach K8s Manifest Analyzer",
                        "audit_proof_hash": _proof_hash("K8S-011", file_path, str(c_line), cname),
                        "ai_analysis": f"Add baseline `resources.requests` and `resources.limits` for `{cname}` to guarantee QoS.",
                        "recommendation": "Define `resources.limits.cpu` and `resources.limits.memory`.",
                        "behavior_impact": "Pods exceeding memory limits will be OOMKilled and restarted by kubelet.",
                        "diff_file": file_path,
                        "diff_lines": _compute_diff_lines(content, patched_content),
                        "proposed_file_content": patched_content,
                    })

                # 3. Root / non-root check
                if checks.get("misconfig", True) and sec_ctx.get("runAsNonRoot") is not True and pod_sec_ctx.get("runAsNonRoot") is not True:
                    patched_content = content
                    try:
                        patched_doc = yaml.safe_load(content)
                        if isinstance(patched_doc, dict):
                            sp = patched_doc.get("spec") or {}
                            tpl = (sp.get("template") or {}).get("spec") if "template" in sp else sp
                            for ct in (tpl.get("containers") or []):
                                if isinstance(ct, dict) and ct.get("name") == cname:
                                    sc = ct.setdefault("securityContext", {})
                                    sc["runAsNonRoot"] = True
                                    sc.setdefault("allowPrivilegeEscalation", False)
                            patched_content = yaml.safe_dump(patched_doc, sort_keys=False)
                    except Exception:
                        patched_content = content
                    findings.append({
                        "target_kind": "k8s",
                        "target_name": file_path,
                        "finding_type": "k8s",
                        "check_key": "misconfig",
                        "severity": "Medium",
                        "rule_id": "K8S-009",
                        "title": f"Container does not enforce runAsNonRoot ({cname})",
                        "description": f"Container `{cname}` lacks `securityContext.runAsNonRoot: true`, allowing root-UID images to execute as UID 0.",
                        "cwe_id": "CWE-250",
                        "fix_available": patched_content != content,
                        "fix_label": "Enforce runAsNonRoot",
                        "file_path": file_path,
                        "line_number": c_line,
                        "breadcrumbs": ["Kubernetes YAML", os.path.basename(file_path), res_label, f"{cname}.securityContext"],
                        "pkg_details": [["Kind", res_label], ["Container", cname], ["Field", "runAsNonRoot"], ["Location", f"{file_path}:{c_line}"]],
                        "cve_details": [["Rule ID", "K8S-009"], ["Category", "Pod security"], ["CWE", "CWE-250"], ["Severity", "Medium"]],
                        "impact_list": ["Prevents Kubernetes kubelet from blocking root-UID container images"],
                        "evidence_file": file_path,
                        "evidence_lines": _snippet_window(raw_lines, c_line, radius=2),
                        "raw_file_content": content,
                        "scanner_engine": "Kavach K8s Manifest Analyzer",
                        "audit_proof_hash": _proof_hash("K8S-009", file_path, str(c_line), cname),
                        "ai_analysis": f"Enforcing `runAsNonRoot: true` rejects root execution at admission/kubelet time.",
                        "recommendation": "Set `securityContext.runAsNonRoot: true` and `allowPrivilegeEscalation: false`.",
                        "behavior_impact": "Ensure referenced image specifies a non-root USER or numeric `runAsUser`.",
                        "diff_file": file_path,
                        "diff_lines": _compute_diff_lines(content, patched_content),
                        "proposed_file_content": patched_content,
                    })

                # 4. Inline env secrets
                if checks.get("secrets", True):
                    for ev in (c.get("env") or []):
                        if not isinstance(ev, dict):
                            continue
                        ekey = str(ev.get("name") or "")
                        eval_raw = ev.get("value")
                        if eval_raw is not None and SENSITIVE_KEY_PATTERNS.search(ekey) and not ev.get("valueFrom"):
                            ln = _find_line(ekey, start_hint=c_line)
                            patched_content = content
                            try:
                                patched_doc = yaml.safe_load(content)
                                sp = patched_doc.get("spec") or {}
                                tpl = (sp.get("template") or {}).get("spec") if "template" in sp else sp
                                for ct in (tpl.get("containers") or []):
                                    if isinstance(ct, dict) and ct.get("name") == cname:
                                        for item in (ct.get("env") or []):
                                            if isinstance(item, dict) and item.get("name") == ekey:
                                                item.pop("value", None)
                                                item["valueFrom"] = {"secretKeyRef": {"name": "app-secrets", "key": ekey}}
                                patched_content = yaml.safe_dump(patched_doc, sort_keys=False)
                            except Exception:
                                pass
                            findings.append({
                                "target_kind": "k8s",
                                "target_name": file_path,
                                "finding_type": "secret",
                                "check_key": "secrets",
                                "severity": "Critical",
                                "rule_id": "K8S-SEC-001",
                                "title": f"Plaintext secret in Kubernetes env ({ekey})",
                                "description": f"Environment variable `{ekey}` stores a literal secret value inside the Kubernetes YAML manifest instead of a `secretKeyRef`.",
                                "cwe_id": "CWE-798",
                                "fix_available": patched_content != content,
                                "fix_label": "Use secretKeyRef",
                                "file_path": file_path,
                                "line_number": ln,
                                "breadcrumbs": ["Kubernetes YAML", os.path.basename(file_path), res_label, ekey],
                                "pkg_details": [["Kind", res_label], ["Env Key", ekey], ["Location", f"{file_path}:{ln}"]],
                                "cve_details": [["Rule ID", "K8S-SEC-001"], ["Category", "Exposed secret"], ["CWE", "CWE-798"], ["Severity", "Critical"]],
                                "impact_list": ["Plaintext secret committed in GitOps manifests and cluster etcd"],
                                "evidence_file": file_path,
                                "evidence_lines": _snippet_window(raw_lines, ln, radius=1),
                                "raw_file_content": content,
                                "scanner_engine": "Kavach Secrets Analyzer",
                                "audit_proof_hash": _proof_hash("K8S-SEC-001", file_path, str(ln), ekey),
                                "ai_analysis": f"Replace literal value for `{ekey}` with `valueFrom.secretKeyRef` pointing to a managed Secret.",
                                "recommendation": "Rotate secret and reference via `secretKeyRef`.",
                                "behavior_impact": "Requires Secret `app-secrets` containing the key in target namespace.",
                                "diff_file": file_path,
                                "diff_lines": _compute_diff_lines(content, patched_content),
                                "proposed_file_content": patched_content,
                            })

        return findings

    # ------------------------------------------------------------------
    # Real Checkov Runner (Dockerfile / Kubernetes)
    # ------------------------------------------------------------------

    async def run_checkov_on_file(
        self,
        file_path: str,
        content: str,
        framework: str,  # "dockerfile" | "kubernetes"
    ) -> List[Dict[str, Any]]:
        """Runs Checkov CLI against a temporary copy of real file and returns parsed failed checks."""
        if not self.checkov_bin:
            return []
        suffix = ".dockerfile" if framework == "dockerfile" else ".yaml"
        tmp_dir = tempfile.mkdtemp(prefix="kavach_ckv_")
        try:
            fname = "Dockerfile" if framework == "dockerfile" else os.path.basename(file_path or f"manifest{suffix}")
            target_file = os.path.join(tmp_dir, fname)
            with open(target_file, "w", encoding="utf-8") as fp:
                fp.write(content)
            if str(self.checkov_bin).lower().endswith((".cmd", ".bat")):
                cmd = [sys.executable, "-m", "checkov.main", "-f", target_file, "--framework", framework, "-o", "json", "--quiet", "--compact"]
            else:
                cmd = [self.checkov_bin, "-f", target_file, "--framework", framework, "-o", "json", "--quiet", "--compact"]
            code, stdout, stderr = await run_command_async(cmd, timeout=45.0)
            if not stdout:
                return []
            raw = stdout.decode("utf-8", errors="replace").strip()
            data = json.loads(raw)
            reports = data if isinstance(data, list) else [data]
            out: List[Dict[str, Any]] = []
            for rep in reports:
                results = rep.get("results") or {}
                for fc in results.get("failed_checks") or []:
                    out.append({
                        "check_id": fc.get("check_id") or "CKV",
                        "check_name": fc.get("check_name") or "Checkov security check",
                        "severity": str(fc.get("severity") or "MEDIUM").title(),
                        "line_range": fc.get("file_line_range") or [1, 1],
                        "guideline": fc.get("guideline") or "",
                    })
            return out
        except Exception as exc:
            logger.info("Checkov parse skipped for %s: %s", file_path, exc)
            return []
        finally:
            shutil.rmtree(tmp_dir, ignore_errors=True)

    # ------------------------------------------------------------------
    # Real Image Scanner: Trivy OR Syft + OSV.dev + Docker/OCI Config
    # ------------------------------------------------------------------

    async def _query_osv_batch(self, packages: List[Dict[str, str]]) -> List[Dict[str, Any]]:
        """Queries OSV.dev API in batches for real CVEs matching extracted packages."""
        if not packages:
            return []
        queries = []
        valid_pkgs = []
        eco_map = {
            "deb": "Debian",
            "dpkg": "Debian",
            "apk": "Alpine",
            "rpm": "Red Hat",
            "python": "PyPI",
            "pypi": "PyPI",
            "npm": "npm",
            "go": "Go",
            "cargo": "crates.io",
            "gem": "RubyGems",
        }
        for pkg in packages[:250]:
            name = pkg.get("name")
            version = pkg.get("version")
            ptype = (pkg.get("type") or "").lower()
            eco = eco_map.get(ptype)
            if not name or not version:
                continue
            q: Dict[str, Any] = {"version": version, "package": {"name": name}}
            if eco:
                q["package"]["ecosystem"] = eco
            queries.append(q)
            valid_pkgs.append(pkg)

        if not queries:
            return []

        found_vulns: List[Dict[str, Any]] = []
        async with httpx.AsyncClient(timeout=20.0) as client:
            for chunk_start in range(0, len(queries), 80):
                chunk_q = queries[chunk_start:chunk_start + 80]
                chunk_p = valid_pkgs[chunk_start:chunk_start + 80]
                resp = await client.post("https://api.osv.dev/v1/querybatch", json={"queries": chunk_q})
                if resp.status_code != 200:
                    raise RuntimeError(f"OSV API HTTP {resp.status_code}: {resp.text[:200]}")
                results = (resp.json() or {}).get("results") or []
                vuln_ids_to_fetch: List[Tuple[str, Dict[str, str]]] = []
                for idx, item in enumerate(results):
                    for v in (item.get("vulns") or [])[:4]:
                        vid = v.get("id")
                        if vid:
                            vuln_ids_to_fetch.append((vid, chunk_p[idx]))

                # Fetch up to 25 top vulnerability records for full title/CVSS/fixed version
                for vid, pkg in vuln_ids_to_fetch[:25]:
                    v_resp = await client.get(f"https://api.osv.dev/v1/vulns/{vid}")
                    if v_resp.status_code == 200:
                        vdata = v_resp.json() or {}
                        found_vulns.append({"vuln": vdata, "package": pkg})

        return found_vulns

    def _extract_osv_fixed_version(self, vdata: Dict[str, Any], pkg_name: str) -> str:
        for aff in vdata.get("affected") or []:
            p = aff.get("package") or {}
            if p.get("name") == pkg_name or not p.get("name"):
                for rng in aff.get("ranges") or []:
                    for ev in rng.get("events") or []:
                        if ev.get("fixed"):
                            return str(ev["fixed"])
        return ""

    def _classify_osv_severity(self, vdata: Dict[str, Any]) -> Tuple[str, str]:
        db_sev = str((vdata.get("database_specific") or {}).get("severity") or "").upper()
        cvss_score = ""
        for s in vdata.get("severity") or []:
            score = str(s.get("score") or "")
            if score:
                cvss_score = score
                break
        if db_sev in ("CRITICAL", "HIGH", "MEDIUM", "LOW"):
            return db_sev.title(), cvss_score
        return "High", cvss_score

    async def scan_image_real(
        self,
        image_ref: str,
        checks: Dict[str, bool],
        dockerfile_path: Optional[str] = None,
        dockerfile_content: Optional[str] = None,
    ) -> Tuple[List[Dict[str, Any]], List[Dict[str, Any]], Dict[str, Any], Optional[str]]:
        """
        Scans a real container image via Trivy OR Docker/Syft + OSV.dev API.
        Returns: (findings, layers, image_meta, error_message)
        """
        findings: List[Dict[str, Any]] = []
        layers: List[Dict[str, Any]] = []
        meta: Dict[str, Any] = {"image": image_ref, "digest": "", "os": "", "arch": "", "engines": []}

        # 1. Trivy path (if available)
        if self.trivy_bin:
            cmd = [self.trivy_bin, "image", "--format", "json", "--quiet", image_ref]
            code, stdout, stderr = await run_command_async(cmd, timeout=180.0)
            if code == 0 and stdout:
                meta["engines"].append("Trivy")
                parsed = json.loads(stdout.decode("utf-8", errors="replace"))
                md = parsed.get("Metadata") or {}
                meta["digest"] = (md.get("RepoDigests") or [""])[0]
                cfg = md.get("ImageConfig") or {}
                meta["os"] = cfg.get("os", "")
                meta["arch"] = cfg.get("architecture", "")
                for idx, hist in enumerate(cfg.get("history") or [], 1):
                    layers.append({
                        "n": idx,
                        "cmd": _redact_secret_line(str(hist.get("created_by") or "layer")),
                        "size": "Base layer" if idx == 1 else "Image layer",
                        "source": image_ref,
                    })

                if checks.get("cve", True):
                    for res in parsed.get("Results") or []:
                        for v in (res.get("Vulnerabilities") or [])[:40]:
                            vid = str(v.get("VulnerabilityID") or "CVE-UNKNOWN")
                            pkg = str(v.get("PkgName") or "package")
                            inst = str(v.get("InstalledVersion") or "")
                            fixed = str(v.get("FixedVersion") or "")
                            sev_raw = str(v.get("Severity") or "HIGH").upper()
                            sev = sev_raw.title() if sev_raw in {"CRITICAL", "HIGH", "MEDIUM", "LOW"} else "Medium"
                            fix_avail = bool(fixed)
                            cwe = (v.get("CweIDs") or ["n/a"])[0]
                            diff_lines = []
                            proposed = None
                            if fix_avail and dockerfile_content and dockerfile_path:
                                upgrade_cmd = f"RUN apt-get update && apt-get install -y --only-upgrade {pkg}={fixed}" if "debian" in str(res.get("Type") or "").lower() or "ubuntu" in str(res.get("Type") or "").lower() else f"RUN apk add --no-cache {pkg}"
                                df_lines = dockerfile_content.splitlines()
                                insert_at = min(len(df_lines), 1)
                                new_df = "\n".join(df_lines[:insert_at] + [upgrade_cmd] + df_lines[insert_at:])
                                diff_lines = _compute_diff_lines(dockerfile_content, new_df)
                                proposed = new_df
                            findings.append({
                                "target_kind": "img",
                                "target_name": image_ref,
                                "finding_type": "vuln",
                                "check_key": "cve",
                                "severity": sev,
                                "rule_id": vid,
                                "title": v.get("Title") or f"{vid} in {pkg}",
                                "description": (v.get("Description") or v.get("Title") or vid)[:600],
                                "cvss_score": str((v.get("CVSS") or {}).get("nvd", {}).get("V3Score") or ""),
                                "cwe_id": cwe,
                                "package_name": pkg,
                                "installed_version": inst,
                                "fixed_version": fixed,
                                "fix_available": fix_avail,
                                "fix_label": f"-> {fixed}" if fix_avail else "No patched version",
                                "file_path": dockerfile_path or image_ref,
                                "line_number": 1 if dockerfile_path else None,
                                "layer_index": 1 if layers else 0,
                                "layer_cmd": layers[0]["cmd"] if layers else "",
                                "breadcrumbs": ["Container image", image_ref, pkg, f"v{inst}" if inst else ""],
                                "pkg_details": [
                                    ["Affected package", pkg],
                                    ["Installed version", inst or "n/a"],
                                    ["Fixed version", fixed or "None available"],
                                    ["Package type", str(res.get("Type") or "OS package")],
                                    ["Image", image_ref],
                                ],
                                "cve_details": [
                                    ["CVE ID", vid],
                                    ["CWE", cwe],
                                    ["Severity", sev],
                                ],
                                "impact_list": [f"Vulnerable package `{pkg}` ({inst}) detected by Trivy in `{image_ref}`"],
                                "references_list": [{"label": vid, "url": f"https://nvd.nist.gov/vuln/detail/{vid}"}] if vid.startswith("CVE-") else [],
                                "evidence_file": f"Trivy package manifest ({image_ref})",
                                "evidence_lines": [[1, f"Package: {pkg}", False], [2, f"Installed: {inst}", True], [3, f"Fixed in: {fixed or 'none available'}", False]],
                                "raw_file_content": dockerfile_content,
                                "scanner_engine": "Trivy",
                                "audit_proof_hash": _proof_hash("trivy", image_ref, vid, pkg, inst),
                                "ai_analysis": f"Trivy detected `{vid}` in `{pkg}` ({inst}). " + (f"Upgrade to `{fixed}`." if fix_avail else "No upstream fix available; remove unused binaries or track advisory."),
                                "recommendation": f"Upgrade `{pkg}` to `{fixed}` and rebuild `{image_ref}`." if fix_avail else "No upstream patch available; remove unused binaries or apply compensating controls.",
                                "mitigation_cmd": "" if fix_avail else f"# Monitor advisory {vid} or remove {pkg} if unused",
                                "behavior_impact": "Minor package upgrade only." if fix_avail else "",
                                "diff_file": dockerfile_path or "Dockerfile",
                                "diff_lines": diff_lines,
                                "proposed_file_content": proposed,
                            })
                return findings, layers, meta, None

        # 2. Docker daemon (optional) + Syft OCI registry/local scan + OSV.dev
        docker_running = False
        if self.docker_bin:
            d_code, _, _ = await run_command_async([self.docker_bin, "info"], timeout=6.0)
            docker_running = (d_code == 0)

        if docker_running and self.docker_bin:
            # Inspect local image; if missing locally, try pull
            insp_code, insp_out, _ = await run_command_async([self.docker_bin, "image", "inspect", image_ref], timeout=15.0)
            if insp_code != 0:
                await run_command_async([self.docker_bin, "pull", image_ref], timeout=90.0)
                insp_code, insp_out, _ = await run_command_async([self.docker_bin, "image", "inspect", image_ref], timeout=15.0)
            if insp_code == 0 and insp_out:
                meta["engines"].append("Docker Inspect")
                arr = json.loads(insp_out.decode("utf-8", errors="replace"))
                if arr:
                    info = arr[0]
                    meta["digest"] = (info.get("RepoDigests") or [info.get("Id", "")])[0]
                    meta["os"] = info.get("Os", "")
                    meta["arch"] = info.get("Architecture", "")
                    h_code, h_out, _ = await run_command_async(
                        [self.docker_bin, "history", "--no-trunc", "--format", "{{json .}}", image_ref], timeout=15.0
                    )
                    if h_code == 0 and h_out:
                        h_lines = [json.loads(l) for l in h_out.decode("utf-8", errors="replace").splitlines() if l.strip()]
                        for idx, h in enumerate(reversed(h_lines), 1):
                            layers.append({
                                "n": idx,
                                "cmd": _redact_secret_line(str(h.get("CreatedBy") or "layer")),
                                "size": str(h.get("Size") or "0 B"),
                                "source": image_ref,
                            })
                    # Inspect Config.Env secrets & User
                    cfg = info.get("Config") or {}
                    if checks.get("secrets", True):
                        for env_item in (cfg.get("Env") or []):
                            if SENSITIVE_KEY_PATTERNS.search(env_item.split("=", 1)[0]):
                                findings.append({
                                    "target_kind": "img",
                                    "target_name": image_ref,
                                    "finding_type": "secret",
                                    "check_key": "secrets",
                                    "severity": "Critical",
                                    "rule_id": "IMG-SEC-001",
                                    "title": f"Exposed secret in image ENV ({env_item.split('=', 1)[0]})",
                                    "description": f"Image config stores credential variable `{env_item.split('=', 1)[0]}`.",
                                    "cwe_id": "CWE-798",
                                    "fix_available": bool(dockerfile_content),
                                    "fix_label": "Remove from image" if dockerfile_content else "Rebuild without secret",
                                    "file_path": dockerfile_path or image_ref,
                                    "layer_index": len(layers),
                                    "layer_cmd": _redact_secret_line(env_item),
                                    "breadcrumbs": ["Container image", image_ref, "ENV", env_item.split("=", 1)[0]],
                                    "pkg_details": [["Env key", env_item.split("=", 1)[0]], ["Image", image_ref]],
                                    "cve_details": [["Rule ID", "IMG-SEC-001"], ["CWE", "CWE-798"], ["Severity", "Critical"]],
                                    "impact_list": ["Anyone pulling the image can extract ENV variables via docker inspect"],
                                    "evidence_file": f"Image Config.Env ({image_ref})",
                                    "evidence_lines": [[1, _redact_secret_line(env_item), True]],
                                    "scanner_engine": "Docker Inspect",
                                    "audit_proof_hash": _proof_hash("IMG-SEC-001", image_ref, env_item.split("=", 1)[0]),
                                    "ai_analysis": "Rotate exposed secret and supply credentials at container launch rather than in build Config.Env.",
                                    "recommendation": "Remove ENV instruction and inject runtime secret.",
                                    "mitigation_cmd": f"docker run -e {env_item.split('=', 1)[0]}=<secret> ...",
                                })

        # 3. Syft SBOM + OSV.dev (works both with Docker daemon OR direct OCI registry pull!)
        if self.syft_bin:
            syft_target = image_ref if docker_running else (image_ref if image_ref.startswith("registry:") else f"registry:{image_ref}")
            s_code, s_out, s_err = await run_command_async([self.syft_bin, syft_target, "-o", "json", "-q"], timeout=120.0)
            if s_code != 0 or not s_out:
                err_txt = s_err.decode("utf-8", errors="replace").strip() or f"syft exit {s_code}"
                return [], layers, meta, (
                    f"Image scan failed for '{image_ref}': {err_txt[:400]}. "
                    f"Verify image exists in registry (or start Docker Desktop daemon for local images)."
                )
            meta["engines"].append("Syft SBOM")
            syft_data = json.loads(s_out.decode("utf-8", errors="replace"))
            src = syft_data.get("source") or {}
            src_meta = src.get("metadata") or {}
            meta["digest"] = meta["digest"] or src_meta.get("manifestDigest") or src_meta.get("imageID") or ""
            distro = syft_data.get("distro") or {}
            meta["os"] = meta["os"] or distro.get("prettyName") or distro.get("name") or ""

            # Extract real OCI layers from Syft source metadata if Docker wasn't running
            if not layers and isinstance(src_meta.get("layers"), list):
                for idx, lay in enumerate(src_meta["layers"], 1):
                    layers.append({
                        "n": idx,
                        "cmd": f"Layer digest {str(lay.get('digest') or '')[:22]} ({lay.get('mediaType', 'rootfs')})",
                        "size": _format_bytes(lay.get("size")),
                        "source": image_ref,
                    })

            # Base tag check on image target if enabled
            if checks.get("base", True) and (image_ref.endswith(":latest") or (":" not in image_ref.split("/")[-1] and "@" not in image_ref)):
                findings.append({
                    "target_kind": "img",
                    "target_name": image_ref,
                    "finding_type": "base",
                    "check_key": "base",
                    "severity": "Medium",
                    "rule_id": "IMG-003",
                    "title": f"Mutable :latest tag targeted ({image_ref})",
                    "description": f"Image reference `{image_ref}` uses mutable :latest tag instead of a version/digest pin.",
                    "cwe_id": "CWE-1104",
                    "fix_available": False,
                    "fix_label": "Pin digest in deployment",
                    "file_path": dockerfile_path or image_ref,
                    "layer_index": 1 if layers else 0,
                    "layer_cmd": layers[0]["cmd"] if layers else image_ref,
                    "breadcrumbs": ["Container image", image_ref, "Tag", "latest"],
                    "pkg_details": [["Image", image_ref], ["Digest", meta["digest"] or "n/a"], ["Tag policy", "Mutable (:latest)"]],
                    "cve_details": [["Rule ID", "IMG-003"], ["Category", "Base image security"], ["Severity", "Medium"]],
                    "impact_list": ["Image tag resolution can change silently between deploys"],
                    "evidence_file": f"OCI Image Manifest ({image_ref})",
                    "evidence_lines": [[1, f"Target: {image_ref}", True], [2, f"Resolved Digest: {meta['digest'] or 'n/a'}", False]],
                    "scanner_engine": "Syft OCI Inspector",
                    "audit_proof_hash": _proof_hash("IMG-003", image_ref, meta["digest"] or ""),
                    "ai_analysis": f"Target `{image_ref}` resolves by mutable tag. Reference `{meta['digest']}` directly in CI/CD & Kubernetes manifests.",
                    "recommendation": f"Pin deployment image to immutable digest ({meta['digest'] or 'sha256:...'}).",
                    "mitigation_cmd": f"image: {image_ref.split(':')[0]}@{meta['digest']}" if meta.get("digest") else f"image: {image_ref}@sha256:<digest>",
                })

            if checks.get("cve", True):
                pkgs = [
                    {
                        "name": str(a.get("name") or ""),
                        "version": str(a.get("version") or ""),
                        "type": str(a.get("type") or ""),
                    }
                    for a in (syft_data.get("artifacts") or [])
                    if a.get("name") and a.get("version")
                ]
                try:
                    osv_hits = await self._query_osv_batch(pkgs)
                    meta["engines"].append("OSV.dev")
                except Exception as osv_exc:
                    return findings, layers, meta, f"Package inventory succeeded ({len(pkgs)} packages), but OSV CVE lookup failed: {osv_exc}"

                seen_cves = set()
                for hit in osv_hits:
                    vdata = hit["vuln"]
                    pkg = hit["package"]
                    vid = str(vdata.get("id") or "")
                    aliases = [str(a) for a in (vdata.get("aliases") or [])]
                    cve_id = next((a for a in aliases if a.startswith("CVE-")), vid)
                    dedupe_key = f"{cve_id}:{pkg['name']}:{pkg['version']}"
                    if dedupe_key in seen_cves:
                        continue
                    seen_cves.add(dedupe_key)
                    sev, cvss_val = self._classify_osv_severity(vdata)
                    fixed_ver = self._extract_osv_fixed_version(vdata, pkg["name"])
                    fix_avail = bool(fixed_ver)
                    cwe_ids = (vdata.get("database_specific") or {}).get("cwe_ids") or []
                    cwe = cwe_ids[0] if cwe_ids else "n/a"

                    diff_lines = []
                    proposed = None
                    if fix_avail and dockerfile_content and dockerfile_path:
                        df_lines = dockerfile_content.splitlines()
                        pkg_cmd = (
                            f"RUN apt-get update && apt-get install -y --only-upgrade {pkg['name']}"
                            if pkg["type"] in ("deb", "dpkg")
                            else f"RUN apk upgrade --no-cache {pkg['name']}"
                        )
                        new_df = "\n".join(df_lines[:1] + [pkg_cmd] + df_lines[1:])
                        diff_lines = _compute_diff_lines(dockerfile_content, new_df)
                        proposed = new_df

                    findings.append({
                        "target_kind": "img",
                        "target_name": image_ref,
                        "finding_type": "vuln",
                        "check_key": "cve",
                        "severity": sev,
                        "rule_id": cve_id,
                        "title": (vdata.get("summary") or f"{cve_id} in {pkg['name']}")[:140],
                        "description": (vdata.get("details") or vdata.get("summary") or cve_id)[:600],
                        "cvss_score": cvss_val,
                        "cwe_id": cwe,
                        "package_name": pkg["name"],
                        "installed_version": pkg["version"],
                        "fixed_version": fixed_ver,
                        "fix_available": fix_avail,
                        "fix_label": f"-> {fixed_ver}" if fix_avail else "No patched version",
                        "file_path": dockerfile_path or image_ref,
                        "line_number": 1 if dockerfile_path else None,
                        "layer_index": 1 if layers else 0,
                        "layer_cmd": layers[0]["cmd"] if layers else image_ref,
                        "breadcrumbs": ["Container image", image_ref, pkg["name"], f"v{pkg['version']}"],
                        "pkg_details": [
                            ["Affected package", pkg["name"]],
                            ["Installed version", pkg["version"]],
                            ["Fixed version", fixed_ver or "None available"],
                            ["Package type", pkg["type"] or "OS package"],
                            ["Image", image_ref],
                        ],
                        "cve_details": [
                            ["Advisory / CVE", cve_id],
                            ["CVSS Vector/Score", cvss_val or "See OSV"],
                            ["CWE", cwe],
                            ["Severity", sev],
                        ],
                        "impact_list": [
                            f"Detected in `{pkg['name']}` ({pkg['version']}) inside `{image_ref}`",
                            "Verified against real Syft SBOM + OSV vulnerability database",
                        ],
                        "references_list": [{"label": r.get("type", "Advisory"), "url": r.get("url", "")} for r in (vdata.get("references") or [])[:3] if r.get("url")],
                        "evidence_file": f"Syft SBOM + OSV ({image_ref})",
                        "evidence_lines": [
                            [1, f"Package: {pkg['name']}", False],
                            [2, f"Installed Version: {pkg['version']}", True],
                            [3, f"Advisory: {cve_id} (fixed: {fixed_ver or 'none available'})", False],
                        ],
                        "raw_file_content": dockerfile_content,
                        "scanner_engine": "Syft + OSV.dev",
                        "audit_proof_hash": _proof_hash("osv", image_ref, cve_id, pkg["name"], pkg["version"]),
                        "ai_analysis": (
                            f"`{pkg['name']}` version `{pkg['version']}` is matched by OSV advisory `{cve_id}`. "
                            + (f"Upgrade `{pkg['name']}` to `{fixed_ver}` in the image build step." if fix_avail else "No upstream fix version is published yet; remove unnecessary package if unused.")
                        ),
                        "recommendation": f"Upgrade `{pkg['name']}` to `{fixed_ver}` and rebuild." if fix_avail else f"Track advisory `{cve_id}` or strip unused binaries from `{pkg['name']}`.",
                        "mitigation_cmd": "" if fix_avail else f"# Track {cve_id}; consider minimal distroless/alpine image",
                        "behavior_impact": f"Upgrades only `{pkg['name']}` to resolve `{cve_id}`." if fix_avail else "",
                        "diff_file": dockerfile_path or "Dockerfile",
                        "diff_lines": diff_lines,
                        "proposed_file_content": proposed,
                    })

            return findings, layers, meta, None

        return (
            [],
            layers,
            meta,
            f"Neither Trivy nor Syft scanner binary is installed to inspect container image '{image_ref}'.",
        )
