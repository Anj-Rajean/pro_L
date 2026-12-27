"""Cohérence du planning : enchaînement, échéance contractuelle, référence, archives, critique."""

from __future__ import annotations

import uuid
from datetime import date, timedelta
from typing import Any

from sqlalchemy.orm import Session

from app.core import clock
from app.projects import cpm
from app.projects.models import Task
from tests.factories import API, auth_headers
from tests.test_planning_space import MONDAY, dates, put, recalc, start_on, view
from tests.test_qa_regressions import Site, jwt_follows_clock, site
from tests.test_workflow import actors, err, ok

__all__ = ["actors", "jwt_follows_clock", "site"]


def read(s: Site) -> Any:
    return ok(s.http.get(f"{API}/projects/{s.pid}", headers=s.a.engineer))


def critical(s: Site) -> Any:
    url = f"{API}/projects/{s.pid}/critical-path"
    return ok(s.http.get(url, headers=s.a.engineer))


def test_successor_starts_the_next_working_day_everywhere(site: Site, db: Session) -> None:
    start_on(site, MONDAY)
    stage = site.stage()
    a = site.task(stage, "A", duration_days=5)
    b = site.task(stage, "B", duration_days=3, depends_on=[a])
    end = site.task(stage, "Fin A", duration_days=0, depends_on=[a])
    half = site.task(stage, "Demi", duration_days=1.5)
    site.task(stage, "Suite", duration_days=0.5, depends_on=[half])
    site.task(stage, "Après jalon", duration_days=1, depends_on=[end])
    body = read(site)
    assert dates(body, "B") == ("2027-02-08", "2027-02-10")
    assert dates(body, "Fin A")[0] == "2027-02-05"
    assert dates(body, "Suite")[0] == "2027-02-02"
    assert dates(body, "Après jalon")[0] == "2027-02-08"
    assert body["warnings"] == []
    # Le recalcul et le chemin critique donnent les mêmes dates.
    names = [t["name"] for t in body["tasks"]]
    again = ok(recalc(site))
    assert {n: dates(again, n) for n in names} == {n: dates(body, n) for n in names}
    path = {t["name"]: (t["start_date"], t["end_date"]) for t in critical(site)["tasks"]}
    assert path["B"] == dates(body, "B")

    # D'anciennes dates enregistrées le même jour sont signalées.
    db.get(Task, uuid.UUID(b)).start_date = date(2027, 2, 5)
    db.commit()
    assert read(site)["warnings"] == ["« B » commence avant la fin de « A », dont elle dépend."]


def test_contract_end_is_not_the_forecast(site: Site) -> None:
    start_on(site, MONDAY)
    stage = site.stage()
    a = site.task(stage, "A", duration_days=5)
    quote = f"{API}/quotes/{site.project['quote_id']}"

    def amend(end: str) -> Any:
        offer = ok(
            site.http.post(
                quote + "/amendments",
                json={"description": "Délai", "amount_ht": 0, "proposed_end": end},
                headers=site.a.engineer,
            )
        )
        answer = {"amendment_id": offer["amendments"][-1]["id"], "decision": "accepter"}
        ok(site.http.post(quote + "/amendments/respond", json=answer, headers=site.a.client))
        return read(site)

    body = amend("2027-02-10")
    assert (body["contract_end_date"], body["planned_end_date"]) == ("2027-02-10", "2027-02-05")
    assert body["contract_gap_days"] == -5 and body["warnings"] == []
    body = ok(put(site, a, name="A", stage_id=stage, duration_days=10))
    assert (body["contract_end_date"], body["planned_end_date"]) == ("2027-02-10", "2027-02-12")
    assert body["contract_gap_days"] == 2
    assert body["warnings"] == [
        "La fin prévisionnelle dépasse l’échéance contractuelle de 2 jours."
    ]
    body = ok(put(site, a, name="A", stage_id=stage, duration_days=3))
    assert body["planned_end_date"] == "2027-02-03"


def test_amendment_sets_the_forecast_of_an_empty_planning(site: Site) -> None:
    quote = f"{API}/quotes/{site.project['quote_id']}"
    end = str(clock.today() + timedelta(days=200))
    offer = ok(
        site.http.post(
            quote + "/amendments",
            json={"description": "Délai", "amount_ht": 0, "proposed_end": end},
            headers=site.a.engineer,
        )
    )
    answer = {"amendment_id": offer["amendments"][-1]["id"], "decision": "accepter"}
    ok(site.http.post(quote + "/amendments/respond", json=answer, headers=site.a.client))
    body = read(site)
    assert body["contract_end_date"] == body["planned_end_date"] == end


def test_baseline_freezes_when_works_start(site: Site) -> None:
    site.start_date()
    stage = site.stage()
    a = site.task(stage, "A", duration_days=5)
    row = view(ok(put(site, a, name="A", stage_id=stage, duration_days=8)), "A")
    assert row["baseline_days"] == 8
    assert (row["baseline_start"], row["baseline_end"]) == (row["start_date"], row["end_date"])
    ok(site.go("demarrer"))
    later = view(ok(put(site, a, name="A", stage_id=stage, duration_days=12)), "A")
    assert later["end_date"] > row["end_date"]
    assert (later["baseline_days"], later["baseline_end"]) == (8, row["end_date"])


