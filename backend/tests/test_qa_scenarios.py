"""Scénarios de la mission QA sans équivalent ailleurs (docs/qa/TEST_SCENARIOS.md)."""

from __future__ import annotations

import uuid
from decimal import ROUND_HALF_UP, Decimal
from typing import Any

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.estimation import engine
from app.estimation.models import PredictionModel
from app.quotes.models import Quote, QuoteLine
from app.quotes.pdf import format_ar
from tests.factories import AI_PARAMETERS, API
from tests.test_qa_regressions import Site
from tests.test_quote_pdf import compact, shown_strings
from tests.test_workflow import (  # noqa: F401 - fixture partagée
    Actors,
    actors,
    err,
    ok,
    sent_quote,
    to_feasible,
)

HOUSES = [
    # surface, niveaux, pièces, construction, toiture, finition
    (45, 1, 3, "maconnerie_briques", "tole", "economique"),
    (80, 1, 5, "maconnerie_briques", "tole", "standard"),
    (120, 2, 7, "beton_arme", "tole", "standard"),
    (180, 2, 9, "beton_arme", "dalle", "haut_standing"),
    (250, 3, 12, "beton_arme", "dalle", "haut_standing"),
    (60, 1, 4, "bois", "tuiles", "economique"),
]
KEYS = ("surface", "levels", "rooms", "construction_type", "roof_type", "finish_level")


@pytest.mark.parametrize("house", HOUSES)
def test_scenario_06_house_profiles(client: TestClient, house: tuple[Any, ...]) -> None:
    # Les deux petites maisons ne peuvent pas contenir les cinq chambres par défaut.
    parameters = {**AI_PARAMETERS}
    if house[0] <= 60:
        parameters["details"] = {**AI_PARAMETERS["details"], "nb_chambres": 2, "nb_sdb_wc": 1}
    body = ok(
        client.post(
            f"{API}/simulations/estimate",
            json={
                **dict(zip(KEYS, house, strict=True)),
                "region": "Analamanga",
                "ai_parameters": parameters,
            },
        )
    )
    assert body["method"] == "modele" and body["model_name"] == "ml_complet_v2_mada"
    assert body["cost"] > 0 and body["duration_months"] > 0 and body["disclaimer"]
    assert round(body["cost"] / house[0]) == round(body["cost_per_m2"])


def test_scenario_14_fifty_lines(client: TestClient, actors: Actors, db: Session) -> None:  # noqa: F811
    did = to_feasible(client, actors)["id"]
    quote = ok(client.post(f"{API}/demands/{did}/quotes", json={}, headers=actors.engineer), 201)
    lines = [
        {
            "designation": f"Prestation {i}",
            "unit": "m³",
            "quantity": f"{i}.335",
            "unit_price": f"{1000 + i * 37}.{i:02d}",
        }
        for i in range(1, 51)
    ]
    cent = Decimal("0.01")
    expected = sum(
        (Decimal(x["quantity"]) * Decimal(x["unit_price"])).quantize(cent, ROUND_HALF_UP)
        for x in lines
    )
    url = f"{API}/quotes/{quote['id']}"
    response = client.put(url, json={"valid_until": None, "lines": lines}, headers=actors.engineer)
    assert response.status_code == 200, response.text
    stored = db.execute(
        select(Quote.total, func.sum(QuoteLine.amount), func.count())
        .join(QuoteLine, QuoteLine.quote_id == Quote.id)
        .where(Quote.id == uuid.UUID(quote["id"]))
        .group_by(Quote.id)
    ).one()
    assert tuple(stored) == (expected, expected, 50)
    assert Decimal(str(response.json()["total"])) == expected

    pdf = compact(shown_strings(client.get(f"{url}/pdf", headers=actors.engineer).content))
    assert compact(format_ar(expected)) in pdf
    assert all(f"Prestation{i}" in pdf for i in range(1, 51))


