"""Administration : comptes, invitations, rôles, matrice, audit, statistiques, politique."""

from __future__ import annotations

from datetime import timedelta

from fastapi.testclient import TestClient
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.audit.models import AuditLog
from app.core import clock
from app.rbac.models import Role
from app.users.models import User
from tests.factories import API, PASSWORD, auth_headers, login, token_from_outbox


def role_id(db: Session, code: str) -> str:
    return str(db.scalar(select(Role.id).where(Role.code == code)))


def test_list_search_filter_sort(client, make_user) -> None:
    admin = make_user("ADMIN", with_mfa=True)
    make_user(first_name="Fanja", last_name="Andria", email="fanja@exemple.mg")
    make_user("ENGINEER", first_name="Toky", last_name="Rasoa", email="toky@exemple.mg")
    make_user(status="suspended", email="susp@exemple.mg")
    headers = auth_headers(client, admin)

    page = client.get(f"{API}/admin/users", headers=headers, params={"page_size": 2}).json()
    assert page["total"] >= 4 and len(page["items"]) == 2

    found = client.get(f"{API}/admin/users", headers=headers, params={"q": "fanja andria"}).json()
    assert [u["email"] for u in found["items"]] == ["fanja@exemple.mg"]
    assert client.get(f"{API}/admin/users", headers=headers, params={"q": "%"}).json()["total"] == 0

    suspended = client.get(
        f"{API}/admin/users", headers=headers, params={"status": "suspended"}
    ).json()
    assert {u["email"] for u in suspended["items"]} == {"susp@exemple.mg"}

    by_email = client.get(
        f"{API}/admin/users", headers=headers, params={"sort": "email", "order": "asc"}
    ).json()["items"]
    assert [u["email"] for u in by_email] == sorted(u["email"] for u in by_email)
    assert (
        client.get(
            f"{API}/admin/users", headers=headers, params={"sort": "password_hash"}
        ).status_code
        == 422
    )


def test_user_detail_hides_secrets(client, make_user) -> None:
    admin = make_user("ADMIN", with_mfa=True)
    target = make_user(with_mfa=True)
    headers = auth_headers(client, admin)
    detail = client.get(f"{API}/admin/users/{target.user.id}", headers=headers)
    assert detail.status_code == 200
    text = detail.text
    assert "argon2" not in text and target.mfa_secret not in text
    assert "password" not in detail.json()
    assert detail.json()["mfa_enabled"] is True and detail.json()["recovery_codes_remaining"] == 10


def test_invite_engineer_and_accept(client, make_user, outbox, db: Session, app) -> None:
    admin = make_user("ADMIN", with_mfa=True)
    headers = auth_headers(client, admin)
    payload = {
        "email": "Nouvel.Ingenieur@Exemple.mg",
        "first_name": "Mamy",
        "last_name": "Rakotobe",
        "role_id": role_id(db, "ENGINEER"),
    }
    response = client.post(f"{API}/admin/invitations", headers=headers, json=payload)
    assert response.status_code == 201, response.text
    assert response.json()["status"] == "pending"
    token = token_from_outbox(outbox, "/invitation")

    # Les clients ne s'invitent pas.
    assert (
        client.post(
            f"{API}/admin/invitations",
            headers=headers,
            json={**payload, "email": "c@exemple.mg", "role_id": role_id(db, "CLIENT")},
        ).status_code
        == 422
    )

    guest = TestClient(app)
    preview = guest.get(f"{API}/auth/invitations/{token}").json()
    assert preview["email"] == "nouvel.ingenieur@exemple.mg" and preview["role_name"] == "Ingénieur"
    accept = guest.post(
        f"{API}/auth/invitations/accept",
        json={
            "token": token,
            "first_name": "Mamy",
            "last_name": "Rakotobe",
            "password": "Beton-Arme-2026",
            "password_confirm": "Beton-Arme-2026",
            "accept_terms": True,
        },
    )
    assert accept.status_code == 201, accept.text
    user = db.scalar(select(User).where(User.email == "nouvel.ingenieur@exemple.mg"))
    assert user is not None and user.role.code == "ENGINEER" and user.status == "active"
    assert user.engineer_profile is not None
    # Invitation à usage unique.
    assert guest.get(f"{API}/auth/invitations/{token}").status_code == 400
    # Première connexion : MFA obligatoire.
    body = guest.post(
        f"{API}/auth/login", json={"email": user.email, "password": "Beton-Arme-2026"}
    ).json()
    assert body["status"] == "mfa_enrollment_required"


