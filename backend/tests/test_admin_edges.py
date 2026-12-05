"""Administration : cas limites, idempotence et chemins d'erreur."""

from __future__ import annotations

import uuid
from datetime import timedelta

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core import clock
from app.rbac.models import Role
from tests.factories import API, PASSWORD, auth_headers, token_from_outbox


def role_id(db: Session, code: str) -> str:
    return str(db.scalar(select(Role.id).where(Role.code == code)))


def invite(client, headers, db: Session, email: str, role: str = "ENGINEER"):  # type: ignore[no-untyped-def]
    return client.post(
        f"{API}/admin/invitations",
        headers=headers,
        json={
            "email": email,
            "first_name": "Ny",
            "last_name": "Aina",
            "role_id": role_id(db, role),
        },
    )


def test_filter_by_role_and_unknown_user(client, make_user, db: Session) -> None:
    admin = make_user("ADMIN", with_mfa=True)
    engineer = make_user("ENGINEER")
    headers = auth_headers(client, admin)
    found = client.get(
        f"{API}/admin/users", headers=headers, params={"role_id": role_id(db, "ENGINEER")}
    ).json()
    assert {u["id"] for u in found["items"]} == {str(engineer.user.id)}
    missing = client.get(f"{API}/admin/users/{uuid.uuid4()}", headers=headers)
    assert missing.status_code == 404
    assert client.get(f"{API}/admin/users/pas-un-uuid", headers=headers).status_code == 422


def test_update_rejects_empty_names(client, make_user) -> None:
    admin = make_user("ADMIN", with_mfa=True)
    target = make_user()
    headers = auth_headers(client, admin)
    response = client.patch(
        f"{API}/admin/users/{target.user.id}", headers=headers, json={"first_name": None}
    )
    assert response.status_code == 422
    assert response.json()["error"]["fields"][0]["field"] == "first_name"


def test_status_transitions_are_idempotent_and_guarded(client, make_user, db: Session) -> None:
    admin = make_user("ADMIN", with_mfa=True)
    suspended = make_user(status="suspended")
    deactivated = make_user(status="deactivated")
    pending = make_user(status="pending_verification")
    active = make_user()
    headers = auth_headers(client, admin)
    reason = {"reason": "Contrôle de routine"}

    # Suspendre un compte déjà suspendu : sans effet ; un compte désactivé : refusé.
    again = client.post(
        f"{API}/admin/users/{suspended.user.id}/suspend", headers=headers, json=reason
    )
    assert again.status_code == 200 and again.json()["status"] == "suspended"
    refused = client.post(
        f"{API}/admin/users/{deactivated.user.id}/suspend", headers=headers, json=reason
    )
    assert refused.status_code == 400

    # Activer un compte actif : sans effet ; un compte non vérifié : vérifié d'office.
    same = client.post(f"{API}/admin/users/{active.user.id}/activate", headers=headers)
    assert same.status_code == 200 and same.json()["status"] == "active"
    verified = client.post(f"{API}/admin/users/{pending.user.id}/activate", headers=headers).json()
    assert verified["status"] == "active" and verified["email_verified"] is True

    # Désactiver deux fois : idempotent.
    for _ in range(2):
        gone = client.post(
            f"{API}/admin/users/{deactivated.user.id}/deactivate", headers=headers, json=reason
        )
        assert gone.status_code == 200 and gone.json()["status"] == "deactivated"

    # Motif trop court : refusé avant tout traitement.
    short = client.post(
        f"{API}/admin/users/{active.user.id}/suspend", headers=headers, json={"reason": "  a "}
    )
    assert short.status_code == 422


def test_change_role_edge_cases(client, make_user) -> None:
    admin = make_user("ADMIN", with_mfa=True)
    target = make_user()
    headers = auth_headers(client, admin)
    unknown = client.put(
        f"{API}/admin/users/{target.user.id}/role",
        headers=headers,
        json={"role_id": str(uuid.uuid4()), "password": PASSWORD},
    )
    assert unknown.status_code == 422
    same = client.put(
        f"{API}/admin/users/{target.user.id}/role",
        headers=headers,
        json={"role_id": str(target.user.role_id), "password": PASSWORD},
    )
    assert same.status_code == 200 and same.json()["role"]["code"] == "CLIENT"
    wrong_password = client.put(
        f"{API}/admin/users/{target.user.id}/role",
        headers=headers,
        json={"role_id": str(target.user.role_id), "password": "Mauvais-2026-xx"},
    )
    assert wrong_password.status_code == 422
    assert wrong_password.json()["error"]["fields"][0]["field"] == "password"


