"""Tests for GitHub OAuth & installation callback error handling and token delivery."""
from __future__ import annotations

import shutil
import sys
from pathlib import Path
from unittest.mock import patch
from urllib.parse import parse_qs, urlparse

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
async def _gh_schema_template(tmp_path_factory):
    template_db = tmp_path_factory.mktemp("kavach_gh_oauth_schema") / "template.db"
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
async def gh_env(tmp_path: Path, _gh_schema_template: Path):
    db_file = tmp_path / "gh_test.db"
    shutil.copyfile(_gh_schema_template, db_file)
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
async def test_github_installation_callback_returns_token_and_never_swallows_errors(gh_env):
    client = gh_env

    # 1. Valid auth URL issuance returns signed state bound to /auth/callback/github
    url_res = await client.get("/api/v1/auth/github/url", params={"return_url": "http://localhost:3002/auth/callback/github"})
    assert url_res.status_code == 200
    state_ok = url_res.json()["state"]

    orig_post = httpx.AsyncClient.post
    orig_get = httpx.AsyncClient.get

    # 2. Failed GitHub token HTTP status must explicitly redirect with ?error= (never omit token+error!)
    async def fake_post_bad(self_client, url, data=None, headers=None, **kwargs):
        if "github.com" not in str(url):
            return await orig_post(self_client, url, data=data, headers=headers, **kwargs)
        return httpx.Response(502, text="Bad gateway")

    with patch.object(httpx.AsyncClient, "post", fake_post_bad):
        fail_res = await client.get(
            "/integrations/github/callback",
            params={"code": "gh-code-502", "state": state_ok},
            follow_redirects=False,
        )
    assert fail_res.status_code == 302
    loc_fail = urlparse(fail_res.headers["location"])
    qs_fail = parse_qs(loc_fail.query)
    assert loc_fail.path == "/auth/callback/github"
    assert qs_fail.get("error") == ["github_token_exchange_failed"]

    # 3. Valid installation_id WITHOUT code during unauthenticated login must explicitly fail with oauth_code_missing
    url_res2 = await client.get("/api/v1/auth/github/url", params={"return_url": "http://localhost:3002/auth/callback/github"})
    state_no_code = url_res2.json()["state"]
    no_code_res = await client.get(
        "/integrations/github/callback",
        params={"installation_id": 990011, "setup_action": "install", "state": state_no_code},
        follow_redirects=False,
    )
    assert no_code_res.status_code == 302
    qs_nocode = parse_qs(urlparse(no_code_res.headers["location"]).query)
    assert qs_nocode.get("error") == ["oauth_code_missing"]

    # 4. Successful GitHub code exchange creates user & redirects to /auth/callback/github?token=<jwt>
    url_res3 = await client.get("/api/v1/auth/github/url", params={"return_url": "http://localhost:3002/auth/callback/github"})
    state_good = url_res3.json()["state"]

    async def fake_post_good(self_client, url, data=None, headers=None, **kwargs):
        if "github.com" not in str(url):
            return await orig_post(self_client, url, data=data, headers=headers, **kwargs)
        return httpx.Response(200, json={"access_token": "ghu_live_ok", "token_type": "bearer"})

    async def fake_get_good(self_client, url, headers=None, **kwargs):
        u = str(url)
        if "github.com" not in u:
            return await orig_get(self_client, url, headers=headers, **kwargs)
        if u.endswith("/user"):
            return httpx.Response(200, json={"id": 445566, "login": "octo-dev", "name": "Octo Dev", "avatar_url": "https://avatars.githubusercontent.com/u/1"})
        if u.endswith("/user/emails"):
            return httpx.Response(200, json=[{"email": "octo@kavach-test.io", "primary": True, "verified": True}])
        if u.endswith("/user/installations"):
            return httpx.Response(200, json={"installations": [{"id": 778899, "app_id": 5771182}]})
        return httpx.Response(200, json={})

    with (
        patch.object(httpx.AsyncClient, "post", fake_post_good),
        patch.object(httpx.AsyncClient, "get", fake_get_good),
    ):
        ok_res = await client.get(
            "/integrations/github/callback",
            params={"code": "gh-code-valid", "state": state_good},
            follow_redirects=False,
        )
    assert ok_res.status_code == 302
    loc_ok = urlparse(ok_res.headers["location"])
    qs_ok = parse_qs(loc_ok.query)
    assert loc_ok.path == "/auth/callback/github"
    assert qs_ok.get("token") and len(qs_ok["token"][0]) > 20

    # 5. SPA POST /api/v1/auth/github/callback honors allowlisted redirect_uri and returns access_token
    url_res4 = await client.get("/api/v1/auth/github/url", params={"return_url": "http://localhost:3002/auth/callback/github"})
    state_spa = url_res4.json()["state"]
    with (
        patch.object(httpx.AsyncClient, "post", fake_post_good),
        patch.object(httpx.AsyncClient, "get", fake_get_good),
    ):
        spa_res = await client.post(
            "/api/v1/auth/github/callback",
            json={
                "code": "gh-code-spa",
                "state": state_spa,
                "redirect_uri": "http://localhost:3002/auth/callback/github",
            },
        )
    assert spa_res.status_code == 200
    spa_body = spa_res.json()
    assert spa_body.get("access_token") and spa_body.get("user", {}).get("email") == "octo@kavach-test.io"
