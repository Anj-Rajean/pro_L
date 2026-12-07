"""Parcours d'authentification de bout en bout sur l'API (PostgreSQL réel)."""

from __future__ import annotations

from datetime import timedelta

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.audit.models import AuditLog
from app.auth.models import LoginAttempt, UserSession
from app.core import clock
from app.users.models import User
from tests.factories import API, PASSWORD, csrf_headers, login, token_from_outbox

REGISTER = {
    "email": "  Hery.Rabe@Exemple.MG ",
    "first_name": "Hery",
    "last_name": "Rabe",
    "phone": "034 12 345 67",
    "password": "Maison-Solide-2026",
    "password_confirm": "Maison-Solide-2026",
    "accept_terms": True,
}


def test_register_verify_and_login(client, db: Session, outbox) -> None:
    response = client.post(f"{API}/auth/register", json=REGISTER)
    assert response.status_code == 202

    user = db.scalar(select(User).where(User.email == "hery.rabe@exemple.mg"))
    assert user is not None
    assert user.role.code == "CLIENT"
    assert user.status == "pending_verification"
    assert user.phone == "+261341234567"
    assert user.password_hash.startswith("$argon2id$")
    assert user.client_profile is not None

    # Avant vérification : connexion refusée avec un message explicite (mot de passe correct).
    response = client.post(
        f"{API}/auth/login", json={"email": REGISTER["email"], "password": REGISTER["password"]}
    )
    assert response.status_code == 403
    assert response.json()["error"]["code"] == "email_not_verified"

    token = token_from_outbox(outbox, "/verifier-email")
    assert client.post(f"{API}/auth/verify-email", json={"token": token}).status_code == 200
    # Le lien est à usage unique.
    assert client.post(f"{API}/auth/verify-email", json={"token": token}).status_code == 400

    response = client.post(
        f"{API}/auth/login",
        json={"email": "hery.rabe@exemple.mg", "password": REGISTER["password"]},
    )
    assert response.status_code == 200
    body = response.json()
    assert body["status"] == "authenticated"
    assert body["user"]["role_kind"] == "CLIENT"
    assert "demands.create" in body["user"]["permissions"]
    assert response.cookies.get("iolty_refresh")
    assert "httponly" in response.headers["set-cookie"].lower()
    assert "samesite=strict" in response.headers["set-cookie"].lower()

    me = client.get(f"{API}/users/me", headers={"Authorization": f"Bearer {body['access_token']}"})
    assert me.status_code == 200
    assert me.json()["email"] == "hery.rabe@exemple.mg"


def test_register_cannot_choose_role(client) -> None:
    response = client.post(f"{API}/auth/register", json={**REGISTER, "role": "ADMIN"})
    assert response.status_code == 422
    assert response.json()["error"]["fields"][0]["field"] == "role"


def test_register_existing_email_same_response(client, make_user, outbox) -> None:
    account = make_user(email="deja@exemple.mg")
    response = client.post(f"{API}/auth/register", json={**REGISTER, "email": "DEJA@exemple.mg"})
    assert response.status_code == 202
    assert response.json()["message"].startswith("Vérifiez")
    assert outbox.outbox[-1].to == account.email
    assert "Tentative d'inscription" in outbox.outbox[-1].subject


def test_register_validation_messages(client) -> None:
    response = client.post(
        f"{API}/auth/register",
        json={
            **REGISTER,
            "first_name": "R2D2",
            "password": "court",
            "password_confirm": "x",
            "accept_terms": False,
            "phone": "12",
        },
    )
    assert response.status_code == 422
    fields = {f["field"]: f["message"] for f in response.json()["error"]["fields"]}
    assert set(fields) >= {"first_name", "password", "phone"}
    assert "court" not in str(response.json())  # aucune valeur saisie renvoyée


def test_register_without_accepting_published_terms(client, published_terms) -> None:
    response = client.post(f"{API}/auth/register", json={**REGISTER, "accept_terms": False})
    assert response.status_code == 422
    assert [f["field"] for f in response.json()["error"]["fields"]] == ["accept_terms"]


def test_resend_verification_generic(client, make_user, outbox) -> None:
    pending = make_user(status="pending_verification")
    assert (
        client.post(f"{API}/auth/resend-verification", json={"email": pending.email}).status_code
        == 202
    )
    assert outbox.outbox[-1].to == pending.email
    count = len(outbox.outbox)
    assert (
        client.post(
            f"{API}/auth/resend-verification", json={"email": "inconnu@exemple.mg"}
        ).status_code
        == 202
    )
    assert len(outbox.outbox) == count


def test_verification_token_expires(client, make_user, outbox) -> None:
    pending = make_user(status="pending_verification")
    client.post(f"{API}/auth/resend-verification", json={"email": pending.email})
    token = token_from_outbox(outbox, "/verifier-email")
    clock.shift(timedelta(hours=25))
    assert client.post(f"{API}/auth/verify-email", json={"token": token}).status_code == 400