def test_archived_tasks_leave_the_planning(site: Site) -> None:
    start_on(site, MONDAY)
    stage = site.stage()
    site.task(stage, "A", duration_days=3)
    old = site.task(stage, "Retirée", duration_days=20)
    parent = site.task(stage, "Lot")
    child = site.task(stage, "Seule", parent, duration_days=15)
    for key, name, above in ((old, "Retirée", None), (child, "Seule", parent)):
        body = ok(
            put(site, key, name=name, stage_id=stage, parent_id=above, archive_reason="Avenant")
        )
    assert body["planned_end_date"] == "2027-02-03"
    path = critical(site)
    assert (path["total_days"], [t["name"] for t in path["tasks"]]) == (3, ["A"])
    assert ok(recalc(site))["planned_end_date"] == "2027-02-03"


def test_only_archived_tasks_cannot_start(site: Site) -> None:
    site.start_date()
    stage = site.stage()
    a = site.task(stage, "A", duration_days=3)
    ok(put(site, a, name="A", stage_id=stage, archive_reason="Avenant"))
    refused = site.go("demarrer")
    assert (refused.status_code, refused.json()["error"]["code"]) == (409, "no_tasks")


def test_critical_path_follows_real_progress(site: Site) -> None:
    site.start_date(-20)
    stage = site.stage()
    a = site.task(stage, "A", duration_days=3)
    site.task(stage, "B", duration_days=2, depends_on=[a])
    done = site.task(stage, "Finie", duration_days=30)
    ok(site.go("demarrer"))
    ok(site.progress(a, 50))
    ok(site.progress(done, 100))
    rows = {t["name"]: t for t in critical(site)["tasks"]}
    today = str(clock.today())
    # A aurait dû finir : elle occupe au moins le dernier jour ouvré écoulé, et B vient après.
    last = clock.today()
    while not cpm.is_working_day(last):
        last -= timedelta(days=1)
    assert rows["A"]["end_date"] == str(last)
    assert rows["B"]["start_date"] >= today and rows["B"]["start_date"] > str(last)
    assert rows["A"]["critical"] and rows["B"]["critical"]
    assert not rows["Finie"]["critical"]
    after = ok(recalc(site))
    assert dates(after, "B") == (rows["B"]["start_date"], rows["B"]["end_date"])


def test_every_new_end_is_journaled_and_announced(site: Site) -> None:
    start_on(site, MONDAY)
    stage = site.stage()
    a = site.task(stage, "A", duration_days=5)
    ok(put(site, a, name="A", stage_id=stage, duration_days=10))
    ok(put(site, a, name="A renommée", stage_id=stage))
    history = ok(site.http.get(f"{API}/projects/{site.pid}/history", headers=site.a.client))
    changes = [e["detail"] for e in history if e["title"] == "Fin prévisionnelle modifiée"]
    assert changes[0] == "05/02/2027 → 12/02/2027" and len(changes) == 2
    page = ok(site.http.get(f"{API}/notifications", headers=site.a.client))
    rows = [n for n in page["items"] if n["title"] == "Fin prévisionnelle modifiée"]
    # Deux ajustements non lus : une seule annonce, à jour.
    assert len(rows) == 1 and "12/02/2027" in rows[0]["body"]


def test_observation_date_can_be_earlier_but_never_future(site: Site) -> None:
    site.start_date()
    a = site.task(site.stage(), "A", duration_days=5)
    ok(site.go("demarrer"))
    started = clock.today()
    clock.shift(timedelta(days=4))
    site.a.engineer.update(auth_headers(site.http, site.a.engineer_account))
    url = f"{API}/tasks/{a}/progress"

    def post(day: date, value: int) -> Any:
        body = {"progress": value, "observed_on": str(day)}
        return site.http.post(url, json=body, headers=site.a.engineer)

    err(post(clock.today() + timedelta(days=1), 20), 400, "future_observation")
    err(post(started - timedelta(days=1), 20), 400, "observation_too_old")
    seen = started + timedelta(days=2)
    row = view(ok(post(seen, 20)), "A")
    assert row["actual_start_date"] == str(seen)
    err(post(started + timedelta(days=1), 30), 400, "observation_too_old")
    log = f"{API}/tasks/{a}/history"
    entry = ok(site.http.get(log, headers=site.a.engineer))[0]
    assert entry["observed_on"] == str(seen) and entry["created_at"][:10] != str(seen)
    site.a.client.update(auth_headers(site.http, site.a.client_account))
    report = f"{API}/projects/{site.pid}/progress-report?day={seen}"
    assert ok(site.http.get(report, headers=site.a.client))["summary"]["actual"] == 20


def test_client_sees_stoppages_not_technical_checks(site: Site, db: Session) -> None:
    site.start_date()
    stage = site.stage()
    a = site.task(stage, "Murs", duration_days=5)
    b = site.task(stage, "Toit", duration_days=2, depends_on=[a])
    site.task(stage, "Sans durée")
    ok(site.go("demarrer"))
    db.get(Task, uuid.UUID(b)).start_date = clock.today()
    db.commit()
    ok(put(site, f"{a}/blocked", blocked=True, reason="Pluie"))
    ours = read(site)["warnings"]
    assert any("commence avant" in w for w in ours) and any("sans durée" in w for w in ours)
    url = f"{API}/projects/{site.pid}"
    theirs = ok(site.http.get(url, headers=site.a.client))["warnings"]
    assert theirs == ["Travaux à l’arrêt : « Murs ». Motif : Pluie"]


def test_holidays_cover_the_plan(site: Site) -> None:
    start_on(site, MONDAY)
    site.task(site.stage(), "Longue", duration_days=300)
    days = read(site)["holidays"]
    assert "2027-06-26" in days and "2028-01-01" in days
