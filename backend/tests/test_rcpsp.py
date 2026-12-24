"""Scénarios RCPSP sur le même dossier et les mêmes permissions que le planning."""

from datetime import date
from decimal import Decimal
from uuid import UUID

import pytest
from fastapi.testclient import TestClient

from app.core import clock
from app.projects.models import LaborAssignment, Project, Task, TaskDependency
from tests import test_project_estimates as fixtures
from tests.test_workflow import Actors, ok

actors = fixtures.actors
dossier = fixtures.dossier


@pytest.fixture
def chantier(
    actors: Actors, dossier: tuple[str, str, str], monkeypatch: pytest.MonkeyPatch
) -> tuple[str, Task, Task]:
    monkeypatch.setattr(clock, "today", lambda: date(2027, 2, 1))
    path, tid, stage = dossier
    db = actors.db
    a = db.get_one(Task, UUID(tid))
    project = db.get_one(Project, a.project_id)
    project.workforce_capacity = 6
    project.start_date = date(2027, 2, 1)
    project.planned_end_date = date(2027, 2, 4)
    b = Task(
        name="Murs",
        project_id=a.project_id,
        stage_id=UUID(stage),
        position=2,
        duration_days=Decimal(2),
        planned_workers=2,
    )
    db.add(b)
    db.commit()
    return path + "/planning/scenarios", a, b


def test_scenarios(client: TestClient, actors: Actors, chantier: tuple[str, Task, Task]) -> None:
    path, a, b = chantier
    eng = actors.engineer
    for profile in (actors.client, actors.admin):
        assert client.post(path, json={}, headers=profile).status_code == 403

    def run(**kwargs: object) -> dict:
        return ok(client.post(path, json=kwargs, headers=eng), 201)

    fast = run()
    assert fast["result"]["after"]["days"] == 3
    assert fast["result"]["after"]["peak"] == 6
    cheap = run(objective="cost", daily_cost=100, mobilization_cost=1000)
    assert cheap["result"]["after"]["cost"] == 4500
    assert cheap["result"]["after"]["late_days"] == 1
    assert a.start_date is None and b.start_date is None
    assert len(ok(client.get(path, headers=eng))) == 2

    def apply(s: dict) -> str:
        return f"{path}/{s['id']}/apply"

    assert client.post(apply(cheap), headers=actors.client).status_code == 403
    updated = ok(client.post(apply(cheap), headers=eng))
    assert updated["planned_end_date"] == "2027-02-05"
    assert client.post(apply(cheap), headers=eng).status_code == 409
    assert client.post(apply(fast), headers=eng).json()["error"]["code"] == "scenario_stale"
    assert any(s["applied_at"] for s in ok(client.get(path, headers=eng)))


def test_constraints(client: TestClient, actors: Actors, chantier: tuple[str, Task, Task]) -> None:
    path, a, b = chantier
    db = actors.db
    for task in (a, b):
        db.add(
            LaborAssignment(
                task_id=task.id,
                worker="Hery",
                qualification="Maçon",
                unit="jour",
                planned=2,
                rate=100,
            )
        )
    db.commit()

    def run(**options: object):
        return client.post(path, json=options, headers=actors.engineer)

    absent = {"unavailable": 3, "start": "2027-02-01", "end": "2027-02-02"}
    result = ok(run(capacity=4, shortages=[dict(absent, unavailable=4)]), 201)["result"]
    assert result["after"]["finish"] == "2027-02-09"
    assert result["after"]["cost"] == 400
    for options in (
        {"capacity": 4, "shortages": [dict(absent, unavailable=5)]},
        {"capacity": 3},
        {"deadline": "2027-02-04", "capacity": 4},
    ):
        assert run(**options).json()["error"]["code"] == "planning_infeasible"
    a.start_date = date(2027, 2, 1)
    a.end_date = date(2027, 2, 3)
    db.commit()
    assert run(locked=[str(a.id)], shortages=[absent]).status_code == 409
    assert run(unknown=True).status_code == 422
    db.add(TaskDependency(task_id=b.id, depends_on_id=a.id))
    db.commit()
    changes = ok(run(delays={str(a.id): 2}, locked=[str(a.id)]), 201)["result"]["changes"]
    assert changes[1]["proposed_start"] == "2027-02-08"
    assert all(c["critical"] for c in changes)


def test_groups_and_progress(
    client: TestClient, actors: Actors, chantier: tuple[str, Task, Task]
) -> None:
    path, a, b = chantier
    db = actors.db
    group = Task(name="Groupe", project_id=a.project_id, stage_id=a.stage_id, position=1)
    db.add(group)
    db.flush()
    a.parent_id = group.id
    a.status = "terminee"
    a.progress = Decimal(100)
    a.start_date = date(2027, 2, 1)
    a.end_date = date(2027, 2, 3)
    db.add(TaskDependency(task_id=b.id, depends_on_id=group.id))
    db.commit()
    scenario = ok(client.post(path, json={}, headers=actors.engineer), 201)
    after = ok(client.post(f"{path}/{scenario['id']}/apply", headers=actors.engineer))
    dates = {t["name"]: t["end_date"] for t in after["tasks"]}
    assert dates["Béton"] == dates["Groupe"] == "2027-02-03"
    assert dates["Murs"] == "2027-02-05"


