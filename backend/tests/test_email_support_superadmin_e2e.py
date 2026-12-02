import uuid
from types import SimpleNamespace
import pytest
import pytest_asyncio
from httpx import ASGITransport, AsyncClient
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker, create_async_engine

from app.core.config import Settings, get_settings, is_founder_superadmin_email
from app.core.database import get_db, set_session_factory
from app.core.jwks import ensure_signing_keys_loaded
from app.core.security import create_access_token, hash_password
from app.main import app
from app.models.account import UserNotificationPreferences
from app.models.base import Base
from app.models.cicd import CICDPipelineRun
from app.models.email_models import EmailDeliveryLog
from app.models.support_models import SupportTicket, SupportTicketReply
from app.models.user import User
from app.services.cicd_service import CICDService
from app.services.email_service import EmailService
from app.services.notification_service import NotificationService


@pytest_asyncio.fixture
async def isolated_db(tmp_path):
    db_file = tmp_path / "test_email_support.db"
    engine = create_async_engine(f"sqlite+aiosqlite:///{db_file.as_posix()}", future=True)
    async with engine.begin() as conn:
        await conn.run_sync(Base.metadata.create_all)

    session_factory = async_sessionmaker(bind=engine, class_=AsyncSession, expire_on_commit=False)
    async with session_factory() as db:
        await ensure_signing_keys_loaded(db)

    import app.services.notification_service as ns_mod
    orig_session_local = ns_mod.AsyncSessionLocal
    ns_mod.AsyncSessionLocal = session_factory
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
        ns_mod.AsyncSessionLocal = orig_session_local
        await engine.dispose()


def _configure_test_smtp(monkeypatch, configured: bool = True):
    monkeypatch.setenv("MAIL_USERNAME", "sender@kavachsecurity.me" if configured else "")
    monkeypatch.setenv("MAIL_PASSWORD", "test-app-password-16ch" if configured else "")
    monkeypatch.setenv("MAIL_DEFAULT_SENDER", "sender@kavachsecurity.me")
    monkeypatch.setenv("SUPPORT_NOTIFICATION_EMAIL", "founder@kavachsecurity.me")
    monkeypatch.setenv("RESEND_API_KEY", "")
    monkeypatch.setenv("FRONTEND_URL", "https://kavachsecurity.me")
    monkeypatch.setenv("APP_ENV", "production")
    get_settings.cache_clear()
    s = get_settings()
    if not configured:
        s.mail_username = None
        s.mail_password = None
        s.resend_api_key = None
    return s


@pytest.mark.asyncio
async def test_founder_welcome_idempotent_and_login_alerts(isolated_db, monkeypatch):
    _configure_test_smtp(monkeypatch, configured=True)
    dispatched_messages = []

    def fake_smtp_transport(self, msg, recipient, html_body=None, text_body=None):
        dispatched_messages.append({
            "to": recipient,
            "subject": str(msg["Subject"]),
            "from": str(msg["From"]),
            "reply_to": msg.get("Reply-To"),
            "html": html_body,
            "text": text_body,
        })
        return {"delivered": True, "provider": "smtp", "provider_message_id": f"msg-{len(dispatched_messages)}", "recipient": recipient}

    monkeypatch.setattr(EmailService, "_send_sync", fake_smtp_transport)

    async with isolated_db() as db:
        svc = NotificationService(db)
        uid = str(uuid.uuid4())
        # First-time signup triggers Founder Welcome + Login Alert
        res1 = await svc.dispatch_auth_notifications(
            user_id=uid,
            recipient_email="newdev@acme.io",
            user_name="Aarav Shah",
            is_new_user=True,
            include_login_alert=True,
            auth_method="google_oauth",
            session_id="sess-1",
            sync_delivery=True,
        )
        assert res1["founder_welcome"]["status"] == "SENT"
        assert res1["login_alert"]["status"] == "SENT"

        # Repeat new-user welcome call for same user_id is deduplicated by idempotency key
        res2 = await svc.dispatch_auth_notifications(
            user_id=uid,
            recipient_email="newdev@acme.io",
            user_name="Aarav Shah",
            is_new_user=True,
            include_login_alert=True,
            auth_method="google_oauth",
            session_id="sess-2",
            sync_delivery=True,
        )
        assert res2["founder_welcome"].get("deduplicated") is True
        assert res2["login_alert"]["status"] == "SENT"

    assert any("Welcome to Kavach" in m["subject"] and "Mayur Bharvad" in m["from"] for m in dispatched_messages)
    welcome_msgs = [m for m in dispatched_messages if "Welcome to Kavach" in m["subject"]]
    assert len(welcome_msgs) == 1

    # Opt-out preference stops login alerts cleanly
    async with isolated_db() as db:
        u_uuid = uuid.UUID(uid)
        db.add(UserNotificationPreferences(user_id=u_uuid, email_login_alerts=False))
        await db.commit()
        svc = NotificationService(db)
        res3 = await svc.dispatch_auth_notifications(
            user_id=uid,
            recipient_email="newdev@acme.io",
            user_name="Aarav Shah",
            is_new_user=False,
            include_login_alert=True,
            session_id="sess-3",
            sync_delivery=True,
        )
        assert res3["login_alert"]["skipped"] is True
        assert res3["login_alert"]["status"] == "SKIPPED_PREFERENCE"


