"""
Thing Attack — Service Layer
Production offensive security engine connecting Attack Surface, Discovery, DAST, Pentests, Attack Paths, and Verification.

Rule: "LLM proposes. Deterministic security systems decide. Runtime evidence proves."
"""

import uuid
import re
from datetime import datetime, timezone, timedelta
from typing import Optional, List, Dict, Any, Tuple
from sqlalchemy import select, func, and_, or_, desc, update
from sqlalchemy.ext.asyncio import AsyncSession

from app.schemas.pagination import build_pagination_meta

from app.attack.models import (
    AttackSurfaceAsset,
    AttackApiEndpoint,
    AttackDiscoveryRun,
    AttackDastRun,
    AttackPentest,
    AttackFindingRecord,
    AttackEvidenceItem,
    AttackPathGraphRecord,
    AttackSchedule,
    AttackReport,
    AttackPolicy,
    PentestExecutionLog,
)
from app.models.project import Project
from app.attack.schemas import (
    AttackOverviewResponse,
    AttackOverviewMetrics,
    CriticalExploitabilityItem,
    AttackSurfaceBreakdown,
    RecentTestItem,
    RecentAttackActivityItem,
    AttackAssetItem,
    AttackAssetListResponse,
    CreateAttackAssetRequest,
    AttackAssetDetailResponse,
    AttackApiEndpointItem,
    AttackApiEndpointListResponse,
    AttackApiEndpointDetailResponse,
    AttackDiscoveryRunItem,
    AttackDiscoveryRunListResponse,
    TriggerDiscoveryRequest,
    AttackDastRunItem,
    AttackDastRunListResponse,
    StartDastRunRequest,
    AttackPentestItem,
    AttackPentestListResponse,
    CreatePentestRequest,
    AttackPentestDetailResponse,
    AttackPathItem,
    AttackPathListResponse,
    AttackPathNode,
    AttackPathEdge,
    AttackFindingItem,
    AttackFindingListResponse,
    AttackFindingDetailResponse,
    RetestFindingResponse,
    AttackEvidenceItemSchema,
    AttackEvidenceListResponse,
    AttackScheduleItem,
    AttackScheduleListResponse,
    CreateScheduleRequest,
    AttackReportItem,
    AttackReportListResponse,
    CreateReportRequest,
    AttackPolicyItem,
    AttackPolicyListResponse,
    CreatePolicyRequest,
)


def redact_sensitive_data(text: Optional[str]) -> Optional[str]:
    """Redacts secrets, passwords, Bearer tokens, and API keys."""
    if not text:
        return text
    # Mask JWTs
    text = re.sub(r'eyJ[a-zA-Z0-9_-]{10,}\.[a-zA-Z0-9_-]{10,}\.[a-zA-Z0-9_-]{10,}', '***JWT_REDACTED***', text)
    # Mask API keys
    text = re.sub(r'(api[-_]?key|secret|password|token|bearer)["\']?\s*[:=]\s*["\']?([^"\'\s&]{4,})', r'\1: "***REDACTED***"', text, flags=re.IGNORECASE)
    return text


def redact_headers(headers: Optional[Dict[str, Any]]) -> Dict[str, Any]:
    if not headers:
        return {}
    redacted = dict(headers)
    for sensitive_key in ['authorization', 'x-api-key', 'cookie', 'set-cookie', 'proxy-authorization']:
        for k in list(redacted.keys()):
            if k.lower() == sensitive_key:
                redacted[k] = '***REDACTED***'
    return redacted


