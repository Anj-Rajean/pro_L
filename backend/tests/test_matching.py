"""Les modes convergent sans donner un accès anticipé aux données privées."""

# ruff: noqa: F811 - fixture importée, comme les autres tests métier

from datetime import timedelta
from typing import Any
from uuid import UUID

from fastapi.testclient import TestClient
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.construction.matching import compatibility
from app.construction.models import ConstructionRequest, RequestApplication, RequestAssignment
from app.core import clock
from tests.factories import API, auth_headers
from tests.test_workflow import Actors, actors, err, ok, submit  # noqa: F401


def verify(client: TestClient, a: Actors) -> None:
    ok(
        client.put(
            f"{API}/admin/matching/engineers/{a.engineer_account.user.id}/verification",
            json={"status": "verified"},
            headers=a.admin,
        ),
        204,
    )


def invite(client: TestClient, a: Actors, did: str) -> dict[str, Any]:
    return ok(
        client.post(
            f"{API}/demands/{did}/invitations",
            json={"engineer_id": str(a.engineer_account.user.id)},
            headers=a.client,
        )
    )


def respond(
    client: TestClient, a: Actors, proposal: dict[str, Any], decision: str = "accept"
) -> dict[str, Any]:
    return ok(
        client.post(
            f"{API}/matching/invitations/{proposal['id']}/respond",
            json={"decision": decision},
            headers=a.engineer,
        )
    )


def test_direct_requires_verification_and_confirmation(client: TestClient, actors: Actors) -> None:
    did = submit(client, actors)["id"]
    err(
        client.post(
            f"{API}/demands/{did}/invitations",
            json={"engineer_id": str(actors.engineer_account.user.id)},
            headers=actors.client,
        ),
        400,
        "invalid_engineer",
    )
    verify(client, actors)
    proposal = invite(client, actors, did)
    assert invite(client, actors, did)["id"] == proposal["id"]
    err(client.get(f"{API}/demands/{did}", headers=actors.engineer), 404, "not_found")
    assert ok(client.get(f"{API}/demands/{did}", headers=actors.client))["engineer"] is None
    assert respond(client, actors, proposal)["status"] == "accepted"
    view = ok(client.get(f"{API}/demands/{did}", headers=actors.engineer))
    assert view["status"] == "affectee" and view["assigned_at"]
    err(
        client.post(
            f"{API}/matching/invitations/{proposal['id']}/respond",
            json={"decision": "accept"},
            headers=actors.engineer,
        ),
        409,
        "invitation_closed",
    )


def test_opportunities_privacy_and_provisional_selection(
    client: TestClient, actors: Actors, db: Session
) -> None:
    verify(client, actors)
    did = submit(client, actors, matching_mode="open")["id"]
    [opportunity] = ok(client.get(f"{API}/matching/opportunities", headers=actors.engineer))
    assert opportunity["id"] == did
    features = {
        "surface": 110,
        "levels": 1,
        "rooms": 6,
        "construction_type": "maconnerie_briques",
        "roof_type": "tole",
        "finish_level": "standard",
        "region": "Analamanga",
        "land_area": 400,
        "desired_start": None,
        "house_model": None,
    }
    assert features.items() <= opportunity.items()
    assert not {"client", "email", "phone", "address", "description", "budget"} & opportunity.keys()
    err(client.get(f"{API}/demands/{did}", headers=actors.engineer), 404, "not_found")
    body = {"message": "Je suis disponible pour une visite et une étude du terrain."}
    ok(
        client.post(
            f"{API}/matching/opportunities/{did}/apply", json=body, headers=actors.engineer
        ),
        201,
    )
    err(
        client.post(
            f"{API}/matching/opportunities/{did}/apply", json=body, headers=actors.engineer
        ),
        409,
        "application_exists",
    )
    proposal = invite(client, actors, did)
    application = db.scalar(
        select(RequestApplication).where(RequestApplication.request_id == UUID(did))
    )
    db.refresh(application)
    assert application.status == "selected"
    [invitation] = ok(client.get(f"{API}/matching/invitations", headers=actors.engineer))
    assert invitation["features"] == features
    assert ok(client.get(f"{API}/matching/opportunities", headers=actors.engineer)) == []
    url = f"{API}/matching/opportunities"
    rows = ok(
        client.get(
            url, params={"view": "applications", "q": opportunity["title"]}, headers=actors.engineer
        )
    )
    assert [row["id"] for row in rows] == [did]
    assert (
        ok(
            client.get(
                url,
                params={"view": "applications", "q": "sans résultat 98765"},
                headers=actors.engineer,
            )
        )
        == []
    )
    respond(client, actors, proposal, "decline")
    db.refresh(application)
    assert application.status == "pending"
    assert ok(client.get(f"{API}/matching/opportunities", headers=actors.engineer))[0]["id"] == did
    proposal = invite(client, actors, did)
    respond(client, actors, proposal)
    assert ok(client.get(f"{API}/matching/opportunities", headers=actors.engineer)) == []


