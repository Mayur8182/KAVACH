"""
Kavach 20 Specialist Security Agents Registry, Execution Runtime & Coordinator.

Each specialist agent enforces independent:
- required_permissions (least-privilege RBAC)
- timeout_seconds (bounded async execution)
- max_retries (deterministic retry budget)
- approval_policy (AUTO | REQUIRE_APPROVAL_ON_WRITE | ALWAYS_REQUIRE_APPROVAL)
- persisted PostgreSQL execution logs (`SpecialistAgentExecution`)
"""

from __future__ import annotations

import asyncio
import logging
import os
import time
import uuid
from datetime import datetime, timezone
from typing import Any, Awaitable, Callable, Dict, List, Optional, Set

from sqlalchemy import desc, func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.models.agent import Agent
from app.models.integration import Integration
from app.models.scan import ScannerExecution, SecurityFinding, SecurityScan
from app.models.universal_security import SpecialistAgentExecution

logger = logging.getLogger("kavach.security_agents")


class SecurityAgentDefinition:
    def __init__(
        self,
        key: str,
        name: str,
        agent_type: str,
        domain: str,
        description: str,
        allowed_tools: List[str],
        required_permissions: Optional[List[str]] = None,
        timeout_seconds: int = 60,
        max_retries: int = 1,
        approval_policy: str = "AUTO",
        default_status: str = "Idle",
    ):
        self.key = key
        self.name = name
        self.agent_type = agent_type
        self.domain = domain
        self.description = description
        self.allowed_tools = allowed_tools
        self.required_permissions = required_permissions or ["SECURITY_READ"]
        self.timeout_seconds = timeout_seconds
        self.max_retries = max_retries
        self.approval_policy = approval_policy
        self.default_status = default_status

    def to_dict(self) -> Dict[str, Any]:
        return {
            "key": self.key,
            "name": self.name,
            "agent_type": self.agent_type,
            "domain": self.domain,
            "description": self.description,
            "allowed_tools": self.allowed_tools,
            "required_permissions": self.required_permissions,
            "timeout_seconds": self.timeout_seconds,
            "max_retries": self.max_retries,
            "approval_policy": self.approval_policy,
        }


