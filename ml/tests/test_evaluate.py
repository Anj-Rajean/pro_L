import numpy as np
import pandas as pd
import pytest

from evaluate_models import evaluate, metrics


def test_metrics():
    m = metrics(np.array([100.0, 200.0]), np.array([110.0, 180.0]))
    assert m == {"n": 2, "mae": pytest.approx(15), "mape": pytest.approx(10), "r2": pytest.approx(0.9)}


def test_reel_et_synthetique_separes():
    rng = np.random.default_rng(1)
    surface = rng.uniform(50, 300, 80)
    rows = pd.DataFrame(
        {
            "surface_m2": surface,
            "num_floors": rng.integers(1, 4, 80),
            "start_year": [2020.0] * 79 + [np.nan],
            "country": "Madagascar",
            "cost_mga": surface * (500_000 + 1_000 * surface),
            "donnee_synthetique": [True] * 70 + [False] * 10,
        }
    )
    result = evaluate("ML01", rows.iloc[:60], rows.iloc[60:])
    assert result["ridge"]["synthetique"]["n"] == 10
    assert result["ridge"]["reel"]["n"] == 10
    assert result["lineaire"]["reel"]["mape"] < 1 < result["mediane"]["reel"]["mape"]
