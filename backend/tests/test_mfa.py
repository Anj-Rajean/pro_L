"""MFA TOTP : activation, connexion, anti-rejeu, codes de récupération, politique par rôle."""

from __future__ import annotations

from datetime import timedelta

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.audit.models import AuditLog
from app.core import clock
from app.mfa import totp
from app.mfa.models import MfaRecoveryCode, UserMfa
from tests.factories import API, PASSWORD, auth_headers, current_code, login


def _bearer(body: dict) -> dict[str, str]:
    return {"Authorization": f"Bearer {body['access_token']}"}


def test_enable_mfa_flow(client, make_user, db: Session, outbox) -> None:
    account = make_user()
    headers = auth_headers(client, account)

    assert client.get(f"{API}/auth/mfa/status", headers=headers).json()["enabled"] is False
    # Réauthentification obligatoire.
    assert (
        client.post(
            f"{API}/auth/mfa/setup", headers=headers, json={"password": "Mauvais-123456"}
        ).status_code
        == 422
    )
    setup = client.post(f"{API}/auth/mfa/setup", headers=headers, json={"password": PASSWORD})
    assert setup.status_code == 200
    data = setup.json()
    assert data["otpauth_uri"].startswith("otpauth://totp/IOLTY:")
    assert "issuer=IOLTY" in data["otpauth_uri"]
    assert len(data["secret"]) == 32

    # Le secret n'est jamais stocké en clair.
    record = db.get(UserMfa, account.user.id)
    assert record is not None and record.enabled_at is None
    assert data["secret"].encode() not in (record.pending_secret_encrypted or b"")

    assert (
        client.post(f"{API}/auth/mfa/enable", headers=headers, json={"code": "000000"}).status_code
        == 400
    )
    code = totp.code_at(data["secret"], clock.utcnow())
    enable = client.post(f"{API}/auth/mfa/enable", headers=headers, json={"code": code})
    assert enable.status_code == 200
    codes = enable.json()["recovery_codes"]
    assert len(codes) == 10 and len(set(codes)) == 10
    stored = list(
        db.scalars(
            select(MfaRecoveryCode.code_hash).where(MfaRecoveryCode.user_id == account.user.id)
        )
    )
    assert all(c.replace("-", "") not in h for c in codes for h in stored)

    status = client.get(f"{API}/auth/mfa/status", headers=headers).json()
    assert status == {**status, "enabled": True, "recovery_codes_remaining": 10}
    assert db.scalar(
        select(AuditLog).where(
            AuditLog.action == "mfa.enabled", AuditLog.actor_id == account.user.id
        )
    )
    assert "Double authentification activée" in outbox.outbox[-1].subject


def test_login_with_mfa_and_replay_protection(client, make_user) -> None:
    account = make_user(with_mfa=True)
    response = client.post(f"{API}/auth/login", json={"email": account.email, "password": PASSWORD})
    body = response.json()
    assert body["status"] == "mfa_required"
    assert "access_token" not in body
    assert not response.cookies.get("iolty_refresh")

    code = current_code(account)
    ok = client.post(
        f"{API}/auth/mfa/verify", json={"challenge_token": body["challenge_token"], "code": code}
    )
    assert ok.status_code == 200
    # Le challenge est consommé.
    again = client.post(
        f"{API}/auth/mfa/verify", json={"challenge_token": body["challenge_token"], "code": code}
    )
    assert again.status_code == 401

    # Même code sur un nouveau challenge : rejeu refusé.
    second = client.post(
        f"{API}/auth/login", json={"email": account.email, "password": PASSWORD}
    ).json()
    replay = client.post(
        f"{API}/auth/mfa/verify", json={"challenge_token": second["challenge_token"], "code": code}
    )
    assert replay.status_code == 400
    assert replay.json()["error"]["code"] == "invalid_mfa_code"


def test_challenge_cannot_be_used_as_access_token(client, make_user) -> None:
    account = make_user(with_mfa=True)
    body = client.post(
        f"{API}/auth/login", json={"email": account.email, "password": PASSWORD}
    ).json()
    response = client.get(
        f"{API}/users/me", headers={"Authorization": f"Bearer {body['challenge_token']}"}
    )
    assert response.status_code == 401


def test_challenge_expires(client, make_user) -> None:
    account = make_user(with_mfa=True)
    body = client.post(
        f"{API}/auth/login", json={"email": account.email, "password": PASSWORD}
    ).json()
    clock.shift(timedelta(minutes=6))
    response = client.post(
        f"{API}/auth/mfa/verify",
        json={"challenge_token": body["challenge_token"], "code": current_code(account)},
    )
    assert response.status_code == 401
    assert response.json()["error"]["code"] == "mfa_challenge_invalid"


def test_challenge_attempt_limit(client, make_user) -> None:
    account = make_user(with_mfa=True)
    body = client.post(
        f"{API}/auth/login", json={"email": account.email, "password": PASSWORD}
    ).json()
    token = body["challenge_token"]
    statuses = [
        client.post(
            f"{API}/auth/mfa/verify", json={"challenge_token": token, "code": "123456"}
        ).status_code
        for _ in range(5)
    ]
    assert statuses == [400, 400, 400, 400, 401]
    # Même le bon code est refusé : le challenge est épuisé.
    assert (
        client.post(
            f"{API}/auth/mfa/verify", json={"challenge_token": token, "code": current_code(account)}
        ).status_code
        == 401
    )


