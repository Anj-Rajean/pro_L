"""Espace client : simulations réutilisables, résumés, lots de devis et historique de projet."""

from __future__ import annotations

from datetime import timedelta
from typing import Any

from fastapi.testclient import TestClient

from app.core import clock
from tests.factories import AI_PARAMETERS, API, auth_headers, next_visit
from tests.test_qa_regressions import Site, png, site  # noqa: F401
from tests.test_workflow import (
    Actors,
    actors,
    err,
    ok,
    submit,
    take_charge,
    to_feasible,
)

__all__ = ["actors"]  # fixture partagée

HOUSE: dict[str, Any] = {
    "ai_parameters": AI_PARAMETERS,
    "surface": 100,
    "levels": 1,
    "rooms": 5,
    "construction_type": "maconnerie_briques",
    "roof_type": "tole",
    "finish_level": "standard",
    "region": "Analamanga",
    "label": "Maison A",
}


def simulate(client: TestClient, a: Actors, **overrides: Any) -> dict[str, Any]:
    body = {**HOUSE, **overrides}
    return ok(client.post(f"{API}/simulations", json=body, headers=a.client), 201)


class TestSimulations:
    def test_rename_keeps_estimate_and_change_recomputes(
        self,
        client: TestClient,
        actors: Actors,
    ) -> None:
        sim = simulate(client, actors)
        path = f"{API}/simulations/{sim['id']}"
        renamed = ok(client.put(path, json={**HOUSE, "label": "Villa"}, headers=actors.client))
        assert renamed["label"] == "Villa"
        assert renamed["estimated_at"] == sim["estimated_at"]

        bigger = ok(client.put(path, json={**HOUSE, "surface": 200}, headers=actors.client))
        assert bigger["estimate"]["cost"] > sim["estimate"]["cost"]
        assert bigger["estimated_at"] > sim["estimated_at"]
        assert ok(client.get(path, headers=actors.client)) == bigger
        assert ok(client.get(f"{API}/simulations", headers=actors.client)) == [bigger]

    def test_refresh_uses_current_references(
        self,
        client: TestClient,
        actors: Actors,
    ) -> None:
        sim = simulate(client, actors)
        refs = ok(client.get(f"{API}/admin/estimation/references", headers=actors.admin))
        per_m2 = [r for r in refs if r["unit"] not in ("coef.", "%") and "m²" in r["unit"]]
        items = [{"code": r["code"], "value": r["value"] * 2} for r in per_m2]
        ok(
            client.put(
                f"{API}/admin/estimation/references", json={"items": items}, headers=actors.admin
            )
        )
        # Sans action du client, l'estimation enregistrée ne bouge pas.
        path = f"{API}/simulations/{sim['id']}"
        assert ok(client.get(path, headers=actors.client))["estimate"] == sim["estimate"]
        fresh = ok(client.post(f"{path}/estimate", headers=actors.client))
        assert fresh["estimate"]["cost"] == sim["estimate"]["cost"]

    def test_demand_keeps_its_copy_and_is_linked(
        self,
        client: TestClient,
        actors: Actors,
    ) -> None:
        sim = simulate(client, actors, house_model="Sava")
        demand = submit(client, actors, simulation_id=sim["id"])
        assert demand["house_model"] == "Sava"
        path = f"{API}/simulations/{sim['id']}"
        changed = ok(client.put(path, json={**HOUSE, "surface": 300}, headers=actors.client))
        assert changed["demands"] == [{"id": demand["id"], "reference": demand["reference"]}]
        after = ok(client.get(f"{API}/demands/{demand['id']}", headers=actors.client))
        assert after["surface"] == demand["surface"]
        assert after["house_model"] == "Sava"

    def test_other_client_cannot_touch(
        self,
        client: TestClient,
        actors: Actors,
        make_user: Any,
    ) -> None:
        sim = simulate(client, actors)
        other = auth_headers(client, make_user("CLIENT"))
        path = f"{API}/simulations/{sim['id']}"
        err(client.put(path, json=HOUSE, headers=other), 404, "not_found")
        err(client.post(f"{path}/estimate", headers=other), 404, "not_found")


def test_demand_list_shows_planned_visit(client: TestClient, actors: Actors) -> None:
    demand = submit(client, actors)
    did = demand["id"]
    take_charge(client, actors, did)
    when = next_visit(3).isoformat()
    ok(client.put(f"{API}/demands/{did}/visit", json={"planned_at": when}, headers=actors.engineer))
    (listed,) = ok(client.get(f"{API}/demands", headers=actors.client))
    assert listed["visit_planned_at"] is not None


def test_quote_lines_carry_their_lot(client: TestClient, actors: Actors) -> None:
    demand = to_feasible(client, actors)
    service = ok(client.get(f"{API}/services", headers=actors.engineer))[0]
    quote = ok(
        client.post(f"{API}/demands/{demand['id']}/quotes", json={}, headers=actors.engineer), 201
    )
    line = {"designation": "Ligne", "unit": "forfait", "quantity": 1, "unit_price": 1000}
    saved = ok(
        client.put(
            f"{API}/quotes/{quote['id']}",
            json={
                "valid_until": clock.today().isoformat(),
                "lines": [{**line, "service_id": service["id"]}, line],
            },
            headers=actors.engineer,
        )
    )
    assert [x["category"] for x in saved["lines"]] == [service["category"], "Autres prestations"]


