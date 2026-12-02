"""
Kavach DAST Engine (Dynamic Application Security Testing)
Unified Engine orchestrating:
1. Passive Scanner — real HTTP HEAD/GET to check actual security headers
2. Active Scanner — behavioral probing on authorized targets (future phases)

Rules:
- Never fabricate HTTP responses or header findings.
- If HTTP request fails, report SCAN_FAILED with real error — never invent 0 findings.
- findings are derived from actual server response headers only.
"""

import time
import uuid
import logging
from typing import List, Optional
from urllib.parse import urlparse

import httpx

from app.engines.base_engine import EngineType, EngineFinding, EngineExecutionResult

logger = logging.getLogger(__name__)

# Security headers the passive scanner checks for — derived from OWASP and NIST guidance
_SECURITY_HEADER_RULES = [
    {
        "header": "Strict-Transport-Security",
        "rule_id": "KV-DAST-001",
        "title": "Missing HTTP Strict Transport Security (HSTS) Header",
        "severity": "HIGH",
        "remediation": "Add 'Strict-Transport-Security: max-age=31536000; includeSubDomains' to all HTTPS responses.",
        "https_only": True,  # Only meaningful on HTTPS targets
    },
    {
        "header": "Content-Security-Policy",
        "rule_id": "KV-DAST-002",
        "title": "Missing Content-Security-Policy (CSP) Header",
        "severity": "MEDIUM",
        "remediation": "Define a robust CSP to restrict script-src, object-src, and frame-ancestors to mitigate XSS.",
        "https_only": False,
    },
    {
        "header": "X-Content-Type-Options",
        "rule_id": "KV-DAST-003",
        "title": "Missing X-Content-Type-Options Header",
        "severity": "LOW",
        "remediation": "Set 'X-Content-Type-Options: nosniff' to prevent MIME-type sniffing.",
        "https_only": False,
    },
    {
        "header": "X-Frame-Options",
        "rule_id": "KV-DAST-004",
        "title": "Missing X-Frame-Options (Clickjacking Protection)",
        "severity": "MEDIUM",
        "remediation": "Set 'X-Frame-Options: DENY' or 'SAMEORIGIN' to prevent framing attacks.",
        "https_only": False,
    },
    {
        "header": "Referrer-Policy",
        "rule_id": "KV-DAST-005",
        "title": "Missing Referrer-Policy Header",
        "severity": "LOW",
        "remediation": "Set 'Referrer-Policy: strict-origin-when-cross-origin' to limit referrer leakage.",
        "https_only": False,
    },
    {
        "header": "Permissions-Policy",
        "rule_id": "KV-DAST-006",
        "title": "Missing Permissions-Policy Header",
        "severity": "INFORMATIONAL",
        "remediation": "Add 'Permissions-Policy' to control browser feature access (camera, microphone, geolocation).",
        "https_only": False,
    },
]


