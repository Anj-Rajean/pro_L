"""Entraîne ml05_task_duration v3 (LightGBM) et agrège le planning par projet.

- Apprentissage sur 'train', hyperparamètres choisis sur 'val', évaluation sur 'test'.
- predict_planning_projet(projet_df_14_etapes) : durée brute cumulée des travaux (somme E02..E14), durée calendaire
  estimée (× 0,75 en plain-pied, × 0,80 à partir de R+1), E01 affiché à part (délai administratif).
- Tableau comparatif sur les 6 projets déclarés : durée calendaire déclarée vs prédite par le modèle (et par les
  formules seules). C'est la mesure qui compte pour ces projets : leur répartition par étape est estimée.

Usage : python generate_dataset.py && python train_ml05.py   ->   modele/ml05_v3_lightgbm.joblib
"""

from __future__ import annotations

import itertools
import json
import warnings
from functools import lru_cache
from pathlib import Path

import joblib
import lightgbm as lgb
import numpy as np
import pandas as pd

from generate_dataset import PLUIES, REELS, chevauchement, etapes

warnings.filterwarnings("ignore")
ICI = Path(__file__).resolve().parent
NUMERIQUES = ["tasks", "quantity_kg", "quantity_m", "quantity_m2", "quantity_m3", "quantity_point", "surface_m2",
              "num_floors", "zone_cyclonique", "start_year", "start_month", "saison_pluies",
              "distance_route_carrossable_m", "distance_depot_materiaux_km"]
CATEGORIELLES = ["stage_code", "region", "acces_chantier", "nature_sol", "standing"]
VARIABLES = NUMERIQUES + CATEGORIELLES
assert "mode_execution" not in VARIABLES


def preparer(df: pd.DataFrame, categories: dict) -> pd.DataFrame:
    x = df.assign(saison_pluies=df["start_month"].isin(PLUIES).astype(int))[VARIABLES].copy()
    for c in CATEGORIELLES:
        x[c] = pd.Categorical(x[c].astype(str), categories=categories[c])
    return x


@lru_cache(maxsize=1)
def charger():
    candidats = [ICI / "ml05_v3_lightgbm.joblib", ICI / "modele" / "ml05_v3_lightgbm.joblib"]
    return joblib.load(next((c for c in candidats if c.exists()), candidats[-1]))


def predict_planning_projet(projet_df_14_etapes: pd.DataFrame, artefact: dict | None = None) -> dict:
    """Agrège les 14 étapes d'UN projet (colonnes du dataset, durée non requise) en planning."""
    a = artefact or charger()
    df = projet_df_14_etapes.sort_values("stage_code").copy()
    if len(df) != 14 or df["project_id"].nunique() > 1:
        raise ValueError("Il faut exactement les 14 étapes E01..E14 d'un seul projet.")
    d = np.clip(a["modele"].predict(preparer(df, a["categories"])), 0, None)
    d[(df["stage_code"] == "E11").to_numpy() & (df["standing"] == "economique").to_numpy()] = 0
    df["duree_predite_jours"] = np.round(d).astype(int)
    n = int(df["num_floors"].iloc[0])
    brute = int(df.loc[df.stage_code != "E01", "duree_predite_jours"].sum())
    return {"etapes": df[["stage_code", "tasks", "duree_predite_jours"]].to_dict("records"),
            "E01_delai_administratif_jours": int(df.loc[df.stage_code == "E01", "duree_predite_jours"].iloc[0]),
            "duree_brute_travaux_jours": brute, "coef_chevauchement": chevauchement(n),
            "duree_calendaire_travaux_jours": round(brute * chevauchement(n)),
            "duree_calendaire_travaux_mois": round(brute * chevauchement(n) / 30, 1)}


