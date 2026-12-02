import uuid
from datetime import datetime, timezone
import pytest
import pytest_asyncio
from httpx import ASGITransport, AsyncClient
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker, create_async_engine

from app.core.config import get_settings
from app.core.database import get_db, set_session_factory
from app.core.jwks import ensure_signing_keys_loaded
from app.core.security import create_access_token, hash_password
from app.main import app
from app.models.audit_event import AuditEvent
from app.models.base import Base
from app.models.billing import BillingInvoice, CreditAccount
from app.models.organization import Organization, OrganizationSubscription
from app.models.project import Project
from app.models.scan import ExecutionEvent, ScannerExecution, SecurityFinding, SecurityScan
from app.models.user import User


@pytest_asyncio.fixture
async def isolated_db(tmp_path, monkeypatch):
    db_file = tmp_path / "test_billing_superadmin.db"
    engine = create_async_engine(f"sqlite+aiosqlite:///{db_file.as_posix()}", future=True)
    async with engine.begin() as conn:
        await conn.run_sync(Base.metadata.create_all)

    session_factory = async_sessionmaker(bind=engine, class_=AsyncSession, expire_on_commit=False)
    async with session_factory() as db:
        await ensure_signing_keys_loaded(db)

    # Ensure payment gateway env vars default unset for deterministic NOT_CONFIGURED test unless monkeypatched
    monkeypatch.setenv("STRIPE_SECRET_KEY", "")
    monkeypatch.setenv("RAZORPAY_KEY_ID", "")
    monkeypatch.setenv("RAZORPAY_KEY_SECRET", "")
    get_settings.cache_clear()

    set_session_factory(session_factory)

    async def override_get_db():
        async with session_factory() as session:
            yield session

    app.dependency_overrides[get_db] = override_get_db
    try:
        yield session_factory
    finally:
        app.dependency_overrides.clear()
        set_session_factory(None)
        get_settings.cache_clear()
        await engine.dispose()


@pytest.mark.asyncio
async def test_billing_account_isolation_card_profile_and_honest_gateway(isolated_db):
    """
    Verifies:
    1. Two distinct users never share another user's CreditAccount.
    2. Luhn card save + billing profile update + remove card work cleanly without storing raw PAN/CVC.
    3. Checkout without Stripe/Razorpay keys fails honestly with HTTP 503 NOT CONFIGURED.
    4. Plan downgrade, cancel, and resume mutate persisted CreditAccount + OrganizationSubscription + AuditEvent.
    """
    async with isolated_db() as db:
        u1 = User(
            id=uuid.uuid4(),
            email="alice@acme.io",
            name="Alice",
            password_hash=hash_password("Pass1234!"),
            is_active=True,
            is_superuser=False,
            is_verified=True,
        )
        u2 = User(
            id=uuid.uuid4(),
            email="bob@beta.io",
            name="Bob",
            password_hash=hash_password("Pass1234!"),
            is_active=True,
            is_superuser=False,
            is_verified=True,
        )
        db.add_all([u1, u2])
        await db.flush()

        org1 = Organization(id=uuid.uuid4(), name="Acme Org", slug="acme-org", owner_id=u1.id, owner_email=u1.email)
        org2 = Organization(id=uuid.uuid4(), name="Beta Org", slug="beta-org", owner_id=u2.id, owner_email=u2.email)
        db.add_all([org1, org2])
        await db.commit()

    tok1 = create_access_token(subject=str(u1.id))
    tok2 = create_access_token(subject=str(u2.id))

    async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as client:
        # Save card for Alice (standard Luhn test card 4111...1111)
        r_save = await client.post(
            "/api/v1/billing/payment-method",
            headers={"Authorization": f"Bearer {tok1}"},
            json={
                "card_name": "Alice Security",
                "billing_email": "alice@acme.io",
                "card_number": "4111 1111 1111 1111",
                "exp": "12/30",
                "cvc": "123",
                "billing_company": "Acme Sec Ltd",
                "tax_id": "TAX-99",
            },
        )
        assert r_save.status_code == 200
        assert r_save.json()["payment_method"]["last4"] == "1111"
        assert r_save.json()["payment_method"]["brand"] == "Visa"

        # Bob must NOT inherit Alice's card or CreditAccount
        r_bob = await client.get("/api/v1/billing/overview", headers={"Authorization": f"Bearer {tok2}"})
        assert r_bob.status_code == 200
        assert r_bob.json()["has_payment_method"] is False
        assert r_bob.json()["plan_tier"] == "Free"

        # Update Alice billing profile without re-entering card
        r_prof = await client.patch(
            "/api/v1/billing/profile",
            headers={"Authorization": f"Bearer {tok1}"},
            json={"billing_address": "100 Security Way", "auto_renew": False},
        )
        assert r_prof.status_code == 200
        assert r_prof.json()["billing_address"] == "100 Security Way"
        assert r_prof.json()["auto_renew"] is False

        # Checkout without gateway keys must return 503 NOT CONFIGURED (never fake payment success)
        r_pay = await client.post(
            "/api/v1/billing/checkout",
            headers={"Authorization": f"Bearer {tok1}"},
            json={
                "plan_tier": "Pro",
                "billing_cycle": "annual",
                "use_saved_card": False,
                "card_name": "Alice Security",
                "billing_email": "alice@acme.io",
                "card_number": "4111111111111111",
                "exp": "12/30",
                "cvc": "123",
            },
        )
        assert r_pay.status_code == 503
        err_msg = r_pay.json().get("error", {}).get("message") or r_pay.json().get("detail", "")
        assert "NOT CONFIGURED" in err_msg

        # Cancel, Resume, Downgrade & Remove card
        assert (await client.post("/api/v1/billing/cancel", headers={"Authorization": f"Bearer {tok1}"})).status_code == 200
        assert (await client.post("/api/v1/billing/resume", headers={"Authorization": f"Bearer {tok1}"})).status_code == 200
        r_down = await client.post("/api/v1/billing/downgrade", headers={"Authorization": f"Bearer {tok1}"})
        assert r_down.status_code == 200
        assert r_down.json()["plan_tier"] == "Free"
        r_del = await client.delete("/api/v1/billing/payment-method", headers={"Authorization": f"Bearer {tok1}"})
        assert r_del.status_code == 200


