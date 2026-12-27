"""Révisions du planning et conservation des constats de chantier."""

from datetime import date, timedelta

from app.core import clock
from tests.factories import API
from tests.test_planning_space import MONDAY, dates, next_working, put, start_on, view
from tests.test_qa_regressions import Site, site
from tests.test_workflow import actors, err, ok

__all__ = ["actors", "site"]


def test_parallel_and_dependent_branches(site: Site) -> None:
    start_on(site, MONDAY)
    stage = site.stage()
    a = site.task(stage, "A", duration_days=3)
    b = site.task(stage, "B", duration_days=2)
    c = site.task(stage, "C", duration_days=2, depends_on=[a, b])
    d = site.task(stage, "D", duration_days=1, depends_on=[c])
    body = ok(put(site, a, name="A", stage_id=stage, duration_days=5))
    assert dates(body, "A") == ("2027-02-01", "2027-02-05")
    assert dates(body, "B") == ("2027-02-01", "2027-02-02")
    assert dates(body, "C") == ("2027-02-08", "2027-02-09")
    assert dates(body, "D") == ("2027-02-10", "2027-02-10")
    err(put(site, c, name="C", stage_id=stage, start_date="2027-02-03"), 409, "dependency_dates")
    err(put(site, f"{c}/schedule", start_date="2027-02-02"), 409, "dependency_dates")
    err(put(site, a, name="A", stage_id=stage, depends_on=[d]), 409, "circular_dependency")
    body = ok(put(site, c, name="C", stage_id=stage, finish_by="2027-02-10"))
    assert view(body, "C")["duration_days"] == 3
    assert dates(body, "D")[0] == "2027-02-11"
    assert view(body, "A")["depends_on"] == []


def test_forecast_is_not_execution(site: Site) -> None:
    site.start_date(-5)
    stage = site.stage()
    a = site.task(stage, "Murs", duration_days=10, target_quantity=60, unit="m²", planned_workers=4)
    b = site.task(stage, "Toit", duration_days=2)
    ok(site.go("demarrer"))
    data = ok(
        site.http.post(
            f"{API}/tasks/{a}/progress",
            headers=site.a.engineer,
            json={"measured_quantity": 24, "observation": "Premier relevé"},
        )
    )
    old = view(data, "Murs")
    err(site.depends(a, b), 409, "dependencies_pending")
    updated = ok(
        put(
            site,
            a,
            stage_id=stage,
            name="Murs nord",
            remaining_days=10,
            responsible_name="Soa",
            target_quantity=80,
            unit="m²",
            planned_workers=6,
        )
    )
    row = view(updated, "Murs nord")
    assert (row["initial_quantity"], row["target_quantity"], row["measured_quantity"]) == (
        60,
        80,
        24,
    )
    assert row["responsible_name"] == "Soa"
    assert row["progress"] == old["progress"] == 40
    assert row["actual_start_date"] == old["actual_start_date"] == str(clock.today())
    assert row["baseline_days"] == 10 and row["end_date"] >= str(clock.today() + timedelta(days=9))
    err(
        put(site, a, stage_id=stage, name="Murs", target_quantity=23, unit="m²"),
        409,
        "target_locked",
    )
    err(
        site.http.post(
            f"{API}/tasks/{a}/progress", headers=site.a.engineer, json={"measured_quantity": 20}
        ),
        409,
        "measurement_recorded",
    )
    url = f"{API}/projects/{site.pid}/history"
    journal = ok(site.http.get(url, headers=site.a.engineer))
    assert any("Soa" in (entry["detail"] or "") and "4 → 6" in entry["detail"] for entry in journal)
    assert "Soa" not in str(ok(site.http.get(url, headers=site.a.client)))
    assert "Premier relevé" in str(journal)


def test_recorded_costs(site: Site) -> None:
    tid = site.task(site.stage(), "Dalle", duration_days=3)
    url = f"{API}/projects/{site.pid}/materials"
    item = {
        "name": "Ciment",
        "unit": "kg",
        "used_quantity": 15,
        "planned_quantity": 30,
        "unit_price": 2000,
        "task_id": tid,
    }
    mid = ok(site.http.post(url, headers=site.a.engineer, json=item), 201)["materials"][0]["id"]
    for changes in ({"used_quantity": 10}, {"unit_price": 3000}):
        err(
            site.http.put(f"{url}/{mid}", headers=site.a.engineer, json={**item, **changes}),
            409,
            "material_recorded",
        )
    result = ok(
        site.http.put(
            f"{url}/{mid}", headers=site.a.engineer, json={**item, "planned_quantity": 50}
        )
    )
    assert result["materials"][0]["used_cost"] == 30000
    worker = {
        "worker": "Hery",
        "qualification": "Maçon",
        "unit": "jour",
        "rate": 30000,
        "planned": 3,
        "actual": 2,
    }
    assignment = ok(put(site, f"{tid}/labor", **worker))["labor"][0]
    for update in ({"actual": 1}, {"rate": 20000}):
        err(
            put(site, f"{tid}/labor", id=assignment["id"], **{**worker, **update}),
            409,
            "labor_recorded",
        )


