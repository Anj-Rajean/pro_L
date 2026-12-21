"""Espace de planification : déplacement, recalcul, blocage, priorité et dates réelles."""

from __future__ import annotations

from datetime import date, timedelta
from decimal import Decimal
from typing import Any

from app.core import clock
from app.projects import cpm
from tests.factories import API
from tests.test_qa_regressions import Site, site  # noqa: F401
from tests.test_workflow import actors, err, ok  # noqa: F401

MONDAY = date(2027, 2, 1)  # semaines sans jour férié


def put(s: Site, path: str, **body: Any) -> Any:
    return s.http.put(f"{API}/tasks/{path}", json=body, headers=s.a.engineer)


def recalc(s: Site) -> Any:
    return s.http.post(f"{API}/projects/{s.pid}/planning/recalculate", headers=s.a.engineer)


def start_on(s: Site, day: date) -> None:
    s.start_date((day - clock.today()).days)


def view(body: Any, name: str) -> Any:
    return next(t for t in body["tasks"] if t["name"] == name)


def dates(body: Any, name: str) -> tuple[str, str]:
    t = view(body, name)
    return t["start_date"], t["end_date"]


def next_working(day: date) -> date:
    while not cpm.is_working_day(day):
        day += timedelta(days=1)
    return day


def test_free_float_pinned_and_release() -> None:
    d = Decimal
    total, slots = cpm.compute(
        [
            cpm.Activity("A", d(2)),
            cpm.Activity("B", d(1), depends_on=("A",)),
            cpm.Activity("C", d(4), depends_on=("A",)),
            cpm.Activity("D", d(1), depends_on=("B", "C")),
        ]
    )
    assert total == 7
    assert {k: s.free_float for k, s in slots.items()} == {"A": 0, "B": 3, "C": 0, "D": 0}

    # Une sous-tâche commencée garde sa fin, même si son regroupement attend une autre tâche.
    _, slots = cpm.compute(
        [
            cpm.Activity("X", d(3), not_before=d(5)),
            cpm.Activity("G", depends_on=("X",)),
            cpm.Activity("G1", d(4), parent="G", pinned=True),
            cpm.Activity("G2", d(2), parent="G"),
        ]
    )
    assert slots["X"].early_start == 5 and slots["G1"].early_finish == 4
    assert slots["G2"].early_start == 8


def test_task_dates_preview_save_and_edit(site: Site) -> None:  # noqa: F811
    stage = site.stage()
    url = f"{API}/projects/{site.pid}/planning/preview-dates"
    for start, days, first, last in (
        ("2027-02-04", 3, "2027-02-04", "2027-02-08"),
        ("2027-02-06", 0, "2027-02-08", "2027-02-08"),
        ("2027-02-05", 1.25, "2027-02-05", "2027-02-08"),
        ("2027-03-26", 2, "2027-03-26", "2027-03-30"),
    ):
        payload = {"start_date": start, "duration_days": days}
        preview = ok(site.http.post(url, headers=site.a.engineer, json=payload))
        assert preview == {"start_date": first, "end_date": last}
        name = f"Lot {days}"
        saved = ok(site.task_response(stage, name, **payload), 201)
        assert dates(saved, name) == (first, last)
    assert len(saved["tasks"]) == 4
    invalid = {"start_date": "2027-02-01", "duration_days": -1}
    assert site.http.post(url, headers=site.a.engineer, json=invalid).status_code == 422

    # Une ancienne date manuelle et les informations de suivi survivent à un renommage.
    task = site.task(
        stage,
        "Mur",
        start_date="2027-02-01",
        end_date="2027-02-20",
        duration_days=2,
        target_quantity=12,
        unit="m²",
        work_kind="prior_study",
    )
    changed = ok(put(site, task, name="Mur nord", stage_id=stage))
    t = view(changed, "Mur nord")
    assert t["end_date"] == "2027-02-20"
    assert (t["target_quantity"], t["unit"], t["work_kind"]) == (12, "m²", "prior_study")
    changed = ok(put(site, task, name="Mur nord", stage_id=stage, duration_days=6))
    assert dates(changed, "Mur nord") == ("2027-02-01", "2027-02-08")
    changed = ok(put(site, task, name="Mur nord", stage_id=stage, duration_days=None))
    assert view(changed, "Mur nord")["end_date"] is None


def test_move_and_resize(site: Site) -> None:  # noqa: F811
    stage = site.stage()
    t = site.task(stage, "Murs", duration_days=3)
    thursday = MONDAY + timedelta(days=3)
    moved = ok(put(site, f"{t}/schedule", start_date=str(thursday)))
    assert dates(moved, "Murs") == ("2027-02-04", "2027-02-08")  # week-end sauté
    # Vers l'avant, un samedi devient lundi ; vers l'arrière, un dimanche devient vendredi.
    assert dates(ok(put(site, f"{t}/schedule", start_date="2027-02-06")), "Murs")[0] == "2027-02-08"
    assert dates(ok(put(site, f"{t}/schedule", start_date="2027-02-07")), "Murs")[0] == "2027-02-05"
    sized = ok(put(site, f"{t}/schedule", start_date="2027-02-01", end_date="2027-02-13"))
    assert view(sized, "Murs")["duration_days"] == 10
    assert dates(sized, "Murs") == ("2027-02-01", "2027-02-12")

    free = site.task(stage, "Sans durée", start_date="2027-02-01", end_date="2027-02-05")
    assert dates(ok(put(site, f"{free}/schedule", start_date="2027-02-08")), "Sans durée") == (
        "2027-02-08",
        "2027-02-12",
    )

    bad = [("2027-02-05", "2027-02-01"), ("1990-01-01", None), ("2027-02-01", "9999-12-31")]
    for start, end in bad:
        assert put(site, f"{t}/schedule", start_date=start, end_date=end).status_code == 422
    site.task(stage, "Nord", parent=t)
    err(put(site, f"{t}/schedule", start_date="2027-02-01"), 409, "has_subtasks")


