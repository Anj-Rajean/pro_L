"""Matrice des permissions : chaque route de l'API face à chaque profil.

La liste vient du schéma OpenAPI : une nouvelle route sur une ressource fait échouer le test tant
qu'elle n'est pas déclarée ici. QA_REPORT_DIR=dossier écrit la matrice observée en CSV.
"""

from __future__ import annotations

import csv
import os
import uuid
from pathlib import Path
from typing import Any

import pytest
from fastapi.testclient import TestClient
from sqlalchemy.orm import Session

from tests.factories import AI_PARAMETERS, API, auth_headers
from tests.test_qa_regressions import Site, png, site  # noqa: F401
from tests.test_workflow import DEMAND, LINES, actors, ok  # noqa: F401

# Profils autorisés par ressource, en plus du corps valide à envoyer. C : client propriétaire,
# I : ingénieur responsable, A : administrateur.
READ = "CIA"
RESOURCES: dict[str, tuple[str, Any]] = {
    "GET /demands/{request_id}/recommendations": ("C", None),
    "POST /demands/{request_id}/change-mode": ("C", {"mode": "direct"}),
    "POST /demands/{request_id}/invitations": ("C", {"engineer_id": str(uuid.uuid4())}),
    "GET /demands/{request_id}/invitations": (READ, None),
    "GET /demands/{request_id}/applications": ("C", None),
    "POST /demands/{request_id}/moderation/{decision}": ("A", None),
    "GET /demands/{request_id}": (READ, None),
    "GET /demands/{request_id}/people/{kind}": (READ, None),
    "GET /demands/{request_id}/visit/availability": ("I", None),
    "PUT /demands/{request_id}": ("C", DEMAND),
    "POST /demands/{request_id}/assign": ("A", {"engineer_id": str(uuid.uuid4())}),
    "POST /demands/{request_id}/cancel": ("CA", {"reason": "Abandon"}),
    "POST /demands/{request_id}/quotes": ("I", {}),
    "PUT /demands/{request_id}/study": ("I", {"soil_type": "Argile"}),
    "POST /demands/{request_id}/study/validate": ("I", {"feasible": True}),
    "PUT /demands/{request_id}/visit": ("I", {"planned_at": None}),
    "GET /quotes/{quote_id}": (READ, None),
    "GET /quotes/{quote_id}/pdf": (READ, None),
    "PUT /quotes/{quote_id}": ("I", {"valid_until": None, "lines": LINES}),
    "POST /quotes/{quote_id}/withdraw": ("I", None),
    "GET /quotes/{quote_id}/predictions": ("I", None),
    "POST /quotes/{quote_id}/predictions": ("I", {}),
    "POST /quotes/{quote_id}/amendments": ("I", {"description": "Étagère", "amount_ht": 150000}),
    "POST /quotes/{quote_id}/amendments/respond": (
        "C",
        {"amendment_id": str(uuid.uuid4()), "decision": "refuser"},
    ),
    "POST /quotes/{quote_id}/review": ("I", {"state": "verification"}),
    "POST /quotes/{quote_id}/send": ("I", None),
    "POST /quotes/{quote_id}/respond": ("C", {"decision": "accepter"}),
    "DELETE /quotes/{quote_id}": ("I", None),
    "GET /projects/{project_id}": (READ, None),
    "GET /projects/{project_id}/estimates": ("IA", None),
    "GET /projects/{project_id}/stage-forecast": ("IA", None),
    "POST /projects/{project_id}/estimates": (
        "I",
        {
            "kind": "stage",
            "target_id": str(uuid.uuid4()),
            "parameters": {"stage_code": "E02", "tasks": 1, "surface_m2": 110, "num_floors": 1},
        },
    ),
    "POST /projects/{project_id}/estimates/{estimate_id}/apply": ("I", {"duration_days": 1}),
    "POST /projects/{project_id}/cancel": ("A", {"reason": "Abandon"}),
    "GET /projects/{project_id}/critical-path": (READ, None),
    "GET /projects/{project_id}/history": (READ, None),
    "GET /projects/{project_id}/progress-report": (READ, None),
    "GET /projects/{project_id}/progress-report/pdf": (READ, None),
    "GET /projects/{project_id}/photos": (READ, None),
    "GET /projects/{project_id}/photos/{photo_id}/file": (READ, None),
    "PUT /projects/{project_id}": ("I", {"name": "Maison"}),
    "POST /projects/{project_id}/transition": ("I", {"action": "suspendre"}),
    "POST /projects/{project_id}/reception": ("C", {"accepted": True}),
    "POST /projects/{project_id}/handover": ("CI", {"action": "confirm", "revision": 0}),
    "GET /projects/{project_id}/handover/pdf": (READ, None),
    "POST /projects/{project_id}/close": ("I", None),
    "POST /projects/{project_id}/materials": (
        "I",
        {"name": "Ciment", "unit": "sac", "planned_quantity": 1, "unit_price": 1},
    ),
    "PUT /projects/{project_id}/materials/{material_id}": (
        "I",
        {"name": "Ciment", "unit": "sac", "planned_quantity": 1, "unit_price": 1},
    ),
    "DELETE /projects/{project_id}/materials/{material_id}": ("I", None),
    "POST /projects/{project_id}/planning/propose": ("I", None),
    "POST /projects/{project_id}/predictions/{prediction_id}/review": (
        "I",
        {"decision": "rejeter"},
    ),
    "POST /projects/{project_id}/stages": ("I", {"name": "Étape"}),
    "POST /projects/{project_id}/stages/{stage_id}/delay": (
        "I",
        {"task_ids": ["00000000-0000-0000-0000-000000000001"], "reason": "Pluie"},
    ),
    "PUT /projects/{project_id}/stages/{stage_id}": ("I", {"name": "Étape"}),
    "POST /projects/{project_id}/tasks": ("I", {"stage_id": "{stage_id}", "name": "T"}),
    "PUT /tasks/{task_id}": ("I", {"stage_id": "{stage_id}", "name": "T"}),
    "PUT /tasks/{task_id}/labor": (
        "I",
        {"worker": "R", "qualification": "Maçon", "unit": "jour", "rate": 30000, "planned": 1},
    ),
    "DELETE /tasks/{task_id}/labor/{assignment_id}": ("I", None),
    "GET /projects/{project_id}/observations": ("I", None),
    "PUT /tasks/{task_id}/dependencies": ("I", {"depends_on": []}),
    "PUT /tasks/{task_id}/schedule": ("I", {"start_date": "2027-01-04"}),
    "PUT /tasks/{task_id}/blocked": ("I", {"blocked": True, "reason": "Pluie"}),
    "POST /projects/{project_id}/planning/preview-dates": (
        "I",
        {"start_date": "2027-02-04", "duration_days": 3},
    ),
    "POST /projects/{project_id}/planning/recalculate": ("I", None),
    "GET /projects/{project_id}/planning/scenarios": ("I", None),
    "POST /projects/{project_id}/planning/scenarios": ("I", {}),
    "POST /projects/{project_id}/planning/scenarios/{scenario_id}/apply": ("I", None),
    "GET /tasks/{task_id}/history": (READ, None),
    "POST /tasks/{task_id}/photos": ("I", "photo"),
    "POST /tasks/{task_id}/progress": ("I", {"progress": 10}),
    "DELETE /projects/{project_id}/photos/{photo_id}": ("I", None),
    "DELETE /tasks/{task_id}": ("I", None),
    "DELETE /projects/{project_id}/stages/{stage_id}": ("I", None),
    "POST /notifications/{notification_id}/read": ("C", None),
    "GET /simulations/{simulation_id}": ("C", None),
    "PUT /simulations/{simulation_id}": (
        "C",
        {
            "surface": 90,
            "levels": 1,
            "rooms": 4,
            "construction_type": "bois",
            "roof_type": "tole",
        },
    ),
    "POST /simulations/{simulation_id}/estimate": ("C", None),
    "DELETE /simulations/{simulation_id}": ("C", None),
}
OWNED = ("/notifications/{", "/demands/{", "/quotes/{", "/projects/{", "/tasks/{", "/simulations/{")