def test_expiry_reopens_without_cancelling_request(
    client: TestClient, actors: Actors, db: Session
) -> None:
    verify(client, actors)
    did = submit(client, actors)["id"]
    proposal = invite(client, actors, did)
    row = db.get(RequestAssignment, UUID(proposal["id"]))
    row.expires_at = clock.utcnow() - timedelta(seconds=1)
    db.commit()
    err(
        client.post(
            f"{API}/matching/invitations/{proposal['id']}/respond",
            json={"decision": "accept"},
            headers=actors.engineer,
        ),
        409,
        "invitation_closed",
    )
    row = db.get(RequestAssignment, UUID(proposal["id"]))
    db.refresh(row)
    assert row.status == "expired"
    req = db.get(ConstructionRequest, UUID(did))
    db.refresh(req)
    assert req.status == "soumise" and req.engineer_id is None


def test_change_mode_closes_pending_and_preserves_history(
    client: TestClient, actors: Actors, db: Session
) -> None:
    verify(client, actors)
    did = submit(client, actors)["id"]
    proposal = invite(client, actors, did)
    ok(
        client.post(
            f"{API}/demands/{did}/change-mode", json={"mode": "open"}, headers=actors.client
        ),
        204,
    )
    history = ok(client.get(f"{API}/demands/{did}/invitations", headers=actors.client))
    assert history[0]["id"] == proposal["id"] and history[0]["status"] == "cancelled"
    assert db.get(ConstructionRequest, UUID(did)).engineer_id is None


def test_non_owner_and_unverified_cannot_access_matching(
    client: TestClient, actors: Actors, make_user: Any
) -> None:
    did = submit(client, actors, matching_mode="open")["id"]
    other = auth_headers(client, make_user("CLIENT"))
    for suffix in ("recommendations", "applications", "invitations"):
        assert client.get(f"{API}/demands/{did}/{suffix}", headers=other).status_code == 404
    assert client.get(f"{API}/matching/opportunities", headers=actors.client).status_code == 403
    assert client.get(f"{API}/matching/opportunities", headers=actors.engineer).status_code == 403
    assert (
        client.put(
            f"{API}/admin/matching/engineers/{actors.engineer_account.user.id}/verification",
            json={"status": "verified"},
            headers=actors.engineer,
        ).status_code
        == 403
    )


def test_assisted_renormalizes_and_does_not_assign(client: TestClient, actors: Actors) -> None:
    verify(client, actors)
    did = submit(client, actors, matching_mode="assisted")["id"]
    recommendations = ok(client.get(f"{API}/demands/{did}/recommendations", headers=actors.client))
    assert recommendations
    assert "ratings" in recommendations[0]["missing"]
    assert "ratings" not in recommendations[0]["criteria"]
    assert 0 <= recommendations[0]["score"] <= 100
    assert ok(client.get(f"{API}/demands/{did}", headers=actors.client))["engineer"] is None
    assert (
        compatibility(
            {"availability": 100, "experience": 50},
            {"availability": 0.2, "experience": 0.2, "ratings": 0.6},
        )
        == 75
    )


def test_admin_can_recommend_but_cannot_impose(client: TestClient, actors: Actors) -> None:
    verify(client, actors)
    did = submit(client, actors)["id"]
    body = {"engineer_id": str(actors.engineer_account.user.id)}
    view = ok(client.post(f"{API}/demands/{did}/assign", json=body, headers=actors.admin))
    assert view["engineer"] is None and view["status"] == "soumise"
    assert (
        client.post(f"{API}/demands/{did}/invitations", json=body, headers=actors.admin).status_code
        == 403
    )


