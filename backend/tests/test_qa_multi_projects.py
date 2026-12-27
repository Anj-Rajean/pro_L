"""Phase 14 de la mission QA : situations P01 à P15 vécues ensemble, sans mélange de données.

P08 (refus par l'ingénieur) et P10 (réserves) n'existent pas dans l'application ; P15 (accès
simultanés) est mesuré sur de vraies connexions parallèles par qa.measure.
"""

from __future__ import annotations

from datetime import timedelta
from typing import Any

from fastapi.testclient import TestClient
from sqlalchemy.orm import Session

from app.core import clock
from tests.factories import API, auth_headers, next_visit
from tests.test_qa_regressions import Site, jwt_follows_clock
from tests.test_workflow import (
    Actors,
    ok,
    sent_quote,
    submit,
    take_charge,
    to_feasible,
    visit_started,
)

__all__ = ["jwt_follows_clock"]  # fixture automatique réutilisée


def test_p01_to_p15_together(client: TestClient, make_user: Any, db: Session) -> None:
    admin = auth_headers(client, make_user("ADMIN", with_mfa=True))
    people: list[Actors] = []
    for _ in range(3):
        c, e = make_user("CLIENT"), make_user("ENGINEER", with_mfa=True)
        people.append(
            Actors(
                db=db,
                client=auth_headers(client, c),
                engineer=auth_headers(client, e),
                admin=admin,
                engineer_account=e,
                client_account=c,
            )
        )
    a, b, c3 = people

    # P01 clôturé ; P02 en cours ; P03 en retard ; P04 suspendu.
    p01, p02, p03, p04 = Site(client, a), Site(client, b), Site(client, c3), Site(client, a)
    tasks = {}
    for site in (p01, p02, p03, p04):
        site.start_date()
        tasks[site.pid] = site.task(site.stage(), "Murs")
        ok(site.go("demarrer"))
    ok(p01.progress(tasks[p01.pid], 100))
    ok(p01.go("terminer"))
    p01.prepare_handover()
    ok(p01.receive(version=1))
    assert ok(p01.close())["status"] == "cloture"
    ok(p02.progress(tasks[p02.pid], 40))
    start = clock.today().isoformat()
    end = (clock.today() + timedelta(days=5)).isoformat()
    ok(
        client.put(
            f"{API}/projects/{p03.pid}",
            json={"name": "Maison en retard", "start_date": start, "planned_end_date": end},
            headers=c3.engineer,
        )
    )
    assert ok(p04.go("suspendre"))["status"] == "suspendu"

    # P05 devis en attente ; P06 en révision ; P07 non faisable ; P09 visite reportée.
    p05 = sent_quote(client, b, to_feasible(client, b)["id"])
    p06 = sent_quote(client, c3, to_feasible(client, c3)["id"])
    body = {"decision": "reviser", "comment": "Toiture en tuiles"}
    p06 = ok(client.post(f"{API}/quotes/{p06['id']}/respond", json=body, headers=c3.client))
    assert (p05["status"], p06["status"]) == ("envoye", "revision_demandee")
    did = submit(client, a)["id"]
    take_charge(client, a, did)
    for days in (3, 6):
        at = next_visit(days).isoformat()
        url = f"{API}/demands/{did}/visit"
        p09 = ok(client.put(url, json={"planned_at": at}, headers=a.engineer))
    assert "reportée" in p09["events"][-1]["note"]
    visit_started(a, did)
    study = {
        "visit_date": clock.today().isoformat(),
        "soil_type": "Marécage",
        "observations": "Sol instable.",
        "recommendations": "Changer de terrain.",
    }
    ok(client.put(f"{API}/demands/{did}/study", json=study, headers=a.engineer))
    body = {"feasible": False}
    url = f"{API}/demands/{did}/study/validate"
    p07 = ok(client.post(url, json=body, headers=a.engineer))
    assert p07["status"] == "non_faisable"
    refused = client.post(f"{API}/demands/{did}/quotes", json={}, headers=a.engineer)
    assert refused.status_code == 409

    # P11, P12, P14 : tâches personnalisées à durée manuelle, sans modèle, deux chemins critiques.
    p14 = Site(client, b)
    stage = p14.stage("Aménagement paysager")
    left = p14.task(stage, "Bassin", duration_days=4)
    right = p14.task(stage, "Muret", duration_days=4)
    last = p14.task(stage, "Plantation", duration_days=2)
    ok(p14.depends(last, left, right))
    path = ok(client.get(f"{API}/projects/{p14.pid}/critical-path", headers=b.engineer))
    assert path["total_days"] == 6 and all(t["critical"] for t in path["tasks"])

    # P13 : quantité de matériaux dépassée.
    material = {
        "name": "Ciment",
        "unit": "sac",
        "planned_quantity": 10,
        "used_quantity": 14,
        "unit_price": 42000,
    }
    url = f"{API}/projects/{p02.pid}/materials"
    p13 = ok(client.post(url, json=material, headers=b.engineer), 201)["materials"][0]
    assert p13["used_quantity"] > p13["planned_quantity"]
    assert (p13["planned_cost"], p13["used_cost"]) == (420000, 588000)

    # Aucun mélange : chacun voit exactement ses projets, l'administrateur les voit tous.
    owned = {0: {p01.pid, p04.pid}, 1: {p02.pid, p14.pid}, 2: {p03.pid}}
    for i, person in enumerate(people):
        for headers in (person.client, person.engineer):
            seen = {p["id"] for p in ok(client.get(f"{API}/projects", headers=headers))}
            assert seen == owned[i]
            for other in set().union(*owned.values()) - owned[i]:
                assert client.get(f"{API}/projects/{other}", headers=headers).status_code == 404
    everything = {p["id"] for p in ok(client.get(f"{API}/projects", headers=admin))}
    assert everything >= set().union(*owned.values())

    # P03 : dix jours plus tard, seul ce projet est signalé en retard.
    clock.shift(timedelta(days=10))
    for person, site, late in ((c3, p03, True), (b, p02, False)):
        headers = auth_headers(client, person.engineer_account)
        detail = ok(client.get(f"{API}/projects/{site.pid}", headers=headers))
        assert (
            any("dépassée" in w and "fin prévisionnelle" in w for w in detail["warnings"]) is late
        )
