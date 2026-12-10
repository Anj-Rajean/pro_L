"""Compare, sur les jeux de test de l'entraînement, les prédictions des modèles ML01 à ML06 faites par
le code de l'application (app/ai), les valeurs observées, les métriques enregistrées à l'entraînement
(models/*/metriques.json) et, pour ML01 et ML02, le calcul classique de l'application (règles).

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
from decimal import Decimal
from pathlib import Path
from typing import Any

import numpy as np
import pandas as pd
from pydantic import ValidationError

from app.ai import catalog, predictor
from app.ai.schemas import ProjectAiIn, StageAiIn, TaskAiIn
from app.estimation import engine
from app.estimation.defaults import REFERENCES

# Ligne où commence, dans chaque script, la première section qui entraîne un modèle (ou complète
# les valeurs manquantes, pour ML01/ML02 : cette complétion est refaite ici par le code de l'app).
STOP_AT = {
    "ML01": "# ## 3. Complétion des valeurs manquantes",
    "ML02": "# ## 3. Complétion des valeurs manquantes",
    "ML03": "# ## 5. Comparaison des algorithmes",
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


# --- ML01 / ML02 -------------------------------------------------------------------------------


def _app_project_input(r: pd.Series) -> ProjectAiIn | None:
    """Ligne de test exprimable dans le formulaire de l'application (Madagascar, types connus)."""
    if r["country"] != "Madagascar" or _nan(r.get("start_year")):
        return None
    floors = int(r["num_floors"]) if not _nan(r["num_floors"]) else 0
    building = r["building_type"]
    if building == f"maison individuelle (R+{floors - 1})":
        building = "maison_individuelle"
    values: dict[str, Any] = {
        "surface_m2": r["surface_m2"],
        "num_floors": floors,
        "building_type": building,
        "region": None if r["region"] in ("inconnu", None) or _nan(r["region"]) else r["region"],
        "start_year": int(r["start_year"]),
        "start_month": None if _nan(r.get("start_month")) else int(r["start_month"]),
        "floor_height": None if _nan(r.get("floor_height")) else float(r["floor_height"]),
    }
    for field in catalog.OPTIONAL_CHOICES:
        v = r[field]
        values[field] = None if _nan(v) or v == catalog.UNKNOWN else v
    try:
        return ProjectAiIn(**values)
    except ValidationError:
        return None


_REFS = {ref.code: ref.value for ref in REFERENCES}
_CLASSIC_TYPE = {"beton_arme": "beton_arme", "bois": "bois"}
_CLASSIC_ROOF = {"plate": "dalle"}
_CLASSIC_FINISH = {
    "economique": "economique",
    "superieure": "haut_standing",
    "haut_de_gamme": "haut_standing",
}


def classic(r: pd.Series) -> engine.Estimate | None:
    """Calcul classique (règles, référentiel par défaut) pour une ligne malgache de test."""
    if r["country"] != "Madagascar" or _nan(r["surface_m2"]) or not 9 <= r["surface_m2"] <= 2000:
        return None
    surface = Decimal(str(round(float(r["surface_m2"]), 2)))
    levels = min(5, max(1, int(r["num_floors"]) if not _nan(r["num_floors"]) else 1))
    c = engine.Characteristics(
        surface=surface,
        levels=levels,
        # Pièces : nombre « neutre » pour les règles (pas de majoration), inconnu dans les données.
        rooms=max(1, min(40, int(surface / 15))),
        construction_type=_CLASSIC_TYPE.get(r["structure_type"], "maconnerie_briques"),
        roof_type=_CLASSIC_ROOF.get(r["roof_type"], "tole"),
        finish_level=_CLASSIC_FINISH.get(r["finishing_level"], "standard"),
    )
    return engine.estimate_rules(c, _REFS)


