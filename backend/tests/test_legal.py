"""Documents juridiques : versions, publication, acceptations, restrictions et consentements."""

from __future__ import annotations

import hashlib
import re
import threading
import uuid
from collections.abc import Iterator
from datetime import timedelta
from typing import Any

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import select, text
from sqlalchemy.engine import Engine
from sqlalchemy.exc import DBAPIError
from sqlalchemy.orm import Session

from app.audit.models import AuditLog
from app.core import clock
from app.core.config import get_settings
from app.core.errors import AppError
from app.core.request_meta import ClientInfo
from app.estimation.models import ReferenceProject
from app.legal import markdown, service
from app.legal.models import (
    LegalDocument,
    LegalDocumentVersion,
    UserLegalAcceptance,
    UserPrivacyPreference,
)
from app.legal.schemas import PublishIn
from app.notifications.email import MemoryEmailSender
from app.seed import seed
from app.users.models import User
from tests.factories import API, PASSWORD, auth_headers, token_from_outbox
from tests.test_qa_regressions import jwt_follows_clock
from tests.test_quote_pdf import compact, shown_strings
from tests.test_simulation import _reference_rows
from tests.test_workflow import (
    DEMAND,
    Actors,
    accepted_project,
    actors,
    err,
    ok,
)

__all__ = ["actors", "jwt_follows_clock"]  # fixtures réutilisées

ADMIN = f"{API}/admin/legal"
ME = f"{API}/users/me"
REGISTER = {
    "email": "nouveau@exemple.mg",
    "first_name": "Fara",
    "last_name": "Rabe",
    "password": "Maison-Solide-2026",
    "password_confirm": "Maison-Solide-2026",
}


class Desk:
    """Raccourcis d'un administrateur sur les documents."""

    def __init__(self, http: TestClient, headers: dict[str, str]) -> None:
        self.http, self.headers = http, headers

    def document(self, code: str = "terms") -> dict[str, Any]:
        docs = ok(self.http.get(f"{ADMIN}/documents", headers=self.headers))
        return next(d for d in docs if d["code"] == code)

    def draft(self, version: str, code: str = "terms", **fields: Any) -> dict[str, Any]:
        body = {"version": version, "content": f"## Article 1\n\nTexte {version}.", **fields}
        url = f"{ADMIN}/documents/{self.document(code)['id']}/versions"
        return ok(self.http.post(url, json=body, headers=self.headers), 201)

    def try_publish(self, version: dict[str, Any], **overrides: Any) -> Any:
        body = {
            "legal_review_confirmed": True,
            "content_hash": version["content_hash"],
            **overrides,
        }
        return self.http.post(
            f"{ADMIN}/versions/{version['id']}/publish", json=body, headers=self.headers
        )

    def publish(self, version: str, code: str = "terms", **fields: Any) -> dict[str, Any]:
        return ok(self.try_publish(self.draft(version, code, **fields)))


@pytest.fixture
def desk(client: TestClient, make_user: Any) -> Desk:
    return Desk(client, auth_headers(client, make_user("ADMIN", with_mfa=True)))


class TestSeedAndReading:
    def test_seeded_as_drafts_only(self, client: TestClient, db: Session) -> None:
        versions = db.scalars(select(LegalDocumentVersion)).all()
        assert {v.document.code for v in versions} == {"terms", "privacy", "notice", "licenses"}
        assert {(v.version, v.status) for v in versions} == {("1.0", "DRAFT")}
        terms = next(v for v in versions if v.document.code == "terms")
        numbers = re.findall(r"^## Article (\d+) — ", terms.content, re.M)
        assert numbers == [str(n) for n in range(1, 25)]
        assert terms.content_hash == hashlib.sha256(terms.content.encode()).hexdigest()
        # Un document public sans version publiée se signale, sans révéler le brouillon.
        assert {d["current_version"] for d in ok(client.get(f"{API}/legal/documents"))} == {None}
        for path in ("current", "versions/1.0", "pdf"):
            err(client.get(f"{API}/legal/documents/terms/{path}"), 404, "not_found")
        assert ok(client.get(f"{API}/legal/documents/terms/versions")) == []

    def test_seed_never_rewrites(self, db: Session) -> None:
        draft = db.scalar(
            select(LegalDocumentVersion).join(LegalDocument).where(LegalDocument.code == "terms")
        )
        assert draft is not None
        draft.content = "Texte corrigé"
        db.commit()
        seed(db)
        db.refresh(draft)
        assert draft.content == "Texte corrigé"
        assert len(db.scalars(select(LegalDocumentVersion)).all()) == 4

    def test_public_reading_and_pdf(
        self, client: TestClient, published_terms: LegalDocumentVersion
    ) -> None:
        body = ok(client.get(f"{API}/legal/documents/terms/current"))
        assert body["version"] == "1.0" and body["is_current"] and body["status"] == "PUBLISHED"
        response = client.get(f"{API}/legal/documents/terms/pdf")
        assert response.headers["content-type"] == "application/pdf"
        assert "iolty-terms-1.0.pdf" in response.headers["content-disposition"]
        shown = compact(shown_strings(response.content))
        for n in range(1, 25):
            assert f"Article{n}—" in shown
        assert "anjc3257@gmail.com" in shown and published_terms.content_hash in shown
        err(client.get(f"{API}/legal/documents/inconnu/current"), 404, "not_found")
        assert client.get(f"{API}/legal/documents/terms/versions/a").status_code == 422


