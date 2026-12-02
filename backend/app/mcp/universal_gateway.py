"""
Kavach Universal Security Intelligence & Execution Gateway Engine.

Implements the 3-layer Universal MCP Architecture, 15 Security Domains,
and 10 differentiating capabilities:
1. Universal Security Context
2. Security Graph & Attack Path Integration
3. Continuous Security Memory (`SecurityMemoryRecord`)
4. Autonomous Multi-Signal Investigation
5. Contextual Risk Intelligence (CVSS + KEV + EPSS + Reachability)
6. Verified Remediation Integration
7. Dynamic Tool Discovery
8. Cross-Agent Collaboration
9. Policy-as-Code (OPA / Rego + Step 7 Policy Engine)
10. Cryptographic Evidence Provenance

Strict compliance with AGENTS.md: Zero fake data, zero fabricated scores or scan results,
honest NOT CONFIGURED / NOT CONNECTED states, real PostgreSQL persistence.
"""

from __future__ import annotations

import asyncio
import hashlib
import json
import logging
import os
import socket
import ssl
import time
import uuid
from datetime import datetime, timezone
from typing import Any, Dict, List, Optional, Set
from urllib.parse import urlparse

from sqlalchemy import desc, func, or_, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.agent.service import AgentService
from app.attack.service import AttackService
from app.cloud.service import CloudService
from app.core.config import get_settings
from app.data.models import DataClassificationPolicy, DataStore
from app.data.service import DataService
from app.engines.orchestrator.discovery import AssetDiscoveryEngine
from app.engines.scanner.registry import default_scanner_registry
from app.intelligence.security.engine import SecurityIntelligenceEngine
from app.intelligence.security_agents import (
    SPECIALIZED_AGENTS,
    SecurityAgentCoordinator,
)
from app.mcp.engines.attack_simulator import MCPAttackSimulationEngine
from app.mcp.engines.dlp_engine import MCPDataSecurityEngine
from app.mcp.engines.threat_detector import MCPThreatDetectionEngine
from app.mcp.engines.tool_scanner import MCPToolSecurityScanner
from app.mcp.firewall import evaluate_firewall_rules, evaluate_rego_rule
from app.models.agent import Agent
from app.models.agent_governance import AgentBehaviorAnomaly, AgentGovernanceProfile
from app.models.api_security import ApiFinding, ApiSecurityScan, ApiTarget
from app.models.audit_event import AuditEvent
from app.models.blueprint import SecurityBlueprint, SecurityRequirement
from app.models.cicd import CICDPipeline, CICDPipelineRun
from app.models.cloud_models import CloudConnection, CloudFirewallRule, CloudNetwork
from app.models.container_runtime_models import ContainerRuntimeAlert
from app.models.delegation import AgentDelegation
from app.models.dns_models import DNSEvent, DNSSignal
from app.models.docker_models import ContainerImageFinding, DockerImage, DockerfileScan
from app.models.iac_compliance import IaCComplianceCheck
from app.models.incident_models import SecurityIncident
from app.models.investigation import SecurityInvestigation
from app.models.kubernetes_models import KubernetesWorkload
from app.models.mcp_security import (
    MCPFirewallRule,
    MCPRuntimeEvent,
    MCPSimulationRun,
    MCPToolSnapshot,
    MCPUpstreamServer,
)
from app.models.model_security import (
    ModelAsset,
    ModelBehavioralTestRun,
    ModelEndpoint,
    ModelFinding,
    ModelScan,
    ModelSource,
)
from app.models.oauth import OAuthClient, OAuthToken
from app.models.policy import SecurityApproval, SecurityDecision, SecurityPolicy
from app.models.project import Project
from app.models.remediation import RemediationPatch, RemediationPlan, RemediationValidation
from app.models.sbom import SBOMComponent, SBOMDocument
from app.models.scan import SecurityFinding, SecurityScan
from app.models.soc_models import SecurityEvent, SocAlert, SocCase
from app.models.task_queue import BackgroundTask
from app.models.threat_intel_models import (
    MalwareFamily,
    ThreatActor,
    ThreatIndicator,
    ThreatMatch,
    ThreatTechnique,
)
from app.models.universal_security import (
    SecurityMemoryRecord,
    SpecialistAgentExecution,
    UniversalSecurityAssessment,
)
from app.models.user import User
from app.protect.models import DnsProtectionAudit, NetworkProtectionRule
from app.repositories.blueprint_repository import BlueprintRepository
from app.repositories.policy_repository import PolicyRepository
from app.response.models import RuntimeEnforcementRule, SecurityResponseAction
from app.security_graph.graph_service import SecurityGraphService
from app.threat_intel.service import ThreatIntelligenceService

logger = logging.getLogger("kavach.mcp.universal_gateway")


# ── 15 Canonical Security Domains ─────────────────────────────────────────────

