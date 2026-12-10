"""Modèles ML01 à ML06 appelés directement : exemples des scripts d'entraînement, robustesse sur
toutes les valeurs acceptées et cohérence des résultats (sans base de données)."""

from __future__ import annotations

import math

import numpy as np
import pandas as pd
import pytest

from app.ai import catalog, predictor
from app.ai.schemas import ProjectAiIn, StageAiIn, TaskAiIn

pytestmark = pytest.mark.skipif(
    not all(predictor.available(c) for c in catalog.MODEL_DIRS),
    reason="modèles ML01 à ML06 absents du dossier models/",
)


def _raw(code: str, row: dict[str, object]) -> float:
    """Appel direct du modèle, comme dans la section « Exemple d'utilisation » des scripts."""
    a = predictor.load(code)
    cols = a["entrees_numeriques"] + a["entrees_categorielles"]
    return float(a["modele"].predict(pd.DataFrame([row])[cols])[0])


def test_ml03_identique_a_l_exemple_du_script() -> None:
    a = predictor.load("ML03")
    row = {
        "surface_m2": 150, "num_floors": 2, "footprint_m2": 75, "side_m_estimated": math.sqrt(75),
        "wall_thickness_m": 0.22, "start_year": 2026, "floor_height": np.nan, "country": "Madagascar",
        "building_type": "maison individuelle (R+1)", "region": "Analamanga",
        "finishing_level": "standard", "structure_type": "beton_arme",
        "foundation_type": "semelles_isolees", "wall_material": "brique_cuite", "roof_type": "inclinee",
        "terrain_slope": "plat", "site_accessibility": "facile",
    }  # fmt: skip
    cols = a["entrees_numeriques"] + a["entrees_categorielles"]
    expected = {m: a["modeles"][m].predict(pd.DataFrame([row])[cols])[0] * 150 for m in a["cibles"]}
    body = ProjectAiIn(
        surface_m2=150, num_floors=2, start_year=2026, finishing_level="standard",
        structure_type="beton_arme", foundation_type="semelles_isolees", wall_material="brique_cuite",
        roof_type="inclinee", terrain_slope="plat", site_accessibility="facile",
    )  # fmt: skip
    got = {m["code"]: m["quantity"] for m in predictor.predict_project(body)["materials"]}
    for code, value in expected.items():
        assert got[code] == pytest.approx(max(value, 0), abs=1 if code == "briques_u" else 0.01)


def test_ml04_identique_a_l_exemple_du_script() -> None:
    expected = _raw("ML04", {
        "tasks": 5, "quantity_kg": 6000, "quantity_m": 0, "quantity_m2": 900, "quantity_m3": 60,
        "quantity_point": 0, "surface_m2": 300, "num_floors": 3, "start_year": 2026, "start_month": 3,
        "stage_code": "E03", "country": "Madagascar", "building_type": "maison individuelle (R+2)",
        "region": "Analamanga",
    })  # fmt: skip
    body = StageAiIn(
        stage_code="E03", tasks=5, quantity_kg=6000, quantity_m2=900, quantity_m3=60,
        surface_m2=300, num_floors=3, start_year=2026, start_month=3,
    )  # fmt: skip
    assert predictor.predict_stage(body)["duration_days"] == pytest.approx(expected, abs=0.05)


def test_ml05_identique_a_l_exemple_du_script() -> None:
    row = {"work_quantity": 40.0, "work_area": np.nan, "work_volume": 40.0, "stage_code": "E03",
           "task_type": "T03", "work_unit": "cum", "material_type": "béton armé M25"}  # fmt: skip
    expected = _raw("ML05", row) * 40
    body = TaskAiIn(
        task_type="T03", material_type="béton armé M25", work_quantity=40, stage_code="E03"
    )
    out = predictor.predict_task(body)
    assert out["labour_hours"] == pytest.approx(expected, abs=0.05)
    assert out["duration_days"] == pytest.approx(expected / 48, abs=0.05)


