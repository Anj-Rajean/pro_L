"""Tests de sécurité explicites (OWASP ASVS / API Security) — environnement de test uniquement."""

from __future__ import annotations

import logging
import uuid
from datetime import timedelta

import jwt
from fastapi.testclient import TestClient
from sqlalchemy import select, text
from sqlalchemy.orm import Session

from app.audit.models import AuditLog
from app.core import clock
from app.core.config import get_settings
from app.core.security import create_access_token
from app.users.models import User
from tests.factories import API, PASSWORD, auth_headers, current_code, login


def test_expired_jwt_rejected(client, make_user) -> None:
    account = make_user()
    body = login(client, account)
    session_id = uuid.UUID(
        jwt.decode(body["access_token"], options={"verify_signature": False})["sid"]
    )
    clock.shift(timedelta(minutes=-20))
    expired, _ = create_access_token(account.user.id, session_id)
    clock.reset()
    response = client.get(f"{API}/users/me", headers={"Authorization": f"Bearer {expired}"})
    assert response.status_code == 401


def test_tampered_jwt_rejected(client, make_user) -> None:
    account = make_user()
    admin = make_user("ADMIN", with_mfa=True)
    token = login(client, account)["access_token"]
    claims = jwt.decode(token, options={"verify_signature": False})
    # Substitution de l'identité sans connaître la clé.
    forged = jwt.encode(
        {**claims, "sub": str(admin.user.id)},
        "mauvaise-cle-de-signature-de-32-octets!!",
        algorithm="HS256",
    )
    assert (
        client.get(f"{API}/users/me", headers={"Authorization": f"Bearer {forged}"}).status_code
        == 401
    )
    # Algorithme « none ».
    header, payload, _ = token.split(".")
    none_token = f"{header}.{payload}."
    assert (
        client.get(f"{API}/users/me", headers={"Authorization": f"Bearer {none_token}"}).status_code
        == 401
    )
    # Signature valide mais session d'un autre utilisateur.
    mixed = jwt.encode(
        {**claims, "sub": str(admin.user.id)},
        get_settings().jwt_secret.get_secret_value(),
        algorithm="HS256",
    )
    assert (
        client.get(f"{API}/users/me", headers={"Authorization": f"Bearer {mixed}"}).status_code
        == 401
    )


def test_missing_or_malformed_auth(client) -> None:
    assert client.get(f"{API}/users/me").status_code == 401
    assert client.get(f"{API}/users/me", headers={"Authorization": "Basic abc"}).status_code == 401
    assert (
        client.get(f"{API}/users/me", headers={"Authorization": "Bearer pas.un.jwt"}).status_code
        == 401
    )


def test_revoked_refresh_token(client, make_user) -> None:
    account = make_user()
    login(client, account)
    csrf = {"X-CSRF-Token": client.cookies.get("iolty_csrf")}
    refresh = client.cookies.get("iolty_refresh")
    assert client.post(f"{API}/auth/logout", headers=csrf).status_code == 204
    replay = TestClient(client.app)
    response = replay.post(
        f"{API}/auth/refresh",
        headers={
            "X-CSRF-Token": "c" * 32,
            "Cookie": f"iolty_refresh={refresh}; iolty_csrf={'c' * 32}",
        },
    )
    assert response.status_code == 401


def test_client_cannot_access_admin(client, make_user) -> None:
    headers = auth_headers(client, make_user())
    for method, path in (
        ("get", "/admin/users"),
        ("get", "/admin/audit-logs"),
        ("get", "/admin/roles"),
        ("get", "/admin/users/statistics"),
        ("post", "/admin/invitations"),
    ):
        response = getattr(client, method)(
            f"{API}{path}", headers=headers, **({"json": {}} if method == "post" else {})
        )
        assert response.status_code == 403, path