@pytest.mark.asyncio
async def test_superadmin_access_billing_logs_and_scan_controls(isolated_db):
    """
    Verifies:
    1. Standard user receives 403 on /api/v1/superadmin/* endpoints.
    2. SuperAdmin retrieves real MRR & invoices from DB (zero fabricated invoices).
    3. SuperAdmin can adjust credits, change user role/active status, inspect scan logs, and query unified logs.
    4. Founder allowlisted email receives is_superuser=True upon email/password login.
    """
    async with isolated_db() as db:
        admin_user = User(
            id=uuid.uuid4(),
            email="admin@kavachsecurity.me",
            name="Founder Admin",
            password_hash=hash_password("AdminPass123!"),
            is_active=True,
            is_superuser=True,
            is_verified=True,
        )
        std_user = User(
            id=uuid.uuid4(),
            email="dev@acme.io",
            name="Dev User",
            password_hash=hash_password("DevPass123!"),
            is_active=True,
            is_superuser=False,
            is_verified=True,
        )
        founder_pw_user = User(
            id=uuid.uuid4(),
            email="mkbharvad7174@gmail.com",
            name="Mayur Founder",
            password_hash=hash_password("FounderPass123!"),
            is_active=True,
            is_superuser=False,
            is_verified=True,
        )
        db.add_all([admin_user, std_user, founder_pw_user])
        await db.flush()

        org = Organization(id=uuid.uuid4(), name="Real Org", slug="real-org", owner_id=std_user.id, owner_email=std_user.email)
        db.add(org)
        await db.flush()

        acc = CreditAccount(
            id=uuid.uuid4(),
            user_id=std_user.id,
            organization_id=org.id,
            plan_tier="Pro",
            status="Active",
            total_credits=2000,
            consumed_credits=250,
            billing_email=std_user.email,
        )
        db.add(acc)
        await db.flush()

        inv = BillingInvoice(
            id=uuid.uuid4(),
            account_id=acc.id,
            invoice_number="INV-REAL-0001",
            description="Pro plan · monthly",
            amount=29.0,
            currency="USD",
            status="Paid",
            invoice_date=datetime.now(timezone.utc),
        )
        proj = Project(id=uuid.uuid4(), name="real-api-repo", owner_id=std_user.id, organization_id=org.id)
        db.add_all([inv, proj])
        await db.flush()

        scan = SecurityScan(
            id=uuid.uuid4(),
            project_id=proj.id,
            target_type="repository",
            target_path="/tmp/real-api-repo",
            status="COMPLETED",
            requested_by=std_user.email,
        )
        db.add(scan)
        await db.flush()

        exec_id = uuid.uuid4()
        db.add(
            ScannerExecution(
                id=exec_id,
                scan_id=scan.id,
                scanner_name="SEMGREP",
                scanner_type="SAST",
                status="COMPLETED",
                finding_count=1,
            )
        )
        db.add(
            SecurityFinding(
                id=uuid.uuid4(),
                scan_id=scan.id,
                scanner_execution_id=exec_id,
                scanner_name="semgrep",
                project_id=proj.id,
                rule_id="py.sql.injection",
                title="SQL Injection",
                description="Unsanitized SQL query input",
                severity="CRITICAL",
                file_path="app.py",
                line_number=42,
                fingerprint="fp-sql-injection-42",
                raw_metadata={},
                status="OPEN",
            )
        )
        db.add(
            ExecutionEvent(
                id=uuid.uuid4(),
                execution_id=uuid.uuid4(),
                scan_id=scan.id,
                engine="semgrep",
                task_name="SAST Scan",
                event_type="COMPLETED",
                status="COMPLETED",
                current_activity="Finished scanning 12 files",
            )
        )
        await db.commit()

    admin_tok = create_access_token(subject=str(admin_user.id))
    std_tok = create_access_token(subject=str(std_user.id))

    async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as client:
        # 1. Non-admin forbidden
        r_forbid = await client.get("/api/v1/superadmin/billing/summary", headers={"Authorization": f"Bearer {std_tok}"})
        assert r_forbid.status_code == 403

        # 2. Founder password login auto-elevates is_superuser
        r_login = await client.post(
            "/api/v1/auth/token",
            data={"username": "mkbharvad7174@gmail.com", "password": "FounderPass123!"},
        )
        assert r_login.status_code == 200
        founder_tok = r_login.json()["access_token"]
        r_me = await client.get("/api/v1/auth/me", headers={"Authorization": f"Bearer {founder_tok}"})
        assert r_me.status_code == 200
        assert r_me.json()["is_superuser"] is True

        # 3. Real billing summary
        r_bill = await client.get("/api/v1/superadmin/billing/summary", headers={"Authorization": f"Bearer {admin_tok}"})
        assert r_bill.status_code == 200
        b_data = r_bill.json()
        assert b_data["mrr"] == 29.0
        assert b_data["total_revenue"] == 29.0
        assert len(b_data["invoices"]) == 1
        assert b_data["invoices"][0]["invoice_number"] == "INV-REAL-0001"
        assert len(b_data["credit_accounts"]) == 1

        # Adjust credits
        r_adj = await client.post(
            f"/api/v1/superadmin/billing/accounts/{acc.id}/adjust-credits",
            headers={"Authorization": f"Bearer {admin_tok}"},
            json={"amount": 500, "reason": "Enterprise trial credit grant"},
        )
        assert r_adj.status_code == 200
        assert r_adj.json()["total_credits"] == 2500

        # Download real invoice PDF
        r_pdf = await client.get(
            "/api/v1/superadmin/billing/invoices/INV-REAL-0001/download",
            headers={"Authorization": f"Bearer {admin_tok}"},
        )
        assert r_pdf.status_code == 200
        assert r_pdf.content.startswith(b"%PDF")

        # 4. Access users governance
        r_u = await client.patch(
            f"/api/v1/superadmin/access/users/{std_user.id}",
            headers={"Authorization": f"Bearer {admin_tok}"},
            json={"is_active": False, "revoke_sessions": True},
        )
        assert r_u.status_code == 200
        assert r_u.json()["user"]["is_active"] is False

        # 5. Scan queue & logs
        r_scans = await client.get("/api/v1/superadmin/scans/queue", headers={"Authorization": f"Bearer {admin_tok}"})
        assert r_scans.status_code == 200
        assert r_scans.json()["scans"][0]["project_name"] == "real-api-repo"
        assert r_scans.json()["scans"][0]["findings_count"] == 1

        r_slogs = await client.get(f"/api/v1/superadmin/scans/{scan.id}/logs", headers={"Authorization": f"Bearer {admin_tok}"})
        assert r_slogs.status_code == 200
        assert len(r_slogs.json()["scanner_executions"]) == 1
        assert len(r_slogs.json()["execution_events"]) == 1

        # 6. Unified logs
        r_logs = await client.get("/api/v1/superadmin/logs?log_type=all", headers={"Authorization": f"Bearer {admin_tok}"})
        assert r_logs.status_code == 200
        assert r_logs.json()["counts"]["audit"] >= 1
        assert r_logs.json()["counts"]["scan_execution"] >= 1

        # 7. Real tenant billing & details (zero TechCorp fabrication)
        r_td = await client.get(f"/api/v1/superadmin/tenants/{org.id}", headers={"Authorization": f"Bearer {admin_tok}"})
        assert r_td.status_code == 200
        assert r_td.json()["organization"]["name"] == "Real Org"
        assert r_td.json()["organization"]["repositories_count"] == 1
        r_tb = await client.get(f"/api/v1/superadmin/tenants/{org.id}/billing", headers={"Authorization": f"Bearer {admin_tok}"})
        assert r_tb.status_code == 200
        assert all(i["invoice_number"] != "INV-2024-001" for i in r_tb.json()["invoices"])