def test_invitation_expiry_and_revoke(client, make_user, outbox, db: Session) -> None:
    admin = make_user("ADMIN", with_mfa=True)
    headers = auth_headers(client, admin)
    created = client.post(
        f"{API}/admin/invitations",
        headers=headers,
        json={
            "email": "a@exemple.mg",
            "first_name": "Ny",
            "last_name": "Aina",
            "role_id": role_id(db, "ENGINEER"),
        },
    ).json()
    token = token_from_outbox(outbox, "/invitation")
    assert (
        client.post(f"{API}/admin/invitations/{created['id']}/revoke", headers=headers).status_code
        == 204
    )
    assert client.get(f"{API}/auth/invitations/{token}").status_code == 400

    client.post(
        f"{API}/admin/invitations",
        headers=headers,
        json={
            "email": "b@exemple.mg",
            "first_name": "Ny",
            "last_name": "Aina",
            "role_id": role_id(db, "ENGINEER"),
        },
    )
    token2 = token_from_outbox(outbox, "/invitation")
    clock.shift(timedelta(hours=73))
    assert client.get(f"{API}/auth/invitations/{token2}").status_code == 400


def test_invite_existing_email_conflict(client, make_user, db: Session) -> None:
    admin = make_user("ADMIN", with_mfa=True)
    existing = make_user()
    response = client.post(
        f"{API}/admin/invitations",
        headers=auth_headers(client, admin),
        json={
            "email": existing.email,
            "first_name": "A",
            "last_name": "B",
            "role_id": role_id(db, "ENGINEER"),
        },
    )
    assert response.status_code == 409


def test_suspend_and_activate(client, make_user, app, outbox, db: Session) -> None:
    admin = make_user("ADMIN", with_mfa=True)
    target = make_user()
    target_client = TestClient(app)
    target_body = login(target_client, target)
    headers = auth_headers(client, admin)

    assert (
        client.post(
            f"{API}/admin/users/{target.user.id}/suspend", headers=headers, json={"reason": ""}
        ).status_code
        == 422
    )
    response = client.post(
        f"{API}/admin/users/{target.user.id}/suspend",
        headers=headers,
        json={"reason": "Comportement abusif"},
    )
    assert response.status_code == 200 and response.json()["status"] == "suspended"
    assert (
        target_client.get(
            f"{API}/users/me", headers={"Authorization": f"Bearer {target_body['access_token']}"}
        ).status_code
        == 401
    )
    assert "Compte suspendu" in outbox.outbox[-1].subject
    log = db.scalar(select(AuditLog).where(AuditLog.action == "admin.user_suspended"))
    assert log is not None and log.details["reason"] == "Comportement abusif"

    assert (
        client.post(f"{API}/admin/users/{target.user.id}/activate", headers=headers).json()[
            "status"
        ]
        == "active"
    )
    login(target_client, target)


def test_cannot_suspend_self(client, make_user) -> None:
    admin = make_user("ADMIN", with_mfa=True)
    headers = auth_headers(client, admin)
    for path, payload in (("suspend", {"reason": "test"}), ("deactivate", {"reason": "test"})):
        response = client.post(
            f"{API}/admin/users/{admin.user.id}/{path}", headers=headers, json=payload
        )
        assert response.status_code == 403
        assert response.json()["error"]["code"] == "self_action_forbidden"


def test_last_admin_protection(client, make_user, db: Session, app) -> None:
    acting = make_user("ADMIN", with_mfa=True)
    victim = make_user("ADMIN", with_mfa=True)
    headers = auth_headers(client, acting)
    # Suspension de l'autre admin : autorisée car l'admin courant reste actif.
    assert (
        client.post(
            f"{API}/admin/users/{victim.user.id}/suspend",
            headers=headers,
            json={"reason": "départ"},
        ).status_code
        == 200
    )
    assert (
        client.post(f"{API}/admin/users/{victim.user.id}/activate", headers=headers).status_code
        == 200
    )
    # Désactivation des autres admins jusqu'au dernier.
    for user in db.scalars(
        select(User)
        .join(Role)
        .where(Role.kind == "ADMIN", User.id != acting.user.id, User.status == "active")
    ):
        user.status = "suspended"
    db.commit()
    # Seul l'admin courant reste : on simule un second acteur qui tenterait de le rétrograder.
    from app.admin.service import _protect_last_admin
    from app.core.errors import AppError

    try:
        _protect_last_admin(db, db.get(User, acting.user.id))
        raise AssertionError("le dernier administrateur aurait dû être protégé")
    except AppError as exc:
        assert exc.code == "last_admin"