def test_session_and_mfa_errors(client, make_user) -> None:
    admin = make_user("ADMIN", with_mfa=True)
    target = make_user()
    headers = auth_headers(client, admin)
    assert (
        client.delete(
            f"{API}/admin/users/{target.user.id}/sessions/{uuid.uuid4()}", headers=headers
        ).status_code
        == 404
    )
    no_mfa = client.post(
        f"{API}/admin/users/{target.user.id}/mfa-recovery",
        headers=headers,
        json={"reason": "Téléphone perdu", "password": PASSWORD},
    )
    assert no_mfa.status_code == 400
    assert no_mfa.json()["error"]["code"] == "mfa_not_enabled"


def test_invitation_statuses_filters_and_resend(client, make_user, outbox, db: Session) -> None:
    admin = make_user("ADMIN", with_mfa=True)
    headers = auth_headers(client, admin)
    pending = invite(client, headers, db, "pending@exemple.mg").json()
    revoked = invite(client, headers, db, "revoked@exemple.mg").json()
    client.post(f"{API}/admin/invitations/{revoked['id']}/revoke", headers=headers)
    expired = invite(client, headers, db, "expired@exemple.mg").json()
    accepted = invite(client, headers, db, "accepted@exemple.mg").json()
    token = token_from_outbox(outbox, "/invitation")
    response = client.post(
        f"{API}/auth/invitations/accept",
        json={
            "token": token,
            "first_name": "Ny",
            "last_name": "Aina",
            "password": "Construire-2026",
            "password_confirm": "Construire-2026",
            "accept_terms": True,
        },
    )
    assert response.status_code == 201

    # Expiration simulée en base (décaler l'horloge invaliderait aussi le JWT de l'admin).
    from app.invitations.models import UserInvitation

    for inv_id in (pending["id"], expired["id"]):
        invitation = db.get(UserInvitation, uuid.UUID(inv_id))
        assert invitation is not None
        invitation.expires_at = clock.utcnow() - timedelta(minutes=1)
    db.flush()
    # Renvoyer une invitation expirée lui redonne 72 h : elle repasse « en attente ».
    resent = client.post(f"{API}/admin/invitations/{pending['id']}/resend", headers=headers)
    assert resent.status_code == 200 and resent.json()["status"] == "pending"
    assert token_from_outbox(outbox, "/invitation") != token

    def emails(status: str) -> set[str]:
        page = client.get(f"{API}/admin/invitations", headers=headers, params={"status": status})
        return {i["email"] for i in page.json()["items"]}

    # Le renvoi remplace l'invitation : l'ancienne est révoquée, une nouvelle est en attente.
    assert emails("pending") == {"pending@exemple.mg"}
    assert emails("expired") == {"expired@exemple.mg"}
    assert emails("revoked") == {"revoked@exemple.mg", "pending@exemple.mg"}
    assert emails("accepted") == {"accepted@exemple.mg"}
    assert client.get(f"{API}/admin/invitations", headers=headers).json()["total"] == 5

    # Une invitation acceptée ne peut être ni renvoyée ni révoquée ; révoquer deux fois est sans effet.
    for action in ("resend", "revoke"):
        response = client.post(
            f"{API}/admin/invitations/{accepted['id']}/{action}", headers=headers
        )
        assert response.status_code == 400
        assert response.json()["error"]["code"] == "invitation_accepted"
    again = client.post(f"{API}/admin/invitations/{revoked['id']}/revoke", headers=headers)
    assert again.status_code == 204
    for action in ("resend", "revoke"):
        missing = client.post(f"{API}/admin/invitations/{uuid.uuid4()}/{action}", headers=headers)
        assert missing.status_code == 404


def test_invitation_role_checks(client, make_user, db: Session) -> None:
    admin = make_user("ADMIN", with_mfa=True)
    headers = auth_headers(client, admin)
    unknown = client.post(
        f"{API}/admin/invitations",
        headers=headers,
        json={
            "email": "x@exemple.mg",
            "first_name": "Ny",
            "last_name": "Aina",
            "role_id": str(uuid.uuid4()),
        },
    )
    assert unknown.status_code == 422
    client_role = invite(client, headers, db, "c@exemple.mg", role="CLIENT")
    assert client_role.status_code == 422


