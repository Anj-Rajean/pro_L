"""Non-régression des anomalies de l'audit QA (docs/qa/BUG_TRACKER.md)."""

from __future__ import annotations

import io
from datetime import UTC, datetime, timedelta
from pathlib import Path
from typing import Any

import pytest
from fastapi.testclient import TestClient
from PIL import Image
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core import clock
from app.core.config import get_settings
from app.estimation.models import ReferenceProject
from tests.factories import API, auth_headers
from tests.test_workflow import (
    Actors,
    accepted_project,
    actors,
    err,
    ok,
    sent_quote,
    submit,
    take_charge,
    to_feasible,
)

__all__ = ["actors"]  # fixture partagée


def png() -> bytes:
    buffer = io.BytesIO()
    Image.new("RGB", (40, 30), "green").save(buffer, "PNG")
    return buffer.getvalue()


class _JwtClock(datetime):
    """PyJWT lit l'horloge système : en test, il suit l'horloge contrôlée de l'application."""

    @classmethod
    def now(cls, tz: Any = None) -> datetime:
        return clock.utcnow()


@pytest.fixture(autouse=True)
def jwt_follows_clock(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr("jwt.api_jwt.datetime", _JwtClock)


class Site:
    """Raccourcis de l'ingénieur sur un projet."""

    def __init__(self, client: TestClient, a: Actors) -> None:
        self.http, self.a = client, a
        self.project = accepted_project(client, a)
        self.pid = self.project["id"]
        self.revision = 0

    def stage(self, name: str = "Gros œuvre") -> str:
        body = ok(
            self.http.post(
                f"{API}/projects/{self.pid}/stages", json={"name": name}, headers=self.a.engineer
            ),
            201,
        )
        return next(s["id"] for s in body["stages"] if s["name"] == name)

    def task_response(self, stage: str, name: str, parent: str | None = None, **kw: Any) -> Any:
        return self.http.post(
            f"{API}/projects/{self.pid}/tasks",
            json={"stage_id": stage, "name": name, "parent_id": parent, **kw},
            headers=self.a.engineer,
        )

    def task(self, stage: str, name: str, parent: str | None = None, **kw: Any) -> str:
        body = ok(self.task_response(stage, name, parent, **kw), 201)
        return next(t["id"] for t in body["tasks"] if t["name"] == name)

    def move(self, task: str, stage: str, name: str, parent: str | None) -> Any:
        return self.http.put(
            f"{API}/tasks/{task}",
            json={"stage_id": stage, "name": name, "parent_id": parent},
            headers=self.a.engineer,
        )

    def depends(self, task: str, *on: str) -> Any:
        return self.http.put(
            f"{API}/tasks/{task}/dependencies",
            json={"depends_on": list(on)},
            headers=self.a.engineer,
        )

    def progress(self, task: str, value: float) -> Any:
        return self.http.post(
            f"{API}/tasks/{task}/progress",
            json={"progress": value, "validated": value == 100},
            headers=self.a.engineer,
        )

    def go(self, action: str) -> Any:
        return self.http.post(
            f"{API}/projects/{self.pid}/transition",
            json={"action": action},
            headers=self.a.engineer,
        )

    def start_date(self, days: int = 0) -> None:
        day = (clock.today() + timedelta(days=days)).isoformat()
        ok(
            self.http.put(
                f"{API}/projects/{self.pid}",
                json={"name": "Maison", "start_date": day, "planning_action": "keep"},
                headers=self.a.engineer,
            )
        )

    def prepare_handover(self) -> None:
        from tests.test_handover import ready

        ready(self)

    def receive(self, **body: Any) -> Any:
        return self.http.post(
            f"{API}/projects/{self.pid}/reception",
            json={"accepted": True, **body},
            headers=self.a.client,
        )

    def close(self) -> Any:
        return self.http.post(f"{API}/projects/{self.pid}/close", headers=self.a.engineer)


@pytest.fixture
def site(client: TestClient, actors: Actors) -> Site:
    return Site(client, actors)


def test_bug01_expired_quote_can_be_replaced(client: TestClient, actors: Actors) -> None:
    """Un devis expiré sans réponse ne doit pas bloquer définitivement la demande."""
    demand = to_feasible(client, actors)
    quote = sent_quote(client, actors, demand["id"])
    url = f"{API}/demands/{demand['id']}/quotes"
    err(client.post(url, json={}, headers=actors.engineer), 409, "quote_pending")
    clock.shift(timedelta(days=31))
    engineer = auth_headers(client, actors.engineer_account)
    new = ok(client.post(url, json={"copy_previous": True}, headers=engineer), 201)
    assert new["version"] == 2 and len(new["lines"]) == 2
    ok(client.post(f"{API}/quotes/{new['id']}/send", headers=engineer))
    old = ok(client.get(f"{API}/quotes/{quote['id']}", headers=engineer))
    assert old["status"] == "remplace" and old["total"] == quote["total"]


def test_bug02_finished_project_is_frozen(site: Site) -> None:
    """Après l'achèvement, aucune tâche nouvelle : le client réceptionnerait un chantier incomplet."""
    site.start_date()
    stage = site.stage()
    task = site.task(stage, "Murs")
    ok(site.go("demarrer"))
    ok(site.progress(task, 100))
    ok(site.go("terminer"))
    err(site.task_response(stage, "Oubli"), 409, "project_locked")
    err(site.move(task, stage, "Murs bis", None), 409, "project_locked")
    site.prepare_handover()
    assert ok(site.receive(version=1))["status"] == "cloture"


def test_bug03_cycle_through_parents_is_refused(site: Site) -> None:
    """a attend le groupe B, b attend le groupe A : aucune des deux ne pourrait commencer."""
    stage = site.stage()
    group_a, group_b = site.task(stage, "Groupe A"), site.task(stage, "Groupe B")
    a, b = site.task(stage, "a", group_a), site.task(stage, "b", group_b)
    ok(site.depends(a, group_b))
    err(site.depends(b, group_a), 409, "circular_dependency")
    err(site.depends(b, a), 409, "circular_dependency")


def test_bug04_move_cannot_create_deadlock(site: Site) -> None:
    """Déplacer une tâche sous celle dont elle dépend la bloquerait définitivement."""
    stage = site.stage()
    before, after = site.task(stage, "Avant"), site.task(stage, "Après")
    ok(site.depends(after, before))
    err(site.move(after, stage, "Après", before), 409, "circular_dependency")


def test_bug05_depth_counts_moved_subtasks(site: Site) -> None:
    stage = site.stage()
    root = site.task(stage, "N1")
    level2 = site.task(stage, "N2", root)
    branch = site.task(stage, "Branche")
    site.task(stage, "Feuille", branch)
    err(site.move(branch, stage, "Branche", level2), 400, "too_deep")


def test_bug06_photo_history_protected_with_parent_or_stage(site: Site) -> None:
    folder = Path(get_settings().upload_dir) / "chantiers"
    stage = site.stage()
    parent = site.task(stage, "Parent")
    child = site.task(stage, "Enfant", parent)
    other = site.task(stage, "Autre")
    for task in (child, other):
        ok(
            site.http.post(
                f"{API}/tasks/{task}/photos",
                files={"file": ("p.png", png(), "image/png")},
                headers=site.a.engineer,
            ),
            201,
        )
    assert len(list(folder.iterdir())) == 2
    err(site.http.delete(f"{API}/tasks/{parent}", headers=site.a.engineer), 409, "task_linked")
    err(
        site.http.delete(f"{API}/projects/{site.pid}/stages/{stage}", headers=site.a.engineer),
        409,
        "task_linked",
    )
    detail = ok(
        site.http.put(
            f"{API}/tasks/{child}",
            json={
                "name": "Enfant",
                "parent_id": parent,
                "stage_id": stage,
                "archive_reason": "Travaux retirés par avenant",
            },
            headers=site.a.engineer,
        )
    )
    archived = next(t for t in detail["tasks"] if t["id"] == child)
    assert archived["archive_reason"] and archived["photo_count"] == 1
    assert len(list(folder.iterdir())) == 2


def test_bug07_history_is_never_lost(site: Site) -> None:
    """RG16 : une tâche remise à 0 % garde son historique, donc n'est pas supprimable."""
    site.start_date()
    stage = site.stage()
    task = site.task(stage, "Murs")
    site.task(stage, "Dalle")
    ok(site.go("demarrer"))
    ok(site.progress(task, 40))
    # Découper une tâche déjà avancée effacerait l'avancement saisi.
    err(site.task_response(stage, "Sous-tâche", task), 409, "task_started")
    ok(site.progress(task, 0))
    err(site.http.delete(f"{API}/tasks/{task}", headers=site.a.engineer), 409, "task_started")
    err(
        site.http.delete(f"{API}/projects/{site.pid}/stages/{stage}", headers=site.a.engineer),
        409,
        "stage_started",
    )


@pytest.mark.parametrize("planned_start, elapsed", [(60, 20), (-3000, 1)])
def test_bug08_closing_uses_real_dates(
    site: Site, db: Session, planned_start: int, elapsed: int
) -> None:
    """Démarrage en avance, ou date prévue très ancienne : la clôture réussit, durée réelle."""
    site.start_date(planned_start)
    task = site.task(site.stage(), "Murs")
    ok(site.go("demarrer"))
    clock.shift(timedelta(days=elapsed))
    site.a.engineer = auth_headers(site.http, site.a.engineer_account)
    site.a.client = auth_headers(site.http, site.a.client_account)
    ok(site.progress(task, 100))
    ok(site.go("terminer"))
    site.prepare_handover()
    ok(site.receive(version=1))
    assert ok(site.close())["status"] == "cloture"
    ref = db.scalar(select(ReferenceProject).where(ReferenceProject.project_id == site.pid))
    assert ref is None  # le prix contractuel n'est pas un coût observé
    closed = ok(site.close())
    from datetime import date

    assert (
        date.fromisoformat(closed["actual_end_date"])
        - date.fromisoformat(closed["actual_start_date"])
    ).days == elapsed


def test_bug09_today_is_the_date_in_madagascar(
    client: TestClient,
    actors: Actors,
) -> None:
    """À 1 h du matin à Antananarivo, il est encore la veille en UTC."""
    demand = submit(client, actors)
    url = f"{API}/demands/{demand['id']}"
    take_charge(client, actors, demand["id"])
    real = datetime.now(UTC)
    night = real.replace(hour=22, minute=30)  # 01 h 30 le lendemain à Antananarivo
    if night < real:
        night += timedelta(days=1)
    clock.shift(night - real)
    engineer = auth_headers(client, actors.engineer_account)
    local_today = (night + timedelta(hours=3)).date().isoformat()
    from tests.test_workflow import visit_started

    visit_started(actors, demand["id"])
    ok(
        client.put(
            f"{url}/study",
            json={"visit_date": local_today, "soil_type": "Argile", "observations": "RAS"},
            headers=engineer,
        )
    )


def test_bug10_rounded_average_never_reaches_100(site: Site) -> None:
    """(100 + 100 + 99,99) / 3 s'arrondit à 100,00 alors qu'une tâche n'est pas finie."""
    site.start_date()
    stage = site.stage()
    tasks = [site.task(stage, name, duration_days=1) for name in ("A", "B", "C")]
    ok(site.go("demarrer"))
    for task, value in zip(tasks, (100, 100, 99.99), strict=True):
        body = ok(site.progress(task, value))
    assert body["progress"] < 100
    err(site.go("terminer"), 409, "tasks_unfinished")


def test_bug16_dashboard_days_are_those_of_madagascar(
    client: TestClient, make_user: Any, db: Session
) -> None:
    headers = auth_headers(client, make_user("ADMIN", with_mfa=True))
    # 22 h UTC la veille du dernier jour écoulé = 1 h du matin à Madagascar ce jour-là.
    day = clock.today() - timedelta(days=2)
    account = make_user()
    account.user.created_at = datetime(day.year, day.month, day.day, 1, tzinfo=clock.MADAGASCAR)
    db.commit()
    stats = ok(client.get(f"{API}/admin/users/statistics", headers=headers))
    counts = {d["day"]: d["count"] for d in stats["registrations_last_30_days"]}
    assert counts[day.isoformat()] == 1
    assert counts[(day - timedelta(days=1)).isoformat()] == 0
    assert list(counts)[-1] == clock.today().isoformat()