class TestProject:
    def test_summary_markers(self, site: Site) -> None:  # noqa: F811
        s = site
        first, second = s.stage("Fondations"), s.stage("Gros œuvre")
        yesterday = (clock.today() - timedelta(days=1)).isoformat()
        before = (clock.today() - timedelta(days=5)).isoformat()
        group = s.task(first, "Fouilles")
        done = s.task(first, "Tranchées", group, start_date=before, end_date=yesterday)
        s.task(second, "Murs")

        def summary() -> Any:
            (p,) = ok(s.http.get(f"{API}/projects", headers=s.a.client))
            return p

        p = summary()
        assert (p["current_stage"], p["late_tasks"], p["cover_photo_id"]) == ("Fondations", 1, None)
        assert p["city"] and p["surface"] > 0 and p["levels"] >= 1
        # Caractéristiques de la demande, pour l'illustration indicative du projet.
        assert p["finish_level"] in ("economique", "standard", "haut_standing") and "land_area" in p
        s.start_date()
        ok(s.go("demarrer"))
        ok(s.progress(done, 100))
        photo = ok(
            s.http.post(
                f"{API}/tasks/{done}/photos",
                files={"file": ("p.png", png(), "image/png")},
                headers=s.a.engineer,
            ),
            201,
        )
        after = summary()
        assert (after["current_stage"], after["late_tasks"]) == ("Gros œuvre", 0)
        assert after["cover_photo_id"] == photo["id"]
        assert after["last_activity_at"] >= p["last_activity_at"]

    def test_history_is_complete_and_safe(self, site: Site, make_user: Any) -> None:  # noqa: F811
        s = site
        task = s.task(s.stage(), "Murs")
        s.start_date()
        ok(
            s.http.post(
                f"{API}/projects/{s.pid}/transition",
                json={"action": "demarrer", "note": "Équipe sur place"},
                headers=s.a.engineer,
            )
        )
        ok(s.progress(task, 40))
        ok(s.progress(task, 60))
        for _ in range(2):
            ok(
                s.http.post(
                    f"{API}/tasks/{task}/photos",
                    files={"file": ("p.png", png(), "image/png")},
                    headers=s.a.engineer,
                ),
                201,
            )
        ok(s.progress(task, 100))
        ok(s.go("terminer"))
        s.prepare_handover()
        ok(
            s.http.post(
                f"{API}/projects/{s.pid}/reception",
                json={"accepted": True, "version": 1, "note": "Porte à régler"},
                headers=s.a.client,
            )
        )
        ok(s.http.post(f"{API}/projects/{s.pid}/close", headers=s.a.engineer))
        path = f"{API}/projects/{s.pid}/history"
        events = ok(s.http.get(path, headers=s.a.client))
        assert [e["title"] for e in reversed(events)] == [
            "Devis accepté, projet créé",
            "Dates du projet modifiées",
            "Travaux démarrés",
            "Tâche commencée : Murs",
            "Avancement actualisé : Murs",
            "2 photographies ajoutées",
            "Tâche terminée : Murs",
            "Travaux achevés",
            "Réception validée",
            "Projet clôturé",
        ]
        by_title = {e["title"]: e for e in events}
        assert by_title["Travaux démarrés"]["detail"] == "Équipe sur place"
        assert by_title["Réception validée"]["detail"] == "Porte à régler"
        assert set(events[0]) == {
            "id",
            "kind",
            "title",
            "detail",
            "author_name",
            "created_at",
            "task_id",
            "photo_ids",
            "incident",
        }

        other = auth_headers(s.http, make_user("CLIENT"))
        err(s.http.get(path, headers=other), 404, "not_found")

    def test_blocking_and_planning_in_history(self, site: Site) -> None:  # noqa: F811
        s = site
        s.start_date()
        proposed = ok(
            s.http.post(
                f"{API}/projects/{s.pid}/planning/propose",
                json={"ai_parameters": AI_PARAMETERS},
                headers=s.a.engineer,
            )
        )
        # La proposition est un document de travail : le client ne la reçoit pas.
        assert proposed["predictions"]
        seen = ok(s.http.get(f"{API}/projects/{s.pid}", headers=s.a.client))
        assert seen["predictions"] == []
        ok(
            s.http.post(
                f"{API}/projects/{s.pid}/predictions/{proposed['predictions'][0]['id']}/review",
                json={"decision": "valider", "apply": False},
                headers=s.a.engineer,
            )
        )
        task = s.task(s.stage(), "Murs")
        ok(s.go("demarrer"))
        for blocked in (True, False):
            ok(
                s.http.put(
                    f"{API}/tasks/{task}/blocked",
                    json={"blocked": blocked, "reason": "Pluie"},
                    headers=s.a.engineer,
                )
            )
        titles = [
            e["title"]
            for e in ok(s.http.get(f"{API}/projects/{s.pid}/history", headers=s.a.client))
        ]
        assert titles[:2] == ["Tâche débloquée : Murs", "Tâche bloquée : Murs"]
        assert "Planning validé par l'ingénieur" in titles


def test_milestone_on_the_last_day_of_its_task_is_not_a_conflict(site: Site) -> None:  # noqa: F811
    """Un jalon posé le jour où s'achève la tâche qu'il conclut n'est pas une anomalie."""
    stage, last = site.stage(), "2027-03-05"
    walls = site.task(stage, "Murs", duration_days=5, start_date="2027-03-01", end_date=last)
    milestone = site.task(stage, "Jalon", duration_days=0, start_date=last, end_date=last)
    paint = site.task(stage, "Peinture", duration_days=1, start_date=last, end_date=last)
    ok(site.depends(milestone, walls))
    warnings = ok(site.depends(paint, walls))["warnings"]
    # Lier Peinture la replace au jour ouvré suivant ; le jalon, lui, garde le dernier jour.
    assert warnings == []
    body = ok(site.http.get(f"{API}/projects/{site.pid}", headers=site.a.engineer))
    starts = {t["name"]: t["start_date"] for t in body["tasks"]}
    assert (starts["Jalon"], starts["Peinture"]) == (last, "2027-03-08")