def test_replan_and_milestone(
    client: TestClient, actors: Actors, chantier: tuple[str, Task, Task]
) -> None:
    path, a, b = chantier
    db = actors.db
    a.start_date = date(2027, 1, 25)
    a.end_date = date(2027, 1, 27)
    a.progress = Decimal(50)
    a.status = "en_cours"
    b.duration_days = Decimal(0)
    db.add(TaskDependency(task_id=b.id, depends_on_id=a.id))
    db.add(
        LaborAssignment(
            task_id=a.id, worker="Hery", qualification="Maçon", unit="jour", planned=2, rate=100
        )
    )
    db.commit()
    absent = {"unavailable": 3, "start": "2027-02-01", "end": "2027-02-02"}
    result = ok(
        client.post(path, json={"shortages": [absent, absent]}, headers=actors.engineer), 201
    )
    first, last = result["result"]["changes"]
    assert first["proposed_start"] == "2027-01-25"
    assert first["resume"] == "2027-02-03"
    assert first["proposed_end"] == last["proposed_start"] == last["proposed_end"] == "2027-02-04"
    a.progress = Decimal(75)
    db.commit()
    assert client.post(f"{path}/{result['id']}/apply", headers=actors.engineer).status_code == 409


def test_locked_project_and_invalid_settings(
    client: TestClient, actors: Actors, chantier: tuple[str, Task, Task]
) -> None:
    path, a, _ = chantier
    eng = actors.engineer
    for invalid in (
        {"objective": "cost"},
        {"shortages": [{"unavailable": 1, "start": "2027-02-03", "end": "2027-02-01"}]},
    ):
        assert client.post(path, json=invalid, headers=eng).status_code == 422
    assert client.post(path, json={"locked": [str(a.id)]}, headers=eng).status_code == 409
    assert client.post(path, json={"skills": {"Maçon": 3}}, headers=eng).status_code == 422
    scenario = ok(client.post(path, json={"objective": "resources"}, headers=eng), 201)
    assert scenario["result"]["after"]["peak"] == 4
    actors.db.get_one(Project, a.project_id).status = "termine"
    actors.db.commit()
    assert client.post(path, json={}, headers=eng).status_code == 409
    assert client.post(f"{path}/{scenario['id']}/apply", headers=eng).status_code == 409
    assert client.get(path, headers=eng).status_code == 200


def test_numeric_replanning(
    client: TestClient, actors: Actors, chantier: tuple[str, Task, Task]
) -> None:
    path, a, _ = chantier
    headers = actors.engineer
    data = {
        "capacity": 6,
        "incidents": [{"task_id": str(a.id), "available_on": "2027-02-03", "reason": "Livraison"}],
        "shortages": [{"start": "2027-02-03", "end": "2027-02-04", "unavailable": 3}],
    }
    scenario = ok(client.post(path, json=data, headers=headers), 201)
    result = scenario["result"]
    assert result["changes"][0]["proposed_start"] == "2027-02-05"
    assert all(row["used"] <= row["available"] for row in result["allocation"])
    assert a.start_date is None
    view = ok(client.post(f"{path}/{scenario['id']}/apply", headers=headers))
    assert view["baseline_end_date"] == "2027-02-04"
    assert view["workforce_capacity"] == 6
    assert view["planned_end_date"] == "2027-02-09"
    assert (
        "4 ouvriers"
        in client.post(path, json={"capacity": 2}, headers=headers).json()["error"]["message"]
    )
    assert client.post(path, json={"skills": {"Maçon": 1}}, headers=headers).status_code == 422


def test_material_delay_and_priority(
    client: TestClient, actors: Actors, chantier: tuple[str, Task, Task]
) -> None:
    from app.projects.models import Material

    path, a, b = chantier
    headers = actors.engineer
    cement = Material(
        project_id=a.project_id,
        task_id=a.id,
        name="Ciment",
        unit="sac",
        planned_quantity=Decimal(5),
        unit_price=Decimal(100),
    )
    actors.db.add(cement)
    b.priority = "urgente"
    actors.db.commit()
    plan = ok(client.post(path, json={"capacity": 4}, headers=headers), 201)
    assert plan["result"]["allocation"][0]["tasks"] == [str(b.id)]
    incident = {
        "task_id": str(a.id),
        "material_id": str(cement.id),
        "available_on": "2027-02-06",
        "reason": "Rupture",
    }
    plan = ok(client.post(path, json={"incidents": [incident]}, headers=headers), 201)
    change = plan["result"]["changes"][0]
    assert change["proposed_start"] == "2027-02-08" and "Ciment" in change["reason"]
    assert change["critical"]
    incident["task_id"] = str(b.id)
    assert (
        client.post(path, json={"incidents": [incident]}, headers=headers).json()["error"]["code"]
        == "invalid_material"
    )
    cement.planned_quantity = Decimal(8)
    actors.db.commit()
    assert client.post(f"{path}/{plan['id']}/apply", headers=headers).status_code == 409
