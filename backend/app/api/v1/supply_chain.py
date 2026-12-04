"""
Kavach Supply Chain Security API Router — /api/v1/supply-chain

Exposes real workspace state, asynchronous 6-stage scanning, live scan polling,
CycloneDX 1.5 SBOM JSON export, finding ignore/restore, and the 5-stage Auto Fix +
GitHub Pull Request (create / merge / rollback / verify) lifecycle.
"""

from __future__ import annotations

import json
import uuid
from typing import Any, Dict, List, Optional

from fastapi import APIRouter, Depends, HTTPException, Query, status
from fastapi.responses import Response
from sqlalchemy import desc, select
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import defer

from app.core.database import get_db
from app.core.security import get_current_user
from app.models.supply_chain_models import SupplyChainFinding, SupplyChainScan
from app.models.user import User
from app.services.supply_chain_remediation_agent import SupplyChainRemediationAgent
from app.services.supply_chain_workspace_service import (
    SupplyChainWorkspaceService,
    serialize_sc_finding,
    serialize_sc_scan,
)

router = APIRouter(prefix="/supply-chain", tags=["Supply Chain Security"])


@router.get("/workspace/state")
async def get_supply_chain_workspace_state(
    project_id: Optional[str] = Query(None),
    repository_id: Optional[str] = Query(None),
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> Dict[str, Any]:
    svc = SupplyChainWorkspaceService(db)
    pid = await svc.resolve_project_id(project_id, current_user)
    return await svc.get_workspace_state(pid, repository_id=repository_id, user=current_user)


@router.post("/workspace/scans", status_code=status.HTTP_202_ACCEPTED)
async def trigger_supply_chain_scan(
    payload: Dict[str, Any],
    project_id: Optional[str] = Query(None),
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> Dict[str, Any]:
    svc = SupplyChainWorkspaceService(db)
    pid = await svc.resolve_project_id(payload.get("project_id") or project_id, current_user)
    try:
        return await svc.trigger_scan(pid, payload, actor_id=str(current_user.id))
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc))


