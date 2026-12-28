"""Application explicite et atomique des prédictions d’une tâche, avec données réelles préservées."""

from __future__ import annotations

from decimal import Decimal
from typing import Any
from uuid import UUID

import pytest
from fastapi.testclient import TestClient

from app.ai import predictor
from app.projects.models import Material, Task
from tests.factories import API
from tests.test_workflow import Actors, accepted_project, ok
from tests.test_workflow import actors as workflow_actors

actors = workflow_actors
TASK_INPUT = {
    "task_type": "T03",
    "material_type": "béton dosé à 350 kg/m³",
    "stage_code": "E02",
    "work_quantity": 10,
    "workers": 6,
    "hours_per_day": 8,
}
RESULT = {
    "unit": "m³",
    "labour_hours": 96,
    "duration_days": 2,
    "materials": [{"code": "cement", "label": "Ciment", "unit": "kg", "quantity": 350}],
    "warnings": [],
    "notice": "Modèle expérimental.",
}


@pytest.fixture
def dossier(
    client: TestClient, actors: Actors, monkeypatch: pytest.MonkeyPatch
) -> tuple[str, str, str]:
    from app.ai import catalog

    TASK_INPUT["material_type"] = catalog.TASK_MATERIALS["T03"][0]
    TASK_INPUT["stage_code"] = catalog.TASK_STAGES["T03"][0]
    monkeypatch.setattr(predictor, "predict_task", lambda _: RESULT)
    monkeypatch.setattr(
        predictor, "predict_stage", lambda _: {"duration_days": 4, "warnings": [], "notice": "ML04"}
    )
    p = accepted_project(client, actors)
    path = f"{API}/projects/{p['id']}"
    stage = ok(
        client.post(path + "/stages", json={"name": "Fondations"}, headers=actors.engineer), 201
    )["stages"][0]["id"]
    task = ok(
        client.post(
            path + "/tasks",
            json={"stage_id": stage, "name": "Béton", "duration_days": 3, "planned_workers": 4},
            headers=actors.engineer,
        ),
        201,
    )["tasks"][0]["id"]
    return path, task, stage


def estimate(client: TestClient, actors: Actors, path: str, task: str) -> dict[str, Any]:
    return ok(
        client.post(
            path + "/estimates",
            json={"kind": "task", "target_id": task, "parameters": TASK_INPUT},
            headers=actors.engineer,
        ),
        201,
    )


def test_apply_preserves_actuals_prices_and_deduplicates(
    client: TestClient, actors: Actors, dossier: tuple[str, str, str]
):
    path, tid, _ = dossier
    material = Material(
        project_id=UUID(path.split("/")[-1]),
        task_id=UUID(tid),
        name="Ciment",
        unit="kg",
        planned_quantity=Decimal(100),
        used_quantity=Decimal(20),
        unit_price=Decimal(500),
        note="Facture conservée",
    )
    actors.db.add(material)
    actors.db.commit()
    e = estimate(client, actors, path, tid)
    cost = e["result"].pop("cost")
    assert e["result"] == RESULT and "ML05" in e["model_version"]
    assert cost["total_mga"] == cost["labour_mga"] + cost["materials_mga"] > 0
    assert ok(client.get(path, headers=actors.engineer))["tasks"][0]["duration_days"] == 3
    body = {
        "duration_days": 2.5,
        "planned_workers": 7,
        "materials": [{"code": "cement", "quantity": 340}],
    }
    updated = ok(
        client.post(path + f"/estimates/{e['id']}/apply", json=body, headers=actors.engineer)
    )
    assert (
        updated["tasks"][0]["duration_days"] == 2.5 and updated["tasks"][0]["planned_workers"] == 7
    )
    assert updated["tasks"][0]["start_date"] is None
    assert len(updated["materials"]) == 1
    m = updated["materials"][0]
    assert (m["planned_quantity"], m["used_quantity"], m["unit_price"], m["note"]) == (
        340,
        20,
        500,
        "Facture conservée",
    )
    saved = ok(client.get(path + "/estimates", headers=actors.engineer))[0]
    assert saved["status"] == "applied" and saved["retained"]["duration_days"] == "2.5"
    assert (
        client.post(
            path + f"/estimates/{e['id']}/apply", json=body, headers=actors.engineer
        ).status_code
        == 409
    )
    again = estimate(client, actors, path, tid)
    again_body = {"materials": [{"code": "cement", "quantity": 360}]}
    assert (
        len(
            ok(
                client.post(
                    path + f"/estimates/{again['id']}/apply",
                    json=again_body,
                    headers=actors.engineer,
                )
            )["materials"]
        )
        == 1
    )


def test_stale_and_invalid_application_are_atomic(
    client: TestClient, actors: Actors, dossier: tuple[str, str, str]
):
    path, tid, _ = dossier
    e = estimate(client, actors, path, tid)
    task = actors.db.get(Task, UUID(tid))
    task.planned_workers = 8
    actors.db.commit()
    response = client.post(
        path + f"/estimates/{e['id']}/apply", json={"duration_days": 1}, headers=actors.engineer
    )
    assert response.status_code == 409 and response.json()["error"]["code"] == "estimate_stale"
    fresh = estimate(client, actors, path, tid)
    response = client.post(
        path + f"/estimates/{fresh['id']}/apply",
        json={"duration_days": 1, "materials": [{"code": "forged", "quantity": 1}]},
        headers=actors.engineer,
    )
    assert response.status_code == 400
    current = ok(client.get(path, headers=actors.engineer))
    assert current["tasks"][0]["duration_days"] == 3 and current["materials"] == []