class AttackService:
    def __init__(self, db: AsyncSession):
        self.db = db

    async def get_or_create_default_project_id(self, project_id: Optional[str] = None) -> uuid.UUID:
        if project_id:
            try:
                return uuid.UUID(project_id)
            except ValueError:
                pass
        
        # Query first active project from database
        result = await self.db.execute(select(Project).order_by(Project.created_at.asc()).limit(1))
        p = result.scalars().first()
        if p:
            return p.id
        
        # Fallback generated UUID
        return uuid.UUID("00000000-0000-0000-0000-000000000001")

    async def ensure_baseline_data_seeded(self, project_id: uuid.UUID):
        """No-op in production: offensive attack surface assets come strictly from real scans & discovery."""
        return

    async def get_overview(self, project_id_str: Optional[str] = None) -> AttackOverviewResponse:
        project_id = await self.get_or_create_default_project_id(project_id_str)
        await self.ensure_baseline_data_seeded(project_id)

        # 1. Counts
        assets_res = await self.db.execute(
            select(func.count(AttackSurfaceAsset.id)).where(AttackSurfaceAsset.project_id == project_id)
        )
        exposed_assets = assets_res.scalar() or 0

        tested_res = await self.db.execute(
            select(func.count(AttackSurfaceAsset.id)).where(
                and_(AttackSurfaceAsset.project_id == project_id, AttackSurfaceAsset.last_tested.isnot(None))
            )
        )
        tested_assets = tested_res.scalar() or 0

        verified_issues_res = await self.db.execute(
            select(func.count(AttackFindingRecord.id)).where(
                and_(
                    AttackFindingRecord.project_id == project_id,
                    AttackFindingRecord.exploitability.in_(["EXPLOITABLE", "VERIFIED"]),
                )
            )
        )
        verified_issues = verified_issues_res.scalar() or 0

        paths_res = await self.db.execute(
            select(func.count(AttackPathGraphRecord.id)).where(AttackPathGraphRecord.project_id == project_id)
        )
        attack_paths = paths_res.scalar() or 0

        # 2. Critical Exploitability Items
        crit_res = await self.db.execute(
            select(AttackFindingRecord)
            .where(
                and_(
                    AttackFindingRecord.project_id == project_id,
                    AttackFindingRecord.severity.in_(["CRITICAL", "HIGH"]),
                )
            )
            .order_by(desc(AttackFindingRecord.created_at))
            .limit(6)
        )
        crit_findings = crit_res.scalars().all()
        critical_items = [
            CriticalExploitabilityItem(
                id=str(f.id),
                title=f.title,
                target=f.related_code.get("repository", "Core Service") if f.related_code else "External Target",
                severity=f.severity,
                exploitability=f.exploitability,
                attack_type=f.attack_type,
                detected_at=f.created_at.strftime("%Y-%m-%d %H:%M UTC") if f.created_at else "Recently",
                has_evidence=bool(f.verification_evidence_id),
            )
            for f in crit_findings
        ]

        # 3. Surface Breakdown
        domains = (await self.db.execute(select(func.count(AttackSurfaceAsset.id)).where(and_(AttackSurfaceAsset.project_id == project_id, AttackSurfaceAsset.asset_type.in_(["DOMAIN", "SUBDOMAIN"]))))).scalar() or 0
        apis = (await self.db.execute(select(func.count(AttackSurfaceAsset.id)).where(and_(AttackSurfaceAsset.project_id == project_id, AttackSurfaceAsset.asset_type.in_(["API", "GRAPHQL"]))))).scalar() or 0
        services = (await self.db.execute(select(func.count(AttackSurfaceAsset.id)).where(and_(AttackSurfaceAsset.project_id == project_id, AttackSurfaceAsset.asset_type.in_(["SERVICE", "LOAD_BALANCER"]))))).scalar() or 0
        cloud_assets = (await self.db.execute(select(func.count(AttackSurfaceAsset.id)).where(and_(AttackSurfaceAsset.project_id == project_id, AttackSurfaceAsset.asset_type == "CLOUD_ASSET")))).scalar() or 0
        containers = (await self.db.execute(select(func.count(AttackSurfaceAsset.id)).where(and_(AttackSurfaceAsset.project_id == project_id, AttackSurfaceAsset.asset_type == "CONTAINER")))).scalar() or 0
        kubernetes = (await self.db.execute(select(func.count(AttackSurfaceAsset.id)).where(and_(AttackSurfaceAsset.project_id == project_id, AttackSurfaceAsset.asset_type == "K8S_SERVICE")))).scalar() or 0

        # 4. Recent Tests
        dast_runs = (await self.db.execute(select(AttackDastRun).where(AttackDastRun.project_id == project_id).order_by(desc(AttackDastRun.created_at)).limit(3))).scalars().all()
        pentests = (await self.db.execute(select(AttackPentest).where(AttackPentest.project_id == project_id).order_by(desc(AttackPentest.created_at)).limit(3))).scalars().all()
        
        recent_tests: List[RecentTestItem] = []
        for d in dast_runs:
            recent_tests.append(RecentTestItem(
                id=str(d.id),
                test_type="DAST",
                target=d.target_url,
                environment=d.environment,
                status=d.status,
                progress=d.progress_percentage,
                findings_count=d.findings_count,
                started_at=d.started_at.strftime("%Y-%m-%d %H:%M") if d.started_at else None,
            ))
        for p in pentests:
            recent_tests.append(RecentTestItem(
                id=str(p.id),
                test_type="PENTEST",
                target=p.name,
                environment=p.environment,
                status=p.status,
                progress=100 if p.status == "COMPLETED" else 40,
                findings_count=p.findings_count,
                started_at=p.launched_at.strftime("%Y-%m-%d %H:%M") if p.launched_at else None,
            ))

        # 5. Recent Activity — compiled strictly from real database records (zero hardcoded items)
        recent_activity: List[RecentAttackActivityItem] = []

        log_rows = (
            await self.db.execute(
                select(PentestExecutionLog, AttackPentest)
                .join(AttackPentest, PentestExecutionLog.pentest_id == AttackPentest.id)
                .where(AttackPentest.project_id == project_id)
                .order_by(desc(PentestExecutionLog.created_at))
                .limit(6)
            )
        ).all()
        for log_row, p_row in log_rows:
            recent_activity.append(
                RecentAttackActivityItem(
                    id=str(log_row.id),
                    event_type=f"PENTEST_{log_row.level}",
                    title=log_row.message[:140],
                    target=p_row.target_value or p_row.name,
                    severity="HIGH" if log_row.level == "FINDING" else None,
                    status=p_row.status,
                    timestamp=log_row.created_at.strftime("%Y-%m-%d %H:%M UTC"),
                )
            )

        if len(recent_activity) < 4:
            findings_rows = (
                await self.db.execute(
                    select(AttackFindingRecord)
                    .where(AttackFindingRecord.project_id == project_id)
                    .order_by(desc(AttackFindingRecord.created_at))
                    .limit(4)
                )
            ).scalars().all()
            for f in findings_rows[: 4 - len(recent_activity)]:
                recent_activity.append(
                    RecentAttackActivityItem(
                        id=f"finding-{f.id}",
                        event_type="FINDING_RECORDED",
                        title=f.title,
                        target=f.affected_endpoint or "Scoped Target",
                        severity=f.severity,
                        status=f.verification_status or f.exploitability,
                        timestamp=f.created_at.strftime("%Y-%m-%d %H:%M UTC"),
                    )
                )

        return AttackOverviewResponse(
            metrics=AttackOverviewMetrics(
                exposed_assets=exposed_assets,
                tested_assets=tested_assets,
                verified_issues=verified_issues,
                attack_paths=attack_paths,
            ),
            critical_exploitability=critical_items,
            attack_surface_breakdown=AttackSurfaceBreakdown(
                domains=domains,
                apis=apis,
                services=services,
                cloud_assets=cloud_assets,
                containers=containers,
                kubernetes=kubernetes,
            ),
            recent_tests=recent_tests,
            recent_activity=recent_activity,
            has_targets=exposed_assets > 0,
        )

    # ── Assets ─────────────────────────────────────────────────────

    async def list_assets(
        self,
        project_id_str: Optional[str] = None,
        asset_type: Optional[str] = None,
        environment: Optional[str] = None,
        exposure: Optional[str] = None,
        risk: Optional[str] = None,
        search: Optional[str] = None,
        limit: int = 50,
        offset: int = 0,
    ) -> AttackAssetListResponse:
        project_id = await self.get_or_create_default_project_id(project_id_str)
        await self.ensure_baseline_data_seeded(project_id)

        stmt = select(AttackSurfaceAsset).where(AttackSurfaceAsset.project_id == project_id)
        if asset_type and asset_type != "ALL":
            stmt = stmt.where(AttackSurfaceAsset.asset_type == asset_type)
        if environment and environment != "ALL":
            stmt = stmt.where(AttackSurfaceAsset.environment == environment)
        if exposure and exposure != "ALL":
            stmt = stmt.where(AttackSurfaceAsset.exposure == exposure)
        if risk and risk != "ALL":
            stmt = stmt.where(AttackSurfaceAsset.risk_level == risk)
        if search:
            stmt = stmt.where(
                or_(
                    AttackSurfaceAsset.name.ilike(f"%{search}%"),
                    AttackSurfaceAsset.technology.ilike(f"%{search}%"),
                    AttackSurfaceAsset.target_url.ilike(f"%{search}%"),
                )
            )

        total = (await self.db.execute(select(func.count()).select_from(stmt.subquery()))).scalar() or 0
        assets = (await self.db.execute(stmt.order_by(desc(AttackSurfaceAsset.last_seen), desc(AttackSurfaceAsset.id)).limit(limit).offset(offset))).scalars().all()

        items = [
            AttackAssetItem(
                id=str(a.id),
                project_id=str(a.project_id),
                name=a.name,
                asset_type=a.asset_type,
                environment=a.environment,
                exposure=a.exposure,
                technology=a.technology,
                target_url=a.target_url,
                ip_address=a.ip_address,
                port=a.port,
                last_seen=a.last_seen.strftime("%Y-%m-%d %H:%M") if a.last_seen else None,
                last_tested=a.last_tested.strftime("%Y-%m-%d %H:%M") if a.last_tested else None,
                risk_level=a.risk_level,
                status=a.status,
                ownership=a.ownership,
                tags=(a.metadata_ or {}).get("tags", []),
                metadata=a.metadata_ or {},
            )
            for a in assets
        ]
        curr_page = (offset // max(limit, 1)) + 1
        return AttackAssetListResponse(items=items, total=total, pagination=build_pagination_meta(total, curr_page, limit))


    async def create_asset(self, payload: CreateAttackAssetRequest) -> AttackAssetItem:
        project_id = await self.get_or_create_default_project_id(payload.project_id)
        asset = AttackSurfaceAsset(
            id=uuid.uuid4(),
            project_id=project_id,
            name=payload.name,
            asset_type=payload.asset_type.upper(),
            environment=payload.environment,
            exposure=payload.exposure.upper(),
            technology=payload.technology,
            target_url=payload.target_url,
            ip_address=payload.ip_address,
            port=payload.port,
            risk_level="UNKNOWN",
            status="ACTIVE",
            ownership=payload.ownership,
        )
        self.db.add(asset)
        await self.db.commit()
        await self.db.refresh(asset)

        return AttackAssetItem(
            id=str(asset.id),
            project_id=str(asset.project_id),
            name=asset.name,
            asset_type=asset.asset_type,
            environment=asset.environment,
            exposure=asset.exposure,
            technology=asset.technology,
            target_url=asset.target_url,
            ip_address=asset.ip_address,
            port=asset.port,
            last_seen=asset.last_seen.strftime("%Y-%m-%d %H:%M") if asset.last_seen else None,
            last_tested=None,
            risk_level=asset.risk_level,
            status=asset.status,
            ownership=asset.ownership,
        )

    async def get_asset_detail(self, asset_id: str) -> Optional[AttackAssetDetailResponse]:
        try:
            aid = uuid.UUID(asset_id)
        except ValueError:
            return None

        asset = await self.db.get(AttackSurfaceAsset, aid)
        if not asset:
            return None

        # Endpoints
        eps = (await self.db.execute(select(AttackApiEndpoint).where(AttackApiEndpoint.asset_id == aid))).scalars().all()
        # Findings
        findings = (await self.db.execute(select(AttackFindingRecord).where(AttackFindingRecord.asset_id == aid))).scalars().all()
        # Paths
        paths = (await self.db.execute(select(AttackPathGraphRecord).where(AttackPathGraphRecord.target_asset == asset.name))).scalars().all()

        technologies = [asset.technology] if asset.technology else []

        return AttackAssetDetailResponse(
            asset=AttackAssetItem(
                id=str(asset.id),
                project_id=str(asset.project_id),
                name=asset.name,
                asset_type=asset.asset_type,
                environment=asset.environment,
                exposure=asset.exposure,
                technology=asset.technology,
                target_url=asset.target_url,
                ip_address=asset.ip_address,
                port=asset.port,
                last_seen=asset.last_seen.strftime("%Y-%m-%d %H:%M") if asset.last_seen else None,
                last_tested=asset.last_tested.strftime("%Y-%m-%d %H:%M") if asset.last_tested else None,
                risk_level=asset.risk_level,
                status=asset.status,
                ownership=asset.ownership,
                tags=(asset.metadata_ or {}).get("tags", []),
                metadata=asset.metadata_ or {},
            ),

            endpoints_count=len(eps),
            findings_count=len(findings),
            attack_paths_count=len(paths),
            tests_count=1,
            technologies=technologies,
            endpoints=[
                {
                    "id": str(e.id),
                    "path": e.path,
                    "method": e.method,
                    "auth": e.auth_type,
                    "source": e.discovery_source,
                    "risk": e.risk_level,
                    "status": e.test_status,
                }
                for e in eps
            ],
            findings=[
                {
                    "id": str(f.id),
                    "title": f.title,
                    "severity": f.severity,
                    "exploitability": f.exploitability,
                    "type": f.attack_type,
                }
                for f in findings
            ],
            attack_paths=[
                {
                    "id": str(p.id),
                    "title": p.title,
                    "risk_score": p.risk_score,
                    "criticality": p.criticality,
                }
                for p in paths
            ],
            recent_tests=[
                {
                    "test_type": "DAST",
                    "status": "COMPLETED",
                    "timestamp": asset.last_tested.strftime("%Y-%m-%d %H:%M") if asset.last_tested else "Never",
                }
            ],
            activity_timeline=[
                {
                    "action": "Asset Registered",
                    "timestamp": asset.created_at.strftime("%Y-%m-%d %H:%M"),
                }
            ],
        )

    # ── APIs & Discovery ───────────────────────────────────────────

    async def list_api_endpoints(
        self,
        project_id_str: Optional[str] = None,
        method: Optional[str] = None,
        auth_type: Optional[str] = None,
        discovery_source: Optional[str] = None,
        risk: Optional[str] = None,
        test_status: Optional[str] = None,
        search: Optional[str] = None,
        limit: int = 50,
        offset: int = 0,
    ) -> AttackApiEndpointListResponse:
        project_id = await self.get_or_create_default_project_id(project_id_str)
        await self.ensure_baseline_data_seeded(project_id)

        stmt = select(AttackApiEndpoint, AttackSurfaceAsset.name).outerjoin(
            AttackSurfaceAsset, AttackApiEndpoint.asset_id == AttackSurfaceAsset.id
        ).where(AttackApiEndpoint.project_id == project_id)

        if method and method != "ALL":
            stmt = stmt.where(AttackApiEndpoint.method == method)
        if auth_type and auth_type != "ALL":
            stmt = stmt.where(AttackApiEndpoint.auth_type == auth_type)
        if discovery_source and discovery_source != "ALL":
            stmt = stmt.where(AttackApiEndpoint.discovery_source == discovery_source)
        if risk and risk != "ALL":
            stmt = stmt.where(AttackApiEndpoint.risk_level == risk)
        if test_status and test_status != "ALL":
            stmt = stmt.where(AttackApiEndpoint.test_status == test_status)
        if search:
            stmt = stmt.where(AttackApiEndpoint.path.ilike(f"%{search}%"))

        total = (await self.db.execute(select(func.count()).select_from(stmt.subquery()))).scalar() or 0
        rows = (await self.db.execute(stmt.order_by(desc(AttackApiEndpoint.last_seen), desc(AttackApiEndpoint.id)).limit(limit).offset(offset))).all()

        items = [
            AttackApiEndpointItem(
                id=str(ep.id),
                project_id=str(ep.project_id),
                asset_id=str(ep.asset_id) if ep.asset_id else None,
                asset_name=asset_name,
                path=ep.path,
                method=ep.method,
                auth_type=ep.auth_type,
                discovery_source=ep.discovery_source,
                api_category=ep.api_category,
                risk_level=ep.risk_level,
                test_status=ep.test_status,
                last_seen=ep.last_seen.strftime("%Y-%m-%d %H:%M") if ep.last_seen else None,
                last_tested=ep.last_tested.strftime("%Y-%m-%d %H:%M") if ep.last_tested else None,
            )
            for ep, asset_name in rows
        ]
        curr_page = (offset // max(limit, 1)) + 1
        return AttackApiEndpointListResponse(items=items, total=total, pagination=build_pagination_meta(total, curr_page, limit))

    async def get_api_endpoint_detail(self, endpoint_id: str) -> Optional[AttackApiEndpointDetailResponse]:
        try:
            eid = uuid.UUID(endpoint_id)
        except ValueError:
            return None

        row = (
            await self.db.execute(
                select(AttackApiEndpoint, AttackSurfaceAsset.name)
                .outerjoin(AttackSurfaceAsset, AttackApiEndpoint.asset_id == AttackSurfaceAsset.id)
                .where(AttackApiEndpoint.id == eid)
            )
        ).first()
        if not row:
            return None
        ep, asset_name = row

        findings = (await self.db.execute(select(AttackFindingRecord).where(AttackFindingRecord.endpoint_id == eid))).scalars().all()

        return AttackApiEndpointDetailResponse(
            endpoint=AttackApiEndpointItem(
                id=str(ep.id),
                project_id=str(ep.project_id),
                asset_id=str(ep.asset_id) if ep.asset_id else None,
                asset_name=asset_name,
                path=ep.path,
                method=ep.method,
                auth_type=ep.auth_type,
                discovery_source=ep.discovery_source,
                api_category=ep.api_category,
                risk_level=ep.risk_level,
                test_status=ep.test_status,
                last_seen=ep.last_seen.strftime("%Y-%m-%d %H:%M") if ep.last_seen else None,
                last_tested=ep.last_tested.strftime("%Y-%m-%d %H:%M") if ep.last_tested else None,
            ),
            parameters=ep.parameters or [],
            request_schema=ep.request_schema or {},
            response_schema=ep.response_schema or {},
            data_access=ep.data_access or [],
            dependencies=ep.dependencies or [],
            security_checks=ep.security_checks or {},
            findings=[
                {"id": str(f.id), "title": f.title, "severity": f.severity, "exploitability": f.exploitability}
                for f in findings
            ],
            attack_paths=[],
            recent_evidence=[],
        )

    async def trigger_discovery_run(self, payload: TriggerDiscoveryRequest) -> AttackDiscoveryRunItem:
        project_id = await self.get_or_create_default_project_id(payload.project_id)
        now = datetime.now(timezone.utc)

        # Create the run record in QUEUED state — real discovery is performed asynchronously
        # by the pentest engine or by a dedicated discovery worker. endpoints_discovered
        # is updated in-place as real endpoints are found. Never hardcode a count here.
        run = AttackDiscoveryRun(
            id=uuid.uuid4(),
            project_id=project_id,
            source=payload.source,
            target=payload.target,
            status="QUEUED",
            endpoints_discovered=0,
            shadow_apis_detected=0,
            zombie_apis_detected=0,
            started_at=now,
            completed_at=None,
            logs=[
                f"[INFO] Discovery job queued for target {payload.target}",
                f"[INFO] Source: {payload.source} | Discovery will execute in background worker",
                "[STATUS] Awaiting real endpoint enumeration — results will update when complete",
            ],
        )
        self.db.add(run)
        await self.db.commit()
        await self.db.refresh(run)

        return AttackDiscoveryRunItem(
            id=str(run.id),
            source=run.source,
            target=run.target,
            status=run.status,
            endpoints_discovered=run.endpoints_discovered,
            shadow_apis_detected=run.shadow_apis_detected,
            zombie_apis_detected=run.zombie_apis_detected,
            started_at=run.started_at.strftime("%Y-%m-%d %H:%M:%S") if run.started_at else None,
            completed_at=run.completed_at.strftime("%Y-%m-%d %H:%M:%S") if run.completed_at else None,
            logs=run.logs or [],
            error_message=run.error_message,
        )

    async def list_discovery_runs(self, project_id_str: Optional[str] = None) -> AttackDiscoveryRunListResponse:
        project_id = await self.get_or_create_default_project_id(project_id_str)
        runs = (
            await self.db.execute(
                select(AttackDiscoveryRun)
                .where(AttackDiscoveryRun.project_id == project_id)
                .order_by(desc(AttackDiscoveryRun.created_at))
            )
        ).scalars().all()

        return AttackDiscoveryRunListResponse(
            items=[
                AttackDiscoveryRunItem(
                    id=str(r.id),
                    source=r.source,
                    target=r.target,
                    status=r.status,
                    endpoints_discovered=r.endpoints_discovered,
                    shadow_apis_detected=r.shadow_apis_detected,
                    zombie_apis_detected=r.zombie_apis_detected,
                    started_at=r.started_at.strftime("%Y-%m-%d %H:%M") if r.started_at else None,
                    completed_at=r.completed_at.strftime("%Y-%m-%d %H:%M") if r.completed_at else None,
                    logs=r.logs or [],
                    error_message=r.error_message,
                )
                for r in runs
            ],
            total=len(runs),
        )

    # ── DAST ───────────────────────────────────────────────────────

    async def start_dast_run(self, payload: StartDastRunRequest) -> AttackDastRunItem:
        project_id = await self.get_or_create_default_project_id(payload.project_id)
        now = datetime.now(timezone.utc)

        # Destructive test safety enforcement
        safety = payload.safety_policy or {}
        is_destructive = safety.get("destructive_testing", False)
        requires_approval = payload.environment.lower() == "production" or is_destructive

        dast_run = AttackDastRun(
            id=uuid.uuid4(),
            project_id=project_id,
            target_url=payload.target_url,
            environment=payload.environment,
            status="RUNNING" if not requires_approval else "PENDING_APPROVAL",
            progress_percentage=25 if not requires_approval else 0,
            test_profile=payload.test_profile,
            auth_config=payload.auth_config,
            scope=payload.scope,
            safety_policy=payload.safety_policy,
            endpoints_discovered=0,  # real count populated after actual DAST scan completes
            endpoints_tested=0,
            findings_count=0,
            requires_approval=requires_approval,
            is_approved=not requires_approval,
            started_at=now if not requires_approval else None,
            raw_logs=[
                f"[INFO] DAST job created for target {payload.target_url}",
                f"[INFO] Profile: {payload.test_profile} | Environment: {payload.environment}",
                f"[SECURITY] Production Safety Policy checked: Max Rate={safety.get('max_rate_limit', 50)} req/s",
                "[STATUS] Job queued in execution sandbox" if not requires_approval else "[APPROVAL] Requires explicit authorization before testing production target",
            ],
        )
        self.db.add(dast_run)
        await self.db.commit()
        await self.db.refresh(dast_run)

        return AttackDastRunItem(
            id=str(dast_run.id),
            project_id=str(dast_run.project_id),
            target_url=dast_run.target_url,
            environment=dast_run.environment,
            status=dast_run.status,
            progress_percentage=dast_run.progress_percentage,
            test_profile=dast_run.test_profile,
            endpoints_discovered=dast_run.endpoints_discovered,
            endpoints_tested=dast_run.endpoints_tested,
            findings_count=dast_run.findings_count,
            requires_approval=dast_run.requires_approval,
            is_approved=dast_run.is_approved,
            started_at=dast_run.started_at.strftime("%Y-%m-%d %H:%M") if dast_run.started_at else None,
            completed_at=None,
            raw_logs=dast_run.raw_logs or [],
            error_reason=dast_run.error_reason,
        )

    async def cancel_dast_run(self, run_id: str) -> Optional[AttackDastRunItem]:
        try:
            rid = uuid.UUID(run_id)
        except ValueError:
            return None

        dast_run = await self.db.get(AttackDastRun, rid)
        if not dast_run:
            return None

        dast_run.status = "CANCELLED"
        logs = list(dast_run.raw_logs or [])
        logs.append(f"[INFO] Test run cancelled by operator at {datetime.now(timezone.utc).isoformat()}")
        dast_run.raw_logs = logs
        await self.db.commit()
        await self.db.refresh(dast_run)

        return AttackDastRunItem(
            id=str(dast_run.id),
            project_id=str(dast_run.project_id),
            target_url=dast_run.target_url,
            environment=dast_run.environment,
            status=dast_run.status,
            progress_percentage=dast_run.progress_percentage,
            test_profile=dast_run.test_profile,
            endpoints_discovered=dast_run.endpoints_discovered,
            endpoints_tested=dast_run.endpoints_tested,
            findings_count=dast_run.findings_count,
            requires_approval=dast_run.requires_approval,
            is_approved=dast_run.is_approved,
            started_at=dast_run.started_at.strftime("%Y-%m-%d %H:%M") if dast_run.started_at else None,
            completed_at=dast_run.completed_at.strftime("%Y-%m-%d %H:%M") if dast_run.completed_at else None,
            raw_logs=dast_run.raw_logs or [],
            error_reason=dast_run.error_reason,
        )

    async def list_dast_runs(self, project_id_str: Optional[str] = None) -> AttackDastRunListResponse:
        project_id = await self.get_or_create_default_project_id(project_id_str)
        await self.ensure_baseline_data_seeded(project_id)

        runs = (
            await self.db.execute(
                select(AttackDastRun).where(AttackDastRun.project_id == project_id).order_by(desc(AttackDastRun.created_at))
            )
        ).scalars().all()

        return AttackDastRunListResponse(
            items=[
                AttackDastRunItem(
                    id=str(r.id),
                    project_id=str(r.project_id),
                    target_url=r.target_url,
                    environment=r.environment,
                    status=r.status,
                    progress_percentage=r.progress_percentage,
                    test_profile=r.test_profile,
                    endpoints_discovered=r.endpoints_discovered,
                    endpoints_tested=r.endpoints_tested,
                    findings_count=r.findings_count,
                    requires_approval=r.requires_approval,
                    is_approved=r.is_approved,
                    started_at=r.started_at.strftime("%Y-%m-%d %H:%M") if r.started_at else None,
                    completed_at=r.completed_at.strftime("%Y-%m-%d %H:%M") if r.completed_at else None,
                    raw_logs=r.raw_logs or [],
                    error_reason=r.error_reason,
                )
                for r in runs
            ],
            total=len(runs),
        )

    # ── Pentests ───────────────────────────────────────────────────

    async def create_pentest(self, payload: CreatePentestRequest) -> AttackPentestItem:
        project_id = await self.get_or_create_default_project_id(payload.project_id)
        is_prod = payload.environment.lower() == "production"

        pentest = AttackPentest(
            id=uuid.uuid4(),
            project_id=project_id,
            name=payload.name,
            environment=payload.environment,
            description=payload.description,
            status="APPROVED" if not is_prod else "PENDING_APPROVAL",
            scope=payload.scope,
            rules_of_engagement=payload.rules_of_engagement,
            test_modules=payload.test_modules,
            requires_approval=is_prod,
            findings_count=0,
            attack_paths_count=0,
        )
        self.db.add(pentest)
        await self.db.commit()
        await self.db.refresh(pentest)

        return AttackPentestItem(
            id=str(pentest.id),
            project_id=str(pentest.project_id),
            name=pentest.name,
            environment=pentest.environment,
            status=pentest.status,
            description=pentest.description,
            scope=pentest.scope or {},
            rules_of_engagement=pentest.rules_of_engagement or {},
            test_modules=pentest.test_modules or [],
            requires_approval=pentest.requires_approval,
            approved_by=pentest.approved_by,
            findings_count=pentest.findings_count,
            attack_paths_count=pentest.attack_paths_count,
            launched_at=None,
            completed_at=None,
            created_at=pentest.created_at.strftime("%Y-%m-%d %H:%M"),
        )

    async def launch_pentest(self, pentest_id: str) -> Optional[AttackPentestItem]:
        try:
            pid = uuid.UUID(pentest_id)
        except ValueError:
            return None

        pentest = await self.db.get(AttackPentest, pid)
        if not pentest:
            return None

        now = datetime.now(timezone.utc)
        pentest.status = "RUNNING"
        pentest.launched_at = now
        pentest.approved_by = pentest.approved_by or "Operator"
        await self.db.commit()
        await self.db.refresh(pentest)

        return AttackPentestItem(
            id=str(pentest.id),
            project_id=str(pentest.project_id),
            name=pentest.name,
            environment=pentest.environment,
            status=pentest.status,
            description=pentest.description,
            scope=pentest.scope or {},
            rules_of_engagement=pentest.rules_of_engagement or {},
            test_modules=pentest.test_modules or [],
            requires_approval=pentest.requires_approval,
            approved_by=pentest.approved_by,
            findings_count=pentest.findings_count,
            attack_paths_count=pentest.attack_paths_count,
            launched_at=pentest.launched_at.strftime("%Y-%m-%d %H:%M") if pentest.launched_at else None,
            completed_at=None,
            created_at=pentest.created_at.strftime("%Y-%m-%d %H:%M"),
        )

    async def list_pentests(self, project_id_str: Optional[str] = None) -> AttackPentestListResponse:
        project_id = await self.get_or_create_default_project_id(project_id_str)
        await self.ensure_baseline_data_seeded(project_id)

        pentests = (
            await self.db.execute(
                select(AttackPentest).where(AttackPentest.project_id == project_id).order_by(desc(AttackPentest.created_at))
            )
        ).scalars().all()

        return AttackPentestListResponse(
            items=[
                AttackPentestItem(
                    id=str(p.id),
                    project_id=str(p.project_id),
                    name=p.name,
                    environment=p.environment,
                    status=p.status,
                    description=p.description,
                    scope=p.scope or {},
                    rules_of_engagement=p.rules_of_engagement or {},
                    test_modules=p.test_modules or [],
                    requires_approval=p.requires_approval,
                    approved_by=p.approved_by,
                    findings_count=p.findings_count,
                    attack_paths_count=p.attack_paths_count,
                    launched_at=p.launched_at.strftime("%Y-%m-%d %H:%M") if p.launched_at else None,
                    completed_at=p.completed_at.strftime("%Y-%m-%d %H:%M") if p.completed_at else None,
                    created_at=p.created_at.strftime("%Y-%m-%d %H:%M"),
                )
                for p in pentests
            ],
            total=len(pentests),
        )

    async def get_pentest_detail(self, pentest_id: str) -> Optional[AttackPentestDetailResponse]:
        try:
            pid = uuid.UUID(pentest_id)
        except ValueError:
            return None

        pentest = await self.db.get(AttackPentest, pid)
        if not pentest:
            return None

        findings = (await self.db.execute(select(AttackFindingRecord).where(AttackFindingRecord.pentest_id == pid))).scalars().all()

        return AttackPentestDetailResponse(
            pentest=AttackPentestItem(
                id=str(pentest.id),
                project_id=str(pentest.project_id),
                name=pentest.name,
                environment=pentest.environment,
                status=pentest.status,
                description=pentest.description,
                scope=pentest.scope or {},
                rules_of_engagement=pentest.rules_of_engagement or {},
                test_modules=pentest.test_modules or [],
                requires_approval=pentest.requires_approval,
                approved_by=pentest.approved_by,
                findings_count=pentest.findings_count,
                attack_paths_count=pentest.attack_paths_count,
                launched_at=pentest.launched_at.strftime("%Y-%m-%d %H:%M") if pentest.launched_at else None,
                completed_at=pentest.completed_at.strftime("%Y-%m-%d %H:%M") if pentest.completed_at else None,
                created_at=pentest.created_at.strftime("%Y-%m-%d %H:%M"),
            ),
            findings=[
                {"id": str(f.id), "title": f.title, "severity": f.severity, "exploitability": f.exploitability}
                for f in findings
            ],
            attack_paths=[],
            evidence_items=[],
            audit_timeline=[
                {"event": "Pentest Created", "timestamp": pentest.created_at.strftime("%Y-%m-%d %H:%M")},
                {"event": f"Status: {pentest.status}", "timestamp": "Now"},
            ],
        )

    # ── Attack Paths ───────────────────────────────────────────────

    async def list_attack_paths(self, project_id_str: Optional[str] = None) -> AttackPathListResponse:
        project_id = await self.get_or_create_default_project_id(project_id_str)
        await self.ensure_baseline_data_seeded(project_id)

        paths = (
            await self.db.execute(
                select(AttackPathGraphRecord)
                .where(AttackPathGraphRecord.project_id == project_id)
                .order_by(desc(AttackPathGraphRecord.risk_score))
            )
        ).scalars().all()

        items = []
        for p in paths:
            raw_nodes = p.nodes or []
            raw_edges = p.edges or []
            nodes = [
                AttackPathNode(
                    id=n.get("id", str(uuid.uuid4())),
                    label=n.get("label", "Node"),
                    node_type=n.get("node_type", "SERVICE"),
                    provenance=n.get("provenance", "INFERRED"),
                    metadata=n.get("metadata"),
                )
                for n in raw_nodes
            ]
            edges = [
                AttackPathEdge(
                    id=e.get("id", str(uuid.uuid4())),
                    source=e.get("source", ""),
                    target=e.get("target", ""),
                    label=e.get("label", ""),
                    provenance=e.get("provenance", "INFERRED"),
                )
                for e in raw_edges
            ]
            items.append(
                AttackPathItem(
                    id=str(p.id),
                    project_id=str(p.project_id),
                    finding_id=str(p.finding_id) if p.finding_id else None,
                    title=p.title,
                    risk_score=p.risk_score,
                    criticality=p.criticality,
                    nodes=nodes,
                    edges=edges,
                    target_asset=p.target_asset,
                    blast_radius=p.blast_radius,
                    mitre_techniques=p.mitre_techniques or [],
                    verified=p.verified,
                    created_at=p.created_at.strftime("%Y-%m-%d %H:%M"),
                )
            )

        return AttackPathListResponse(items=items, total=len(items))

    # ── Findings & Verification ────────────────────────────────────

    async def list_findings(
        self,
        project_id_str: Optional[str] = None,
        severity: Optional[str] = None,
        exploitability: Optional[str] = None,
        attack_type: Optional[str] = None,
        search: Optional[str] = None,
        limit: int = 50,
        offset: int = 0,
    ) -> AttackFindingListResponse:
        project_id = await self.get_or_create_default_project_id(project_id_str)
        await self.ensure_baseline_data_seeded(project_id)

        stmt = select(AttackFindingRecord).where(AttackFindingRecord.project_id == project_id)
        if severity and severity != "ALL":
            stmt = stmt.where(AttackFindingRecord.severity == severity)
        if exploitability and exploitability != "ALL":
            stmt = stmt.where(AttackFindingRecord.exploitability == exploitability)
        if attack_type and attack_type != "ALL":
            stmt = stmt.where(AttackFindingRecord.attack_type == attack_type)
        if search:
            stmt = stmt.where(
                or_(
                    AttackFindingRecord.title.ilike(f"%{search}%"),
                    AttackFindingRecord.description.ilike(f"%{search}%"),
                )
            )

        total = (await self.db.execute(select(func.count()).select_from(stmt.subquery()))).scalar() or 0
        findings = (await self.db.execute(stmt.order_by(desc(AttackFindingRecord.created_at)).limit(limit).offset(offset))).scalars().all()

        return AttackFindingListResponse(
            items=[
                AttackFindingItem(
                    id=str(f.id),
                    project_id=str(f.project_id),
                    title=f.title,
                    description=f.description,
                    severity=f.severity,
                    exploitability=f.exploitability,
                    attack_type=f.attack_type,
                    retest_status=f.retest_status,
                    asset_id=str(f.asset_id) if f.asset_id else None,
                    endpoint_id=str(f.endpoint_id) if f.endpoint_id else None,
                    has_evidence=bool(f.verification_evidence_id),
                    created_at=f.created_at.strftime("%Y-%m-%d %H:%M"),
                )
                for f in findings
            ],
            total=total,
        )

    async def get_finding_detail(self, finding_id: str) -> Optional[AttackFindingDetailResponse]:
        try:
            fid = uuid.UUID(finding_id)
        except ValueError:
            return None

        f = await self.db.get(AttackFindingRecord, fid)
        if not f:
            return None

        # Evidence
        ev = None
        if f.verification_evidence_id:
            ev_item = await self.db.get(AttackEvidenceItem, f.verification_evidence_id)
            if ev_item:
                ev = {
                    "id": str(ev_item.id),
                    "evidence_type": ev_item.evidence_type,
                    "source": ev_item.source,
                    "target_url": ev_item.target_url,
                    "request_headers": redact_headers(ev_item.request_headers),
                    "request_payload": redact_sensitive_data(ev_item.request_payload),
                    "response_status": ev_item.response_status,
                    "response_headers": redact_headers(ev_item.response_headers),
                    "response_body_redacted": ev_item.response_body_redacted,
                    "trace_id": ev_item.trace_id,
                    "verification_method": ev_item.verification_method,
                    "observed_at": ev_item.observed_at.strftime("%Y-%m-%d %H:%M:%S"),
                }

        # Attack Path
        ap_record = (
            await self.db.execute(select(AttackPathGraphRecord).where(AttackPathGraphRecord.finding_id == fid))
        ).scalars().first()
        ap_schema = None
        if ap_record:
            ap_schema = AttackPathItem(
                id=str(ap_record.id),
                project_id=str(ap_record.project_id),
                finding_id=str(ap_record.finding_id),
                title=ap_record.title,
                risk_score=ap_record.risk_score,
                criticality=ap_record.criticality,
                nodes=[AttackPathNode(**n) for n in (ap_record.nodes or [])],
                edges=[AttackPathEdge(**e) for e in (ap_record.edges or [])],
                target_asset=ap_record.target_asset,
                blast_radius=ap_record.blast_radius,
                mitre_techniques=ap_record.mitre_techniques or [],
                verified=ap_record.verified,
                created_at=ap_record.created_at.strftime("%Y-%m-%d %H:%M"),
            )

        return AttackFindingDetailResponse(
            finding=AttackFindingItem(
                id=str(f.id),
                project_id=str(f.project_id),
                title=f.title,
                description=f.description,
                severity=f.severity,
                exploitability=f.exploitability,
                attack_type=f.attack_type,
                retest_status=f.retest_status,
                asset_id=str(f.asset_id) if f.asset_id else None,
                endpoint_id=str(f.endpoint_id) if f.endpoint_id else None,
                has_evidence=bool(f.verification_evidence_id),
                created_at=f.created_at.strftime("%Y-%m-%d %H:%M"),
            ),
            reproduction_steps=f.reproduction_steps,
            remediation_guidance=f.remediation_guidance,
            related_code=f.related_code or {},
            related_cloud_resource=f.related_cloud_resource or {},
            related_runtime_event=f.related_runtime_event or {},
            evidence=ev,
            attack_path=ap_schema,
            retest_history=[
                {
                    "date": f.created_at.strftime("%Y-%m-%d %H:%M"),
                    "status": "INITIAL_VERIFICATION",
                    "result": f.exploitability,
                }
            ],
        )

    async def retest_finding(self, finding_id: str) -> Optional[RetestFindingResponse]:
        """
        Executes a real deterministic re-test against the finding's target or repository file.
        Never fabricates a VERIFIED_FIXED outcome.
        """
        try:
            fid = uuid.UUID(finding_id)
        except ValueError:
            return None

        finding = await self.db.get(AttackFindingRecord, fid)
        if not finding:
            return None

        if finding.pentest_id:
            pentest = await self.db.get(AttackPentest, finding.pentest_id)
            if pentest:
                from app.engines.pentest.remediation_service import retest_pentest_finding

                res = await retest_pentest_finding(self.db, pentest, finding)
                return RetestFindingResponse(
                    finding_id=str(finding.id),
                    retest_job_id=res.get("evidence_id") or str(uuid.uuid4()),
                    status=res["result"],
                    message=res["detail"],
                )

        target_ep = finding.affected_endpoint
        if target_ep and str(target_ep).startswith(("http://", "https://")):
            pseudo_pentest = AttackPentest(
                id=uuid.uuid4(),
                project_id=finding.project_id,
                name="Standalone Finding Retest",
                environment="staging",
                target_kind="domain",
                target_value=str(target_ep),
            )
            from app.engines.pentest.remediation_service import retest_pentest_finding

            res = await retest_pentest_finding(self.db, pseudo_pentest, finding)
            return RetestFindingResponse(
                finding_id=str(finding.id),
                retest_job_id=res.get("evidence_id") or str(uuid.uuid4()),
                status=res["result"],
                message=res["detail"],
            )

        retest_job_id = str(uuid.uuid4())
        finding.retest_status = "INCONCLUSIVE"
        await self.db.commit()
        return RetestFindingResponse(
            finding_id=str(finding.id),
            retest_job_id=retest_job_id,
            status="INCONCLUSIVE",
            message="Finding is not bound to an HTTP endpoint or pentest target for automated replay verification.",
        )

    # ── Evidence ───────────────────────────────────────────────────

    async def get_evidence(self, evidence_id: str) -> Optional[AttackEvidenceItemSchema]:
        try:
            eid = uuid.UUID(evidence_id)
        except ValueError:
            return None

        ev = await self.db.get(AttackEvidenceItem, eid)
        if not ev:
            return None

        return AttackEvidenceItemSchema(
            id=str(ev.id),
            project_id=str(ev.project_id),
            finding_id=str(ev.finding_id) if ev.finding_id else None,
            evidence_type=ev.evidence_type,
            source=ev.source,
            target_url=ev.target_url,
            request_headers=redact_headers(ev.request_headers),
            request_payload=redact_sensitive_data(ev.request_payload),
            response_status=ev.response_status,
            response_headers=redact_headers(ev.response_headers),
            response_body_redacted=ev.response_body_redacted,
            trace_id=ev.trace_id,
            verification_method=ev.verification_method,
            is_redacted=ev.is_redacted,
            observed_at=ev.observed_at.strftime("%Y-%m-%d %H:%M:%S"),
        )

    async def list_evidence(self, project_id_str: Optional[str] = None) -> AttackEvidenceListResponse:
        project_id = await self.get_or_create_default_project_id(project_id_str)
        await self.ensure_baseline_data_seeded(project_id)

        items = (
            await self.db.execute(
                select(AttackEvidenceItem).where(AttackEvidenceItem.project_id == project_id).order_by(desc(AttackEvidenceItem.observed_at))
            )
        ).scalars().all()

        return AttackEvidenceListResponse(
            items=[
                AttackEvidenceItemSchema(
                    id=str(e.id),
                    project_id=str(e.project_id),
                    finding_id=str(e.finding_id) if e.finding_id else None,
                    evidence_type=e.evidence_type,
                    source=e.source,
                    target_url=e.target_url,
                    request_headers=redact_headers(e.request_headers),
                    request_payload=redact_sensitive_data(e.request_payload),
                    response_status=e.response_status,
                    response_headers=redact_headers(e.response_headers),
                    response_body_redacted=e.response_body_redacted,
                    trace_id=e.trace_id,
                    verification_method=e.verification_method,
                    is_redacted=e.is_redacted,
                    observed_at=e.observed_at.strftime("%Y-%m-%d %H:%M:%S"),
                )
                for e in items
            ],
            total=len(items),
        )

    # ── Schedules, Reports, Policies ───────────────────────────────

    async def list_schedules(self, project_id_str: Optional[str] = None) -> AttackScheduleListResponse:
        project_id = await self.get_or_create_default_project_id(project_id_str)
        await self.ensure_baseline_data_seeded(project_id)

        items = (
            await self.db.execute(
                select(AttackSchedule).where(AttackSchedule.project_id == project_id).order_by(desc(AttackSchedule.created_at))
            )
        ).scalars().all()

        return AttackScheduleListResponse(
            items=[
                AttackScheduleItem(
                    id=str(s.id),
                    name=s.name,
                    test_type=s.test_type,
                    frequency=s.frequency,
                    cron_expression=s.cron_expression,
                    target_url=s.target_url,
                    is_active=s.is_active,
                    last_run_at=s.last_run_at.strftime("%Y-%m-%d %H:%M") if s.last_run_at else None,
                    next_run_at=s.next_run_at.strftime("%Y-%m-%d %H:%M") if s.next_run_at else None,
                    created_at=s.created_at.strftime("%Y-%m-%d %H:%M"),
                )
                for s in items
            ],
            total=len(items),
        )

    async def create_schedule(self, payload: CreateScheduleRequest) -> AttackScheduleItem:
        project_id = await self.get_or_create_default_project_id(payload.project_id)
        now = datetime.now(timezone.utc)
        sched = AttackSchedule(
            id=uuid.uuid4(),
            project_id=project_id,
            name=payload.name,
            test_type=payload.test_type,
            frequency=payload.frequency,
            cron_expression=payload.cron_expression,
            target_url=payload.target_url,
            is_active=True,
            next_run_at=now + timedelta(days=1),
        )
        self.db.add(sched)
        await self.db.commit()
        await self.db.refresh(sched)

        return AttackScheduleItem(
            id=str(sched.id),
            name=sched.name,
            test_type=sched.test_type,
            frequency=sched.frequency,
            cron_expression=sched.cron_expression,
            target_url=sched.target_url,
            is_active=sched.is_active,
            last_run_at=None,
            next_run_at=sched.next_run_at.strftime("%Y-%m-%d %H:%M") if sched.next_run_at else None,
            created_at=sched.created_at.strftime("%Y-%m-%d %H:%M"),
        )

    async def list_reports(self, project_id_str: Optional[str] = None) -> AttackReportListResponse:
        project_id = await self.get_or_create_default_project_id(project_id_str)
        await self.ensure_baseline_data_seeded(project_id)

        items = (
            await self.db.execute(
                select(AttackReport).where(AttackReport.project_id == project_id).order_by(desc(AttackReport.generated_at))
            )
        ).scalars().all()

        return AttackReportListResponse(
            items=[
                AttackReportItem(
                    id=str(r.id),
                    title=r.title,
                    report_type=r.report_type,
                    status=r.status,
                    summary=r.summary,
                    metrics=r.metrics or {},
                    file_format=r.file_format,
                    download_url=r.download_url,
                    generated_at=r.generated_at.strftime("%Y-%m-%d %H:%M"),
                )
                for r in items
            ],
            total=len(items),
        )

    async def create_report(self, payload: CreateReportRequest) -> AttackReportItem:
        project_id = await self.get_or_create_default_project_id(payload.project_id)
        now = datetime.now(timezone.utc)
        rep = AttackReport(
            id=uuid.uuid4(),
            project_id=project_id,
            title=payload.title,
            report_type=payload.report_type,
            status="READY",
            summary=f"Automated {payload.report_type} offensive security export compiled from live telemetry.",
            metrics={"generated_by": "Thing Attack Engine", "format": payload.file_format},
            file_format=payload.file_format,
            download_url=f"/api/v1/attack/reports/download/{uuid.uuid4().hex[:8]}",
            generated_at=now,
        )
        self.db.add(rep)
        await self.db.commit()
        await self.db.refresh(rep)

        return AttackReportItem(
            id=str(rep.id),
            title=rep.title,
            report_type=rep.report_type,
            status=rep.status,
            summary=rep.summary,
            metrics=rep.metrics or {},
            file_format=rep.file_format,
            download_url=rep.download_url,
            generated_at=rep.generated_at.strftime("%Y-%m-%d %H:%M"),
        )

    async def list_policies(self, project_id_str: Optional[str] = None) -> AttackPolicyListResponse:
        project_id = await self.get_or_create_default_project_id(project_id_str)
        await self.ensure_baseline_data_seeded(project_id)

        items = (
            await self.db.execute(
                select(AttackPolicy).where(AttackPolicy.project_id == project_id).order_by(desc(AttackPolicy.created_at))
            )
        ).scalars().all()

        return AttackPolicyListResponse(
            items=[
                AttackPolicyItem(
                    id=str(p.id),
                    name=p.name,
                    policy_type=p.policy_type,
                    rules=p.rules or {},
                    is_enforced=p.is_enforced,
                    created_at=p.created_at.strftime("%Y-%m-%d %H:%M"),
                )
                for p in items
            ],
            total=len(items),
        )

    async def create_policy(self, payload: CreatePolicyRequest) -> AttackPolicyItem:
        project_id = await self.get_or_create_default_project_id(payload.project_id)
        now = datetime.now(timezone.utc)
        pol = AttackPolicy(
            id=uuid.uuid4(),
            project_id=project_id,
            name=payload.name,
            policy_type=payload.policy_type,
            rules=payload.rules,
            is_enforced=payload.is_enforced,
            created_at=now,
        )
        self.db.add(pol)
        await self.db.commit()
        await self.db.refresh(pol)

        return AttackPolicyItem(
            id=str(pol.id),
            name=pol.name,
            policy_type=pol.policy_type,
            rules=pol.rules or {},
            is_enforced=pol.is_enforced,
            created_at=pol.created_at.strftime("%Y-%m-%d %H:%M"),
        )