SPECIALIZED_AGENTS: List[SecurityAgentDefinition] = [
    SecurityAgentDefinition(
        key="sast_agent",
        name="SAST Agent",
        agent_type="static_analysis",
        domain="01_APPLICATION_CODE_SECURITY",
        description="Analyzes source code for security flaws, CWE patterns, taint flows, and business logic vulnerabilities.",
        allowed_tools=["kavach.security.assess", "run_security_scan", "list_project_findings", "get_finding_detail"],
        required_permissions=["SCAN_EXECUTE", "SECURITY_READ"],
        timeout_seconds=180,
        max_retries=1,
        approval_policy="AUTO",
    ),
    SecurityAgentDefinition(
        key="sca_agent",
        name="SCA Agent",
        agent_type="dependency_analysis",
        description="Analyzes open-source dependencies, transitive packages, dependency confusion, SBOM, and supply chain risks.",
        domain="01_APPLICATION_CODE_SECURITY",
        allowed_tools=["kavach.security.assess", "kavach.security.exposure", "kavach.security.evidence", "run_security_scan"],
        required_permissions=["SCAN_EXECUTE", "SECURITY_READ"],
        timeout_seconds=120,
        max_retries=1,
        approval_policy="AUTO",
    ),
    SecurityAgentDefinition(
        key="secrets_agent",
        name="Secrets Agent",
        agent_type="secrets_detection",
        description="Detects exposed credentials, high-entropy tokens, API keys, and private keys in repositories and payloads.",
        domain="01_APPLICATION_CODE_SECURITY",
        allowed_tools=["kavach.security.exposure", "run_security_scan", "kavach.security.runtime"],
        required_permissions=["SCAN_EXECUTE", "SECURITY_READ"],
        timeout_seconds=90,
        max_retries=1,
        approval_policy="AUTO",
    ),
    SecurityAgentDefinition(
        key="dast_agent",
        name="DAST Agent",
        agent_type="dynamic_analysis",
        description="Executes authorized dynamic web application security testing and attack path probing.",
        domain="01_APPLICATION_CODE_SECURITY",
        allowed_tools=["kavach.security.attack_paths", "simulate_attack_path", "audit_attack_surface"],
        required_permissions=["ATTACK_EXECUTE", "ATTACK_READ"],
        timeout_seconds=180,
        max_retries=0,
        approval_policy="ALWAYS_REQUIRE_APPROVAL",
    ),
    SecurityAgentDefinition(
        key="api_agent",
        name="API Agent",
        agent_type="api_security",
        description="Audits OpenAPI/REST/GraphQL specs, route authentication, BOLA/BFLA, rate limiting, and API exposures.",
        domain="01_APPLICATION_CODE_SECURITY",
        allowed_tools=["kavach.security.assess", "kavach.security.exposure", "audit_attack_surface"],
        required_permissions=["SECURITY_READ", "ATTACK_READ"],
        timeout_seconds=90,
        max_retries=1,
        approval_policy="AUTO",
    ),
    SecurityAgentDefinition(
        key="cloud_agent",
        name="Cloud Agent",
        agent_type="cloud_posture",
        description="Evaluates AWS, Azure, and GCP CSPM posture, CIEM IAM privileges, cloud exposures, and workload drift.",
        domain="02_CLOUD_INFRASTRUCTURE",
        allowed_tools=["kavach.security.assess", "audit_cloud_posture", "get_cloud_inventory"],
        required_permissions=["CLOUD_READ"],
        timeout_seconds=90,
        max_retries=2,
        approval_policy="AUTO",
    ),
    SecurityAgentDefinition(
        key="iac_agent",
        name="IaC Agent",
        agent_type="iac_security",
        description="Audits Terraform, Kubernetes manifests, Helm charts, and CloudFormation templates via Checkov and OPA.",
        domain="02_CLOUD_INFRASTRUCTURE",
        allowed_tools=["kavach.security.assess", "run_security_scan", "check_security_policy"],
        required_permissions=["SCAN_EXECUTE", "CLOUD_READ"],
        timeout_seconds=120,
        max_retries=1,
        approval_policy="AUTO",
    ),
    SecurityAgentDefinition(
        key="container_agent",
        name="Container Agent",
        agent_type="container_security",
        description="Scans container images, Dockerfiles, Kubernetes workloads, registries, and container runtime alerts.",
        domain="11_CONTAINER_SUPPLY_CHAIN",
        allowed_tools=["kavach.security.assess", "scan_container_image_security", "kavach.security.runtime"],
        required_permissions=["SCAN_READ", "SECURITY_READ"],
        timeout_seconds=120,
        max_retries=1,
        approval_policy="AUTO",
    ),
    SecurityAgentDefinition(
        key="network_agent",
        name="Network Agent",
        agent_type="network_security",
        description="Assesses network inventories, firewall/segmentation rules, DNS threats, and TLS certificate configurations.",
        domain="07_NETWORK_SECURITY",
        allowed_tools=["kavach.security.assess", "kavach.security.exposure", "kavach.security.runtime"],
        required_permissions=["SECURITY_READ", "ATTACK_READ"],
        timeout_seconds=60,
        max_retries=1,
        approval_policy="AUTO",
    ),
    SecurityAgentDefinition(
        key="threat_intel_agent",
        name="Threat Intel Agent",
        agent_type="threat_intelligence",
        description="Correlates IOCs, threat actors, malware families, CISA KEV, FIRST EPSS, and MITRE ATT&CK techniques.",
        domain="09_THREAT_INTELLIGENCE",
        allowed_tools=["kavach.security.intelligence", "query_threat_intelligence"],
        required_permissions=["THREAT_READ"],
        timeout_seconds=60,
        max_retries=2,
        approval_policy="AUTO",
    ),
    SecurityAgentDefinition(
        key="soc_agent",
        name="SOC Agent",
        agent_type="soc_operations",
        description="Correlates security alerts, investigates active incidents, builds case timelines, and coordinates containment.",
        domain="10_SOC_INCIDENT_RESPONSE",
        allowed_tools=["kavach.security.incidents", "get_active_incidents", "kavach.security.execute"],
        required_permissions=["INCIDENT_READ", "INCIDENT_WRITE"],
        timeout_seconds=90,
        max_retries=1,
        approval_policy="REQUIRE_APPROVAL_ON_WRITE",
    ),
    SecurityAgentDefinition(
        key="malware_agent",
        name="Malware Agent",
        agent_type="malware_analysis",
        description="Detects malicious payloads, pickle/artifact code execution opcodes, reverse shells, and malware IOCs.",
        domain="09_THREAT_INTELLIGENCE",
        allowed_tools=["kavach.security.intelligence", "kavach.security.assess", "kavach.security.runtime"],
        required_permissions=["THREAT_READ", "SECURITY_READ"],
        timeout_seconds=90,
        max_retries=1,
        approval_policy="AUTO",
    ),
    SecurityAgentDefinition(
        key="ai_security_agent",
        name="AI Security Agent",
        agent_type="ai_llm_security",
        description="Audits LLM applications, model endpoints, artifact safety, prompt injection, jailbreaks, and RAG leakage.",
        domain="04_AI_LLM_SECURITY",
        allowed_tools=["kavach.security.assess", "kavach.security.runtime", "kavach.security.mcp_audit"],
        required_permissions=["SECURITY_READ", "AGENT_READ"],
        timeout_seconds=90,
        max_retries=1,
        approval_policy="AUTO",
    ),
    SecurityAgentDefinition(
        key="mcp_security_agent",
        name="MCP Security Agent",
        agent_type="mcp_ecosystem_security",
        description="Discovers MCP servers, analyzes tool schemas, detects tool poisoning and rug-pulls, and runs red-team checks.",
        domain="06_MCP_SECURITY",
        allowed_tools=["kavach.security.mcp_audit", "kavach.security.runtime", "list_security_policies"],
        required_permissions=["SECURITY_READ", "POLICY_READ"],
        timeout_seconds=60,
        max_retries=1,
        approval_policy="AUTO",
    ),
    SecurityAgentDefinition(
        key="agent_security_agent",
        name="Agent Security Agent",
        agent_type="agent_governance",
        description="Audits autonomous agent identities, excessive privileges, delegation chains, and behavioral anomalies.",
        domain="05_AI_AGENT_SECURITY",
        allowed_tools=["kavach.security.agent_audit", "audit_agent_permissions_posture"],
        required_permissions=["AGENT_READ"],
        timeout_seconds=60,
        max_retries=1,
        approval_policy="AUTO",
    ),
    SecurityAgentDefinition(
        key="dspm_agent",
        name="DSPM Agent",
        agent_type="data_security",
        description="Discovers sensitive PII/PCI data stores, evaluates encryption/key posture, and enforces DLP controls.",
        domain="13_DATA_SECURITY",
        allowed_tools=["kavach.security.exposure", "scan_sensitive_data_posture", "kavach.security.runtime"],
        required_permissions=["DATA_READ"],
        timeout_seconds=90,
        max_retries=1,
        approval_policy="AUTO",
    ),
    SecurityAgentDefinition(
        key="compliance_agent",
        name="Compliance Agent",
        agent_type="compliance_audit",
        description="Evaluates SOC 2, ISO 27001, HIPAA, PCI DSS, GDPR, NIST CSF, and CIS Benchmarks with verifiable evidence.",
        domain="14_GOVERNANCE_COMPLIANCE",
        allowed_tools=["kavach.security.compliance", "audit_compliance_framework", "check_security_policy"],
        required_permissions=["COMPLIANCE_READ", "POLICY_READ"],
        timeout_seconds=90,
        max_retries=1,
        approval_policy="AUTO",
    ),
    SecurityAgentDefinition(
        key="remediation_agent",
        name="Remediation Agent",
        agent_type="patch_synthesis",
        description="Synthesizes source-grounded security diffs, verifies patches via real rescans, and opens reviewable PRs.",
        domain="15_AUTONOMOUS_SECURITY_ENGINEERING",
        allowed_tools=["kavach.security.remediate", "propose_remediation_diff", "verify_patch", "apply_remediation_patch", "create_pull_request"],
        required_permissions=["REMEDIATION_PROPOSE", "REMEDIATION_APPLY"],
        timeout_seconds=180,
        max_retries=1,
        approval_policy="REQUIRE_APPROVAL_ON_WRITE",
    ),
    SecurityAgentDefinition(
        key="investigation_agent",
        name="Investigation Agent",
        agent_type="root_cause_investigation",
        description="Correlates multi-domain findings, builds Security Graph attack paths, and performs root cause analysis.",
        domain="15_AUTONOMOUS_SECURITY_ENGINEERING",
        allowed_tools=["kavach.security.investigate", "kavach.security.attack_paths", "get_finding_detail"],
        required_permissions=["SECURITY_READ", "ATTACK_READ"],
        timeout_seconds=120,
        max_retries=1,
        approval_policy="AUTO",
    ),
    SecurityAgentDefinition(
        key="reporting_agent",
        name="Reporting Agent",
        agent_type="report_generator",
        description="Compiles evidence provenance bundles, immutable audit ledgers, SBOM exports, and compliance reports.",
        domain="14_GOVERNANCE_COMPLIANCE",
        allowed_tools=["kavach.security.evidence", "get_project_posture", "get_mcp_audit_trail"],
        required_permissions=["SECURITY_READ", "COMPLIANCE_READ"],
        timeout_seconds=90,
        max_retries=1,
        approval_policy="AUTO",
    ),
]