def test_stage_dates_follow_only_its_own_leaves(site: Site) -> None:
    start_on(site, MONDAY)
    previous = site.stage("Préparation")
    first = site.task(previous, "Terrassement", duration_days=5)
    path = f"{API}/projects/{site.pid}/stages"
    headers = site.a.engineer
    assert (
        site.http.post(
            path, headers=headers, json={"name": "Suite", "duration_days": 2}
        ).status_code
        == 422
    )
    body = ok(site.http.post(path, headers=headers, json={"name": "Suite"}), 201)
    row = body["stages"][-1]
    assert row["start_date"] is row["end_date"] is row["duration_days"] is None
    stage = row["id"]
    path += "/" + stage
    assert (
        site.http.put(
            path, headers=headers, json={"name": "Suite", "start_date": "2027-02-04"}
        ).status_code
        == 422
    )
    parent = site.task(stage, "Murs", duration_days=90)
    a = site.task(stage, "Nord", parent, duration_days=5)
    site.task(stage, "Sud", parent, duration_days=3, start_date="2027-02-04")
    body = ok(put(site, first, name="Terrassement", stage_id=previous, duration_days=12))
    row = body["stages"][-1]
    assert (row["start_date"], row["end_date"], row["duration_days"]) == (
        "2027-02-01",
        "2027-02-08",
        6,
    )
    assert row["variance_days"] == 0
    body = ok(put(site, a, name="Nord", stage_id=stage, parent_id=parent, duration_days=8))
    row = body["stages"][-1]
    # Avant le démarrage, la référence suit le planning ; l'écart n'apparaît qu'ensuite.
    assert (row["baseline_end"], row["end_date"], row["variance_days"]) == (
        "2027-02-10",
        "2027-02-10",
        0,
    )
    renamed = ok(site.http.put(path, headers=headers, json={"name": "Façades"}))
    assert renamed["stages"][-1] == {**row, "name": "Façades"}
    assert dates(renamed, "Nord") == dates(body, "Nord")


def test_calendar_edits_protect_actual_work_and_blocked_successors(site: Site) -> None:
    site.start_date(-10)
    stage = site.stage()
    a = site.task(stage, "A", duration_days=12)
    b = site.task(stage, "B", duration_days=2, depends_on=[a])
    ok(site.go("demarrer"))
    before = ok(site.progress(a, 40))
    later = str(clock.today() + timedelta(days=5))
    err(put(site, a, name="A", stage_id=stage, start_date=later), 409, "task_started")
    err(put(site, f"{a}/schedule", start_date=later), 409, "task_started")
    err(put(site, a, name="A", stage_id=stage, duration_days=1), 400, "invalid_dates")
    ok(put(site, f"{b}/blocked", blocked=True, reason="Orage"))
    err(put(site, b, name="B", stage_id=stage, duration_days=4), 409, "task_blocked")
    err(put(site, a, name="A", stage_id=stage, duration_days=25), 409, "task_blocked")
    after = ok(put(site, a, name="A renommée", stage_id=stage))
    assert dates(after, "A renommée") == dates(before, "A")
    assert dates(after, "B") == dates(before, "B")
    ok(put(site, f"{b}/blocked", blocked=False))
    updated = ok(put(site, a, name="A", stage_id=stage, remaining_days=25))
    assert dates(updated, "A")[0] == dates(before, "A")[0]
    after_a = date.fromisoformat(dates(updated, "A")[1]) + timedelta(days=1)
    assert dates(updated, "B")[0] == str(next_working(after_a))
    ok(site.progress(a, 0))
    err(put(site, f"{a}/schedule", start_date=later), 409, "task_started")


def test_calendar_project_boundary(site: Site) -> None:
    start_on(site, MONDAY)
    stage = site.stage()
    task = site.task(stage, "A", duration_days=3)
    err(put(site, task, name="A", stage_id=stage, start_date="2027-01-29"), 400, "invalid_dates")
    err(put(site, f"{task}/schedule", start_date="2027-01-29"), 400, "invalid_dates")


def test_stage_progress_uses_current_leaf_durations_and_preserves_the_initial_finish(
    site: Site,
) -> None:
    site.start_date(-2)
    stage = site.stage()
    parent = site.task(stage, "Lot", duration_days=80)
    first = site.task(stage, "Nord", parent, duration_days=5)
    second = site.task(stage, "Sud", parent, duration_days=10)
    site.task(stage, "Jalon", duration_days=0)
    site.task(stage, "Dalle", duration_days=5)
    ok(site.go("demarrer"))
    ok(site.progress(first, 100))
    body = ok(site.progress(second, 50))
    row = next(s for s in body["stages"] if s["id"] == stage)
    assert row["progress"] == 50
    revised = ok(put(site, second, stage_id=stage, parent_id=parent, name="Sud", duration_days=15))
    updated = next(s for s in revised["stages"] if s["id"] == stage)
    assert updated["baseline_end"] == row["end_date"]
    assert updated["variance_days"] == 5
    missing = ok(site.task_response(stage, "À dater"), 201)
    partial = next(s for s in missing["stages"] if s["id"] == stage)
    assert partial["end_date"] == updated["end_date"]
    assert partial["duration_days"] is None and partial["variance_days"] is None