class TestLifecycle:
    def test_draft_publish_new_version(self, client: TestClient, desk: Desk, db: Session) -> None:
        first = desk.draft("2.0")
        assert first["status"] == "DRAFT" and first["created_by_name"] == "Rado Rakoto"
        url = f"{ADMIN}/versions/{first['id']}"
        edited = ok(client.patch(url, json={"content": "## A\n\nCorrigé"}, headers=desk.headers))
        assert edited["content_hash"] == hashlib.sha256(b"## A\n\nCorrig\xc3\xa9").hexdigest()
        # Empreinte relue avant la correction : publication refusée.
        err(desk.try_publish(first), 409, "content_changed")
        err(desk.try_publish(edited, legal_review_confirmed=False), 400, "review_required")
        published = ok(desk.try_publish(edited))
        assert published["status"] == "PUBLISHED" and published["effective_at"]
        # RG05 : figée, dans l'API comme dans la base.
        err(
            client.patch(url, json={"content": "x"}, headers=desk.headers), 409, "version_immutable"
        )
        err(desk.try_publish(edited), 409, "already_published")
        for sql in (
            "UPDATE legal_document_versions SET content = 'x' WHERE id = :id",
            "UPDATE legal_document_versions SET status = 'DRAFT' WHERE id = :id",
            "DELETE FROM legal_document_versions WHERE id = :id",
        ):
            with pytest.raises(DBAPIError, match="publiée"), db.begin_nested():
                db.execute(text(sql), {"id": first["id"]})

        desk.publish("2.1", change_summary="Précisions.")
        rows = ok(client.get(f"{API}/legal/documents/terms/versions"))
        assert [(r["version"], r["status"]) for r in rows] == [
            ("2.1", "PUBLISHED"),
            ("2.0", "ARCHIVED"),
        ]
        old = ok(client.get(f"{API}/legal/documents/terms/versions/2.0"))  # RG06
        assert old["content"] == "## A\n\nCorrigé" and old["is_current"] is False
        actions = set(db.scalars(select(AuditLog.action)))
        assert {
            "legal.version_created",
            "legal.version_updated",
            "legal.version_published",
        } <= actions

    def test_scheduled_publication_applies_by_itself(self, client: TestClient, desk: Desk) -> None:
        desk.publish("2.0")
        later = (clock.utcnow() + timedelta(days=3)).isoformat()
        assert desk.publish("3.0", effective_at=later)["status"] == "SCHEDULED"
        current = f"{API}/legal/documents/terms/current"
        assert ok(client.get(current))["version"] == "2.0"
        assert ok(client.get(f"{API}/legal/documents/terms/versions/3.0"))["status"] == "SCHEDULED"
        clock.shift(timedelta(days=3, minutes=1))
        assert ok(client.get(current))["version"] == "3.0"
        rows = ok(client.get(f"{API}/legal/documents/terms/versions"))
        assert [r["status"] for r in rows] == ["PUBLISHED", "ARCHIVED"]

    def test_archive(self, client: TestClient, desk: Desk) -> None:
        def archive(version: dict[str, Any]) -> Any:
            return client.post(f"{ADMIN}/versions/{version['id']}/archive", headers=desk.headers)

        current = desk.publish("2.0")
        err(archive(current), 409, "version_in_force")
        draft = desk.draft("2.1")
        assert ok(archive(draft))["status"] == "ARCHIVED"
        err(archive(draft), 409, "already_archived")
        later = (clock.utcnow() + timedelta(days=3)).isoformat()
        scheduled = desk.publish("3.0", effective_at=later)
        assert ok(archive(scheduled))["status"] == "ARCHIVED"
        # Jamais entrées en vigueur : ni publiques ni appliquées ensuite.
        assert [r["version"] for r in ok(client.get(f"{API}/legal/documents/terms/versions"))] == [
            "2.0"
        ]
        clock.shift(timedelta(days=4))
        assert ok(client.get(f"{API}/legal/documents/terms/current"))["version"] == "2.0"

    def test_publication_refusals(self, client: TestClient, desk: Desk) -> None:
        privacy = desk.document("privacy")["versions"][0]
        err(desk.try_publish(privacy), 409, "document_incomplete")  # RG17
        desk.publish("2.0")
        err(desk.try_publish(desk.draft("1.9")), 409, "version_too_low")
        later = (clock.utcnow() + timedelta(days=3)).isoformat()
        desk.publish("3.0", effective_at=later)
        err(desk.try_publish(desk.draft("3.1", effective_at=later)), 409, "date_taken")
        url = f"{ADMIN}/documents/{desk.document()['id']}/versions"
        body = {"version": "2.0", "content": "x"}
        err(client.post(url, json=body, headers=desk.headers), 409, "version_exists")
        past = desk.publish("2.5", effective_at="2020-01-01T00:00:00Z")
        assert past["effective_at"] > "2026"  # pas d'effet rétroactif

    def test_create_document(self, client: TestClient, desk: Desk) -> None:
        body = {"code": "terms-pro", "title": "CGU pro", "document_type": "TERMS_OF_SERVICE"}
        created = ok(client.post(f"{ADMIN}/documents", json=body, headers=desk.headers), 201)
        assert created["versions"] == []
        err(client.post(f"{ADMIN}/documents", json=body, headers=desk.headers), 409, "code_taken")
        bad = {**body, "code": "Autre Code"}
        assert client.post(f"{ADMIN}/documents", json=bad, headers=desk.headers).status_code == 422

    @pytest.mark.parametrize(
        "content",
        [
            "<script>alert(1)</script>",
            "Texte <img src=x onerror=alert(1)>",
            "< /p>",
            "<!-- caché -->",
            "[clic](javascript:alert(1))",
            "[clic](JaVaScRiPt:alert)",
            "[clic](data:text/html;base64,AAAA)",
            "[clic](//pirate.example)",
            "[clic](http://exemple.mg)",
        ],
    )
    def test_no_active_content(self, client: TestClient, desk: Desk, content: str) -> None:
        url = f"{ADMIN}/documents/{desk.document()['id']}/versions"
        for field in ("content", "change_summary"):
            body = {"version": "9.0", "content": "ok", field: content}
            assert client.post(url, json=body, headers=desk.headers).status_code == 422

    def test_mass_assignment(self, client: TestClient, desk: Desk) -> None:
        url = f"{ADMIN}/documents/{desk.document()['id']}/versions"
        for extra in ({"status": "PUBLISHED"}, {"content_hash": "0" * 64}, {"created_by": "x"}):
            body = {"version": "9.0", "content": "ok", **extra}
            assert client.post(url, json=body, headers=desk.headers).status_code == 422
        draft = desk.draft("9.0")
        patch = client.patch(
            f"{ADMIN}/versions/{draft['id']}", json={"status": "PUBLISHED"}, headers=desk.headers
        )
        assert patch.status_code == 422

    def test_unauthorized_users(
        self, client: TestClient, make_user: Any, desk: Desk, db: Session
    ) -> None:
        draft = desk.draft("2.0")
        for role in ("CLIENT", "ENGINEER"):
            headers = auth_headers(client, make_user(role, with_mfa=role == "ENGINEER"))
            other = Desk(client, headers)
            assert other.try_publish(draft).status_code == 403
            url = f"{ADMIN}/versions/{draft['id']}"
            assert client.patch(url, json={"content": "x"}, headers=headers).status_code == 403
            assert client.get(f"{ADMIN}/statistics", headers=headers).status_code == 403
        assert client.patch(url, json={"content": "x"}).status_code == 401
        version = db.get(LegalDocumentVersion, uuid.UUID(draft["id"]))
        assert version is not None and version.status == "DRAFT"
        assert version.content == draft["content"]