def test_scenario_15_three_versions(client: TestClient, actors: Actors, db: Session) -> None:  # noqa: F811
    did = to_feasible(client, actors)["id"]
    quotes = []
    for decision in ("reviser", "refuser", "accepter"):
        quote = sent_quote(client, actors, did)
        quotes.append(quote)
        ok(
            client.post(
                f"{API}/quotes/{quote['id']}/respond",
                json={"decision": decision, "comment": "Merci de revoir la toiture."},
                headers=actors.client,
            )
        )
    seen = [ok(client.get(f"{API}/quotes/{q['id']}", headers=actors.client)) for q in quotes]
    assert [q["version"] for q in seen] == [1, 2, 3]
    assert [q["status"] for q in seen] == ["remplace", "refuse", "accepte"]
    assert [q["total"] for q in seen] == [q["total"] for q in quotes]
    # La version 1 est remplacée par la suivante, mais la décision du client reste dans l'historique.
    assert seen[0]["client_comment"] == "Merci de revoir la toiture."
    notes = [
        e["note"] for e in ok(client.get(f"{API}/demands/{did}", headers=actors.client))["events"]
    ]
    for note in (
        "Révision du devis version 1 demandée",
        "Devis version 2 refusé",
        "Devis version 3 accepté",
    ):
        assert note in notes
    for quote in quotes[:-1]:
        err(
            client.post(
                f"{API}/quotes/{quote['id']}/respond",
                json={"decision": "accepter"},
                headers=actors.client,
            ),
            409,
            "already_answered",
        )
    repeated = ok(
        client.post(
            f"{API}/quotes/{quotes[-1]['id']}/respond",
            json={"decision": "accepter"},
            headers=actors.client,
        )
    )
    assert repeated["project_id"] == seen[-1]["project_id"]
    assert len(ok(client.get(f"{API}/projects", headers=actors.client))) == 1


def test_scenario_18_hundred_tasks(client: TestClient, actors: Actors) -> None:  # noqa: F811
    site = Site(client, actors)
    previous: str | None = None
    for s in range(5):
        stage = site.stage(f"Étape {s}")
        for t in range(20):
            task = site.task(stage, f"Tâche {s}-{t}", duration_days=1)
            if previous:
                ok(site.depends(task, previous))
            previous = task
    path = ok(client.get(f"{API}/projects/{site.pid}/critical-path", headers=actors.engineer))
    assert len(path["tasks"]) == 100 and path["total_days"] == 100
    assert all(t["critical"] for t in path["tasks"])


def _model(**parameters: Any) -> PredictionModel:
    return PredictionModel(
        version=1,
        algorithm="ridge",
        parameters=parameters,
        metrics={},
        sample_count=40,
        active=True,
    )


SIZE = len(
    engine.features(
        engine.Characteristics(Decimal(100), 1, 5, "maconnerie_briques", "tole", "standard")
    )
)


def _constant(value: float, size: int = SIZE) -> dict[str, Any]:
    """Modèle qui prédit toujours `value`."""
    zeros, ones = (0.0,) * size, (1.0,) * size
    return engine.RidgeModel(zeros, ones, zeros, value).to_json()


@pytest.mark.parametrize(
    "parameters",
    [
        pytest.param({}, id="vide"),
        pytest.param({"cost_m2": None, "duration": "x"}, id="non-numerique"),
        pytest.param({"cost_m2": {"intercept": 1}, "duration": {}}, id="incompatible"),
        pytest.param(
            {"cost_m2": _constant(-5.0), "duration": _constant(6.0)}, id="resultat-negatif"
        ),
        pytest.param(
            {"cost_m2": _constant(1_050_000.0, 3), "duration": _constant(6.0, 3)},
            id="nombre-de-variables",
        ),
    ],
)
def test_scenario_37_legacy_model_does_not_replace_trained_models(
    client: TestClient, db: Session, parameters: dict[str, Any]
) -> None:
    body = {
        **dict(zip(KEYS, HOUSES[1], strict=True)),
        "region": "Analamanga",
        "ai_parameters": AI_PARAMETERS,
    }
    rules = ok(client.post(f"{API}/simulations/estimate", json=body))
    db.add(_model(**parameters))
    db.commit()
    assert ok(client.post(f"{API}/simulations/estimate", json=body)) == rules


def test_scenario_35_legacy_model_does_not_override_catalog(
    client: TestClient, db: Session
) -> None:
    """Témoin : le repli ne masque pas un modèle correct (modèle de test, pas une vraie IA)."""
    body = {
        **dict(zip(KEYS, HOUSES[1], strict=True)),
        "region": "Analamanga",
        "ai_parameters": AI_PARAMETERS,
    }
    rules = ok(client.post(f"{API}/simulations/estimate", json=body))
    db.add(_model(cost_m2=_constant(rules["cost_per_m2"] * 1.1), duration=_constant(6.0)))
    db.commit()
    estimate = ok(client.post(f"{API}/simulations/estimate", json=body))
    assert estimate == rules