@pytest.mark.asyncio
async def test_unconfigured_smtp_logs_not_configured_never_fakes_sent(isolated_db, monkeypatch):
    _configure_test_smtp(monkeypatch, configured=False)
    async with isolated_db() as db:
        svc = NotificationService(db)
        res = await svc.dispatch(
            template_id="founder_welcome",
            recipient_email="test@example.com",
            context={"first_name": "Test", "user_email": "test@example.com"},
            sync_delivery=True,
        )
        assert res["success"] is False
        assert res["status"] == "NOT_CONFIGURED"

        logs = (await db.execute(select(EmailDeliveryLog))).scalars().all()
        assert len(logs) == 1
        assert logs[0].status == "NOT_CONFIGURED"


@pytest.mark.asyncio
async def test_scan_outcome_notifications_send_summary_and_critical_alert(isolated_db, monkeypatch):
    _configure_test_smtp(monkeypatch, configured=True)
    sent = []

    def fake_smtp_transport(self, msg, recipient, html_body=None, text_body=None):
        sent.append((recipient, str(msg["Subject"]), text_body))
        return {"delivered": True, "provider": "smtp", "provider_message_id": f"scan-{len(sent)}", "recipient": recipient}

    monkeypatch.setattr(EmailService, "_send_sync", fake_smtp_transport)

    async with isolated_db() as db:
        svc = NotificationService(db)
        findings = [
            SimpleNamespace(severity="CRITICAL", title="Hardcoded AWS Key", file_path="src/config.py", rule_id="sec.aws.key"),
            SimpleNamespace(severity="HIGH", title="SQL Injection", file_path="src/db.py", rule_id="sec.sqli"),
        ]
        res = await svc.dispatch_scan_outcome_notifications(
            recipient_email="dev@acme.io",
            scan_id=str(uuid.uuid4()),
            project_name="acme-backend",
            findings=findings,
            scan_status="COMPLETED",
            sync_delivery=True,
        )
        assert res["scan_completed"]["status"] == "SENT"
        assert res["critical_finding"]["status"] == "SENT"
        assert len(sent) == 2
        assert any("Security scan completed" in s[1] for s in sent)
        assert any("Critical vulnerability detected" in s[1] for s in sent)