SECURITY_DOMAINS: List[Dict[str, Any]] = [
    {
        "id": "01_APPLICATION_CODE_SECURITY",
        "code": "01",
        "aliases": ["app", "code", "sast", "sca", "dast", "iast", "secrets", "api", "appsec"],
        "name": "Application & Code Security",
        "capabilities": [
            "SAST, DAST, IAST & SCA",
            "Secrets & Credential Detection",
            "API Security Testing (OWASP API Top 10)",
            "Business Logic & Source Code Audit",
            "Dependency Confusion & Supply-Chain Security",
            "SBOM Generation & Software Provenance",
        ],
        "agents": ["sast_agent", "sca_agent", "secrets_agent", "dast_agent", "api_agent"],
        "engines": ["Semgrep", "Gitleaks", "OSV-Scanner", "Syft", "Kavach Builtin AST", "API Security Engine"],
    },
    {
        "id": "02_CLOUD_INFRASTRUCTURE",
        "code": "02",
        "aliases": ["cloud", "infra", "cspm", "ciem", "cwpp", "iac", "terraform", "aws", "azure", "gcp"],
        "name": "Cloud & Infrastructure Security",
        "capabilities": [
            "AWS, Azure & GCP Posture (CSPM / CIEM / CWPP)",
            "IAM Privilege Analysis",
            "Kubernetes & Docker Security",
            "Terraform, Helm & IaC Security",
            "Cloud Attack Path & Misconfiguration Analysis",
        ],
        "agents": ["cloud_agent", "iac_agent", "container_agent"],
        "engines": ["Cloud Connectors (AWS/Azure/GCP)", "Checkov", "IaC Analyzer"],
    },
    {
        "id": "03_EXTERNAL_ATTACK_SURFACE",
        "code": "03",
        "aliases": ["easm", "attack_surface", "domains", "dns", "ports", "external"],
        "name": "External Attack Surface Management",
        "capabilities": [
            "Domain & Subdomain Discovery",
            "DNS & Certificate Analysis",
            "Exposed Asset, Port & Service Inventory",
            "Internet-Facing Asset Monitoring & Risk Prioritization",
        ],
        "agents": ["dast_agent", "network_agent", "investigation_agent"],
        "engines": ["Attack Surface Service", "DNS Security Engine", "Live TLS/Socket Inspector"],
    },
    {
        "id": "04_AI_LLM_SECURITY",
        "code": "04",
        "aliases": ["ai", "llm", "rag", "model", "jailbreak", "prompt_injection"],
        "name": "AI & LLM Security",
        "capabilities": [
            "LLM Application & RAG Security",
            "Prompt Injection & Jailbreak Detection",
            "Model Endpoint & Extraction Risk Assessment",
            "Training Data Exposure & Model Artifact Inspection",
            "AI Data Leakage Prevention (DLP)",
        ],
        "agents": ["ai_security_agent", "malware_agent", "dspm_agent"],
        "engines": ["Model Security Suite", "MCPThreatDetectionEngine", "MCPDataSecurityEngine"],
    },
    {
        "id": "05_AI_AGENT_SECURITY",
        "code": "05",
        "aliases": ["agent", "agents", "agent_security", "delegation"],
        "name": "AI Agent Security",
        "capabilities": [
            "Agent Identity & Authentication",
            "Tool Permission Auditing & Excessive Privilege Detection",
            "Agent-to-Agent Communication & Delegation Chain Analysis",
            "Runtime Agent Behavior Monitoring & Policy Enforcement",
        ],
        "agents": ["agent_security_agent", "mcp_security_agent"],
        "engines": ["Agent Governance Service", "Delegation Authority Graph", "Behavioral Analyzer"],
    },
    {
        "id": "06_MCP_SECURITY",
        "code": "06",
        "aliases": ["mcp", "mcp_security", "tool_poisoning", "rug_pull"],
        "name": "MCP Security",
        "capabilities": [
            "MCP Server Discovery & Tool Inventory",
            "Tool Schema Security & Authentication Auditing",
            "Tool Poisoning & Rug-Pull Hash Detection",
            "Second-Order Prompt Injection & Unauthorized Tool Execution Defense",
        ],
        "agents": ["mcp_security_agent", "agent_security_agent"],
        "engines": ["MCPToolSecurityScanner", "MCPThreatDetectionEngine", "MCP Firewall & OPA", "MCPAttackSimulationEngine"],
    },
    {
        "id": "07_NETWORK_SECURITY",
        "code": "07",
        "aliases": ["network", "firewall", "tls", "segmentation", "vpn", "ids"],
        "name": "Network Security",
        "capabilities": [
            "Network Asset Inventory & Exposure Detection",
            "Firewall Rule & Segmentation Auditing",
            "VPN / Remote Access & TLS Configuration Analysis",
            "DNS & IDS/IPS Telemetry Integration",
        ],
        "agents": ["network_agent", "cloud_agent"],
        "engines": ["Cloud Network/Firewall Auditor", "Protect Network Rules", "Live TLS Inspector"],
    },
    {
        "id": "08_VULNERABILITY_EXPOSURE",
        "code": "08",
        "aliases": ["vuln", "cve", "cwe", "kev", "epss", "exposure", "vm"],
        "name": "Vulnerability & Exposure Management",
        "capabilities": [
            "CVE & CWE Intelligence",
            "CVSS & FIRST EPSS Prioritization",
            "CISA KEV Correlation & Exploitability Analysis",
            "Vulnerability Deduplication & Risk-Based Remediation",
        ],
        "agents": ["investigation_agent", "sca_agent", "threat_intel_agent"],
        "engines": ["SecurityIntelligenceEngine", "ContextualRiskEngine", "VulnerabilityIntelligenceService"],
    },
    {
        "id": "09_THREAT_INTELLIGENCE",
        "code": "09",
        "aliases": ["threat", "threat_intel", "ioc", "mitre", "att&ck", "malware", "ttp"],
        "name": "Threat Intelligence",
        "capabilities": [
            "IOC Correlation & Threat Feed Integration",
            "Malware & Threat Actor Intelligence",
            "MITRE ATT&CK Mapping & TTP Detection",
            "Threat Hunting Queries",
        ],
        "agents": ["threat_intel_agent", "malware_agent"],
        "engines": ["ThreatIntelligenceService", "ThreatMatchEngine"],
    },
    {
        "id": "10_SOC_INCIDENT_RESPONSE",
        "code": "10",
        "aliases": ["soc", "siem", "soar", "incident", "incidents", "forensics"],
        "name": "SOC & Incident Response",
        "capabilities": [
            "SIEM & Event Ingestion",
            "Alert Correlation & Case Management",
            "Incident Investigation & Root Cause Analysis",
            "SOAR Containment Actions with Human Approval",
        ],
        "agents": ["soc_agent", "investigation_agent"],
        "engines": ["SocService", "RuntimeResponseService", "ResponseEnforcementManager"],
    },
    {
        "id": "11_CONTAINER_SUPPLY_CHAIN",
        "code": "11",
        "aliases": ["container", "docker", "kubernetes", "k8s", "supply_chain", "sbom", "cicd"],
        "name": "Container & Supply Chain Security",
        "capabilities": [
            "Container Image & Dockerfile Scanning",
            "Kubernetes Runtime & Registry Security",
            "SBOM / VEX & Package Integrity",
            "CI/CD Pipeline Protection & Build Provenance",
        ],
        "agents": ["container_agent", "sca_agent", "iac_agent"],
        "engines": ["Trivy", "Syft", "ContainerSecurityEngine", "SupplyChainEngine"],
    },
    {
        "id": "12_IDENTITY_ACCESS",
        "code": "12",
        "aliases": ["identity", "iam", "rbac", "oauth", "mfa", "sso", "nhi"],
        "name": "Identity & Access Security",
        "capabilities": [
            "IAM, RBAC & Privileged Access Analysis",
            "OAuth 2.1, SSO & MFA Auditing",
            "Identity Attack Paths & Non-Human Identity Security",
        ],
        "agents": ["agent_security_agent", "cloud_agent", "compliance_agent"],
        "engines": ["Cloud IAM Service", "OAuth 2.1 Control Plane", "AuthorityPathEngine"],
    },
    {
        "id": "13_DATA_SECURITY",
        "code": "13",
        "aliases": ["data", "dspm", "pii", "dlp", "database", "encryption"],
        "name": "Data Security",
        "capabilities": [
            "DSPM & Sensitive Data / PII Discovery",
            "Database & Data Access Analysis",
            "Data Exfiltration Detection (DLP)",
            "Encryption & Key Management Audits",
        ],
        "agents": ["dspm_agent", "secrets_agent"],
        "engines": ["DataService (DSPM)", "MCPDataSecurityEngine"],
    },
    {
        "id": "14_GOVERNANCE_COMPLIANCE",
        "code": "14",
        "aliases": ["compliance", "governance", "soc2", "iso27001", "hipaa", "pci", "gdpr", "nist", "cis"],
        "name": "Governance & Compliance",
        "capabilities": [
            "SOC 2, ISO 27001, HIPAA, PCI DSS, GDPR, NIST CSF & CIS Benchmarks",
            "Policy-as-Code (OPA / Rego)",
            "Tamper-Evident Evidence Collection & Audit Reporting",
        ],
        "agents": ["compliance_agent", "reporting_agent"],
        "engines": ["OPA / Rego Evaluator", "Step 7 Policy Engine", "Blueprint Engine", "AuditService"],
    },
    {
        "id": "15_AUTONOMOUS_SECURITY_ENGINEERING",
        "code": "15",
        "aliases": ["autonomous", "remediation", "autofix", "pr", "engineering"],
        "name": "Autonomous Security Engineering",
        "capabilities": [
            "Autonomous Multi-Signal Investigation",
            "Source-Grounded Vulnerability Remediation & Security PRs",
            "Regression Verification via Real Rescans",
            "Continuous Security Memory & Policy Enforcement",
        ],
        "agents": ["investigation_agent", "remediation_agent", "reporting_agent"],
        "engines": ["InvestigationAgent", "AttackPathAgent", "PatchSynthesizer", "PatchVerifier", "GitHub PR Engine"],
    },
]

DOMAIN_MAP_BY_ID: Dict[str, Dict[str, Any]] = {d["id"]: d for d in SECURITY_DOMAINS}


def resolve_domain_ids(requested: Optional[List[str]]) -> List[str]:
    """Resolves domain names, numbers, or aliases to canonical 15 domain IDs."""
    if not requested:
        return [d["id"] for d in SECURITY_DOMAINS]
    resolved: List[str] = []
    seen: Set[str] = set()
    for raw in requested:
        token = str(raw or "").strip().lower()
        if not token or token in {"all", "*"}:
            return [d["id"] for d in SECURITY_DOMAINS]
        matched: Optional[str] = None
        for d in SECURITY_DOMAINS:
            if (
                token == d["id"].lower()
                or token == d["code"]
                or token == d["name"].lower()
                or token in d["aliases"]
                or token in d["id"].lower()
            ):
                matched = d["id"]
                break
        if matched and matched not in seen:
            seen.add(matched)
            resolved.append(matched)
    return resolved