def test_moderation_settings_and_capacity(client: TestClient, actors: Actors) -> None:
    verify(client, actors)
    settings = ok(client.get(f"{API}/admin/matching/settings", headers=actors.admin))
    settings["automatic_publication"] = False
    ok(client.put(f"{API}/admin/matching/settings", json=settings, headers=actors.admin))
    did = submit(client, actors, matching_mode="open")["id"]
    assert ok(client.get(f"{API}/matching/opportunities", headers=actors.engineer)) == []
    ok(client.post(f"{API}/demands/{did}/moderation/publish", headers=actors.admin), 204)
    assert ok(client.get(f"{API}/matching/opportunities", headers=actors.engineer))
    settings["proximity"] = 1
    err(
        client.put(f"{API}/admin/matching/settings", json=settings, headers=actors.admin),
        400,
        "invalid_weights",
    )
    ok(
        client.put(
            f"{API}/matching/profile",
            json={"capacity": 1, "intervention_region": "Boeny"},
            headers=actors.engineer,
        ),
        204,
    )
    did2 = submit(client, actors, title="Autre maison à construire")["id"]
    err(
        client.post(
            f"{API}/demands/{did2}/invitations",
            json={"engineer_id": str(actors.engineer_account.user.id)},
            headers=actors.client,
        ),
        400,
        "invalid_engineer",
    )


def test_initial_direct_choice_is_atomic(client: TestClient, actors: Actors) -> None:
    verify(client, actors)
    view = submit(client, actors, selected_engineer_id=str(actors.engineer_account.user.id))
    assert view["engineer"] is None
    [proposal] = ok(client.get(f"{API}/matching/invitations", headers=actors.engineer))
    assert proposal["status"] == "pending" and proposal["request_id"] == view["id"]


def test_expired_opportunity_reappears_and_favorite_is_idempotent(
    client: TestClient, actors: Actors, db: Session
) -> None:
    verify(client, actors)
    did = submit(client, actors, matching_mode="open")["id"]
    for _ in range(2):
        ok(client.put(f"{API}/matching/opportunities/{did}/favorite", headers=actors.engineer), 204)
    rows = ok(client.get(f"{API}/matching/opportunities?view=favorites", headers=actors.engineer))
    assert len(rows) == 1 and rows[0]["favorite"]
    ok(
        client.post(
            f"{API}/matching/opportunities/{did}/apply",
            json={"message": "Je vous propose mes compétences en génie civil."},
            headers=actors.engineer,
        ),
        201,
    )
    proposal = invite(client, actors, did)
    row = db.get(RequestAssignment, UUID(proposal["id"]))
    row.expires_at = clock.utcnow() - timedelta(seconds=1)
    db.commit()
    assert ok(client.get(f"{API}/matching/opportunities", headers=actors.engineer))[0]["id"] == did
    db.refresh(row)
    assert row.status == "expired"


def test_moderation_closes_pending_selection(client: TestClient, actors: Actors) -> None:
    verify(client, actors)
    did = submit(client, actors, matching_mode="open")["id"]
    ok(
        client.post(
            f"{API}/matching/opportunities/{did}/apply",
            json={"message": "Je vous propose mes compétences en génie civil."},
            headers=actors.engineer,
        ),
        201,
    )
    proposal = invite(client, actors, did)
    ok(client.post(f"{API}/demands/{did}/moderation/reject", headers=actors.admin), 204)
    err(
        client.post(
            f"{API}/matching/invitations/{proposal['id']}/respond",
            json={"decision": "accept"},
            headers=actors.engineer,
        ),
        409,
        "invitation_closed",
    )
    assert ok(client.get(f"{API}/matching/opportunities", headers=actors.engineer)) == []


def test_private_questions_and_reports(client: TestClient, actors: Actors, make_user: Any) -> None:
    verify(client, actors)
    did = submit(client, actors, matching_mode="open")["id"]
    message = {"message": "Pouvez-vous préciser la disponibilité du terrain ?"}
    engineer_id = str(actors.engineer_account.user.id)
    path = f"{API}/matching/discussions/{did}/{engineer_id}"
    assert client.get(path, headers=actors.engineer).status_code == 404
    ok(
        client.post(
            f"{API}/matching/opportunities/{did}/apply",
            json={"message": "Je vous propose mes compétences en génie civil."},
            headers=actors.engineer,
        ),
        201,
    )
    ok(client.post(path, json=message, headers=actors.engineer), 204)
    [received] = ok(client.get(path, headers=actors.client))
    assert received["body"] == message["message"]
    other = auth_headers(client, make_user("CLIENT"))
    assert client.get(path, headers=other).status_code == 404
    reason = {"message": "La description nécessite une vérification de la modération."}
    for _ in range(2):
        ok(
            client.post(
                f"{API}/matching/opportunities/{did}/report", json=reason, headers=actors.engineer
            ),
            204,
        )
    [report] = ok(client.get(f"{API}/admin/matching/reports", headers=actors.admin))
    assert report["request_id"] == did
    ok(client.post(f"{API}/demands/{did}/moderation/reject", headers=actors.admin), 204)
    assert ok(client.get(f"{API}/admin/matching/reports", headers=actors.admin)) == []
