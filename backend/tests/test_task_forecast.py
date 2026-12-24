"""Révisions du planning et conservation des constats de chantier."""

from datetime import timedelta

from app.core import clock
from tests.factories import API
from tests.test_planning_space import MONDAY, dates, put, start_on, view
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
    assert dates(body, "C") == ("2027-02-05", "2027-02-08")
    assert dates(body, "D") == ("2027-02-08", "2027-02-08")
    err(put(site, c, name="C", stage_id=stage, start_date="2027-02-03"), 409, "dependency_dates")
    err(put(site, f"{c}/schedule", start_date="2027-02-02"), 409, "dependency_dates")
    err(put(site, a, name="A", stage_id=stage, depends_on=[d]), 409, "circular_dependency")
    body = ok(put(site, c, name="C", stage_id=stage, finish_by="2027-02-09"))
    assert view(body, "C")["duration_days"] == 3
    assert dates(body, "D")[0] == "2027-02-09"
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


def test_stage_forecast_follows_previous_tasks(site: Site) -> None:
    start_on(site, MONDAY)
    previous = site.stage("Préparation")
    first = site.task(previous, "Terrassement", duration_days=5)
    site.task(previous, "Mesures", duration_days=2)
    path = f"{API}/projects/{site.pid}/stages"
    headers = site.a.engineer
    body = ok(
        site.http.post(path, headers=headers, json={"name": "Suite", "duration_days": 2}), 201
    )
    row = body["stages"][-1]
    assert (row["start_date"], row["end_date"]) == ("2027-02-05", "2027-02-08")
    path += "/" + row["id"]
    err(
        site.http.put(path, headers=headers, json={"name": "Suite", "start_date": "2027-02-04"}),
        409,
        "dependency_dates",
    )
    body = ok(
        site.http.put(path, headers=headers, json={"name": "Suite", "start_date": "2027-02-06"})
    )
    assert body["stages"][-1]["start_date"] == "2027-02-08"
    assert body["stages"][-1]["duration_days"] == 2
    assert dates(body, "Terrassement") == ("2027-02-01", "2027-02-05")
    body = ok(put(site, first, name="Terrassement", stage_id=previous, duration_days=7))
    assert body["stages"][-1]["start_date"] == "2027-02-09"