class TestRegistration:
    def test_without_published_terms(self, client: TestClient, db: Session) -> None:
        assert client.post(f"{API}/auth/register", json=REGISTER).status_code == 202
        user = db.scalar(select(User).where(User.email == REGISTER["email"]))
        assert user is not None and user.terms_accepted_at is None

    def test_exact_version_required(
        self, client: TestClient, desk: Desk, db: Session, monkeypatch: pytest.MonkeyPatch
    ) -> None:
        # Plus d'essais que la limite par adresse IP (testée dans test_security.py).
        monkeypatch.setattr(get_settings(), "rate_limit_enabled", False)
        old = desk.publish("2.0", requires_acceptance=True)
        new = desk.publish("3.0", requires_acceptance=True)
        draft = desk.draft("4.0")

        def register(**terms: Any) -> Any:
            return client.post(f"{API}/auth/register", json={**REGISTER, **terms})

        err(register(), 422, "validation_error")
        err(register(accept_terms=True), 422, "validation_error")
        err(register(accept_terms=False, terms_version_id=new["id"]), 422, "validation_error")
        for version_id in (old["id"], draft["id"], str(uuid.uuid4())):
            response = register(accept_terms=True, terms_version_id=version_id)
            err(response, 409, "terms_outdated")
        assert db.scalar(select(User).where(User.email == REGISTER["email"])) is None
        assert register(accept_terms=True, terms_version_id=new["id"]).status_code == 202
        row = db.scalar(
            select(UserLegalAcceptance).join(User).where(User.email == REGISTER["email"])
        )
        assert row is not None and str(row.document_version_id) == new["id"]
        assert row.acceptance_source == "REGISTRATION"
        assert row.content_hash == new["content_hash"]
        assert abs((clock.utcnow() - row.accepted_at).total_seconds()) < 60
        # Aucun accord facultatif n'est déduit de l'inscription (RG08).
        assert db.scalar(select(UserPrivacyPreference.id)) is None

    def test_existing_email_gets_the_same_refusal(
        self, client: TestClient, make_user: Any, published_terms: LegalDocumentVersion
    ) -> None:
        """Le contrôle précède la recherche du compte : pas d'énumération des adresses."""
        known = make_user().email
        for email in (known, "inconnu@exemple.mg"):
            response = client.post(f"{API}/auth/register", json={**REGISTER, "email": email})
            err(response, 422, "validation_error")

    def test_invitation(
        self, client: TestClient, desk: Desk, outbox: MemoryEmailSender, db: Session
    ) -> None:
        version = desk.publish("2.0", requires_acceptance=True)
        roles = ok(client.get(f"{API}/admin/roles", headers=desk.headers))
        invitation = {
            "email": "ingenieur@exemple.mg",
            "first_name": "Tojo",
            "last_name": "Rabe",
            "role_id": next(r["id"] for r in roles if r["code"] == "ENGINEER"),
        }
        # L'administrateur doit lui-même accepter avant d'inviter.
        sent = client.post(f"{API}/admin/invitations", json=invitation, headers=desk.headers)
        err(sent, 403, "terms_acceptance_required")
        body = {"version_id": version["id"]}
        ok(client.post(f"{ME}/legal/acceptances", json=body, headers=desk.headers))
        ok(client.post(f"{API}/admin/invitations", json=invitation, headers=desk.headers), 201)
        accept = {
            "token": token_from_outbox(outbox, "/invitation"),
            "first_name": "Tojo",
            "last_name": "Rabe",
            "password": PASSWORD,
            "password_confirm": PASSWORD,
        }
        url = f"{API}/auth/invitations/accept"
        err(client.post(url, json=accept), 422, "validation_error")
        accept |= {"accept_terms": True, "terms_version_id": version["id"]}
        assert client.post(url, json=accept).status_code == 201
        assert db.scalar(
            select(UserLegalAcceptance.id).join(User).where(User.email == "ingenieur@exemple.mg")
        )


