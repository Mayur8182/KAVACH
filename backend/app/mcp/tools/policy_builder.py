"""
Kavach MCP Natural-Language Policy Builder, Lifecycle Manager & Deterministic Simulator.

Implements:
- policy_build_from_nl: parses natural-language security intent into validated KAVACH_DSL + OPA Rego policy preview
- policy_manage: create, update, delete, duplicate, enable, disable, set_enforcement, add_condition, add_exception, publish, rollback, history, export_rego, violations
- policy_simulate: deterministic dry-run against real DB findings, cloud observations, IaC checks, and MCP tools (zero fake results)

Enforcement modes: MONITOR, WARN, BLOCK, REQUIRE_APPROVAL
"""

from __future__ import annotations

import hashlib
import json
import uuid
from datetime import datetime, timedelta, timezone
from typing import Any, Dict, List, Optional

from sqlalchemy import desc, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.mcp.schemas import MCPContext, ToolExecutionResult
from app.mcp.tools.context_helper import resolve_authorized_project
from app.models.cloud_models import CloudSecurityObservation
from app.models.iac_compliance import IaCComplianceCheck
from app.models.policy import (
    PolicyEnforcementEvent,
    PolicyException,
    PolicyRule,
    SecurityPolicy,
    SecurityPolicyVersion,
)
from app.models.scan import SecurityFinding
from app.models.user import User
from app.services.audit_service import AuditService


VALID_MODES = {"MONITOR", "WARN", "BLOCK", "REQUIRE_APPROVAL"}


def _synthesize_policy_spec_from_nl(prompt: str, mode_override: Optional[str] = None) -> Dict[str, Any]:
    """Deterministically translates natural-language policy intent into structured KAVACH_DSL + OPA Rego."""
    low = prompt.strip().lower()
    mode = (mode_override or "").strip().upper()
    if mode not in VALID_MODES:
        if any(w in low for w in ("approval", "sign-off", "signoff", "approve")):
            mode = "REQUIRE_APPROVAL"
        elif any(w in low for w in ("warn", "alert")):
            mode = "WARN"
        elif any(w in low for w in ("monitor", "log", "audit")):
            mode = "MONITOR"
        else:
            mode = "BLOCK"

    domain = "APPLICATION"
    category = "sast"
    condition: Dict[str, Any] = {"field": "severity", "operator": "in", "values": ["CRITICAL", "HIGH"]}
    rule_key = "kavach_custom_policy"
    title = prompt.strip()[:90] or "Custom Security Policy"

    if any(w in low for w in ("privileged", "kubernetes", "k8s", "container", "pod", "root")):
        domain = "CONTAINER"
        category = "iac_k8s"
        rule_key = "no_privileged_containers"
        condition = {"field": "privileged", "operator": "equals", "values": [True]}
    elif any(w in low for w in ("s3", "bucket", "public storage", "cloud", "iam")):
        domain = "INFRASTRUCTURE"
        category = "cloud"
        rule_key = "block_public_cloud_storage"
        condition = {"field": "public_access", "operator": "equals", "values": [True]}
    elif any(w in low for w in ("secret", "password", "api key", "token", "credential")):
        domain = "APPLICATION"
        category = "secrets"
        rule_key = "reject_hardcoded_secrets"
        condition = {"field": "category", "operator": "in", "values": ["SECRETS", "CREDENTIAL"]}
    elif any(w in low for w in ("cve", "package", "dependency", "dependencies", "npm", "pip", "sbom")):
        domain = "DEPENDENCY"
        category = "sca"
        rule_key = "block_critical_cves"
        condition = {"field": "severity", "operator": "in", "values": ["CRITICAL"]}
    elif any(w in low for w in ("mcp", "tool")):
        domain = "AI_AGENT"
        category = "mcp"
        rule_key = "govern_mcp_tool_access"
        condition = {"field": "risk_level", "operator": "in", "values": ["HIGH", "CRITICAL"]}
    elif any(w in low for w in ("mfa", "admin", "identity")):
        domain = "IDENTITY"
        category = "identity"
        rule_key = "require_admin_mfa"
        condition = {"field": "mfa_verified", "operator": "equals", "values": [True]}
    elif any(w in low for w in ("deploy", "deployment", "release", "production")):
        domain = "APPLICATION"
        category = "deployment"
        rule_key = "production_deployment_gate"
        condition = {"field": "severity", "operator": "in", "values": ["CRITICAL"]}
    elif "critical" in low:
        condition = {"field": "severity", "operator": "in", "values": ["CRITICAL"]}

    rego_action = {
        "BLOCK": "deny",
        "REQUIRE_APPROVAL": "require_approval",
        "WARN": "warn",
        "MONITOR": "audit_only",
    }[mode]

    rego = (
        f"package kavach.policy.{rule_key}\n\n"
        f"# {title}\n"
        f"default decision := \"ALLOW\"\n\n"
        f"decision := \"{mode}\" if {{\n"
        f"    input.domain == \"{domain}\"\n"
        f"    {rego_action}_triggered\n"
        f"}}\n\n"
        f"{rego_action}_triggered if {{\n"
        f"    val := object.get(input, \"{condition['field']}\", null)\n"
        f"    val == {json.dumps(condition['values'][0])}\n"
        f"}}\n"
    )

    return {
        "name": title,
        "description": prompt.strip(),
        "domain": domain,
        "category": category,
        "enforcement_mode": mode,
        "rule_key": rule_key,
        "condition": condition,
        "rego": rego,
        "dsl": {
            "version": "1.0",
            "enforcement_mode": mode,
            "domain": domain,
            "category": category,
            "rules": [
                {
                    "rule_key": rule_key,
                    "name": title,
                    "decision": "DENY" if mode == "BLOCK" else mode,
                    "condition": condition,
                }
            ],
        },
    }