def test_login_errors_do_not_enumerate(client, make_user) -> None:
    account = make_user()
    wrong = client.post(
        f"{API}/auth/login", json={"email": account.email, "password": "Mauvais-Pass-123"}
    )
    unknown = client.post(
        f"{API}/auth/login", json={"email": "personne@exemple.mg", "password": "Mauvais-Pass-123"}
    )
    malformed = client.post(f"{API}/auth/login", json={"email": "pas-un-email", "password": "x"})
    assert wrong.status_code == unknown.status_code == malformed.status_code == 401
    assert wrong.json() == unknown.json() == malformed.json()


def test_login_suspended_and_deactivated(client, make_user) -> None:
    suspended = make_user(status="suspended")
    response = client.post(
        f"{API}/auth/login", json={"email": suspended.email, "password": PASSWORD}
    )
    assert response.status_code == 403
    assert response.json()["error"]["code"] == "account_suspended"
    # Mauvais mot de passe sur un compte suspendu : réponse générique.
    response = client.post(
        f"{API}/auth/login", json={"email": suspended.email, "password": "Mauvais-Pass-123"}
    )
    assert response.status_code == 401
    deactivated = make_user(status="deactivated")
    response = client.post(
        f"{API}/auth/login", json={"email": deactivated.email, "password": PASSWORD}
    )
    assert response.status_code == 401


def test_lockout_after_failures(client, make_user, db: Session) -> None:
    account = make_user()
    for _ in range(5):
        assert (
            client.post(
                f"{API}/auth/login", json={"email": account.email, "password": "Mauvais-Pass-123"}
            ).status_code
            == 401
        )
    locked = client.post(f"{API}/auth/login", json={"email": account.email, "password": PASSWORD})
    assert locked.status_code == 429
    assert locked.json()["error"]["code"] == "account_locked"
    # Le verrouillage s'applique aussi aux adresses inconnues (pas d'énumération).
    for _ in range(5):
        client.post(
            f"{API}/auth/login",
            json={"email": "fantome@exemple.mg", "password": "Mauvais-Pass-123"},
        )
    assert (
        client.post(
            f"{API}/auth/login", json={"email": "fantome@exemple.mg", "password": "x"}
        ).status_code
        == 429
    )
    clock.shift(timedelta(minutes=16))
    assert (
        client.post(
            f"{API}/auth/login", json={"email": account.email, "password": PASSWORD}
        ).status_code
        == 200
    )
    reasons = [
        a.reason
        for a in db.scalars(select(LoginAttempt).where(LoginAttempt.user_id == account.user.id))
    ]
    assert reasons.count("bad_credentials") == 5


def test_refresh_rotation_and_reuse_detection(client, make_user, db: Session, app) -> None:
    from fastapi.testclient import TestClient

    account = make_user()
    login(client, account)
    first_refresh = client.cookies.get("iolty_refresh")

    # Sans en-tête CSRF : refusé.
    assert client.post(f"{API}/auth/refresh").status_code == 403

    response = client.post(f"{API}/auth/refresh", headers=csrf_headers(client))
    assert response.status_code == 200
    second_refresh = client.cookies.get("iolty_refresh")
    assert second_refresh and second_refresh != first_refresh

    # Réutilisation de l'ancien jeton (par exemple volé) : la session entière est révoquée.
    csrf = "c" * 32
    attacker = TestClient(app)
    reuse = attacker.post(
        f"{API}/auth/refresh",
        headers={
            "X-CSRF-Token": csrf,
            "Cookie": f"iolty_refresh={first_refresh}; iolty_csrf={csrf}",
        },
    )
    assert reuse.status_code == 401
    assert reuse.json()["error"]["code"] == "session_revoked"
    # Le jeton légitime le plus récent ne fonctionne plus non plus.
    assert client.post(f"{API}/auth/refresh", headers=csrf_headers(client)).status_code == 401

    session = db.scalar(select(UserSession).where(UserSession.user_id == account.user.id))
    assert session is not None and session.revoked_reason == "refresh_reuse"
    assert db.scalar(select(AuditLog).where(AuditLog.action == "auth.refresh_reuse_detected"))


def test_refresh_expires_after_inactivity(client, make_user) -> None:
    account = make_user()
    login(client, account)
    clock.shift(timedelta(hours=73))
    response = client.post(f"{API}/auth/refresh", headers=csrf_headers(client))
    assert response.status_code == 401


