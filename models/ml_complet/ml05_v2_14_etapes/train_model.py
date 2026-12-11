"""Entraîne ml05_task_duration v2 (LightGBM) : durée de chacune des 14 étapes d'un chantier.

- Apprentissage sur split == 'train', choix des hyperparamètres sur 'val' (petite grille + arrêt anticipé),
  évaluation sur 'test' : MAE en jours sur les lignes synthétiques et sur les 5 projets déclarés (REAL001..REAL005).
- Pour les projets déclarés, seule la durée TOTALE est déclarée (la répartition par étape est estimée par les
  formules) : la mesure qui compte est l'écart sur la somme des étapes ; l'erreur par étape est donnée mais elle est
  en partie circulaire.
- Sauvegarde : modele/ml05_v2_lightgbm.joblib. La reconstruction de planning est dans planning.py.

Usage : python generate_dataset.py && python train_model.py
"""

from __future__ import annotations

import itertools
import json
import warnings
from pathlib import Path

import joblib
import lightgbm as lgb
import numpy as np
import pandas as pd

from generate_dataset import ETAPES, PLUIES, REELS, etapes

warnings.filterwarnings("ignore")
ICI = Path(__file__).resolve().parent
NUMERIQUES = ["tasks", "quantity_kg", "quantity_m", "quantity_m2", "quantity_m3", "quantity_point", "surface_m2",
              "num_floors", "zone_cyclonique", "start_year", "start_month", "saison_pluies", "centre_urbain"]
CATEGORIELLES = ["stage_code", "region", "acces_chantier", "nature_sol", "standing"]
VARIABLES = NUMERIQUES + CATEGORIELLES
assert "mode_execution" not in VARIABLES


def preparer(df: pd.DataFrame, categories: dict) -> pd.DataFrame:
    x = df.copy()
    x["saison_pluies"] = x["start_month"].isin(PLUIES).astype(int)
    x["centre_urbain"] = (~x["city"].str.contains(r"\(périphérie\)|\(zone rurale\)", regex=True)).astype(int)
    x = x[VARIABLES].copy()
    for c in CATEGORIELLES:
        x[c] = pd.Categorical(x[c].astype(str), categories=categories[c])
    return x


def main():
    df = pd.read_csv(ICI / "dataset_ml05_madagascar.csv")
    assert "mode_execution" not in df.columns
    categories = {c: sorted(df[c].astype(str).unique()) for c in CATEGORIELLES}
    tr, va, te = (df[df.split == s] for s in ("train", "val", "test"))
    x_tr, x_va, x_te = preparer(tr, categories), preparer(va, categories), preparer(te, categories)

    # ---- hyperparamètres choisis sur la validation
    meilleur = None
    for nl, lr, mcs in itertools.product([15, 31, 63], [0.03, 0.08], [10, 30]):
        m = lgb.LGBMRegressor(objective="regression_l1", n_estimators=4000, learning_rate=lr, num_leaves=nl,
                              min_child_samples=mcs, subsample=0.8, subsample_freq=1, colsample_bytree=0.9,
                              random_state=2026, verbose=-1)
        m.fit(x_tr, tr.duration_days, eval_set=[(x_va, va.duration_days)], callbacks=[lgb.early_stopping(150, verbose=False)])
        mae = float(np.mean(np.abs(m.predict(x_va, num_iteration=m.best_iteration_) - va.duration_days)))
        if meilleur is None or mae < meilleur[0]:
            meilleur = (mae, dict(num_leaves=nl, learning_rate=lr, min_child_samples=mcs, n_estimators=m.best_iteration_))
    print(f"Meilleurs hyperparamètres (validation) : {meilleur[1]} — MAE val {meilleur[0]:.2f} j")
    modele = lgb.LGBMRegressor(objective="regression_l1", subsample=0.8, subsample_freq=1, colsample_bytree=0.9,
                               random_state=2026, verbose=-1, **meilleur[1]).fit(x_tr, tr.duration_days)

    te = te.assign(pred=np.clip(modele.predict(x_te), 0, None))
    te.loc[(te.stage_code == "E11") & (te.standing == "economique"), "pred"] = 0.0
    syn, reel = te[te.donnee_synthetique], te[~te.donnee_synthetique]
    tot = lambda d: d.groupby("project_id").agg(declare=("duration_days", "sum"), predit=("pred", "sum"))
    t_syn, t_reel = tot(syn), tot(reel)
    res = {
        "hyperparametres": meilleur[1], "mae_val_jours": meilleur[0],
        "test_synthetique": {"mae_jours_par_etape": float(np.mean(np.abs(syn.pred - syn.duration_days))),
                             "mae_jours_par_projet": float(np.mean(np.abs(t_syn.predit - t_syn.declare))),
                             "mape_par_projet_pct": float(np.mean(np.abs(t_syn.predit / t_syn.declare - 1)) * 100)},
        "test_projets_declares": {"mae_jours_par_etape_repartition_estimee": float(np.mean(np.abs(reel.pred - reel.duration_days))),
                                  "mae_jours_par_projet": float(np.mean(np.abs(t_reel.predit - t_reel.declare))),
                                  "mape_par_projet_pct": float(np.mean(np.abs(t_reel.predit / t_reel.declare - 1)) * 100)},
        "mae_par_etape_synthetique": syn.assign(e=np.abs(syn.pred - syn.duration_days)).groupby("stage_code").e.mean().round(2).to_dict(),
    }
    s, r = res["test_synthetique"], res["test_projets_declares"]
    print(f"\nTEST synthétique ({syn.project_id.nunique()} projets, {len(syn)} lignes) : MAE {s['mae_jours_par_etape']:.2f} j par étape ; "
          f"{s['mae_jours_par_projet']:.1f} j par projet ({s['mape_par_projet_pct']:.1f} %)")
    print(f"TEST projets déclarés REAL001..REAL005 : MAE {r['mae_jours_par_etape_repartition_estimee']:.2f} j par étape "
          f"(répartition estimée) ; {r['mae_jours_par_projet']:.1f} j par projet ({r['mape_par_projet_pct']:.1f} %)")
    print("MAE par étape (synthétique, jours) :", res["mae_par_etape_synthetique"])

    # formules seules vs déclaré (avant mise à l'échelle) : jusqu'où les formules collent aux déclarations
    print("\nProjets déclarés — total déclaré / prédit par le modèle / formules seules (jours) :")
    for p, e01, travaux, _ in REELS:
        formule = sum(l["duration_days"] for l in etapes(p))
        print(f"  {p['project_id']}  déclaré {e01 + travaux:4d}  modèle {t_reel.loc[p['project_id'], 'predit']:6.0f}  formules {formule:6.0f}")

    (ICI / "modele").mkdir(exist_ok=True)
    joblib.dump({"modele": modele, "variables": VARIABLES, "numeriques": NUMERIQUES, "categorielles": CATEGORIELLES,
                 "categories": categories, "etapes": ETAPES, "version": "ml05_v2_14_etapes",
                 "avertissement": "Synthétique (formules du 11/12/2026) ; 5 projets déclarés sans source, répartition estimée."},
                ICI / "modele" / "ml05_v2_lightgbm.joblib")
    (ICI / "modele" / "metriques.json").write_text(json.dumps(res, indent=2, ensure_ascii=False, default=float), encoding="utf-8")
    print(f"\nEnregistré dans {ICI / 'modele'}")


if __name__ == "__main__":
    main()