@pytest.mark.asyncio
async def test_contact_support_and_superadmin_full_workflow(isolated_db, monkeypatch):
    _configure_test_smtp(monkeypatch, configured=True)
    sent_emails = []

    def fake_smtp_transport(self, msg, recipient, html_body=None, text_body=None):
        sent_emails.append({
            "to": recipient,
            "subject": str(msg["Subject"]),
            "reply_to": msg.get("Reply-To"),
            "body": text_body,
        })
        return {"delivered": True, "provider": "smtp", "provider_message_id": f"sup-{len(sent_emails)}", "recipient": recipient}

    monkeypatch.setattr(EmailService, "_send_sync", fake_smtp_transport)

    async with isolated_db() as db:
        regular_user = User(
            id=uuid.uuid4(),
            email="customer@acme.io",
            name="Customer Dev",
            password_hash=hash_password("StrongPass123!"),
            is_active=True,
            is_verified=True,
            is_superuser=False,
        )
        admin_user = User(
            id=uuid.uuid4(),
            email="mkbharvad7174@gmail.com",
            name="Mayur Founder",
            password_hash=hash_password("FounderPass123!"),
            is_active=True,
            is_verified=True,
            is_superuser=True,
        )
        db.add_all([regular_user, admin_user])
        await db.commit()

    user_token = create_access_token(str(regular_user.id))
    admin_token = create_access_token(str(admin_user.id))

    async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as client:
        # 1. Public /contact inquiry -> persists SupportTicket + sends emails to founder/support inbox AND requester
        c_res = await client.post(
            "/api/v1/contact",
            json={
                "name": "Priya Patel",
                "email": "priya@startup.com",
                "company": "Startup Labs",
                "inquiry_type": "technical_support",
                "subject": "Need GitHub App help",
                "message": "Please help configure GitHub App webhook delivery for our repo.",
            },
        )
        assert c_res.status_code == 201, c_res.text
        c_data = c_res.json()
        assert c_data["ticket_code"].startswith("KAV-")
        await NotificationService().flush_pending_deliveries()

        assert any(e["to"] == "founder@kavachsecurity.me" and e["reply_to"] == "priya@startup.com" for e in sent_emails)
        assert any(e["to"] == "priya@startup.com" and c_data["ticket_code"] in e["subject"] for e in sent_emails)

        # 2. Unauthenticated & non-admin blocked from GET /contact and /notifications/logs
        assert (await client.get("/api/v1/contact")).status_code == 401
        assert (await client.get("/api/v1/contact", headers={"Authorization": f"Bearer {user_token}"})).status_code == 403
        assert (await client.get("/api/v1/notifications/logs", headers={"Authorization": f"Bearer {user_token}"})).status_code == 403

        # 3. Authenticated user submits an in-app support ticket & fetches only their tickets
        u_ticket_res = await client.post(
            "/api/v1/support/tickets",
            headers={"Authorization": f"Bearer {user_token}"},
            json={
                "inquiry_type": "mcp_integration",
                "subject": "ChatGPT MCP OAuth scope question",
                "message": "Can we limit MCP client tokens to a single repository?",
                "priority": "HIGH",
            },
        )
        assert u_ticket_res.status_code == 201, u_ticket_res.text
        u_ticket_id = u_ticket_res.json()["ticket_id"]
        await NotificationService().flush_pending_deliveries()

        my_list = await client.get("/api/v1/support/tickets", headers={"Authorization": f"Bearer {user_token}"})
        assert my_list.status_code == 200
        assert any(t["id"] == u_ticket_id for t in my_list.json()["tickets"])

        # 4. SuperAdmin inspects all tickets & sends real email reply
        sa_tickets = await client.get(
            "/api/v1/superadmin/support/tickets",
            headers={"Authorization": f"Bearer {admin_token}"},
        )
        assert sa_tickets.status_code == 200
        assert sa_tickets.json()["total"] >= 2

        reply_res = await client.post(
            f"/api/v1/superadmin/support/tickets/{u_ticket_id}/reply",
            headers={"Authorization": f"Bearer {admin_token}"},
            json={"message": "Yes, authorize workspace & project scope inside /oauth/consent.", "status": "RESOLVED"},
        )
        assert reply_res.status_code == 200, reply_res.text
        assert reply_res.json()["status"] == "RESOLVED"
        assert reply_res.json()["email_result"]["status"] == "SENT"
        assert any(e["to"] == "customer@acme.io" and "Re:" in e["subject"] for e in sent_emails)

        # 5. SuperAdmin email delivery ledger returns real summary + provider status
        sa_logs = await client.get(
            "/api/v1/superadmin/notifications/email-logs",
            headers={"Authorization": f"Bearer {admin_token}"},
        )
        assert sa_logs.status_code == 200
        assert sa_logs.json()["provider_status"]["configured"] is True
        assert sa_logs.json()["summary"]["sent"] >= 5

        # 6. User Topbar /notifications/my returns real logged emails for user
        my_notifs = await client.get(
            "/api/v1/notifications/my",
            headers={"Authorization": f"Bearer {user_token}"},
        )
        assert my_notifs.status_code == 200
        assert my_notifs.json()["total"] >= 1


@pytest.mark.asyncio
async def test_founder_allowlist_and_zero_synthetic_seeders(isolated_db, monkeypatch):
    s = _configure_test_smtp(monkeypatch, configured=True)
    assert is_founder_superadmin_email("mkbharvad7174@gmail.com", email_verified=True, settings=s) is True
    assert is_founder_superadmin_email("mkbharvad7174@gmail.com", email_verified=False, settings=s) is False
    assert is_founder_superadmin_email("random.user@example.com", email_verified=True, settings=s) is False

    # Confirm CI/CD baseline no longer seeds 42 fake runs
    async with isolated_db() as db:
        svc = CICDService(db)
        repo_id = uuid.uuid4()
        proj_id = uuid.uuid4()
        await svc.ensure_baseline_data(repo_id, proj_id)
        count = len((await db.execute(select(CICDPipelineRun))).scalars().all())
        assert count == 0
