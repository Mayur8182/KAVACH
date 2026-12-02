from typing import Any, Callable, Dict, List, Optional
from app.mcp.schemas import ToolDefinition
from app.mcp.tools.projects import (
    execute_connect_repository,
    execute_create_project,
    execute_delete_project,
    execute_disconnect_repository,
    execute_get_active_project,
    execute_get_available_permissions,
    execute_get_connection_status,
    execute_get_current_user,
    execute_get_project,
    execute_get_workspace,
    execute_list_projects,
    execute_list_workspaces,
    execute_set_active_project,
    execute_switch_environment,
    execute_switch_workspace,
    execute_update_profile,
    execute_update_project,
)
from app.mcp.tools.members import (
    execute_invite_member,
    execute_list_members,
    execute_manage_member,
    execute_rbac_manage,
)
from app.mcp.tools.catalog import (
    execute_get_action_permissions,
    execute_get_action_schema,
    execute_get_product,
    execute_get_product_status,
    execute_get_product_usage,
    execute_list_available_actions,
    execute_list_product_features,
    execute_list_products,
    execute_switch_product,
)
from app.mcp.tools.account_billing import (
    execute_billing_invoices,
    execute_credits_configure_alert,
    execute_credits_overview,
    execute_credits_usage,
)
from app.mcp.tools.settings_engine import (
    execute_get_setting,
    execute_reset_setting,
    execute_toggle_setting,
    execute_update_setting,
)
from app.mcp.tools.integrations_hub import (
    execute_connect_integration,
    execute_disconnect_integration,
    execute_list_integrations,
    execute_test_integration,
    execute_update_integration_config,
)
from app.mcp.tools.policy_builder import (
    execute_policy_build_from_nl,
    execute_policy_manage,
    execute_policy_simulate,
)
from app.mcp.tools.product_controls import (
    execute_product_ai_mcp_security,
    execute_product_build_deploy,
    execute_product_cloud_control,
    execute_product_code_control,
    execute_product_dast_api,
    execute_product_monitor_alerts,
    execute_product_sca_iac,
)
from app.mcp.tools.workflows import execute_workflow_autonomous
from app.mcp.tools.aikido_parity import (
    execute_adjust_finding_severity,
    execute_get_finding_history,
    execute_get_review_status,
    execute_ide_sync_security_rules,
    execute_ignore_finding,
    execute_mcp_enterprise_manage,
    execute_mcp_login_status,
    execute_pr_security_gate,
    execute_review_git_changes,
    execute_scan_dependencies,
    execute_scan_file_paths,
    execute_scan_unsaved_code,
    execute_snooze_finding,
    execute_unignore_finding,
    execute_unsnooze_finding,
)
from app.mcp.tools.reports import (
    execute_download_report,
    execute_generate_report,
    execute_list_reports,
)
from app.mcp.tools.visual import (
    execute_capture_dashboard_screenshot,
)
from app.mcp.tools.security import (
    execute_check_security_policy,
    execute_generate_security_blueprint,
    execute_get_security_blueprint,
    execute_get_security_requirements,
    execute_list_security_policies,
)
from app.mcp.tools.scans import (
    execute_get_scan,
    execute_run_security_scan,
    execute_security_check,
)
from app.mcp.tools.github import (
    execute_apply_remediation_patch,
    execute_create_branch,
    execute_create_pull_request,
    execute_get_file_content,
    execute_get_github_repository,
    execute_get_pull_request,
    execute_list_github_repositories,
    execute_list_pull_requests,
)
from app.mcp.tools.remediation import (
    execute_get_finding_detail,
    execute_propose_remediation_diff,
    execute_update_finding_status,
    execute_verify_patch,
    execute_verify_remediation_patch,
)
from app.mcp.tools.cloud_infra import (
    execute_audit_cloud_posture,
    execute_get_cloud_inventory,
    execute_scan_container_image_security,
)
from app.mcp.tools.threat_response import (
    execute_query_threat_intelligence,
    execute_get_active_incidents,
    execute_quarantine_compromised_target,
    execute_audit_attack_surface,
    execute_simulate_attack_path,
)
from app.mcp.tools.governance_compliance import (
    execute_audit_compliance_framework,
    execute_scan_sensitive_data_posture,
    execute_audit_agent_permissions_posture,
)
from app.mcp.tools.posture_audit import (
    execute_decide_approval,
    execute_list_project_findings,
    execute_get_project_posture,
    execute_list_pending_approvals,
    execute_get_mcp_audit_trail,
)
from app.mcp.tools.universal import (
    execute_kavach_security_agent_audit,
    execute_kavach_security_assess,
    execute_kavach_security_attack_paths,
    execute_kavach_security_compliance,
    execute_kavach_security_evidence,
    execute_kavach_security_execute,
    execute_kavach_security_exposure,
    execute_kavach_security_incidents,
    execute_kavach_security_intelligence,
    execute_kavach_security_investigate,
    execute_kavach_security_jobs,
    execute_kavach_security_mcp_audit,
    execute_kavach_security_remediate,
    execute_kavach_security_runtime,
)


