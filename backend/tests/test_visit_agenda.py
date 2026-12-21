"""Agenda réel, confidentialité des participants et ouverture de l'étude après visite."""

from datetime import datetime, time, timedelta
from typing import Any
from uuid import UUID

from fastapi.testclient import TestClient

from app.construction import visits
from app.construction.models import ConstructionRequest
from app.core import clock
from tests.factories import API, auth_headers, next_visit
from tests.test_planning_visit import assigned
from tests.test_workflow import Actors, actors, err, ok, visit_started

__all__ = ["actors"]


def test_agenda_reservations_contacts_and_permissions(
    client: TestClient, actors: Actors, make_user: Any
) -> None:
    first, second = assigned(client, actors), assigned(client, actors)
    at = next_visit()
    ok(
        client.put(
            f"{API}/demands/{first}/visit",
            json={"planned_at": at.isoformat()},
            headers=actors.engineer,
        )
    )
    path = f"{API}/demands/{second}/visit/availability"
    params = {"start": at.date().isoformat()}
    agenda = ok(client.get(path, params=params, headers=actors.engineer))
    day = agenda["days"][0]
    booking = day["bookings"][0]
    assert booking["request_id"] == first
    assert booking["client"]["email"] == actors.client_account.email
    assert booking["address"] and booking["title"]
    assert day["slots"][0]["reason"] == "occupied"
    assert any(s["available"] for s in day["slots"])
    err(
        client.put(
            f"{API}/demands/{second}/visit",
            json={"planned_at": (at + timedelta(minutes=30)).isoformat()},
            headers=actors.engineer,
        ),
        409,
        "visit_conflict",
    )
    stranger = auth_headers(client, make_user("ENGINEER", with_mfa=True, verified=True))
    assert client.get(path, params=params, headers=stranger).status_code == 404
    assert client.get(path, params=params, headers=actors.client).status_code == 403
    assert client.get(path, params=params, headers=actors.admin).status_code == 403
    contact = f"{API}/demands/{second}/people/client"
    assert ok(client.get(contact, headers=actors.engineer))["email"] == actors.client_account.email
    assert client.get(contact, headers=stranger).status_code == 404
    assert ok(client.get(f"{API}/demands/{second}/people/engineer", headers=actors.client))[
        "id"
    ] == str(actors.engineer_account.user.id)


def test_working_hours_saturday_sunday_holiday_and_lunch(
    client: TestClient, actors: Actors
) -> None:
    did = assigned(client, actors)
    at = next_visit()
    path = f"{API}/demands/{did}/visit"
    for hour in (7, 11, 12, 13, 16, 17):
        invalid = at.replace(hour=hour)
        err(
            client.put(path, json={"planned_at": invalid.isoformat()}, headers=actors.engineer),
            400,
            "outside_working_hours",
        )
    day = at.date()
    while day.weekday() != 5 or not visits.working_day(day):
        day += timedelta(days=1)
    saturday = datetime.combine(day, time(8), clock.MADAGASCAR)
    ok(client.put(path, json={"planned_at": saturday.isoformat()}, headers=actors.engineer))
    sunday = saturday + timedelta(days=1)
    err(
        client.put(path, json={"planned_at": sunday.isoformat()}, headers=actors.engineer),
        400,
        "outside_working_hours",
    )
    holiday = datetime(clock.today().year + 1, 1, 1, 8, tzinfo=clock.MADAGASCAR)
    err(
        client.put(path, json={"planned_at": holiday.isoformat()}, headers=actors.engineer),
        400,
        "outside_working_hours",
    )


def test_study_requires_visit_infers_date_and_marks_completion(
    client: TestClient, actors: Actors
) -> None:
    did = assigned(client, actors)
    path = f"{API}/demands/{did}"
    body = {"soil_type": "Latérite", "observations": "Terrain stable"}
    err(client.put(f"{path}/study", json=body, headers=actors.engineer), 409, "visit_required")
    at = next_visit()
    future = ok(
        client.put(f"{path}/visit", json={"planned_at": at.isoformat()}, headers=actors.engineer)
    )
    assert not future["study_available"] and future["study"] is None
    legacy = actors.db.get(ConstructionRequest, UUID(did))
    assert legacy is not None
    legacy.visit_completed_at = clock.utcnow()
    actors.db.commit()
    # Une donnée historique de fin ne doit jamais ouvrir une étude avant un rendez-vous futur.
    assert not ok(client.get(path, headers=actors.engineer))["study_available"]
    err(client.put(f"{path}/study", json=body, headers=actors.engineer), 409, "visit_not_started")
    legacy.visit_completed_at = None
    actors.db.commit()
    err(client.put(f"{path}/study", json=body, headers=actors.engineer), 409, "visit_not_started")
    err(
        client.post(f"{path}/study/validate", json={"feasible": True}, headers=actors.engineer),
        409,
        "visit_not_started",
    )
    visit_started(actors, did)
    req = actors.db.get(ConstructionRequest, UUID(did))
    expected = req.visit_planned_at.astimezone(clock.MADAGASCAR).date().isoformat()
    saved = ok(client.put(f"{path}/study", json=body, headers=actors.engineer))
    assert saved["study"]["visit_date"] == expected
    assert saved["visit_completed_at"] and saved["study_available"]
    completed = saved["visit_completed_at"]
    again = ok(client.put(f"{path}/study", json=body, headers=actors.engineer))
    assert again["visit_completed_at"] == completed
    err(
        client.put(f"{path}/visit", json={"planned_at": None}, headers=actors.engineer),
        409,
        "visit_completed",
    )
    assert ok(client.get(path, headers=actors.client))["visit_completed_at"] == completed
    assert ok(client.get(path, headers=actors.client))["study"] is None
    final = ok(
        client.post(f"{path}/study/validate", json={"feasible": True}, headers=actors.engineer)
    )
    assert final["study"]["status"] == "validee"