def main():
    df = pd.read_csv(ICI / "dataset_ml05_madagascar.csv")
    assert "mode_execution" not in df.columns
    categories = {c: sorted(df[c].astype(str).unique()) for c in CATEGORIELLES}
    tr, va, te = (df[df.split == s] for s in ("train", "val", "test"))
    x_tr, x_va = preparer(tr, categories), preparer(va, categories)
    meilleur = None
    for nl, lr, mcs in itertools.product([15, 31, 63], [0.03, 0.08], [10, 30]):
        m = lgb.LGBMRegressor(objective="regression_l1", n_estimators=6000, learning_rate=lr, num_leaves=nl, min_child_samples=mcs,
                              subsample=0.8, subsample_freq=1, colsample_bytree=0.9, random_state=2026, verbose=-1)
        m.fit(x_tr, tr.duration_days, eval_set=[(x_va, va.duration_days)], callbacks=[lgb.early_stopping(200, verbose=False)])
        mae = float(np.mean(np.abs(m.predict(x_va, num_iteration=m.best_iteration_) - va.duration_days)))
        if meilleur is None or mae < meilleur[0]:
            meilleur = (mae, dict(num_leaves=nl, learning_rate=lr, min_child_samples=mcs, n_estimators=m.best_iteration_))
    print(f"Hyperparamètres retenus (validation) : {meilleur[1]} — MAE val {meilleur[0]:.2f} j par étape")
    modele = lgb.LGBMRegressor(objective="regression_l1", subsample=0.8, subsample_freq=1, colsample_bytree=0.9,
                               random_state=2026, verbose=-1, **meilleur[1]).fit(x_tr, tr.duration_days)
    art = {"modele": modele, "variables": VARIABLES, "categories": categories, "version": "ml05_v3_14_etapes",
           "avertissement": "Synthétique calibré (formules du 11/12/2026) ; 6 projets déclarés sans source, répartition estimée."}

    syn = te[te.donnee_synthetique]
    p_syn = np.clip(modele.predict(preparer(syn, categories)), 0, None)
    mae_etape = float(np.mean(np.abs(p_syn - syn.duration_days)))
    cal = []
    for pid, g in syn.groupby("project_id"):
        r = predict_planning_projet(g, art)
        reel = round(g.loc[g.stage_code != "E01", "duration_days"].sum() * chevauchement(int(g.num_floors.iloc[0])))
        cal.append(abs(r["duree_calendaire_travaux_jours"] - reel) / reel)
    print(f"\nTEST synthétique ({syn.project_id.nunique()} projets) : MAE {mae_etape:.2f} j par étape ; "
          f"durée calendaire des travaux à {np.mean(cal) * 100:.1f} % près")

    print("\nTEST — 6 projets déclarés : durée calendaire des travaux (E02..E14) et E01")
    lignes = []
    for p, calendaire, e01 in REELS:
        g = te[te.project_id == p["project_id"]]
        r = predict_planning_projet(g, art)
        formule = round(sum(l["duration_days"] for l in etapes(p) if l["stage_code"] != "E01") * chevauchement(p["num_floors"]))
        lignes.append({"projet": p["project_id"], "lieu": p["city"], "surface": p["surface_m2"], "niveaux": p["num_floors"],
                       "calendaire_declare": calendaire, "calendaire_predit_IA": r["duree_calendaire_travaux_jours"],
                       "ecart_IA_pct": round((r["duree_calendaire_travaux_jours"] / calendaire - 1) * 100),
                       "calendaire_formules": formule, "E01_declare": e01, "E01_predit": r["E01_delai_administratif_jours"]})
    t = pd.DataFrame(lignes)
    pd.set_option("display.width", 200)
    print(t.to_string(index=False))
    print(f"Erreur moyenne sur la durée calendaire : IA {t.ecart_IA_pct.abs().mean():.1f} % ; "
          f"MAE {np.mean(np.abs(t.calendaire_predit_IA - t.calendaire_declare)):.0f} jours ; "
          f"E01 : MAE {np.mean(np.abs(t.E01_predit - t.E01_declare)):.1f} jours")

    (ICI / "modele").mkdir(exist_ok=True)
    joblib.dump(art, ICI / "modele" / "ml05_v3_lightgbm.joblib")
    (ICI / "modele" / "metriques.json").write_text(json.dumps(
        {"hyperparametres": meilleur[1], "mae_val_jours_par_etape": meilleur[0], "mae_test_synthetique_jours_par_etape": mae_etape,
         "ecart_calendaire_test_synthetique_pct": float(np.mean(cal) * 100), "projets_declares": lignes},
        indent=2, ensure_ascii=False, default=float), encoding="utf-8")
    t.to_csv(ICI / "modele" / "comparaison_projets_declares.csv", index=False)
    print(f"\nEnregistré dans {ICI / 'modele'}")


if __name__ == "__main__":
    main()
