"""Parcours métier complet de la demande à la clôture (RG03–RG17), contrôles d'accès inclus."""

from __future__ import annotations

from dataclasses import dataclass
from datetime import timedelta
from typing import Any

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import select, update
from sqlalchemy.orm import Session

from app.construction.models import ConstructionRequest
from app.core import clock
from app.estimation.models import ReferenceProject
from app.notifications.email import MemoryEmailSender
from app.projects.cpm import is_working_day
from app.projects.models import ProgressUpdate
from app.quotes.models import Quote
from tests.factories import AI_PARAMETERS, API, Account, auth_headers

DEMAND = {
    "title": "Maison familiale à Ivato",
    "description": "Maison de plain-pied, trois chambres, sur un terrain plat déjà clôturé.",
    "address": "Lot II A 45 Ivato",
    "city": "Antananarivo",
    "land_area": 400,
    "budget": 150000000,
    "surface": 110,
    "levels": 1,
    "rooms": 6,
    "construction_type": "maconnerie_briques",
    "roof_type": "tole",
    "finish_level": "standard",
    "region": "Analamanga",
}
LINES = [
    {
        "designation": "Maçonnerie de briques pleines",
        "unit": "m²",
        "quantity": "250.5",
        "unit_price": "65000",
    },
    {"designation": "Couverture en tôle", "unit": "m²", "quantity": 130, "unit_price": 48000.55},
]


@dataclass
class Actors:
    db: Session
    client: dict[str, str]
    engineer: dict[str, str]
    admin: dict[str, str]
    engineer_account: Account
    client_account: Account


@pytest.fixture
def actors(client: TestClient, make_user: Any, db: Session) -> Actors:
    client_account = make_user("CLIENT")
    engineer_account = make_user("ENGINEER", with_mfa=True, first_name="Hery", last_name="Rabe")
    return Actors(
        db=db,
        client=auth_headers(client, client_account),
        engineer=auth_headers(client, engineer_account),
        admin=auth_headers(client, make_user("ADMIN", with_mfa=True)),
        engineer_account=engineer_account,
        client_account=client_account,
    )


def ok(response: Any, code: int = 200) -> Any:
    assert response.status_code == code, response.text
    return response.json() if code != 204 else None


def err(response: Any, status: int, code: str) -> None:
    assert response.status_code == status, response.text
    assert response.json()["error"]["code"] == code, response.text


def submit(client: TestClient, a: Actors, **overrides: Any) -> dict[str, Any]:
    return ok(client.post(f"{API}/demands", json={**DEMAND, **overrides}, headers=a.client), 201)


def visit_started(a: Actors, request_id: str) -> None:
    from uuid import UUID

    req = a.db.get(ConstructionRequest, UUID(request_id))
    assert req is not None
    req.visit_planned_at = clock.utcnow() - timedelta(seconds=1)
    a.db.commit()


def take_charge(client: TestClient, a: Actors, request_id: str) -> dict[str, Any]:
    """Parcours réel : vérification professionnelle, choix client et confirmation."""
    ok(
        client.put(
            f"{API}/admin/matching/engineers/{a.engineer_account.user.id}/verification",
            json={"status": "verified"},
            headers=a.admin,
        ),
        204,
    )
    proposal = ok(
        client.post(
            f"{API}/demands/{request_id}/invitations",
            json={"engineer_id": str(a.engineer_account.user.id)},
            headers=a.client,
        )
    )
    ok(
        client.post(
            f"{API}/matching/invitations/{proposal['id']}/respond",
            json={"decision": "accept"},
            headers=a.engineer,
        )
    )
    return ok(client.get(f"{API}/demands/{request_id}", headers=a.client))


def to_feasible(client: TestClient, a: Actors, **overrides: Any) -> dict[str, Any]:
    demand = submit(client, a, **overrides)
    did = demand["id"]
    take_charge(client, a, did)
    visit_started(a, did)
    ok(
        client.put(
            f"{API}/demands/{did}/study",
            json={
                "soil_type": "Latérite compacte",
                "observations": "Terrain stable.",
            },
            headers=a.engineer,
        )
    )
    return ok(
        client.post(
            f"{API}/demands/{did}/study/validate", json={"feasible": True}, headers=a.engineer
        )
    )


def sent_quote(client: TestClient, a: Actors, did: str) -> dict[str, Any]:
    quote = ok(client.post(f"{API}/demands/{did}/quotes", json={}, headers=a.engineer), 201)
    ok(
        client.put(
            f"{API}/quotes/{quote['id']}",
            json={"valid_until": None, "lines": LINES},
            headers=a.engineer,
        )
    )
    valid = (clock.today() + timedelta(days=30)).isoformat()
    ok(
        client.put(
            f"{API}/quotes/{quote['id']}",
            json={"valid_until": valid, "lines": LINES},
            headers=a.engineer,
        )
    )
    return ok(client.post(f"{API}/quotes/{quote['id']}/send", headers=a.engineer))


def accepted_project(client: TestClient, a: Actors) -> dict[str, Any]:
    demand = to_feasible(client, a)
    quote = sent_quote(client, a, demand["id"])
    accepted = ok(
        client.post(
            f"{API}/quotes/{quote['id']}/respond", json={"decision": "accepter"}, headers=a.client
        )
    )
    return ok(client.get(f"{API}/projects/{accepted['project_id']}", headers=a.engineer))


