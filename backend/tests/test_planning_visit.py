"""Visite technique planifiée, chemin critique et réouverture d'un chantier (API et PostgreSQL)."""

from __future__ import annotations

from datetime import datetime, timedelta
from typing import Any

import pytest
from fastapi.testclient import TestClient

from app.core import clock
from app.notifications.email import MemoryEmailSender
from tests.factories import API, auth_headers
from tests.test_qa_regressions import Site, site  # noqa: F401
from tests.test_workflow import Actors, actors, err, ok, submit  # noqa: F401


def assigned(client: TestClient, a: Actors) -> str:
    did = submit(client, a)["id"]
    body = {"engineer_id": str(a.engineer_account.user.id)}
    ok(client.post(f"{API}/demands/{did}/assign", json=body, headers=a.admin))
    return did


def test_visit_lifecycle(
    client: TestClient,
    actors: Actors,  # noqa: F811
    outbox: MemoryEmailSender,
    make_user: Any,
) -> None:
    did = assigned(client, actors)
    url = f"{API}/demands/{did}/visit"
    at = clock.utcnow() + timedelta(days=3)

    def plan(value: Any, headers: dict[str, str] = actors.engineer, target: str = url) -> Any:
        body = {"planned_at": value.isoformat() if value else None}
        return client.put(target, json=body, headers=headers)

    err(plan(clock.utcnow() - timedelta(hours=1)), 400, "invalid_date")
    err(plan(clock.utcnow() + timedelta(days=400)), 400, "invalid_date")
    naive = {"planned_at": "2030-01-01T10:00"}  # sans fuseau : ambigu
    assert client.put(url, json=naive, headers=actors.engineer).status_code == 422
    assert plan(at, actors.client).status_code == 403
    other = auth_headers(client, make_user("ENGINEER", with_mfa=True))
    assert plan(at, other).status_code == 404

    view = ok(plan(at))
    assert view["visit_planned_at"] and view["status"] == "affectee"
    assert view["events"][-1]["note"].startswith("Visite technique prévue le ")
    assert outbox.outbox[-1].to == actors.client_account.email
    count = len(outbox.outbox)
    ok(plan(at))  # inchangé : ni historique ni email en double
    assert len(outbox.outbox) == count

    second = f"{API}/demands/{assigned(client, actors)}/visit"
    err(plan(at + timedelta(minutes=90), target=second), 409, "visit_conflict")
    ok(plan(at + timedelta(hours=2), target=second))

    new_time = at - timedelta(days=1)
    moved = ok(plan(new_time))
    assert "reportée au" in moved["events"][-1]["note"]
    # Le client voit le rendez-vous.
    seen = ok(client.get(f"{API}/demands/{did}", headers=actors.client))
    # PostgreSQL peut restituer le même instant avec le décalage local au lieu de UTC.
    assert datetime.fromisoformat(moved["visit_planned_at"]) == new_time
    assert datetime.fromisoformat(seen["visit_planned_at"]) == new_time
    assert ok(plan(None))["visit_planned_at"] is None


def test_visit_cleared_on_reassignment_and_closed_after_study(
    client: TestClient,
    actors: Actors,  # noqa: F811
    make_user: Any,
) -> None:
    did = assigned(client, actors)
    at = {"planned_at": (clock.utcnow() + timedelta(days=2)).isoformat()}
    ok(client.put(f"{API}/demands/{did}/visit", json=at, headers=actors.engineer))
    new = make_user("ENGINEER", with_mfa=True)
    body = {"engineer_id": str(new.user.id)}
    view = ok(client.post(f"{API}/demands/{did}/assign", json=body, headers=actors.admin))
    assert view["visit_planned_at"] is None
    ok(client.post(f"{API}/demands/{did}/cancel", json={"reason": "Abandon"}, headers=actors.admin))
    err(
        client.put(f"{API}/demands/{did}/visit", json=at, headers=auth_headers(client, new)),
        409,
        "study_closed",
    )


def test_critical_path_reference_case(site: Site, make_user: Any) -> None:  # noqa: F811
    url = f"{API}/projects/{site.pid}/critical-path"

    def path(headers: dict[str, str] = site.a.engineer) -> Any:
        return ok(site.http.get(url, headers=headers))

    assert path()["tasks"] == []
    stage = site.stage()
    ids = {
        n: site.task(stage, n, duration_days=d) for n, d in zip("ABCD", (3, 5, 8, 4), strict=True)
    }
    ids["E"] = site.task(stage, "E")
    for task, deps in (("B", "A"), ("C", "B"), ("D", "B"), ("E", "CD")):
        ok(site.depends(ids[task], *(ids[d] for d in deps)))
    incomplete = path()
    assert incomplete["missing"] == ["E"] and incomplete["total_days"] is None

    ok(
        site.http.put(
            f"{API}/tasks/{ids['E']}",
            json={"stage_id": stage, "name": "E", "duration_days": 3},
            headers=site.a.engineer,
        )
    )
    result = path(site.a.client)  # le client peut consulter
    assert result["total_days"] == 19 and result["end_date"] is None
    assert [t["name"] for t in result["tasks"] if t["critical"]] == ["A", "B", "C", "E"]
    assert {t["name"]: t["total_float"] for t in result["tasks"]}["D"] == 4

    body = {"name": "Maison", "start_date": "2027-01-04"}
    ok(site.http.put(f"{API}/projects/{site.pid}", json=body, headers=site.a.engineer))
    dated = path()
    assert (dated["start_date"], dated["end_date"]) == ("2027-01-04", "2027-01-28")
    stranger = auth_headers(site.http, make_user("CLIENT"))
    assert site.http.get(url, headers=stranger).status_code == 404


@pytest.mark.parametrize("value", [-1, 1001, 1.234])
def test_invalid_durations(site: Site, value: float) -> None:  # noqa: F811
    assert site.task_response(site.stage(), "X", duration_days=value).status_code == 422


def test_reopen_and_status_history(site: Site) -> None:  # noqa: F811
    site.start_date()
    stage = site.stage()
    task = site.task(stage, "Murs")
    assert ok(site.go("demarrer"))["actual_start_date"] == clock.today().isoformat()
    err(site.go("rouvrir"), 409, "invalid_transition")
    ok(site.progress(task, 100))
    done = ok(site.go("terminer"))
    assert done["can_reopen"] and not done["can_manage"] and done["actual_end_date"]
    reopened = ok(site.go("rouvrir"))
    assert reopened["status"] == "en_cours" and reopened["actual_end_date"] is None
    ok(site.progress(task, 80))
    history = ok(site.http.get(f"{API}/tasks/{task}/history", headers=site.a.engineer))
    assert {(h["previous_status"], h["status"]) for h in history} == {
        ("a_faire", "terminee"),
        ("terminee", "en_cours"),
    }
    ok(site.progress(task, 100))
    ok(site.go("terminer"))
    ok(site.receive())
    err(site.go("rouvrir"), 409, "invalid_transition")
