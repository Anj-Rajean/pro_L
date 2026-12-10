"""Compare, sur les jeux de test de l'entraînement, les prédictions des modèles ML04 à ML06 faites par
le code de l'application (app/ai), les valeurs observées et les métriques enregistrées à
l'entraînement (models/*/metriques.json). ML01 à ML03 (v1) ont été remplacés par les modèles v2 le
11/12/2026 : leur parité avec le script officiel est vérifiée par tests/test_ai_v2.py.

Usage (depuis backend/) :
    .venv/bin/python -m qa.compare_ai_models /chemin/vers/processed /dossier/de/sortie

Le début de chaque script d'entraînement (chargement, ajout des lignes réelles, recalibrage du
synthétique) est rejoué sur une COPIE des fichiers dans le dossier de sortie : rien n'est écrit dans
le dossier d'entraînement ni dans models/. Aucun modèle n'est entraîné ni modifié.
"""

from __future__ import annotations

import contextlib
import io
import json
import math
import shutil
import sys
from pathlib import Path
from typing import Any

import numpy as np
import pandas as pd
from pydantic import ValidationError

from app.ai import catalog, predictor
from app.ai.schemas import StageAiIn, TaskAiIn

# Ligne où commence, dans chaque script, la première section qui entraîne un modèle.
STOP_AT = {
    "ML04": "# ## 5. Comparaison des algorithmes",
    "ML05": "# ## 5. Comparaison des algorithmes",
    "ML06": "# ## 5. Comparaison des algorithmes",
}


def replay(processed: Path, out: Path, code: str) -> dict[str, Any]:
    """Exécute le début du script d'entraînement sur une copie ; renvoie ses variables."""
    name = catalog.MODEL_DIRS[code]
    work = out / "rejeu" / name
    if work.exists():
        shutil.rmtree(work)
    shutil.copytree(
        processed / name,
        work,
        ignore=shutil.ignore_patterns("modele", "*.ipynb", "*.xlsx", "__pycache__"),
    )
    lines = (work / f"{name}.py").read_text(encoding="utf-8").splitlines()
    stop = next(i for i, line in enumerate(lines) if line.startswith(STOP_AT[code]))
    namespace: dict[str, Any] = {"__file__": str(work / f"{name}.py"), "__name__": "rejeu"}
    with contextlib.redirect_stdout(io.StringIO()):
        exec(compile("\n".join(lines[:stop]), str(work / f"{name}.py"), "exec"), namespace)  # noqa: S102
    return namespace


def recorded(code: str) -> dict[str, Any]:
    name = catalog.MODEL_DIRS[code]
    data: dict[str, Any] = json.loads(
        (predictor.models_dir() / name / "metriques.json").read_text(encoding="utf-8")
    )
    return data


def metrics(y: Any, p: Any, reel: Any) -> dict[str, dict[str, float]]:
    """Mêmes définitions que les scripts (MAPE sur les cibles non nulles)."""
    y, p, reel = np.asarray(y, float), np.asarray(p, float), np.asarray(reel, bool)

    def one(a: np.ndarray, b: np.ndarray) -> dict[str, float]:
        if len(a) == 0:
            return {
                "n": 0,
                "mae": math.nan,
                "mape": math.nan,
                "mediane_ape": math.nan,
                "r2": math.nan,
            }
        nz = a != 0
        ape = np.abs((a[nz] - b[nz]) / a[nz]) * 100
        ss = ((a - a.mean()) ** 2).sum()
        return {
            "n": len(a),
            "mae": float(np.abs(a - b).mean()),
            "mape": float(ape.mean()) if nz.any() else math.nan,
            "mediane_ape": float(np.median(ape)) if nz.any() else math.nan,
            "r2": float(1 - ((a - b) ** 2).sum() / ss) if len(a) > 1 and ss > 0 else math.nan,
        }

    return {
        "tout": one(y, p),
        "reel": one(y[reel], p[reel]),
        "synthetique": one(y[~reel], p[~reel]),
    }


def _nan(v: Any) -> bool:
    return v is None or (isinstance(v, float) and math.isnan(v))


def _row(r: pd.Series, cols: list[str]) -> dict[str, Any]:
    return {c: (None if _nan(r[c]) else r[c]) for c in cols}


# --- Outils communs -----------------------------------------------------------------------------


def _parity(out: pd.DataFrame, code: str) -> dict[str, Any]:
    m = out["prediction_formulaire"].notna()
    a, b = out.loc[m, "prediction_formulaire"], out.loc[m, "prediction_app"]
    tol = 1.0 if code == "ML01" else 0.051  # arrondis de l'API : 1 Ar, 0,1 mois
    diff = (a - b).abs()
    return {"n": int(m.sum()), "ecart_max": float(diff.max()) if m.any() else math.nan,
            "identiques": int((diff <= tol).sum())}  # fmt: skip