def routes(app: Any) -> list[tuple[str, str, bool]]:
    return [
        (method.upper(), path.removeprefix(API), bool(operation.get("security")))
        for path, operations in app.openapi()["paths"].items()
        for method, operation in operations.items()
    ]


def call(client: TestClient, route: str, ids: dict[str, str], headers: Any, body: Any) -> int:
    method, path = route.split(" ")
    for key, value in ids.items():
        path = path.replace(f"{{{key}}}", value)
    path = path.replace("{kind}", "client").replace("{decision}", "publish")
    kwargs: dict[str, Any] = {"headers": headers}
    if path.endswith("/visit/availability"):
        kwargs["params"] = {"start": "2026-12-14"}
    if body == "photo":
        kwargs["files"] = {"file": ("p.png", png(), "image/png")}
    elif body is not None:
        kwargs["json"] = {k: ids["stage_id"] if v == "{stage_id}" else v for k, v in body.items()}
    return client.request(method, API + path, **kwargs).status_code


@pytest.fixture
def ids(site: Site) -> dict[str, str]:  # noqa: F811
    http, eng = site.http, site.a.engineer
    stage = site.stage()
    task = site.task(stage, "Murs")
    photo = ok(
        http.post(
            f"{API}/tasks/{task}/photos", files={"file": ("p.png", png(), "image/png")}, headers=eng
        ),
        201,
    )
    material = {"name": "Ciment", "unit": "sac", "planned_quantity": 1, "unit_price": 1}
    ok(http.post(f"{API}/projects/{site.pid}/materials", json=material, headers=eng), 201)
    view = ok(
        http.post(
            f"{API}/projects/{site.pid}/planning/propose",
            json={"ai_parameters": AI_PARAMETERS},
            headers=eng,
        )
    )
    keys = ("surface", "levels", "rooms", "construction_type", "roof_type")
    sim = http.post(
        f"{API}/simulations",
        json={
            **{k: DEMAND[k] for k in keys},
            "region": "Analamanga",
            "ai_parameters": AI_PARAMETERS,
        },
        headers=site.a.client,
    )
    return {
        "scenario_id": str(uuid.uuid4()),
        "estimate_id": str(uuid.uuid4()),
        "project_id": site.pid,
        "request_id": view["request_id"],
        "quote_id": view["quote_id"],
        "stage_id": stage,
        "task_id": task,
        "assignment_id": str(uuid.uuid4()),
        "photo_id": photo["id"],
        "material_id": view["materials"][0]["id"],
        "prediction_id": view["predictions"][0]["id"],
        "notification_id": ok(http.get(f"{API}/notifications", headers=site.a.client))["items"][0][
            "id"
        ],
        "simulation_id": ok(sim, 201)["id"],
    }