def test_recalculate_before_start(site: Site) -> None:  # noqa: F811
    stage = site.stage()
    assert site.project["start_date"] is None
    err(recalc(site), 400, "start_date_required")
    start_on(site, MONDAY)
    err(recalc(site), 409, "no_tasks")
    a = site.task(stage, "A", duration_days=3)
    b = site.task(stage, "B")
    err(recalc(site), 409, "durations_missing")
    sub = site.task(stage, "B1", parent=b, duration_days=4)
    site.task(stage, "Réception", duration_days=0)
    assert sub and ok(site.depends(b, a))
    body = ok(recalc(site))
    assert dates(body, "A") == ("2027-02-01", "2027-02-03")
    assert dates(body, "B1") == dates(body, "B") == ("2027-02-04", "2027-02-09")
    assert body["planned_end_date"] == "2027-02-09"
    path = ok(site.http.get(f"{API}/projects/{site.pid}/critical-path", headers=site.a.client))
    assert path["end_date"] == "2027-02-09"
    assert [t["name"] for t in path["tasks"] if t["critical"]] == ["A", "B1"]


def test_recalculate_keeps_started_tasks(site: Site) -> None:  # noqa: F811
    stage = site.stage()
    start_on(site, clock.today() - timedelta(days=30))
    old = str(clock.today() - timedelta(days=30))
    late = str(clock.today() - timedelta(days=10))
    a = site.task(stage, "A", duration_days=5, start_date=old, end_date=late)
    b = site.task(stage, "B", duration_days=2, start_date=old, end_date=late)
    site.task(stage, "C", duration_days=1, start_date=old, end_date=late)
    ok(site.depends(b, a))
    ok(site.go("demarrer"))
    ok(site.progress(a, 50))
    body = ok(recalc(site))
    assert dates(body, "A") == (old, late)  # commencée : inchangée
    tomorrow = next_working(clock.today() + timedelta(days=1))
    assert dates(body, "B")[0] == str(tomorrow)  # après la fin, au plus tôt aujourd'hui
    assert dates(body, "C")[0] == str(next_working(clock.today()))  # jamais dans le passé


def test_block_unblock_and_actual_dates(site: Site) -> None:  # noqa: F811
    stage = site.stage()
    group = site.task(stage, "Murs")
    t = site.task(stage, "Nord", parent=group, duration_days=2, priority="urgente")
    assert site.task_response(stage, "X", priority="critique").status_code == 422
    err(put(site, f"{t}/blocked", blocked=True, reason="Pluie"), 409, "project_not_running")
    start_on(site, clock.today())
    ok(site.go("demarrer"))
    err(put(site, f"{group}/blocked", blocked=True, reason="Pluie"), 409, "has_subtasks")
    err(put(site, f"{t}/blocked", blocked=True), 400, "reason_required")
    err(put(site, f"{t}/blocked", blocked=False), 400, "no_change")
    body = ok(site.progress(t, 40))
    today = str(clock.today())
    for name in ("Nord", "Murs"):
        seen = view(body, name)
        assert (seen["actual_start_date"], seen["actual_end_date"]) == (today, None)
    body = ok(put(site, f"{t}/blocked", blocked=True, reason="Pluie"))
    assert view(body, "Nord")["status"] == "bloquee" and view(body, "Nord")["progress"] == 40
    assert view(body, "Nord")["priority"] == "urgente"
    last = ok(site.http.get(f"{API}/tasks/{t}/history", headers=site.a.client))
    assert "Pluie" in {h["observation"] for h in last}
    assert view(ok(put(site, f"{t}/blocked", blocked=False)), "Nord")["status"] == "en_cours"
    body = ok(site.progress(t, 100))
    assert view(body, "Murs")["actual_end_date"] == today
    err(put(site, f"{t}/blocked", blocked=True, reason="Non"), 409, "task_finished")
    err(put(site, f"{t}/schedule", start_date=today), 409, "task_finished")
    ok(site.go("terminer"))
    err(recalc(site), 409, "project_locked")


def test_task_input_consistency(site: Site) -> None:  # noqa: F811
    stage = site.stage()
    for changes in ({"unit": "\u200b", "target_quantity": 5}, {"planned_workers": True}):
        assert site.task_response(stage, "Mur", **changes).status_code == 422
    assert site.task_response(stage, "\u200b" * 6).status_code == 422
    span = {"start_date": "2027-02-05", "end_date": "2027-02-08"}
    err(site.task_response(stage, "Mur", **span, duration_days=100), 400, "invalid_duration")
    task = site.task(stage, "Mur", **span, duration_days="1.25")
    err(put(site, task, name="Mur", stage_id=stage, end_date="2027-02-07"), 400, "invalid_duration")
    err(put(site, task, name="Mur", stage_id=stage, end_date="2027-02-04"), 400, "invalid_dates")
