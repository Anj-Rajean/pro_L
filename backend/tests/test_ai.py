"""Prédictions par IA : projet (modèles v2), étapes et tâches (ML04 à ML06) — PostgreSQL réel."""

from __future__ import annotations

from datetime import date
from typing import Any

import pytest
from fastapi.testclient import TestClient

from app.ai import catalog, predictor, v2
from app.ai import v2_catalog as cat
from app.ai.schemas import AiSimulationIn
from app.core import clock
from tests.factories import API, auth_headers

pytestmark = pytest.mark.skipif(
    not (
        all(v2.available(c) for c in cat.FILES)
        and all(predictor.available(c) for c in catalog.MODEL_DIRS)
    ),
    reason="modèles v2 ou ML04 à ML06 absents du dossier models/",
)

PROJECT: dict[str, Any] = {**cat.DEFAULTS, "zone_cyclonique": False}
DETAILS = {k: PROJECT[k] for k in cat.DETAIL_FIELDS}
CLASSIC = {
    "surface": 120,
    "levels": 2,
    "rooms": 6,
    "construction_type": "maconnerie_briques",
    "roof_type": "tole",
    "finish_level": "standard",
    "region": "Analamanga",
    "details": DETAILS,
}


@pytest.fixture(autouse=True)
def _reference_simulation_date(monkeypatch: pytest.MonkeyPatch) -> None:
    # La maison de référence démarre en mai 2026, deux mois après cette date de simulation.
    monkeypatch.setattr(clock, "today", lambda: date(2026, 3, 1))


def test_catalogue_public(client: TestClient) -> None:
    body = client.get(f"{API}/ai/catalog").json()
    codes = [m["code"] for m in body["models"]]
    assert codes == [*cat.FILES, "relationnel", *catalog.MODEL_DIRS]
    assert all(m["available"] for m in body["models"])
    assert body["v2_defaults"]["nature_sol"] == "laterite_ferme"
    assert body["v2_bounds"]["annee"] == [2026, 2029]
    assert len(body["v2_detail_fields"]) == 14
    assert "saison_demarrage" not in body["v2_detail_fields"]
    assert body["v2_bounds"]["mois_demarrage"] == [1, 12]
    assert body["task_units"]["T03"] == "m³"


def test_projet_visiteur_prix_durees_quantites_ouvriers(client: TestClient) -> None:
    response = client.post(f"{API}/ai/project", json=PROJECT)
    assert response.status_code == 200, response.text
    body = response.json()
    # Maison de référence du modèle : mêmes valeurs que le script officiel predict.py.
    assert (body["cost_m2_mga"], body["cost_mga"]) == (1_638_000, 245_700_000)
    assert (body["duration_total_days"], body["duration_months"]) == (212, 7.1)
    ciment = next(q for q in body["quantities"] if q["code"] == "total_ciment_sacs_50kg")
    assert (ciment["label"], ciment["quantity"]) == ("Ciment", 668)
    assert body["purchase_order"]["total_bars"] == 471
    assert body["labour"]["workers"] >= 2  # selon le référentiel de la base de test
    assert "0000" not in body["labour"]["basis"]
    assert body["material_costs"]["total_mga"] > 0
    # Modèle relationnel : mêmes valeurs que relationnel/predict.py pour cette maison.
    assert body["relational"]["total_mga"] == 258_584_000
    assert body["relational"]["calendar_days"] == 190
    assert len(body["relational"]["stages"]) == 14
    assert body["model_version"] == "ml_complet_v2_mada"
    assert "defaults_used" not in body
    assert "synthétiques" in body["notice"]
    assert "Écart habituel : 32 % pour le prix, 62 % pour la durée." in body["notice"]


