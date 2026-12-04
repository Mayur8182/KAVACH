import uuid
from typing import List, Optional
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.models.integration import Integration
from app.home.schemas.health import ProductHealthItem, HomeProductHealthResponse


class HomeHealthService:
    def __init__(self, db: AsyncSession):
        self.db = db

    async def get_product_health(
        self,
        project_id: Optional[str] = None,
        organization_id: Optional[str] = None,
        environment_id: Optional[str] = None,
    ) -> HomeProductHealthResponse:
        proj_uuid = uuid.UUID(project_id) if project_id else None

        if not proj_uuid:
            from app.models.project import Project
            p_stmt = select(Project).limit(1)
            first_p = (await self.db.execute(p_stmt)).scalar_one_or_none()
            if first_p:
                proj_uuid = first_p.id

        intg_q = select(Integration)
        if proj_uuid:
            intg_q = intg_q.where(Integration.project_id == proj_uuid)

        integrations = (await self.db.execute(intg_q)).scalars().all()
        connected_integrations = [i for i in integrations if i.is_connected]
        providers_map = {i.provider.lower(): i.is_connected for i in integrations}

        # Code Security & Secrets health: requires active GitHub/GitLab integration reporting
        github_connected = providers_map.get("github", False) or providers_map.get("gitlab", False)
        if not integrations or ("github" not in providers_map and "gitlab" not in providers_map):
            code_status = "NOT_CONFIGURED"
            code_msg = "No code repository connected"
            secrets_msg = "Connect a repository to run Gitleaks secrets scanning"
        elif github_connected:
            code_status = "HEALTHY"
            code_msg = "SAST & dependency scanners active"
            secrets_msg = "Gitleaks credential & token scanning active"
        else:
            code_status = "DISCONNECTED"
            code_msg = "Code repository disconnected"
            secrets_msg = "Reconnect repository to inspect commits"

        # Cloud health
        cloud_providers = [p for p in ["aws", "gcp", "azure", "kubernetes"] if p in providers_map]
        cloud_connected = [p for p in cloud_providers if providers_map[p]]
        if not cloud_providers:
            cloud_status = "NOT_CONFIGURED"
            cloud_msg = "No cloud connectors configured"
        elif len(cloud_connected) == len(cloud_providers):
            cloud_status = "HEALTHY"
            cloud_msg = f"{len(cloud_connected)} cloud providers reporting telemetry"
        elif len(cloud_connected) > 0:
            cloud_status = "DEGRADED"
            cloud_msg = f"{len(cloud_connected)} of {len(cloud_providers)} cloud providers connected"
        else:
            cloud_status = "DISCONNECTED"
            cloud_msg = "All configured cloud providers disconnected"

        any_connected = bool(cloud_connected) or github_connected
        iac_status = "HEALTHY" if any_connected else "NOT_CONFIGURED"
        iac_msg = (
            "Checkov & OPA IaC checks ready" if any_connected
            else "No repository or cloud source configured"
        )

        api_status = "HEALTHY" if github_connected else "NOT_CONFIGURED"
        api_msg = (
            "API endpoint discovery ready" if github_connected
            else "Connect a repository or API target to inspect endpoints"
        )

        items: List[ProductHealthItem] = [
            ProductHealthItem(
                product="code",
                name="Code Security",
                status=code_status,
                message=code_msg,
            ),
            ProductHealthItem(
                product="secrets",
                name="Secrets Detection",
                status=code_status,
                message=secrets_msg,
            ),
            ProductHealthItem(
                product="cloud",
                name="Cloud Security",
                status=cloud_status,
                message=cloud_msg,
            ),
            ProductHealthItem(
                product="iac",
                name="IaC Security",
                status=iac_status,
                message=iac_msg,
            ),
            ProductHealthItem(
                product="api-security",
                name="API Security",
                status=api_status,
                message=api_msg,
            ),
        ]

        overall = "NOT_CONFIGURED"
        statuses = [i.status for i in items]
        if any(s == "DISCONNECTED" for s in statuses):
            overall = "DEGRADED"
        elif any(s == "DEGRADED" for s in statuses):
            overall = "DEGRADED"
        elif any(s == "HEALTHY" for s in statuses):
            overall = "HEALTHY"

        return HomeProductHealthResponse(
            items=items,
            overall_health=overall,
        )
