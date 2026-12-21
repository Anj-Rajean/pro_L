from pathlib import Path

import numpy as np
import pandas as pd
import pytest

pytest.importorskip("torch")
import pytorch_synthetic as trainer

ROOT = Path(__file__).resolve().parents[2]
RUN = ROOT / "models/v3_models/runs/synthetique_integral"


@pytest.mark.skipif(not RUN.exists(), reason="Poids PyTorch locaux non disponibles")
@pytest.mark.parametrize("code", trainer.BASE)
def test_deployed_predictions(code, monkeypatch):
    monkeypatch.syspath_prepend(str(ROOT / "backend"))
    from app.ai.v03_runtime import decode, totals

    model = decode(code, (ROOT / f"models/ml_complet/v03/{code}.npz").read_bytes())
    if code in trainer.TASKS:
        rows = [
            dict(zip(model["fields"], key.split("|"), strict=True), work_quantity=17.5)
            for key in model["categories"]
        ]
    else:
        rows = [
            {
                "surface_m2": area,
                "num_floors": 2,
                "start_year": 2025,
                "start_month": month,
                "country": "Madagascar",
                "region": region,
                "building_type": "maison individuelle (R+1)",
                "floor_height": 3,
                "stage_code": "E03",
                "tasks": 3,
                "quantity_m": 2,
                "quantity_m2": 20,
                "quantity_m3": 31,
                "quantity_kg": 480,
                "quantity_point": 0,
            }
            for area, region, month in [(150, "Analamanga", 5), (215, "Autre", None)]
        ]
    expected = trainer.predict(
        RUN / code.lower() / f"{trainer.LEGACY[code]}.pt", pd.DataFrame(rows)
    )
    actual = pd.DataFrame([totals(model, row) for row in rows])
    np.testing.assert_allclose(actual[expected.columns], expected, rtol=1e-5, atol=1e-4)