class TestDemands:
    def test_submission_and_validation(self, client: TestClient, actors: Actors) -> None:
        demand = submit(client, actors, title="  Maison   R+0 ")
        assert demand["status"] == "soumise" and demand["reference"].startswith("DEM-")
        assert demand["title"] == "Maison R+0"
        assert demand["can_edit"] and demand["can_cancel"] and demand["engineer"] is None
        assert [e["to_status"] for e in demand["events"]] == ["soumise"]
        for bad in (
            {"title": "ab"},
            {"description": "trop court"},
            {"address": "   "},
            {"budget": 0},
            {"land_area": 5},
            {"surface": 3},
            {"desired_start": "2001-01-01"},
            {"role": "ADMIN"},
        ):
            response = client.post(f"{API}/demands", json={**DEMAND, **bad}, headers=actors.client)
            assert response.status_code in (400, 422), (bad, response.text)

    def test_with_own_simulation_only(
        self, client: TestClient, actors: Actors, make_user: Any
    ) -> None:
        sim = ok(
            client.post(
                f"{API}/simulations",
                json={
                    **{
                        k: DEMAND[k]
                        for k in (
                            "surface",
                            "levels",
                            "rooms",
                            "construction_type",
                            "roof_type",
                            "region",
                        )
                    },
                    "ai_parameters": AI_PARAMETERS,
                },
                headers=actors.client,
            ),
            201,
        )
        demand = submit(client, actors, simulation_id=sim["id"])
        assert demand["simulation_id"] == sim["id"]
        other = auth_headers(client, make_user("CLIENT"))
        response = client.post(
            f"{API}/demands", json={**DEMAND, "simulation_id": sim["id"]}, headers=other
        )
        err(response, 400, "invalid_simulation")

    def test_rg03_only_clients_submit(self, client: TestClient, actors: Actors) -> None:
        assert client.post(f"{API}/demands", json=DEMAND).status_code == 401
        err(
            client.post(f"{API}/demands", json=DEMAND, headers=actors.engineer),
            403,
            "permission_denied",
        )
        err(
            client.post(f"{API}/demands", json=DEMAND, headers=actors.admin),
            403,
            "permission_denied",
        )

    def test_open_demands_limit(self, client: TestClient, actors: Actors) -> None:
        for _ in range(10):
            submit(client, actors)
        err(
            client.post(f"{API}/demands", json=DEMAND, headers=actors.client),
            409,
            "too_many_requests",
        )

    def test_visibility_and_no_idor(
        self, client: TestClient, actors: Actors, make_user: Any
    ) -> None:
        demand = submit(client, actors)
        did = demand["id"]
        other_client = auth_headers(client, make_user("CLIENT"))
        other_engineer = auth_headers(client, make_user("ENGINEER", with_mfa=True, verified=True))
        for headers in (other_client, other_engineer, actors.engineer):
            assert client.get(f"{API}/demands/{did}", headers=headers).status_code == 404
            assert client.get(f"{API}/demands", headers=headers).json() == []
        assert len(client.get(f"{API}/demands", headers=actors.admin).json()) == 1
        take_charge(client, actors, did)
        assert client.get(f"{API}/demands/{did}", headers=actors.engineer).status_code == 200
        assert client.get(f"{API}/demands/{did}", headers=other_engineer).status_code == 404
        # Un autre client ne peut ni modifier ni annuler.
        assert (
            client.put(f"{API}/demands/{did}", json=DEMAND, headers=other_client).status_code == 404
        )
        assert (
            client.post(
                f"{API}/demands/{did}/cancel", json={"reason": "x"}, headers=other_client
            ).status_code
            == 404
        )

    def test_edit_only_before_assignment(self, client: TestClient, actors: Actors) -> None:
        did = submit(client, actors)["id"]
        updated = ok(
            client.put(f"{API}/demands/{did}", json={**DEMAND, "rooms": 7}, headers=actors.client)
        )
        assert updated["rooms"] == 7
        take_charge(client, actors, did)
        err(
            client.put(f"{API}/demands/{did}", json=DEMAND, headers=actors.client),
            409,
            "not_editable",
        )

    def test_rg05_assignment(
        self, client: TestClient, actors: Actors, make_user: Any, outbox: MemoryEmailSender
    ) -> None:
        did = submit(client, actors)["id"]
        engineers = ok(client.get(f"{API}/demands/engineers", headers=actors.admin))
        assert str(actors.engineer_account.user.id) in {e["id"] for e in engineers}
        not_engineer = make_user("CLIENT")
        err(
            client.post(
                f"{API}/demands/{did}/assign",
                json={"engineer_id": str(not_engineer.user.id)},
                headers=actors.admin,
            ),
            400,
            "invalid_engineer",
        )
        inactive = make_user("ENGINEER", status="suspended")
        err(
            client.post(
                f"{API}/demands/{did}/assign",
                json={"engineer_id": str(inactive.user.id)},
                headers=actors.admin,
            ),
            400,
            "invalid_engineer",
        )
        err(
            client.post(
                f"{API}/demands/{did}/assign",
                json={"engineer_id": str(actors.engineer_account.user.id)},
                headers=actors.client,
            ),
            403,
            "permission_denied",
        )
        outbox.outbox.clear()
        assigned = take_charge(client, actors, did)
        assert assigned["status"] == "affectee" and assigned["engineer"]["first_name"] == "Hery"
        recipients = {m.to for m in outbox.outbox}
        assert {actors.engineer_account.email, actors.client_account.email} <= recipients
        # Une affectation confirmée ne transfère pas implicitement les responsabilités.
        second = make_user("ENGINEER", with_mfa=True)
        err(
            client.post(
                f"{API}/demands/{did}/assign",
                json={"engineer_id": str(second.user.id)},
                headers=actors.admin,
            ),
            409,
            "not_assignable",
        )
        assert ok(client.get(f"{API}/demands/{did}", headers=actors.engineer))["engineer"][
            "id"
        ] == str(actors.engineer_account.user.id)

    def test_notification_preferences_respected(
        self, client: TestClient, actors: Actors, outbox: MemoryEmailSender
    ) -> None:
        ok(
            client.patch(
                f"{API}/users/me/notification-preferences",
                json={
                    "demand_updates": False,
                    "quote_updates": True,
                    "project_updates": True,
                    "product_news": False,
                },
                headers=actors.client,
            )
        )
        did = submit(client, actors)["id"]
        outbox.outbox.clear()
        take_charge(client, actors, did)
        assert actors.client_account.email not in {m.to for m in outbox.outbox}

    def test_cancel(self, client: TestClient, actors: Actors) -> None:
        did = submit(client, actors)["id"]
        err(
            client.post(
                f"{API}/demands/{did}/cancel", json={"reason": "  "}, headers=actors.client
            ),
            422,
            "validation_error",
        )
        cancelled = ok(
            client.post(
                f"{API}/demands/{did}/cancel",
                json={"reason": "Projet reporté"},
                headers=actors.client,
            )
        )
        assert cancelled["status"] == "annulee" and cancelled["cancel_reason"] == "Projet reporté"
        assert not cancelled["can_cancel"]
        err(
            client.post(
                f"{API}/demands/{did}/cancel", json={"reason": "encore"}, headers=actors.client
            ),
            409,
            "not_cancellable",
        )
        err(
            client.post(
                f"{API}/demands/{did}/assign",
                json={"engineer_id": str(actors.engineer_account.user.id)},
                headers=actors.admin,
            ),
            409,
            "not_assignable",
        )
        assert [
            d["id"]
            for d in client.get(f"{API}/demands?status=annulee", headers=actors.client).json()
        ] == [did]
        assert client.get(f"{API}/demands?status=ouvertes", headers=actors.client).json() == []
        assert client.get(f"{API}/demands?status=pirate", headers=actors.client).status_code == 422


