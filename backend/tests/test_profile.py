"""Profil, avatar, changement d'email, préférences, sessions et historique."""

from __future__ import annotations

import io

from fastapi.testclient import TestClient
from PIL import Image
from sqlalchemy.orm import Session

from app.users.models import User
from tests.factories import API, PASSWORD, auth_headers, login, token_from_outbox


def _png(size: tuple[int, int] = (64, 64)) -> bytes:
    buffer = io.BytesIO()
    Image.new("RGB", size, (37, 99, 235)).save(buffer, format="PNG")
    return buffer.getvalue()


def test_update_client_profile(client, make_user) -> None:
    account = make_user()
    headers = auth_headers(client, account)
    response = client.patch(
        f"{API}/users/me",
        headers=headers,
        json={
            "first_name": "  Lova  ",
            "phone": "+261 32 11 222 33",
            "client_profile": {
                "address": "Lot II A 12",
                "city": "Antananarivo",
                "region": "Analamanga",
                "postal_code": "101",
            },
        },
    )
    assert response.status_code == 200, response.text
    body = response.json()
    assert body["first_name"] == "Lova"
    assert body["phone"] == "+261321122233"
    assert body["client_profile"]["region"] == "Analamanga"
    assert body["engineer_profile"] is None


def test_profile_rejects_sensitive_fields(client, make_user) -> None:
    account = make_user()
    headers = auth_headers(client, account)
    for payload in (
        {"role": "ADMIN"},
        {"status": "active"},
        {"email": "x@exemple.mg"},
        {"role_id": "x"},
    ):
        response = client.patch(f"{API}/users/me", headers=headers, json=payload)
        assert response.status_code == 422, payload


def test_profile_validation(client, make_user) -> None:
    headers = auth_headers(client, make_user())
    response = client.patch(
        f"{API}/users/me",
        headers=headers,
        json={"first_name": "", "client_profile": {"region": "Paris", "postal_code": "75001"}},
    )
    assert response.status_code == 422
    fields = {f["field"] for f in response.json()["error"]["fields"]}
    assert fields == {"first_name", "client_profile.region", "client_profile.postal_code"}


def test_client_cannot_fill_engineer_profile(client, make_user) -> None:
    headers = auth_headers(client, make_user())
    response = client.patch(
        f"{API}/users/me", headers=headers, json={"engineer_profile": {"bio": "x"}}
    )
    assert response.status_code == 403


def test_engineer_profile(client, make_user) -> None:
    engineer = make_user("ENGINEER", with_mfa=True)
    headers = auth_headers(client, engineer)
    response = client.patch(
        f"{API}/users/me",
        headers=headers,
        json={
            "engineer_profile": {
                "specialization": "Structure béton",
                "qualification": "Ingénieur BTP",
                "years_experience": 8,
                "availability": "busy",
                "availability_note": "Chantier en cours jusqu'en mars",
                "bio": "Ligne 1\nLigne 2",
                "registration_number": "OIM-2019/045",
            }
        },
    )
    assert response.status_code == 200, response.text
    profile = response.json()["engineer_profile"]
    assert profile["years_experience"] == 8 and profile["availability"] == "busy"
    assert profile["bio"] == "Ligne 1\nLigne 2"
    bad = client.patch(
        f"{API}/users/me",
        headers=headers,
        json={"engineer_profile": {"years_experience": 99, "availability": "en vacances"}},
    )
    assert bad.status_code == 422


def test_avatar_upload_replace_delete(client, make_user, tmp_path) -> None:
    headers = auth_headers(client, make_user())
    response = client.post(
        f"{API}/users/me/avatar",
        headers=headers,
        files={"file": ("photo.png", _png(), "image/png")},
    )
    assert response.status_code == 200, response.text
    url = response.json()["avatar_url"]
    assert url.endswith(".webp") and "photo" not in url
    image = client.get(url)
    assert image.status_code == 200
    assert image.headers["content-type"] == "image/webp"
    assert image.headers["x-content-type-options"] == "nosniff"
    with Image.open(io.BytesIO(image.content)) as stored:
        assert stored.size == (512, 512)

    replaced = client.post(
        f"{API}/users/me/avatar",
        headers=headers,
        files={"file": ("p.png", _png((800, 600)), "image/png")},
    ).json()["avatar_url"]
    assert replaced != url
    assert client.get(url).status_code == 404  # ancien fichier supprimé

    assert client.delete(f"{API}/users/me/avatar", headers=headers).json()["avatar_url"] is None
    assert client.get(replaced).status_code == 404


def test_avatar_rejects_malicious_files(client, make_user) -> None:
    headers = auth_headers(client, make_user())
    cases = [
        ("script.png", b"<?php system($_GET['c']); ?>", "image/png"),
        ("page.html", b"<html><script>alert(1)</script></html>", "text/html"),
        ("prog.exe", b"MZ\x90\x00" + b"\x00" * 100, "application/octet-stream"),
        ("img.gif", b"GIF89a" + b"\x00" * 50, "image/gif"),
        ("svg.png", b'<svg xmlns="http://www.w3.org/2000/svg" onload="alert(1)"/>', "image/png"),
    ]
    for name, content, mime in cases:
        response = client.post(
            f"{API}/users/me/avatar", headers=headers, files={"file": (name, content, mime)}
        )
        assert response.status_code == 422, name
    big = b"\x89PNG" + b"0" * (2 * 1024 * 1024 + 10)
    assert (
        client.post(
            f"{API}/users/me/avatar", headers=headers, files={"file": ("big.png", big, "image/png")}
        ).status_code
        == 422
    )