class TestAcceptance:
    def test_update_flow(
        self,
        client: TestClient,
        actors: Actors,
        db: Session,
        outbox: MemoryEmailSender,
    ) -> None:
        desk = Desk(client, actors.admin)
        status = f"{ME}/legal/status"
        acceptances = f"{ME}/legal/acceptances"
        assert ok(client.get(status, headers=actors.client))["up_to_date"] is True
        first = desk.publish("1.1", requires_acceptance=True)
        waiting = ok(client.get(status, headers=actors.client))["pending"]
        assert [(p["version_id"], p["first_acceptance"]) for p in waiting] == [(first["id"], True)]
        one = ok(client.post(acceptances, json={"version_id": first["id"]}, headers=actors.client))
        again = ok(  # RG15
            client.post(
                acceptances,
                json={"version_id": first["id"], "source": "SETTINGS"},
                headers=actors.client,
            )
        )
        assert again == one
        assert (
            len(db.scalars(select(AuditLog).where(AuditLog.action == "legal.accepted")).all()) == 1
        )

        # Correction mineure : l'acceptation reste valable.
        desk.publish("1.2")
        assert ok(client.get(status, headers=actors.client))["up_to_date"] is True

        outbox.outbox.clear()
        new = desk.publish("2.0", requires_acceptance=True, change_summary="Nouvel article 25.")
        mails = [m for m in outbox.outbox if m.to == actors.client_account.email]
        assert len(mails) == 1 and "Nouvel article 25." in mails[0].text
        waiting = ok(client.get(status, headers=actors.client))["pending"]
        assert waiting[0]["change_summary"] == "Nouvel article 25."
        assert waiting[0]["first_acceptance"] is False

        # RG18 : lecture, droits et sécurité restent ouverts ; les actions métier sont refusées.
        err(
            client.post(f"{API}/demands", json=DEMAND, headers=actors.client),
            403,
            "terms_acceptance_required",
        )
        for path in ("/demands", "/projects", "/users/me/export", "/users/me/legal/acceptances"):
            assert client.get(f"{API}{path}", headers=actors.client).status_code == 200, path
        renamed = client.patch(f"{ME}", json={"first_name": "Voahangy"}, headers=actors.client)
        assert renamed.status_code == 200, renamed.text

        # Version dépassée refusée, puis acceptation de la version en vigueur.
        old = client.post(acceptances, json={"version_id": first["id"]}, headers=actors.client)
        err(old, 409, "version_not_current")
        ok(client.post(acceptances, json={"version_id": new["id"]}, headers=actors.client))
        ok(client.post(f"{API}/demands", json=DEMAND, headers=actors.client), 201)
        history = ok(client.get(acceptances, headers=actors.client))
        assert [h["version"] for h in history] == ["2.0", "1.1"]

    def test_minor_version_does_not_hide_a_pending_requirement(
        self,
        client: TestClient,
        actors: Actors,
    ) -> None:
        desk = Desk(client, actors.admin)
        desk.publish("2.0", requires_acceptance=True)
        minor = desk.publish("2.1")
        waiting = ok(client.get(f"{ME}/legal/status", headers=actors.client))["pending"]
        assert [p["version_id"] for p in waiting] == [minor["id"]]

    def test_refused_requests(
        self,
        client: TestClient,
        actors: Actors,
        db: Session,
    ) -> None:
        desk = Desk(client, actors.admin)
        url = f"{ME}/legal/acceptances"
        later = (clock.utcnow() + timedelta(days=3)).isoformat()
        draft = desk.draft("2.0")
        err(
            client.post(url, json={"version_id": draft["id"]}, headers=actors.client),
            404,
            "not_found",
        )
        scheduled = desk.publish("3.0", effective_at=later)
        body = {"version_id": scheduled["id"]}
        err(client.post(url, json=body, headers=actors.client), 409, "version_not_current")
        # RG04 et RG13 : ni date ni utilisateur fournis par le client.
        for extra in (
            {"user_id": str(actors.engineer_account.user.id)},
            {"accepted_at": "2020-01-01T00:00:00Z"},
            {"source": "REGISTRATION"},
        ):
            response = client.post(url, json={**body, **extra}, headers=actors.client)
            assert response.status_code == 422
        assert client.post(url, json=body).status_code == 401
        assert db.scalar(select(UserLegalAcceptance.id)) is None

    def test_acceptances_are_append_only(
        self,
        client: TestClient,
        actors: Actors,
        db: Session,
    ) -> None:
        version = Desk(client, actors.admin).publish("2.0", requires_acceptance=True)
        body = {"version_id": version["id"]}
        ok(client.post(f"{ME}/legal/acceptances", json=body, headers=actors.client))
        for sql in (
            "UPDATE user_legal_acceptances SET accepted_at = now()",
            "DELETE FROM user_legal_acceptances",
        ):
            with pytest.raises(DBAPIError, match="ajout seul"), db.begin_nested():
                db.execute(text(sql))

    def test_statistics_and_list(self, client: TestClient, actors: Actors) -> None:
        desk = Desk(client, actors.admin)
        assert ok(client.get(f"{ADMIN}/statistics", headers=desk.headers)) == []
        version = desk.publish("2.0", requires_acceptance=True)
        body = {"version_id": version["id"]}
        ok(client.post(f"{ME}/legal/acceptances", json=body, headers=actors.client))
        stats = ok(client.get(f"{ADMIN}/statistics", headers=desk.headers))[0]
        assert (stats["active_users"], stats["up_to_date"], stats["pending"]) == (3, 1, 2)
        page = ok(client.get(f"{ADMIN}/versions/{version['id']}/acceptances", headers=desk.headers))
        assert page["total"] == 1
        assert page["items"][0]["email"] == actors.client_account.email
        assert desk.document()["versions"][0]["acceptances"] == 1

    def test_account_deletion_keeps_proof_without_identity(
        self,
        client: TestClient,
        actors: Actors,
        db: Session,
    ) -> None:
        desk = Desk(client, actors.admin)
        version = desk.publish("2.0", requires_acceptance=True)
        ok(
            client.post(
                f"{ME}/legal/acceptances", json={"version_id": version["id"]}, headers=actors.client
            )
        )
        desk.publish("1.1", "privacy")
        grant = {"purpose": "AI_MODEL_IMPROVEMENT", "is_granted": True}
        ok(client.patch(f"{ME}/privacy/preferences", json=grant, headers=actors.client))
        export = ok(client.get(f"{ME}/export", headers=actors.client))
        assert export["legal_acceptances"][0]["version"] == "2.0"
        assert export["privacy_preferences"][0]["is_granted"] is True
        # La suppression reste possible sans accepter de nouvelles conditions.
        desk.publish("3.0", requires_acceptance=True)
        body = {"password": PASSWORD, "confirmation": "SUPPRIMER"}
        response = client.post(f"{ME}/delete", json=body, headers=actors.client)
        assert response.status_code in (200, 204), response.text
        assert len(db.scalars(select(UserLegalAcceptance)).all()) == 1
        assert db.scalar(select(UserPrivacyPreference.id)) is None