@pytest.mark.parametrize("task", list(catalog.TASKS))
def test_toutes_les_taches_et_materiaux(task: str) -> None:
    for material in catalog.TASK_MATERIALS[task]:
        for stage in catalog.TASK_STAGES[task]:
            out = predictor.predict_task(
                TaskAiIn(task_type=task, material_type=material, work_quantity=25, stage_code=stage)  # type: ignore[arg-type]
            )
            assert math.isfinite(out["labour_hours"]) and out["labour_hours"] > 0
            if task in catalog.ML06_TASKS:
                assert out["materials"] is not None
                assert all(m["quantity"] > 0 for m in out["materials"])
            else:
                assert out["materials"] is None


@pytest.mark.parametrize("building", list(catalog.BUILDING_TYPES))
def test_tous_les_types_de_batiment_et_regions(building: str) -> None:
    for region in catalog.REGIONS:
        out = predictor.predict_project(
            ProjectAiIn(surface_m2=200, num_floors=2, building_type=building, region=region)  # type: ignore[arg-type]
        )
        assert out["cost_mga"] > 0 and 0 < out["duration_months"] < 120
        assert len(out["materials"]) == len(catalog.MATERIALS)
        assert all(m["quantity"] >= 0 for m in out["materials"])
        assert (region not in catalog.TRAINED_REGIONS) == any(region in w for w in out["warnings"])


@pytest.mark.parametrize("floors", [1, 2, 3, 4, 5])
def test_toutes_les_valeurs_facultatives(floors: int) -> None:
    for field, choices in catalog.OPTIONAL_CHOICES.items():
        for value in choices:
            body = ProjectAiIn(surface_m2=150, num_floors=floors, **{field: value})  # type: ignore[arg-type]
            out = predictor.predict_project(body)
            assert out["cost_mga"] > 0
            assert catalog.FIELD_LABELS[field] not in {c["field"] for c in out["completed"]}


def test_plus_grand_coute_plus_et_consomme_plus() -> None:
    small, big = (
        predictor.predict_project(ProjectAiIn(surface_m2=s, num_floors=1, start_year=2026))
        for s in (80, 400)
    )
    assert big["cost_mga"] > small["cost_mga"]
    assert big["duration_months"] >= small["duration_months"]
    qty = {m["code"]: m["quantity"] for m in small["materials"]}
    assert all(m["quantity"] > qty[m["code"]] for m in big["materials"] if m["code"] == "ciment_kg")
    task = {"task_type": "T04", "material_type": "brique"}
    h10, h100 = (
        predictor.predict_task(TaskAiIn(**task, work_quantity=q))["labour_hours"] for q in (10, 100)
    )
    assert h100 > h10


def test_tout_renseigne_rien_n_est_complete() -> None:
    body = ProjectAiIn(
        surface_m2=150, num_floors=2, start_year=2026, start_month=5, floor_height=2.8, region="Analamanga",
        finishing_level="standard", structure_type="beton_arme", foundation_type="semelles_isolees",
        wall_material="brique_cuite", roof_type="inclinee", terrain_slope="plat",
        site_accessibility="facile",
    )  # fmt: skip
    assert predictor.predict_project(body)["completed"] == []


def test_version_de_scikit_learn_differente_refusee(monkeypatch: pytest.MonkeyPatch) -> None:
    import sklearn

    predictor._load.cache_clear()
    monkeypatch.setattr(sklearn, "__version__", "0.0.1")
    try:
        with pytest.raises(predictor.ModelUnavailableError, match=r"1\.10\.0"):
            predictor.load("ML04")
    finally:
        predictor._load.cache_clear()


def test_ml03_utilise_les_valeurs_completees_affichees() -> None:
    """Champs vides : ML03 reçoit les valeurs annoncées à l'utilisateur, pas « inconnu »."""
    empty = predictor.predict_project(ProjectAiIn(surface_m2=150, num_floors=2, start_year=2026))
    values = {
        field: next(k for k, v in catalog.OPTIONAL_CHOICES[field].items() if v == shown["value"])
        for shown in empty["completed"]
        for field, label in catalog.FIELD_LABELS.items()
        if label == shown["field"] and field in catalog.OPTIONAL_CHOICES
    }
    assert len(values) == len(catalog.OPTIONAL_CHOICES)
    explicit = predictor.predict_project(
        ProjectAiIn(surface_m2=150, num_floors=2, start_year=2026, **values)  # type: ignore[arg-type]
    )
    assert empty["materials"] == explicit["materials"]