def test_roles_edge_cases(client, make_user, db: Session) -> None:
    admin = make_user("ADMIN", with_mfa=True)
    headers = auth_headers(client, admin)
    created = client.post(
        f"{API}/admin/roles",
        headers=headers,
        json={"code": "CHEF_CHANTIER", "name": "Chef de chantier", "kind": "ENGINEER"},
    )
    assert created.status_code == 201
    duplicate_name = client.post(
        f"{API}/admin/roles",
        headers=headers,
        json={"code": "CHEF_2", "name": "chef de chantier", "kind": "ENGINEER"},
    )
    assert duplicate_name.status_code == 409
    blank = client.post(
        f"{API}/admin/roles",
        headers=headers,
        json={"code": "VIDE", "name": "   ", "kind": "ENGINEER"},
    )
    assert blank.status_code == 422
    rename_blank = client.patch(
        f"{API}/admin/roles/{created.json()['id']}", headers=headers, json={"name": "  x "}
    )
    assert rename_blank.status_code == 422

    # Les permissions vitales du rôle Administrateur ne peuvent pas être retirées.
    admin_role = client.get(f"{API}/admin/roles", headers=headers).json()
    admin_entry = next(r for r in admin_role if r["code"] == "ADMIN")
    stripped = [p for p in admin_entry["permissions"] if p != "roles.manage"]
    locked = client.put(
        f"{API}/admin/roles/{admin_entry['id']}/permissions",
        headers=headers,
        json={"permission_codes": stripped},
    )
    # L'administrateur modifie son propre rôle : refus explicite, avant toute autre règle.
    assert locked.status_code == 403

    # Rôle encore visé par une invitation ouverte : suppression refusée.
    custom_id = created.json()["id"]
    client.post(
        f"{API}/admin/invitations",
        headers=headers,
        json={
            "email": "chef@exemple.mg",
            "first_name": "Ny",
            "last_name": "Aina",
            "role_id": custom_id,
        },
    )
    in_use = client.delete(f"{API}/admin/roles/{custom_id}", headers=headers)
    assert in_use.status_code == 409


def test_locked_admin_permissions_for_another_admin(client, make_user, db: Session) -> None:
    """Un administrateur délégué (autre rôle) ne peut pas vider le rôle ADMIN de ses permissions vitales."""
    admin = make_user("ADMIN", with_mfa=True)
    headers = auth_headers(client, admin)
    # Rôle d'administration personnalisé disposant de toutes les permissions d'administration.
    all_admin = next(
        r for r in client.get(f"{API}/admin/roles", headers=headers).json() if r["code"] == "ADMIN"
    )
    custom = client.post(
        f"{API}/admin/roles",
        headers=headers,
        json={
            "code": "ADMIN_BIS",
            "name": "Administrateur délégué",
            "kind": "ADMIN",
            "permission_codes": all_admin["permissions"],
        },
    ).json()
    delegate = make_user("ADMIN", with_mfa=True)
    delegate.user.role_id = uuid.UUID(custom["id"])
    db.flush()
    db.expire(delegate.user)
    delegate_headers = auth_headers(client, delegate)
    stripped = [p for p in all_admin["permissions"] if p != "users.read"]
    response = client.put(
        f"{API}/admin/roles/{all_admin['id']}/permissions",
        headers=delegate_headers,
        json={"permission_codes": stripped},
    )
    assert response.status_code == 403
    assert response.json()["error"]["code"] == "locked_permission"


def test_audit_filters(client, make_user) -> None:
    admin = make_user("ADMIN", with_mfa=True)
    target = make_user()
    headers = auth_headers(client, admin)
    client.post(
        f"{API}/admin/users/{target.user.id}/suspend", headers=headers, json={"reason": "Contrôle"}
    )
    now = clock.utcnow()
    params = {
        "actor_id": str(admin.user.id),
        "target_id": str(target.user.id),
        "since": (now - timedelta(minutes=5)).isoformat(),
        "until": (now + timedelta(minutes=5)).isoformat(),
    }
    logs = client.get(f"{API}/admin/audit-logs", headers=headers, params=params).json()
    assert [entry["action"] for entry in logs["items"]] == ["admin.user_suspended"]
    later = {**params, "since": (now + timedelta(hours=1)).isoformat(), "until": ""}
    later.pop("until")
    assert client.get(f"{API}/admin/audit-logs", headers=headers, params=later).json()["total"] == 0