def test_change_role(client, make_user, db: Session, outbox) -> None:
    admin = make_user("ADMIN", with_mfa=True)
    target = make_user()
    headers = auth_headers(client, admin)
    engineer_role = role_id(db, "ENGINEER")
    assert (
        client.put(
            f"{API}/admin/users/{target.user.id}/role",
            headers=headers,
            json={"role_id": engineer_role, "password": "Mauvais-1234567"},
        ).status_code
        == 422
    )
    response = client.put(
        f"{API}/admin/users/{target.user.id}/role",
        headers=headers,
        json={"role_id": engineer_role, "password": PASSWORD},
    )
    assert response.status_code == 200
    assert response.json()["role"]["code"] == "ENGINEER"
    assert response.json()["engineer_profile"] is not None
    assert "Rôle modifié" in outbox.outbox[-1].subject
    # L'ingénieur doit maintenant configurer la MFA.
    body = client.post(
        f"{API}/auth/login", json={"email": target.email, "password": PASSWORD}
    ).json()
    assert body["status"] == "mfa_enrollment_required"
    # Pas sur soi-même.
    assert (
        client.put(
            f"{API}/admin/users/{admin.user.id}/role",
            headers=headers,
            json={"role_id": engineer_role, "password": PASSWORD},
        ).status_code
        == 403
    )


def test_admin_revoke_sessions(client, make_user, app) -> None:
    admin = make_user("ADMIN", with_mfa=True)
    target = make_user()
    target_client = TestClient(app)
    body = login(target_client, target)
    headers = auth_headers(client, admin)
    detail = client.get(f"{API}/admin/users/{target.user.id}", headers=headers).json()
    assert len(detail["sessions"]) == 1
    assert (
        client.delete(
            f"{API}/admin/users/{target.user.id}/sessions/{detail['sessions'][0]['id']}",
            headers=headers,
        ).status_code
        == 204
    )
    assert (
        target_client.get(
            f"{API}/users/me", headers={"Authorization": f"Bearer {body['access_token']}"}
        ).status_code
        == 401
    )
    login(target_client, target)
    assert (
        client.post(
            f"{API}/admin/users/{target.user.id}/revoke-sessions", headers=headers
        ).status_code
        == 204
    )
    assert (
        client.get(f"{API}/admin/users/{target.user.id}", headers=headers).json()["sessions"] == []
    )


def test_admin_mfa_recovery(client, make_user, outbox, db: Session) -> None:
    admin = make_user("ADMIN", with_mfa=True)
    engineer = make_user("ENGINEER", with_mfa=True)
    headers = auth_headers(client, admin)
    url = f"{API}/admin/users/{engineer.user.id}/mfa-recovery"
    assert (
        client.post(
            url, headers=headers, json={"reason": "Téléphone perdu", "password": "Mauvais-1234567"}
        ).status_code
        == 422
    )
    response = client.post(
        url,
        headers=headers,
        json={"reason": "Téléphone perdu, identité vérifiée par appel", "password": PASSWORD},
    )
    assert response.status_code == 200
    assert response.json()["mfa_enabled"] is False
    assert "réinitialisée" in outbox.outbox[-1].subject
    assert db.scalar(
        select(AuditLog).where(
            AuditLog.action == "admin.mfa_reset", AuditLog.target_id == engineer.user.id
        )
    )
    body = client.post(
        f"{API}/auth/login", json={"email": engineer.email, "password": PASSWORD}
    ).json()
    assert body["status"] == "mfa_enrollment_required"
    assert (
        client.post(
            f"{API}/admin/users/{admin.user.id}/mfa-recovery",
            headers=headers,
            json={"reason": "moi", "password": PASSWORD},
        ).status_code
        == 403
    )