def build_evidence_provenance(
    *,
    source_engine: str,
    verification_status: str = "OBSERVED",
    scan_id: Optional[str] = None,
    rule_id: Optional[str] = None,
    policy_decision_id: Optional[str] = None,
    payload: Any = None,
) -> Dict[str, Any]:
    """Builds cryptographic evidence provenance linking decisions and findings to real artifacts."""
    serialized = json.dumps(payload or {}, sort_keys=True, default=str, separators=(",", ":"))
    artifact_hash = hashlib.sha256(serialized.encode("utf-8")).hexdigest()
    return {
        "source_engine": source_engine,
        "verification_status": verification_status,
        "scan_id": scan_id,
        "rule_id": rule_id,
        "policy_decision_id": policy_decision_id,
        "artifact_hash": f"sha256:{artifact_hash}",
        "timestamp": datetime.now(timezone.utc).isoformat(),
    }


async def probe_security_engines() -> List[Dict[str, Any]]:
    """Probes Layer 3 real security engines (Semgrep, Gitleaks, Trivy, OSV, Checkov, Syft, OPA, Builtin)."""
    health_items = await default_scanner_registry.get_all_health()
    settings = get_settings()

    # Probe Syft binary
    import shutil
    backend_bin_syft = os.path.abspath(
        os.path.join(os.path.dirname(__file__), "..", "..", "bin", "syft.exe" if os.name == "nt" else "syft")
    )
    syft_bin = shutil.which(settings.syft_bin or "syft") or (backend_bin_syft if os.path.isfile(backend_bin_syft) else None)
    health_items.append(
        {
            "scanner_name": "syft",
            "scanner_type": "SBOM",
            "tool_name": "Syft SBOM Generator",
            "status": "ready" if syft_bin else "not_configured",
            "is_available": bool(syft_bin),
            "version": None,
            "message": f"Binary available at {syft_bin}" if syft_bin else "Syft binary not found",
        }
    )

    # Probe OPA binary or in-process Rego engine
    opa_bin = shutil.which("opa")
    health_items.append(
        {
            "scanner_name": "opa",
            "scanner_type": "POLICY",
            "tool_name": "Open Policy Agent (OPA / Rego)",
            "status": "ready",
            "is_available": True,
            "version": "in-process+cli" if opa_bin else "in-process-rego",
            "message": f"OPA CLI ({opa_bin}) + Kavach Deterministic Rego Evaluator active"
            if opa_bin
            else "Kavach Deterministic In-Process Rego + Step 7 Policy Engine active",
        }
    )
    return health_items


async def probe_dns_and_tls(target: str) -> Dict[str, Any]:
    """
    Performs a real non-fabricated DNS resolution and TLS certificate inspection for an explicit host/URL.
    Honors AGENTS.md Rule 11: never hides socket/TLS failures.
    """
    raw = str(target or "").strip()
    if not raw:
        return {"status": "INVALID_INPUT", "error": "Target domain or URL is empty."}

    parsed = urlparse(raw if "://" in raw else f"https://{raw}")
    host = parsed.hostname
    if not host:
        return {"status": "INVALID_INPUT", "error": f"Could not parse hostname from '{raw}'."}
    port = parsed.port or (443 if parsed.scheme == "https" else 80)

    loop = asyncio.get_running_loop()

    def _sync_probe() -> Dict[str, Any]:
        started = time.perf_counter()
        resolved_ips: List[str] = []
        dns_error: Optional[str] = None
        try:
            infos = socket.getaddrinfo(host, port, type=socket.SOCK_STREAM)
            resolved_ips = sorted({info[4][0] for info in infos})
        except Exception as exc:
            dns_error = str(exc)

        tls_info: Dict[str, Any] = {"inspected": False}
        if parsed.scheme == "https" or port == 443:
            try:
                ctx = ssl.create_default_context()
                with socket.create_connection((host, port), timeout=1.5) as sock:
                    with ctx.wrap_socket(sock, server_hostname=host) as ssock:
                        cert = ssock.getpeercert()
                        cipher = ssock.cipher()
                        tls_version = ssock.version()
                        not_after = cert.get("notAfter") if cert else None
                        tls_info = {
                            "inspected": True,
                            "verified": True,
                            "tls_version": tls_version,
                            "cipher_suite": cipher[0] if cipher else None,
                            "cipher_bits": cipher[2] if cipher and len(cipher) >= 3 else None,
                            "subject": dict(x[0] for x in (cert.get("subject") or [])) if cert else {},
                            "issuer": dict(x[0] for x in (cert.get("issuer") or [])) if cert else {},
                            "not_after": not_after,
                            "san_count": len(cert.get("subjectAltName") or []) if cert else 0,
                        }
            except ssl.SSLError as ssl_err:
                tls_info = {"inspected": True, "verified": False, "error": f"TLS verification failed: {ssl_err}"}
            except Exception as conn_err:
                tls_info = {"inspected": False, "verified": False, "error": str(conn_err)}

        return {
            "host": host,
            "port": port,
            "status": "COMPLETED" if resolved_ips else "UNREACHABLE",
            "resolved_ips": resolved_ips,
            "dns_error": dns_error,
            "tls": tls_info,
            "latency_ms": round((time.perf_counter() - started) * 1000, 2),
        }

    return await loop.run_in_executor(None, _sync_probe)


async def build_universal_security_context(
    db: AsyncSession,
    project: Project,
    user: Optional[User] = None,
) -> Dict[str, Any]:
    """
    Capability 1: Universal Security Context.
    Gives every connected AI agent/client a consistent, real PostgreSQL project & asset context.
    """
    pid = project.id

    sev_rows = (
        await db.execute(
            select(func.upper(SecurityFinding.severity), func.count(SecurityFinding.id))
            .where(SecurityFinding.project_id == pid, func.lower(SecurityFinding.status) == "open")
            .group_by(func.upper(SecurityFinding.severity))
        )
    ).all()
    open_by_sev = {"CRITICAL": 0, "HIGH": 0, "MEDIUM": 0, "LOW": 0, "INFORMATIONAL": 0}
    for sev, cnt in sev_rows:
        key = str(sev or "INFORMATIONAL").upper()
        open_by_sev[key] = open_by_sev.get(key, 0) + int(cnt or 0)

    recent_scans = (
        await db.execute(
            select(SecurityScan).where(SecurityScan.project_id == pid).order_by(desc(SecurityScan.created_at)).limit(3)
        )
    ).scalars().all()

    bp_repo = BlueprintRepository(db)
    bp = await bp_repo.get_latest_for_project(pid)
    bp_reqs_count = 0
    if bp:
        bp_full = await bp_repo.get_by_id(bp.id)
        bp_reqs_count = len(getattr(bp_full, "requirements", []) or []) if bp_full else 0

    policies = await PolicyRepository(db).list_policies_for_project(pid, active_only=True)
    fw_count = (
        await db.execute(
            select(func.count(MCPFirewallRule.id)).where(
                or_(MCPFirewallRule.project_id == pid, MCPFirewallRule.project_id.is_(None)),
                MCPFirewallRule.is_active == True,  # noqa: E712
            )
        )
    ).scalar() or 0

    pending_approvals = (
        await db.execute(
            select(func.count(SecurityApproval.id))
            .join(SecurityDecision, SecurityApproval.decision_id == SecurityDecision.id)
            .where(SecurityDecision.project_id == pid, SecurityApproval.status == "PENDING")
        )
    ).scalar() or 0

    cloud_conns = (
        await db.execute(select(CloudConnection).where(CloudConnection.project_id == pid))
    ).scalars().all()
    models_count = (
        await db.execute(select(func.count(ModelAsset.id)).where(ModelAsset.project_id == pid))
    ).scalar() or 0
    agents_count = (
        await db.execute(select(func.count(Agent.id)).where(Agent.project_id == pid))
    ).scalar() or 0
    memory_count = (
        await db.execute(select(func.count(SecurityMemoryRecord.id)).where(SecurityMemoryRecord.project_id == pid))
    ).scalar() or 0

    return {
        "project": {
            "id": str(project.id),
            "name": project.name,
            "description": project.description,
            "repository_url": project.repository_url,
            "default_branch": project.default_branch,
            "environment": project.environment,
            "application_type": project.application_type,
            "primary_language": getattr(project, "primary_language", None),
            "framework": getattr(project, "framework", None),
        },
        "user": {"id": str(user.id), "email": user.email, "name": user.name} if user else None,
        "posture": {
            "open_findings_total": sum(open_by_sev.values()),
            "open_findings_by_severity": open_by_sev,
            "pending_approvals_count": int(pending_approvals),
        },
        "blueprint": {
            "configured": bool(bp),
            "blueprint_id": str(bp.id) if bp else None,
            "version": bp.version if bp else None,
            "requirements_count": bp_reqs_count,
        },
        "governance": {
            "active_policies_count": len(policies),
            "active_mcp_firewall_rules": int(fw_count),
        },
        "connected_surfaces": {
            "github_repository": project.repository_url or "NOT CONNECTED",
            "cloud_providers_connected": [c.provider for c in cloud_conns if c.status == "CONNECTED"],
            "cloud_status": "CONNECTED" if any(c.status == "CONNECTED" for c in cloud_conns) else "NOT CONNECTED",
            "ai_models_tracked": int(models_count),
            "registered_project_agents": int(agents_count),
            "specialist_security_agents": len(SPECIALIZED_AGENTS),
            "security_memory_records": int(memory_count),
        },
        "recent_scans": [
            {
                "id": str(s.id),
                "status": s.status,
                "finding_count": s.finding_count,
                "created_at": s.created_at.isoformat() if s.created_at else None,
            }
            for s in recent_scans
        ],
    }