class TestStudy:
    def test_rg06_study_flow(self, client: TestClient, actors: Actors, make_user: Any) -> None:
        did = submit(client, actors)["id"]
        study = {"visit_date": clock.today().isoformat(), "soil_type": "Argile"}
        ok(
            client.put(
                f"{API}/admin/matching/engineers/{actors.engineer_account.user.id}/verification",
                json={"status": "verified"},
                headers=actors.admin,
            ),
            204,
        )
        # Non affecté : refusé.
        err(
            client.put(f"{API}/demands/{did}/study", json=study, headers=actors.engineer),
            404,
            "not_found",
        )
        take_charge(client, actors, did)
        visit_started(actors, did)
        future = (clock.today() + timedelta(days=3)).isoformat()
        err(
            client.put(
                f"{API}/demands/{did}/study",
                json={**study, "visit_date": future},
                headers=actors.engineer,
            ),
            400,
            "visit_date_mismatch",
        )
        draft = ok(client.put(f"{API}/demands/{did}/study", json=study, headers=actors.engineer))
        assert draft["status"] == "etude" and draft["study"]["status"] == "brouillon"
        # Le client ne voit pas le brouillon d'étude.
        assert client.get(f"{API}/demands/{did}", headers=actors.client).json()["study"] is None
        err(
            client.post(
                f"{API}/demands/{did}/study/validate",
                json={"feasible": True},
                headers=actors.engineer,
            ),
            400,
            "study_incomplete",
        )
        # RG06 : pas de devis avant une étude validée et faisable.
        err(
            client.post(f"{API}/demands/{did}/quotes", json={}, headers=actors.engineer),
            409,
            "study_required",
        )
        ok(
            client.put(
                f"{API}/demands/{did}/study",
                json={**study, "observations": "RAS"},
                headers=actors.engineer,
            )
        )
        validated = ok(
            client.post(
                f"{API}/demands/{did}/study/validate",
                json={"feasible": False},
                headers=actors.engineer,
            )
        )
        assert validated["status"] == "non_faisable" and validated["study"]["feasible"] is False
        assert (
            client.get(f"{API}/demands/{did}", headers=actors.client).json()["study"]["status"]
            == "validee"
        )
        err(
            client.put(f"{API}/demands/{did}/study", json=study, headers=actors.engineer),
            409,
            "study_closed",
        )
        err(
            client.post(f"{API}/demands/{did}/quotes", json={}, headers=actors.engineer),
            409,
            "study_required",
        )


