"""Prédictions ML01 à ML06 (modèles du dossier models/ à la racine) — PostgreSQL réel."""

from __future__ import annotations

from typing import Any

import pytest
from fastapi.testclient import TestClient

from app.ai import catalog, predictor
from app.ai.schemas import AiSimulationIn
from tests.factories import API, auth_headers

pytestmark = pytest.mark.skipif(
    not all(predictor.available(c) for c in catalog.MODEL_DIRS),
    reason="modèles ML01 à ML06 absents du dossier models/",
)

PROJECT = {
    "surface_m2": 150,
    "num_floors": 2,
    "region": "Analamanga",
    "start_year": 2026,
    "finishing_level": "standard",
    "structure_type": "beton_arme",
    "wall_material": "brique_cuite",
}


def test_catalogue_public(client: TestClient) -> None:
    body = client.get(f"{API}/ai/catalog").json()
    assert [m["code"] for m in body["models"]] == list(catalog.MODEL_DIRS)
    assert all(m["available"] for m in body["models"])
    assert body["task_units"]["T03"] == "m³"
    assert "ne remplace pas" in body["notice"]


def test_projet_visiteur_budget_duree_materiaux(client: TestClient) -> None:
    response = client.post(f"{API}/ai/project", json=PROJECT)
    assert response.status_code == 200, response.text
    body = response.json()
    assert body["cost_mga"] > 0
    assert body["cost_mga"] == pytest.approx(body["cost_m2_mga"] * 150, rel=1e-3)
    assert 0 < body["duration_months"] < 60
    assert {m["code"] for m in body["materials"]} == set(catalog.MATERIALS)
    # Champs laissés vides : complétés par le code et signalés, jamais passés sous silence.
    completed = {c["field"] for c in body["completed"]}
    assert {"Fondations", "Toiture", "Pente du terrain"} <= completed
    assert "Structure" not in completed


def test_projet_region_hors_entrainement_signalee(client: TestClient) -> None:
    body = client.post(f"{API}/ai/project", json={**PROJECT, "region": "Sava"}).json()
    assert any("Sava" in w for w in body["warnings"])


@pytest.mark.parametrize(
    "change",
    [{"surface_m2": 5}, {"num_floors": 9}, {"region": "Paris"}, {"roof_type": "tole"}],
)
def test_projet_entrees_refusees(client: TestClient, change: dict[str, Any]) -> None:
    assert client.post(f"{API}/ai/project", json={**PROJECT, **change}).status_code == 422


def test_etape_et_tache_reservees_a_l_ingenieur(client: TestClient, make_user: Any) -> None:
    stage = {"stage_code": "E03", "tasks": 3, "quantity_m3": 20, "surface_m2": 120, "num_floors": 1}
    task = {"task_type": "T03", "material_type": "béton armé M25", "work_quantity": 40}
    assert client.post(f"{API}/ai/stage", json=stage).status_code == 401
    client_headers = auth_headers(client, make_user("CLIENT"))
    assert client.post(f"{API}/ai/task", json=task, headers=client_headers).status_code == 403

    eng = auth_headers(client, make_user("ENGINEER", with_mfa=True))
    response = client.post(f"{API}/ai/stage", json=stage, headers=eng)
    assert response.status_code == 200, response.text
    assert response.json()["duration_days"] > 0

    body = client.post(f"{API}/ai/task", json=task, headers=eng).json()
    assert body["unit"] == "m³"
    assert body["labour_hours"] > 0
    assert body["duration_days"] == pytest.approx(body["labour_hours"] / 48, abs=0.1)
    assert any(m["code"] == "ciment_kg" for m in body["materials"])

    # Électricité : pas de ML06 ; matériau incohérent avec la tâche : refusé.
    elec = {"task_type": "T10", "material_type": "point électrique", "work_quantity": 10}
    assert client.post(f"{API}/ai/task", json=elec, headers=eng).json()["materials"] is None
    wrong = {**task, "material_type": "terre"}
    assert client.post(f"{API}/ai/task", json=wrong, headers=eng).status_code == 422