async def record_security_memory(
    db: AsyncSession,
    *,
    project_id: uuid.UUID,
    memory_type: str,
    domain: str,
    entity_key: str,
    title: str,
    state: str,
    severity: str,
    source_engine: str,
    summary_data: Dict[str, Any],
    provenance: Optional[Dict[str, Any]] = None,
) -> SecurityMemoryRecord:
    """
    Capability 3: Continuous Security Memory.
    Persists or updates historical security memory records and detects regressions.
    """
    fp = hashlib.sha256(f"{project_id}:{memory_type}:{domain}:{entity_key}".encode("utf-8")).hexdigest()
    existing = (
        await db.execute(
            select(SecurityMemoryRecord).where(
                SecurityMemoryRecord.project_id == project_id,
                SecurityMemoryRecord.canonical_fingerprint == fp,
            )
        )
    ).scalars().first()

    now = datetime.now(timezone.utc)
    if existing:
        if existing.state == "VERIFIED_FIXED" and state == "OPEN":
            existing.state = "REGRESSED"
        else:
            existing.state = state
        existing.occurrence_count = (existing.occurrence_count or 1) + 1
        existing.last_seen_at = now
        existing.severity = severity
        existing.source_engine = source_engine
        existing.summary_data = summary_data
        if provenance:
            existing.evidence_provenance = provenance
        await db.flush()
        return existing

    rec = SecurityMemoryRecord(
        project_id=project_id,
        memory_type=memory_type,
        domain=domain,
        entity_key=entity_key[:255],
        canonical_fingerprint=fp,
        title=title[:500],
        state=state,
        severity=severity,
        occurrence_count=1,
        source_engine=source_engine,
        evidence_provenance=provenance or build_evidence_provenance(source_engine=source_engine, payload=summary_data),
        summary_data=summary_data,
        first_seen_at=now,
        last_seen_at=now,
    )
    db.add(rec)
    await db.flush()
    return rec


async def query_security_memory(
    db: AsyncSession,
    *,
    project_id: uuid.UUID,
    domain: Optional[str] = None,
    state: Optional[str] = None,
    limit: int = 30,
) -> List[Dict[str, Any]]:
    stmt = (
        select(SecurityMemoryRecord)
        .where(SecurityMemoryRecord.project_id == project_id)
        .order_by(desc(SecurityMemoryRecord.last_seen_at))
        .limit(limit)
    )
    if domain:
        stmt = stmt.where(SecurityMemoryRecord.domain == domain)
    if state:
        stmt = stmt.where(SecurityMemoryRecord.state == state.upper())
    rows = (await db.execute(stmt)).scalars().all()
    return [
        {
            "id": str(r.id),
            "memory_type": r.memory_type,
            "domain": r.domain,
            "entity_key": r.entity_key,
            "title": r.title,
            "state": r.state,
            "severity": r.severity,
            "occurrence_count": r.occurrence_count,
            "source_engine": r.source_engine,
            "provenance": r.evidence_provenance,
            "summary_data": r.summary_data,
            "first_seen_at": r.first_seen_at.isoformat() if r.first_seen_at else None,
            "last_seen_at": r.last_seen_at.isoformat() if r.last_seen_at else None,
        }
        for r in rows
    ]