class TestPrivacyPreferences:
    URL = f"{ME}/privacy/preferences"

    def test_grant_and_withdraw(self, client: TestClient, actors: Actors) -> None:
        def send(granted: bool) -> Any:
            body = {"purpose": "AI_MODEL_IMPROVEMENT", "is_granted": granted}
            return client.patch(self.URL, json=body, headers=actors.client)

        initial = ok(client.get(self.URL, headers=actors.client))[0]
        assert (initial["is_granted"], initial["can_grant"], initial["history"]) == (
            False,
            False,
            [],
        )
        # Sans politique publiée, pas d'accord éclairé ; un refus reste toujours accepté.
        err(send(True), 409, "notice_unavailable")
        assert ok(send(False))[0]["history"] == []
        Desk(client, actors.admin).publish("1.1", "privacy")
        assert ok(send(True))[0]["is_granted"] is True
        assert len(ok(send(True))[0]["history"]) == 1
        after = ok(send(False))[0]
        assert after["is_granted"] is False
        assert [(h["is_granted"], h["notice_version"]) for h in after["history"]] == [
            (False, "1.1"),
            (True, "1.1"),
        ]
        # RG09 : le refus ne bloque rien.
        ok(client.post(f"{API}/demands", json=DEMAND, headers=actors.client), 201)
        bad = {"purpose": "AUTRE", "is_granted": True}
        assert client.patch(self.URL, json=bad, headers=actors.client).status_code == 422

    def test_training_uses_only_consenting_projects(
        self,
        client: TestClient,
        actors: Actors,
        db: Session,
    ) -> None:
        desk = Desk(client, actors.admin)
        desk.publish("1.1", "privacy")
        project = accepted_project(client, actors)
        rows = _reference_rows(41)
        for row in rows[:40]:
            db.add(ReferenceProject(**row, source="saisie"))
        db.add(
            ReferenceProject(**rows[40], source="projet", project_id=uuid.UUID(str(project["id"])))
        )
        # Le projet d'origine a été supprimé. Son consentement est désormais invérifiable.
        db.add(ReferenceProject(**rows[40], source="projet", project_id=None))
        db.commit()

        def samples() -> int:
            url = f"{API}/admin/estimation/models/train"
            return ok(client.post(url, json={}, headers=actors.admin), 201)["sample_count"]

        def choose(granted: bool) -> None:
            body = {"purpose": "AI_MODEL_IMPROVEMENT", "is_granted": granted}
            ok(client.patch(self.URL, json=body, headers=actors.client))

        assert samples() == 40
        choose(True)
        assert samples() == 41
        choose(False)
        assert samples() == 40