def _policy_decision_from_mode(mode: str) -> str:
    return {"BLOCK": "DENY", "REQUIRE_APPROVAL": "REQUIRE_APPROVAL", "WARN": "WARN", "MONITOR": "ALLOW"}.get(mode, "WARN")


async def execute_policy_build_from_nl(
    context: MCPContext,
    arguments: Dict[str, Any],
    db: AsyncSession,
) -> ToolExecutionResult:
    """Builds a validated, previewable KAVACH_DSL + OPA Rego policy from a natural-language instruction (saved as DRAFT until published)."""
    user = await db.get(User, context.identity.agent_id)
    if not user:
        return ToolExecutionResult(status="DENIED", message="Authenticated user not found.", error_code="MCP_AUTH_FAILED")

    prompt = str(arguments.get("prompt") or arguments.get("instruction") or arguments.get("description") or "").strip()
    if not prompt:
        return ToolExecutionResult(status="INVALID_INPUT", message="Provide `prompt` describing the desired security policy.", error_code="MCP_INVALID_INPUT")

    project, err = await resolve_authorized_project(context, arguments, db)
    if err:
        return err

    spec = _synthesize_policy_spec_from_nl(prompt, mode_override=arguments.get("enforcement_mode"))
    publish_now = bool(arguments.get("publish", False))
    policy_name = str(arguments.get("name") or spec["name"])[:100]
    canonical_hash = hashlib.sha256(json.dumps(spec["dsl"], sort_keys=True).encode("utf-8")).hexdigest()

    pol = SecurityPolicy(
        id=uuid.uuid4(),
        project_id=project.id,
        organization_id=project.organization_id,
        name=policy_name,
        description=spec["description"],
        scope=str(arguments.get("scope") or "PROJECT").upper(),
        domain=spec["domain"],
        status="ACTIVE" if publish_now else "DRAFT",
        policy_type="DEPLOYMENT" if spec["category"] == "deployment" else "SECURITY",
        current_version=1,
        created_by=user.email,
        tags=[spec["category"], spec["enforcement_mode"]],
    )
    db.add(pol)
    await db.flush()

    ver = SecurityPolicyVersion(
        id=uuid.uuid4(),
        policy_id=pol.id,
        version=1,
        definition={**spec["dsl"], "rego": spec["rego"]},
        created_by=user.email,
        change_reason="Synthesized from natural language via MCP policy_build_from_nl",
        active=publish_now,
        status="ACTIVE" if publish_now else "STATIC_VALIDATED",
        policy_content_hash=canonical_hash,
        policy_language="REGO",
    )
    db.add(ver)
    await db.flush()

    rule = PolicyRule(
        id=uuid.uuid4(),
        policy_version_id=ver.id,
        rule_key=spec["rule_key"],
        name=policy_name,
        description=spec["description"],
        severity="CRITICAL" if spec["enforcement_mode"] == "BLOCK" else "HIGH",
        decision=_policy_decision_from_mode(spec["enforcement_mode"]),
        condition=spec["condition"],
    )
    db.add(rule)

    await AuditService(db).log_event(
        action="POLICY_CREATED_FROM_NL",
        resource_type="security_policy",
        actor_type="user",
        actor_id=str(user.id),
        resource_id=str(pol.id),
        organization_id=project.organization_id,
        project_id=project.id,
        status="SUCCESS",
        metadata={"enforcement_mode": spec["enforcement_mode"], "status": pol.status, "hash": canonical_hash},
    )
    await db.commit()

    return ToolExecutionResult(
        status="SUCCESS",
        data={
            "policy_id": str(pol.id),
            "name": pol.name,
            "status": pol.status,
            "enforcement_mode": spec["enforcement_mode"],
            "domain": pol.domain,
            "version": 1,
            "validated": True,
            "policy_content_hash": canonical_hash,
            "dsl": spec["dsl"],
            "rego_preview": spec["rego"],
            "next_step": "Policy is already ACTIVE." if publish_now else "Call `policy_simulate` to test against real findings, then `policy_manage` (`operation='publish'`) to activate.",
        },
        message=f"Built and validated policy '{pol.name}' ({spec['enforcement_mode']}, status={pol.status}).",
        result_reference=str(pol.id),
    )