class TestQuotes:
    def test_rg08_amounts_and_draft_privacy(self, client: TestClient, actors: Actors) -> None:
        did = to_feasible(client, actors)["id"]
        quote = ok(
            client.post(f"{API}/demands/{did}/quotes", json={}, headers=actors.engineer), 201
        )
        assert quote["version"] == 1 and quote["status"] == "brouillon" and quote["can_edit"]
        # Le client ne voit pas un brouillon.
        assert client.get(f"{API}/quotes/{quote['id']}", headers=actors.client).status_code == 404
        updated = ok(
            client.put(
                f"{API}/quotes/{quote['id']}",
                json={"valid_until": None, "lines": LINES},
                headers=actors.engineer,
            )
        )
        amounts = [line["amount"] for line in updated["lines"]]
        assert amounts == [16282500.0, 6240071.5]  # 250,5 × 65 000 ; 130 × 48 000,55
        assert updated["total"] == 22522571.5
        bad_lines = [{**LINES[0], "quantity": 0}]
        assert (
            client.put(
                f"{API}/quotes/{quote['id']}", json={"lines": bad_lines}, headers=actors.engineer
            ).status_code
            == 422
        )
        bad_unit = [{**LINES[0], "unit": "brouette"}]
        assert (
            client.put(
                f"{API}/quotes/{quote['id']}", json={"lines": bad_unit}, headers=actors.engineer
            ).status_code
            == 422
        )
        err(
            client.post(f"{API}/quotes/{quote['id']}/send", headers=actors.engineer),
            400,
            "invalid_date",
        )
        err(
            client.post(f"{API}/demands/{did}/quotes", json={}, headers=actors.engineer),
            409,
            "quote_pending",
        )

    def test_empty_quote_cannot_be_sent(self, client: TestClient, actors: Actors) -> None:
        did = to_feasible(client, actors)["id"]
        quote = ok(
            client.post(f"{API}/demands/{did}/quotes", json={}, headers=actors.engineer), 201
        )
        err(
            client.post(f"{API}/quotes/{quote['id']}/send", headers=actors.engineer),
            400,
            "empty_quote",
        )
        assert (
            client.delete(f"{API}/quotes/{quote['id']}", headers=actors.engineer).status_code == 204
        )

    def test_rg09_revision_then_new_version(
        self, client: TestClient, actors: Actors, outbox: MemoryEmailSender
    ) -> None:
        did = to_feasible(client, actors)["id"]
        outbox.outbox.clear()
        v1 = sent_quote(client, actors, did)
        assert v1["status"] == "envoye" and not v1["can_edit"]
        assert any(m.to == actors.client_account.email for m in outbox.outbox)
        client_view = ok(client.get(f"{API}/quotes/{v1['id']}", headers=actors.client))
        assert client_view["can_respond"]
        err(
            client.put(f"{API}/quotes/{v1['id']}", json={"lines": LINES}, headers=actors.engineer),
            409,
            "not_editable",
        )
        # L'ingénieur ne répond pas à la place du client.
        assert (
            client.post(
                f"{API}/quotes/{v1['id']}/respond",
                json={"decision": "accepter"},
                headers=actors.engineer,
            ).status_code
            == 403
        )
        assert (
            client.post(
                f"{API}/quotes/{v1['id']}/respond",
                json={"decision": "reviser"},
                headers=actors.client,
            ).status_code
            == 422
        )
        revised = ok(
            client.post(
                f"{API}/quotes/{v1['id']}/respond",
                json={"decision": "reviser", "comment": "Moins cher svp"},
                headers=actors.client,
            )
        )
        assert revised["status"] == "revision_demandee"
        err(
            client.post(
                f"{API}/quotes/{v1['id']}/respond",
                json={"decision": "accepter"},
                headers=actors.client,
            ),
            409,
            "already_answered",
        )
        v2 = ok(
            client.post(
                f"{API}/demands/{did}/quotes", json={"copy_previous": True}, headers=actors.engineer
            ),
            201,
        )
        assert v2["version"] == 2 and len(v2["lines"]) == 2 and v2["total"] == v1["total"]
        valid = (clock.today() + timedelta(days=10)).isoformat()
        ok(
            client.put(
                f"{API}/quotes/{v2['id']}",
                json={"valid_until": valid, "lines": LINES[:1]},
                headers=actors.engineer,
            )
        )
        ok(client.post(f"{API}/quotes/{v2['id']}/send", headers=actors.engineer))
        assert (
            ok(client.get(f"{API}/quotes/{v1['id']}", headers=actors.client))["status"]
            == "remplace"
        )
        refused = ok(
            client.post(
                f"{API}/quotes/{v2['id']}/respond",
                json={"decision": "refuser"},
                headers=actors.client,
            )
        )
        assert refused["status"] == "refuse"
        demand = ok(client.get(f"{API}/demands/{did}", headers=actors.client))
        assert demand["status"] == "devis" and [q["version"] for q in demand["quotes"]] == [2, 1]
        assert len(client.get(f"{API}/quotes", headers=actors.client).json()) == 2

    def test_expired_quote(self, client: TestClient, actors: Actors, db: Session) -> None:
        did = to_feasible(client, actors)["id"]
        quote = sent_quote(client, actors, did)
        # Expiration simulée en base : décaler l'horloge rendrait le JWT « émis dans le futur ».
        db.execute(
            update(Quote)
            .where(Quote.id == quote["id"])
            .values(valid_until=clock.today() - timedelta(days=1))
        )
        db.commit()
        headers = actors.client
        view = ok(client.get(f"{API}/quotes/{quote['id']}", headers=headers))
        assert view["is_expired"] and not view["can_respond"]
        err(
            client.post(
                f"{API}/quotes/{quote['id']}/respond",
                json={"decision": "accepter"},
                headers=headers,
            ),
            409,
            "quote_expired",
        )

    def test_rg07_rg10_acceptance_creates_project(
        self, client: TestClient, actors: Actors, outbox: MemoryEmailSender
    ) -> None:
        did = to_feasible(client, actors, house_model="Nosy")["id"]
        quote = sent_quote(client, actors, did)
        assert quote["details"]["characteristics"]["house_model"] == "Nosy"
        accepted = ok(
            client.post(
                f"{API}/quotes/{quote['id']}/respond",
                json={"decision": "accepter", "comment": "Parfait"},
                headers=actors.client,
            )
        )
        assert accepted["status"] == "accepte" and accepted["project_id"]
        assert ok(client.get(f"{API}/demands/{did}", headers=actors.client))["status"] == "acceptee"
        # RG07 : plus aucune autre version possible.
        err(
            client.post(f"{API}/demands/{did}/quotes", json={}, headers=actors.engineer),
            409,
            "study_required",
        )
        err(
            client.post(
                f"{API}/demands/{did}/cancel", json={"reason": "trop tard"}, headers=actors.client
            ),
            409,
            "not_cancellable",
        )
        project = ok(client.get(f"{API}/projects/{accepted['project_id']}", headers=actors.client))
        assert project["house_model"] == "Nosy"
        # RG11 : un client, un ingénieur responsable.
        assert project["client"]["id"] == str(actors.client_account.user.id)
        assert project["engineer"]["id"] == str(actors.engineer_account.user.id)
        assert project["budget"] == quote["total"] and project["status"] == "planifie"
        assert any(
            "accepté" in m.subject for m in outbox.outbox if m.to == actors.engineer_account.email
        )


