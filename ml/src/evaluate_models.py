"""Compare les algorithmes candidats sur les jeux de test ML01 (coût) et ML02 (durée).

Les erreurs sont données séparément pour les lignes réelles et synthétiques : sur les secondes,
elles mesurent la reproduction du générateur, pas la qualité sur de vrais chantiers.
Aucun modèle n'est enregistré ni chargé dans l'application.
"""

from __future__ import annotations

import argparse
import json
from pathlib import Path

import numpy as np
import pandas as pd
from sklearn.dummy import DummyRegressor
from sklearn.ensemble import GradientBoostingRegressor, RandomForestRegressor
from sklearn.linear_model import LinearRegression, Ridge
from sklearn.metrics import mean_absolute_error, r2_score
from sklearn.pipeline import make_pipeline
from sklearn.preprocessing import StandardScaler

SEED = 2026
DATASETS = {"ML01": "ml01_budget", "ML02": "ml02_project_duration"}


def candidates() -> dict[str, object]:
    """Réglages par défaut, sans recherche d'hyperparamètres ; ridge : pénalité de l'application."""
    return {
        "mediane": DummyRegressor(strategy="median"),
        "lineaire": make_pipeline(StandardScaler(), LinearRegression()),
        "ridge": make_pipeline(StandardScaler(), Ridge(alpha=1.0)),
        "foret": RandomForestRegressor(n_estimators=300, random_state=SEED, n_jobs=-1),
        "boosting": GradientBoostingRegressor(random_state=SEED),
    }


def inputs(rows: pd.DataFrame, year: float) -> pd.DataFrame:
    """Entrées présentes dans les sources ; `year` (médiane d'entraînement) remplace l'absente."""
    return pd.DataFrame(
        {
            "surface": rows["surface_m2"],
            "niveaux": rows["num_floors"],
            "annee": rows["start_year"].fillna(year),
            "inde": (rows["country"] == "Inde").astype(int),
        }
    )


def metrics(actual: np.ndarray, predicted: np.ndarray) -> dict[str, float]:
    return {
        "n": len(actual),
        "mae": float(mean_absolute_error(actual, predicted)),
        "mape": float(np.mean(np.abs(actual - predicted) / actual) * 100),
        "r2": float(r2_score(actual, predicted)),
    }


def evaluate(code: str, train: pd.DataFrame, test: pd.DataFrame) -> dict[str, dict]:
    """ML01 : on apprend le coût au m² (comme l'application) et on mesure le coût total."""
    year = float(train["start_year"].median())
    x_train, x_test = inputs(train, year), inputs(test, year)
    if code == "ML01":
        y_train, actual = train["cost_mga"] / train["surface_m2"], test["cost_mga"].to_numpy()
        scale = test["surface_m2"].to_numpy()
    else:
        y_train, actual = train["duration_months"], test["duration_months"].to_numpy()
        scale = np.ones(len(test))
    synthetic = test["donnee_synthetique"].to_numpy(dtype=bool)
    result = {}
    for name, model in candidates().items():
        predicted = model.fit(x_train, y_train).predict(x_test) * scale
        result[name] = {
            "synthetique": metrics(actual[synthetic], predicted[synthetic]),
            "reel": metrics(actual[~synthetic], predicted[~synthetic]),
        }
    return result


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--data", type=Path, default=Path("data/processed"))
    args = parser.parse_args()
    report = {}
    for code, folder in DATASETS.items():
        train, test = (pd.read_csv(args.data / folder / f"{s}.csv") for s in ("train", "test"))
        report[code] = evaluate(code, train, test)
        print(f"\n{code} : {len(train)} lignes d'entraînement, {len(test)} lignes de test")
        for name, groups in report[code].items():
            for group, m in groups.items():
                print(
                    f"  {name:9} {group:12} n={m['n']:<4} MAE={m['mae']:>14,.2f} "
                    f"MAPE={m['mape']:6.1f} %  R²={m['r2']:6.2f}"
                )
    (args.data / "evaluation.json").write_text(json.dumps(report, indent=2), encoding="utf-8")


if __name__ == "__main__":
    main()
