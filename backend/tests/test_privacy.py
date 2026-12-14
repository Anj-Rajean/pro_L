"""Données personnelles : export complet sans secret, suppression du compte par anonymisation."""

from __future__ import annotations

import json
from typing import Any

from fastapi.testclient import TestClient
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.audit.models import AuditLog
from app.auth.models import KnownDevice, LoginAttempt, UserSession
from app.core import clock
from app.estimation.models import Simulation
from app.mfa.models import UserMfa
from app.notifications.email import MemoryEmailSender
from app.users.models import User
from tests.factories import AI_PARAMETERS, API, PASSWORD, auth_headers, login
from tests.test_workflow import Actors, accepted_project, actors, ok, submit

__all__ = ["actors"]  # fixture réutilisée

SIMULATION = {
    "ai_parameters": AI_PARAMETERS,
    "label": "Ma maison",
    "surface": 100,
    "levels": 1,
    "rooms": 5,
    "construction_type": "maconnerie_briques",
    "roof_type": "tole",
    "finish_level": "standard",
    "region": "Analamanga",
}


def count(db: Session, model: Any, *where: Any) -> int:
    return db.scalar(select(func.count()).select_from(model).where(*where)) or 0


class TestExport:
    def test_export_contains_personal_data_without_secrets(
        self, client: TestClient, actors: Actors
    ) -> None:
        submit(client, actors)
        response = client.get(f"{API}/users/me/export", headers=actors.client)
        assert response.status_code == 200, response.text
        assert response.headers["cache-control"] == "no-store"
        assert response.headers["content-disposition"].startswith(
            'attachment; filename="iolty-mes-donnees-'
        )
        data = response.json()
        assert data["format"] == "iolty-export" and data["version"] == 1
        assert data["account"]["email"] == actors.client_account.email
        assert data["account"]["role"]["code"] == "CLIENT"
        assert data["account"]["has_password"] is True
        assert len(data["construction_requests"]) == 1
        assert data["login_history"] and data["sessions"]
        # Aucun secret, sous aucune clé, à aucun niveau.
        text = json.dumps(data)
        for forbidden_key in ("password_hash", "token_hash", "secret_encrypted", "code_hash"):
            assert forbidden_key not in text
        assert "$argon2" not in text

    def test_export_excludes_draft_quotes_and_is_rate_limited(
        self, client: TestClient, actors: Actors
    ) -> None:
        project = accepted_project(client, actors)
        data = ok(client.get(f"{API}/users/me/export", headers=actors.client))
        assert [q["status"] for q in data["quotes"]] == ["accepte"]
        assert data["quotes"][0]["lines"]
        assert [p["id"] for p in data["projects"]] == [project["id"]]
        # L'ingénieur n'exporte que ses propres données, pas celles du client.
        eng = ok(client.get(f"{API}/users/me/export", headers=actors.engineer))
        assert eng["construction_requests"] == [] and eng["projects"] == []
        # 5 exports par heure : celui du début, puis 4 autres.
        for _ in range(4):
            ok(client.get(f"{API}/users/me/export", headers=actors.client))
        assert client.get(f"{API}/users/me/export", headers=actors.client).status_code == 429

    def test_export_requires_authentication(self, client: TestClient) -> None:
        assert client.get(f"{API}/users/me/export").status_code == 401