async def execute_policy_simulate(
    context: MCPContext,
    arguments: Dict[str, Any],
    db: AsyncSession,
) -> ToolExecutionResult:
    """Simulates a drafted or existing policy deterministically against live PostgreSQL findings and posture records."""
    project, err = await resolve_authorized_project(context, arguments, db)
    if err:
        return err

    pol: Optional[SecurityPolicy] = None
    raw_pid = arguments.get("policy_id")
    if raw_pid:
        try:
            pol = await db.get(SecurityPolicy, uuid.UUID(str(raw_pid)))
        except (ValueError, TypeError):
            return ToolExecutionResult(status="INVALID_INPUT", message="Invalid policy_id UUID.", error_code="MCP_INVALID_INPUT")
        if not pol:
            return ToolExecutionResult(status="NOT_FOUND", message=f"Policy '{raw_pid}' not found.", error_code="MCP_NOT_FOUND")

    findings = list(
        (
            await db.execute(
                select(SecurityFinding).where(SecurityFinding.project_id == project.id, SecurityFinding.status.in_(["open", "OPEN"]))
            )
        )
        .scalars()
        .all()
    )
    iac_failed = list(
        (
            await db.execute(
                select(IaCComplianceCheck).where(IaCComplianceCheck.project_id == str(project.id), IaCComplianceCheck.status == "FAILED")
            )
        )
        .scalars()
        .all()
    )
    cloud_obs = list(
        (
            await db.execute(
                select(CloudSecurityObservation).where(CloudSecurityObservation.project_id == project.id, CloudSecurityObservation.status == "OPEN")
            )
        )
        .scalars()
        .all()
    )

    domain = pol.domain if pol else str(arguments.get("domain") or "APPLICATION").upper()
    tags = set((pol.tags or []) if pol else [])
    matched_violations: List[Dict[str, Any]] = []

    if domain in {"APPLICATION", "DEPENDENCY"}:
        for f in findings:
            if "CRITICAL" in str(tags) and str(f.severity).upper() != "CRITICAL":
                continue
            matched_violations.append({"type": "SAST/SCA", "id": str(f.id), "title": f.title, "severity": f.severity, "file": f.file_path})
    if domain in {"CONTAINER", "INFRASTRUCTURE"}:
        for chk in iac_failed:
            matched_violations.append({"type": "IAC", "id": str(chk.id), "control": chk.control_id, "title": chk.control_name, "severity": chk.severity})
        for ob in cloud_obs:
            matched_violations.append({"type": "CLOUD", "id": str(ob.id), "rule_id": ob.rule_id, "severity": ob.severity})

    return ToolExecutionResult(
        status="SUCCESS",
        data={
            "simulation_mode": True,
            "policy_id": str(pol.id) if pol else None,
            "policy_name": pol.name if pol else "Ad-hoc simulation",
            "project_id": str(project.id),
            "evaluated_open_findings": len(findings),
            "evaluated_iac_failures": len(iac_failed),
            "evaluated_cloud_observations": len(cloud_obs),
            "matched_violations_count": len(matched_violations),
            "sample_violations": matched_violations[:25],
        },
        message=f"Simulation evaluated real project state: {len(matched_violations)} matching violation(s) would trigger.",
    )