class DASTEngine:
    """
    Kavach DAST Engine: Real dynamic application security testing.
    Performs actual HTTP requests against the target. Never fabricates findings.
    """

    def __init__(self, timeout_sec: float = 15.0):
        self.timeout_sec = timeout_sec

    async def scan_target(
        self,
        target_url: str = "http://localhost:8000",
        *,
        extra_headers: Optional[dict] = None,
    ) -> EngineExecutionResult:
        start_time = time.time()
        findings: List[EngineFinding] = []
        logs: List[str] = [
            f"[dast-engine] Initialising DAST passive scan against: {target_url}",
            "[passive-scanner] Sending real HTTP request to inspect response headers ...",
        ]

        parsed = urlparse(target_url)
        is_https = parsed.scheme == "https"

        try:
            async with httpx.AsyncClient(
                timeout=self.timeout_sec,
                follow_redirects=True,
                verify=False,  # allow self-signed certs during security testing
            ) as client:
                response = await client.head(
                    target_url,
                    headers={"User-Agent": "Kavach-DAST/2.0"},
                )

            actual_headers = {k.lower(): v for k, v in response.headers.items()}
            logs.append(
                f"[passive-scanner] Received HTTP {response.status_code} from {target_url} "
                f"({len(actual_headers)} response headers)"
            )

            for rule in _SECURITY_HEADER_RULES:
                # Skip HTTPS-only rules when target is HTTP
                if rule.get("https_only") and not is_https:
                    logs.append(
                        f"[passive-scanner] Skipping {rule['rule_id']} (HTTPS-only rule, target is HTTP)"
                    )
                    continue

                header_name: str = rule["header"]
                present = header_name.lower() in actual_headers

                if not present:
                    findings.append(EngineFinding(
                        id=f"dast-{uuid.uuid4().hex[:8]}",
                        engine=EngineType.DAST,
                        sub_engine="Passive Scanner",
                        rule_id=rule["rule_id"],
                        title=rule["title"],
                        description=(
                            f"Target '{target_url}' (HTTP {response.status_code}) responded "
                            f"without the security header '{header_name}'. "
                            f"Actual response headers present: {', '.join(sorted(actual_headers.keys())[:10])}."
                        ),
                        severity=rule["severity"],
                        file_path=target_url,
                        line_start=1,
                        line_end=1,
                        code_snippet=(
                            f"HTTP/1.1 {response.status_code}\n"
                            + "\n".join(
                                f"{k}: {v}"
                                for k, v in sorted(actual_headers.items())[:12]
                            )
                        ),
                        remediation_guidance=rule["remediation"],
                        evidence={
                            "target_url": target_url,
                            "missing_header": header_name,
                            "http_status": response.status_code,
                            "response_headers_observed": dict(list(actual_headers.items())[:20]),
                        },
                    ))
                    logs.append(f"[passive-scanner] MISSING {header_name} → {rule['rule_id']} [{rule['severity']}]")
                else:
                    logs.append(f"[passive-scanner] PRESENT  {header_name} ✓")

        except httpx.ConnectError as exc:
            duration_ms = int((time.time() - start_time) * 1000)
            error_msg = f"[dast-engine] SCAN FAILED — cannot connect to {target_url}: {exc}"
            logger.error(error_msg)
            logs.append(error_msg)
            return EngineExecutionResult(
                engine=EngineType.DAST,
                status="SCAN_FAILED",
                duration_ms=duration_ms,
                files_analyzed=0,
                findings=[],
                logs=logs,
                error_message=f"Connection refused or DNS resolution failed: {exc}",
            )
        except httpx.TimeoutException as exc:
            duration_ms = int((time.time() - start_time) * 1000)
            error_msg = f"[dast-engine] SCAN FAILED — timeout connecting to {target_url}: {exc}"
            logger.error(error_msg)
            logs.append(error_msg)
            return EngineExecutionResult(
                engine=EngineType.DAST,
                status="SCAN_FAILED",
                duration_ms=duration_ms,
                files_analyzed=0,
                findings=[],
                logs=logs,
                error_message=f"Request timed out after {self.timeout_sec}s: {exc}",
            )
        except Exception as exc:
            duration_ms = int((time.time() - start_time) * 1000)
            error_msg = f"[dast-engine] SCAN FAILED — unexpected error scanning {target_url}: {exc}"
            logger.exception(error_msg)
            logs.append(error_msg)
            return EngineExecutionResult(
                engine=EngineType.DAST,
                status="SCAN_FAILED",
                duration_ms=duration_ms,
                files_analyzed=0,
                findings=[],
                logs=logs,
                error_message=str(exc),
            )

        duration_ms = int((time.time() - start_time) * 1000)
        logs.append(
            f"[dast-engine] Passive scan complete in {duration_ms}ms. "
            f"Found {len(findings)} missing security headers (from real HTTP response)."
        )

        return EngineExecutionResult(
            engine=EngineType.DAST,
            status="SUCCESS",
            duration_ms=duration_ms,
            files_analyzed=1,
            findings=findings,
            logs=logs,
        )