def test_started_tasks_can_be_estimated_but_not_applied(
    client: TestClient, actors: Actors, dossier: tuple[str, str, str]
):
    path, tid, _ = dossier
    task = actors.db.get(Task, UUID(tid))
    task.progress = 10
    task.status = "en_cours"
    actors.db.commit()
    e = estimate(client, actors, path, tid)
    r = client.post(
        path + f"/estimates/{e['id']}/apply", json={"duration_days": 1}, headers=actors.engineer
    )
    assert r.status_code == 409 and r.json()["error"]["code"] == "task_started"


def test_permissions_and_cancelled_project(
    client: TestClient, actors: Actors, dossier: tuple[str, str, str], make_user: Any
):
    from tests.factories import auth_headers

    path, tid, _ = dossier
    other = auth_headers(client, make_user("ENGINEER", with_mfa=True, verified=True))
    for who, status in [(actors.client, 403), (actors.admin, 403), (other, 404)]:
        assert (
            client.post(
                path + "/estimates",
                json={"kind": "task", "target_id": tid, "parameters": TASK_INPUT},
                headers=who,
            ).status_code
            == status
        )
    assert client.get(path + "/estimates", headers=actors.client).status_code == 403
    e = estimate(client, actors, path, tid)
    ok(client.post(path + "/cancel", json={"reason": "Abandon"}, headers=actors.admin))
    assert ok(client.get(path + "/estimates", headers=actors.engineer))[0]["id"] == e["id"]
    assert (
        client.post(
            path + f"/estimates/{e['id']}/apply", json={"duration_days": 1}, headers=actors.engineer
        ).status_code
        == 409
    )
    assert (
        client.post(
            path + "/estimates",
            json={"kind": "task", "target_id": tid, "parameters": TASK_INPUT},
            headers=actors.engineer,
        ).status_code
        == 409
    )


def test_stage_comparison_and_unavailable_model(
    client: TestClient,
    actors: Actors,
    dossier: tuple[str, str, str],
    monkeypatch: pytest.MonkeyPatch,
):
    path, tid, sid = dossier
    body = {
        "kind": "stage",
        "target_id": sid,
        "parameters": {"stage_code": "E02", "tasks": 1, "surface_m2": 110, "num_floors": 1},
    }
    e = ok(client.post(path + "/estimates", json=body, headers=actors.engineer), 201)
    assert e["kind"] == "stage" and e["result"]["duration_days"] == 4
    assert (
        client.post(
            path + f"/estimates/{e['id']}/apply", json={"duration_days": 1}, headers=actors.engineer
        ).status_code
        == 409
    )

    def unavailable(_: Any):
        raise predictor.ModelUnavailableError("missing")

    monkeypatch.setattr(predictor, "predict_task", unavailable)
    r = client.post(
        path + "/estimates",
        json={"kind": "task", "target_id": tid, "parameters": TASK_INPUT},
        headers=actors.engineer,
    )
    assert r.status_code == 503
    assert len(ok(client.get(path + "/estimates", headers=actors.engineer))) == 1


def test_archived_task_keeps_only_history(
    client: TestClient, actors: Actors, dossier: tuple[str, str, str]
):
    path, tid, _ = dossier
    saved = estimate(client, actors, path, tid)
    task = actors.db.get(Task, UUID(tid))
    task.archive_reason = "Hors périmètre"
    actors.db.commit()
    for route, body in [
        ("/estimates", {"kind": "task", "target_id": tid, "parameters": TASK_INPUT}),
        (f"/estimates/{saved['id']}/apply", {"duration_days": 1}),
    ]:
        response = client.post(path + route, json=body, headers=actors.engineer)
        assert response.status_code == 409
        assert response.json()["error"]["code"] == "task_archived"
    assert ok(client.get(path + "/estimates", headers=actors.engineer))[0]["id"] == saved["id"]


def test_v03_history(client: TestClient, actors: Actors, dossier: tuple[str, str, str]) -> None:
    import hashlib

    from app.ai import v03

    path, task, _ = dossier
    body = {"kind": "task", "target_id": task, "parameters": {**TASK_INPUT, "engine": "v03"}}
    saved = ok(client.post(path + "/estimates", json=body, headers=actors.engineer), 201)
    assert saved["parameters"]["engine"] == "v03"
    assert saved["model_version"] == "V03:" + ";".join(
        f"{code}:{hashlib.sha256(v03.path(code).read_bytes()).hexdigest()[:16]}"
        for code in ("ML05", "ML06")
    )


def test_daily_output_and_plan_measurements(
    client: TestClient, actors: Actors, dossier: tuple[str, str, str]
) -> None:
    """Rendement et métré sont des calculs : l'historique garde la saisie sans citer ML05."""
    path, task, _ = dossier
    body = {"kind": "task", "target_id": task, "parameters": {**TASK_INPUT, "daily_output": 5}}
    saved = ok(client.post(path + "/estimates", json=body, headers=actors.engineer), 201)
    assert saved["parameters"]["daily_output"] == 5
    assert "ML05" not in saved["model_version"]

    measured = {"task_type": "T04", "measurements": {"wall_length": 20, "wall_height": 3}}
    out = ok(client.post("/api/v1/ai/quantity", json=measured, headers=actors.engineer))
    assert (out["quantity"], out["method"], out["formula"]) == (60, "metre", "20 m × 3 m")
    del measured["measurements"]["wall_height"]  # type: ignore[attr-defined]
    refused = client.post("/api/v1/ai/quantity", json=measured, headers=actors.engineer)
    assert refused.status_code == 400
    assert refused.json()["error"]["code"] == "incomplete_measurements"
    fields = ok(client.get("/api/v1/ai/catalog"))["task_measurements"]
    assert [f["name"] for f in fields["T04"]] == ["wall_length", "wall_height", "openings"]
