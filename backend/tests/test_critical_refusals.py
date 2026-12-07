"""Refus des modules critiques (MFA, sessions, devis) : objectif de couverture de 95 %."""

from __future__ import annotations

import uuid
from datetime import timedelta
from typing import Any

from fastapi.testclient import TestClient
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.auth.models import UserSession
from app.core import clock
from app.mfa import totp
from app.mfa.service import PENDING_SETUP_TTL
from tests.factories import API, PASSWORD, auth_headers, csrf_headers, current_code, login
from tests.test_workflow import (  # noqa: F401 - fixture partagée
    LINES,
    Actors,
    actors,
    err,
    ok,
    sent_quote,
    to_feasible,
)


def test_mfa_setup_refused_when_already_enabled(client: TestClient, make_user: Any) -> None:
    headers = auth_headers(client, make_user(with_mfa=True))
    response = client.post(f"{API}/auth/mfa/setup", headers=headers, json={"password": PASSWORD})
    err(response, 400, "mfa_already_enabled")


def test_mfa_setup_expires(client: TestClient, make_user: Any) -> None:
    headers = auth_headers(client, make_user())
    err(
        client.post(f"{API}/auth/mfa/enable", headers=headers, json={"code": "123456"}),
        400,
        "mfa_setup_expired",
    )
    secret = ok(client.post(f"{API}/auth/mfa/setup", headers=headers, json={"password": PASSWORD}))[
        "secret"
    ]
    clock.shift(PENDING_SETUP_TTL + timedelta(seconds=1))
    code = totp.code_at(secret, clock.utcnow())
    err(
        client.post(f"{API}/auth/mfa/enable", headers=headers, json={"code": code}),
        400,
        "mfa_setup_expired",
    )


def test_malformed_recovery_code_is_refused(client: TestClient, make_user: Any) -> None:
    account = make_user(with_mfa=True)
    challenge = ok(
        client.post(f"{API}/auth/login", json={"email": account.email, "password": PASSWORD})
    )["challenge_token"]
    response = client.post(
        f"{API}/auth/mfa/verify", json={"challenge_token": challenge, "code": "ABC-DEF"}
    )
    assert response.status_code in (400, 422) and "access_token" not in response.json()


def test_account_suspended_between_password_and_code(
    client: TestClient, make_user: Any, db: Session
) -> None:
    account = make_user(with_mfa=True)
    challenge = ok(
        client.post(f"{API}/auth/login", json={"email": account.email, "password": PASSWORD})
    )["challenge_token"]
    account.user.status = "suspended"
    db.commit()
    body = {"challenge_token": challenge, "code": current_code(account)}
    err(client.post(f"{API}/auth/mfa/verify", json=body), 401, "mfa_challenge_invalid")
    # Le défi est consommé : réactiver le compte ne le rend pas utilisable.
    account.user.status = "active"
    db.commit()
    err(client.post(f"{API}/auth/mfa/verify", json=body), 401, "mfa_challenge_invalid")


def test_refresh_refused_for_unknown_token(client: TestClient, make_user: Any) -> None:
    login(client, make_user())
    csrf = csrf_headers(client)
    client.cookies.clear()
    cookie = f"iolty_refresh=inconnu; iolty_csrf={csrf['X-CSRF-Token']}"
    response = client.post(f"{API}/auth/refresh", headers={**csrf, "Cookie": cookie})
    err(response, 401, "invalid_refresh")


def test_refresh_revokes_session_of_suspended_account(
    client: TestClient, make_user: Any, db: Session
) -> None:
    account = make_user()
    login(client, account)
    account.user.status = "suspended"
    db.commit()
    err(
        client.post(f"{API}/auth/refresh", headers=csrf_headers(client)),
        401,
        "session_expired",
    )
    session = db.scalar(select(UserSession).where(UserSession.user_id == account.user.id))
    assert session is not None and session.revoked_reason == "account_inactive"


def test_activity_is_recorded(client: TestClient, make_user: Any, db: Session) -> None:
    account = make_user()
    headers = auth_headers(client, account)
    session = db.scalar(select(UserSession).where(UserSession.user_id == account.user.id))
    assert session is not None
    before = session.last_activity_at
    clock.shift(timedelta(minutes=10))
    ok(client.get(f"{API}/users/me", headers=headers))
    assert session.last_activity_at > before


def test_quote_refusals(client: TestClient, actors: Actors) -> None:  # noqa: F811
    http, a = client, actors
    err(http.get(f"{API}/quotes/{uuid.uuid4()}", headers=a.engineer), 404, "not_found")
    did = to_feasible(http, a)["id"]
    draft = ok(http.post(f"{API}/demands/{did}/quotes", json={}, headers=a.engineer), 201)
    url = f"{API}/quotes/{draft['id']}"

    # Un brouillon est invisible pour le client, dans la liste comme par son adresse.
    assert ok(http.get(f"{API}/quotes", headers=a.client)) == []
    assert http.get(url, headers=a.client).status_code == 404

    yesterday = (clock.today() - timedelta(days=1)).isoformat()
    err(
        http.put(url, json={"valid_until": yesterday, "lines": LINES}, headers=a.engineer),
        400,
        "invalid_date",
    )
    unknown = [{**LINES[0], "service_id": str(uuid.uuid4())}]
    err(
        http.put(url, json={"valid_until": None, "lines": unknown}, headers=a.engineer),
        400,
        "unknown_service",
    )
    assert ok(http.get(url, headers=a.engineer))["lines"] == draft["lines"]


def test_sent_quote_is_frozen(client: TestClient, actors: Actors) -> None:  # noqa: F811
    http, a = client, actors
    quote = sent_quote(http, a, to_feasible(http, a)["id"])
    url = f"{API}/quotes/{quote['id']}"
    body = {"valid_until": None, "lines": LINES}
    err(http.put(url, json=body, headers=a.engineer), 409, "not_editable")
    err(http.delete(url, headers=a.engineer), 409, "not_deletable")
    err(http.post(f"{url}/send", headers=a.engineer), 409, "not_sendable")
    assert ok(http.get(url, headers=a.client))["total"] == quote["total"]