@router.get("/workspace/scans/{scan_id}")
async def get_supply_chain_scan_status(
    scan_id: str,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> Dict[str, Any]:
    try:
        s_uuid = uuid.UUID(scan_id)
    except ValueError:
        raise HTTPException(status_code=400, detail="Invalid scan ID")
    scan = await db.get(SupplyChainScan, s_uuid)
    if not scan:
        raise HTTPException(status_code=404, detail="Supply chain scan not found")

    f_rows = list(
        (
            await db.execute(
                select(SupplyChainFinding)
                .options(
                    defer(SupplyChainFinding.raw_file_content),
                    defer(SupplyChainFinding.proposed_file_content),
                )
                .where(SupplyChainFinding.scan_id == scan.id)
                .order_by(SupplyChainFinding.check_index.asc(), SupplyChainFinding.created_at.asc())
            )
        )
        .scalars()
        .all()
    )
    out = serialize_sc_scan(scan) or {}
    out["findings"] = [serialize_sc_finding(f) for f in f_rows]
    return out


@router.post("/workspace/scans/{scan_id}/cancel")
async def cancel_supply_chain_scan(
    scan_id: str,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> Dict[str, Any]:
    svc = SupplyChainWorkspaceService(db)
    try:
        return await svc.cancel_scan(scan_id)
    except ValueError as exc:
        raise HTTPException(status_code=404, detail=str(exc))


@router.get("/workspace/sbom/export")
async def export_supply_chain_sbom(
    project_id: Optional[str] = Query(None),
    repository_id: Optional[str] = Query(None),
    scan_id: Optional[str] = Query(None),
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> Response:
    svc = SupplyChainWorkspaceService(db)
    pid = await svc.resolve_project_id(project_id, current_user)
    scan: Optional[SupplyChainScan] = None
    if scan_id:
        try:
            scan = await db.get(SupplyChainScan, uuid.UUID(scan_id))
        except ValueError:
            raise HTTPException(status_code=400, detail="Invalid scan_id")
    if not scan:
        q = select(SupplyChainScan).where(SupplyChainScan.project_id == pid)
        if repository_id:
            repo = await svc.resolve_repository(pid, repository_id)
            if repo:
                q = q.where(SupplyChainScan.repository_id == repo.id)
        q = q.order_by(desc(SupplyChainScan.created_at)).limit(1)
        scan = (await db.execute(q)).scalar_one_or_none()

    if not scan or not scan.sbom_json:
        raise HTTPException(status_code=404, detail="No SBOM available yet. Run a supply chain scan first.")

    safe_repo = (scan.repository_name or "repository").replace("/", "-")
    filename = f"{safe_repo}-cyclonedx-sbom.json"
    body = json.dumps(scan.sbom_json, indent=2)
    return Response(
        content=body,
        media_type="application/json",
        headers={"Content-Disposition": f'attachment; filename="{filename}"'},
    )


@router.post("/workspace/findings/{finding_id}/ignore")
async def toggle_ignore_supply_chain_finding(
    finding_id: str,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> Dict[str, Any]:
    agent = SupplyChainRemediationAgent(db)
    actor_label = current_user.name or current_user.email or str(current_user.id)
    return await agent.toggle_ignore(finding_id, actor_label=actor_label)


@router.post("/workspace/findings/{finding_id}/assign")
async def assign_supply_chain_finding(
    finding_id: str,
    payload: Dict[str, Any],
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> Dict[str, Any]:
    svc = SupplyChainWorkspaceService(db)
    return await svc.assign_finding(
        finding_id=finding_id,
        actor_user=current_user,
        assignee_id=payload.get("assignee_id"),
        assignee_name=payload.get("assignee_name"),
        assignee_email=payload.get("assignee_email"),
    )


@router.post("/workspace/autofix/analyze")
async def analyze_supply_chain_autofix(
    payload: Dict[str, Any],
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> Dict[str, Any]:
    agent = SupplyChainRemediationAgent(db)
    return await agent.analyze(list(payload.get("finding_ids") or []), actor_id=str(current_user.id))


@router.post("/workspace/autofix/generate")
async def generate_supply_chain_autofix(
    payload: Dict[str, Any],
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> Dict[str, Any]:
    agent = SupplyChainRemediationAgent(db)
    return await agent.generate(list(payload.get("finding_ids") or []), actor_id=str(current_user.id))


@router.post("/workspace/autofix/test")
async def test_supply_chain_autofix(
    payload: Dict[str, Any],
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> Dict[str, Any]:
    agent = SupplyChainRemediationAgent(db)
    return await agent.test_patches(list(payload.get("finding_ids") or []), actor_id=str(current_user.id))


@router.post("/workspace/autofix/pr")
async def create_supply_chain_autofix_pr(
    payload: Dict[str, Any],
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> Dict[str, Any]:
    agent = SupplyChainRemediationAgent(db)
    return await agent.create_pr(list(payload.get("finding_ids") or []), actor_id=str(current_user.id))


@router.post("/workspace/prs/{pr_id}/merge")
async def merge_supply_chain_pr(
    pr_id: str,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> Dict[str, Any]:
    agent = SupplyChainRemediationAgent(db)
    return await agent.merge_pr(pr_id, actor_id=str(current_user.id))


@router.post("/workspace/prs/{pr_id}/rollback")
async def rollback_supply_chain_pr(
    pr_id: str,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> Dict[str, Any]:
    agent = SupplyChainRemediationAgent(db)
    return await agent.rollback_pr(pr_id, actor_id=str(current_user.id))


@router.post("/workspace/prs/{pr_id}/verify")
async def verify_supply_chain_pr(
    pr_id: str,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> Dict[str, Any]:
    agent = SupplyChainRemediationAgent(db)
    return await agent.verify_pr(pr_id, actor_id=str(current_user.id))