def test_projet_annee_future_utilise_les_prix_de_reference(
    client: TestClient, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setattr(clock, "today", lambda: date(2026, 12, 21))
    future = client.post(f"{API}/ai/project", json={**PROJECT, "annee": 2027, "mois_demarrage": 2})
    assert future.status_code == 200
    result = future.json()
    assert result["cost_mga"] > 0
    assert result["duration_months"] > 0
    assert any("ariary de 2026" in warning for warning in result["warnings"])


def test_projet_date_hors_fenetre_refusee(client: TestClient) -> None:
    response = client.post(
        f"{API}/ai/project", json={**PROJECT, "annee": 2029, "mois_demarrage": 4}
    )
    assert response.status_code == 422
    assert response.json()["error"]["code"] == "invalid_start_date"
    assert response.json()["error"]["fields"][0]["field"] == "annee"


def test_projet_entre_24_et_36_mois_est_indicatif(client: TestClient) -> None:
    response = client.post(
        f"{API}/ai/project", json={**PROJECT, "annee": 2028, "mois_demarrage": 4}
    )
    assert response.status_code == 200
    assert any("résultats sont indicatifs" in warning for warning in response.json()["warnings"])


@pytest.mark.parametrize(
    "change",
    [
        {"annee": 2101},
        {"surface_habitable_m2": 600},
        {"nb_niveaux": 5},
        {"nature_sol": "argile"},
        {"region": "Paris"},
        {"nature_sol": None},
        {"nature_sol": "pente_moyenne"},  # pente sans mur de soutènement
    ],
)
def test_projet_entrees_refusees(client: TestClient, change: dict[str, Any]) -> None:
    assert client.post(f"{API}/ai/project", json={**PROJECT, **change}).status_code == 422


def test_projet_variable_manquante_refusee(client: TestClient) -> None:
    incomplete = {k: v for k, v in PROJECT.items() if k != "autonomie_eau"}
    response = client.post(f"{API}/ai/project", json=incomplete)
    assert response.status_code == 422


def test_etape_et_tache_reservees_a_l_ingenieur(client: TestClient, make_user: Any) -> None:
    stage = {"stage_code": "E03", "tasks": 3, "quantity_m3": 20, "surface_m2": 120, "num_floors": 1}
    task = {"task_type": "T03", "material_type": "béton armé M25", "work_quantity": 40}
    assert client.post(f"{API}/ai/stage", json=stage).status_code == 401
    client_headers = auth_headers(client, make_user("CLIENT"))
    assert client.post(f"{API}/ai/task", json=task, headers=client_headers).status_code == 403

    eng = auth_headers(client, make_user("ENGINEER", with_mfa=True, verified=True))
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
    v2._load.cache_clear()
    monkeypatch.setattr(predictor, "models_dir", lambda: tmp_path)
    try:
        response = client.post(f"{API}/ai/project", json=PROJECT)
        assert response.status_code == 503
        assert response.json()["error"]["code"] == "model_unavailable"
    finally:
        v2._load.cache_clear()


def test_simulation_estimee_par_l_ia(client: TestClient) -> None:
    """Saisie de la simulation et ses détails : prix, durées, quantités, ouvriers."""
    response = client.post(f"{API}/ai/simulation", json={**CLASSIC, "surface": 150})
    assert response.status_code == 200, response.text
    body = response.json()
    # Maçonnerie de briques + tôle + 150 m² R+1 standard = la maison de référence.
    assert (body["cost_mga"], body["duration_total_days"]) == (245_700_000, 212)
    assert body["purchase_order"]["sand_trucks"] == 12
    assert body["labour"]["workers"] >= 2
    assert any("pièces" in a for a in body["adaptations"])
    assert any("Tôle" in a for a in body["adaptations"])


def test_simulation_parpaings(client: TestClient) -> None:
    response = client.post(
        f"{API}/ai/simulation", json={**CLASSIC, "construction_type": "beton_arme"}
    )
    assert response.status_code == 200
    body = response.json()
    codes = {m["code"] for m in body["quantities"]}
    assert "total_parpaings_pcs" in codes and "total_briques_cuites_pcs" not in codes
    assert not any("brique cuite" in note for note in body["adaptations"])


def test_simulation_precisions_prioritaires(client: TestClient) -> None:
    body = client.post(
        f"{API}/ai/simulation",
        json={**CLASSIC, "materiau_mur_principal": "parpaing_creux", "type_toiture": "tole_galva"},
    ).json()
    assert not any("Tôle" in a for a in body["adaptations"])
    assert any(q["code"] == "total_parpaings_pcs" for q in body["quantities"])
    assert not any(q["code"] == "total_briques_cuites_pcs" for q in body["quantities"])


@pytest.mark.parametrize(
    ("change", "field"),
    [
        ({"region": None}, "region"),
        ({"surface": 30}, "surface"),
        ({"levels": 5}, "levels"),
        ({"construction_type": "bois"}, "construction_type"),
    ],
)
def test_simulation_hors_domaine(client: TestClient, change: dict[str, Any], field: str) -> None:
    response = client.post(f"{API}/ai/simulation", json={**CLASSIC, **change})
    assert response.status_code == 400
    error = response.json()["error"]
    assert error["code"] == "out_of_domain"
    assert error["fields"][0]["field"] == field


def test_simulation_bois_avec_murs_precises(client: TestClient) -> None:
    body = {**CLASSIC, "construction_type": "bois", "materiau_mur_principal": "parpaing_creux"}
    assert client.post(f"{API}/ai/simulation", json=body).status_code == 200


def test_simulation_details_obligatoires(client: TestClient) -> None:
    no_details = {k: v for k, v in CLASSIC.items() if k != "details"}
    assert client.post(f"{API}/ai/simulation", json=no_details).status_code == 422
    slope = {**CLASSIC, "details": {**DETAILS, "nature_sol": "pente_forte"}}
    error = client.post(f"{API}/ai/simulation", json=slope).json()["error"]
    assert error["fields"][0]["field"] == "details.mur_soutenement_m2"


@pytest.mark.parametrize("construction", ["maconnerie_briques", "beton_arme", "mixte"])
@pytest.mark.parametrize("roof", ["tole", "tuiles", "dalle"])
def test_toutes_les_combinaisons_classiques(construction: str, roof: str) -> None:
    for finish in ("economique", "standard", "haut_standing"):
        c = AiSimulationIn(**{
            **CLASSIC, "construction_type": construction, "roof_type": roof, "finish_level": finish,
        })  # fmt: skip
        out = v2.predict_from_characteristics(c)
        assert out["cost_mga"] > 0 and out["duration_total_days"] > 0 and out["quantities"]


def test_v03_comparison(client: TestClient) -> None:
    for route, payload in [("project", PROJECT), ("simulation", {**CLASSIC, "surface": 150})]:
        result = client.post(f"{API}/ai/{route}?compare_v03=true", json=payload).json()
        assert result["model_version"] == "ml_complet_v2_mada"
        alt = result["v03"]
        assert alt["cost_mga"] > 0 and alt["duration_months"] > 0
        assert len(alt["quantities"]) == 10 and "purchase_order" not in alt


def test_v03_planning(client: TestClient, make_user: Any) -> None:
    eng = auth_headers(client, make_user("ENGINEER", with_mfa=True, verified=True))
    stage = {
        "engine": "v03",
        "stage_code": "E03",
        "tasks": 3,
        "quantity_m3": 20,
        "surface_m2": 120,
        "num_floors": 1,
    }
    task = {
        "engine": "v03",
        "stage_code": "E03",
        "task_type": "T03",
        "material_type": "béton armé M25",
        "work_quantity": 40,
    }
    assert client.post(f"{API}/ai/stage", json=stage, headers=eng).json()["duration_days"] > 0
    result = client.post(f"{API}/ai/task", json=task, headers=eng).json()
    assert "V03" in result["notice"] and result["materials"] and result["labour_hours"] > 0
    task["material_type"] = "béton 1:4:8"
    assert client.post(f"{API}/ai/task", json=task, headers=eng).status_code == 422


def test_v03_unavailable_no_fallback(
    client: TestClient, tmp_path: Any, monkeypatch: pytest.MonkeyPatch
) -> None:
    from app.ai import v03

    missing = tmp_path / "ML01.npz"
    monkeypatch.setattr(v03, "path", lambda _: missing)
    for corrupt in (False, True):
        if corrupt:
            missing.write_bytes(b"corrompu")
        response = client.post(f"{API}/ai/project?compare_v03=true", json=PROJECT)
        assert response.status_code == 503 and "model_unavailable" in response.text
    assert client.post(f"{API}/ai/project", json=PROJECT).json().get("v03") is None


def test_invalid_density_and_numeric_types(client: TestClient) -> None:
    dense = {"nb_chambres": 20, "nb_sdb_wc": 6}
    for change in ({"nb_chambres": True}, {"surface_habitable_m2": 40, **dense}):
        assert client.post(f"{API}/ai/project", json={**PROJECT, **change}).status_code == 422
    for change in ({"rooms": 40}, {"surface": 40, "details": {**DETAILS, **dense}}):
        assert client.post(f"{API}/ai/simulation", json={**CLASSIC, **change}).status_code == 422


def test_task_input_limits(client: TestClient, make_user: Any) -> None:
    eng = auth_headers(client, make_user("ENGINEER", with_mfa=True, verified=True))
    task = {"task_type": "T03", "material_type": "béton armé M25", "work_quantity": "20.5"}
    for engine in ("legacy", "v03"):
        for change in (
            {"workers": True},
            {"work_quantity": True},
            {"hours_per_day": 0.0001},
            {"work_quantity": 0.0001},
            {"work_quantity": 0.01},
            {"work_quantity": 1e7},
        ):
            body = {**task, "engine": engine, **change}
            response = client.post(f"{API}/ai/task", json=body, headers=eng)
            if change.get("work_quantity") in (0.01, 1e7):
                assert response.status_code == 400
                assert response.json()["error"]["code"] == "invalid_duration"
            else:
                assert response.status_code == 422
        assert (
            client.post(f"{API}/ai/task", json={**task, "engine": engine}, headers=eng).status_code
            == 200
        )