def test_engineer_cannot_administer(client, make_user, db: Session) -> None:
    engineer = make_user("ENGINEER", with_mfa=True)
    victim = make_user()
    headers = auth_headers(client, engineer)
    admin_role = str(db.scalar(text("SELECT id FROM roles WHERE code = 'ADMIN'")))
    assert (
        client.put(
            f"{API}/admin/users/{victim.user.id}/role",
            headers=headers,
            json={"role_id": admin_role, "password": PASSWORD},
        ).status_code
        == 403
    )
    assert (
        client.put(
            f"{API}/admin/users/{engineer.user.id}/role",
            headers=headers,
            json={"role_id": admin_role, "password": PASSWORD},
        ).status_code
        == 403
    )
    assert (
        client.post(
            f"{API}/admin/users/{victim.user.id}/suspend", headers=headers, json={"reason": "test"}
        ).status_code
        == 403
    )


def test_no_access_to_other_users_private_profile(client, make_user) -> None:
    alice, bob = make_user(), make_user()
    headers = auth_headers(client, alice)
    # Aucune route n'expose le profil d'un tiers sans permission users.read.
    assert client.get(f"{API}/admin/users/{bob.user.id}", headers=headers).status_code == 403
    me = client.get(f"{API}/users/me", headers=headers).json()
    assert me["id"] == str(alice.user.id)


def test_mass_assignment_on_registration(client, db: Session) -> None:
    payload = {
        "email": "m@exemple.mg",
        "first_name": "A",
        "last_name": "B",
        "password": "Maison-Solide-2026",
        "password_confirm": "Maison-Solide-2026",
        "accept_terms": True,
    }
    for extra in (
        {"status": "active"},
        {"email_verified_at": "2026-01-01T00:00:00Z"},
        {"role_id": str(uuid.uuid4())},
        {"is_admin": True},
    ):
        assert client.post(f"{API}/auth/register", json={**payload, **extra}).status_code == 422
    assert db.scalar(select(User).where(User.email == "m@exemple.mg")) is None


def test_sql_injection_attempts(client, make_user, db: Session) -> None:
    admin = make_user("ADMIN", with_mfa=True)
    headers = auth_headers(client, admin)
    for q in (
        "' OR '1'='1",
        "'; DROP TABLE utilisateurs; --",
        "\\' UNION SELECT empreinte_mot_de_passe FROM utilisateurs --",
    ):
        response = client.get(f"{API}/admin/users", headers=headers, params={"q": q})
        assert response.status_code == 200
        assert response.json()["total"] == 0
    login_attempt = client.post(
        f"{API}/auth/login", json={"email": "' OR 1=1 --@x.mg", "password": "' OR '1'='1"}
    )
    assert login_attempt.status_code == 401
    assert db.scalar(text("SELECT count(*) FROM utilisateurs")) >= 1


def test_xss_payloads_are_rejected_or_inert(client, make_user, outbox) -> None:
    account = make_user()
    headers = auth_headers(client, account)
    response = client.patch(
        f"{API}/users/me", headers=headers, json={"first_name": "<script>alert(1)</script>"}
    )
    assert response.status_code == 422
    # Champ libre : stocké tel quel, renvoyé en JSON (jamais interprété par l'API).
    ok = client.patch(
        f"{API}/users/me",
        headers=headers,
        json={"client_profile": {"address": "<img src=x onerror=alert(1)>"}},
    )
    assert ok.status_code == 200
    assert ok.headers["content-type"].startswith("application/json")
    assert ok.headers["content-security-policy"].startswith("default-src 'none'")
    # Dans les emails, toute donnée est échappée.
    from app.notifications.templates import render

    mail = render("a@b.mg", "Test", "<b>Hery</b>", ["<script>x</script>"])
    assert "<script>" not in mail.html and "&lt;script&gt;" in mail.html


def test_csrf_required_for_cookie_endpoints(client, make_user) -> None:
    account = make_user()
    login(client, account)
    assert client.post(f"{API}/auth/refresh").status_code == 403
    assert client.post(f"{API}/auth/refresh", headers={"X-CSRF-Token": "faux"}).status_code == 403
    assert client.post(f"{API}/auth/logout").status_code == 403
    # Le cookie de renouvellement est restreint au chemin /auth et en SameSite=Strict.
    cookie = next(c for c in client.cookies.jar if c.name == "iolty_refresh")
    assert cookie.path == "/api/v1/auth"
    assert cookie.has_nonstandard_attr("HttpOnly")