class TestProjects:
    def test_visibility(self, client: TestClient, actors: Actors, make_user: Any) -> None:
        project = accepted_project(client, actors)
        pid = project["id"]
        assert [p["id"] for p in client.get(f"{API}/projects", headers=actors.client).json()] == [
            pid
        ]
        assert [p["id"] for p in client.get(f"{API}/projects", headers=actors.admin).json()] == [
            pid
        ]
        for headers in (
            auth_headers(client, make_user("CLIENT")),
            auth_headers(client, make_user("ENGINEER", with_mfa=True, verified=True)),
        ):
            assert client.get(f"{API}/projects/{pid}", headers=headers).status_code == 404
            assert client.get(f"{API}/projects", headers=headers).json() == []
        # Le client consulte mais ne gère pas.
        assert not ok(client.get(f"{API}/projects/{pid}", headers=actors.client))["can_manage"]
        assert (
            client.post(
                f"{API}/projects/{pid}/stages", json={"name": "X"}, headers=actors.client
            ).status_code
            == 403
        )
        # L'administrateur supervise sans gérer (projet attribué à un ingénieur).
        assert (
            client.post(
                f"{API}/projects/{pid}/transition",
                json={"action": "demarrer"},
                headers=actors.admin,
            ).status_code
            == 403
        )

    def test_rg15_planning_prediction(self, client: TestClient, actors: Actors) -> None:
        project = accepted_project(client, actors)
        pid = project["id"]
        proposed = ok(
            client.post(
                f"{API}/projects/{pid}/planning/propose",
                json={"ai_parameters": AI_PARAMETERS},
                headers=actors.engineer,
            )
        )
        prediction = proposed["predictions"][0]
        assert prediction["status"] == "proposee" and prediction["resources"]["stages"]
        assert proposed["tasks"] == []  # rien n'est appliqué sans validation
        review = f"{API}/projects/{pid}/predictions/{prediction['id']}/review"
        err(
            client.post(review, json={"decision": "valider"}, headers=actors.engineer),
            400,
            "start_date_required",
        )
        requested = clock.today() + timedelta(days=7)
        start = requested.isoformat()
        ok(
            client.put(
                f"{API}/projects/{pid}",
                json={"name": project["name"], "start_date": start},
                headers=actors.engineer,
            )
        )
        assert (
            client.post(review, json={"decision": "valider"}, headers=actors.client).status_code
            == 403
        )
        applied = ok(
            client.post(
                review, json={"decision": "valider", "note": "Conforme"}, headers=actors.engineer
            )
        )
        assert applied["predictions"][0]["status"] == "validee"
        assert len(applied["stages"]) == 6 and len(applied["tasks"]) == 14
        assert applied["materials"] and applied["planned_end_date"] > start
        assert applied["warnings"] == []
        first = applied["tasks"][0]
        # Le projet peut débuter un week-end ou un jour férié.
        expected = requested
        while not is_working_day(expected):
            expected += timedelta(days=1)
        assert first["start_date"] == expected.isoformat() and first["depends_on"] == []
        err(
            client.post(review, json={"decision": "rejeter"}, headers=actors.engineer),
            409,
            "already_reviewed",
        )
        again = ok(
            client.post(
                f"{API}/projects/{pid}/planning/propose",
                json={"ai_parameters": AI_PARAMETERS},
                headers=actors.engineer,
            )
        )
        new_review = f"{API}/projects/{pid}/predictions/{again['predictions'][0]['id']}/review"
        err(
            client.post(new_review, json={"decision": "valider"}, headers=actors.engineer),
            409,
            "planning_exists",
        )
        ok(
            client.post(
                new_review, json={"decision": "valider", "apply": False}, headers=actors.engineer
            )
        )

    def test_rg12_rg13_rg16_full_execution(
        self, client: TestClient, actors: Actors, db: Session, outbox: MemoryEmailSender
    ) -> None:
        project = accepted_project(client, actors)
        pid = project["id"]
        e = actors.engineer
        stage = ok(
            client.post(f"{API}/projects/{pid}/stages", json={"name": "Gros œuvre"}, headers=e), 201
        )["stages"][0]
        task_url = f"{API}/projects/{pid}/tasks"
        detail = ok(
            client.post(
                task_url,
                json={"stage_id": stage["id"], "name": "Fondations", "duration_days": 2},
                headers=e,
            ),
            201,
        )
        detail = ok(
            client.post(task_url, json={"stage_id": stage["id"], "name": "Murs"}, headers=e), 201
        )
        found, walls = detail["tasks"]
        detail = ok(
            client.post(
                task_url,
                json={
                    "stage_id": stage["id"],
                    "parent_id": walls["id"],
                    "name": "Murs nord",
                    "duration_days": 1,
                },
                headers=e,
            ),
            201,
        )
        detail = ok(
            client.post(
                task_url,
                json={
                    "stage_id": stage["id"],
                    "parent_id": walls["id"],
                    "name": "Murs sud",
                    "duration_days": 1,
                },
                headers=e,
            ),
            201,
        )
        by_name = {t["name"]: t for t in detail["tasks"]}
        north, south = by_name["Murs nord"], by_name["Murs sud"]
        bad_dates = {
            "stage_id": stage["id"],
            "name": "X",
            "start_date": "2027-02-01",
            "end_date": "2027-01-01",
        }
        assert client.post(task_url, json=bad_dates, headers=e).status_code == 422

        # RG13 : dépendances, sans cycle.
        ok(
            client.put(
                f"{API}/tasks/{walls['id']}/dependencies",
                json={"depends_on": [found["id"]]},
                headers=e,
            )
        )
        err(
            client.put(
                f"{API}/tasks/{found['id']}/dependencies",
                json={"depends_on": [walls["id"]]},
                headers=e,
            ),
            409,
            "circular_dependency",
        )
        err(
            client.put(
                f"{API}/tasks/{found['id']}/dependencies",
                json={"depends_on": [found["id"]]},
                headers=e,
            ),
            400,
            "self_dependency",
        )
        err(
            client.put(
                f"{API}/tasks/{north['id']}/dependencies",
                json={"depends_on": [walls["id"]]},
                headers=e,
            ),
            400,
            "invalid_dependency",
        )
        ok(
            client.put(
                f"{API}/tasks/{south['id']}/dependencies",
                json={"depends_on": [north["id"]]},
                headers=e,
            )
        )
        err(
            client.put(
                f"{API}/tasks/{north['id']}/dependencies",
                json={"depends_on": [south["id"]]},
                headers=e,
            ),
            409,
            "circular_dependency",
        )

        # Pas d'avancement avant le démarrage, ni de démarrage sans date.
        err(
            client.post(f"{API}/tasks/{found['id']}/progress", json={"progress": 10}, headers=e),
            409,
            "project_not_running",
        )
        err(
            client.post(f"{API}/projects/{pid}/transition", json={"action": "demarrer"}, headers=e),
            400,
            "start_date_required",
        )
        ok(
            client.put(
                f"{API}/projects/{pid}",
                json={"name": "Maison Ivato", "start_date": clock.today().isoformat()},
                headers=e,
            )
        )
        started = ok(
            client.post(f"{API}/projects/{pid}/transition", json={"action": "demarrer"}, headers=e)
        )
        assert started["status"] == "en_cours"
        err(
            client.post(f"{API}/projects/{pid}/transition", json={"action": "terminer"}, headers=e),
            409,
            "tasks_unfinished",
        )

        # RG16 : bornes, historique, dépendances, sous-tâches.
        for bad in (-1, 101, "abc"):
            assert (
                client.post(
                    f"{API}/tasks/{found['id']}/progress", json={"progress": bad}, headers=e
                ).status_code
                == 422
            )
        err(
            client.post(f"{API}/tasks/{north['id']}/progress", json={"progress": 10}, headers=e),
            409,
            "dependencies_pending",
        )
        err(
            client.post(f"{API}/tasks/{walls['id']}/progress", json={"progress": 10}, headers=e),
            409,
            "has_subtasks",
        )
        ok(
            client.post(
                f"{API}/tasks/{found['id']}/progress",
                json={"progress": 40, "observation": "Fouilles faites"},
                headers=e,
            )
        )
        outbox.outbox.clear()
        detail = ok(
            client.post(
                f"{API}/tasks/{found['id']}/progress",
                json={"progress": 100, "validated": True},
                headers=e,
            )
        )
        assert detail["progress"] == 50.0
        assert any("Avancement" in m.subject for m in outbox.outbox)  # palier de 25 % franchi
        detail = ok(
            client.post(
                f"{API}/tasks/{north['id']}/progress",
                json={"progress": 100, "validated": True},
                headers=e,
            )
        )
        by_name = {t["name"]: t for t in detail["tasks"]}
        assert by_name["Murs"]["progress"] == 50.0 and by_name["Murs"]["status"] == "en_cours"
        assert detail["stages"][0]["progress"] == 75.0 and detail["progress"] == 75.0
        err(client.delete(f"{API}/tasks/{found['id']}", headers=e), 409, "task_started")
        detail = ok(
            client.post(
                f"{API}/tasks/{south['id']}/progress",
                json={"progress": 100, "validated": True},
                headers=e,
            )
        )
        assert detail["progress"] == 100.0
        history = ok(client.get(f"{API}/tasks/{found['id']}/history", headers=actors.client))
        assert [(h["previous_progress"], h["progress"]) for h in history] == [
            (40.0, 100.0),
            (0.0, 40.0),
        ]
        assert history[1]["observation"] == "Fouilles faites"
        assert db.scalar(select(ProgressUpdate.id).where(ProgressUpdate.progress == 40)) is not None

        # RG14 : matériaux.
        mat = {
            "name": "Ciment",
            "unit": "sac",
            "planned_quantity": 100,
            "used_quantity": 120,
            "unit_price": 1500000,
            "task_id": found["id"],
        }
        detail = ok(client.post(f"{API}/projects/{pid}/materials", json=mat, headers=e), 201)
        assert detail["materials"][0]["used_cost"] == 180000000.0
        assert any("budget" in w for w in detail["warnings"])
        err(
            client.delete(
                f"{API}/projects/{pid}/materials/{detail['materials'][0]['id']}", headers=e
            ),
            409,
            "material_used",
        )

        # RG17 : terminer → réception par le client → clôture.
        err(client.post(f"{API}/projects/{pid}/close", headers=e), 409, "reception_required")
        finished = ok(
            client.post(f"{API}/projects/{pid}/transition", json={"action": "terminer"}, headers=e)
        )
        assert finished["status"] == "termine" and finished["actual_end_date"]
        assert not ok(client.get(f"{API}/projects/{pid}", headers=actors.client))["can_receive"]
        from tests.test_handover import ready
        from tests.test_qa_regressions import Site

        site = Site.__new__(Site)
        site.http, site.a, site.pid, site.revision = client, actors, pid, 0
        ready(site)
        assert ok(client.get(f"{API}/projects/{pid}", headers=actors.client))["can_receive"]
        assert (
            client.post(
                f"{API}/projects/{pid}/reception", json={"accepted": True}, headers=e
            ).status_code
            == 403
        )
        assert (
            client.post(
                f"{API}/projects/{pid}/reception", json={"accepted": False}, headers=actors.client
            ).status_code
            == 422
        )
        received = ok(
            client.post(
                f"{API}/projects/{pid}/reception",
                json={"accepted": True, "version": 1, "note": "Conforme"},
                headers=actors.client,
            )
        )
        assert received["status"] == "cloture" and not received["can_manage"]
        assert not received["can_close"]  # vue du client
        assert not ok(client.get(f"{API}/projects/{pid}", headers=e))["can_close"]
        err(
            client.post(f"{API}/projects/{pid}/stages", json={"name": "Après"}, headers=e),
            409,
            "project_locked",
        )
        closed = ok(client.post(f"{API}/projects/{pid}/close", headers=e))
        assert closed["status"] == "cloture" and closed["closed_at"]
        # Un devis accepté ne constitue pas un relevé de coûts.
        reference = db.scalar(select(ReferenceProject).where(ReferenceProject.project_id == pid))
        assert reference is None

    def test_stage_ordering_and_deletion(self, client: TestClient, actors: Actors) -> None:
        project = accepted_project(client, actors)
        pid = project["id"]
        e = actors.engineer
        for stage in project["stages"]:
            ok(client.delete(f"{API}/projects/{pid}/stages/{stage['id']}", headers=e))
        for name in ("A", "B", "C"):
            ok(client.post(f"{API}/projects/{pid}/stages", json={"name": name}, headers=e), 201)
        detail = ok(
            client.post(
                f"{API}/projects/{pid}/stages", json={"name": "Début", "position": 1}, headers=e
            ),
            201,
        )
        assert [s["name"] for s in detail["stages"]] == ["Début", "A", "B", "C"]
        c_id = detail["stages"][3]["id"]
        detail = ok(
            client.put(
                f"{API}/projects/{pid}/stages/{c_id}", json={"name": "C", "position": 2}, headers=e
            )
        )
        assert [s["name"] for s in detail["stages"]] == ["Début", "C", "A", "B"]
        detail = ok(client.delete(f"{API}/projects/{pid}/stages/{c_id}", headers=e))
        assert [(s["name"], s["position"]) for s in detail["stages"]] == [
            ("Début", 1),
            ("A", 2),
            ("B", 3),
        ]

    def test_subtask_rules(self, client: TestClient, actors: Actors, make_user: Any) -> None:
        pid = accepted_project(client, actors)["id"]
        e = actors.engineer
        s1 = ok(client.post(f"{API}/projects/{pid}/stages", json={"name": "S1"}, headers=e), 201)[
            "stages"
        ][0]
        s2 = ok(client.post(f"{API}/projects/{pid}/stages", json={"name": "S2"}, headers=e), 201)[
            "stages"
        ][1]
        url = f"{API}/projects/{pid}/tasks"
        t1 = ok(client.post(url, json={"stage_id": s1["id"], "name": "T1"}, headers=e), 201)[
            "tasks"
        ][0]
        err(
            client.post(
                url, json={"stage_id": s2["id"], "parent_id": t1["id"], "name": "x"}, headers=e
            ),
            400,
            "invalid_parent",
        )
        t2 = next(
            t
            for t in ok(
                client.post(
                    url, json={"stage_id": s1["id"], "parent_id": t1["id"], "name": "T2"}, headers=e
                ),
                201,
            )["tasks"]
            if t["name"] == "T2"
        )
        t3 = next(
            t
            for t in ok(
                client.post(
                    url, json={"stage_id": s1["id"], "parent_id": t2["id"], "name": "T3"}, headers=e
                ),
                201,
            )["tasks"]
            if t["name"] == "T3"
        )
        err(
            client.post(
                url, json={"stage_id": s1["id"], "parent_id": t3["id"], "name": "T4"}, headers=e
            ),
            400,
            "too_deep",
        )
        err(
            client.put(
                f"{API}/tasks/{t1['id']}",
                json={"stage_id": s1["id"], "parent_id": t3["id"], "name": "T1"},
                headers=e,
            ),
            400,
            "invalid_parent",
        )
        err(
            client.put(
                f"{API}/tasks/{t1['id']}", json={"stage_id": s2["id"], "name": "T1"}, headers=e
            ),
            409,
            "has_subtasks",
        )
        # Tâche d'un autre projet : refusée comme parent.
        other = Actors(**{**actors.__dict__})
        other_pid = accepted_project(client, other)["id"]
        other_stage = ok(
            client.post(f"{API}/projects/{other_pid}/stages", json={"name": "Z"}, headers=e), 201
        )["stages"][0]
        err(
            client.post(
                f"{API}/projects/{other_pid}/tasks",
                json={"stage_id": other_stage["id"], "parent_id": t1["id"], "name": "x"},
                headers=e,
            ),
            400,
            "invalid_parent",
        )
        err(
            client.post(url, json={"stage_id": other_stage["id"], "name": "x"}, headers=e),
            400,
            "invalid_stage",
        )
        detail = ok(client.delete(f"{API}/tasks/{t1['id']}", headers=e))
        assert detail["tasks"] == []

    def test_photos(self, client: TestClient, actors: Actors, make_user: Any) -> None:
        import io

        from PIL import Image

        pid = accepted_project(client, actors)["id"]
        e = actors.engineer
        stage = ok(client.post(f"{API}/projects/{pid}/stages", json={"name": "S"}, headers=e), 201)[
            "stages"
        ][0]
        task = ok(
            client.post(
                f"{API}/projects/{pid}/tasks",
                json={"stage_id": stage["id"], "name": "T"},
                headers=e,
            ),
            201,
        )["tasks"][0]
        buffer = io.BytesIO()
        Image.new("RGB", (2400, 1200), "orange").save(buffer, format="JPEG")
        photo = ok(
            client.post(
                f"{API}/tasks/{task['id']}/photos",
                files={"file": ("p.jpg", buffer.getvalue(), "image/jpeg")},
                data={"caption": "Coulage"},
                headers=e,
            ),
            201,
        )
        assert photo["caption"] == "Coulage"
        fake = client.post(
            f"{API}/tasks/{task['id']}/photos",
            files={"file": ("p.jpg", b"<?php echo 1;", "image/jpeg")},
            headers=e,
        )
        err(fake, 422, "invalid_file")
        assert (
            client.post(
                f"{API}/tasks/{task['id']}/photos",
                files={"file": ("p.jpg", buffer.getvalue(), "image/jpeg")},
                headers=actors.client,
            ).status_code
            == 403
        )
        listed = ok(client.get(f"{API}/projects/{pid}/photos", headers=actors.client))
        assert [p["id"] for p in listed] == [photo["id"]]
        file = client.get(f"{API}/projects/{pid}/photos/{photo['id']}/file", headers=actors.client)
        assert file.status_code == 200 and file.headers["content-type"] == "image/webp"
        with Image.open(io.BytesIO(file.content)) as img:
            assert max(img.size) == 1600  # redimensionnée
        assert client.get(f"{API}/projects/{pid}/photos/{photo['id']}/file").status_code == 401
        stranger = auth_headers(client, make_user("CLIENT"))
        assert (
            client.get(
                f"{API}/projects/{pid}/photos/{photo['id']}/file", headers=stranger
            ).status_code
            == 404
        )
        assert (
            client.delete(f"{API}/projects/{pid}/photos/{photo['id']}", headers=e).status_code
            == 204
        )
        assert (
            client.get(
                f"{API}/projects/{pid}/photos/{photo['id']}/file", headers=actors.client
            ).status_code
            == 404
        )

    def test_suspend_resume(self, client: TestClient, actors: Actors) -> None:
        project = accepted_project(client, actors)
        pid = project["id"]
        e = actors.engineer
        err(
            client.post(
                f"{API}/projects/{pid}/transition", json={"action": "suspendre"}, headers=e
            ),
            409,
            "invalid_transition",
        )
        ok(
            client.put(
                f"{API}/projects/{pid}",
                json={"name": "P", "start_date": clock.today().isoformat()},
                headers=e,
            )
        )
        err(
            client.post(f"{API}/projects/{pid}/transition", json={"action": "demarrer"}, headers=e),
            409,
            "no_tasks",
        )
        stage = ok(client.post(f"{API}/projects/{pid}/stages", json={"name": "S"}, headers=e), 201)[
            "stages"
        ][0]
        ok(
            client.post(
                f"{API}/projects/{pid}/tasks",
                json={"stage_id": stage["id"], "name": "T"},
                headers=e,
            ),
            201,
        )
        ok(client.post(f"{API}/projects/{pid}/transition", json={"action": "demarrer"}, headers=e))
        err(
            client.put(
                f"{API}/projects/{pid}", json={"name": "P", "start_date": "2030-01-01"}, headers=e
            ),
            409,
            "already_started",
        )
        assert (
            ok(
                client.post(
                    f"{API}/projects/{pid}/transition",
                    json={"action": "suspendre", "note": "Pluies"},
                    headers=e,
                )
            )["status"]
            == "suspendu"
        )
        assert (
            ok(
                client.post(
                    f"{API}/projects/{pid}/transition", json={"action": "reprendre"}, headers=e
                )
            )["status"]
            == "en_cours"
        )
        assert (
            client.post(
                f"{API}/projects/{pid}/transition", json={"action": "annuler"}, headers=e
            ).status_code
            == 422
        )