def test_recovery_code_login_single_use(client, make_user, outbox) -> None:
    account = make_user(with_mfa=True)
    recovery = account.recovery_codes[0]
    body = client.post(
        f"{API}/auth/login", json={"email": account.email, "password": PASSWORD}
    ).json()
    ok = client.post(
        f"{API}/auth/mfa/recovery/verify",
        json={"challenge_token": body["challenge_token"], "recovery_code": recovery.lower()},
    )
    assert ok.status_code == 200
    assert ok.json()["recovery_codes_remaining"] == 9
    assert any("Code de récupération utilisé" in m.subject for m in outbox.outbox)

    body = client.post(
        f"{API}/auth/login", json={"email": account.email, "password": PASSWORD}
    ).json()
    reuse = client.post(
        f"{API}/auth/mfa/recovery/verify",
        json={"challenge_token": body["challenge_token"], "recovery_code": recovery},
    )
    assert reuse.status_code == 400


def test_recovery_code_of_other_user_rejected(client, make_user) -> None:
    alice = make_user(with_mfa=True)
    bob = make_user(with_mfa=True)
    body = client.post(
        f"{API}/auth/login", json={"email": alice.email, "password": PASSWORD}
    ).json()
    response = client.post(
        f"{API}/auth/mfa/recovery/verify",
        json={"challenge_token": body["challenge_token"], "recovery_code": bob.recovery_codes[0]},
    )
    assert response.status_code == 400


def test_regenerate_recovery_codes(client, make_user, db: Session) -> None:
    account = make_user(with_mfa=True)
    headers = _bearer(login(client, account))
    clock.shift(timedelta(seconds=31))
    bad = client.post(
        f"{API}/auth/mfa/recovery/regenerate",
        headers=headers,
        json={"password": PASSWORD, "code": "000000"},
    )
    assert bad.status_code == 400
    response = client.post(
        f"{API}/auth/mfa/recovery/regenerate",
        headers=headers,
        json={"password": PASSWORD, "code": current_code(account)},
    )
    assert response.status_code == 200
    new_codes = response.json()["recovery_codes"]
    assert set(new_codes).isdisjoint(account.recovery_codes)
    # Les anciens codes ne fonctionnent plus.
    body = client.post(
        f"{API}/auth/login", json={"email": account.email, "password": PASSWORD}
    ).json()
    old = client.post(
        f"{API}/auth/mfa/recovery/verify",
        json={
            "challenge_token": body["challenge_token"],
            "recovery_code": account.recovery_codes[1],
        },
    )
    assert old.status_code == 400
    new = client.post(
        f"{API}/auth/mfa/recovery/verify",
        json={"challenge_token": body["challenge_token"], "recovery_code": new_codes[0]},
    )
    assert new.status_code == 200


def test_disable_mfa_client(client, make_user, db: Session) -> None:
    account = make_user(with_mfa=True)
    headers = _bearer(login(client, account))
    clock.shift(timedelta(seconds=31))
    assert (
        client.post(
            f"{API}/auth/mfa/disable",
            headers=headers,
            json={"password": "Mauvais-123456", "code": current_code(account)},
        ).status_code
        == 422
    )
    response = client.post(
        f"{API}/auth/mfa/disable",
        headers=headers,
        json={"password": PASSWORD, "code": current_code(account)},
    )
    assert response.status_code == 200
    assert db.get(UserMfa, account.user.id) is None
    assert (
        db.scalar(select(MfaRecoveryCode).where(MfaRecoveryCode.user_id == account.user.id)) is None
    )
    assert (
        client.post(
            f"{API}/auth/login", json={"email": account.email, "password": PASSWORD}
        ).json()["status"]
        == "authenticated"
    )


def test_disable_mfa_forbidden_when_required_by_role(client, make_user) -> None:
    engineer = make_user("ENGINEER", with_mfa=True)
    headers = _bearer(login(client, engineer))
    clock.shift(timedelta(seconds=31))
    response = client.post(
        f"{API}/auth/mfa/disable",
        headers=headers,
        json={"password": PASSWORD, "code": current_code(engineer)},
    )
    assert response.status_code == 403
    assert response.json()["error"]["code"] == "mfa_required_by_role"


def test_mandatory_enrollment_for_engineer(client, make_user) -> None:
    engineer = make_user("ENGINEER")
    body = client.post(
        f"{API}/auth/login", json={"email": engineer.email, "password": PASSWORD}
    ).json()
    assert body["status"] == "mfa_enrollment_required"
    assert "access_token" not in body
    token = body["challenge_token"]
    # Le challenge d'enrôlement ne permet pas de valider une connexion classique.
    assert (
        client.post(
            f"{API}/auth/mfa/verify", json={"challenge_token": token, "code": "123456"}
        ).status_code
        == 401
    )

    setup = client.post(f"{API}/auth/mfa/enrollment/setup", json={"challenge_token": token}).json()
    assert (
        client.post(
            f"{API}/auth/mfa/enrollment/confirm", json={"challenge_token": token, "code": "000000"}
        ).status_code
        == 400
    )
    code = totp.code_at(setup["secret"], clock.utcnow())
    done = client.post(
        f"{API}/auth/mfa/enrollment/confirm", json={"challenge_token": token, "code": code}
    )
    assert done.status_code == 200
    payload = done.json()
    assert payload["status"] == "authenticated"
    assert len(payload["recovery_codes"]) == 10
    assert payload["user"]["mfa_enabled"] is True
    assert client.get(f"{API}/users/me", headers=_bearer(payload)).status_code == 200


def test_mfa_secret_never_exposed(client, make_user) -> None:
    account = make_user(with_mfa=True)
    headers = _bearer(login(client, account))
    for path in ("/users/me", "/auth/mfa/status"):
        text = client.get(f"{API}{path}", headers=headers).text
        assert account.mfa_secret not in text