def test_mfa_bypass_attempts(client, make_user) -> None:
    account = make_user(with_mfa=True)
    first = client.post(f"{API}/auth/login", json={"email": account.email, "password": PASSWORD})
    assert first.json()["status"] == "mfa_required"
    assert "iolty_refresh" not in first.cookies
    # Refresh sans session : impossible.
    assert client.post(f"{API}/auth/refresh", headers={"X-CSRF-Token": "x"}).status_code in (
        401,
        403,
    )
    # Challenge d'un autre utilisateur avec mon code : refusé.
    other = make_user(with_mfa=True)
    other_challenge = client.post(
        f"{API}/auth/login", json={"email": other.email, "password": PASSWORD}
    ).json()["challenge_token"]
    response = client.post(
        f"{API}/auth/mfa/verify",
        json={"challenge_token": other_challenge, "code": current_code(account)},
    )
    assert response.status_code == 400
    # Challenge forgé.
    assert (
        client.post(
            f"{API}/auth/mfa/verify", json={"challenge_token": "A" * 43, "code": "123456"}
        ).status_code
        == 401
    )


def test_rate_limit_on_registration(client) -> None:
    payload = {
        "first_name": "A",
        "last_name": "B",
        "password": "Maison-Solide-2026",
        "password_confirm": "Maison-Solide-2026",
        "accept_terms": True,
    }
    codes = [
        client.post(
            f"{API}/auth/register", json={**payload, "email": f"r{i}@exemple.mg"}
        ).status_code
        for i in range(6)
    ]
    assert codes == [202] * 5 + [429]


def test_rate_limit_forgot_password(client, make_user) -> None:
    account = make_user()
    codes = [
        client.post(f"{API}/auth/forgot-password", json={"email": account.email}).status_code
        for _ in range(4)
    ]
    assert codes == [202, 202, 202, 429]
    assert client.post(f"{API}/auth/forgot-password", json={"email": account.email}).headers.get(
        "retry-after"
    )


def test_rate_limit_cannot_be_bypassed_by_case_or_spaces(client, make_user) -> None:
    account = make_user()
    variants = [
        account.email,
        account.email.upper(),
        f"  {account.email} ",
        account.email.title(),
        account.email,
    ]
    statuses = [
        client.post(
            f"{API}/auth/login", json={"email": v, "password": "Mauvais-123456"}
        ).status_code
        for v in variants
    ]
    assert statuses == [401, 401, 401, 401, 401]
    assert (
        client.post(
            f"{API}/auth/login", json={"email": account.email.upper(), "password": PASSWORD}
        ).status_code
        == 429
    )


def test_rate_limit_ignores_spoofed_forwarded_for(client, make_user) -> None:
    payload = {
        "first_name": "A",
        "last_name": "B",
        "password": "Maison-Solide-2026",
        "password_confirm": "Maison-Solide-2026",
        "accept_terms": True,
    }
    codes = [
        client.post(
            f"{API}/auth/register",
            json={**payload, "email": f"s{i}@exemple.mg"},
            headers={"X-Forwarded-For": f"10.0.0.{i}"},
        ).status_code
        for i in range(6)
    ]
    assert codes[-1] == 429


def test_no_secret_leak_in_responses_and_logs(client, make_user, db: Session, caplog) -> None:
    caplog.set_level(logging.DEBUG)
    account = make_user(with_mfa=True)
    body = login(client, account)
    headers = {"Authorization": f"Bearer {body['access_token']}"}
    secrets_ = [
        PASSWORD,
        account.mfa_secret,
        client.cookies.get("iolty_refresh"),
        *account.recovery_codes,
    ]
    responses = [
        client.get(f"{API}/users/me", headers=headers).text,
        client.get(f"{API}/users/me/sessions", headers=headers).text,
        client.get(f"{API}/users/me/login-history", headers=headers).text,
    ]
    for secret in secrets_:
        for text_ in responses:
            assert secret not in text_
        assert secret not in caplog.text
    for log in db.scalars(select(AuditLog)):
        dumped = str(log.details)
        assert all(secret not in dumped for secret in secrets_)
        assert not any(k in dumped.lower() for k in ("password", "secret"))