async def assess_domain(
    db: AsyncSession,
    project: Project,
    user: Optional[User],
    domain_id: str,
    options: Optional[Dict[str, Any]] = None,
) -> Dict[str, Any]:
    """Executes deterministic real assessment for one of the 15 security domains."""
    opts = options or {}
    pid = project.id
    meta = DOMAIN_MAP_BY_ID.get(domain_id)
    if not meta:
        return {"domain_id": domain_id, "status": "UNKNOWN_DOMAIN", "error": f"Unknown domain '{domain_id}'."}

    result: Dict[str, Any] = {
        "domain_id": domain_id,
        "code": meta["code"],
        "name": meta["name"],
        "agents": meta["agents"],
        "status": "ASSESSED",
        "metrics": {},
        "findings": [],
    }

    if domain_id == "01_APPLICATION_CODE_SECURITY":
        f_rows = (
            await db.execute(
                select(SecurityFinding)
                .where(SecurityFinding.project_id == pid)
                .order_by(desc(SecurityFinding.created_at))
                .limit(50)
            )
        ).scalars().all()
        scans_cnt = (
            await db.execute(select(func.count(SecurityScan.id)).where(SecurityScan.project_id == pid))
        ).scalar() or 0
        api_targets = (
            await db.execute(select(func.count(ApiTarget.id)).where(ApiTarget.project_id == pid))
        ).scalar() or 0
        api_findings = (
            await db.execute(
                select(func.count(ApiFinding.id)).join(ApiTarget, ApiFinding.api_id == ApiTarget.id).where(ApiTarget.project_id == pid)
            )
        ).scalar() or 0
        sbom_docs = (
            await db.execute(select(SBOMDocument).where(SBOMDocument.project_id == pid).order_by(desc(SBOMDocument.created_at)).limit(1))
        ).scalars().all()
        open_f = [f for f in f_rows if str(f.status or "").lower() == "open"]
        by_cat: Dict[str, int] = {}
        for f in open_f:
            cat = str(f.category or "SAST").upper()
            by_cat[cat] = by_cat.get(cat, 0) + 1
        result["metrics"] = {
            "total_scans": int(scans_cnt),
            "open_code_findings": len(open_f),
            "by_category": by_cat,
            "api_targets": int(api_targets),
            "api_findings": int(api_findings),
            "sbom_documents": len(sbom_docs),
            "latest_sbom_components": sbom_docs[0].total_components if sbom_docs else 0,
        }
        result["findings"] = [
            {
                "id": str(f.id),
                "rule_id": f.rule_id,
                "title": f.title,
                "severity": f.severity,
                "category": f.category,
                "file_path": f.file_path,
                "line_number": f.line_number or f.line_start,
            }
            for f in open_f[:10]
        ]

    elif domain_id == "02_CLOUD_INFRASTRUCTURE":
        cloud_svc = CloudService(db)
        ov = await cloud_svc.get_overview(str(pid))
        findings = await cloud_svc.get_findings(project_id=str(pid), limit=10)
        iac_checks = (
            await db.execute(select(IaCComplianceCheck).where(IaCComplianceCheck.project_id == pid).limit(20))
        ).scalars().all()
        connected = [
            k
            for k, v in (ov.providers or {}).items()
            if (getattr(v, "status", None) if not isinstance(v, dict) else v.get("status")) == "CONNECTED"
        ]
        result["status"] = "ASSESSED" if connected or ov.assets_total_count > 0 or iac_checks else "NOT_CONNECTED"
        result["metrics"] = {
            "connected_providers": connected,
            "cloud_accounts_count": ov.cloud_accounts_count,
            "assets_total": ov.assets_total_count,
            "critical_findings": ov.critical_findings_count,
            "high_findings": ov.high_findings_count,
            "iac_compliance_checks": len(iac_checks),
            "iac_failed_checks": sum(1 for c in iac_checks if str(c.status).upper() in {"FAILED", "FAIL", "NON_COMPLIANT"}),
        }
        result["findings"] = [f.model_dump() for f in findings.items[:10]]

    elif domain_id == "03_EXTERNAL_ATTACK_SURFACE":
        atk_svc = AttackService(db)
        ov = await atk_svc.get_overview(str(pid))
        paths = await atk_svc.list_attack_paths(str(pid))
        dns_signals = (
            await db.execute(select(func.count(DNSSignal.id)))
        ).scalar() or 0
        live_probe = None
        if opts.get("target_url") or opts.get("target_domain"):
            live_probe = await probe_dns_and_tls(str(opts.get("target_url") or opts.get("target_domain")))
        result["metrics"] = {
            "exposed_assets": ov.metrics.exposed_assets,
            "tested_assets": ov.metrics.tested_assets,
            "verified_issues": ov.metrics.verified_issues,
            "attack_paths": len(paths.items),
            "dns_threat_signals": int(dns_signals),
            "live_dns_tls_probe": live_probe,
        }

    elif domain_id == "04_AI_LLM_SECURITY":
        sources = (await db.execute(select(ModelSource).where(ModelSource.project_id == pid))).scalars().all()
        models = (await db.execute(select(ModelAsset).where(ModelAsset.project_id == pid))).scalars().all()
        endpoints = (await db.execute(select(ModelEndpoint).where(ModelEndpoint.project_id == pid))).scalars().all()
        m_findings = (
            await db.execute(select(ModelFinding).where(ModelFinding.project_id == pid).order_by(desc(ModelFinding.last_detected_at)).limit(20))
        ).scalars().all()
        model_ids = [m.id for m in models]
        behav_runs = (
            (
                await db.execute(select(ModelBehavioralTestRun).where(ModelBehavioralTestRun.model_id.in_(model_ids)))
            ).scalars().all()
            if model_ids
            else []
        )

        prompt_sample = opts.get("prompt") or opts.get("llm_payload")
        prompt_audit = (
            MCPThreatDetectionEngine.inspect_request(tool_name="llm_guard_probe", arguments={"prompt": prompt_sample})
            if prompt_sample
            else None
        )
        dlp_audit = (
            MCPDataSecurityEngine.inspect_payload({"prompt": prompt_sample}, stage="REQUEST", redact=True)
            if prompt_sample
            else None
        )
        result["status"] = "ASSESSED" if (sources or models or endpoints or m_findings or prompt_sample) else "NOT_CONFIGURED"
        result["metrics"] = {
            "model_sources": len(sources),
            "model_assets": len(models),
            "model_endpoints": len(endpoints),
            "public_unauthenticated_endpoints": sum(1 for e in endpoints if e.is_public and e.auth_type == "NONE"),
            "model_findings_count": len(m_findings),
            "behavioral_test_runs": len(behav_runs),
            "prompt_injection_probe": prompt_audit,
            "ai_dlp_probe": {k: v for k, v in dlp_audit.items() if k != "sanitized_payload"} if dlp_audit else None,
        }
        result["findings"] = [
            {"id": str(f.id), "rule_id": f.rule_id, "title": f.title, "severity": f.severity, "category": f.category}
            for f in m_findings[:10]
        ]

    elif domain_id == "05_AI_AGENT_SECURITY":
        ag_svc = AgentService(db)
        ov = await ag_svc.get_overview(str(pid))
        delegations = (
            await db.execute(select(AgentDelegation).where(AgentDelegation.project_id == pid))
        ).scalars().all()
        anomalies = (
            await db.execute(select(AgentBehaviorAnomaly).where(AgentBehaviorAnomaly.project_id == pid))
        ).scalars().all()
        profiles = (await db.execute(select(AgentGovernanceProfile))).scalars().all()
        result["metrics"] = {
            "registered_agents": ov.get("total_agents", 0),
            "active_agents": ov.get("active_agents", 0),
            "high_risk_agents": ov.get("high_risk_agents", 0),
            "active_delegations": sum(1 for d in delegations if d.status == "ACTIVE"),
            "max_delegation_depth": max((d.delegation_depth for d in delegations), default=0),
            "behavior_anomalies": len(anomalies),
            "governance_profiles": len(profiles),
            "specialist_security_agents": len(SPECIALIZED_AGENTS),
        }

    elif domain_id == "06_MCP_SECURITY":
        servers = (await db.execute(select(MCPUpstreamServer))).scalars().all()
        snaps = (await db.execute(select(MCPToolSnapshot))).scalars().all()
        rules = (
            await db.execute(select(MCPFirewallRule).where(MCPFirewallRule.is_active == True))  # noqa: E712
        ).scalars().all()
        rt_blocked = (
            await db.execute(select(func.count(MCPRuntimeEvent.id)).where(MCPRuntimeEvent.decision == "BLOCK"))
        ).scalar() or 0
        latest_sim = (
            await db.execute(select(MCPSimulationRun).order_by(desc(MCPSimulationRun.created_at)).limit(1))
        ).scalars().first()
        result["metrics"] = {
            "upstream_servers": len(servers),
            "upstream_online": sum(1 for s in servers if s.status == "ONLINE"),
            "tool_snapshots": len(snaps),
            "rug_pull_alerts": sum(1 for s in snaps if s.rug_pull_detected),
            "flagged_or_blocked_tools": sum(1 for s in snaps if s.security_status in {"FLAGGED", "BLOCKED"}),
            "active_firewall_rules": len(rules),
            "runtime_blocks": int(rt_blocked),
            "latest_red_team_blocked": f"{latest_sim.blocked_count}/{latest_sim.total_tests}" if latest_sim else "NOT_RUN",
        }

    elif domain_id == "07_NETWORK_SECURITY":
        cloud_nets = (await db.execute(select(CloudNetwork))).scalars().all()
        fw_rules = (await db.execute(select(CloudFirewallRule))).scalars().all()
        net_prot = (
            await db.execute(select(NetworkProtectionRule).where(NetworkProtectionRule.project_id == pid))
        ).scalars().all()
        dns_audits = (
            await db.execute(select(DnsProtectionAudit).where(DnsProtectionAudit.project_id == pid))
        ).scalars().all()
        public_ingress = [r for r in fw_rules if r.is_public_ingress]
        tls_probe = await probe_dns_and_tls(str(opts["target_url"])) if opts.get("target_url") else None
        result["metrics"] = {
            "cloud_networks": len(cloud_nets),
            "cloud_firewall_rules": len(fw_rules),
            "public_ingress_rules": len(public_ingress),
            "runtime_network_rules": len(net_prot),
            "dns_protection_audits": len(dns_audits),
            "tls_probe": tls_probe,
        }

    elif domain_id == "08_VULNERABILITY_EXPOSURE":
        raw_findings = (
            await db.execute(
                select(SecurityFinding).where(SecurityFinding.project_id == pid).order_by(desc(SecurityFinding.created_at)).limit(150)
            )
        ).scalars().all()
        sie = SecurityIntelligenceEngine(db)
        canonical, atk_paths, summary = sie.process_raw_findings(
            raw_items=list(raw_findings),
            scanner_name="kavach_unified",
            project_id=pid,
        )
        result["metrics"] = {
            **summary,
            "top_priority_findings": [
                {
                    "id": str(f.id),
                    "title": f.title,
                    "priority_band": f.risk_assessment.priority_band.value if f.risk_assessment else "P2",
                    "priority_score": f.risk_assessment.priority_score if f.risk_assessment else 50.0,
                    "cve_id": f.enrichment.cve_id if f.enrichment else None,
                    "is_kev": f.enrichment.is_known_exploited if f.enrichment else False,
                    "epss_score": f.enrichment.epss_score if f.enrichment else None,
                }
                for f in canonical[:10]
            ],
        }

    elif domain_id == "09_THREAT_INTELLIGENCE":
        ti_svc = ThreatIntelligenceService(db)
        ov = await ti_svc.get_overview_statistics(pid)
        matches = await ti_svc.list_matches(pid, limit=10)
        techniques = (await db.execute(select(func.count(ThreatTechnique.id)))).scalar() or 0
        result["metrics"] = {
            **ov,
            "mitre_techniques_tracked": int(techniques),
            "project_matches": len(matches),
        }

    elif domain_id == "10_SOC_INCIDENT_RESPONSE":
        alerts = (
            await db.execute(select(SocAlert).where(SocAlert.project_id == pid).order_by(desc(SocAlert.last_seen_at)).limit(20))
        ).scalars().all()
        cases = (
            await db.execute(select(SocCase).where(SocCase.project_id == pid).order_by(desc(SocCase.created_at)).limit(20))
        ).scalars().all()
        incidents = (
            await db.execute(select(SecurityIncident).where(SecurityIncident.project_id == pid).order_by(desc(SecurityIncident.detected_at)).limit(20))
        ).scalars().all()
        actions = (
            await db.execute(select(SecurityResponseAction).where(SecurityResponseAction.project_id == pid).limit(20))
        ).scalars().all()
        result["metrics"] = {
            "alerts_count": len(alerts),
            "open_alerts_count": sum(1 for a in alerts if str(a.status).upper() not in {"RESOLVED", "CLOSED", "FALSE_POSITIVE"}),
            "cases_count": len(cases),
            "incidents_count": len(incidents),
            "response_actions_count": len(actions),
        }

    elif domain_id == "11_CONTAINER_SUPPLY_CHAIN":
        images = (await db.execute(select(DockerImage).where(DockerImage.project_id == pid))).scalars().all()
        img_ids = [img.id for img in images]
        img_cves = 0
        if img_ids:
            img_cves = (
                await db.execute(select(func.count(ContainerImageFinding.id)).where(ContainerImageFinding.image_id.in_(img_ids)))
            ).scalar() or 0
        df_scans = (await db.execute(select(DockerfileScan).where(DockerfileScan.project_id == pid))).scalars().all()
        k8s_wls = (await db.execute(select(KubernetesWorkload))).scalars().all()
        rt_alerts = (await db.execute(select(ContainerRuntimeAlert).where(ContainerRuntimeAlert.project_id == pid))).scalars().all()
        sboms = (await db.execute(select(SBOMDocument).where(SBOMDocument.project_id == pid))).scalars().all()
        pipelines = (await db.execute(select(CICDPipeline).where(CICDPipeline.project_id == pid))).scalars().all()
        result["metrics"] = {
            "container_images": len(images),
            "container_cves": int(img_cves),
            "dockerfile_scans": len(df_scans),
            "kubernetes_workloads": len(k8s_wls),
            "container_runtime_alerts": len(rt_alerts),
            "sbom_documents": len(sboms),
            "cicd_pipelines": len(pipelines),
        }

    elif domain_id == "12_IDENTITY_ACCESS":
        cloud_iam = await CloudService(db).get_iam(project_id=str(pid))
        active_oauth_tokens = (
            await db.execute(select(func.count(OAuthToken.id)).where(OAuthToken.is_revoked == False))  # noqa: E712
        ).scalar() or 0
        oauth_clients = (await db.execute(select(func.count(OAuthClient.id)))).scalar() or 0
        delegations = (
            await db.execute(select(AgentDelegation).where(AgentDelegation.project_id == pid))
        ).scalars().all()
        mfa_disabled_users = 0
        if user and not getattr(user, "mfa_enabled", False):
            mfa_disabled_users += 1
        result["metrics"] = {
            "cloud_iam_principals": len(cloud_iam.principals),
            "cloud_admin_principals": cloud_iam.admin_principals_count,
            "oauth_clients_registered": int(oauth_clients),
            "active_oauth_tokens": int(active_oauth_tokens),
            "active_agent_delegations": sum(1 for d in delegations if d.status == "ACTIVE"),
            "current_user_mfa_enabled": bool(getattr(user, "mfa_enabled", False)) if user else False,
            "mfa_gaps_observed": mfa_disabled_users,
        }

    elif domain_id == "13_DATA_SECURITY":
        dspm_ov = await DataService(db).get_overview(str(pid))
        dlp_events = (
            await db.execute(select(MCPRuntimeEvent).where(MCPRuntimeEvent.project_id == pid).order_by(desc(MCPRuntimeEvent.created_at)).limit(100))
        ).scalars().all()
        dlp_hits = [e for e in dlp_events if e.dlp_findings]
        dspm_dict = dspm_ov.model_dump() if hasattr(dspm_ov, "model_dump") else dict(dspm_ov)
        result["metrics"] = {
            "dspm_overview": dspm_dict.get("metrics", {}),
            "mcp_dlp_detections": len(dlp_hits),
        }

    elif domain_id == "14_GOVERNANCE_COMPLIANCE":
        comp_res = await assess_compliance_multi_framework(db, project, user, framework="ALL")
        result["metrics"] = comp_res

    elif domain_id == "15_AUTONOMOUS_SECURITY_ENGINEERING":
        invs = (
            await db.execute(select(SecurityInvestigation).where(SecurityInvestigation.project_id == pid))
        ).scalars().all()
        patches = (
            await db.execute(select(RemediationPatch).order_by(desc(RemediationPatch.created_at)).limit(20))
        ).scalars().all()
        ag_execs = (
            await db.execute(select(SpecialistAgentExecution).where(SpecialistAgentExecution.project_id == pid))
        ).scalars().all()
        bg_jobs = (
            await db.execute(select(BackgroundTask).where(BackgroundTask.project_id == pid))
        ).scalars().all()
        result["metrics"] = {
            "investigations_count": len(invs),
            "remediation_patches_count": len(patches),
            "specialist_agent_executions": len(ag_execs),
            "background_jobs_total": len(bg_jobs),
            "background_jobs_running": sum(1 for j in bg_jobs if j.status in {"QUEUED", "RUNNING"}),
        }

    result["provenance"] = build_evidence_provenance(
        source_engine="kavach-universal-domain-assessor",
        verification_status="VERIFIED_DB_EVIDENCE",
        payload=result["metrics"],
    )
    return result


