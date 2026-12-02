import json
import logging
from typing import Any, List, Optional
try:
    from mcp.server.fastmcp import FastMCP as MCPServer
except ImportError:
    class MCPServer:
        def __init__(self, name: str = "mock-mcp"):
            self.name = name

        def tool(self, *args, **kwargs):
            def _decorator(fn):
                return fn
            return _decorator

from app.core.database import get_session_factory
from app.mcp.gateway import MCPGateway
from app.mcp.registry import default_tool_registry

logger = logging.getLogger("secure-control-plane.mcp")


def create_mcp_server(name: str = "secure-control-plane-mcp") -> MCPServer:
    """
    Creates and configures an official Model Context Protocol server using
    the official Python MCP 2.x SDK (MCPServer).
    Wired directly into our secure MCPGateway pipeline.
    """
    server = MCPServer(name)

    # 0. list_projects tool (Phase 1)
    @server.tool(
        name="list_projects",
        description="List all verified security projects owned by the authenticated user with pagination and tenant isolation.",
    )
    async def list_projects(session_id: str, limit: int = 20, offset: int = 0) -> str:
        factory = get_session_factory()
        async with factory() as db:
            gateway = MCPGateway(db)
            import uuid
            res = await gateway.invoke_tool(
                session_id=uuid.UUID(session_id),
                tool_name="list_projects",
                arguments={"limit": limit, "offset": offset},
            )
            return json.dumps(res.model_dump(), default=str)

    # 1. get_project tool
    @server.tool(
        name="get_project",
        description="Retrieve verified project details and configuration from the security control plane.",
    )
    async def get_project(project_id: str, session_id: str) -> str:
        factory = get_session_factory()
        async with factory() as db:
            gateway = MCPGateway(db)
            import uuid
            res = await gateway.invoke_tool(
                session_id=uuid.UUID(session_id),
                tool_name="get_project",
                arguments={"project_id": project_id},
            )
            return json.dumps(res.model_dump(), default=str)

    # 2. get_security_blueprint tool
    @server.tool(
        name="get_security_blueprint",
        description="Retrieve the active dynamic security blueprint and requirements for the project.",
    )
    async def get_security_blueprint(project_id: str, session_id: str) -> str:
        factory = get_session_factory()
        async with factory() as db:
            gateway = MCPGateway(db)
            import uuid
            res = await gateway.invoke_tool(
                session_id=uuid.UUID(session_id),
                tool_name="get_security_blueprint",
                arguments={"project_id": project_id},
            )
            return json.dumps(res.model_dump(), default=str)

    # 3. get_security_requirements tool
    @server.tool(
        name="get_security_requirements",
        description="Retrieve active security blueprint requirements for compliance tracking.",
    )
    async def get_security_requirements(project_id: str, session_id: str) -> str:
        factory = get_session_factory()
        async with factory() as db:
            gateway = MCPGateway(db)
            import uuid
            res = await gateway.invoke_tool(
                session_id=uuid.UUID(session_id),
                tool_name="get_security_requirements",
                arguments={"project_id": project_id},
            )
            return json.dumps(res.model_dump(), default=str)

    # 4. run_security_scan tool
    @server.tool(
        name="run_security_scan",
        description="Execute real security verification tools (Semgrep, Gitleaks, OSV, Trivy, Checkov) against project target.",
    )
    async def run_security_scan(
        project_id: str,
        session_id: str,
        target_path: Optional[str] = None,
        scanners: Optional[List[str]] = None,
    ) -> str:
        factory = get_session_factory()
        async with factory() as db:
            gateway = MCPGateway(db)
            import uuid
            res = await gateway.invoke_tool(
                session_id=uuid.UUID(session_id),
                tool_name="run_security_scan",
                arguments={
                    "project_id": project_id,
                    "target_path": target_path,
                    "scanners": scanners,
                },
            )
            return json.dumps(res.model_dump(), default=str)

    # 5. security_check tool
    @server.tool(
        name="security_check",
        description="Perform a complete security verification check combining scanners and policy evaluation.",
    )
    async def security_check(
        project_id: str,
        session_id: str,
        target_path: Optional[str] = None,
    ) -> str:
        factory = get_session_factory()
        async with factory() as db:
            gateway = MCPGateway(db)
            import uuid
            res = await gateway.invoke_tool(
                session_id=uuid.UUID(session_id),
                tool_name="security_check",
                arguments={
                    "project_id": project_id,
                    "target_path": target_path,
                },
            )
            return json.dumps(res.model_dump(), default=str)

    # 6. get_scan tool
    @server.tool(
        name="get_scan",
        description="Retrieve detailed scan findings, evidence, and requirement verification results.",
    )
    async def get_scan(scan_id: str, session_id: str) -> str:
        factory = get_session_factory()
        async with factory() as db:
            gateway = MCPGateway(db)
            import uuid
            res = await gateway.invoke_tool(
                session_id=uuid.UUID(session_id),
                tool_name="get_scan",
                arguments={"scan_id": scan_id},
            )
            return json.dumps(res.model_dump(), default=str)

    # 7. check_security_policy tool
    @server.tool(
        name="check_security_policy",
        description="Query the deterministic Step 7 Policy Engine for an Allow/Warn/Block/Require_Approval decision.",
    )
    async def check_security_policy(
        project_id: str,
        operation: str,
        session_id: str,
        resource: Optional[dict] = None,
    ) -> str:
        factory = get_session_factory()
        async with factory() as db:
            gateway = MCPGateway(db)
            import uuid
            res = await gateway.invoke_tool(
                session_id=uuid.UUID(session_id),
                tool_name="check_security_policy",
                arguments={
                    "project_id": project_id,
                    "operation": operation,
                    "resource": resource or {},
                },
            )
            return json.dumps(res.model_dump(), default=str)

    # 8. get_github_repository tool
    @server.tool(
        name="get_github_repository",
        description="Retrieve linked GitHub repository metadata for the project.",
    )
    async def get_github_repository(project_id: str, session_id: str) -> str:
        factory = get_session_factory()
        async with factory() as db:
            gateway = MCPGateway(db)
            import uuid
            res = await gateway.invoke_tool(
                session_id=uuid.UUID(session_id),
                tool_name="get_github_repository",
                arguments={"project_id": project_id},
            )
            return json.dumps(res.model_dump(), default=str)

    # 9. get_pull_request tool
    @server.tool(
        name="get_pull_request",
        description="Retrieve pull request security and commit details.",
    )
    async def get_pull_request(pr_number: int, session_id: str) -> str:
        factory = get_session_factory()
        async with factory() as db:
            gateway = MCPGateway(db)
            import uuid
            res = await gateway.invoke_tool(
                session_id=uuid.UUID(session_id),
                tool_name="get_pull_request",
                arguments={"pr_number": pr_number},
            )
            return json.dumps(res.model_dump(), default=str)

    # 10. get_file_content tool
    @server.tool(
        name="get_file_content",
        description="Retrieve real source file contents from the connected GitHub repository.",
    )
    async def get_file_content(
        file_path: str,
        session_id: str,
        ref: Optional[str] = None,
        project_id: Optional[str] = None,
    ) -> str:
        factory = get_session_factory()
        async with factory() as db:
            gateway = MCPGateway(db)
            import uuid
            res = await gateway.invoke_tool(
                session_id=uuid.UUID(session_id),
                tool_name="get_file_content",
                arguments={"file_path": file_path, "ref": ref, "project_id": project_id},
            )
            return json.dumps(res.model_dump(), default=str)

    # 11. create_branch tool
    @server.tool(
        name="create_branch",
        description="Create a remediation branch on the connected GitHub repository.",
    )
    async def create_branch(
        branch_name: str,
        session_id: str,
        base_branch: Optional[str] = None,
        project_id: Optional[str] = None,
    ) -> str:
        factory = get_session_factory()
        async with factory() as db:
            gateway = MCPGateway(db)
            import uuid
            res = await gateway.invoke_tool(
                session_id=uuid.UUID(session_id),
                tool_name="create_branch",
                arguments={"branch_name": branch_name, "base_branch": base_branch, "project_id": project_id},
            )
            return json.dumps(res.model_dump(), default=str)

    # 12. apply_remediation_patch tool
    @server.tool(
        name="apply_remediation_patch",
        description="Apply and commit a verified remediation patch onto a GitHub remediation branch.",
    )
    async def apply_remediation_patch(
        file_path: str,
        branch: str,
        session_id: str,
        patch: Optional[str] = None,
        patched_content: Optional[str] = None,
        project_id: Optional[str] = None,
    ) -> str:
        factory = get_session_factory()
        async with factory() as db:
            gateway = MCPGateway(db)
            import uuid
            res = await gateway.invoke_tool(
                session_id=uuid.UUID(session_id),
                tool_name="apply_remediation_patch",
                arguments={
                    "file_path": file_path,
                    "branch": branch,
                    "patch": patch,
                    "patched_content": patched_content,
                    "project_id": project_id,
                },
            )
            return json.dumps(res.model_dump(), default=str)

    # 13. verify_patch tool
    @server.tool(
        name="verify_patch",
        description="Run syntax and security scanner verification on patched source before opening a PR.",
    )
    async def verify_patch(
        file_path: str,
        session_id: str,
        branch: Optional[str] = None,
        patched_content: Optional[str] = None,
        rule_id: Optional[str] = None,
    ) -> str:
        factory = get_session_factory()
        async with factory() as db:
            gateway = MCPGateway(db)
            import uuid
            res = await gateway.invoke_tool(
                session_id=uuid.UUID(session_id),
                tool_name="verify_patch",
                arguments={
                    "file_path": file_path,
                    "branch": branch,
                    "patched_content": patched_content,
                    "rule_id": rule_id,
                },
            )
            return json.dumps(res.model_dump(), default=str)

    # 14. create_pull_request tool
    @server.tool(
        name="create_pull_request",
        description="Open a reviewable GitHub Pull Request from a verified remediation branch.",
    )
    async def create_pull_request(
        head_branch: str,
        title: str,
        session_id: str,
        base_branch: Optional[str] = None,
        body: Optional[str] = None,
    ) -> str:
        factory = get_session_factory()
        async with factory() as db:
            gateway = MCPGateway(db)
            import uuid
            res = await gateway.invoke_tool(
                session_id=uuid.UUID(session_id),
                tool_name="create_pull_request",
                arguments={
                    "head_branch": head_branch,
                    "base_branch": base_branch,
                    "title": title,
                    "body": body,
                },
            )
            return json.dumps(res.model_dump(), default=str)

    # 15. list_github_repositories tool
    @server.tool(
        name="list_github_repositories",
        description="List all connected GitHub repositories and App installations accessible in Kavach.",
    )
    async def list_github_repositories(session_id: str, project_id: Optional[str] = None, sync_live: bool = False) -> str:
        factory = get_session_factory()
        async with factory() as db:
            gateway = MCPGateway(db)
            import uuid
            res = await gateway.invoke_tool(
                session_id=uuid.UUID(session_id),
                tool_name="list_github_repositories",
                arguments={"project_id": project_id, "sync_live": sync_live},
            )
            return json.dumps(res.model_dump(), default=str)

    # 16. list_pull_requests tool
    @server.tool(
        name="list_pull_requests",
        description="List Pull Requests for the active project's connected repository.",
    )
    async def list_pull_requests(session_id: str, project_id: Optional[str] = None, state: str = "open") -> str:
        factory = get_session_factory()
        async with factory() as db:
            gateway = MCPGateway(db)
            import uuid
            res = await gateway.invoke_tool(
                session_id=uuid.UUID(session_id),
                tool_name="list_pull_requests",
                arguments={"project_id": project_id, "state": state},
            )
            return json.dumps(res.model_dump(), default=str)

    # 17. get_finding_detail tool
    @server.tool(
        name="get_finding_detail",
        description="Retrieve full finding evidence, snippet, CWE/OWASP metadata, and persisted patches.",
    )
    async def get_finding_detail(finding_id: str, session_id: str, project_id: Optional[str] = None) -> str:
        factory = get_session_factory()
        async with factory() as db:
            gateway = MCPGateway(db)
            import uuid
            res = await gateway.invoke_tool(
                session_id=uuid.UUID(session_id),
                tool_name="get_finding_detail",
                arguments={"finding_id": finding_id, "project_id": project_id},
            )
            return json.dumps(res.model_dump(), default=str)

    # 18. update_finding_status tool
    @server.tool(
        name="update_finding_status",
        description="Triage a finding status ('open', 'ignored', 'false_positive', 'accepted_risk') with reason.",
    )
    async def update_finding_status(finding_id: str, status: str, session_id: str, reason: str = "", project_id: Optional[str] = None) -> str:
        factory = get_session_factory()
        async with factory() as db:
            gateway = MCPGateway(db)
            import uuid
            res = await gateway.invoke_tool(
                session_id=uuid.UUID(session_id),
                tool_name="update_finding_status",
                arguments={"finding_id": finding_id, "status": status, "reason": reason, "project_id": project_id},
            )
            return json.dumps(res.model_dump(), default=str)

    # 19. list_security_policies tool
    @server.tool(
        name="list_security_policies",
        description="List active project security policies and deterministic MCP Firewall / OPA rules.",
    )
    async def list_security_policies(session_id: str, project_id: Optional[str] = None, active_only: bool = False) -> str:
        factory = get_session_factory()
        async with factory() as db:
            gateway = MCPGateway(db)
            import uuid
            res = await gateway.invoke_tool(
                session_id=uuid.UUID(session_id),
                tool_name="list_security_policies",
                arguments={"project_id": project_id, "active_only": active_only},
            )
            return json.dumps(res.model_dump(), default=str)

    # 20. generate_security_blueprint tool
    @server.tool(
        name="generate_security_blueprint",
        description="Generate a dynamic Security Blueprint and tailored requirements for the project.",
    )
    async def generate_security_blueprint(session_id: str, project_id: Optional[str] = None, intent_summary: Optional[str] = None) -> str:
        factory = get_session_factory()
        async with factory() as db:
            gateway = MCPGateway(db)
            import uuid
            res = await gateway.invoke_tool(
                session_id=uuid.UUID(session_id),
                tool_name="generate_security_blueprint",
                arguments={"project_id": project_id, "intent_summary": intent_summary},
            )
            return json.dumps(res.model_dump(), default=str)

    # 21. update_project, invite_member, list_members, reports, decide_approval, capture_dashboard_screenshot
    @server.tool(name="update_project", description="Configure or update authorized Kavach project metadata.")
    async def update_project(
        session_id: str,
        project_id: Optional[str] = None,
        name: Optional[str] = None,
        description: Optional[str] = None,
        environment: Optional[str] = None,
        default_branch: Optional[str] = None,
        repository_url: Optional[str] = None,
    ) -> str:
        return await _invoke_universal(
            session_id,
            "update_project",
            {
                "project_id": project_id,
                "name": name,
                "description": description,
                "environment": environment,
                "default_branch": default_branch,
                "repository_url": repository_url,
            },
        )

    @server.tool(name="invite_member", description="Invite a user by email and assign a workspace/project role.")
    async def invite_member(
        email: str,
        session_id: str,
        role: str = "member",
        project_id: Optional[str] = None,
        message: Optional[str] = None,
    ) -> str:
        return await _invoke_universal(
            session_id,
            "invite_member",
            {"email": email, "role": role, "project_id": project_id, "message": message},
        )

    @server.tool(name="list_members", description="List active organization members and pending invitations.")
    async def list_members(session_id: str, project_id: Optional[str] = None) -> str:
        return await _invoke_universal(session_id, "list_members", {"project_id": project_id})

    @server.tool(name="list_reports", description="List persisted original Kavach dashboard reports and report templates.")
    async def list_reports(session_id: str, project_id: Optional[str] = None, repository: Optional[str] = None, limit: int = 20) -> str:
        return await _invoke_universal(session_id, "list_reports", {"project_id": project_id, "repository": repository, "limit": limit})

    @server.tool(name="generate_report", description="Generate and persist an original Kavach dashboard security report (PDF, CSV, JSON, HTML, SARIF).")
    async def generate_report(
        session_id: str,
        project_id: Optional[str] = None,
        report_id: str = "KAV-RPT-01",
        format: str = "PDF",
        repository: Optional[str] = None,
        branch: Optional[str] = None,
    ) -> str:
        return await _invoke_universal(
            session_id,
            "generate_report",
            {"project_id": project_id, "report_id": report_id, "format": format, "repository": repository, "branch": branch},
        )

    @server.tool(name="download_report", description="Download/export the original Kavach dashboard scan report in PDF, CSV, JSON, HTML, or SARIF.")
    async def download_report(
        session_id: str,
        report_uuid: Optional[str] = None,
        report_id: str = "KAV-RPT-01",
        format: str = "PDF",
        project_id: Optional[str] = None,
        repository: Optional[str] = None,
        generate_fresh: bool = False,
        include_base64: bool = False,
    ) -> str:
        return await _invoke_universal(
            session_id,
            "download_report",
            {
                "report_uuid": report_uuid,
                "report_id": report_id,
                "format": format,
                "project_id": project_id,
                "repository": repository,
                "generate_fresh": generate_fresh,
                "include_base64": include_base64,
            },
        )

    @server.tool(name="decide_approval", description="Approve or reject a pending SecurityApproval request after explicit human confirmation.")
    async def decide_approval(
        approval_id: str,
        decision: str,
        confirm_human_decision: bool,
        session_id: str,
        notes: Optional[str] = None,
    ) -> str:
        return await _invoke_universal(
            session_id,
            "decide_approval",
            {
                "approval_id": approval_id,
                "decision": decision,
                "confirm_human_decision": confirm_human_decision,
                "notes": notes,
            },
        )

    @server.tool(name="capture_dashboard_screenshot", description="Capture a real live screenshot of the Kavach Dashboard alongside scan status and execution logs.")
    async def capture_dashboard_screenshot(
        session_id: str,
        view: str = "code",
        path: Optional[str] = None,
        project_id: Optional[str] = None,
        full_page: bool = False,
    ) -> str:
        return await _invoke_universal(
            session_id,
            "capture_dashboard_screenshot",
            {"view": view, "path": path, "project_id": project_id, "full_page": full_page},
        )

    # ── 14 Composable Universal Security MCP Tools (15 Domains, 20 Specialist Agents) ──

    async def _invoke_universal(session_id: str, tool_name: str, arguments: dict) -> str:
        factory = get_session_factory()
        async with factory() as db:
            gateway = MCPGateway(db)
            import uuid
            clean_args = {k: v for k, v in arguments.items() if v is not None}
            res = await gateway.invoke_tool(
                session_id=uuid.UUID(session_id),
                tool_name=tool_name,
                arguments=clean_args,
            )
            return json.dumps(res.model_dump(), default=str)

    @server.tool(
        name="kavach.security.assess",
        description="Universal security assessment across all 15 security domains, context, dynamic blueprint, engines, and tool discovery.",
    )
    async def kavach_security_assess(
        session_id: str,
        operation: str = "full",
        project_id: Optional[str] = None,
        domain: Optional[str] = None,
        domains: Optional[List[str]] = None,
        task: Optional[str] = None,
        include_legacy: bool = True,
    ) -> str:
        return await _invoke_universal(
            session_id,
            "kavach.security.assess",
            {"operation": operation, "project_id": project_id, "domain": domain, "domains": domains, "task": task, "include_legacy": include_legacy},
        )

    @server.tool(
        name="kavach.security.investigate",
        description="Run cross-agent security investigation correlating findings, attack paths, threat intel, and security memory.",
    )
    async def kavach_security_investigate(
        session_id: str,
        operation: str = "finding",
        project_id: Optional[str] = None,
        finding_id: Optional[str] = None,
        incident_id: Optional[str] = None,
        alert_id: Optional[str] = None,
        query: Optional[str] = None,
    ) -> str:
        return await _invoke_universal(
            session_id,
            "kavach.security.investigate",
            {"operation": operation, "project_id": project_id, "finding_id": finding_id, "incident_id": incident_id, "alert_id": alert_id, "query": query},
        )

    @server.tool(
        name="kavach.security.remediate",
        description="Propose source-grounded diffs, verify patches via real scanner execution, check remediation history, or HITL-gated apply/PR.",
    )
    async def kavach_security_remediate(
        session_id: str,
        operation: str = "propose",
        project_id: Optional[str] = None,
        finding_id: Optional[str] = None,
        file_path: Optional[str] = None,
        rule_id: Optional[str] = None,
        branch: Optional[str] = None,
        branch_name: Optional[str] = None,
        original_content: Optional[str] = None,
        patched_content: Optional[str] = None,
        patch: Optional[str] = None,
        file_content: Optional[str] = None,
        title: Optional[str] = None,
        body: Optional[str] = None,
        approval_id: Optional[str] = None,
    ) -> str:
        return await _invoke_universal(
            session_id,
            "kavach.security.remediate",
            {
                "operation": operation,
                "project_id": project_id,
                "finding_id": finding_id,
                "file_path": file_path,
                "rule_id": rule_id,
                "branch": branch,
                "branch_name": branch_name,
                "original_content": original_content,
                "patched_content": patched_content,
                "patch": patch,
                "file_content": file_content,
                "title": title,
                "body": body,
                "approval_id": approval_id,
            },
        )

    @server.tool(
        name="kavach.security.exposure",
        description="Discover and assess external attack surface, DNS/TLS config, CVE/KEV/EPSS exposures, secrets, DSPM, and SBOM supply chain.",
    )
    async def kavach_security_exposure(
        session_id: str,
        operation: str = "summary",
        project_id: Optional[str] = None,
        target: Optional[str] = None,
        target_url: Optional[str] = None,
        domain: Optional[str] = None,
    ) -> str:
        return await _invoke_universal(
            session_id,
            "kavach.security.exposure",
            {"operation": operation, "project_id": project_id, "target": target, "target_url": target_url, "domain": domain},
        )

    @server.tool(
        name="kavach.security.attack_paths",
        description="Map attack paths across findings, graph nodes/edges, and identity privileges, or run HITL-gated DAST simulation.",
    )
    async def kavach_security_attack_paths(
        session_id: str,
        operation: str = "discover",
        project_id: Optional[str] = None,
        target_url: Optional[str] = None,
        scan_profile: Optional[str] = None,
        approval_id: Optional[str] = None,
    ) -> str:
        return await _invoke_universal(
            session_id,
            "kavach.security.attack_paths",
            {"operation": operation, "project_id": project_id, "target_url": target_url, "scan_profile": scan_profile, "approval_id": approval_id},
        )

    @server.tool(
        name="kavach.security.intelligence",
        description="Query threat intelligence, CVE/KEV/EPSS metrics, MITRE ATT&CK techniques, threat actors, and malware indicators.",
    )
    async def kavach_security_intelligence(
        session_id: str,
        operation: str = "overview",
        project_id: Optional[str] = None,
        query: Optional[str] = None,
    ) -> str:
        return await _invoke_universal(
            session_id,
            "kavach.security.intelligence",
            {"operation": operation, "project_id": project_id, "query": query},
        )

    @server.tool(
        name="kavach.security.compliance",
        description="Assess compliance across SOC 2, ISO 27001, HIPAA, PCI DSS, GDPR, NIST CSF, CIS Benchmarks, or evaluate OPA/Rego policies.",
    )
    async def kavach_security_compliance(
        session_id: str,
        operation: str = "assess",
        project_id: Optional[str] = None,
        framework: Optional[str] = None,
        rego_policy: Optional[str] = None,
        input_payload: Optional[dict] = None,
    ) -> str:
        return await _invoke_universal(
            session_id,
            "kavach.security.compliance",
            {"operation": operation, "project_id": project_id, "framework": framework, "rego_policy": rego_policy, "input_payload": input_payload},
        )

    @server.tool(
        name="kavach.security.agent_audit",
        description="Audit autonomous AI agents, 20 specialist agents, permissions, timeouts, retries, delegation chains, and execution logs.",
    )
    async def kavach_security_agent_audit(
        session_id: str,
        operation: str = "audit_agents",
        project_id: Optional[str] = None,
        agent_key: Optional[str] = None,
    ) -> str:
        return await _invoke_universal(
            session_id,
            "kavach.security.agent_audit",
            {"operation": operation, "project_id": project_id, "agent_key": agent_key},
        )

    @server.tool(
        name="kavach.security.mcp_audit",
        description="Audit MCP servers, tool schemas, source code, rug-pull hashes, firewall rules, and 6-vector red-team simulations.",
    )
    async def kavach_security_mcp_audit(
        session_id: str,
        operation: str = "inventory",
        project_id: Optional[str] = None,
        source_path: Optional[str] = None,
    ) -> str:
        return await _invoke_universal(
            session_id,
            "kavach.security.mcp_audit",
            {"operation": operation, "project_id": project_id, "source_path": source_path},
        )

    @server.tool(
        name="kavach.security.runtime",
        description="Inspect runtime security telemetry, bidirectional DLP inspection/redaction, container runtime posture, and OTEL evidence.",
    )
    async def kavach_security_runtime(
        session_id: str,
        operation: str = "overview",
        project_id: Optional[str] = None,
        payload: Optional[Any] = None,
        stage: str = "RESPONSE",
        redact: bool = True,
        limit: int = 30,
    ) -> str:
        return await _invoke_universal(
            session_id,
            "kavach.security.runtime",
            {"operation": operation, "project_id": project_id, "payload": payload, "stage": stage, "redact": redact, "limit": limit},
        )

    @server.tool(
        name="kavach.security.incidents",
        description="Inspect SOC incidents, correlated alerts, investigation cases, and deterministic containment action state.",
    )
    async def kavach_security_incidents(
        session_id: str,
        operation: str = "list_incidents",
        project_id: Optional[str] = None,
        limit: int = 25,
    ) -> str:
        return await _invoke_universal(
            session_id,
            "kavach.security.incidents",
            {"operation": operation, "project_id": project_id, "limit": limit},
        )

    @server.tool(
        name="kavach.security.evidence",
        description="Retrieve verifiable evidence provenance chains, Continuous Security Memory, historical assessments, and SBOM records.",
    )
    async def kavach_security_evidence(
        session_id: str,
        operation: str = "provenance",
        project_id: Optional[str] = None,
        domain: Optional[str] = None,
        state: Optional[str] = None,
        limit: int = 25,
    ) -> str:
        return await _invoke_universal(
            session_id,
            "kavach.security.evidence",
            {"operation": operation, "project_id": project_id, "domain": domain, "state": state, "limit": limit},
        )

    @server.tool(
        name="kavach.security.execute",
        description="Execute authorized scans, specialist security agents, cross-agent workflows, upstream sync, or HITL-gated containment/patching.",
    )
    async def kavach_security_execute(
        session_id: str,
        operation: str,
        project_id: Optional[str] = None,
        agent_key: Optional[str] = None,
        agents: Optional[List[str]] = None,
        server_id: Optional[str] = None,
        finding_id: Optional[str] = None,
        framework: Optional[str] = None,
        is_write: bool = False,
        target_id: Optional[str] = None,
        target_type: Optional[str] = None,
        reason: Optional[str] = None,
        file_path: Optional[str] = None,
        patched_content: Optional[str] = None,
        branch_name: Optional[str] = None,
        title: Optional[str] = None,
        approval_id: Optional[str] = None,
    ) -> str:
        return await _invoke_universal(
            session_id,
            "kavach.security.execute",
            {
                "operation": operation,
                "project_id": project_id,
                "agent_key": agent_key,
                "agents": agents,
                "server_id": server_id,
                "finding_id": finding_id,
                "framework": framework,
                "is_write": is_write,
                "target_id": target_id,
                "target_type": target_type,
                "reason": reason,
                "file_path": file_path,
                "patched_content": patched_content,
                "branch_name": branch_name,
                "title": title,
                "approval_id": approval_id,
            },
        )

    @server.tool(
        name="kavach.security.jobs",
        description="Enqueue, inspect, list, retry, or cancel asynchronous background security jobs across QUEUED/RUNNING/COMPLETED/FAILED/CANCELLED states.",
    )
    async def kavach_security_jobs(
        session_id: str,
        operation: str = "list",
        project_id: Optional[str] = None,
        task_id: Optional[str] = None,
        task_type: Optional[str] = None,
        payload: Optional[dict] = None,
        priority: int = 1,
        status: Optional[str] = None,
        page: int = 1,
        page_size: int = 20,
    ) -> str:
        return await _invoke_universal(
            session_id,
            "kavach.security.jobs",
            {
                "operation": operation,
                "project_id": project_id,
                "task_id": task_id,
                "task_type": task_type,
                "payload": payload,
                "priority": priority,
                "status": status,
                "page": page,
                "page_size": page_size,
            },
        )

    @server.tool(name="list_products", description="List all 14 Kavach products with entitlement, integration, credit cost, and active context status.")
    async def mcp_list_products(session_id: str, project_id: Optional[str] = None) -> str:
        return await _invoke_universal(session_id, "list_products", {"project_id": project_id})

    @server.tool(name="switch_product", description="Switch the active Kavach product context for this AI session.")
    async def mcp_switch_product(session_id: str, product: str, project_id: Optional[str] = None) -> str:
        return await _invoke_universal(session_id, "switch_product", {"product": product, "project_id": project_id})

    @server.tool(name="list_product_features", description="Dynamic feature & permission discovery for any Kavach product.")
    async def mcp_list_product_features(session_id: str, product: Optional[str] = None, project_id: Optional[str] = None) -> str:
        return await _invoke_universal(session_id, "list_product_features", {"product": product, "project_id": project_id})

    @server.tool(name="list_available_actions", description="Discover all callable Kavach MCP actions filtered by product/category/query.")
    async def mcp_list_available_actions(session_id: str, product: Optional[str] = None, category: Optional[str] = None, query: Optional[str] = None) -> str:
        return await _invoke_universal(session_id, "list_available_actions", {"product": product, "category": category, "query": query})

    @server.tool(name="credits_overview", description="Get exact credit balance, monthly limit, plan tier, and upgrade options from DB.")
    async def mcp_credits_overview(session_id: str) -> str:
        return await _invoke_universal(session_id, "credits_overview", {})

    @server.tool(name="credits_usage", description="Get credit consumption by product, 30-day history, and scan cost breakdown.")
    async def mcp_credits_usage(session_id: str, scan_type: Optional[str] = None, days: int = 30) -> str:
        return await _invoke_universal(session_id, "credits_usage", {"scan_type": scan_type, "days": days})

    @server.tool(name="get_setting", description="Read settings across any of the 12 Kavach settings categories.")
    async def mcp_get_setting(session_id: str, category: Optional[str] = None, key: Optional[str] = None, project_id: Optional[str] = None) -> str:
        return await _invoke_universal(session_id, "get_setting", {"category": category, "key": key, "project_id": project_id})

    @server.tool(name="update_setting", description="Update any setting value across Kavach settings categories.")
    async def mcp_update_setting(session_id: str, category: str, key: str, value: Any, project_id: Optional[str] = None) -> str:
        return await _invoke_universal(session_id, "update_setting", {"category": category, "key": key, "value": value, "project_id": project_id})

    @server.tool(name="policy_build_from_nl", description="Build a validated KAVACH_DSL + OPA Rego security policy from natural language.")
    async def mcp_policy_build_from_nl(session_id: str, prompt: str, enforcement_mode: Optional[str] = None, publish: bool = False, project_id: Optional[str] = None) -> str:
        return await _invoke_universal(session_id, "policy_build_from_nl", {"prompt": prompt, "enforcement_mode": enforcement_mode, "publish": publish, "project_id": project_id})

    @server.tool(name="workflow_autonomous", description="Execute multi-product autonomous workflows (complete_security_audit, secure_release, autonomous_remediation, integration_setup, credit_optimization).")
    async def mcp_workflow_autonomous(session_id: str, workflow: str, project_id: Optional[str] = None) -> str:
        return await _invoke_universal(session_id, "workflow_autonomous", {"workflow": workflow, "project_id": project_id})

    @server.tool(name="scan_file_paths", description="Scan individual local file paths directly for AI coding scan->fix->rescan loops.")
    async def mcp_scan_file_paths(session_id: str, paths: List[str], project_id: Optional[str] = None, workspace_path: Optional[str] = None, persist: bool = True) -> str:
        return await _invoke_universal(session_id, "scan_file_paths", {"paths": paths, "project_id": project_id, "workspace_path": workspace_path, "persist": persist})

    @server.tool(name="scan_unsaved_code", description="Scan unsaved or AI-generated code buffers before saving or committing.")
    async def mcp_scan_unsaved_code(session_id: str, files: Optional[List[dict]] = None, file_path: Optional[str] = None, content: Optional[str] = None) -> str:
        return await _invoke_universal(session_id, "scan_unsaved_code", {"files": files, "file_path": file_path, "content": content})

    @server.tool(name="scan_dependencies", description="Scan dependency manifests/lockfiles for CVEs via live OSV advisories, license risks, and safe upgrade versions.")
    async def mcp_scan_dependencies(session_id: str, paths: Optional[List[str]] = None, manifests: Optional[List[dict]] = None, project_id: Optional[str] = None, workspace_path: Optional[str] = None) -> str:
        return await _invoke_universal(session_id, "scan_dependencies", {"paths": paths, "manifests": manifests, "project_id": project_id, "workspace_path": workspace_path})

    @server.tool(name="review_git_changes", description="AI Deep Review of uncommitted, staged, untracked, or unmerged branch git diffs separating new vs pre-existing findings.")
    async def mcp_review_git_changes(session_id: str, mode: str = "all", base_branch: str = "main", project_id: Optional[str] = None, workspace_path: Optional[str] = None) -> str:
        return await _invoke_universal(session_id, "review_git_changes", {"mode": mode, "base_branch": base_branch, "project_id": project_id, "workspace_path": workspace_path})

    @server.tool(name="get_review_status", description="Retrieve status and new-vs-existing finding results for a git deep review run.")
    async def mcp_get_review_status(session_id: str, review_id: Optional[str] = None, project_id: Optional[str] = None) -> str:
        return await _invoke_universal(session_id, "get_review_status", {"review_id": review_id, "project_id": project_id})

    @server.tool(name="pr_security_gate", description="Run deterministic PR / pre-commit security gate returning PASS, WARN, or BLOCK on new diff issues.")
    async def mcp_pr_security_gate(session_id: str, mode: str = "branch_diff", base_branch: str = "main", project_id: Optional[str] = None, workspace_path: Optional[str] = None) -> str:
        return await _invoke_universal(session_id, "pr_security_gate", {"mode": mode, "base_branch": base_branch, "project_id": project_id, "workspace_path": workspace_path})

    @server.tool(name="ide_sync_security_rules", description="Generate or sync IDE security rules enforcing scan -> fix -> rescan workflows in Cursor, Windsurf, Copilot, or AGENTS.md.")
    async def mcp_ide_sync_security_rules(session_id: str, ide: str = "cursor", dry_run: bool = False, project_id: Optional[str] = None) -> str:
        return await _invoke_universal(session_id, "ide_sync_security_rules", {"ide": ide, "dry_run": dry_run, "project_id": project_id})

    return server