def test_logging_filter_redacts() -> None:
    from app.core.logging import RedactingFilter

    record = logging.LogRecord(
        "iolty", logging.INFO, __file__, 1, 'password="Hello123" token=abc', None, None
    )
    RedactingFilter().filter(record)
    assert "Hello123" not in record.getMessage() and "abc" not in record.getMessage()


def test_security_headers(client) -> None:
    response = client.get(f"{API}/health")
    assert response.headers["x-content-type-options"] == "nosniff"
    assert response.headers["x-frame-options"] == "DENY"
    assert response.headers["referrer-policy"] == "strict-origin-when-cross-origin"
    assert "frame-ancestors 'none'" in response.headers["content-security-policy"]


def test_cors_is_restrictive(make_user, monkeypatch) -> None:
    from app.main import create_app

    monkeypatch.setattr(get_settings(), "cors_origins", ["https://app.iolty.mg"])
    application = TestClient(create_app())
    evil = application.options(
        f"{API}/auth/login",
        headers={"Origin": "https://evil.example", "Access-Control-Request-Method": "POST"},
    )
    assert evil.headers.get("access-control-allow-origin") is None
    good = application.options(
        f"{API}/auth/login",
        headers={"Origin": "https://app.iolty.mg", "Access-Control-Request-Method": "POST"},
    )
    assert good.headers.get("access-control-allow-origin") == "https://app.iolty.mg"


def test_oversized_body_rejected(client) -> None:
    response = client.post(
        f"{API}/auth/login",
        content=b"x" * (6 * 1024 * 1024),
        headers={"Content-Type": "application/json"},
    )
    assert response.status_code == 413


def test_unexpected_error_is_generic(client, monkeypatch) -> None:
    from app.auth import service

    def boom(*args, **kwargs):  # type: ignore[no-untyped-def]
        raise RuntimeError("détail interne secret")

    monkeypatch.setattr(service, "login", boom)
    with TestClient(client.app, raise_server_exceptions=False) as safe:
        response = safe.post(f"{API}/auth/login", json={"email": "a@b.mg", "password": "x"})
    assert response.status_code == 500
    assert "secret" not in response.text and response.json()["error"]["code"] == "internal_error"


def test_bug13_database_outage_is_a_503(client, monkeypatch) -> None:
    from sqlalchemy.exc import OperationalError

    from app.auth import service

    def down(*args, **kwargs):  # type: ignore[no-untyped-def]
        raise OperationalError("SELECT secret", {}, Exception("connection refused"))

    monkeypatch.setattr(service, "login", down)
    response = client.post(f"{API}/auth/login", json={"email": "a@b.mg", "password": "x"})
    assert response.status_code == 503 and response.headers["Retry-After"]
    assert response.json()["error"]["code"] == "service_unavailable"
    assert "secret" not in response.text


def test_tiff_disguised_as_png_is_never_decoded() -> None:
    """CVE-2026-137940 (Pillow) : l'image piégée est un TIFF ; ce décodeur n'est pas essayé."""
    from io import BytesIO

    import pytest
    from PIL import Image

    from app.core.errors import AppError
    from app.projects import photos
    from app.users import avatars

    buffer = BytesIO()
    Image.new("I", (2, 2), -(2**31)).save(buffer, format="TIFF")
    for module in (photos, avatars):
        with pytest.raises(AppError) as refused:
            module.store(buffer.getvalue())
        assert refused.value.status_code == 422


def test_vulnerable_library_functions_are_not_used() -> None:
    """Failles sans version corrigée : la fonction touchée ne doit pas entrer dans le code.

    LightGBM CVE-2026-92786 : contributions SHAP d'un modèle texte. Pillow : ImageMath."""
    from pathlib import Path

    import app

    source = "\n".join(p.read_text() for p in Path(app.__path__[0]).rglob("*.py"))
    for name in ("pred_contrib", "model_file=", "model_from_string", "ImageMath"):
        assert name not in source, name
