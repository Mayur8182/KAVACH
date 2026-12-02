"""Tests for authoritative backend pricing plans, entitlements matrix, and server-side quote calculation."""
from __future__ import annotations

import shutil
import sys
from pathlib import Path

import httpx
import pytest
import pytest_asyncio
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker, create_async_engine

BACKEND_ROOT = Path(__file__).resolve().parents[1]
if str(BACKEND_ROOT) not in sys.path:
    sys.path.insert(0, str(BACKEND_ROOT))

from app.core.database import get_db, set_session_factory  # noqa: E402
from app.main import app  # noqa: E402
from app.models.base import Base  # noqa: E402


@pytest_asyncio.fixture(scope="module")
async def _pricing_schema(tmp_path_factory):
    db_file = tmp_path_factory.mktemp("kavach_pricing_schema") / "template.db"
    engine = create_async_engine(
        f"sqlite+aiosqlite:///{db_file.as_posix()}",
        echo=False,
        connect_args={"check_same_thread": False},
    )
    async with engine.begin() as conn:
        await conn.run_sync(Base.metadata.create_all)
    await engine.dispose()
    return db_file


@pytest_asyncio.fixture()
async def pricing_client(tmp_path: Path, _pricing_schema: Path):
    db_file = tmp_path / "pricing_test.db"
    shutil.copyfile(_pricing_schema, db_file)
    engine = create_async_engine(
        f"sqlite+aiosqlite:///{db_file.as_posix()}",
        echo=False,
        connect_args={"check_same_thread": False},
    )
    factory = async_sessionmaker(bind=engine, class_=AsyncSession, expire_on_commit=False, autoflush=False)
    set_session_factory(factory)

    async def override_get_db():
        async with factory() as session:
            yield session

    app.dependency_overrides[get_db] = override_get_db
    try:
        async with httpx.AsyncClient(
            transport=httpx.ASGITransport(app=app),
            base_url="http://localhost:8000",
        ) as client:
            yield client
    finally:
        app.dependency_overrides.pop(get_db, None)
        set_session_factory(None)
        await engine.dispose()


@pytest.mark.asyncio
async def test_billing_plans_matrix_and_authoritative_quotes(pricing_client):
    client = pricing_client

    # 1. Public plans catalog returns exact 4 tiers, 5 add-ons, 6 matrix categories, and 8 comparison groups
    res = await client.get("/api/v1/billing/plans")
    assert res.status_code == 200
    data = res.json()
    assert [p["key"] for p in data["plans"]] == ["free", "pro", "team", "enterprise"]
    assert len(data["addons"]) == 5
    assert [g["category"] for g in data["product_matrix"]] == [
        "CODE SECURITY",
        "APPLICATION SECURITY",
        "CLOUD SECURITY",
        "AI & MCP SECURITY",
        "DEVSECOPS",
        "SECURITY OPERATIONS",
    ]
    assert [c["group"] for c in data["comparison_groups"]] == [
        "Code Security",
        "Application Security",
        "Cloud Security",
        "AI & MCP Security",
        "DevSecOps",
        "Team & Governance",
        "Usage & Limits",
        "Support",
    ]

    # 2. Server calculates Pro monthly + add-ons accurately
    q_pro = await client.post(
        "/api/v1/billing/quote",
        json={"plan_tier": "pro", "billing_cycle": "monthly", "addon_ids": ["credits", "sso"]},
    )
    assert q_pro.status_code == 200
    body_pro = q_pro.json()
    assert body_pro["base_monthly_usd"] == 29.0
    assert body_pro["addons_monthly_usd"] == 55.0
    assert body_pro["total_monthly_usd"] == 84.0
    assert body_pro["due_today_usd"] == 84.0
    assert body_pro["total_credits"] == 4000

    # 3. Server calculates Pro annual (-20%) + add-ons accurately
    q_ann = await client.post(
        "/api/v1/billing/quote",
        json={"plan_tier": "pro", "billing_cycle": "annual", "addon_ids": ["credits", "seats"]},
    )
    assert q_ann.status_code == 200
    body_ann = q_ann.json()
    # Pro annual ($23) + extra credits ($12) + extra seats ($16) = $51/mo -> $612/yr
    assert body_ann["base_monthly_usd"] == 23.0
    assert body_ann["total_monthly_usd"] == 51.0
    assert body_ann["due_today_usd"] == 612.0
    assert body_ann["seat_limit"] == "10 seats"

    # 4. Free tier rejects paid add-ons on the backend
    q_bad = await client.post(
        "/api/v1/billing/quote",
        json={"plan_tier": "free", "billing_cycle": "monthly", "addon_ids": ["credits"]},
    )
    assert q_bad.status_code == 400