def ml04(ns: dict[str, Any]) -> tuple[dict[str, Any], pd.DataFrame]:
    test = ns["test"].reset_index(drop=True)
    art = predictor.load("ML04")
    cols = art["entrees_numeriques"] + art["entrees_categorielles"]
    pred = np.clip(art["modele"].predict(test[cols]), 0, None)
    via_api = []
    for _, r in test.iterrows():
        floors = int(r["num_floors"])
        ok = (
            r["country"] == "Madagascar"
            and r["building_type"] == f"maison individuelle (R+{floors - 1})"
        )
        body = None
        if ok and not _nan(r["start_year"]):
            try:
                body = StageAiIn(
                    stage_code=r["stage_code"], tasks=int(r["tasks"]),
                    quantity_m3=r["quantity_m3"], quantity_m2=r["quantity_m2"], quantity_kg=r["quantity_kg"],
                    quantity_m=r["quantity_m"], quantity_point=r["quantity_point"],
                    surface_m2=r["surface_m2"], num_floors=floors, region=r["region"],
                    start_year=int(r["start_year"]),
                    start_month=None if _nan(r["start_month"]) else int(r["start_month"]),
                )  # fmt: skip
            except ValidationError:
                body = None
        via_api.append(predictor.predict_stage(body)["duration_days"] if body else math.nan)
    out = pd.DataFrame({"id": test["project_id"], "etape": test["stage_code"], "reel": test["reel"].astype(bool),
                        "observe": test["duration_days"], "prediction_app": pred,
                        "prediction_formulaire": via_api})  # fmt: skip
    return {
        "app": metrics(out["observe"], pred, out["reel"]),
        "parite_formulaire": _parity(out, "ML02"),
    }, out


# --- ML05 / ML06 -------------------------------------------------------------------------------


def _task_input(r: pd.Series) -> TaskAiIn | None:
    try:
        return TaskAiIn(task_type=r["task_type"], material_type=r["material_type"],
                        work_quantity=float(r["work_quantity"]), stage_code=r["stage_code"])  # fmt: skip
    except ValidationError:
        return None


def ml05(ns: dict[str, Any]) -> tuple[dict[str, Any], pd.DataFrame]:
    test = ns["test"].reset_index(drop=True)
    art = predictor.load("ML05")
    cols = art["entrees_numeriques"] + art["entrees_categorielles"]
    pred = np.clip(art["modele"].predict(test[cols]), 0, None) * test["work_quantity"].to_numpy()
    via_api, refused = [], []
    for _, r in test.iterrows():
        body = _task_input(r)
        if body is None:
            refused.append(f"{r['task_type']} / {r['stage_code']} / {r['material_type']}")
        via_api.append(predictor.predict_task(body)["labour_hours"] if body else math.nan)
    out = pd.DataFrame({"id": test["project_id"], "tache": test["task_type"], "reel": test["reel"].astype(bool),
                        "observe": test["labour_hours"], "prediction_app": pred,
                        "prediction_formulaire": via_api})  # fmt: skip
    parity = _parity(out, "ML02") | {"refusees_par_formulaire": sorted(set(refused))}
    return {"app": metrics(out["observe"], pred, out["reel"]), "parite_formulaire": parity}, out


def ml06(ns: dict[str, Any]) -> tuple[dict[str, Any], pd.DataFrame]:
    test = ns["test"].reset_index(drop=True)
    art = predictor.load("ML06")
    cols = art["entrees_numeriques"] + art["entrees_categorielles"]
    summary, frames = {}, []
    for target in art["cibles"]:
        te = test[test[target].notna()]
        pred = (
            np.clip(art["modeles"][target].predict(te[cols]), 0, None)
            * te["work_quantity"].to_numpy()
        )
        summary[target] = metrics(te[target], pred, te["reel"])
        frames.append(pd.DataFrame({"id": te["project_id"], "materiau": target, "tache": te["task_type"],
                                    "reel": te["reel"].astype(bool), "observe": te[target],
                                    "prediction_app": pred}))  # fmt: skip
    # Le formulaire (predict_task) donne les mêmes quantités, au centième près.
    sample = test.drop_duplicates(["task_type", "stage_code", "material_type"])
    worst = 0.0
    for _, r in sample.iterrows():
        body = _task_input(r)
        if body is None or body.task_type not in catalog.ML06_TASKS:
            continue
        api = {m["code"]: m["quantity"] for m in predictor.predict_task(body)["materials"] or []}
        for target in art["cibles"]:
            direct = (
                max(float(art["modeles"][target].predict(pd.DataFrame([r])[cols])[0]), 0)
                * r["work_quantity"]
            )
            direct = round(direct) if target == "briques_u" else round(direct, 2)
            worst = max(worst, abs(api.get(target, 0.0) - direct))
    return {
        "app": summary,
        "parite_formulaire": {"combinaisons": len(sample), "ecart_max": worst},
    }, pd.concat(frames, ignore_index=True)


def _recorded_test(code: str) -> Any:
    rec = recorded(code)
    if code == "ML06":
        return rec["test"]
    return rec["test"][rec["modele_retenu"]]


def main(processed: Path, out: Path) -> dict[str, Any]:
    out.mkdir(parents=True, exist_ok=True)
    runners = {"ML04": ml04, "ML05": ml05, "ML06": ml06}
    report: dict[str, Any] = {}
    for code, run in runners.items():
        ns = replay(processed, out, code)
        result, rows = run(ns)
        result["enregistre_a_l_entrainement"] = _recorded_test(code)
        rows.to_csv(out / f"{code}_test_lignes.csv", index=False)
        report[code] = result
        print(code, "ok", file=sys.stderr)
    (out / "comparaison.json").write_text(
        json.dumps(report, ensure_ascii=False, indent=1, default=float)
    )
    shutil.rmtree(out / "rejeu", ignore_errors=True)
    return report


if __name__ == "__main__":
    main(Path(sys.argv[1]), Path(sys.argv[2]))