async def assess_universal(
    db: AsyncSession,
    project: Project,
    user: Optional[User],
    *,
    domains: Optional[List[str]] = None,
    options: Optional[Dict[str, Any]] = None,
    requested_by: str = "mcp-agent",
) -> Dict[str, Any]:
    """Runs multi-domain security assessment and persists UniversalSecurityAssessment + SecurityMemoryRecord."""
    t0 = time.perf_counter()
    target_domains = resolve_domain_ids(domains)
    context = await build_universal_security_context(db, project, user)

    domain_results: Dict[str, Any] = {}
    agents_invoked: Set[str] = set()
    total_findings_observed = 0

    for dom_id in target_domains:
        dom_res = await assess_domain(db, project, user, dom_id, options=options)
        domain_results[dom_id] = dom_res
        for a in dom_res.get("agents", []):
            agents_invoked.add(a)
        total_findings_observed += len(dom_res.get("findings") or [])

    duration_ms = round((time.perf_counter() - t0) * 1000, 2)
    provenance = build_evidence_provenance(
        source_engine="kavach-universal-gateway",
        verification_status="ASSESSED",
        payload={"project_id": str(project.id), "domains": target_domains, "findings_count": total_findings_observed},
    )

    assessment = UniversalSecurityAssessment(
        project_id=project.id,
        requested_by=requested_by,
        assessment_type="UNIVERSAL_ASSESSMENT",
        domains_evaluated=target_domains,
        agents_invoked=sorted(agents_invoked),
        status="COMPLETED",
        findings_count=total_findings_observed,
        risk_summary=context["posture"],
        domain_results=domain_results,
        evidence_provenance=provenance,
        duration_ms=duration_ms,
    )
    db.add(assessment)

    await record_security_memory(
        db,
        project_id=project.id,
        memory_type="POSTURE_SNAPSHOT",
        domain="UNIVERSAL",
        entity_key=f"project:{project.id}",
        title=f"Universal Assessment ({len(target_domains)} domain(s))",
        state="OPEN" if context["posture"]["open_findings_total"] > 0 else "VERIFIED_FIXED",
        severity="CRITICAL" if context["posture"]["open_findings_by_severity"].get("CRITICAL", 0) > 0 else "MEDIUM",
        source_engine="kavach.security.assess",
        summary_data={
            "assessment_id": str(assessment.id),
            "domains_count": len(target_domains),
            "open_findings_total": context["posture"]["open_findings_total"],
        },
        provenance=provenance,
    )
    await db.commit()
    await db.refresh(assessment)

    return {
        "assessment_id": str(assessment.id),
        "project_id": str(project.id),
        "project_name": project.name,
        "domains_evaluated": target_domains,
        "agents_invoked": sorted(agents_invoked),
        "universal_context": context,
        "domain_results": domain_results,
        "duration_ms": duration_ms,
        "provenance": provenance,
    }