def test_deactivate_keeps_data(client, make_user, db: Session) -> None:
    admin = make_user("ADMIN", with_mfa=True)
    target = make_user()
    headers = auth_headers(client, admin)
    response = client.post(
        f"{API}/admin/users/{target.user.id}/deactivate",
        headers=headers,
        json={"reason": "Demande du client"},
    )
    assert response.status_code == 200 and response.json()["status"] == "deactivated"
    db.expire_all()
    user = db.get(User, target.user.id)
    assert user is not None and user.deleted_at is not None and user.client_profile is not None
    assert (
        client.post(
            f"{API}/auth/login", json={"email": target.email, "password": PASSWORD}
        ).status_code
        == 401
    )


def test_admin_update_user(client, make_user) -> None:
    admin = make_user("ADMIN", with_mfa=True)
    target = make_user()
    headers = auth_headers(client, admin)
    response = client.patch(
        f"{API}/admin/users/{target.user.id}",
        headers=headers,
        json={"last_name": "Randria", "phone": "0331234567"},
    )
    assert response.status_code == 200
    assert response.json()["last_name"] == "Randria" and response.json()["phone"] == "+261331234567"
    for forbidden in (
        {"email": "x@y.mg"},
        {"status": "active"},
        {"role_id": "x"},
        {"password_hash": "x"},
    ):
        assert (
            client.patch(
                f"{API}/admin/users/{target.user.id}", headers=headers, json=forbidden
            ).status_code
            == 422
        )


def test_roles_crud_and_matrix(client, make_user, db: Session) -> None:
    admin = make_user("ADMIN", with_mfa=True)
    headers = auth_headers(client, admin)
    roles = client.get(f"{API}/admin/roles", headers=headers).json()
    assert {r["code"] for r in roles} >= {"CLIENT", "ENGINEER", "ADMIN"}
    perms = client.get(f"{API}/admin/permissions", headers=headers).json()
    assert any(p["code"] == "predictions.validate" for p in perms)

    created = client.post(
        f"{API}/admin/roles",
        headers=headers,
        json={
            "code": "CONDUCTEUR",
            "name": "Conducteur de travaux",
            "kind": "ENGINEER",
            "mfa_required": True,
            "permission_codes": ["profile.read", "profile.update", "security.manage"],
        },
    )
    assert created.status_code == 201, created.text
    rid = created.json()["id"]
    assert (
        client.post(
            f"{API}/admin/roles",
            headers=headers,
            json={"code": "CONDUCTEUR", "name": "Autre", "kind": "ENGINEER"},
        ).status_code
        == 409
    )
    # Permission inconnue refusée.
    assert (
        client.put(
            f"{API}/admin/roles/{rid}/permissions",
            headers=headers,
            json={"permission_codes": ["root.all"]},
        ).status_code
        == 422
    )
    updated = client.put(
        f"{API}/admin/roles/{rid}/permissions",
        headers=headers,
        json={"permission_codes": ["profile.read", "tasks.update"]},
    )
    assert updated.status_code == 200 and updated.json()["permissions"] == [
        "profile.read",
        "tasks.update",
    ]

    patched = client.patch(
        f"{API}/admin/roles/{rid}",
        headers=headers,
        json={"name": "Conducteur", "description": "Suit les chantiers"},
    )
    assert patched.json()["name"] == "Conducteur"
    assert client.delete(f"{API}/admin/roles/{rid}", headers=headers).status_code == 204

    admin_role = role_id(db, "ADMIN")
    # Son propre rôle n'est pas modifiable.
    assert (
        client.put(
            f"{API}/admin/roles/{admin_role}/permissions",
            headers=headers,
            json={"permission_codes": []},
        ).status_code
        == 403
    )
    assert (
        client.delete(f"{API}/admin/roles/{role_id(db, 'CLIENT')}", headers=headers).status_code
        == 403
    )
    assert (
        client.patch(
            f"{API}/admin/roles/{admin_role}", headers=headers, json={"mfa_required": False}
        ).status_code
        == 403
    )