def test_matrix(
    app: Any,
    client: TestClient,
    site: Site,  # noqa: F811
    ids: dict[str, str],
    make_user: Any,
    db: Session,
) -> None:
    protected = [f"{m} {p}" for m, p, secured in routes(app) if secured]
    owned = {r for r in protected if r.split(" ")[1].startswith(OWNED)}
    assert owned == set(RESOURCES), "route sur une ressource non déclarée dans la matrice"

    suspended = make_user("ENGINEER", with_mfa=True)
    suspended_headers = auth_headers(client, suspended)
    suspended.user.status = "suspended"
    db.commit()
    profiles = {
        "autre_client": auth_headers(client, make_user("CLIENT")),
        "autre_ingenieur": auth_headers(client, make_user("ENGINEER", with_mfa=True)),
        "C": site.a.client,
        "I": site.a.engineer,
        "A": site.a.admin,
    }
    client.cookies.clear()
    observed: list[list[object]] = []
    problems: list[str] = []

    def check(route: str, profile: str, headers: Any, body: Any, denied: tuple[int, ...]) -> None:
        code = call(client, route, ids, headers, body)
        observed.append([route, profile, code, "refus"])
        if code not in denied:
            problems.append(f"{route} {profile} → {code}")

    for route in protected:
        body = RESOURCES.get(route, ("", {} if not route.startswith(("GET", "DELETE")) else None))[
            1
        ]
        check(route, "anonyme", {}, body, (401,))
        check(route, "suspendu", suspended_headers, body, (401, 403))
        if " /admin/" in route:
            check(route, "client", profiles["C"], body, (403,))
            check(route, "ingenieur", profiles["I"], body, (403,))
    for route, (allowed, body) in RESOURCES.items():
        for profile, headers in profiles.items():
            if profile not in allowed:
                check(route, profile, headers, body, (403, 404))
    # Les refus n'ont rien modifié : les lectures autorisées répondent toujours.
    for route, (allowed, body) in RESOURCES.items():
        if route.startswith("GET"):
            for profile in allowed:
                code = call(client, route, ids, profiles[profile], body)
                observed.append([route, profile, code, "accès"])
                if route.endswith("/handover/pdf"):
                    assert code == 404  # Aucun PV sur le projet de la matrice.
                    continue
                if code != 200:
                    problems.append(f"{route} {profile} → {code} (200 attendu)")
    if folder := os.environ.get("QA_REPORT_DIR"):
        with (Path(folder) / "permissions.csv").open("w", newline="") as f:
            csv.writer(f).writerows([["route", "profil", "code", "attendu"], *observed])
    assert not problems, "\n".join(problems)
    assert len(observed) > 400
