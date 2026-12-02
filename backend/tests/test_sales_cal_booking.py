"""Integration tests for Cal.com availability, full-field demo booking persistence, duplicate guard, and .ics invite."""
from __future__ import annotations

import shutil
import sys
import uuid
from pathlib import Path
from unittest.mock import AsyncMock, patch

import httpx
import pytest
import pytest_asyncio
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker, create_async_engine

BACKEND_ROOT = Path(__file__).resolve().parents[1]
if str(BACKEND_ROOT) not in sys.path:
    sys.path.insert(0, str(BACKEND_ROOT))

from app.core.database import get_db, set_session_factory  # noqa: E402
from app.main import app  # noqa: E402
from app.models.base import Base  # noqa: E402
from app.models.sales_demo_models import DemoAppointment, DemoRequest, Lead  # noqa: E402


@pytest_asyncio.fixture(scope="module")
async def _sales_schema_template(tmp_path_factory):
    template_db = tmp_path_factory.mktemp("kavach_sales_schema") / "template.db"
    engine = create_async_engine(
        f"sqlite+aiosqlite:///{template_db.as_posix()}",
        echo=False,
        connect_args={"check_same_thread": False},
    )
    async with engine.begin() as conn:
        await conn.run_sync(Base.metadata.create_all)
    await engine.dispose()
    return template_db


@pytest_asyncio.fixture()
async def sales_env(tmp_path: Path, _sales_schema_template: Path):
    db_file = tmp_path / "sales_test.db"
    shutil.copyfile(_sales_schema_template, db_file)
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
            yield client, factory
    finally:
        app.dependency_overrides.pop(get_db, None)
        set_session_factory(None)
        await engine.dispose()


@pytest.mark.asyncio
async def test_sales_month_availability_booking_persistence_and_ics(sales_env):
    client, factory = sales_env

    fake_month = {
        "year": 2027,
        "month": 1,
        "timezone": "Asia/Kolkata",
        "event_type_id": 7917954,
        "days": {
            "2027-01-14": [
                {"time": "4:00 PM", "time_12h": "4:00 PM", "time_24h": "16:00", "iso": "2027-01-14T10:30:00Z", "available": True, "booked": False}
            ]
        },
        "available_dates": ["2027-01-14"],
        "total_available_days": 1,
    }
    with patch("app.api.v1.sales_demo.cal_service.get_month_availability", new=AsyncMock(return_value=fake_month)):
        avail_res = await client.get("/api/v1/sales/availability/month", params={"year": 2027, "month": 1, "timezone": "Asia/Kolkata"})
        assert avail_res.status_code == 200
        avail_json = avail_res.json()
        assert avail_json["total_available_days"] == 1
        assert "2027-01-14" in avail_json["days"]

    fake_booking = {
        "status": "success",
        "cal_booking_id": 4455,
        "cal_booking_uid": "cal-uid-real-01",
        "meeting_url": "https://meet.google.com/kav-real-demo",
        "confirmed_date": "2027-01-14",
        "confirmed_slot": "4:00 PM",
        "confirmed_start": "2027-01-14T10:30:00Z",
        "confirmed_end": "2027-01-14T10:45:00Z",
        "duration": 15,
        "title": "15 min walkthrough with Kavach",
        "raw_response": {"start": "2027-01-14T10:30:00Z"},
    }
    payload = {
        "name": "Aarav Mehta",
        "email": "aarav@acme-sec.io",
        "company": "Acme Security Labs",
        "job_title": "VP Engineering",
        "company_website": "https://acme-sec.io",
        "team_size": "201-1000",
        "preferred_date": "2027-01-14",
        "preferred_time_slot": "4:00 PM",
        "timezone": "Asia/Kolkata",
        "primary_focus": "AI & MCP Security",
        "notes": "Focus on MCP tool authorization and OPA gates.",
    }
    with patch("app.api.v1.sales_demo.cal_service.create_booking", new=AsyncMock(return_value=fake_booking)):
        book_res = await client.post("/api/v1/sales/book-demo", json=payload)
        assert book_res.status_code == 201, book_res.text
        bdata = book_res.json()
        assert bdata["cal_booking_uid"] == "cal-uid-real-01"
        assert bdata["meeting_url"] == "https://meet.google.com/kav-real-demo"
        booking_id = bdata["booking_id"]

        # Duplicate submission guard -> 409 Conflict
        dup_res = await client.post("/api/v1/sales/book-demo", json=payload)
        assert dup_res.status_code == 409

    # Verify DB persistence of all extended fields
    async with factory() as db:
        lead = (await db.execute(select(Lead).where(Lead.id == booking_id))).scalar_one()
        assert lead.metadata_json["company_website"] == "https://acme-sec.io"
        assert lead.metadata_json["team_size"] == "201-1000"
        appt = (await db.execute(select(DemoAppointment).where(DemoAppointment.lead_id == booking_id))).scalar_one()
        assert appt.demo_type == "AI & MCP Security"
        req_row = (await db.execute(select(DemoRequest).where(DemoRequest.id == booking_id))).scalar_one()
        assert req_row.job_title == "VP Engineering"

    # Verify real .ics generation from persisted record (15-min duration)
    ics_res = await client.get(f"/api/v1/sales/demo/{booking_id}/calendar.ics")
    assert ics_res.status_code == 200
    assert "BEGIN:VCALENDAR" in ics_res.text
    assert "cal-uid-real-01@kavachsecurity.me" in ics_res.text
    assert "Acme Security Labs" in ics_res.text
    assert "DTSTART:20270114T103000Z" in ics_res.text
    assert "DTEND:20270114T104500Z" in ics_res.text


@pytest.mark.asyncio
async def test_cal_service_public_event_slug_slot_parsing():
    from app.services.cal_service import CalService

    svc = CalService()
    svc.api_key = None
    svc.event_type_id = None
    svc.username = "mayur-4bo7cv"
    svc.event_slug = "15min"

    captured: dict = {}

    async def fake_get(self_client, url, headers=None, **kwargs):
        captured["url"] = str(url)
        captured["headers"] = dict(headers or {})
        return httpx.Response(
            200,
            json={
                "status": "success",
                "data": {
                    "2027-01-14": [
                        {"start": "2027-01-14T10:30:00.000Z"},
                        {"start": "2027-01-14T10:45:00.000Z"},
                    ]
                },
            },
        )

    with patch.object(httpx.AsyncClient, "get", fake_get):
        res = await svc.get_available_slots("2027-01-14", "Asia/Kolkata")

    assert "eventTypeSlug=15min" in captured["url"]
    assert "username=mayur-4bo7cv" in captured["url"]
    assert captured["headers"].get("cal-api-version") == "2024-09-04"
    assert res["available_count"] == 2
    assert res["slots"][0]["time_24h"] == "16:00"
    assert res["slots"][1]["time_24h"] == "16:15"