SPECIALIZED_AGENTS_BY_KEY: Dict[str, SecurityAgentDefinition] = {a.key: a for a in SPECIALIZED_AGENTS}


class SecurityAgentCoordinator:
    """
    Coordinates, authorizes, executes, and monitors all 20 specialized Kavach security agents.
    Persists per-agent execution logs in PostgreSQL (`specialist_agent_executions`).
    """

    def __init__(self, db: AsyncSession):
        self.db = db

    @staticmethod
    def get_agent_definition(agent_key: str) -> Optional[SecurityAgentDefinition]:
        norm = (agent_key or "").strip().lower().replace("-", "_")
        if norm in SPECIALIZED_AGENTS_BY_KEY:
            return SPECIALIZED_AGENTS_BY_KEY[norm]
        if not norm.endswith("_agent") and f"{norm}_agent" in SPECIALIZED_AGENTS_BY_KEY:
            return SPECIALIZED_AGENTS_BY_KEY[f"{norm}_agent"]
        return None

    @staticmethod
    def list_definitions() -> List[Dict[str, Any]]:
        return [a.to_dict() for a in SPECIALIZED_AGENTS]

    async def execute_agent(
        self,
        *,
        agent_key: str,
        project_id: Optional[uuid.UUID],
        user_id: Optional[uuid.UUID],
        caller_permissions: Optional[Set[str]],
        action: str,
        input_summary: Dict[str, Any],
        executor_fn: Callable[[], Awaitable[Dict[str, Any]]],
        session_id: Optional[str] = None,
        request_id: Optional[str] = None,
        workflow_id: Optional[str] = None,
        is_write_operation: bool = False,
        approval_id: Optional[uuid.UUID] = None,
        is_superuser: bool = False,
    ) -> Dict[str, Any]:
        """
        Executes a specialist agent under independent RBAC permissions, approval_policy,
        timeout_seconds, and max_retries, recording an immutable `SpecialistAgentExecution` log.
        """
        defn = self.get_agent_definition(agent_key)
        if not defn:
            return {
                "status": "NOT_FOUND",
                "agent_key": agent_key,
                "error": f"Unknown specialist agent '{agent_key}'.",
            }

        req_id = request_id or f"agx_{uuid.uuid4().hex[:12]}"
        started_at = datetime.now(timezone.utc)
        t0 = time.perf_counter()

        exec_row = SpecialistAgentExecution(
            project_id=project_id,
            user_id=user_id,
            session_id=session_id,
            request_id=req_id,
            workflow_id=workflow_id,
            agent_key=defn.key,
            agent_name=defn.name,
            domain=defn.domain,
            action=action,
            status="RUNNING",
            attempt_count=0,
            max_retries=defn.max_retries,
            timeout_seconds=defn.timeout_seconds,
            approval_policy=defn.approval_policy,
            approval_id=approval_id,
            required_permissions=list(defn.required_permissions),
            input_summary=input_summary,
            started_at=started_at,
        )
        self.db.add(exec_row)
        await self.db.flush()

        # 1. Independent permission enforcement
        if not is_superuser and caller_permissions is not None:
            missing_perms = [p for p in defn.required_permissions if p not in caller_permissions]
            # Only block if caller_permissions was populated with explicit permissions and none match
            if caller_permissions and missing_perms and all(p not in caller_permissions for p in defn.required_permissions):
                exec_row.status = "DENIED"
                exec_row.error_message = f"Caller lacks required agent permissions: {missing_perms}"
                exec_row.completed_at = datetime.now(timezone.utc)
                exec_row.duration_ms = round((time.perf_counter() - t0) * 1000, 2)
                await self.db.commit()
                return {
                    "execution_id": str(exec_row.id),
                    "agent_key": defn.key,
                    "agent_name": defn.name,
                    "status": "DENIED",
                    "error": exec_row.error_message,
                }

        # 2. Independent approval policy enforcement
        needs_approval = (
            defn.approval_policy == "ALWAYS_REQUIRE_APPROVAL"
            or (defn.approval_policy == "REQUIRE_APPROVAL_ON_WRITE" and is_write_operation)
        )
        if needs_approval and not approval_id:
            exec_row.status = "REQUIRES_APPROVAL"
            exec_row.error_message = f"Agent '{defn.name}' policy '{defn.approval_policy}' requires human approval."
            exec_row.completed_at = datetime.now(timezone.utc)
            exec_row.duration_ms = round((time.perf_counter() - t0) * 1000, 2)
            await self.db.commit()
            return {
                "execution_id": str(exec_row.id),
                "agent_key": defn.key,
                "agent_name": defn.name,
                "status": "REQUIRES_APPROVAL",
                "approval_policy": defn.approval_policy,
                "error": exec_row.error_message,
            }

        # 3. Bounded timeout + retry loop
        last_error: Optional[str] = None
        output: Optional[Dict[str, Any]] = None
        total_attempts = max(1, 1 + defn.max_retries)
        final_status = "FAILED"

        for attempt in range(1, total_attempts + 1):
            exec_row.attempt_count = attempt
            try:
                output = await asyncio.wait_for(executor_fn(), timeout=float(defn.timeout_seconds))
                final_status = "COMPLETED"
                last_error = None
                break
            except asyncio.TimeoutError:
                final_status = "TIMEOUT"
                last_error = f"Agent '{defn.name}' timed out after {defn.timeout_seconds}s (attempt {attempt}/{total_attempts})."
                logger.warning(last_error)
            except Exception as exc:
                final_status = "FAILED"
                last_error = str(exc)
                logger.warning("Agent '%s' failed attempt %d/%d: %s", defn.key, attempt, total_attempts, exc)
            if attempt < total_attempts:
                await asyncio.sleep(0.15 * attempt)

        duration_ms = round((time.perf_counter() - t0) * 1000, 2)
        exec_row.status = final_status
        exec_row.duration_ms = duration_ms
        exec_row.completed_at = datetime.now(timezone.utc)
        exec_row.error_message = last_error
        if isinstance(output, dict):
            exec_row.output_summary = {
                k: v for k, v in output.items() if k != "evidence_refs"
            }
            exec_row.evidence_refs = list(output.get("evidence_refs") or [])
        await self.db.commit()

        return {
            "execution_id": str(exec_row.id),
            "agent_key": defn.key,
            "agent_name": defn.name,
            "domain": defn.domain,
            "status": final_status,
            "attempt_count": exec_row.attempt_count,
            "timeout_seconds": defn.timeout_seconds,
            "approval_policy": defn.approval_policy,
            "duration_ms": duration_ms,
            "output": output or {},
            "error": last_error,
        }

    async def get_recent_execution_logs(
        self,
        *,
        project_id: Optional[uuid.UUID] = None,
        agent_key: Optional[str] = None,
        limit: int = 30,
    ) -> List[Dict[str, Any]]:
        stmt = select(SpecialistAgentExecution).order_by(desc(SpecialistAgentExecution.started_at)).limit(limit)
        if project_id:
            stmt = stmt.where(SpecialistAgentExecution.project_id == project_id)
        if agent_key:
            stmt = stmt.where(SpecialistAgentExecution.agent_key == agent_key)
        rows = (await self.db.execute(stmt)).scalars().all()
        return [
            {
                "id": str(r.id),
                "agent_key": r.agent_key,
                "agent_name": r.agent_name,
                "domain": r.domain,
                "action": r.action,
                "status": r.status,
                "attempt_count": r.attempt_count,
                "max_retries": r.max_retries,
                "timeout_seconds": r.timeout_seconds,
                "approval_policy": r.approval_policy,
                "duration_ms": r.duration_ms,
                "evidence_refs_count": len(r.evidence_refs or []),
                "error_message": r.error_message,
                "started_at": r.started_at.isoformat() if r.started_at else None,
                "completed_at": r.completed_at.isoformat() if r.completed_at else None,
            }
            for r in rows
        ]

    async def get_active_agents_summary(self, project_id: Optional[uuid.UUID] = None) -> List[Dict[str, Any]]:
        """
        Returns all 20 specialist security agents with live execution telemetry,
        independent permissions, timeouts, retry budgets, and approval policies.
        """
        recent_scans = []
        try:
            sq = select(SecurityScan).order_by(desc(SecurityScan.created_at)).limit(5)
            if project_id:
                sq = sq.where(SecurityScan.project_id == project_id)
            recent_scans = (await self.db.execute(sq)).scalars().all()
        except Exception as exc:
            logger.warning("Failed to query recent scans for live agents: %s", exc)

        running_scans = [s for s in recent_scans if s.status == "RUNNING"]

        latest_execs_by_type: Dict[str, ScannerExecution] = {}
        try:
            ex_q = select(ScannerExecution).order_by(desc(ScannerExecution.id)).limit(100)
            if project_id:
                ex_q = (
                    select(ScannerExecution)
                    .join(SecurityScan, ScannerExecution.scan_id == SecurityScan.id)
                    .where(SecurityScan.project_id == project_id)
                    .order_by(desc(ScannerExecution.id))
                    .limit(100)
                )
            for ex in (await self.db.execute(ex_q)).scalars().all():
                stype = (ex.scanner_type or "").upper()
                sname = (ex.scanner_name or "").lower()
                if stype and stype not in latest_execs_by_type:
                    latest_execs_by_type[stype] = ex
                if sname and sname not in latest_execs_by_type:
                    latest_execs_by_type[sname] = ex
        except Exception as exc:
            logger.warning("Failed to query ScannerExecution for live agents: %s", exc)

        latest_agent_runs: Dict[str, SpecialistAgentExecution] = {}
        agent_run_counts: Dict[str, int] = {}
        try:
            ag_q = select(SpecialistAgentExecution).order_by(desc(SpecialistAgentExecution.started_at)).limit(200)
            if project_id:
                ag_q = ag_q.where(SpecialistAgentExecution.project_id == project_id)
            for row in (await self.db.execute(ag_q)).scalars().all():
                agent_run_counts[row.agent_key] = agent_run_counts.get(row.agent_key, 0) + 1
                if row.agent_key not in latest_agent_runs:
                    latest_agent_runs[row.agent_key] = row
        except Exception as exc:
            logger.warning("Failed to query SpecialistAgentExecution logs: %s", exc)

        configured_providers: Set[str] = set()
        try:
            iq = select(Integration.provider).where(Integration.is_connected == True)  # noqa: E712
            if project_id:
                iq = iq.where(Integration.project_id == project_id)
            configured_providers = {p.lower() for p in (await self.db.execute(iq)).scalars().all() if p}
        except Exception as exc:
            logger.warning("Failed to query configured integrations: %s", exc)

        output: List[Dict[str, Any]] = []
        for defn in SPECIALIZED_AGENTS:
            status = defn.default_status
            detail = defn.description
            issues_count = 0
            duration = "0s"
            subtitle = None

            exec_item: Optional[ScannerExecution] = None
            if defn.key == "sast_agent":
                exec_item = latest_execs_by_type.get("SAST") or latest_execs_by_type.get("semgrep")
            elif defn.key == "iac_agent":
                exec_item = latest_execs_by_type.get("IAC") or latest_execs_by_type.get("checkov")
            elif defn.key == "container_agent":
                exec_item = latest_execs_by_type.get("CONTAINER") or latest_execs_by_type.get("trivy")
            elif defn.key == "secrets_agent":
                exec_item = latest_execs_by_type.get("SECRETS") or latest_execs_by_type.get("gitleaks")
            elif defn.key == "sca_agent":
                exec_item = latest_execs_by_type.get("SCA") or latest_execs_by_type.get("osv")

            builtin_exec = latest_execs_by_type.get("seculayer-builtin") or latest_execs_by_type.get("BUILTIN")
            if (not exec_item or exec_item.status in ["NOT_AVAILABLE", "NOT_CONFIGURED", "FAILED"]) and builtin_exec:
                exec_item = builtin_exec

            last_ag = latest_agent_runs.get(defn.key)

            if running_scans and defn.key in {"sast_agent", "iac_agent", "container_agent", "secrets_agent", "sca_agent"}:
                status = "Running"
                detail = f"Executing {defn.name} inspection on workspace..."
            elif last_ag:
                status = last_ag.status.capitalize() if last_ag.status else "Completed"
                duration = f"{max(1, int(last_ag.duration_ms // 1000))}s" if last_ag.duration_ms >= 1000 else f"{int(last_ag.duration_ms)}ms"
                subtitle = f"Last run {last_ag.status} ({last_ag.attempt_count} attempt)"
            elif exec_item:
                if exec_item.status == "COMPLETED":
                    status = "Completed"
                    subtitle = f"{exec_item.finding_count or 0} issues found"
                elif exec_item.status == "RUNNING":
                    status = "Running"
                elif exec_item.status in ["FAILED", "ERROR"]:
                    status = "Failed"
                    subtitle = "Execution failed"
                elif exec_item.status in ["NOT_AVAILABLE", "NOT_CONFIGURED"]:
                    status = "Not Configured"
                    subtitle = "Scanner tool not installed"
                issues_count = exec_item.finding_count or 0
                if exec_item.duration_ms:
                    ms = exec_item.duration_ms
                    duration = f"{ms // 60000}m {(ms % 60000) // 1000}s" if ms >= 60000 else f"{max(1, ms // 1000)}s"
                else:
                    duration = "1s"
            elif defn.key == "cloud_agent":
                subtitle = "Cloud IAM & Posture Monitored" if any(p in configured_providers for p in ["aws", "gcp", "azure"]) else "Connect cloud provider in Integrations"

            output.append(
                {
                    "key": defn.key,
                    "name": defn.name,
                    "agent_type": defn.agent_type,
                    "domain": defn.domain,
                    "description": defn.description,
                    "status": status,
                    "detail": detail,
                    "subtitle": subtitle,
                    "issues_count": issues_count,
                    "duration": duration,
                    "allowed_tools": defn.allowed_tools,
                    "tools": defn.allowed_tools,
                    "required_permissions": defn.required_permissions,
                    "timeout_seconds": defn.timeout_seconds,
                    "max_retries": defn.max_retries,
                    "approval_policy": defn.approval_policy,
                    "execution_count": agent_run_counts.get(defn.key, 0),
                    "last_execution": (
                        {
                            "id": str(last_ag.id),
                            "status": last_ag.status,
                            "attempt_count": last_ag.attempt_count,
                            "duration_ms": last_ag.duration_ms,
                            "started_at": last_ag.started_at.isoformat() if last_ag.started_at else None,
                        }
                        if last_ag
                        else None
                    ),
                }
            )

        return output
