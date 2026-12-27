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


def test_progress_report_and_delay(site: Site) -> None:
    from datetime import timedelta

    from app.core import clock

    site.start_date()
    task = site.task(
        site.stage(), "Murs & sols", duration_days=5, start_date=clock.today().isoformat()
    )
    ok(site.go("demarrer"))
    base = f"{API}/projects/{site.pid}/progress-report"
    url = f"{API}/tasks/{task}/progress"
    for delay in (True, False):
        ok(
            site.http.post(
                url,
                headers=site.a.engineer,
                json={
                    "progress": 35,
                    "delay": delay,
                    "observation": "Pluie" if delay else "Reprise",
                },
            )
        )
        result = ok(site.http.get(base, headers=site.a.client))
        assert result["summary"]["actual"] == 35
        assert result["tasks"][0]["delay"] == ("Pluie" if delay else None)
        assert result["summary"]["gap"] == 35 - result["summary"]["planned"]
        assert result["curve"][-1] == result["summary"]
        pdf = site.http.get(base + "/pdf", headers=site.a.client)
        assert pdf.content.startswith(b"%PDF")
    events = ok(site.http.get(f"{API}/projects/{site.pid}/history", headers=site.a.client))
    assert next(e["detail"] for e in events if e["incident"]) == "Reprise"
    yesterday = clock.today() - timedelta(days=1)
    assert (
        ok(site.http.get(f"{base}?day={yesterday}", headers=site.a.client))["summary"]["actual"]
        == 0
    )
    err(
        site.http.get(f"{base}?day={clock.today() + timedelta(days=1)}", headers=site.a.client),
        400,
        "future_report",
    )


def test_delay_lifecycle_and_blocked_report(site: Site) -> None:
    site.start_date()
    task = site.task(site.stage(), "Enduit")
    ok(site.go("demarrer"))
    base = f"{API}/projects/{site.pid}/progress-report"
    url = f"{API}/tasks/{task}"
    headers = site.a.engineer
    signal = {"progress": 20, "delay": True, "observation": "Pluie"}
    opened = ok(site.http.post(url + "/progress", headers=headers, json=signal))
    active = opened["tasks"][0]["active_delay"]
    assert active["reason"] == "Pluie"
    assert ok(site.progress(task, 20.5))["tasks"][0]["active_delay"] == active
    err(site.http.post(url + "/progress", headers=headers, json=signal), 409, "delay_conflict")
    ok(site.http.put(url + "/blocked", headers=headers, json={"blocked": True, "reason": "Orage"}))
    err(site.progress(task, 60), 409, "task_blocked")
    item = ok(site.http.get(base, headers=site.a.client))["tasks"][0]
    assert (item["blocked"], item["delay"], item["actual"]) == ("Orage", "Pluie", 20.5)
    assert item["planned"] is None and item["gap"] is None
    ok(
        site.http.put(
            url + "/blocked", headers=headers, json={"blocked": False, "reason": "Accès rétabli"}
        )
    )
    assert ok(site.progress(task, 100))["tasks"][0]["active_delay"] is None
    item = ok(site.http.get(base, headers=site.a.client))["tasks"][0]
    assert (item["blocked"], item["delay"], item["actual"]) == (None, None, 100)


def test_delay_resolution_invalidates_scenario_without_progress_change(site: Site) -> None:
    from app.core import clock

    site.start_date()
    task = site.task(site.stage(), "Murs", duration_days=4, planned_workers=3)
    ok(site.go("demarrer"))
    path = f"{API}/projects/{site.pid}/planning/scenarios"
    headers = site.a.engineer
    progress = f"{API}/tasks/{task}/progress"
    reason = "Pluie " * 60 + "persistante"
    opened = ok(
        site.http.post(
            progress,
            headers=headers,
            json={
                "progress": 25,
                "delay": True,
                "observation": reason,
            },
        )
    )
    body = {
        "capacity": 3,
        "incidents": [
            {"task_id": task, "reason": reason, "available_on": clock.today().isoformat()}
        ],
    }
    simulation = ok(site.http.post(path, headers=headers, json=body), 201)
    assert simulation["snapshot"]["tasks"][0]["active_delay"] == opened["tasks"][0]["active_delay"]
    ok(
        site.http.post(
            progress,
            headers=headers,
            json={
                "progress": 25,
                "delay": False,
                "observation": "Reprise",
            },
        )
    )
    err(site.http.post(f"{path}/{simulation['id']}/apply", headers=headers), 409, "scenario_stale")


def test_stage_delay_scope_and_resolution(site: Site) -> None:
    from datetime import timedelta

    from app.core import clock

    site.start_date()
    stage = site.stage()
    parent = site.task(stage, "Lot")
    a = site.task(stage, "Nord", parent, duration_days=2)
    b = site.task(stage, "Sud", parent, duration_days=2)
    other = site.task(site.stage("Second œuvre"), "Peinture", duration_days=1)
    path = f"{API}/projects/{site.pid}/stages/{stage}/delay"
    resume = (clock.today() + timedelta(days=3)).isoformat()

    def signal(ids: list[str], resolved: bool = False):
        return site.http.post(
            path,
            headers=site.a.engineer,
            json={
                "task_ids": ids,
                "reason": "Reprise" if resolved else "Orage",
                "available_on": None if resolved else resume,
                "resolved": resolved,
            },
        )

    err(signal([a, other]), 404, "not_found")
    err(signal([a, parent]), 409, "delay_conflict")
    view = ok(signal([a, b]))
    assert view["progress"] == 0
    for t in view["tasks"]:
        if t["id"] in (a, b):
            assert t["active_delay"]["available_on"] == resume
            assert t["active_delay"]["reason"] == "Orage"
            assert t["status"] == "a_faire"
        else:
            assert t["active_delay"] is None
    err(signal([a]), 409, "delay_conflict")
    ok(signal([a, b], True))
    ok(site.go("demarrer"))
    before = ok(site.progress(a, 35))
    after = ok(signal([a]))
    assert before["progress"] == after["progress"]
    assert [(t["start_date"], t["end_date"]) for t in before["tasks"]] == [
        (t["start_date"], t["end_date"]) for t in after["tasks"]
    ]
    history = ok(site.http.get(f"{API}/tasks/{a}/history", headers=site.a.client))
    assert history[0]["available_on"] == resume
    assert history[0]["progress"] == history[0]["previous_progress"] == 35