def test_modele_absent_503(
    client: TestClient, monkeypatch: pytest.MonkeyPatch, tmp_path: Any
) -> None:
    predictor._load.cache_clear()
    monkeypatch.setattr(predictor, "models_dir", lambda: tmp_path)
    try:
        response = client.post(f"{API}/ai/project", json=PROJECT)
        assert response.status_code == 503
        assert response.json()["error"]["code"] == "model_unavailable"
    finally:
        predictor._load.cache_clear()


CLASSIC = {
    "surface": 120,
    "levels": 1,
    "rooms": 6,
    "construction_type": "mixte",
    "roof_type": "tuiles",
    "finish_level": "haut_standing",
}


def test_simulation_classique_aussi_estimee_par_l_ia(client: TestClient) -> None:
    """Même saisie que la simulation classique : les deux estimations sont comparables."""
    response = client.post(f"{API}/ai/simulation", json={**CLASSIC, "region": "Boeny"})
    assert response.status_code == 200, response.text
    body = response.json()
    assert body["cost_mga"] > 0 and body["duration_months"] > 0
    assert any("Mixte" in a for a in body["adaptations"])
    assert any("inclinée" in a for a in body["adaptations"])
    assert any("pièces" in a for a in body["adaptations"])
    # Choix traduits, donc non complétés ; région fournie, donc pas complétée non plus.
    completed = {c["field"] for c in body["completed"]}
    assert (
        not {"Structure", "Matériau des murs", "Toiture", "Niveau de finition", "Région"}
        & completed
    )

    same = predictor.predict_project(
        predictor.from_characteristics(AiSimulationIn(**{**CLASSIC, "region": "Boeny"}))[0]
    )
    assert body["cost_mga"] == same["cost_mga"]


def test_simulation_classique_sans_region_completee_et_signalee(client: TestClient) -> None:
    body = client.post(f"{API}/ai/simulation", json=CLASSIC).json()
    assert {"field": "Région", "value": "Analamanga"} in body["completed"]
    assert body["warnings"] == []


def test_simulation_classique_trop_petite_pour_l_ia(client: TestClient) -> None:
    response = client.post(f"{API}/ai/simulation", json={**CLASSIC, "surface": 12})
    assert response.status_code == 400
    assert response.json()["error"]["code"] == "surface_too_small"


@pytest.mark.parametrize("construction", ["maconnerie_briques", "beton_arme", "bois", "mixte"])
@pytest.mark.parametrize("roof", ["tole", "tuiles", "dalle"])
def test_toutes_les_combinaisons_classiques(construction: str, roof: str) -> None:
    for finish in ("economique", "standard", "haut_standing"):
        c = AiSimulationIn(
            surface=150, levels=2, rooms=6, construction_type=construction,  # type: ignore[arg-type]
            roof_type=roof, finish_level=finish,  # type: ignore[arg-type]
        )  # fmt: skip
        out = predictor.predict_from_characteristics(c)
        assert out["cost_mga"] > 0 and out["duration_months"] > 0
        assert all(m["quantity"] >= 0 for m in out["materials"])


def test_simulation_classique_precisions_facultatives_utilisees(client: TestClient) -> None:
    """Précisions saisies : plus complétées ; elles changent l'estimation des modèles."""
    details = {
        "region": "Analamanga",
        "start_month": 2,
        "floor_height": 3.0,
        "foundation_type": "semelles_beton_arme",
        "terrain_slope": "forte",
        "site_accessibility": "difficile",
    }
    body = client.post(f"{API}/ai/simulation", json={**CLASSIC, **details}).json()
    assert body["completed"] == []
    bare = client.post(f"{API}/ai/simulation", json={**CLASSIC, "region": "Analamanga"}).json()
    assert {c["field"] for c in bare["completed"]} == {
        "Mois de démarrage",
        "Hauteur sous plafond (m)",
        "Fondations",
        "Pente du terrain",
        "Accessibilité du chantier",
    }
    assert (body["cost_mga"], body["duration_months"]) != (
        bare["cost_mga"],
        bare["duration_months"],
    )
    bad = client.post(f"{API}/ai/simulation", json={**CLASSIC, "terrain_slope": "verticale"})
    assert bad.status_code == 422