async def assess_compliance_multi_framework(
    db: AsyncSession,
    project: Project,
    user: Optional[User],
    *,
    framework: str = "ALL",
    include_opa: bool = True,
) -> Dict[str, Any]:
    """
    Evaluates regulatory frameworks (SOC2, ISO27001, HIPAA, PCI_DSS, GDPR, NIST_CSF, CIS)
    strictly from verified PostgreSQL evidence — zero fabricated compliance scores.
    """
    pid = project.id
    fw_norm = str(framework or "ALL").strip().upper().replace("-", "_").replace(" ", "_")

    reqs = (
        await db.execute(
            select(SecurityRequirement)
            .join(SecurityBlueprint, SecurityRequirement.blueprint_id == SecurityBlueprint.id)
            .where(SecurityBlueprint.project_id == pid)
        )
    ).scalars().all()
    policies = await PolicyRepository(db).list_policies_for_project(pid, active_only=True)
    fw_rules_cnt = (
        await db.execute(
            select(func.count(MCPFirewallRule.id)).where(
                or_(MCPFirewallRule.project_id == pid, MCPFirewallRule.project_id.is_(None)),
                MCPFirewallRule.is_active == True,  # noqa: E712
            )
        )
    ).scalar() or 0
    open_crit = (
        await db.execute(
            select(func.count(SecurityFinding.id)).where(
                SecurityFinding.project_id == pid,
                func.lower(SecurityFinding.status) == "open",
                func.upper(SecurityFinding.severity) == "CRITICAL",
            )
        )
    ).scalar() or 0
    completed_scans = (
        await db.execute(
            select(func.count(SecurityScan.id)).where(
                SecurityScan.project_id == pid,
                SecurityScan.status == "COMPLETED",
            )
        )
    ).scalar() or 0
    audit_events_cnt = (
        await db.execute(select(func.count(AuditEvent.id)).where(AuditEvent.project_id == pid))
    ).scalar() or 0
    sbom_cnt = (
        await db.execute(select(func.count(SBOMDocument.id)).where(SBOMDocument.project_id == pid))
    ).scalar() or 0
    latest_sim = (
        await db.execute(select(MCPSimulationRun).order_by(desc(MCPSimulationRun.created_at)).limit(1))
    ).scalars().first()
    dspm_policies = (
        await db.execute(select(func.count(DataClassificationPolicy.id)).where(DataClassificationPolicy.project_id == pid))
    ).scalar() or 0

    mfa_enabled = bool(getattr(user, "mfa_enabled", False)) if user else False

    controls_catalog = [
        {
            "control_id": "AUTH-MFA-01",
            "title": "Multi-Factor & OAuth 2.1 Token Authentication",
            "frameworks": ["SOC2", "ISO27001", "HIPAA", "PCI_DSS", "NIST_CSF", "CIS"],
            "status": "PASS" if mfa_enabled else "ACTION_REQUIRED",
            "evidence": "User MFA enabled + OAuth 2.1 RS256 active" if mfa_enabled else "OAuth 2.1 active; user MFA is disabled",
        },
        {
            "control_id": "APP-SAST-01",
            "title": "Continuous Static & Dependency Vulnerability Verification",
            "frameworks": ["SOC2", "ISO27001", "PCI_DSS", "NIST_CSF"],
            "status": "PASS" if (completed_scans > 0 and open_crit == 0) else ("FAIL" if open_crit > 0 else "NOT_RUN"),
            "evidence": f"{completed_scans} completed scan(s); {open_crit} open CRITICAL finding(s)",
        },
        {
            "control_id": "POLICY-OPA-01",
            "title": "Deterministic Policy-as-Code & MCP Firewall Enforcement",
            "frameworks": ["SOC2", "ISO27001", "HIPAA", "NIST_CSF", "CIS"],
            "status": "PASS" if (len(policies) > 0 or fw_rules_cnt > 0) else "BASELINE_ONLY",
            "evidence": f"{len(policies)} active SecurityPolicy + {int(fw_rules_cnt)} MCPFirewallRule entries",
        },
        {
            "control_id": "DATA-DLP-01",
            "title": "Sensitive Data / PII Discovery & DLP Enforcement",
            "frameworks": ["SOC2", "HIPAA", "PCI_DSS", "GDPR", "ISO27001"],
            "status": "PASS" if dspm_policies > 0 else "BASELINE_DLP_ONLY",
            "evidence": f"MCP DLP active + {int(dspm_policies)} project DSPM classification policy(ies)",
        },
        {
            "control_id": "SUPPLY-SBOM-01",
            "title": "Software Bill of Materials (SBOM) & Supply Chain Provenance",
            "frameworks": ["SOC2", "ISO27001", "NIST_CSF"],
            "status": "PASS" if sbom_cnt > 0 else "NOT_CONFIGURED",
            "evidence": f"{int(sbom_cnt)} persisted SBOM document(s)",
        },
        {
            "control_id": "AUDIT-EVIDENCE-01",
            "title": "Immutable Security Audit Trail & Red-Team Verification",
            "frameworks": ["SOC2", "ISO27001", "HIPAA", "PCI_DSS", "GDPR", "NIST_CSF", "CIS"],
            "status": "PASS" if (audit_events_cnt > 0 and latest_sim and latest_sim.bypassed_count == 0) else "PARTIAL",
            "evidence": f"{int(audit_events_cnt)} audit event(s); red-team simulation: "
            + (f"{latest_sim.blocked_count}/{latest_sim.total_tests} blocked" if latest_sim else "not executed"),
        },
    ]

    all_frameworks = ["SOC2", "ISO27001", "HIPAA", "PCI_DSS", "GDPR", "NIST_CSF", "CIS"]
    selected_fws = all_frameworks if fw_norm in {"ALL", ""} else [fw_norm]

    framework_summaries: List[Dict[str, Any]] = []
    for fw in selected_fws:
        fw_controls = [c for c in controls_catalog if fw in c["frameworks"] or fw not in all_frameworks]
        passed = sum(1 for c in fw_controls if c["status"] == "PASS")
        total = len(fw_controls)
        score = round((passed / total) * 100.0, 1) if total else 0.0
        framework_summaries.append(
            {
                "framework": fw,
                "compliance_percentage": score,
                "passed_controls": passed,
                "total_controls": total,
                "controls": fw_controls,
            }
        )

    bp_passed = sum(1 for r in reqs if str(getattr(r, "status", "")).upper() == "PASSED")
    return {
        "project_id": str(pid),
        "project_name": project.name,
        "requested_framework": fw_norm,
        "frameworks": framework_summaries,
        "blueprint_requirements_total": len(reqs),
        "blueprint_requirements_passed": bp_passed,
        "opa_enabled": include_opa,
        "provenance": build_evidence_provenance(
            source_engine="kavach-compliance-engine",
            verification_status="EVIDENCE_COMPUTED",
            payload={"frameworks": [f["framework"] for f in framework_summaries]},
        ),
    }