class MCPToolRegistry:
    """
    Central registry of real tools executable via the MCP Gateway.
    Defines schemas, required permissions, risk levels, and dispatch handlers.
    """

    def __init__(self):
        self._tools: Dict[str, ToolDefinition] = {}
        self._handlers: Dict[str, Callable] = {}
        self._register_default_tools()

    def _register_default_tools(self) -> None:
        # 0. list_projects (Phase 1)
        self.register(
            ToolDefinition(
                name="list_projects",
                description="List all verified security projects owned by the authenticated user with pagination and tenant isolation.",
                version="1.0.0",
                category="PROJECT",
                required_permission="PROJECT_READ",
                risk_level="LOW",
                input_schema={
                    "type": "object",
                    "properties": {
                        "limit": {
                            "type": "integer",
                            "description": "Maximum number of projects to return (1-100, default 20)",
                            "default": 20,
                        },
                        "offset": {
                            "type": "integer",
                            "description": "Offset pagination cursor (default 0)",
                            "default": 0,
                        },
                    },
                },
                output_schema={
                    "type": "object",
                    "properties": {
                        "total_count": {"type": "integer"},
                        "limit": {"type": "integer"},
                        "offset": {"type": "integer"},
                        "projects": {
                            "type": "array",
                            "items": {
                                "type": "object",
                                "properties": {
                                    "id": {"type": "string"},
                                    "name": {"type": "string"},
                                    "repository": {"type": "string"},
                                    "status": {"type": "string"},
                                    "created_at": {"type": "string"},
                                },
                            },
                        },
                    },
                },
            ),
            execute_list_projects,
        )

        # 1. get_project
        self.register(
            ToolDefinition(
                name="get_project",
                description="Retrieve verified project details and configuration from the security control plane.",
                version="1.0.0",
                category="PROJECT",
                required_permission="PROJECT_READ",
                risk_level="LOW",
                input_schema={
                    "type": "object",
                    "properties": {
                        "project_id": {"type": "string", "description": "Target project UUID"}
                    },
                    "required": ["project_id"],
                },
                output_schema={
                    "type": "object",
                    "properties": {
                        "id": {"type": "string"},
                        "name": {"type": "string"},
                        "repository_url": {"type": "string"},
                        "status": {"type": "string"},
                    },
                },
            ),
            execute_get_project,
        )

        # 1b. Account, Workspace & Project Context Tools
        self.register(
            ToolDefinition(
                name="get_current_user",
                description="Identify the authenticated Kavach user account, default workspace/project, and active client scopes.",
                version="1.0.0",
                category="PROJECT",
                required_permission="PROJECT_READ",
                risk_level="LOW",
                input_schema={"type": "object", "properties": {}},
            ),
            execute_get_current_user,
        )
        self.register(
            ToolDefinition(
                name="list_workspaces",
                description="List all Personal and Organization workspaces accessible to the authenticated Kavach user.",
                version="1.0.0",
                category="PROJECT",
                required_permission="PROJECT_READ",
                risk_level="LOW",
                input_schema={"type": "object", "properties": {}},
            ),
            execute_list_workspaces,
        )
        self.register(
            ToolDefinition(
                name="get_workspace",
                description="Get details and projects for the active workspace (or specified workspace_id).",
                version="1.0.0",
                category="PROJECT",
                required_permission="PROJECT_READ",
                risk_level="LOW",
                input_schema={
                    "type": "object",
                    "properties": {"workspace_id": {"type": "string", "description": "Optional workspace UUID"}},
                },
            ),
            execute_get_workspace,
        )
        self.register(
            ToolDefinition(
                name="get_active_project",
                description="Get the currently active or default Kavach project resolved for this AI client.",
                version="1.0.0",
                category="PROJECT",
                required_permission="PROJECT_READ",
                risk_level="LOW",
                input_schema={
                    "type": "object",
                    "properties": {"git_remote": {"type": "string", "description": "Optional Git remote URL to auto-match"}},
                },
            ),
            execute_get_active_project,
        )
        self.register(
            ToolDefinition(
                name="set_active_project",
                description="Switch the active project for this AI client (and optionally update your shared default project).",
                version="1.0.0",
                category="PROJECT",
                required_permission="PROJECT_READ",
                risk_level="LOW",
                input_schema={
                    "type": "object",
                    "properties": {
                        "project_id": {"type": "string", "description": "Authorized project UUID"},
                        "git_remote": {"type": "string", "description": "Optional Git remote URL to match"},
                        "set_as_default": {"type": "boolean", "description": "Also set as shared default project across clients", "default": False},
                    },
                },
            ),
            execute_set_active_project,
        )
        self.register(
            ToolDefinition(
                name="create_project",
                description="Create a new project in your authorized Kavach workspace and set it as active.",
                version="1.0.0",
                category="PROJECT",
                required_permission="PROJECT_WRITE",
                risk_level="MEDIUM",
                input_schema={
                    "type": "object",
                    "properties": {
                        "name": {"type": "string", "description": "Project name"},
                        "description": {"type": "string", "description": "Project description"},
                        "workspace_id": {"type": "string", "description": "Optional workspace UUID"},
                        "repository_url": {"type": "string", "description": "Optional Git repository URL"},
                        "environment": {"type": "string", "description": "Environment (production, staging, development)", "default": "production"},
                        "set_as_default": {"type": "boolean", "default": False},
                    },
                    "required": ["name"],
                },
            ),
            execute_create_project,
        )
        self.register(
            ToolDefinition(
                name="connect_repository",
                description="Associate an authorized GitHub repository or Git remote URL with a Kavach project.",
                version="1.0.0",
                category="GITHUB",
                required_permission="PROJECT_WRITE",
                risk_level="MEDIUM",
                input_schema={
                    "type": "object",
                    "properties": {
                        "repository": {"type": "string", "description": "Repository full name (owner/repo) or URL"},
                        "project_id": {"type": "string", "description": "Target project UUID (defaults to active project)"},
                    },
                    "required": ["repository"],
                },
            ),
            execute_connect_repository,
        )
        self.register(
            ToolDefinition(
                name="get_connection_status",
                description="Check Kavach MCP authentication status, active project, granted scopes, and GitHub connection status.",
                version="1.0.0",
                category="PROJECT",
                required_permission="PROJECT_READ",
                risk_level="LOW",
                input_schema={"type": "object", "properties": {}},
            ),
            execute_get_connection_status,
        )
        self.register(
            ToolDefinition(
                name="get_available_permissions",
                description="Return granted OAuth scopes and per-tool authorization capabilities for this connection.",
                version="1.0.0",
                category="PROJECT",
                required_permission="PROJECT_READ",
                risk_level="LOW",
                input_schema={"type": "object", "properties": {}},
            ),
            execute_get_available_permissions,
        )

        # 2. get_security_blueprint
        self.register(
            ToolDefinition(
                name="get_security_blueprint",
                description="Retrieve the active dynamic security blueprint and requirements for the project.",
                version="1.0.0",
                category="BLUEPRINT",
                required_permission="BLUEPRINT_READ",
                risk_level="LOW",
                input_schema={
                    "type": "object",
                    "properties": {
                        "project_id": {"type": "string", "description": "Target project UUID"}
                    },
                    "required": ["project_id"],
                },
            ),
            execute_get_security_blueprint,
        )

        # 3. get_security_requirements
        self.register(
            ToolDefinition(
                name="get_security_requirements",
                description="Retrieve active security blueprint requirements for compliance tracking.",
                version="1.0.0",
                category="BLUEPRINT",
                required_permission="BLUEPRINT_READ",
                risk_level="LOW",
                input_schema={
                    "type": "object",
                    "properties": {
                        "project_id": {"type": "string", "description": "Target project UUID"}
                    },
                    "required": ["project_id"],
                },
            ),
            execute_get_security_requirements,
        )

        # 4. run_security_scan
        self.register(
            ToolDefinition(
                name="run_security_scan",
                description="Execute real security verification tools (Semgrep, Gitleaks, OSV, Trivy, Checkov) against project target.",
                version="1.0.0",
                category="SCAN",
                required_permission="SCAN_EXECUTE",
                risk_level="MEDIUM",
                input_schema={
                    "type": "object",
                    "properties": {
                        "project_id": {"type": "string", "description": "Project UUID"},
                        "target_path": {"type": "string", "description": "Local workspace filesystem path to inspect"},
                        "scanners": {
                            "type": "array",
                            "items": {"type": "string"},
                            "description": "Optional subset of scanners to run",
                        },
                    },
                    "required": ["project_id"],
                },
            ),
            execute_run_security_scan,
        )

        # 5. security_check
        self.register(
            ToolDefinition(
                name="security_check",
                description="Perform a complete security verification check combining scanners and policy evaluation.",
                version="1.0.0",
                category="SECURITY",
                required_permission="SCAN_EXECUTE",
                risk_level="MEDIUM",
                input_schema={
                    "type": "object",
                    "properties": {
                        "project_id": {"type": "string", "description": "Target project UUID"},
                        "target": {
                            "type": "object",
                            "properties": {
                                "type": {"type": "string"},
                                "path": {"type": "string"},
                            },
                        },
                    },
                    "required": ["project_id"],
                },
            ),
            execute_security_check,
        )

        # 6. get_scan
        self.register(
            ToolDefinition(
                name="get_scan",
                description="Retrieve detailed scan findings, evidence, and requirement verification results.",
                version="1.0.0",
                category="SCAN",
                required_permission="SCAN_READ",
                risk_level="LOW",
                input_schema={
                    "type": "object",
                    "properties": {
                        "scan_id": {"type": "string", "description": "Security scan UUID"}
                    },
                    "required": ["scan_id"],
                },
            ),
            execute_get_scan,
        )

        # 7. check_security_policy
        self.register(
            ToolDefinition(
                name="check_security_policy",
                description="Query the deterministic Step 7 Policy Engine for an Allow/Warn/Block/Require_Approval decision.",
                version="1.0.0",
                category="POLICY",
                required_permission="POLICY_EVALUATE",
                risk_level="LOW",
                input_schema={
                    "type": "object",
                    "properties": {
                        "project_id": {"type": "string", "description": "Target project UUID"},
                        "operation": {"type": "string", "description": "Operation name to evaluate"},
                        "resource": {"type": "object", "description": "Resource attributes"},
                    },
                    "required": ["project_id", "operation"],
                },
            ),
            execute_check_security_policy,
        )

        # 8. get_github_repository
        self.register(
            ToolDefinition(
                name="get_github_repository",
                description="Retrieve linked GitHub repository metadata for the project.",
                version="1.0.0",
                category="GITHUB",
                required_permission="GITHUB_READ",
                risk_level="LOW",
                input_schema={
                    "type": "object",
                    "properties": {
                        "project_id": {"type": "string", "description": "Target project UUID"}
                    },
                    "required": ["project_id"],
                },
            ),
            execute_get_github_repository,
        )

        # 9. get_pull_request
        self.register(
            ToolDefinition(
                name="get_pull_request",
                description="Retrieve pull request security and commit details.",
                version="1.0.0",
                category="GITHUB",
                required_permission="GITHUB_READ",
                risk_level="LOW",
                input_schema={
                    "type": "object",
                    "properties": {
                        "pr_number": {"type": "integer", "description": "Pull request number"}
                    },
                    "required": ["pr_number"],
                },
            ),
            execute_get_pull_request,
        )

        # 10. propose_remediation_diff
        self.register(
            ToolDefinition(
                name="propose_remediation_diff",
                description="Synthesize a source-grounded unified diff patch to remediate a security finding using live repository file source.",
                version="1.0.0",
                category="REMEDIATION",
                required_permission="REMEDIATION_PROPOSE",
                risk_level="LOW",
                input_schema={
                    "type": "object",
                    "properties": {
                        "project_id": {"type": "string", "description": "Target project UUID"},
                        "finding_id": {"type": "string", "description": "Verified SecurityFinding UUID (recommended — auto-loads file_path & snippet)"},
                        "rule_id": {"type": "string", "description": "Security rule identifier (e.g., SAST-001, SEC-001)"},
                        "file_path": {"type": "string", "description": "Relative file path in repository"},
                        "branch": {"type": "string", "description": "Optional branch/ref name"},
                        "line_number": {"type": "integer", "description": "1-based line number of finding"},
                        "snippet": {"type": "string", "description": "Vulnerable source code line/snippet"},
                        "file_content": {"type": "string", "description": "Optional full file content (fetched automatically from GitHub if omitted)"},
                    },
                },
            ),
            execute_propose_remediation_diff,
        )

        # 11. verify_remediation_patch
        self.register(
            ToolDefinition(
                name="verify_remediation_patch",
                description="Verify in an isolated sandbox that applying the patch eliminates the vulnerability under real scanner execution.",
                version="1.0.0",
                category="REMEDIATION",
                required_permission="SCAN_EXECUTE",
                risk_level="MEDIUM",
                input_schema={
                    "type": "object",
                    "properties": {
                        "finding_id": {"type": "string", "description": "Optional SecurityFinding UUID"},
                        "patch_id": {"type": "string", "description": "Optional RemediationPatch UUID"},
                        "file_path": {"type": "string", "description": "Target file path in repository"},
                        "branch": {"type": "string", "description": "Remediation branch to fetch & scan (e.g. 'security/ai-remediation')"},
                        "original_content": {"type": "string", "description": "Pre-patch file content"},
                        "patched_content": {"type": "string", "description": "Post-patch file content (fetched from branch if omitted)"},
                        "rule_id": {"type": "string", "description": "Security rule that must be resolved"},
                        "scanner_type": {"type": "string", "description": "semgrep, gitleaks, checkov, osv, or seculayer-builtin"},
                    },
                },
            ),
            execute_verify_remediation_patch,
        )

        # 11b. get_file_content
        self.register(
            ToolDefinition(
                name="get_file_content",
                description="Retrieve actual source file contents from the connected GitHub repository or synced workspace.",
                version="1.0.0",
                category="GITHUB",
                required_permission="GITHUB_READ",
                risk_level="LOW",
                input_schema={
                    "type": "object",
                    "properties": {
                        "file_path": {"type": "string", "description": "Repository-relative file path (e.g. 'app/main.py')"},
                        "ref": {"type": "string", "description": "Branch name, tag, or commit SHA (defaults to repo default branch)"},
                        "branch": {"type": "string", "description": "Alias for 'ref'"},
                        "repository": {"type": "string", "description": "Optional 'owner/repo' override"},
                        "project_id": {"type": "string", "description": "Optional target project UUID"},
                        "start_line": {"type": "integer", "description": "Optional 1-based start line"},
                        "end_line": {"type": "integer", "description": "Optional 1-based end line"},
                    },
                    "required": ["file_path"],
                },
            ),
            execute_get_file_content,
        )

        # 11c. create_branch
        self.register(
            ToolDefinition(
                name="create_branch",
                description="Create a remediation branch (e.g. 'security/ai-remediation') on the connected GitHub repository without modifying main.",
                version="1.0.0",
                category="GITHUB",
                required_permission="REMEDIATION_APPLY",
                risk_level="HIGH",
                requires_approval=True,
                input_schema={
                    "type": "object",
                    "properties": {
                        "branch_name": {"type": "string", "description": "New branch name (e.g. 'security/ai-remediation')"},
                        "base_branch": {"type": "string", "description": "Base branch to fork from (defaults to repository default branch)"},
                        "repository": {"type": "string", "description": "Optional 'owner/repo' override"},
                        "project_id": {"type": "string", "description": "Optional target project UUID"},
                    },
                    "required": ["branch_name"],
                },
            ),
            execute_create_branch,
        )

        # 11d. apply_remediation_patch
        self.register(
            ToolDefinition(
                name="apply_remediation_patch",
                description="Apply and commit a verified unified diff or patched file content onto a remediation branch on GitHub.",
                version="1.0.0",
                category="REMEDIATION",
                required_permission="REMEDIATION_APPLY",
                risk_level="HIGH",
                requires_approval=True,
                input_schema={
                    "type": "object",
                    "properties": {
                        "file_path": {"type": "string", "description": "Repository-relative file path to patch"},
                        "branch": {"type": "string", "description": "Target remediation branch (default 'security/ai-remediation')"},
                        "finding_id": {"type": "string", "description": "Optional SecurityFinding UUID"},
                        "patch": {"type": "string", "description": "Unified diff string (--- a/... +++ b/... @@ ... @@)"},
                        "patched_content": {"type": "string", "description": "Optional complete patched file content instead of unified diff"},
                        "commit_message": {"type": "string", "description": "Commit message for GitHub commit"},
                        "create_branch_if_missing": {"type": "boolean", "default": True},
                        "repository": {"type": "string", "description": "Optional 'owner/repo' override"},
                        "project_id": {"type": "string", "description": "Optional target project UUID"},
                    },
                },
            ),
            execute_apply_remediation_patch,
        )

        # 11e. verify_patch
        self.register(
            ToolDefinition(
                name="verify_patch",
                description="Run real syntax checks and security scanners against patched source code (inline or on a GitHub branch) before opening a PR.",
                version="1.0.0",
                category="REMEDIATION",
                required_permission="SCAN_EXECUTE",
                risk_level="MEDIUM",
                input_schema={
                    "type": "object",
                    "properties": {
                        "finding_id": {"type": "string", "description": "Optional SecurityFinding UUID"},
                        "patch_id": {"type": "string", "description": "Optional RemediationPatch UUID"},
                        "file_path": {"type": "string", "description": "Repository-relative file path"},
                        "branch": {"type": "string", "description": "GitHub branch containing applied patch"},
                        "patched_content": {"type": "string", "description": "Optional patched file text (fetched from branch if omitted)"},
                        "original_content": {"type": "string", "description": "Optional pre-patch file text"},
                        "rule_id": {"type": "string", "description": "Rule ID being verified resolved"},
                        "scanner_type": {"type": "string", "description": "Scanner name (semgrep, gitleaks, checkov, osv, seculayer-builtin)"},
                        "mark_resolved": {"type": "boolean", "description": "Only marks finding resolved after real rescan passes with 0 matching findings", "default": False},
                    },
                },
            ),
            execute_verify_patch,
        )

        # 11f. create_pull_request
        self.register(
            ToolDefinition(
                name="create_pull_request",
                description="Open a reviewable Pull Request on the connected GitHub repository from a remediation branch (never auto-merges).",
                version="1.0.0",
                category="GITHUB",
                required_permission="REMEDIATION_APPLY",
                risk_level="HIGH",
                requires_approval=True,
                input_schema={
                    "type": "object",
                    "properties": {
                        "head_branch": {"type": "string", "description": "Source remediation branch (e.g. 'security/ai-remediation')"},
                        "base_branch": {"type": "string", "description": "Target base branch (defaults to repository default branch)"},
                        "title": {"type": "string", "description": "Pull request title"},
                        "body": {"type": "string", "description": "Markdown PR summary with findings & verification proof"},
                        "draft": {"type": "boolean", "default": False},
                        "repository": {"type": "string", "description": "Optional 'owner/repo' override"},
                        "project_id": {"type": "string", "description": "Optional target project UUID"},
                    },
                    "required": ["head_branch", "title"],
                },
            ),
            execute_create_pull_request,
        )

        # 12. audit_cloud_posture
        self.register(
            ToolDefinition(
                name="audit_cloud_posture",
                description="Audit cloud security posture, active observations, and IAM security across AWS, GCP, and Azure.",
                version="1.0.0",
                category="CLOUD",
                required_permission="CLOUD_READ",
                risk_level="LOW",
                input_schema={
                    "type": "object",
                    "properties": {
                        "project_id": {"type": "string", "description": "Target project UUID"},
                    },
                },
            ),
            execute_audit_cloud_posture,
        )

        # 13. get_cloud_inventory
        self.register(
            ToolDefinition(
                name="get_cloud_inventory",
                description="Retrieve live verified cloud assets, compute nodes, and storage instances.",
                version="1.0.0",
                category="CLOUD",
                required_permission="CLOUD_READ",
                risk_level="LOW",
                input_schema={
                    "type": "object",
                    "properties": {
                        "project_id": {"type": "string", "description": "Target project UUID"},
                        "limit": {"type": "integer", "description": "Maximum items to retrieve"},
                    },
                },
            ),
            execute_get_cloud_inventory,
        )

        # 14. scan_container_image_security
        self.register(
            ToolDefinition(
                name="scan_container_image_security",
                description="Scan and retrieve container image CVE vulnerabilities and package details.",
                version="1.0.0",
                category="INFRASTRUCTURE",
                required_permission="SCAN_READ",
                risk_level="LOW",
                input_schema={
                    "type": "object",
                    "properties": {
                        "project_id": {"type": "string", "description": "Target project UUID"},
                    },
                },
            ),
            execute_scan_container_image_security,
        )

        # 15. query_threat_intelligence
        self.register(
            ToolDefinition(
                name="query_threat_intelligence",
                description="Correlate threat indicators, IOCs, and active attacker telemetry against threat intel feeds.",
                version="1.0.0",
                category="THREAT",
                required_permission="THREAT_READ",
                risk_level="LOW",
                input_schema={
                    "type": "object",
                    "properties": {
                        "project_id": {"type": "string", "description": "Target project UUID"},
                        "query": {"type": "string", "description": "Search keyword or IOC indicator"},
                    },
                },
            ),
            execute_query_threat_intelligence,
        )

        # 16. get_active_incidents
        self.register(
            ToolDefinition(
                name="get_active_incidents",
                description="Retrieve active security incidents, severity levels, and response status.",
                version="1.0.0",
                category="INCIDENT",
                required_permission="INCIDENT_READ",
                risk_level="LOW",
                input_schema={
                    "type": "object",
                    "properties": {
                        "project_id": {"type": "string", "description": "Target project UUID"},
                    },
                },
            ),
            execute_get_active_incidents,
        )

        # 17. quarantine_compromised_target
        self.register(
            ToolDefinition(
                name="quarantine_compromised_target",
                description="Contain an active attack by isolating a compromised host or revoking a token. Requires operator approval.",
                version="1.0.0",
                category="INCIDENT",
                required_permission="INCIDENT_WRITE",
                risk_level="CRITICAL",
                requires_approval=True,
                input_schema={
                    "type": "object",
                    "properties": {
                        "target_id": {"type": "string", "description": "Identifier of target to quarantine"},
                        "target_type": {"type": "string", "description": "HOST, CONTAINER, or TOKEN"},
                        "reason": {"type": "string", "description": "Security justification for containment"},
                    },
                    "required": ["target_id"],
                },
            ),
            execute_quarantine_compromised_target,
        )

        # 18. audit_compliance_framework
        self.register(
            ToolDefinition(
                name="audit_compliance_framework",
                description="Audit control compliance against SOC2 Type II, ISO 27001, or HIPAA frameworks.",
                version="1.0.0",
                category="COMPLIANCE",
                required_permission="COMPLIANCE_READ",
                risk_level="LOW",
                input_schema={
                    "type": "object",
                    "properties": {
                        "project_id": {"type": "string", "description": "Target project UUID"},
                        "framework": {"type": "string", "description": "SOC2_TYPE_II, ISO_27001, or HIPAA"},
                    },
                },
            ),
            execute_audit_compliance_framework,
        )

        # 19. scan_sensitive_data_posture
        self.register(
            ToolDefinition(
                name="scan_sensitive_data_posture",
                description="Audit Data Security Posture Management (DSPM), PII classifications, and database sensitivity.",
                version="1.0.0",
                category="DATA",
                required_permission="DATA_READ",
                risk_level="LOW",
                input_schema={
                    "type": "object",
                    "properties": {
                        "project_id": {"type": "string", "description": "Target project UUID"},
                    },
                },
            ),
            execute_scan_sensitive_data_posture,
        )

        # 20. audit_agent_permissions_posture
        self.register(
            ToolDefinition(
                name="audit_agent_permissions_posture",
                description="Audit AI agent sessions, permissions, delegation chains, and privilege escalation risks.",
                version="1.0.0",
                category="AGENT",
                required_permission="AGENT_READ",
                risk_level="LOW",
                input_schema={
                    "type": "object",
                    "properties": {
                        "project_id": {"type": "string", "description": "Target project UUID"},
                    },
                },
            ),
            execute_audit_agent_permissions_posture,
        )

        # 21. audit_attack_surface
        self.register(
            ToolDefinition(
                name="audit_attack_surface",
                description="Audit the external attack surface, exposed endpoints, open ports, and attack paths for the project.",
                version="1.0.0",
                category="ATTACK",
                required_permission="ATTACK_READ",
                risk_level="LOW",
                input_schema={
                    "type": "object",
                    "properties": {
                        "project_id": {"type": "string", "description": "Target project UUID"},
                    },
                },
            ),
            execute_audit_attack_surface,
        )

        # 22. simulate_attack_path
        self.register(
            ToolDefinition(
                name="simulate_attack_path",
                description="Simulate an autonomous red-team attack path / DAST vulnerability assessment against an authorized target endpoint.",
                version="1.0.0",
                category="ATTACK",
                required_permission="ATTACK_EXECUTE",
                risk_level="HIGH",
                requires_approval=True,
                input_schema={
                    "type": "object",
                    "properties": {
                        "project_id": {"type": "string", "description": "Target project UUID"},
                        "target_url": {"type": "string", "description": "Target URL to assess (must belong to project attack surface)"},
                        "scan_profile": {"type": "string", "description": "Scan profile: FULL_ACTIVE, PASSIVE_ONLY, or API_FUZZ"},
                    },
                    "required": ["target_url"],
                },
            ),
            execute_simulate_attack_path,
        )

        # 23. list_project_findings
        self.register(
            ToolDefinition(
                name="list_project_findings",
                description="List verified vulnerability findings from PostgreSQL for the active or specified project with optional severity, status, and category filters.",
                version="1.0.0",
                category="SECURITY",
                required_permission="SECURITY_READ",
                risk_level="LOW",
                input_schema={
                    "type": "object",
                    "properties": {
                        "project_id": {"type": "string", "description": "Optional target project UUID"},
                        "severity": {"type": "string", "description": "Filter severity: CRITICAL, HIGH, MEDIUM, LOW, INFORMATIONAL"},
                        "status": {"type": "string", "description": "Filter finding status (e.g. open, resolved)"},
                        "category": {"type": "string", "description": "Optional category filter"},
                        "limit": {"type": "integer", "description": "Max findings to return (1-100, default 25)", "default": 25},
                    },
                },
            ),
            execute_list_project_findings,
        )

        # 24. get_project_posture
        self.register(
            ToolDefinition(
                name="get_project_posture",
                description="Retrieve live project security posture computed from real open findings, recent scans, active security blueprints, and pending human approvals.",
                version="1.0.0",
                category="PROJECT",
                required_permission="PROJECT_READ",
                risk_level="LOW",
                input_schema={
                    "type": "object",
                    "properties": {
                        "project_id": {"type": "string", "description": "Optional target project UUID"},
                    },
                },
            ),
            execute_get_project_posture,
        )

        # 25. list_pending_approvals
        self.register(
            ToolDefinition(
                name="list_pending_approvals",
                description="List real pending Human-in-the-Loop SecurityApproval tickets in PostgreSQL awaiting sign-off for gated MCP actions.",
                version="1.0.0",
                category="POLICY",
                required_permission="POLICY_READ",
                risk_level="LOW",
                input_schema={
                    "type": "object",
                    "properties": {
                        "project_id": {"type": "string", "description": "Optional project UUID filter"},
                    },
                },
            ),
            execute_list_pending_approvals,
        )

        # 26. get_mcp_audit_trail
        self.register(
            ToolDefinition(
                name="get_mcp_audit_trail",
                description="Query the immutable PostgreSQL audit trail of MCP tool invocations, resource reads, approvals, and policy verdicts for a project.",
                version="1.0.0",
                category="SECURITY",
                required_permission="SECURITY_READ",
                risk_level="LOW",
                input_schema={
                    "type": "object",
                    "properties": {
                        "project_id": {"type": "string", "description": "Optional target project UUID"},
                        "limit": {"type": "integer", "description": "Max audit events to return (1-100, default 25)", "default": 25},
                    },
                },
            ),
            execute_get_mcp_audit_trail,
        )

        # 27. list_github_repositories
        self.register(
            ToolDefinition(
                name="list_github_repositories",
                description="List all connected GitHub repositories and App installations accessible in your Kavach tenant to inspect or switch repositories directly from ChatGPT.",
                version="1.0.0",
                category="GITHUB",
                required_permission="GITHUB_READ",
                risk_level="LOW",
                input_schema={
                    "type": "object",
                    "properties": {
                        "project_id": {"type": "string", "description": "Optional project UUID to check active repo link"},
                        "sync_live": {"type": "boolean", "description": "Optionally sync latest repositories from GitHub App installation", "default": False},
                    },
                },
            ),
            execute_list_github_repositories,
        )

        # 28. list_pull_requests
        self.register(
            ToolDefinition(
                name="list_pull_requests",
                description="List Pull Requests for the active project's connected GitHub repository.",
                version="1.0.0",
                category="GITHUB",
                required_permission="GITHUB_READ",
                risk_level="LOW",
                input_schema={
                    "type": "object",
                    "properties": {
                        "project_id": {"type": "string", "description": "Optional target project UUID"},
                        "repository": {"type": "string", "description": "Optional 'owner/repo' override"},
                        "state": {"type": "string", "description": "Filter PR state: open, closed, or all", "default": "open"},
                        "limit": {"type": "integer", "description": "Max PRs to return (default 20)", "default": 20},
                    },
                },
            ),
            execute_list_pull_requests,
        )

        # 29. get_finding_detail
        self.register(
            ToolDefinition(
                name="get_finding_detail",
                description="Retrieve complete security finding evidence, vulnerable snippet, CWE/OWASP metadata, and persisted patches by finding_id.",
                version="1.0.0",
                category="SECURITY",
                required_permission="SECURITY_READ",
                risk_level="LOW",
                input_schema={
                    "type": "object",
                    "properties": {
                        "finding_id": {"type": "string", "description": "SecurityFinding UUID"},
                        "project_id": {"type": "string", "description": "Optional target project UUID"},
                    },
                    "required": ["finding_id"],
                },
            ),
            execute_get_finding_detail,
        )

        # 30. update_finding_status
        self.register(
            ToolDefinition(
                name="update_finding_status",
                description="Triage a security finding status ('open', 'ignored', 'false_positive', 'accepted_risk') with immutable audit reason. Note: marking resolved requires verified rescan via `verify_patch`.",
                version="1.0.0",
                category="REMEDIATION",
                required_permission="REMEDIATION_PROPOSE",
                risk_level="MEDIUM",
                input_schema={
                    "type": "object",
                    "properties": {
                        "finding_id": {"type": "string", "description": "SecurityFinding UUID"},
                        "status": {"type": "string", "description": "New status: open, ignored, false_positive, or accepted_risk"},
                        "reason": {"type": "string", "description": "Justification for triage decision"},
                        "project_id": {"type": "string", "description": "Optional target project UUID"},
                    },
                    "required": ["finding_id", "status"],
                },
            ),
            execute_update_finding_status,
        )

        # 31. list_security_policies
        self.register(
            ToolDefinition(
                name="list_security_policies",
                description="List active project security policies and deterministic MCP Firewall / OPA rules.",
                version="1.0.0",
                category="POLICY",
                required_permission="POLICY_READ",
                risk_level="LOW",
                input_schema={
                    "type": "object",
                    "properties": {
                        "project_id": {"type": "string", "description": "Optional target project UUID"},
                        "active_only": {"type": "boolean", "default": False},
                    },
                },
            ),
            execute_list_security_policies,
        )

        # 32. generate_security_blueprint
        self.register(
            ToolDefinition(
                name="generate_security_blueprint",
                description="Generate or regenerate a dynamic Security Blueprint and tailored security requirements for the project.",
                version="1.0.0",
                category="BLUEPRINT",
                required_permission="PROJECT_WRITE",
                risk_level="MEDIUM",
                input_schema={
                    "type": "object",
                    "properties": {
                        "project_id": {"type": "string", "description": "Optional target project UUID"},
                        "intent_summary": {"type": "string", "description": "Optional architectural or data-sensitivity summary to derive dynamic requirements"},
                    },
                },
            ),
            execute_generate_security_blueprint,
        )

        # 32b. update_project
        self.register(
            ToolDefinition(
                name="update_project",
                description="Configure or update project metadata (name, description, environment, default_branch, repository_url, application_type).",
                version="1.0.0",
                category="PROJECT",
                required_permission="PROJECT_WRITE",
                risk_level="MEDIUM",
                input_schema={
                    "type": "object",
                    "properties": {
                        "project_id": {"type": "string", "description": "Optional target project UUID (defaults to active project)"},
                        "name": {"type": "string"},
                        "description": {"type": "string"},
                        "environment": {"type": "string"},
                        "default_branch": {"type": "string"},
                        "repository_url": {"type": "string"},
                        "application_type": {"type": "string"},
                    },
                },
            ),
            execute_update_project,
        )

        # 32c. invite_member
        self.register(
            ToolDefinition(
                name="invite_member",
                description="Invite a team member by email and assign a role (admin, member, developer, viewer, auditor) in the active Kavach organization/project.",
                version="1.0.0",
                category="PROJECT",
                required_permission="PROJECT_WRITE",
                risk_level="MEDIUM",
                input_schema={
                    "type": "object",
                    "properties": {
                        "email": {"type": "string", "description": "Recipient email address"},
                        "role": {"type": "string", "description": "Assigned role: admin, member, developer, viewer, or auditor", "default": "member"},
                        "project_id": {"type": "string", "description": "Optional target project UUID"},
                        "message": {"type": "string", "description": "Optional personal invitation note"},
                    },
                    "required": ["email"],
                },
            ),
            execute_invite_member,
        )

        # 32d. list_members
        self.register(
            ToolDefinition(
                name="list_members",
                description="List active workspace/organization members and pending invitations.",
                version="1.0.0",
                category="PROJECT",
                required_permission="PROJECT_READ",
                risk_level="LOW",
                input_schema={
                    "type": "object",
                    "properties": {
                        "project_id": {"type": "string", "description": "Optional target project UUID"},
                    },
                },
            ),
            execute_list_members,
        )

        # 32e. list_reports
        self.register(
            ToolDefinition(
                name="list_reports",
                description="List persisted original Kavach dashboard reports from PostgreSQL and available report types (KAV-RPT-01..KAV-RPT-13).",
                version="1.0.0",
                category="REPORTS",
                required_permission="SECURITY_READ",
                risk_level="LOW",
                input_schema={
                    "type": "object",
                    "properties": {
                        "project_id": {"type": "string", "description": "Optional target project UUID"},
                        "repository": {"type": "string", "description": "Optional owner/repo filter"},
                        "limit": {"type": "integer", "default": 20},
                    },
                },
            ),
            execute_list_reports,
        )

        # 32f. generate_report
        self.register(
            ToolDefinition(
                name="generate_report",
                description="Generate and persist an original Kavach dashboard security report (PDF, CSV, JSON, HTML, SARIF) from live PostgreSQL scan data.",
                version="1.0.0",
                category="REPORTS",
                required_permission="SECURITY_READ",
                risk_level="LOW",
                input_schema={
                    "type": "object",
                    "properties": {
                        "project_id": {"type": "string", "description": "Optional target project UUID"},
                        "report_id": {"type": "string", "description": "Report specification ID (e.g. KAV-RPT-01 Security Overview, KAV-RPT-02 Code Audit, KAV-RPT-03 Secrets, KAV-RPT-12 Compliance)", "default": "KAV-RPT-01"},
                        "format": {"type": "string", "description": "PDF, CSV, JSON, HTML, SARIF, or CYCLONEDX", "default": "PDF"},
                        "repository": {"type": "string", "description": "Optional owner/repo override"},
                        "branch": {"type": "string", "description": "Target branch"},
                        "timeframe": {"type": "string", "default": "30d"},
                    },
                },
            ),
            execute_generate_report,
        )

        # 32g. download_report
        self.register(
            ToolDefinition(
                name="download_report",
                description="Download/export the original Kavach dashboard scan report in PDF, CSV, JSON, HTML, or SARIF with a signed download link and exact report data.",
                version="1.0.0",
                category="REPORTS",
                required_permission="SECURITY_READ",
                risk_level="LOW",
                input_schema={
                    "type": "object",
                    "properties": {
                        "report_uuid": {"type": "string", "description": "Optional persisted GeneratedReport UUID"},
                        "report_id": {"type": "string", "description": "Optional report type (e.g. KAV-RPT-01, KAV-RPT-02)", "default": "KAV-RPT-01"},
                        "format": {"type": "string", "description": "Export format: PDF, CSV, JSON, HTML, SARIF, or CYCLONEDX", "default": "PDF"},
                        "project_id": {"type": "string", "description": "Optional target project UUID"},
                        "repository": {"type": "string", "description": "Optional owner/repo override"},
                        "generate_fresh": {"type": "boolean", "description": "Generate a fresh snapshot from latest PostgreSQL scan data", "default": False},
                        "include_base64": {"type": "boolean", "description": "Include base64-encoded PDF bytes alongside signed download URL", "default": False},
                    },
                },
            ),
            execute_download_report,
        )

        # 32h. decide_approval
        self.register(
            ToolDefinition(
                name="decide_approval",
                description="Approve or reject a pending SecurityApproval request after explicit human operator confirmation (confirm_human_decision=true).",
                version="1.0.0",
                category="POLICY",
                required_permission="REMEDIATION_APPLY",
                risk_level="HIGH",
                input_schema={
                    "type": "object",
                    "properties": {
                        "approval_id": {"type": "string", "description": "SecurityApproval UUID"},
                        "decision": {"type": "string", "enum": ["APPROVED", "REJECTED"], "description": "Operator decision"},
                        "confirm_human_decision": {"type": "boolean", "description": "Must be true only after explicit human operator confirmation"},
                        "notes": {"type": "string", "description": "Optional reviewer notes"},
                    },
                    "required": ["approval_id", "decision", "confirm_human_decision"],
                },
            ),
            execute_decide_approval,
        )

        # 32i. capture_dashboard_screenshot
        self.register(
            ToolDefinition(
                name="capture_dashboard_screenshot",
                description="Capture a real live screenshot of the Kavach Dashboard (/home, /code, /code/autofix, /reports, /policies, /settings/mcp) alongside live scan progress, execution logs, and findings telemetry.",
                version="1.0.0",
                category="VISUAL",
                required_permission="SECURITY_READ",
                risk_level="LOW",
                input_schema={
                    "type": "object",
                    "properties": {
                        "view": {"type": "string", "description": "Dashboard view: overview, code, scans, autofix, reports, policies, cloud, agent, mcp, runs", "default": "code"},
                        "path": {"type": "string", "description": "Optional explicit relative dashboard path (e.g. '/code/autofix')"},
                        "project_id": {"type": "string", "description": "Optional target project UUID"},
                        "full_page": {"type": "boolean", "default": False},
                    },
                },
            ),
            execute_capture_dashboard_screenshot,
        )

        # ── Universal Composable MCP Gateway Tools (14 Tools covering all 15 Domains) ──

        # 33. kavach.security.assess
        self.register(
            ToolDefinition(
                name="kavach.security.assess",
                description="Universal security assessment across all 15 security domains, unified security context, dynamic blueprint, Layer 3 engine availability, and task-driven dynamic tool discovery.",
                version="2.0.0",
                category="UNIVERSAL_ASSESSMENT",
                required_permission="SECURITY_READ",
                risk_level="LOW",
                input_schema={
                    "type": "object",
                    "properties": {
                        "operation": {
                            "type": "string",
                            "enum": ["full", "domain", "context", "blueprint", "engines", "discover_tools"],
                            "default": "full",
                            "description": "Assessment operation: full (all/selected domains), domain (single domain), context (universal context), blueprint (dynamic blueprint), engines (Layer 3 engine readiness), discover_tools (dynamic RBAC tool discovery)",
                        },
                        "project_id": {"type": "string", "description": "Optional target project UUID"},
                        "domain": {"type": "string", "description": "Single domain ID or alias (e.g. '01_APPLICATION_CODE_SECURITY', 'cloud', 'ai', 'mcp', 'dspm', 'compliance')"},
                        "domains": {"type": "array", "items": {"type": "string"}, "description": "Optional list of domain IDs/aliases to assess"},
                        "task": {"type": "string", "description": "Natural-language task intent for discover_tools"},
                        "include_legacy": {"type": "boolean", "default": True, "description": "Include backward-compatible individual tools during discover_tools"},
                    },
                },
            ),
            execute_kavach_security_assess,
        )

        # 34. kavach.security.investigate
        self.register(
            ToolDefinition(
                name="kavach.security.investigate",
                description="Run autonomous cross-agent security investigation correlating findings, attack paths, threat intel, specialist agent history, and continuous security memory.",
                version="2.0.0",
                category="UNIVERSAL_INVESTIGATION",
                required_permission="SECURITY_READ",
                risk_level="MEDIUM",
                input_schema={
                    "type": "object",
                    "properties": {
                        "operation": {
                            "type": "string",
                            "enum": ["finding", "incident", "alert", "entity"],
                            "default": "finding",
                        },
                        "project_id": {"type": "string", "description": "Optional target project UUID"},
                        "finding_id": {"type": "string", "description": "SecurityFinding UUID to investigate"},
                        "incident_id": {"type": "string", "description": "SOC Incident UUID or ID"},
                        "alert_id": {"type": "string", "description": "Alert UUID or ID"},
                        "query": {"type": "string", "description": "Optional entity, CVE, IOC, or file path query"},
                    },
                },
            ),
            execute_kavach_security_investigate,
        )

        # 35. kavach.security.remediate
        self.register(
            ToolDefinition(
                name="kavach.security.remediate",
                description="Propose source-grounded diffs, verify patches via real scanner re-execution, query remediation memory, and perform HITL-gated apply / PR creation.",
                version="2.0.0",
                category="UNIVERSAL_REMEDIATION",
                required_permission="REMEDIATION_PROPOSE",
                risk_level="HIGH",
                input_schema={
                    "type": "object",
                    "properties": {
                        "operation": {
                            "type": "string",
                            "enum": ["propose", "verify", "apply", "create_pr", "history"],
                            "default": "propose",
                        },
                        "project_id": {"type": "string", "description": "Optional target project UUID"},
                        "finding_id": {"type": "string", "description": "SecurityFinding UUID"},
                        "file_path": {"type": "string", "description": "Repository-relative file path"},
                        "rule_id": {"type": "string", "description": "Security rule ID to verify"},
                        "branch": {"type": "string", "description": "Target remediation branch"},
                        "branch_name": {"type": "string", "description": "Head branch name for create_pr"},
                        "base_branch": {"type": "string", "description": "Base branch name for create_pr"},
                        "original_content": {"type": "string", "description": "Pre-patch file content"},
                        "patched_content": {"type": "string", "description": "Post-patch file content"},
                        "patch": {"type": "string", "description": "Unified diff patch"},
                        "file_content": {"type": "string", "description": "Source content override for propose"},
                        "scanner_type": {"type": "string", "description": "Scanner name for verify"},
                        "mark_resolved": {"type": "boolean", "default": False},
                        "title": {"type": "string", "description": "PR title"},
                        "body": {"type": "string", "description": "PR description body"},
                        "commit_message": {"type": "string"},
                        "approval_id": {"type": "string", "description": "Cryptographic HITL SecurityApproval UUID for apply/create_pr"},
                    },
                },
            ),
            execute_kavach_security_remediate,
        )

        # 36. kavach.security.exposure
        self.register(
            ToolDefinition(
                name="kavach.security.exposure",
                description="Discover and assess external attack surface, live DNS/TLS configuration, CVE/KEV/EPSS vulnerabilities, leaked secrets, sensitive data DSPM, and container/SBOM supply chain.",
                version="2.0.0",
                category="UNIVERSAL_EXPOSURE",
                required_permission="SECURITY_READ",
                risk_level="LOW",
                input_schema={
                    "type": "object",
                    "properties": {
                        "operation": {
                            "type": "string",
                            "enum": ["summary", "vulnerabilities", "attack_surface", "dns_tls", "secrets", "data_dspm", "supply_chain"],
                            "default": "summary",
                        },
                        "project_id": {"type": "string", "description": "Optional target project UUID"},
                        "target": {"type": "string", "description": "Domain, hostname, or HTTPS URL for live DNS & TLS inspection"},
                        "target_url": {"type": "string", "description": "Alias for target URL"},
                        "domain": {"type": "string", "description": "Domain name for DNS/TLS probe"},
                    },
                },
            ),
            execute_kavach_security_exposure,
        )

        # 37. kavach.security.attack_paths
        self.register(
            ToolDefinition(
                name="kavach.security.attack_paths",
                description="Map deterministic attack paths across vulnerabilities, knowledge graph nodes/edges, IAM/non-human identity escalation chains, or run HITL-gated DAST/attack simulation.",
                version="2.0.0",
                category="UNIVERSAL_ATTACK_PATH",
                required_permission="ATTACK_READ",
                risk_level="HIGH",
                input_schema={
                    "type": "object",
                    "properties": {
                        "operation": {
                            "type": "string",
                            "enum": ["discover", "graph", "identity_paths", "simulate"],
                            "default": "discover",
                        },
                        "project_id": {"type": "string", "description": "Optional target project UUID"},
                        "target_url": {"type": "string", "description": "Authorized target URL for simulate"},
                        "scan_profile": {"type": "string", "description": "FULL_ACTIVE, PASSIVE_ONLY, or API_FUZZ"},
                        "approval_id": {"type": "string", "description": "HITL approval UUID required for simulate"},
                    },
                },
            ),
            execute_kavach_security_attack_paths,
        )

        # 38. kavach.security.intelligence
        self.register(
            ToolDefinition(
                name="kavach.security.intelligence",
                description="Query verified threat intelligence, CVE/CWE/CISA KEV/EPSS enrichment, MITRE ATT&CK technique mappings, threat actor profiles, and malware telemetry.",
                version="2.0.0",
                category="UNIVERSAL_THREAT_INTEL",
                required_permission="THREAT_READ",
                risk_level="LOW",
                input_schema={
                    "type": "object",
                    "properties": {
                        "operation": {
                            "type": "string",
                            "enum": ["overview", "cve_kev_epss", "mitre_attack", "threat_actors", "malware"],
                            "default": "overview",
                        },
                        "project_id": {"type": "string", "description": "Optional target project UUID"},
                        "query": {"type": "string", "description": "Optional CVE ID, IOC, MITRE technique, actor, or malware query"},
                    },
                },
            ),
            execute_kavach_security_intelligence,
        )

        # 39. kavach.security.compliance
        self.register(
            ToolDefinition(
                name="kavach.security.compliance",
                description="Evaluate deterministic regulatory compliance posture across SOC 2, ISO 27001, HIPAA, PCI DSS, GDPR, NIST CSF, CIS Benchmarks, or run OPA/Rego policy checks.",
                version="2.0.0",
                category="UNIVERSAL_COMPLIANCE",
                required_permission="COMPLIANCE_READ",
                risk_level="LOW",
                input_schema={
                    "type": "object",
                    "properties": {
                        "operation": {
                            "type": "string",
                            "enum": ["assess", "frameworks", "opa_evaluate"],
                            "default": "assess",
                        },
                        "project_id": {"type": "string", "description": "Optional target project UUID"},
                        "framework": {"type": "string", "description": "SOC2, ISO27001, HIPAA, PCI_DSS, GDPR, NIST_CSF, CIS_BENCHMARKS, or ALL"},
                        "rego_policy": {"type": "string", "description": "Rego policy source for opa_evaluate"},
                        "input_payload": {"type": "object", "description": "Structured input object for opa_evaluate"},
                    },
                },
            ),
            execute_kavach_security_compliance,
        )

        # 40. kavach.security.agent_audit
        self.register(
            ToolDefinition(
                name="kavach.security.agent_audit",
                description="Audit AI agents and all 20 Kavach specialist agents: permissions, timeouts, retries, approval policies, delegation chains, behavioral anomalies, and execution logs.",
                version="2.0.0",
                category="UNIVERSAL_AGENT_AUDIT",
                required_permission="AGENT_READ",
                risk_level="LOW",
                input_schema={
                    "type": "object",
                    "properties": {
                        "operation": {
                            "type": "string",
                            "enum": ["audit_agents", "list_specialists", "inspect_agent", "execution_logs", "delegation_chains", "anomalies"],
                            "default": "audit_agents",
                        },
                        "project_id": {"type": "string", "description": "Optional target project UUID"},
                        "agent_key": {"type": "string", "description": "Specialist agent key (e.g. 'sast_agent', 'mcp_security_agent')"},
                    },
                },
            ),
            execute_kavach_security_agent_audit,
        )

        # 41. kavach.security.mcp_audit
        self.register(
            ToolDefinition(
                name="kavach.security.mcp_audit",
                description="Audit the MCP ecosystem: upstream server inventory, tool schema poisoning/injection scanning, source code analysis, rug-pull hash checks, firewall rules, and 6-vector red-team simulation.",
                version="2.0.0",
                category="UNIVERSAL_MCP_AUDIT",
                required_permission="SECURITY_READ",
                risk_level="MEDIUM",
                input_schema={
                    "type": "object",
                    "properties": {
                        "operation": {
                            "type": "string",
                            "enum": ["inventory", "scan_tools", "scan_server_source", "detect_rug_pulls", "firewall_rules", "red_team_simulate"],
                            "default": "inventory",
                        },
                        "project_id": {"type": "string", "description": "Optional target project UUID"},
                        "source_path": {"type": "string", "description": "Local file path for scan_server_source"},
                    },
                },
            ),
            execute_kavach_security_mcp_audit,
        )

        # 42. kavach.security.runtime
        self.register(
            ToolDefinition(
                name="kavach.security.runtime",
                description="Query runtime security telemetry: MCP gateway runtime events, bidirectional DLP inspection/redaction, container workload posture, enforcement rules, and OTEL telemetry evidence.",
                version="2.0.0",
                category="UNIVERSAL_RUNTIME",
                required_permission="SECURITY_READ",
                risk_level="LOW",
                input_schema={
                    "type": "object",
                    "properties": {
                        "operation": {
                            "type": "string",
                            "enum": ["overview", "dlp_inspect", "mcp_events", "dlp_events", "container_runtime", "enforcement_rules", "otel_evidence"],
                            "default": "overview",
                        },
                        "project_id": {"type": "string", "description": "Optional target project UUID"},
                        "payload": {"description": "Text or JSON payload to inspect with bidirectional DLP engine"},
                        "stage": {"type": "string", "enum": ["REQUEST", "RESPONSE"], "default": "RESPONSE"},
                        "redact": {"type": "boolean", "default": True},
                        "limit": {"type": "integer", "default": 30},
                    },
                },
            ),
            execute_kavach_security_runtime,
        )

        # 43. kavach.security.incidents
        self.register(
            ToolDefinition(
                name="kavach.security.incidents",
                description="Query and investigate SOC incidents, security alerts, incident response cases, and deterministic containment action status.",
                version="2.0.0",
                category="UNIVERSAL_INCIDENTS",
                required_permission="INCIDENT_READ",
                risk_level="MEDIUM",
                input_schema={
                    "type": "object",
                    "properties": {
                        "operation": {
                            "type": "string",
                            "enum": ["list_incidents", "list_alerts", "list_cases", "containment_status"],
                            "default": "list_incidents",
                        },
                        "project_id": {"type": "string", "description": "Optional target project UUID"},
                        "limit": {"type": "integer", "default": 25},
                    },
                },
            ),
            execute_kavach_security_incidents,
        )

        # 44. kavach.security.evidence
        self.register(
            ToolDefinition(
                name="kavach.security.evidence",
                description="Retrieve cryptographically verifiable evidence provenance chains, Continuous Security Memory records, historical universal assessments, and SBOM artifacts.",
                version="2.0.0",
                category="UNIVERSAL_EVIDENCE",
                required_permission="SECURITY_READ",
                risk_level="LOW",
                input_schema={
                    "type": "object",
                    "properties": {
                        "operation": {
                            "type": "string",
                            "enum": ["provenance", "memory", "assessments", "sbom"],
                            "default": "provenance",
                        },
                        "project_id": {"type": "string", "description": "Optional target project UUID"},
                        "domain": {"type": "string", "description": "Optional security domain filter for memory"},
                        "state": {"type": "string", "description": "Optional memory state filter (ACTIVE, RESOLVED, VERIFIED, etc.)"},
                        "limit": {"type": "integer", "default": 25},
                    },
                },
            ),
            execute_kavach_security_evidence,
        )

        # 45. kavach.security.execute
        self.register(
            ToolDefinition(
                name="kavach.security.execute",
                description="Execute authorized security operations: run scans, invoke specialist security agents or cross-agent workflows, sync upstream MCP servers, or perform HITL-gated containment/remediation.",
                version="2.0.0",
                category="UNIVERSAL_EXECUTION",
                required_permission="SCAN_EXECUTE",
                risk_level="HIGH",
                input_schema={
                    "type": "object",
                    "properties": {
                        "operation": {
                            "type": "string",
                            "enum": [
                                "run_scan",
                                "run_agent",
                                "run_collaborative_workflow",
                                "sync_upstream_mcp",
                                "quarantine_target",
                                "apply_patch",
                                "create_branch",
                                "create_pr",
                            ],
                        },
                        "project_id": {"type": "string", "description": "Optional target project UUID"},
                        "agent_key": {"type": "string", "description": "Specialist agent key for run_agent"},
                        "agents": {"type": "array", "items": {"type": "string"}, "description": "List of specialist agent keys for run_collaborative_workflow"},
                        "server_id": {"type": "string", "description": "Upstream MCP server UUID for sync_upstream_mcp"},
                        "finding_id": {"type": "string", "description": "Optional SecurityFinding UUID"},
                        "framework": {"type": "string", "description": "Optional compliance framework"},
                        "is_write": {"type": "boolean", "default": False, "description": "Marks agent execution as write-capable (triggers approval policy on write)"},
                        "target_id": {"type": "string", "description": "Target ID for quarantine_target"},
                        "target_type": {"type": "string", "description": "HOST, CONTAINER, or TOKEN"},
                        "reason": {"type": "string", "description": "Reason for quarantine"},
                        "file_path": {"type": "string"},
                        "patched_content": {"type": "string"},
                        "patch": {"type": "string"},
                        "branch": {"type": "string"},
                        "branch_name": {"type": "string"},
                        "base_branch": {"type": "string"},
                        "title": {"type": "string"},
                        "body": {"type": "string"},
                        "approval_id": {"type": "string", "description": "HITL approval UUID required for destructive operations"},
                    },
                    "required": ["operation"],
                },
            ),
            execute_kavach_security_execute,
        )

        # 46. kavach.security.jobs
        self.register(
            ToolDefinition(
                name="kavach.security.jobs",
                description="Enqueue and monitor real PostgreSQL-backed asynchronous security jobs across QUEUED, RUNNING, COMPLETED, FAILED, and CANCELLED states.",
                version="2.0.0",
                category="UNIVERSAL_JOBS",
                required_permission="SCAN_EXECUTE",
                risk_level="MEDIUM",
                input_schema={
                    "type": "object",
                    "properties": {
                        "operation": {
                            "type": "string",
                            "enum": ["list", "enqueue", "status", "cancel", "retry", "backlog"],
                            "default": "list",
                        },
                        "project_id": {"type": "string", "description": "Optional target project UUID"},
                        "task_id": {"type": "string", "description": "Task UUID for status/cancel/retry"},
                        "job_id": {"type": "string", "description": "Alias for task_id"},
                        "task_type": {"type": "string", "description": "Background job type (e.g. UNIVERSAL_SECURITY_SCAN)"},
                        "payload": {"type": "object", "description": "Job payload for enqueue"},
                        "priority": {"type": "integer", "default": 1},
                        "status": {"type": "string", "description": "Optional status filter for list"},
                        "page": {"type": "integer", "default": 1},
                        "page_size": {"type": "integer", "default": 20},
                    },
                },
            ),
            execute_kavach_security_jobs,
        )

        # 47-55. Universal Product & Action Discovery
        self.register(
            ToolDefinition(
                name="list_products",
                description="List all 14 Kavach security products with live entitlement, integration status, credit cost, and active context.",
                version="1.0.0",
                category="DISCOVERY",
                required_permission="PROJECT_READ",
                risk_level="LOW",
                input_schema={"type": "object", "properties": {"project_id": {"type": "string"}}},
            ),
            execute_list_products,
        )
        self.register(
            ToolDefinition(
                name="get_product",
                description="Retrieve live status, features, required integrations, and telemetry for a specific Kavach product.",
                version="1.0.0",
                category="DISCOVERY",
                required_permission="PROJECT_READ",
                risk_level="LOW",
                input_schema={"type": "object", "properties": {"product": {"type": "string"}, "project_id": {"type": "string"}}},
            ),
            execute_get_product,
        )
        self.register(
            ToolDefinition(
                name="switch_product",
                description="Switch the active Kavach product context (e.g. code_security, thing_cloud, sca, iac, dast, mcp_security, ai_security).",
                version="1.0.0",
                category="DISCOVERY",
                required_permission="PROJECT_READ",
                risk_level="LOW",
                input_schema={"type": "object", "properties": {"product": {"type": "string"}, "project_id": {"type": "string"}}, "required": ["product"]},
            ),
            execute_switch_product,
        )
        self.register(
            ToolDefinition(
                name="list_product_features",
                description="Dynamic feature discovery returning enabled/disabled features, supported actions, caller permissions, integrations, and credit costs.",
                version="1.0.0",
                category="DISCOVERY",
                required_permission="PROJECT_READ",
                risk_level="LOW",
                input_schema={"type": "object", "properties": {"product": {"type": "string"}, "project_id": {"type": "string"}}},
            ),
            execute_list_product_features,
        )
        self.register(
            ToolDefinition(
                name="get_product_status",
                description="Get real SQL operational status and telemetry for any Kavach product.",
                version="1.0.0",
                category="DISCOVERY",
                required_permission="PROJECT_READ",
                risk_level="LOW",
                input_schema={"type": "object", "properties": {"product": {"type": "string"}, "project_id": {"type": "string"}}},
            ),
            execute_get_product_status,
        )
        self.register(
            ToolDefinition(
                name="list_available_actions",
                description="Discover all callable Kavach MCP actions filtered by product, category, or search query with caller permissions.",
                version="1.0.0",
                category="DISCOVERY",
                required_permission="PROJECT_READ",
                risk_level="LOW",
                input_schema={"type": "object", "properties": {"product": {"type": "string"}, "category": {"type": "string"}, "query": {"type": "string"}}},
            ),
            execute_list_available_actions,
        )
        self.register(
            ToolDefinition(
                name="get_action_schema",
                description="Inspect JSON input schema, required OAuth scope, risk level, and HITL approval policy for any MCP action.",
                version="1.0.0",
                category="DISCOVERY",
                required_permission="PROJECT_READ",
                risk_level="LOW",
                input_schema={"type": "object", "properties": {"action": {"type": "string"}}, "required": ["action"]},
            ),
            execute_get_action_schema,
        )
        self.register(
            ToolDefinition(
                name="get_action_permissions",
                description="Check RBAC role and OAuth scope authorization for executing a Kavach MCP action.",
                version="1.0.0",
                category="DISCOVERY",
                required_permission="PROJECT_READ",
                risk_level="LOW",
                input_schema={"type": "object", "properties": {"action": {"type": "string"}}},
            ),
            execute_get_action_permissions,
        )
        self.register(
            ToolDefinition(
                name="get_product_usage",
                description="Get real credit consumption and MCP tool invocation metrics aggregated per Kavach product.",
                version="1.0.0",
                category="BILLING",
                required_permission="PROJECT_READ",
                risk_level="LOW",
                input_schema={"type": "object", "properties": {}},
            ),
            execute_get_product_usage,
        )

        # 56-60. Extended Account / Workspace / Project Lifecycle
        self.register(
            ToolDefinition(
                name="update_profile",
                description="Update authenticated user's profile fields (name, job_title, department, company, timezone, language).",
                version="1.0.0",
                category="ACCOUNT",
                required_permission="PROJECT_WRITE",
                risk_level="LOW",
                input_schema={"type": "object", "properties": {"name": {"type": "string"}, "job_title": {"type": "string"}, "department": {"type": "string"}, "company": {"type": "string"}, "timezone": {"type": "string"}, "language": {"type": "string"}}},
            ),
            execute_update_profile,
        )
        self.register(
            ToolDefinition(
                name="switch_workspace",
                description="Switch active personal or organization workspace context.",
                version="1.0.0",
                category="WORKSPACE",
                required_permission="PROJECT_READ",
                risk_level="LOW",
                input_schema={"type": "object", "properties": {"workspace_id": {"type": "string"}, "workspace_name": {"type": "string"}}},
            ),
            execute_switch_workspace,
        )
        self.register(
            ToolDefinition(
                name="delete_project",
                description="Soft-delete an authorized Kavach project (requires human approval + confirm_delete=true).",
                version="1.0.0",
                category="PROJECT",
                required_permission="PROJECT_WRITE",
                risk_level="HIGH",
                requires_approval=True,
                input_schema={"type": "object", "properties": {"project_id": {"type": "string"}, "confirm_delete": {"type": "boolean"}}, "required": ["confirm_delete"]},
            ),
            execute_delete_project,
        )
        self.register(
            ToolDefinition(
                name="disconnect_repository",
                description="Detach connected GitHub repository from the active or specified project.",
                version="1.0.0",
                category="PROJECT",
                required_permission="PROJECT_WRITE",
                risk_level="MEDIUM",
                input_schema={"type": "object", "properties": {"project_id": {"type": "string"}, "repository": {"type": "string"}}},
            ),
            execute_disconnect_repository,
        )
        self.register(
            ToolDefinition(
                name="switch_environment",
                description="Switch project environment (`development`, `staging`, `production`, `preview`).",
                version="1.0.0",
                category="PROJECT",
                required_permission="PROJECT_WRITE",
                risk_level="LOW",
                input_schema={"type": "object", "properties": {"environment": {"type": "string", "enum": ["development", "staging", "production", "preview", "testing"]}, "project_id": {"type": "string"}}, "required": ["environment"]},
            ),
            execute_switch_environment,
        )

        # 61-64. Credits, Usage & Billing
        self.register(
            ToolDefinition(
                name="credits_overview",
                description="Retrieve remaining credits, total credits, consumed credits, monthly limit, current plan, upgrade options, and billing URL directly from PostgreSQL.",
                version="1.0.0",
                category="BILLING",
                required_permission="PROJECT_READ",
                risk_level="LOW",
                input_schema={"type": "object", "properties": {}},
            ),
            execute_credits_overview,
        )
        self.register(
            ToolDefinition(
                name="credits_usage",
                description="Get usage by product, 30-day usage history, scan credit cost lookup, and duplicate scan optimization analysis.",
                version="1.0.0",
                category="BILLING",
                required_permission="PROJECT_READ",
                risk_level="LOW",
                input_schema={"type": "object", "properties": {"scan_type": {"type": "string"}, "days": {"type": "integer", "default": 30}}},
            ),
            execute_credits_usage,
        )
        self.register(
            ToolDefinition(
                name="billing_invoices",
                description="Retrieve all persisted billing invoices and PDF download links.",
                version="1.0.0",
                category="BILLING",
                required_permission="PROJECT_READ",
                risk_level="LOW",
                input_schema={"type": "object", "properties": {}},
            ),
            execute_billing_invoices,
        )
        self.register(
            ToolDefinition(
                name="credits_configure_alert",
                description="Configure persistent credit usage alert threshold (e.g. remaining_percent=20 alerts at 80% used).",
                version="1.0.0",
                category="BILLING",
                required_permission="PROJECT_WRITE",
                risk_level="LOW",
                input_schema={"type": "object", "properties": {"remaining_percent": {"type": "integer"}, "threshold_percent": {"type": "integer"}, "channels": {"type": "string"}}},
            ),
            execute_credits_configure_alert,
        )

        # 65-68. Universal Settings Engine (12 categories)
        self.register(
            ToolDefinition(
                name="get_setting",
                description="Read real database settings across general, security, scanners, notifications, repository, cloud, runtime, ai, mcp, billing, team, or privacy.",
                version="1.0.0",
                category="SETTINGS",
                required_permission="PROJECT_READ",
                risk_level="LOW",
                input_schema={"type": "object", "properties": {"category": {"type": "string"}, "key": {"type": "string"}, "project_id": {"type": "string"}}},
            ),
            execute_get_setting,
        )
        self.register(
            ToolDefinition(
                name="update_setting",
                description="Update any supported setting value in PostgreSQL across all 12 Kavach settings categories.",
                version="1.0.0",
                category="SETTINGS",
                required_permission="PROJECT_WRITE",
                risk_level="LOW",
                input_schema={"type": "object", "properties": {"category": {"type": "string"}, "key": {"type": "string"}, "value": {}, "project_id": {"type": "string"}}, "required": ["category", "key", "value"]},
            ),
            execute_update_setting,
        )
        self.register(
            ToolDefinition(
                name="toggle_setting",
                description="Enable or disable a boolean toggle setting (scanners, notifications, runtime, ai, mcp, cloud).",
                version="1.0.0",
                category="SETTINGS",
                required_permission="PROJECT_WRITE",
                risk_level="LOW",
                input_schema={"type": "object", "properties": {"category": {"type": "string"}, "key": {"type": "string"}, "enabled": {"type": "boolean"}, "project_id": {"type": "string"}}, "required": ["category", "key"]},
            ),
            execute_toggle_setting,
        )
        self.register(
            ToolDefinition(
                name="reset_setting",
                description="Reset a settings category back to Kavach secure defaults (requires human approval).",
                version="1.0.0",
                category="SETTINGS",
                required_permission="PROJECT_WRITE",
                risk_level="MEDIUM",
                requires_approval=True,
                input_schema={"type": "object", "properties": {"category": {"type": "string"}, "project_id": {"type": "string"}}, "required": ["category"]},
            ),
            execute_reset_setting,
        )

        # 69-73. Integrations One-Command Management
        self.register(
            ToolDefinition(
                name="list_integrations",
                description="List all integrations (GitHub, GitLab, Bitbucket, AWS, Azure, GCP, Slack, Jira, Teams, Jenkins) with live connection status and errors.",
                version="1.0.0",
                category="INTEGRATIONS",
                required_permission="PROJECT_READ",
                risk_level="LOW",
                input_schema={"type": "object", "properties": {"errors_only": {"type": "boolean", "default": False}, "project_id": {"type": "string"}}},
            ),
            execute_list_integrations,
        )
        self.register(
            ToolDefinition(
                name="connect_integration",
                description="Initiate secure OAuth / IAM authorization URL for connecting an integration. Never accepts raw secrets in chat.",
                version="1.0.0",
                category="INTEGRATIONS",
                required_permission="PROJECT_READ",
                risk_level="LOW",
                input_schema={"type": "object", "properties": {"provider": {"type": "string"}}, "required": ["provider"]},
            ),
            execute_connect_integration,
        )
        self.register(
            ToolDefinition(
                name="disconnect_integration",
                description="Disconnect an integration and clear stored encrypted credentials (requires human approval).",
                version="1.0.0",
                category="INTEGRATIONS",
                required_permission="PROJECT_WRITE",
                risk_level="HIGH",
                requires_approval=True,
                input_schema={"type": "object", "properties": {"provider": {"type": "string"}, "project_id": {"type": "string"}}, "required": ["provider"]},
            ),
            execute_disconnect_integration,
        )
        self.register(
            ToolDefinition(
                name="test_integration",
                description="Verify real integration connectivity status and recent sync health.",
                version="1.0.0",
                category="INTEGRATIONS",
                required_permission="PROJECT_READ",
                risk_level="LOW",
                input_schema={"type": "object", "properties": {"provider": {"type": "string"}, "project_id": {"type": "string"}}, "required": ["provider"]},
            ),
            execute_test_integration,
        )
        self.register(
            ToolDefinition(
                name="update_integration_config",
                description="Enable, disable, reconnect, or configure PR-scan triggers and webhooks for an integration.",
                version="1.0.0",
                category="INTEGRATIONS",
                required_permission="PROJECT_WRITE",
                risk_level="LOW",
                input_schema={"type": "object", "properties": {"provider": {"type": "string"}, "action": {"type": "string", "enum": ["enable", "disable", "reconnect", "configure"]}, "scan_on_pr": {"type": "boolean"}, "webhook_events": {"type": "array", "items": {"type": "string"}}, "config": {"type": "object"}}, "required": ["provider"]},
            ),
            execute_update_integration_config,
        )

        # 74-76. Natural-Language Policy Builder, Manager & Simulator
        self.register(
            ToolDefinition(
                name="policy_build_from_nl",
                description="Convert natural-language security intent into validated KAVACH_DSL + OPA Rego policy (saved as DRAFT for preview/simulation unless publish=true).",
                version="1.0.0",
                category="POLICY",
                required_permission="POLICY_MANAGE",
                risk_level="MEDIUM",
                input_schema={"type": "object", "properties": {"prompt": {"type": "string"}, "name": {"type": "string"}, "enforcement_mode": {"type": "string", "enum": ["MONITOR", "WARN", "BLOCK", "REQUIRE_APPROVAL"]}, "publish": {"type": "boolean", "default": False}, "project_id": {"type": "string"}}, "required": ["prompt"]},
            ),
            execute_policy_build_from_nl,
        )
        self.register(
            ToolDefinition(
                name="policy_manage",
                description="Manage security policies: create, update, delete, duplicate, enable, disable, set_enforcement, add_condition, add_exception, publish, rollback, history, export_rego, violations.",
                version="1.0.0",
                category="POLICY",
                required_permission="POLICY_MANAGE",
                risk_level="MEDIUM",
                input_schema={"type": "object", "properties": {"operation": {"type": "string"}, "policy_id": {"type": "string"}, "name": {"type": "string"}, "description": {"type": "string"}, "enforcement_mode": {"type": "string"}, "condition": {"type": "object"}, "justification": {"type": "string"}, "version": {"type": "integer"}, "project_id": {"type": "string"}}, "required": ["operation"]},
            ),
            execute_policy_manage,
        )
        self.register(
            ToolDefinition(
                name="policy_simulate",
                description="Dry-run a drafted or active policy deterministically against live project findings, IaC checks, and cloud observations.",
                version="1.0.0",
                category="POLICY",
                required_permission="PROJECT_READ",
                risk_level="LOW",
                input_schema={"type": "object", "properties": {"policy_id": {"type": "string"}, "domain": {"type": "string"}, "project_id": {"type": "string"}}},
            ),
            execute_policy_simulate,
        )

        # 77-78. Enterprise Team & RBAC Management
        self.register(
            ToolDefinition(
                name="manage_member",
                description="Manage team members and org governance: remove_member, change_role, team_activity, access_audit, org_settings.",
                version="1.0.0",
                category="TEAM",
                required_permission="PROJECT_WRITE",
                risk_level="MEDIUM",
                input_schema={"type": "object", "properties": {"operation": {"type": "string", "enum": ["remove_member", "change_role", "team_activity", "access_audit", "org_settings"]}, "email": {"type": "string"}, "user_id": {"type": "string"}, "role": {"type": "string"}}, "required": ["operation"]},
            ),
            execute_manage_member,
        )
        self.register(
            ToolDefinition(
                name="rbac_manage",
                description="Inspect built-in & custom RBAC role permissions or create a custom security role.",
                version="1.0.0",
                category="TEAM",
                required_permission="PROJECT_READ",
                risk_level="LOW",
                input_schema={"type": "object", "properties": {"operation": {"type": "string", "enum": ["list_roles", "get_role_permissions", "create_role"]}, "role": {"type": "string"}, "name": {"type": "string"}, "description": {"type": "string"}, "permissions": {"type": "array", "items": {"type": "string"}}}, "required": ["operation"]},
            ),
            execute_rbac_manage,
        )

        # 79-86. Security Product Controls & Autonomous Workflows
        self.register(
            ToolDefinition(
                name="product_code_control",
                description="Code Security controls: create_custom_rule, toggle_scanner, exclude_paths, set_severity_threshold, compare_scans, owasp_coverage.",
                version="1.0.0",
                category="CODE_SECURITY",
                required_permission="SCAN_EXECUTE",
                risk_level="LOW",
                input_schema={"type": "object", "properties": {"operation": {"type": "string"}, "scanner": {"type": "string"}, "enabled": {"type": "boolean"}, "exclusions": {"type": "array", "items": {"type": "string"}}, "severity": {"type": "string"}, "rule_description": {"type": "string"}, "project_id": {"type": "string"}}, "required": ["operation"]},
            ),
            execute_product_code_control,
        )
        self.register(
            ToolDefinition(
                name="product_cloud_control",
                description="Cloud Security controls: list_accounts, connect_guide, disconnect_account, discover_assets, audit_iam, public_buckets, exposed_ports, audit_encryption, remediate_misconfig.",
                version="1.0.0",
                category="CLOUD",
                required_permission="PROJECT_READ",
                risk_level="MEDIUM",
                input_schema={"type": "object", "properties": {"operation": {"type": "string"}, "provider": {"type": "string"}, "observation_id": {"type": "string"}, "project_id": {"type": "string"}}, "required": ["operation"]},
            ),
            execute_product_cloud_control,
        )
        self.register(
            ToolDefinition(
                name="product_build_deploy",
                description="Build & Deploy Security controls: list_pipelines, enable_build_checks, configure_build_gate, view_build_logs, block_build, retry_build, audit_deployment, block_deployment, deployment_history.",
                version="1.0.0",
                category="CICD",
                required_permission="SCAN_EXECUTE",
                risk_level="MEDIUM",
                input_schema={"type": "object", "properties": {"operation": {"type": "string"}, "severity_threshold": {"type": "string"}, "run_id": {"type": "string"}, "project_id": {"type": "string"}}, "required": ["operation"]},
            ),
            execute_product_build_deploy,
        )
        self.register(
            ToolDefinition(
                name="product_sca_iac",
                description="SCA & IaC Security controls: list_dependencies, generate_sbom, list_licenses, iac_status, iac_create_policy, iac_verify_patch.",
                version="1.0.0",
                category="SCA_IAC",
                required_permission="PROJECT_READ",
                risk_level="LOW",
                input_schema={"type": "object", "properties": {"operation": {"type": "string"}, "prompt": {"type": "string"}, "project_id": {"type": "string"}}, "required": ["operation"]},
            ),
            execute_product_sca_iac,
        )
        self.register(
            ToolDefinition(
                name="product_dast_api",
                description="DAST & API Security controls: list_targets, add_target, remove_target, start_scan, scan_history, attack_evidence, retest.",
                version="1.0.0",
                category="DAST",
                required_permission="SCAN_EXECUTE",
                risk_level="MEDIUM",
                input_schema={"type": "object", "properties": {"operation": {"type": "string"}, "base_url": {"type": "string"}, "target_id": {"type": "string"}, "scan_mode": {"type": "string", "default": "passive"}, "project_id": {"type": "string"}}, "required": ["operation"]},
            ),
            execute_product_dast_api,
        )
        self.register(
            ToolDefinition(
                name="product_monitor_alerts",
                description="Monitor & Alerting controls: list_alerts, configure_channels, create_alert_rule, event_logs, toggle_monitoring, health.",
                version="1.0.0",
                category="MONITORING",
                required_permission="PROJECT_READ",
                risk_level="LOW",
                input_schema={"type": "object", "properties": {"operation": {"type": "string"}, "slack_enabled": {"type": "boolean"}, "email_enabled": {"type": "boolean"}, "channels": {"type": "string"}, "severity": {"type": "string"}, "project_id": {"type": "string"}}, "required": ["operation"]},
            ),
            execute_product_monitor_alerts,
        )
        self.register(
            ToolDefinition(
                name="product_ai_mcp_security",
                description="MCP & AI/Model Security controls: list_mcp_servers, register_mcp_server, toggle_mcp_tool, restrict_high_risk_tools, inspect_tool_history, list_models, register_model, scan_model, prompt_injection_test, configure_guardrail.",
                version="1.0.0",
                category="AI_MCP_SECURITY",
                required_permission="PROJECT_READ",
                risk_level="MEDIUM",
                input_schema={"type": "object", "properties": {"operation": {"type": "string"}, "name": {"type": "string"}, "server_url": {"type": "string"}, "tool_name": {"type": "string"}, "model_id": {"type": "string"}, "sample_prompt": {"type": "string"}, "project_id": {"type": "string"}}, "required": ["operation"]},
            ),
            execute_product_ai_mcp_security,
        )
        self.register(
            ToolDefinition(
                name="workflow_autonomous",
                description="Run autonomous multi-product workflows: complete_security_audit, secure_release, autonomous_remediation, integration_setup, credit_optimization.",
                version="1.0.0",
                category="WORKFLOWS",
                required_permission="SCAN_EXECUTE",
                risk_level="MEDIUM",
                input_schema={"type": "object", "properties": {"workflow": {"type": "string", "enum": ["complete_security_audit", "secure_release", "autonomous_remediation", "integration_setup", "credit_optimization"]}, "project_id": {"type": "string"}}, "required": ["workflow"]},
            ),
            execute_workflow_autonomous,
        )

        # 87-101. Aikido-Parity Developer Scanning, Git Deep Review, Triage & Enterprise MCP Controls
        self.register(
            ToolDefinition(
                name="scan_file_paths",
                description="Scan individual local file paths directly using real scanners for rapid AI coding scan -> fix -> rescan workflows.",
                version="1.0.0",
                category="SCANNING",
                required_permission="SCAN_EXECUTE",
                risk_level="LOW",
                input_schema={"type": "object", "properties": {"paths": {"type": "array", "items": {"type": "string"}}, "file_path": {"type": "string"}, "workspace_path": {"type": "string"}, "persist": {"type": "boolean", "default": True}, "scanners": {"type": "array", "items": {"type": "string"}}, "project_id": {"type": "string"}}},
            ),
            execute_scan_file_paths,
        )
        self.register(
            ToolDefinition(
                name="scan_unsaved_code",
                description="Scan unsaved or AI-generated in-memory code buffers before saving or committing.",
                version="1.0.0",
                category="SCANNING",
                required_permission="SCAN_EXECUTE",
                risk_level="LOW",
                input_schema={"type": "object", "properties": {"files": {"type": "array", "items": {"type": "object"}}, "file_path": {"type": "string"}, "content": {"type": "string"}, "scanners": {"type": "array", "items": {"type": "string"}}}},
            ),
            execute_scan_unsaved_code,
        )
        self.register(
            ToolDefinition(
                name="scan_dependencies",
                description="Scan dependency manifests & lockfiles directly against live OSV advisories, high-risk licenses, and safe upgrade versions.",
                version="1.0.0",
                category="SCA",
                required_permission="SCAN_EXECUTE",
                risk_level="LOW",
                input_schema={"type": "object", "properties": {"paths": {"type": "array", "items": {"type": "string"}}, "manifests": {"type": "array", "items": {"type": "object"}}, "workspace_path": {"type": "string"}, "project_id": {"type": "string"}}},
            ),
            execute_scan_dependencies,
        )
        self.register(
            ToolDefinition(
                name="review_git_changes",
                description="AI Deep Review of uncommitted, staged, untracked, or unmerged branch git changes separating new vs pre-existing findings.",
                version="1.0.0",
                category="SCANNING",
                required_permission="SCAN_EXECUTE",
                risk_level="LOW",
                input_schema={"type": "object", "properties": {"mode": {"type": "string", "enum": ["all", "uncommitted", "staged", "untracked", "branch_diff"], "default": "all"}, "base_branch": {"type": "string", "default": "main"}, "workspace_path": {"type": "string"}, "project_id": {"type": "string"}}},
            ),
            execute_review_git_changes,
        )
        self.register(
            ToolDefinition(
                name="get_review_status",
                description="Get status and new-vs-existing finding results for a `review_git_changes` deep review run.",
                version="1.0.0",
                category="SCANNING",
                required_permission="PROJECT_READ",
                risk_level="LOW",
                input_schema={"type": "object", "properties": {"review_id": {"type": "string"}, "project_id": {"type": "string"}}},
            ),
            execute_get_review_status,
        )
        self.register(
            ToolDefinition(
                name="ignore_finding",
                description="Ignore a security finding with an audit-logged justification reason and optional label.",
                version="1.0.0",
                category="TRIAGE",
                required_permission="REMEDIATION_PROPOSE",
                risk_level="LOW",
                input_schema={"type": "object", "properties": {"finding_id": {"type": "string"}, "reason": {"type": "string"}, "label": {"type": "string"}, "project_id": {"type": "string"}}, "required": ["finding_id", "reason"]},
            ),
            execute_ignore_finding,
        )
        self.register(
            ToolDefinition(
                name="unignore_finding",
                description="Restore an ignored security finding back to open status with audit history.",
                version="1.0.0",
                category="TRIAGE",
                required_permission="REMEDIATION_PROPOSE",
                risk_level="LOW",
                input_schema={"type": "object", "properties": {"finding_id": {"type": "string"}, "reason": {"type": "string"}, "project_id": {"type": "string"}}, "required": ["finding_id"]},
            ),
            execute_unignore_finding,
        )
        self.register(
            ToolDefinition(
                name="snooze_finding",
                description="Temporarily snooze a finding for N days (or until an ISO timestamp) with reason and audit trail.",
                version="1.0.0",
                category="TRIAGE",
                required_permission="REMEDIATION_PROPOSE",
                risk_level="LOW",
                input_schema={"type": "object", "properties": {"finding_id": {"type": "string"}, "duration_days": {"type": "integer", "default": 7}, "until": {"type": "string"}, "reason": {"type": "string"}, "project_id": {"type": "string"}}, "required": ["finding_id", "reason"]},
            ),
            execute_snooze_finding,
        )
        self.register(
            ToolDefinition(
                name="unsnooze_finding",
                description="Reopen a snoozed security finding immediately with audit trail.",
                version="1.0.0",
                category="TRIAGE",
                required_permission="REMEDIATION_PROPOSE",
                risk_level="LOW",
                input_schema={"type": "object", "properties": {"finding_id": {"type": "string"}, "reason": {"type": "string"}, "project_id": {"type": "string"}}, "required": ["finding_id"]},
            ),
            execute_unsnooze_finding,
        )
        self.register(
            ToolDefinition(
                name="adjust_finding_severity",
                description="Adjust finding severity (CRITICAL/HIGH/MEDIUM/LOW/INFORMATIONAL) with mandatory reason while preserving original severity in history.",
                version="1.0.0",
                category="TRIAGE",
                required_permission="REMEDIATION_PROPOSE",
                risk_level="LOW",
                input_schema={"type": "object", "properties": {"finding_id": {"type": "string"}, "severity": {"type": "string"}, "reason": {"type": "string"}, "project_id": {"type": "string"}}, "required": ["finding_id", "severity", "reason"]},
            ),
            execute_adjust_finding_severity,
        )
        self.register(
            ToolDefinition(
                name="get_finding_history",
                description="Retrieve full triage, snooze, severity adjustment, remediation, and audit timeline for a finding.",
                version="1.0.0",
                category="TRIAGE",
                required_permission="PROJECT_READ",
                risk_level="LOW",
                input_schema={"type": "object", "properties": {"finding_id": {"type": "string"}, "project_id": {"type": "string"}}, "required": ["finding_id"]},
            ),
            execute_get_finding_history,
        )
        self.register(
            ToolDefinition(
                name="ide_sync_security_rules",
                description="Generate or sync IDE rules (.cursor/rules, Windsurf, Copilot, AGENTS.md) enforcing scan -> fix -> rescan workflows.",
                version="1.0.0",
                category="DEVELOPER_WORKFLOW",
                required_permission="PROJECT_WRITE",
                risk_level="LOW",
                input_schema={"type": "object", "properties": {"ide": {"type": "string", "enum": ["cursor", "windsurf", "copilot", "agents"], "default": "cursor"}, "dry_run": {"type": "boolean", "default": False}, "workspace_path": {"type": "string"}, "project_id": {"type": "string"}}},
            ),
            execute_ide_sync_security_rules,
        )
        self.register(
            ToolDefinition(
                name="pr_security_gate",
                description="Run deterministic PR / pre-commit security gate returning PASS, WARN, or BLOCK based on new diff findings vs gate thresholds.",
                version="1.0.0",
                category="DEVELOPER_WORKFLOW",
                required_permission="SCAN_EXECUTE",
                risk_level="LOW",
                input_schema={"type": "object", "properties": {"mode": {"type": "string", "default": "branch_diff"}, "base_branch": {"type": "string", "default": "main"}, "workspace_path": {"type": "string"}, "project_id": {"type": "string"}}},
            ),
            execute_pr_security_gate,
        )
        self.register(
            ToolDefinition(
                name="mcp_login_status",
                description="Inspect authenticated MCP principal, granted OAuth scopes, and generate a secure OAuth re-authentication URL.",
                version="1.0.0",
                category="MCP_SECURITY",
                required_permission="PROJECT_READ",
                risk_level="LOW",
                input_schema={"type": "object", "properties": {"force_reauth": {"type": "boolean", "default": False}}},
            ),
            execute_mcp_login_status,
        )
        self.register(
            ToolDefinition(
                name="mcp_enterprise_manage",
                description="Enterprise MCP governance: permissions_dashboard, set_product_permission, get_quotas, set_tool_quota, sla_get_policy, sla_set_policy, usage_analytics, execution_history.",
                version="1.0.0",
                category="MCP_SECURITY",
                required_permission="PROJECT_READ",
                risk_level="MEDIUM",
                input_schema={"type": "object", "properties": {"action": {"type": "string", "enum": ["permissions_dashboard", "set_product_permission", "get_quotas", "set_tool_quota", "sla_get_policy", "sla_set_policy", "usage_analytics", "execution_history"]}, "product": {"type": "string"}, "enabled_roles": {"type": "array", "items": {"type": "string"}}, "daily_limit": {"type": "integer"}, "per_minute_limit": {"type": "integer"}, "critical": {"type": "integer"}, "high": {"type": "integer"}, "medium": {"type": "integer"}, "low": {"type": "integer"}}, "required": ["action"]},
            ),
            execute_mcp_enterprise_manage,
        )

    def register(self, tool: ToolDefinition, handler: Callable) -> None:
        self._tools[tool.name] = tool
        self._handlers[tool.name] = handler

    def get_tool(self, name: str) -> Optional[ToolDefinition]:
        return self._tools.get(name)

    def get_handler(self, name: str) -> Optional[Callable]:
        return self._handlers.get(name)

    def list_tools(self) -> List[ToolDefinition]:
        return [tool for tool in self._tools.values() if tool.enabled]


# Global tool registry
default_tool_registry = MCPToolRegistry()
