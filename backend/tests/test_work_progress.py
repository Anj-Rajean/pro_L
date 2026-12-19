"""Pondération des travaux, réception et sources des mesures."""

from tests.factories import API
from tests.test_qa_regressions import Site, site
from tests.test_workflow import actors, err, ok

__all__ = ["actors", "site"]


def test_weighted_leaves_and_reception(site: Site) -> None:
    site.start_date()
    stage = site.stage()
    parent = site.task(stage, "Lot", duration_days=100)
    ids = [
        site.task(stage, f"T{i}", parent, duration_days=w) for i, w in enumerate([20, 10, 15, 15])
    ]
    site.task(stage, "Étude faite", work_kind="prior_study", duration_days=15)
    site.task(stage, "Contrôle", work_kind="reception", duration_days=5)
    ok(site.go("demarrer"))
    for task, value in zip(ids[:3], [75, 60, 20], strict=True):
        detail = ok(site.progress(task, value))
    assert detail["progress"] == 40
    assert next(t for t in detail["tasks"] if t["id"] == parent)["progress"] == 40
    detail = ok(
        site.http.put(
            f"{API}/tasks/{ids[0]}",
            json={"stage_id": stage, "name": "T0", "parent_id": parent, "duration_days": 80},
            headers=site.a.engineer,
        )
    )
    assert detail["progress"] == 40
    for task in ids:
        ok(site.progress(task, 100))
    assert ok(site.go("terminer"))["progress"] == 100


def test_quantity_is_not_inferred_and_validation_is_explicit(site: Site) -> None:
    site.start_date()
    task = site.task(site.stage(), "Peinture", target_quantity=180, unit="m²", duration_days=5)
    ok(site.go("demarrer"))
    assert ok(site.progress(task, 75))["tasks"][0]["measured_quantity"] is None
    url = f"{API}/tasks/{task}/progress"
    data = ok(site.http.post(url, json={"measured_quantity": 135}, headers=site.a.engineer))
    assert data["tasks"][0]["progress"] == 75
    data = ok(site.http.post(url, json={"measured_quantity": 185}, headers=site.a.engineer))
    assert data["progress"] == 100
    assert data["tasks"][0]["measured_quantity"] == 185
    err(site.go("terminer"), 409, "tasks_unfinished")
    ok(site.http.post(url, json={"progress": 100, "validated": True}, headers=site.a.engineer))
    ok(site.go("terminer"))


def test_no_scope_and_dependencies(site: Site) -> None:
    site.start_date()
    stage = site.stage()
    one = site.task(stage, "Contrôle", work_kind="reception")
    two = site.task(stage, "PV", work_kind="reception")
    ok(site.depends(two, one))
    err(site.http.delete(f"{API}/tasks/{one}", headers=site.a.engineer), 409, "task_linked")
    assert not ok(site.go("demarrer"))["progress_available"]
    err(site.go("terminer"), 409, "tasks_unfinished")


def test_labor_receipts_and_verified_export(site: Site) -> None:
    site.start_date()
    stage = site.stage()
    tid = site.task(stage, "Dalle", target_quantity=20, unit="m²", duration_days=2)
    ok(site.go("demarrer"))
    url = f"{API}/tasks/{tid}/labor"
    body = {
        "worker": "Rakoto",
        "qualification": "Maçon",
        "rate": 30000,
        "unit": "jour",
        "planned": 2,
        "actual": 1,
    }
    assignment = ok(site.http.put(url, json=body, headers=site.a.engineer))["labor"][0]
    updated = ok(
        site.http.put(
            url, json={**body, "id": assignment["id"], "receipt": "J-01"}, headers=site.a.engineer
        )
    )
    assert len(updated["labor"]) == 1 and updated["labor"][0]["actual_cost"] == 30000
    detail = f"{API}/projects/{site.pid}"
    assert ok(site.http.get(detail, headers=site.a.client))["labor"] == []
    ok(site.progress(tid, 10))
    for verified in [False, True]:
        ok(
            site.http.post(
                f"{API}/tasks/{tid}/progress",
                json={"measured_quantity": 5, "verified": verified, "source": "Relevé signé"},
                headers=site.a.engineer,
            )
        )
    observations = ok(site.http.get(f"{detail}/observations", headers=site.a.engineer))
    assert len(observations) == 1 and observations[0]["quantity"] == 5
    assert site.http.get(f"{detail}/observations", headers=site.a.client).status_code == 403


def test_duplicate_stage_and_reorder(site: Site) -> None:
    stage = site.stage()
    site.task(stage, "A", duration_days=1)
    site.task(stage, "B", position=1, duration_days=1)
    detail = ok(
        site.http.post(
            f"{API}/projects/{site.pid}/stages",
            json={"name": "Copie", "duplicate_of": stage},
            headers=site.a.engineer,
        ),
        201,
    )
    target = next(s["id"] for s in detail["stages"] if s["name"] == "Copie")
    assert [t["name"] for t in detail["tasks"] if t["stage_id"] == target] == ["B", "A"]
