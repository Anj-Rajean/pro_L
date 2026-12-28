"""Entraîne ML05 (heures par unité), ML06 (matériaux par unité) et ML07 (quantité de travaux).

    cd ml && ../backend/.venv/bin/python src/train_task_models.py --out ../models/ml_complet

L'API refuse un modèle d'une autre version de scikit-learn : utiliser l'environnement du backend.
ML05 et ML06 reprennent les jeux de `data/processed` (T01–T12) et y ajoutent les tâches T13–T19 de
`features/task_extension.py`. Ils réapprennent un barème : leur erreur ne mesure aucun chantier.
ML07 est jugé sur les seuls devis malgaches, un projet étant écarté à chaque tour.
"""

from __future__ import annotations

import argparse
import json
from collections.abc import Callable
from pathlib import Path

import joblib
import numpy as np
import pandas as pd
import sklearn
from sklearn.compose import ColumnTransformer, TransformedTargetRegressor
from sklearn.ensemble import RandomForestRegressor
from sklearn.impute import SimpleImputer
from sklearn.pipeline import Pipeline
from sklearn.preprocessing import OneHotEncoder

from features.reference import HOURS_PER_DAY
from features.task_extension import CONSUMPTION, NEW_TARGETS, RATES, observed_quantities

SEED = 2026
SKLEARN_VERSION = "1.10.0"
NUMERIC = ["work_quantity", "work_area", "work_volume"]
CATEGORICAL = ["stage_code", "task_type", "work_unit", "material_type"]
BASE_TARGETS = ["ciment_kg", "sable_m3", "gravier_m3", "acier_kg", "briques_u", "bois_m3", "carrelage_m2", "peinture_L", "couverture_m2", "eau_L"]
TARGETS = [*BASE_TARGETS, *NEW_TARGETS]
NOTICE = "Barème APSR 2021 réappris : la précision ne mesure pas de chantiers réels."
PRIOR_WEIGHTS = (0, 1, 2, 4, 8)


def extension_rows(per_case: int = 60, seed: int = SEED) -> pd.DataFrame:
    """Lignes T13–T19 : quantités tirées entre 0,5 et 500, heures et matériaux au barème."""
    rng = np.random.default_rng(seed)
    rows = []
    for rate in RATES.itertuples(index=False):
        for stage in rate.stages:
            for q in np.exp(rng.uniform(np.log(0.5), np.log(500), per_case)):
                q = float(max(1, round(q))) if rate.work_unit == "unit" else round(float(q), 2)
                rows.append(
                    {
                        "stage_code": stage,
                        "task_type": rate.task_type,
                        "work_quantity": q,
                        "work_unit": rate.work_unit,
                        "work_area": q if rate.work_unit == "sqm" else np.nan,
                        "work_volume": q if rate.work_unit == "cum" else np.nan,
                        "material_type": rate.material_type,
                        "labour_hours": q * rate.days_per_unit * HOURS_PER_DAY,
                        **{t: q * v for t, v in CONSUMPTION[(rate.task_type, rate.material_type)].items()},
                        "donnee_synthetique": True,
                    }
                )
    return pd.DataFrame(rows)


def _split(data: Path, name: str, split: str) -> pd.DataFrame:
    return pd.read_csv(data / name / f"{split}.csv")


def table(data: Path, name: str, split: str, seed: int) -> pd.DataFrame:
    """Jeu d'origine complété. ML06 reçoit aussi la plomberie, absente de son jeu d'origine."""
    rows = [_split(data, name, split)]
    if name.startswith("ml06"):
        pipes = _split(data, "ml05_task_duration", split).query("task_type == 'T11'")
        rows.append(pipes.assign(tuyau_m=pipes.work_quantity))
    out = pd.concat([*rows, extension_rows(seed=seed)], ignore_index=True)
    for target in TARGETS:
        if target not in out:
            out[target] = 0.0
    out[TARGETS] = out[TARGETS].fillna(0.0)
    return out


def forest() -> TransformedTargetRegressor:
    prep = ColumnTransformer(
        [
            ("num", SimpleImputer(strategy="median", add_indicator=True), NUMERIC),
            ("cat", OneHotEncoder(handle_unknown="infrequent_if_exist", min_frequency=5, sparse_output=False), CATEGORICAL),
        ]
    )
    model = RandomForestRegressor(n_estimators=100, min_samples_leaf=2, random_state=SEED, n_jobs=-1)
    return TransformedTargetRegressor(Pipeline([("prep", prep), ("m", model)]), func=np.log1p, inverse_func=np.expm1)