class TestServicesCatalog:
    def test_catalog_admin_and_read(self, client: TestClient, actors: Actors) -> None:
        ok(
            client.put(
                f"{API}/admin/matching/engineers/{actors.engineer_account.user.id}/verification",
                json={"status": "verified"},
                headers=actors.admin,
            ),
            204,
        )
        seeded = ok(client.get(f"{API}/services", headers=actors.engineer))
        assert len(seeded) >= 20
        assert client.get(f"{API}/services", headers=actors.client).status_code == 403
        body = {
            "designation": "Forage de puits",
            "category": "Divers",
            "unit": "ml",
            "unit_price": 180000,
        }
        created = ok(client.post(f"{API}/admin/services", json=body, headers=actors.admin), 201)
        err(client.post(f"{API}/admin/services", json=body, headers=actors.admin), 409, "duplicate")
        ok(
            client.put(
                f"{API}/admin/services/{created['id']}",
                json={**body, "active": False},
                headers=actors.admin,
            )
        )
        assert created["id"] not in {
            s["id"] for s in ok(client.get(f"{API}/services", headers=actors.engineer))
        }
        assert created["id"] in {
            s["id"] for s in ok(client.get(f"{API}/admin/services", headers=actors.admin))
        }
        assert (
            client.post(f"{API}/admin/services", json=body, headers=actors.engineer).status_code
            == 403
        )
        err(
            client.put(
                f"{API}/admin/services/00000000-0000-0000-0000-000000000000",
                json=body,
                headers=actors.admin,
            ),
            404,
            "not_found",
        )