@pytest.fixture
def shared_document(engine: Engine) -> Iterator[uuid.UUID]:
    """Document validé en base (hors transaction annulée) pour les essais concurrents."""
    with Session(engine) as db:
        document = LegalDocument(
            code=f"essai-{uuid.uuid4().hex[:6]}", title="Essai", document_type="LEGAL_NOTICE"
        )
        db.add(document)
        db.commit()
        document_id = document.id
    yield document_id
    with engine.begin() as conn:
        conn.execute(text("ALTER TABLE legal_document_versions DISABLE TRIGGER USER"))
        conn.execute(
            text("DELETE FROM legal_document_versions WHERE document_id = :d"), {"d": document_id}
        )
        conn.execute(text("ALTER TABLE legal_document_versions ENABLE TRIGGER USER"))
        conn.execute(text("DELETE FROM legal_documents WHERE id = :d"), {"d": document_id})


def test_concurrent_publications(engine: Engine, shared_document: uuid.UUID) -> None:
    from fastapi import BackgroundTasks

    from app.notifications.service import Notifier

    digest = service.content_hash("Texte")
    with Session(engine) as db:
        drafts = [
            LegalDocumentVersion(
                document_id=shared_document, version=v, content="Texte", content_hash=digest
            )
            for v in ("1.0", "1.0.1", "1.0.2")
        ]
        db.add_all(drafts)
        db.commit()
        ids = [d.id for d in drafts]
    barrier = threading.Barrier(6)
    results: list[str] = []
    client = ClientInfo(ip="127.0.0.1", user_agent=None, device="t", browser="t")

    def worker(version_id: uuid.UUID) -> None:
        with Session(engine, expire_on_commit=False, autoflush=False) as db:
            actor = User(id=None)
            barrier.wait()
            try:
                service.publish(
                    db,
                    actor,
                    version_id,
                    PublishIn(legal_review_confirmed=True, content_hash=digest),
                    client,
                    Notifier(BackgroundTasks()),
                )
                results.append("ok")
            except AppError as exc:
                results.append(exc.code)
            except Exception as exc:
                results.append(repr(exc))

    threads = [threading.Thread(target=worker, args=(i,)) for i in ids * 2]
    for t in threads:
        t.start()
    for t in threads:
        t.join()
    assert len(results) == 6 and set(results) <= {"ok", "already_published", "version_too_low"}
    with Session(engine) as db:
        rows = db.scalars(
            select(LegalDocumentVersion).where(LegalDocumentVersion.document_id == shared_document)
        ).all()
        published = [r.version for r in rows if r.status == "PUBLISHED"]
        # La plus récente l'emporte toujours, quel que soit l'ordre d'arrivée.
        assert published == ["1.0.2"]
        assert results.count("ok") == sum(r.status != "DRAFT" for r in rows)


def test_markdown_blocks_and_links() -> None:
    parsed = [(b.kind, b.text) for b in markdown.blocks("# T\n\nUne\nligne\n- a\n* b\n### S")]
    assert parsed == [("h1", "T"), ("p", "Une ligne"), ("li", "a"), ("li", "b"), ("h3", "S")]
    assert markdown.to_reportlab("**a** & <b>") == "<b>a</b> &amp; &lt;b&gt;"
    assert 'href="https://iolty.mg"' in markdown.to_reportlab("[x](https://iolty.mg)")
    assert markdown.check("3 < 4 et a@b.mg, [x](/legal/privacy)")