def mape(real: np.ndarray, predicted: np.ndarray) -> float | None:
    used = real > 0
    return float(np.mean(np.abs(predicted[used] / real[used] - 1)) * 100) if used.any() else None


def _by_task(test: pd.DataFrame, real: np.ndarray, predicted: np.ndarray) -> dict[str, float | None]:
    return {t: mape(real[(test.task_type == t).to_numpy()], predicted[(test.task_type == t).to_numpy()]) for t in sorted(test.task_type.unique())}


def train_labour(data: Path) -> tuple[dict, dict]:
    train, test = (table(data, "ml05_task_duration", s, seed) for s, seed in (("train", SEED), ("test", SEED + 1)))
    model = forest().fit(train[NUMERIC + CATEGORICAL], train.labour_hours / train.work_quantity)
    predicted = model.predict(test[NUMERIC + CATEGORICAL]) * test.work_quantity.to_numpy()
    metrics = {"test_mape_par_tache": _by_task(test, test.labour_hours.to_numpy(), predicted), "lignes_entrainement": len(train)}
    return {
        "code": "ML05",
        "algorithme": "foret",
        "modele": model,
        "entrees_numeriques": NUMERIC,
        "entrees_categorielles": CATEGORICAL,
        "cible": "labour_hours",
        "cible_apprise": "labour_hours / work_quantity (log1p)",
        "avertissement": NOTICE,
    }, metrics


def train_materials(data: Path) -> tuple[dict, dict]:
    train, test = (table(data, "ml06_task_materials", s, seed) for s, seed in (("train", SEED), ("test", SEED + 1)))
    models, errors = {}, {}
    for target in TARGETS:
        models[target] = forest().fit(train[NUMERIC + CATEGORICAL], train[target] / train.work_quantity)
        predicted = models[target].predict(test[NUMERIC + CATEGORICAL]) * test.work_quantity.to_numpy()
        errors[target] = mape(test[target].to_numpy(), predicted)
    return {
        "code": "ML06",
        "modeles": models,
        "algorithmes": dict.fromkeys(TARGETS, "foret"),
        "entrees_numeriques": NUMERIC,
        "entrees_categorielles": CATEGORICAL,
        "cibles": TARGETS,
        "cible_apprise": "quantité de matériau / work_quantity (log1p)",
        "avertissement": NOTICE,
    }, {"test_mape_par_materiau": errors, "lignes_entrainement": len(train)}


def quantity_rows(data: Path) -> pd.DataFrame:
    """Quantité par m² bâti de chaque activité : devis malgaches et projets générés pour Madagascar."""
    projects = pd.read_csv(data / "construction_projects.csv").query("country == 'Madagascar'")
    tasks = pd.concat([pd.read_csv(data / "construction_tasks.csv"), observed_quantities()], ignore_index=True)
    rows = tasks[["project_id", "activity_id", "work_quantity"]].merge(projects[["project_id", "surface_m2", "num_floors"]], on="project_id")
    rows = rows[rows.work_quantity > 0].copy()
    rows["reel"] = rows.project_id.str.startswith("MG-")
    rows["log_ratio"] = np.log(rows.work_quantity / rows.surface_m2)
    return rows


def fit_ratios(rows: pd.DataFrame, weight: float) -> dict[str, float]:
    """Moyenne (log) des devis réels, ramenée vers les projets générés qui comptent pour `weight` devis."""
    out = {}
    for activity, group in rows.groupby("activity_id"):
        real, prior = group.log_ratio[group.reel], group.log_ratio[~group.reel]
        k = weight if len(prior) else 0
        if len(real) + k:
            out[str(activity)] = float((real.sum() + (k * prior.mean() if k else 0)) / (len(real) + k))
    return out


def fit_forest(rows: pd.DataFrame) -> Callable[[pd.DataFrame], np.ndarray]:
    """Forêt sur surface et niveaux ; les devis réels pèsent autant que les projets générés."""
    prep = ColumnTransformer([("cat", OneHotEncoder(handle_unknown="ignore", sparse_output=False), ["activity_id"])], remainder="passthrough")
    model = Pipeline([("prep", prep), ("m", RandomForestRegressor(n_estimators=60, min_samples_leaf=5, max_samples=0.3, random_state=SEED, n_jobs=-1))])
    columns = ["activity_id", "surface_m2", "num_floors"]
    weights = np.where(rows.reel, (~rows.reel).sum() / max(rows.reel.sum(), 1), 1.0)
    model.fit(rows[columns], rows.log_ratio, m__sample_weight=weights)
    return lambda x: model.predict(x[columns])