class TestSelfDeletion:
    def test_delete_account_anonymizes_and_keeps_business_data(
        self,
        client: TestClient,
        actors: Actors,
        db: Session,
        outbox: MemoryEmailSender,
    ) -> None:
        project = accepted_project(client, actors)
        account = actors.client_account
        user_id = account.user.id
        former_email = account.email
        ok(client.post(f"{API}/simulations", json=SIMULATION, headers=actors.client), 201)

        # Un projet non clôturé bloque la suppression.
        body = {"password": PASSWORD, "confirmation": "SUPPRIMER"}
        blocked = client.post(f"{API}/users/me/delete", json=body, headers=actors.client)
        assert blocked.status_code == 409 and blocked.json()["error"]["code"] == "account_in_use"
        assert "projet(s) non clôturé(s)" in blocked.json()["error"]["message"]

        # Clôture simulée du projet (le parcours complet est testé dans test_workflow).
        from app.projects.models import Project

        closed = db.get(Project, project["id"])
        assert closed is not None
        closed.reception_validated_at = closed.closed_at = clock.utcnow()
        closed.status = "cloture"
        db.commit()

        wrong = {"password": PASSWORD, "confirmation": "oui"}
        response = client.post(f"{API}/users/me/delete", json=wrong, headers=actors.client)
        assert response.json()["error"]["code"] == "confirmation_required"
        bad_password = {"password": "Mauvais2026!", "confirmation": "supprimer"}
        response = client.post(f"{API}/users/me/delete", json=bad_password, headers=actors.client)
        assert response.status_code == 422

        outbox.outbox.clear()
        response = client.post(f"{API}/users/me/delete", json=body, headers=actors.client)
        assert response.status_code == 204, response.text
        assert "iolty_refresh=" in response.headers.get("set-cookie", "")

        db.expire_all()
        user = db.get(User, user_id)
        assert user is not None
        assert user.anonymized_at is not None and user.status == "deactivated"
        assert user.email == f"anonyme-{user_id.hex}@anonyme.invalid"
        assert (user.first_name, user.last_name, user.phone) == ("Utilisateur", "supprimé", None)
        assert user.password_hash.startswith("!")
        assert count(db, UserSession, UserSession.user_id == user_id) == 0
        assert count(db, KnownDevice, KnownDevice.user_id == user_id) == 0
        assert count(db, LoginAttempt, LoginAttempt.email == former_email) == 0
        assert count(db, Simulation, Simulation.user_id == user_id) == 0
        assert (
            count(db, AuditLog, AuditLog.actor_id == user_id, AuditLog.ip_address.is_not(None)) == 0
        )
        # Les données métier restent, sans le nom de la personne.
        seen = ok(client.get(f"{API}/projects/{project['id']}", headers=actors.engineer))
        person = seen["client"]
        assert (person["first_name"], person["last_name"], person["phone"]) == (
            "Utilisateur",
            "supprimé",
            None,
        )
        assert person["email"].endswith("@anonyme.invalid")
        # Email de confirmation à l'ancienne adresse.
        assert [m.to for m in outbox.outbox] == [former_email]
        assert "Compte supprimé" in outbox.outbox[0].subject

        # Plus de connexion possible, ni avec l'ancienne adresse ni avec la nouvelle.
        for email in (former_email, user.email):
            response = client.post(f"{API}/auth/login", json={"email": email, "password": PASSWORD})
            assert response.status_code == 401
        # L'adresse redevient libre pour une nouvelle inscription.
        assert db.scalar(select(User).where(User.email == former_email)) is None

    def test_engineer_with_open_work_cannot_delete(
        self, client: TestClient, actors: Actors
    ) -> None:
        submitted = submit(client, actors)
        ok(
            client.post(
                f"{API}/demands/{submitted['id']}/assign",
                json={"engineer_id": str(actors.engineer_account.user.id)},
                headers=actors.admin,
            )
        )
        body = {"password": PASSWORD, "confirmation": "SUPPRIMER"}
        response = client.post(f"{API}/users/me/delete", json=body, headers=actors.engineer)
        assert response.status_code == 409
        assert "demande(s) de construction en cours" in response.json()["error"]["message"]

    def test_last_admin_cannot_delete_themselves(
        self, client: TestClient, make_user: Any, db: Session
    ) -> None:
        # Seul administrateur actif de la base de test.
        db.query(User).filter(User.status == "active").filter(User.role.has(kind="ADMIN")).update(
            {"status": "suspended"}, synchronize_session=False
        )
        admin = make_user("ADMIN", with_mfa=True)
        body = {"password": PASSWORD, "confirmation": "SUPPRIMER"}
        response = client.post(
            f"{API}/users/me/delete", json=body, headers=auth_headers(client, admin)
        )
        assert response.status_code == 409
        assert "dernier administrateur actif" in response.json()["error"]["message"]

    def test_account_without_password_must_set_one(
        self, client: TestClient, make_user: Any, db: Session
    ) -> None:
        account = make_user("CLIENT")
        headers = auth_headers(client, account)
        account.user.password_hash = "!sans-mot-de-passe"
        db.commit()
        body = {"password": PASSWORD, "confirmation": "SUPPRIMER"}
        response = client.post(f"{API}/users/me/delete", json=body, headers=headers)
        assert response.status_code == 400
        assert response.json()["error"]["code"] == "password_required"


class TestAdminAnonymization:
    def test_admin_anonymizes_deactivated_account(
        self, client: TestClient, make_user: Any, db: Session
    ) -> None:
        admin = make_user("ADMIN", with_mfa=True)
        headers = auth_headers(client, admin)
        target = make_user("CLIENT", first_name="Soa")
        login(client, target)
        url = f"{API}/admin/users/{target.user.id}"

        response = client.post(f"{url}/anonymize", json={"password": PASSWORD}, headers=headers)
        assert response.status_code == 409
        assert response.json()["error"]["code"] == "not_deactivated"

        ok(client.post(f"{url}/deactivate", json={"reason": "Départ"}, headers=headers))
        response = client.post(
            f"{url}/anonymize", json={"password": "Mauvais2026!"}, headers=headers
        )
        assert response.status_code == 422
        detail = ok(client.post(f"{url}/anonymize", json={"password": PASSWORD}, headers=headers))
        assert detail["anonymized_at"] is not None
        assert detail["first_name"] == "Utilisateur" and detail["sessions"] == []
        assert detail["email"].endswith("@anonyme.invalid")
        entry = db.scalar(select(AuditLog).where(AuditLog.action == "user.anonymized"))
        assert entry is not None and entry.actor_id == admin.user.id

        # Irréversible : ni réactivation, ni modification, ni changement de rôle.
        response = client.post(f"{url}/activate", headers=headers)
        assert response.status_code == 409
        assert response.json()["error"]["code"] == "account_anonymized"
        response = client.patch(url, json={"first_name": "Soa"}, headers=headers)
        assert response.status_code == 409
        response = client.post(f"{url}/anonymize", json={"password": PASSWORD}, headers=headers)
        assert response.json()["error"]["code"] == "already_anonymized"
        assert count(db, UserMfa, UserMfa.user_id == target.user.id) == 0

    def test_requires_permission(self, client: TestClient, make_user: Any) -> None:
        target = make_user("CLIENT", status="deactivated")
        engineer = auth_headers(client, make_user("ENGINEER", with_mfa=True))
        response = client.post(
            f"{API}/admin/users/{target.user.id}/anonymize",
            json={"password": PASSWORD},
            headers=engineer,
        )
        assert response.status_code == 403