def test_mfa_policy_is_configurable(client, make_user, db: Session) -> None:
    admin = make_user("ADMIN", with_mfa=True)
    headers = auth_headers(client, admin)
    client_role = role_id(db, "CLIENT")
    assert (
        client.patch(
            f"{API}/admin/roles/{client_role}", headers=headers, json={"mfa_required": True}
        ).json()["mfa_required"]
        is True
    )
    customer = make_user()
    body = client.post(
        f"{API}/auth/login", json={"email": customer.email, "password": PASSWORD}
    ).json()
    assert body["status"] == "mfa_enrollment_required"


def test_audit_logs_and_statistics(client, make_user) -> None:
    admin = make_user("ADMIN", with_mfa=True)
    make_user()
    headers = auth_headers(client, admin)
    logs = client.get(f"{API}/admin/audit-logs", headers=headers, params={"action": "auth."}).json()
    assert logs["total"] >= 1 and all(item["action"].startswith("auth.") for item in logs["items"])
    assert (
        client.get(
            f"{API}/admin/audit-logs", headers=headers, params={"action": "x'; DROP TABLE users;--"}
        ).status_code
        == 422
    )

    stats = client.get(f"{API}/admin/users/statistics", headers=headers).json()
    assert stats["total_users"] >= 2
    assert {s["key"] for s in stats["by_status"]} == {
        "pending_verification",
        "active",
        "suspended",
        "deactivated",
    }
    assert len(stats["registrations_last_30_days"]) == 31
    assert stats["mfa_enabled"] >= 1


def test_security_policy(client, make_user) -> None:
    admin = make_user("ADMIN", with_mfa=True)
    headers = auth_headers(client, admin)
    assert (
        client.patch(
            f"{API}/admin/security-policy", headers=headers, json={"password_min_length": 4}
        ).status_code
        == 422
    )
    policy = client.patch(
        f"{API}/admin/security-policy", headers=headers, json={"password_min_length": 16}
    ).json()
    assert policy["password_min_length"] == 16
    register = client.post(
        f"{API}/auth/register",
        json={
            "email": "court@exemple.mg",
            "first_name": "A",
            "last_name": "B",
            "password": "Abcdefgh1234",
            "password_confirm": "Abcdefgh1234",
            "accept_terms": True,
        },
    )
    assert register.status_code == 422
    assert "16" in register.json()["error"]["fields"][0]["message"]


def test_delegated_admin_cannot_escalate(client, make_user, db: Session) -> None:
    """Un administrateur délégué ne peut accorder un pouvoir d'administration qu'il n'a pas."""
    admin = make_user("ADMIN", with_mfa=True)
    headers = auth_headers(client, admin)
    perms = [
        "profile.read",
        "profile.update",
        "security.manage",
        "users.read",
        "roles.read",
        "roles.manage",
        "permissions.manage",
    ]
    delegated = client.post(
        f"{API}/admin/roles",
        headers=headers,
        json={
            "code": "SUPPORT",
            "name": "Support",
            "kind": "ADMIN",
            "mfa_required": True,
            "permission_codes": perms,
        },
    ).json()
    target = client.post(
        f"{API}/admin/roles",
        headers=headers,
        json={
            "code": "LECTEUR",
            "name": "Lecteur",
            "kind": "ENGINEER",
            "permission_codes": ["profile.read"],
        },
    ).json()
    support = make_user("SUPPORT", with_mfa=True)
    support_headers = auth_headers(client, support)

    escalate = client.put(
        f"{API}/admin/roles/{target['id']}/permissions",
        headers=support_headers,
        json={"permission_codes": ["profile.read", "audit.read"]},
    )
    assert (
        escalate.status_code == 403 and escalate.json()["error"]["code"] == "privilege_escalation"
    )
    # Auto-attribution impossible : son propre rôle n'est pas modifiable.
    own = client.put(
        f"{API}/admin/roles/{delegated['id']}/permissions",
        headers=support_headers,
        json={"permission_codes": [*perms, "audit.read"]},
    )
    assert own.status_code == 403 and own.json()["error"]["code"] == "self_role_edit"
    # Permission métier : autorisée.
    assert (
        client.put(
            f"{API}/admin/roles/{target['id']}/permissions",
            headers=support_headers,
            json={"permission_codes": ["profile.read", "tasks.update"]},
        ).status_code
        == 200
    )
    # Pas d'accès aux routes non accordées.
    assert client.get(f"{API}/admin/audit-logs", headers=support_headers).status_code == 403
