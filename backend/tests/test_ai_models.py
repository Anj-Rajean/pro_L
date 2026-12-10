"""Modèles ML04 à ML06 appelés directement : exemples des scripts d'entraînement, robustesse sur
toutes les valeurs acceptées et cohérence des résultats (sans base de données)."""

from __future__ import annotations

import math

import numpy as np
import pandas as pd
import pytest

from app.ai import catalog, predictor
from app.ai.schemas import StageAiIn, TaskAiIn

pytestmark = pytest.mark.skipif(
    not all(predictor.available(c) for c in catalog.MODEL_DIRS),
    reason="modèles ML04 à ML06 absents du dossier models/",
)


def _raw(code: str, row: dict[str, object]) -> float:
    """Appel direct du modèle, comme dans la section « Exemple d'utilisation » des scripts."""
    a = predictor.load(code)
    cols = a["entrees_numeriques"] + a["entrees_categorielles"]
    return float(a["modele"].predict(pd.DataFrame([row])[cols])[0])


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


def test_plus_de_travaux_plus_d_heures() -> None:
    task = {"task_type": "T04", "material_type": "brique"}
    h10, h100 = (
        predictor.predict_task(TaskAiIn(**task, work_quantity=q))["labour_hours"] for q in (10, 100)
    )
    assert h100 > h10


def test_version_de_scikit_learn_differente_refusee(monkeypatch: pytest.MonkeyPatch) -> None:
    import sklearn

    predictor._load.cache_clear()
    monkeypatch.setattr(sklearn, "__version__", "0.0.1")
    try:
        with pytest.raises(predictor.ModelUnavailableError, match=r"1\.10\.0"):
            predictor.load("ML04")
    finally:
        predictor._load.cache_clear()