def test_refresh_absolute_expiry(client, make_user) -> None:
    account = make_user()
    login(client, account)
    for _ in range(3):  # 141 h : renouvellements acceptés
        clock.shift(timedelta(hours=47))
        csrf = client.cookies.get("iolty_csrf")
        assert client.post(f"{API}/auth/refresh", headers={"X-CSRF-Token": csrf}).status_code == 200
    clock.shift(timedelta(hours=47))  # 188 h > 7 jours depuis la connexion
    csrf = client.cookies.get("iolty_csrf")
    assert client.post(f"{API}/auth/refresh", headers={"X-CSRF-Token": csrf}).status_code == 401


def test_logout_revokes_session(client, make_user) -> None:
    account = make_user()
    body = login(client, account)
    headers = {"Authorization": f"Bearer {body['access_token']}"}
    csrf = csrf_headers(client)
    assert client.post(f"{API}/auth/logout", headers=csrf).status_code == 204
    # Le jeton d'accès est invalidé immédiatement (session révoquée côté serveur).
    assert client.get(f"{API}/users/me", headers=headers).status_code == 401
    client.cookies.clear()


def test_logout_all(client, make_user, app) -> None:
    from fastapi.testclient import TestClient

    account = make_user()
    other = TestClient(app)
    other_body = login(other, account)
    body = login(client, account)
    response = client.post(
        f"{API}/auth/logout-all", headers={"Authorization": f"Bearer {body['access_token']}"}
    )
    assert response.status_code == 204
    assert (
        other.get(
            f"{API}/users/me", headers={"Authorization": f"Bearer {other_body['access_token']}"}
        ).status_code
        == 401
    )
    assert (
        other.post(
            f"{API}/auth/refresh", headers={"X-CSRF-Token": other.cookies.get("iolty_csrf")}
        ).status_code
        == 401
    )


def test_forgot_and_reset_password(client, make_user, outbox, db: Session, app) -> None:
    from fastapi.testclient import TestClient

    account = make_user()
    other = TestClient(app)
    other_body = login(other, account)

    assert (
        client.post(f"{API}/auth/forgot-password", json={"email": account.email}).status_code == 202
    )
    assert (
        client.post(f"{API}/auth/forgot-password", json={"email": "inconnu@exemple.mg"}).status_code
        == 202
    )
    token = token_from_outbox(outbox, "/reinitialiser")

    weak = client.post(
        f"{API}/auth/reset-password",
        json={"token": token, "password": "faible", "password_confirm": "faible"},
    )
    assert weak.status_code == 422

    new_password = "Nouvelle-Maison-77"
    response = client.post(
        f"{API}/auth/reset-password",
        json={"token": token, "password": new_password, "password_confirm": new_password},
    )
    assert response.status_code == 200
    assert "Mot de passe modifié" in outbox.outbox[-1].subject
    # Usage unique.
    assert (
        client.post(
            f"{API}/auth/reset-password",
            json={"token": token, "password": new_password, "password_confirm": new_password},
        ).status_code
        == 400
    )
    # Sessions existantes révoquées.
    assert (
        other.get(
            f"{API}/users/me", headers={"Authorization": f"Bearer {other_body['access_token']}"}
        ).status_code
        == 401
    )
    account.password = new_password
    login(client, account)


def test_reset_token_expires(client, make_user, outbox) -> None:
    account = make_user()
    client.post(f"{API}/auth/forgot-password", json={"email": account.email})
    token = token_from_outbox(outbox, "/reinitialiser")
    clock.shift(timedelta(minutes=31))
    response = client.post(
        f"{API}/auth/reset-password",
        json={
            "token": token,
            "password": "Nouvelle-Maison-77",
            "password_confirm": "Nouvelle-Maison-77",
        },
    )
    assert response.status_code == 400


def test_change_password(client, make_user, outbox, app) -> None:
    from fastapi.testclient import TestClient

    account = make_user()
    other = TestClient(app)
    other_body = login(other, account)
    body = login(client, account)
    headers = {"Authorization": f"Bearer {body['access_token']}"}

    bad = client.post(
        f"{API}/auth/change-password",
        headers=headers,
        json={
            "current_password": "Faux-Mot-De-Passe1",
            "new_password": "Toit-En-Tuiles-88",
            "new_password_confirm": "Toit-En-Tuiles-88",
        },
    )
    assert bad.status_code == 422
    assert bad.json()["error"]["fields"][0]["field"] == "current_password"

    ok = client.post(
        f"{API}/auth/change-password",
        headers=headers,
        json={
            "current_password": PASSWORD,
            "new_password": "Toit-En-Tuiles-88",
            "new_password_confirm": "Toit-En-Tuiles-88",
        },
    )
    assert ok.status_code == 200
    # Session courante conservée, autres sessions fermées.
    assert client.get(f"{API}/users/me", headers=headers).status_code == 200
    assert (
        other.get(
            f"{API}/users/me", headers={"Authorization": f"Bearer {other_body['access_token']}"}
        ).status_code
        == 401
    )
    assert outbox.outbox[-1].subject.endswith("Mot de passe modifié")