def test_avatar_rejects_corrupted_images(client, make_user) -> None:
    """Un PNG à l'en-tête valide mais aux données corrompues ou tronquées est refusé (422, pas 500)."""
    headers = auth_headers(client, make_user())
    valid = _png((16, 16))
    idat = valid.index(b"IDAT")
    bad_crc = valid[: idat + 6] + bytes([valid[idat + 6] ^ 0xFF]) + valid[idat + 7 :]
    truncated = valid[: idat + 8]
    for name, content in (("crc.png", bad_crc), ("tronque.png", truncated)):
        response = client.post(
            f"{API}/users/me/avatar", headers=headers, files={"file": (name, content, "image/png")}
        )
        assert response.status_code == 422, name
        assert response.json()["error"]["message"] == "Le fichier n'est pas une image valide."


def test_avatar_path_traversal(client) -> None:
    for key in ("..%2F..%2Fetc%2Fpasswd", "../../.env", "x.webp"):
        assert client.get(f"{API}/media/avatars/{key}").status_code == 404


def test_email_change_flow(client, make_user, outbox, db: Session) -> None:
    account = make_user()
    headers = auth_headers(client, account)
    taken = make_user(email="pris@exemple.mg")
    assert (
        client.post(
            f"{API}/users/me/email-change",
            headers=headers,
            json={"new_email": "Nouveau@Exemple.mg", "password": "Mauvais-1234567"},
        ).status_code
        == 422
    )
    assert (
        client.post(
            f"{API}/users/me/email-change",
            headers=headers,
            json={"new_email": taken.email, "password": PASSWORD},
        ).status_code
        == 409
    )
    response = client.post(
        f"{API}/users/me/email-change",
        headers=headers,
        json={"new_email": "Nouveau@Exemple.mg", "password": PASSWORD},
    )
    assert response.status_code == 202
    recipients = {m.to for m in outbox.outbox[-2:]}
    assert recipients == {"nouveau@exemple.mg", account.email}
    # L'adresse ne change pas avant confirmation.
    assert client.get(f"{API}/users/me", headers=headers).json()["email"] == account.email

    token = token_from_outbox(outbox, "/confirmer-email")
    assert (
        client.post(f"{API}/users/me/email-change/confirm", json={"token": token}).status_code
        == 200
    )
    db.expire_all()
    assert db.get(User, account.user.id).email == "nouveau@exemple.mg"
    # Toutes les sessions sont fermées après le changement d'identifiant.
    assert client.get(f"{API}/users/me", headers=headers).status_code == 401
    assert (
        client.post(
            f"{API}/auth/login", json={"email": "nouveau@exemple.mg", "password": PASSWORD}
        ).status_code
        == 200
    )


def test_notification_preferences(client, make_user) -> None:
    headers = auth_headers(client, make_user())
    prefs = client.get(f"{API}/users/me/notification-preferences", headers=headers).json()
    assert prefs["security_alerts"] is True and prefs["product_news"] is False
    updated = client.patch(
        f"{API}/users/me/notification-preferences",
        headers=headers,
        json={"product_news": True, "quote_updates": False},
    )
    assert updated.status_code == 200
    assert updated.json()["product_news"] is True and updated.json()["quote_updates"] is False
    # Les alertes de sécurité ne sont pas désactivables.
    assert (
        client.patch(
            f"{API}/users/me/notification-preferences",
            headers=headers,
            json={"security_alerts": False},
        ).status_code
        == 422
    )


def test_sessions_list_and_revoke(client, make_user, app) -> None:
    account = make_user()
    other = TestClient(
        app,
        headers={
            "User-Agent": "Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 Version/17.0 Mobile/15E148 Safari/604.1"
        },
    )
    other_body = login(other, account)
    headers = auth_headers(client, account)
    sessions = client.get(f"{API}/users/me/sessions", headers=headers).json()
    assert len(sessions) == 2
    assert sum(s["current"] for s in sessions) == 1
    mobile = next(s for s in sessions if not s["current"])
    assert "Mobile" in mobile["device"] and "Safari" in mobile["browser"]

    assert (
        client.delete(f"{API}/users/me/sessions/{mobile['id']}", headers=headers).status_code == 204
    )
    assert (
        other.get(
            f"{API}/users/me", headers={"Authorization": f"Bearer {other_body['access_token']}"}
        ).status_code
        == 401
    )
    assert len(client.get(f"{API}/users/me/sessions", headers=headers).json()) == 1


def test_cannot_revoke_session_of_other_user(client, make_user, app) -> None:
    alice, bob = make_user(), make_user()
    bob_client = TestClient(app)
    bob_headers = auth_headers(bob_client, bob)
    bob_session = bob_client.get(f"{API}/users/me/sessions", headers=bob_headers).json()[0]["id"]
    alice_headers = auth_headers(client, alice)
    assert (
        client.delete(f"{API}/users/me/sessions/{bob_session}", headers=alice_headers).status_code
        == 404
    )
    assert bob_client.get(f"{API}/users/me", headers=bob_headers).status_code == 200


def test_revoke_other_sessions_and_history(client, make_user, app) -> None:
    account = make_user()
    other = TestClient(app)
    login(other, account)
    client.post(f"{API}/auth/login", json={"email": account.email, "password": "Mauvais-123456"})
    headers = auth_headers(client, account)
    assert client.delete(f"{API}/users/me/sessions/others", headers=headers).status_code == 204
    assert len(client.get(f"{API}/users/me/sessions", headers=headers).json()) == 1
    history = client.get(f"{API}/users/me/login-history", headers=headers).json()
    assert [h["success"] for h in history[:3]] == [True, False, True]


def test_permissions_endpoint(client, make_user) -> None:
    headers = auth_headers(client, make_user())
    body = client.get(f"{API}/users/me/permissions", headers=headers).json()
    assert body["role"]["code"] == "CLIENT"
    assert "users.read" not in body["permissions"] and "profile.update" in body["permissions"]