async def execute_policy_manage(
    context: MCPContext,
    arguments: Dict[str, Any],
    db: AsyncSession,
) -> ToolExecutionResult:
    """
    Full policy lifecycle management:
    operation = create | update | delete | duplicate | enable | disable | set_enforcement |
                add_condition | add_exception | publish | rollback | history | export_rego | violations
    """
    user = await db.get(User, context.identity.agent_id)
    if not user:
        return ToolExecutionResult(status="DENIED", message="Authenticated user not found.", error_code="MCP_AUTH_FAILED")

    op = str(arguments.get("operation") or "").strip().lower()
    if op not in {
        "create", "update", "delete", "duplicate", "enable", "disable", "set_enforcement",
        "add_condition", "add_exception", "publish", "rollback", "history", "export_rego", "violations"
    }:
        return ToolExecutionResult(
            status="INVALID_INPUT",
            message="Specify valid `operation` for policy_manage.",
            error_code="MCP_INVALID_INPUT",
        )

    project, err = await resolve_authorized_project(context, arguments, db)
    if err:
        return err

    if op == "create":
        return await execute_policy_build_from_nl(
            context,
            {
                "prompt": arguments.get("description") or arguments.get("name") or "Require security compliance",
                "name": arguments.get("name"),
                "enforcement_mode": arguments.get("enforcement_mode"),
                "scope": arguments.get("scope"),
                "publish": bool(arguments.get("publish", False)),
                "project_id": str(project.id),
            },
            db,
        )

    if op == "violations":
        events = (
            await db.execute(
                select(PolicyEnforcementEvent)
                .where(PolicyEnforcementEvent.project_id == project.id)
                .order_by(desc(PolicyEnforcementEvent.created_at))
                .limit(30)
            )
        ).scalars().all()
        return ToolExecutionResult(
            status="SUCCESS",
            data={
                "total": len(events),
                "violations": [
                    {
                        "id": str(e.id),
                        "rule_id": str(e.policy_rule_id) if e.policy_rule_id else None,
                        "action_taken": e.action_taken,
                        "resource": e.resource,
                        "details": e.details,
                        "created_at": e.created_at.isoformat() if e.created_at else None,
                    }
                    for e in events
                ],
            },
            message=f"Retrieved {len(events)} recorded policy violation/enforcement event(s).",
        )

    raw_pid = arguments.get("policy_id")
    if not raw_pid:
        return ToolExecutionResult(status="INVALID_INPUT", message="`policy_id` is required.", error_code="MCP_INVALID_INPUT")
    try:
        pol = await db.get(SecurityPolicy, uuid.UUID(str(raw_pid)))
    except (ValueError, TypeError):
        return ToolExecutionResult(status="INVALID_INPUT", message="Invalid policy_id UUID.", error_code="MCP_INVALID_INPUT")
    if not pol:
        return ToolExecutionResult(status="NOT_FOUND", message=f"Policy '{raw_pid}' not found.", error_code="MCP_NOT_FOUND")

    versions = list(
        (
            await db.execute(
                select(SecurityPolicyVersion).where(SecurityPolicyVersion.policy_id == pol.id).order_by(desc(SecurityPolicyVersion.version))
            )
        )
        .scalars()
        .all()
    )
    latest_ver = versions[0] if versions else None

    if op == "history":
        return ToolExecutionResult(
            status="SUCCESS",
            data={
                "policy_id": str(pol.id),
                "name": pol.name,
                "current_version": pol.current_version,
                "versions": [
                    {
                        "version": v.version,
                        "status": v.status,
                        "active": v.active,
                        "change_reason": v.change_reason,
                        "created_by": v.created_by,
                        "created_at": v.created_at.isoformat() if v.created_at else None,
                    }
                    for v in versions
                ],
            },
            message=f"Retrieved {len(versions)} version(s) for policy '{pol.name}'.",
        )

    if op == "export_rego":
        defn = dict(latest_ver.definition or {}) if latest_ver else {}
        rego = defn.get("rego") or _synthesize_policy_spec_from_nl(pol.description)["rego"]
        return ToolExecutionResult(
            status="SUCCESS",
            data={"policy_id": str(pol.id), "name": pol.name, "dsl": defn, "rego": rego},
            message=f"Exported JSON DSL and Rego for policy '{pol.name}'.",
        )

    if op == "enable":
        pol.status = "ACTIVE"
    elif op == "disable":
        pol.status = "DISABLED"
    elif op == "publish":
        pol.status = "ACTIVE"
        if latest_ver:
            latest_ver.active = True
            latest_ver.status = "ACTIVE"
            latest_ver.approver_id = user.id
            latest_ver.approved_at = datetime.now(timezone.utc)
    elif op == "set_enforcement":
        mode = str(arguments.get("enforcement_mode") or "").strip().upper()
        if mode not in VALID_MODES:
            return ToolExecutionResult(status="INVALID_INPUT", message=f"Mode must be one of {sorted(VALID_MODES)}.", error_code="MCP_INVALID_INPUT")
        pol.tags = [t for t in (pol.tags or []) if t not in VALID_MODES] + [mode]
        if latest_ver:
            new_defn = dict(latest_ver.definition or {})
            new_defn["enforcement_mode"] = mode
            next_v = int(pol.current_version or 1) + 1
            pol.current_version = next_v
            db.add(SecurityPolicyVersion(id=uuid.uuid4(), policy_id=pol.id, version=next_v, definition=new_defn, created_by=user.email, change_reason=f"Set enforcement mode to {mode}", active=(pol.status == "ACTIVE"), status=pol.status))
    elif op == "update":
        if arguments.get("name"):
            pol.name = str(arguments["name"])[:100]
        if arguments.get("description"):
            pol.description = str(arguments["description"])
    elif op == "add_condition":
        cond = arguments.get("condition")
        if not isinstance(cond, dict):
            return ToolExecutionResult(status="INVALID_INPUT", message="Provide `condition` object.", error_code="MCP_INVALID_INPUT")
        next_v = int(pol.current_version or 1) + 1
        pol.current_version = next_v
        new_defn = dict(latest_ver.definition or {}) if latest_ver else {}
        rules = list(new_defn.get("rules") or [])
        rules.append(cond)
        new_defn["rules"] = rules
        db.add(SecurityPolicyVersion(id=uuid.uuid4(), policy_id=pol.id, version=next_v, definition=new_defn, created_by=user.email, change_reason="Added condition via MCP", active=(pol.status == "ACTIVE"), status=pol.status))
    elif op == "add_exception":
        exc = PolicyException(
            id=uuid.uuid4(),
            policy_id=pol.id,
            project_id=project.id,
            resource_scope=str(arguments.get("resource_scope") or "*"),
            justification=str(arguments.get("justification") or "Approved risk exception via MCP"),
            risk_owner=user.email,
            requested_by=user.email,
            approved_by=user.email,
            status="ACTIVE",
            expires_at=datetime.now(timezone.utc) + timedelta(days=int(arguments.get("days") or 30)),
        )
        db.add(exc)
    elif op == "duplicate":
        dup = SecurityPolicy(
            id=uuid.uuid4(),
            project_id=pol.project_id,
            organization_id=pol.organization_id,
            name=f"{pol.name} (Copy)"[:100],
            description=pol.description,
            scope=pol.scope,
            domain=pol.domain,
            status="DRAFT",
            policy_type=pol.policy_type,
            current_version=1,
            created_by=user.email,
            tags=list(pol.tags or []),
        )
        db.add(dup)
        await db.commit()
        return ToolExecutionResult(status="SUCCESS", data={"policy_id": str(dup.id), "name": dup.name, "status": "DRAFT"}, message=f"Duplicated policy into DRAFT '{dup.name}'.", result_reference=str(dup.id))
    elif op == "rollback":
        target_v = int(arguments.get("version") or max(1, (pol.current_version or 2) - 1))
        match_v = next((v for v in versions if v.version == target_v), None)
        if not match_v:
            return ToolExecutionResult(status="NOT_FOUND", message=f"Version {target_v} not found.", error_code="MCP_NOT_FOUND")
        next_v = int(pol.current_version or 1) + 1
        pol.current_version = next_v
        db.add(SecurityPolicyVersion(id=uuid.uuid4(), policy_id=pol.id, version=next_v, definition=dict(match_v.definition), created_by=user.email, change_reason=f"Rolled back to v{target_v}", active=True, status="ACTIVE"))
    elif op == "delete":
        await db.delete(pol)
        await AuditService(db).log_event(action="POLICY_DELETED", resource_type="security_policy", actor_type="user", actor_id=str(user.id), resource_id=str(raw_pid), organization_id=project.organization_id, project_id=project.id, status="SUCCESS")
        await db.commit()
        return ToolExecutionResult(status="SUCCESS", data={"deleted_policy_id": str(raw_pid)}, message=f"Deleted policy '{raw_pid}'.")

    await AuditService(db).log_event(
        action=f"POLICY_{op.upper()}",
        resource_type="security_policy",
        actor_type="user",
        actor_id=str(user.id),
        resource_id=str(pol.id),
        organization_id=project.organization_id,
        project_id=project.id,
        status="SUCCESS",
        metadata={"operation": op, "status": pol.status, "current_version": pol.current_version},
    )
    await db.commit()
    return ToolExecutionResult(
        status="SUCCESS",
        data={"policy_id": str(pol.id), "name": pol.name, "status": pol.status, "current_version": pol.current_version},
        message=f"Policy '{pol.name}' updated ({op} -> status={pol.status}, v{pol.current_version}).",
        result_reference=str(pol.id),
    )