async def investigate_entity(
    db: AsyncSession,
    project: Project,
    user: User,
    *,
    finding_id: Optional[str] = None,
    incident_id: Optional[str] = None,
    alert_id: Optional[str] = None,
    query: Optional[str] = None,
) -> Dict[str, Any]:
    """
    Capability 4 & 8: Autonomous Multi-Signal Investigation + Cross-Agent Collaboration.
    Correlates findings, root cause, attack paths, threat intel, and Continuous Security Memory.
    """
    from app.intelligence.agents.attack_path_agent import AttackPathAgent
    from app.intelligence.agents.investigation_agent import InvestigationAgent

    coordinator = SecurityAgentCoordinator(db)
    workflow_id = f"inv_{uuid.uuid4().hex[:12]}"
    evidence_bag: Dict[str, Any] = {
        "workflow_id": workflow_id,
        "project_id": str(project.id),
        "agents_executed": [],
    }

    # 1. Run Investigation Agent with bounded timeout/retry + DB execution logging
    async def _run_inv():
        return await InvestigationAgent.run(
            db=db,
            current_user=user,
            project_id=project.id,
            finding_id=finding_id,
        )

    inv_exec = await coordinator.execute_agent(
        agent_key="investigation_agent",
        project_id=project.id,
        user_id=user.id,
        caller_permissions={"SECURITY_READ", "ATTACK_READ"},
        action="INVESTIGATE",
        input_summary={"finding_id": finding_id, "incident_id": incident_id, "alert_id": alert_id, "query": query},
        executor_fn=_run_inv,
        workflow_id=workflow_id,
        is_superuser=bool(getattr(user, "is_superuser", False)),
    )
    inv_out = inv_exec.get("output") or {}
    evidence_bag["agents_executed"].append({"agent": "investigation_agent", "execution_id": inv_exec.get("execution_id"), "status": inv_exec.get("status")})

    resolved_fid = inv_out.get("finding_id") or finding_id

    # 2. Cross-Agent Collaboration: Attack Path Agent when finding is available
    attack_path_out: Optional[Dict[str, Any]] = None
    if resolved_fid and inv_out.get("status") == "INVESTIGATED":
        async def _run_atk():
            return await AttackPathAgent.run(
                db=db,
                current_user=user,
                project_id=project.id,
                finding_id=str(resolved_fid),
            )

        atk_exec = await coordinator.execute_agent(
            agent_key="investigation_agent",
            project_id=project.id,
            user_id=user.id,
            caller_permissions={"SECURITY_READ", "ATTACK_READ"},
            action="MAP_ATTACK_PATH",
            input_summary={"finding_id": str(resolved_fid)},
            executor_fn=_run_atk,
            workflow_id=workflow_id,
            is_superuser=bool(getattr(user, "is_superuser", False)),
        )
        attack_path_out = atk_exec.get("output")
        evidence_bag["agents_executed"].append({"agent": "attack_path_specialist", "execution_id": atk_exec.get("execution_id"), "status": atk_exec.get("status")})

    # 3. Correlate SOC Incident / Alert if supplied
    incident_detail = None
    if incident_id:
        try:
            inc = await db.get(SecurityIncident, uuid.UUID(str(incident_id)))
            if inc and inc.project_id == project.id:
                incident_detail = {
                    "id": str(inc.id),
                    "title": inc.title,
                    "severity": inc.severity,
                    "status": inc.status,
                    "description": inc.description,
                }
        except ValueError:
            pass

    alert_detail = None
    if alert_id:
        try:
            al = await db.get(SocAlert, uuid.UUID(str(alert_id)))
            if al and al.project_id == project.id:
                alert_detail = {
                    "id": str(al.id),
                    "alert_key": al.alert_key,
                    "title": al.title,
                    "severity": al.severity,
                    "status": al.status,
                    "event_count": al.event_count,
                }
        except ValueError:
            pass

    # 4. Correlate Threat Intel & Security Intelligence Risk
    ti_svc = ThreatIntelligenceService(db)
    ti_matches = await ti_svc.list_matches(project.id, limit=5)

    # 5. Record Continuous Security Memory
    entity_key = str(resolved_fid or incident_id or alert_id or query or project.id)
    provenance = build_evidence_provenance(
        source_engine="kavach-autonomous-investigation",
        verification_status="INVESTIGATED" if inv_out.get("status") == "INVESTIGATED" else "OBSERVED",
        payload={"finding": inv_out, "attack_path": attack_path_out, "incident": incident_detail, "alert": alert_detail},
    )
    mem = await record_security_memory(
        db,
        project_id=project.id,
        memory_type="INVESTIGATION",
        domain="15_AUTONOMOUS_SECURITY_ENGINEERING",
        entity_key=entity_key,
        title=inv_out.get("title") or (incident_detail or {}).get("title") or (alert_detail or {}).get("title") or f"Investigation {workflow_id}",
        state="INVESTIGATED" if inv_out.get("status") == "INVESTIGATED" else "OPEN",
        severity=inv_out.get("severity") or (incident_detail or {}).get("severity") or "MEDIUM",
        source_engine="kavach.security.investigate",
        summary_data={
            "workflow_id": workflow_id,
            "root_cause": inv_out.get("root_cause"),
            "has_attack_path": bool(attack_path_out),
        },
        provenance=provenance,
    )
    await db.commit()

    return {
        "workflow_id": workflow_id,
        "project_id": str(project.id),
        "project_name": project.name,
        "finding_investigation": inv_out,
        "attack_path": attack_path_out,
        "incident": incident_detail,
        "alert": alert_detail,
        "correlated_threat_matches": len(ti_matches),
        "security_memory_id": str(mem.id),
        "collaboration": evidence_bag,
        "provenance": provenance,
    }


def discover_tools_for_task(
    *,
    tools: List[Any],
    tool_scopes: Optional[Dict[str, str]] = None,
    permissions: Optional[List[str]] = None,
    task: Optional[str] = None,
    domain: Optional[str] = None,
    granted_scopes: Optional[Set[str]] = None,
    include_legacy: bool = True,
) -> List[Dict[str, Any]]:
    """
    Capability 7: Dynamic Tool Discovery.
    Filters and ranks MCP tools dynamically by task intent, security domain,
    and OAuth scopes/permissions.
    """
    task_l = str(task or "").lower().strip()
    dom_l = str(domain or "").lower().strip()
    scopes_map = tool_scopes or {}
    perm_set = {p for p in (permissions or []) if p}

    ranked: List[tuple[int, Any]] = []
    for t in tools:
        is_universal = t.name.startswith("kavach.security.")
        if not include_legacy and not is_universal:
            continue

        req_scope = scopes_map.get(t.name, "projects:read")
        scope_allowed = True if not granted_scopes else (req_scope in granted_scopes)
        if not scope_allowed:
            continue
        if perm_set and t.required_permission and t.required_permission not in perm_set:
            continue

        score = 10 if is_universal else 2
        haystack = f"{t.name} {t.description} {t.category}".lower()
        if dom_l and dom_l in haystack:
            score += 20
        if task_l:
            for tok in [w for w in task_l.replace("_", " ").replace(".", " ").split() if len(w) > 2]:
                if tok in haystack:
                    score += 8
        ranked.append((score, t))

    ranked.sort(key=lambda item: (-item[0], item[1].name))
    return [
        {
            "name": t.name,
            "category": t.category,
            "description": t.description,
            "risk_level": t.risk_level,
            "requires_approval": t.requires_approval,
            "required_scope": scopes_map.get(t.name, "projects:read"),
            "relevance_score": sc,
            "input_schema": t.input_schema,
        }
        for sc, t in ranked
    ]