def project_model(code: str, ns: dict[str, Any]) -> tuple[dict[str, Any], pd.DataFrame]:
    test = ns["test"].reset_index(drop=True)
    art = predictor.load(code)
    target = art["cible"]
    cols = art["entrees_numeriques"] + art["entrees_categorielles"]
    base_cols = [c for c in test.columns if c in set(cols) | {"start_month", "country"}]
    rows = [
        predictor._complete(r[base_cols].to_dict(), art["completion"])[0]
        for _, r in test.iterrows()
    ]
    frame = pd.DataFrame(rows)
    per_unit = np.clip(art["modele"].predict(frame[cols]), 0, None)
    if code == "ML01":
        par_m2 = test["cible_par_m2"].fillna(False).astype(bool).to_numpy()
        scale = np.where(par_m2, 1.0, test["surface_m2"].to_numpy())
    else:
        scale = np.ones(len(test))
    pred = per_unit * scale
    out = pd.DataFrame(
        {
            "id": test["project_id"],
            "pays": test["country"],
            "provenance": test["provenance"],
            "reel": test["reel"].astype(bool),
            "observe": test[target],
            "prediction_app": pred,
        }
    )
    out["ecart_pct"] = (out["prediction_app"] - out["observe"]) / out["observe"] * 100

    # Même ligne passée par le formulaire de l'application (predict_project), quand c'est possible.
    via_api, done = [], 0
    for i, r in test.iterrows():
        body = _app_project_input(r) if not (code == "ML01" and scale[i] == 1.0) else None
        if body is None:
            via_api.append(math.nan)
            continue
        res = predictor.predict_project(body)
        via_api.append(res["cost_mga"] if code == "ML01" else res["duration_months"])
        done += 1
    out["prediction_formulaire"] = via_api

    # Calcul classique (règles) sur les lignes malgaches.
    key = "cost" if code == "ML01" else "duration_months"
    out["calcul_classique"] = [
        float(getattr(est, key)) if (est := classic(r)) is not None else math.nan
        for _, r in test.iterrows()
    ]
    summary = {
        "app": metrics(out["observe"], out["prediction_app"], out["reel"]),
        "parite_formulaire": _parity(out, code),
        "classique_vs_ia_malgache_reel": _versus(out[(out["pays"] == "Madagascar") & out["reel"]]),
        "classique_vs_ia_malgache_synthetique": _versus(
            out[(out["pays"] == "Madagascar") & ~out["reel"]]
        ),
    }
    return summary, out


def _parity(out: pd.DataFrame, code: str) -> dict[str, Any]:
    m = out["prediction_formulaire"].notna()
    a, b = out.loc[m, "prediction_formulaire"], out.loc[m, "prediction_app"]
    tol = 1.0 if code == "ML01" else 0.051  # arrondis de l'API : 1 Ar, 0,1 mois
    diff = (a - b).abs()
    return {"n": int(m.sum()), "ecart_max": float(diff.max()) if m.any() else math.nan,
            "identiques": int((diff <= tol).sum())}  # fmt: skip


def _versus(d: pd.DataFrame) -> dict[str, Any]:
    d = d[d["calcul_classique"].notna()]
    return {
        "ia": metrics(d["observe"], d["prediction_app"], np.ones(len(d), bool))["tout"],
        "classique": metrics(d["observe"], d["calcul_classique"], np.ones(len(d), bool))["tout"],
    }


# --- ML03 --------------------------------------------------------------------------------------


def ml03(ns: dict[str, Any]) -> tuple[dict[str, Any], pd.DataFrame]:
    test = ns["test"].reset_index(drop=True)
    art = predictor.load("ML03")
    cols = art["entrees_numeriques"] + art["entrees_categorielles"]
    par_m2 = test["cible_par_m2"].fillna(False).astype(bool) if "cible_par_m2" in test else False
    scale = np.where(par_m2, 1.0, test["surface_m2"].to_numpy())
    summary, frames = {}, []
    for target in art["cibles"]:
        m = test[target].notna().to_numpy()
        te = test[m]
        pred = np.clip(art["modeles"][target].predict(te[cols]), 0, None) * scale[m]
        summary[target] = metrics(te[target], pred, te["reel"])
        frames.append(pd.DataFrame({"id": te["project_id"], "materiau": target, "reel": te["reel"].astype(bool),
                                    "observe": te[target], "prediction_app": pred}))  # fmt: skip
    return {"app": summary}, pd.concat(frames, ignore_index=True)


# --- ML04 --------------------------------------------------------------------------------------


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
    if code in ("ML03", "ML06"):
        return rec["test"]
    return rec["test"][rec["modele_retenu"]]


def main(processed: Path, out: Path) -> dict[str, Any]:
    out.mkdir(parents=True, exist_ok=True)
    runners = {"ML01": project_model, "ML02": project_model, "ML03": ml03,
               "ML04": ml04, "ML05": ml05, "ML06": ml06}  # fmt: skip
    report: dict[str, Any] = {}
    for code, run in runners.items():
        ns = replay(processed, out, code)
        summary = run(code, ns) if run is project_model else run(ns)  # type: ignore[operator]
        result, rows = summary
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