def cross_validate(rows: pd.DataFrame) -> pd.DataFrame:
    """Erreur (log) sur chaque projet malgache, prédit sans lui."""
    out = []
    for pid in sorted(rows.project_id[rows.reel].unique()):
        kept, held = rows[rows.project_id != pid], rows[rows.project_id == pid]
        candidates = {f"ratio_k{k}": held.activity_id.map(fit_ratios(kept, k)).to_numpy(float) for k in PRIOR_WEIGHTS}
        candidates["projets_generes"] = held.activity_id.map(fit_ratios(kept[~kept.reel], 1)).to_numpy(float)
        candidates["foret"] = fit_forest(kept)(held)
        for name, predicted in candidates.items():
            out.append(pd.DataFrame({"candidat": name, "project_id": pid, "activity_id": held.activity_id, "erreur": predicted - held.log_ratio}))
    return pd.concat(out, ignore_index=True).dropna()


def train_quantity(data: Path) -> tuple[dict, dict]:
    rows = quantity_rows(data)
    errors = cross_validate(rows)
    # Comparaison sur les activités que tous les candidats savent prédire.
    known = set(rows.activity_id[~rows.reel])
    shared = errors[errors.activity_id.isin(known)]
    scores = {
        name: {
            "mae_log": float(g.erreur.abs().mean()),
            "ecart_median_pct": float((np.exp(g.erreur.abs().median()) - 1) * 100),
            "n": len(g),
        }
        for name, g in shared.groupby("candidat")
    }
    chosen = min((n for n in scores if n.startswith("ratio_k")), key=lambda n: scores[n]["mae_log"])
    ratios = fit_ratios(rows, float(chosen.removeprefix("ratio_k")))
    selected = errors[errors.candidat == chosen]
    pooled = float(np.sqrt((selected.erreur**2).mean()))
    activities = {}
    for activity, ratio in ratios.items():
        own = selected.erreur[selected.activity_id == activity]
        real = int((rows.reel & (rows.activity_id == activity)).sum())
        # Écart type propre à l'activité, ramené vers celui de l'ensemble (3 projets fictifs).
        spread = float(np.sqrt(((own**2).sum() + 3 * pooled**2) / (len(own) + 3)))
        activities[activity] = {"ratio_m2": float(np.exp(ratio)), "ecart_log": spread, "projets_reels": real}
    artefact = {
        "code": "ML07",
        "algorithme": chosen,
        "activites": activities,
        "surface": [float(rows.surface_m2.min()), float(rows.surface_m2.max())],
        "entrees": ["activity_id", "surface_m2"],
        "cible": "work_quantity",
    }
    inside = selected.assign(limite=selected.activity_id.map({a: v["ecart_log"] for a, v in activities.items()}))
    metrics = {
        "validation": "un projet malgache écarté à chaque tour",
        "projets_reels": int(rows.project_id[rows.reel].nunique()),
        "candidats": scores,
        "retenu": chosen,
        "part_dans_la_fourchette_pct": float((inside.erreur.abs() <= inside.limite).mean() * 100),
        "activites": activities,
    }
    return artefact, metrics


def compare(old: Path, new: dict, data: Path) -> float:
    """Plus grand écart relatif entre l'ancien et le nouveau ML05 sur les tâches T01–T12 du test."""
    before = joblib.load(old)["modele"]
    test = _split(data, "ml05_task_duration", "test")[NUMERIC + CATEGORICAL]
    a, b = before.predict(test), new["modele"].predict(test)
    return float(np.max(np.abs(b / a - 1)) * 100)


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--data", type=Path, default=Path("data/processed"))
    parser.add_argument("--out", type=Path, required=True)
    parser.add_argument("--reference", type=Path, help="ancien ML05, pour mesurer l'écart sur T01–T12")
    args = parser.parse_args()
    if sklearn.__version__ != SKLEARN_VERSION:
        raise SystemExit(f"scikit-learn {SKLEARN_VERSION} est requis (installé : {sklearn.__version__}).")
    names = {"ML05": "ml05_task_duration", "ML06": "ml06_task_materials", "ML07": "ml07_task_quantity"}
    for train in (train_labour, train_materials, train_quantity):
        artefact, metrics = train(args.data)
        if artefact["code"] == "ML05" and args.reference:
            metrics["ecart_max_ancien_modele_pct"] = compare(args.reference, artefact, args.data)
        name = names[artefact["code"]]
        folder = args.out / name
        folder.mkdir(parents=True, exist_ok=True)
        joblib.dump(artefact, folder / f"{name}.joblib", compress=3)
        (folder / "metriques.json").write_text(json.dumps(metrics, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
        print(name, json.dumps(metrics, ensure_ascii=False, indent=1))


if __name__ == "__main__":
    main()
