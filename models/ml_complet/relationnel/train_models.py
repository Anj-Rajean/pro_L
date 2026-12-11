"""Entraîne les 3 modèles du schéma relationnel malgache (LightGBM) et les évalue.

  model_ml04 : duration_days d'une étape (ml04_stage_duration), agrégé en durée calendaire du projet
  model_ml06 : quantité d'un matériau pour une étape, PAR M² (ml06_task_materials JOINT à projects_master par project_id)
  model_cout : coûts du projet au m² (gros œuvre, électricité, plomberie, finitions ; projects_master) -> total

Apprentissage sur 'train', arrêt anticipé sur 'val', évaluation sur 'test' (synthétique) puis sur les 10 projets déclarés
(projets_evaluation_fournis.csv) : coût au m², coût total, répartition et durée calendaire.
Sorties : modele/modeles_mada.joblib, modele/metriques.json, modele/evaluation_projets_fournis.csv
"""

from __future__ import annotations

import json
import warnings
from pathlib import Path

import joblib
import lightgbm as lgb
import numpy as np
import pandas as pd

warnings.filterwarnings("ignore")
ICI = Path(__file__).resolve().parent
PLUIES = {11, 12, 1, 2, 3}
PROJET_NUM = ["surface_m2", "num_floors", "start_year", "start_month", "distance_route_carrossable_m",
              "distance_depot_materiaux_km", "zone_cyclonique"]
PROJET_CAT = ["region", "standing", "nature_sol", "acces_chantier", "installation_solaire", "autonomie_eau"]
F04_NUM = ["tasks", "quantity_kg", "quantity_m", "quantity_m2", "quantity_m3", "quantity_point", "surface_m2", "num_floors",
           "zone_cyclonique", "start_year", "start_month", "distance_route_carrossable_m", "distance_depot_materiaux_km", "saison_pluies"]
F04_CAT = ["stage_code", "region", "acces_chantier", "nature_sol", "standing"]
F06_CAT = ["stage_code", "material_code"] + PROJET_CAT
COUTS = ["total_civil_cost_mga", "total_electrical_cost_mga", "total_plumbing_cost_mga", "total_finishing_cost_mga"]
PARAMS = dict(n_estimators=5000, learning_rate=0.05, num_leaves=31, min_child_samples=15, subsample=0.8, subsample_freq=1,
              colsample_bytree=0.9, random_state=2026, verbose=-1)


def cats(df, colonnes, categories):
    x = df.copy()
    for c in colonnes:
        x[c] = pd.Categorical(x[c].astype(str), categories=categories[c])
    return x


def x04(df, categories):
    d = df.assign(saison_pluies=df["start_month"].isin(PLUIES).astype(int))
    return cats(d[F04_NUM + F04_CAT], F04_CAT, categories)


def x06(df, master, categories):
    d = df[["project_id", "stage_code", "material_code"]].merge(master[["project_id"] + PROJET_NUM + PROJET_CAT], on="project_id", how="left")
    d["saison_pluies"] = d["start_month"].isin(PLUIES).astype(int)
    return cats(d[PROJET_NUM + ["saison_pluies"] + F06_CAT], F06_CAT, categories)


def xcout(df, categories):
    d = df.assign(saison_pluies=df["start_month"].isin(PLUIES).astype(int))
    return cats(d[PROJET_NUM + ["saison_pluies"] + PROJET_CAT], PROJET_CAT, categories)


def ajuster(x_tr, y_tr, x_va, y_va, objectif="regression_l1"):
    m = lgb.LGBMRegressor(objective=objectif, **PARAMS)
    m.fit(x_tr, y_tr, eval_set=[(x_va, y_va)], callbacks=[lgb.early_stopping(200, verbose=False)])
    return lgb.LGBMRegressor(objective=objectif, **{**PARAMS, "n_estimators": m.best_iteration_}).fit(x_tr, y_tr)


def chevauchement(n):
    return 0.75 if n == 1 else 0.80


def calendaire(t04_projet: pd.DataFrame, pred: np.ndarray) -> float:
    n = int(t04_projet["num_floors"].iloc[0])
    return float(pred[(t04_projet["stage_code"] != "E01").to_numpy()].sum() * chevauchement(n))


def main():
    m = pd.read_csv(ICI / "projects_master.csv")
    t04 = pd.read_csv(ICI / "ml04_stage_duration.csv")
    t06 = pd.read_csv(ICI / "ml06_task_materials.csv")
    for d in (m, t04, t06):
        assert "mode_execution" not in d.columns
    categories = {c: sorted(pd.concat([m[c] if c in m else pd.Series(dtype=str), t04[c] if c in t04 else pd.Series(dtype=str),
                                       t06[c] if c in t06 else pd.Series(dtype=str)]).astype(str).unique())
                  for c in set(F04_CAT + F06_CAT + PROJET_CAT)}
    synth = lambda d: d[d["donnee_synthetique"].astype(str) == "True"]
    sp = lambda d, s: synth(d)[synth(d)["split"] == s]
    res = {}

    # ---------------- ML04 : durée par étape
    tr, va, te = sp(t04, "train"), sp(t04, "val"), sp(t04, "test")
    model_ml04 = ajuster(x04(tr, categories), tr.duration_days, x04(va, categories), va.duration_days)
    p = np.clip(model_ml04.predict(x04(te, categories)), 0, None)
    erreurs_cal = []
    for pid, g in te.assign(pred=p).groupby("project_id"):
        reel = calendaire(g, g.duration_days.to_numpy())
        erreurs_cal.append(abs(calendaire(g, g.pred.to_numpy()) - reel) / reel)
    res["ml04"] = {"mae_jours_par_etape": float(np.mean(np.abs(p - te.duration_days))), "ecart_calendaire_pct": float(np.mean(erreurs_cal) * 100)}

    # ---------------- ML06 : quantité de matériau par m² (jointure projects_master)
    surf = m.set_index("project_id").surface_m2
    tr, va, te = sp(t06, "train"), sp(t06, "val"), sp(t06, "test")
    y = lambda d: np.log1p(d.quantity / d.project_id.map(surf))
    model_ml06 = ajuster(x06(tr, m, categories), y(tr), x06(va, m, categories), y(va), "regression")
    q = np.expm1(model_ml06.predict(x06(te, m, categories))) * te.project_id.map(surf).to_numpy()
    cout_pred = q * te.unit_price_mga.to_numpy()
    par_projet = pd.DataFrame({"pid": te.project_id, "reel": te.total_cost_mga, "pred": cout_pred}).groupby("pid").sum()
    res["ml06"] = {"mape_quantite_par_ligne_pct": float(np.mean(np.abs(q - te.quantity) / te.quantity) * 100),
                   "mape_cout_materiaux_par_projet_pct": float(np.mean(np.abs(par_projet.pred / par_projet.reel - 1)) * 100)}

    # ---------------- Coûts du projet (au m², en log)
    tr, va, te = sp(m, "train"), sp(m, "val"), sp(m, "test")
    models_cout = {}
    for c in COUTS:
        yy = lambda d: np.log(d[c] / d.surface_m2)
        models_cout[c] = ajuster(xcout(tr, categories), yy(tr), xcout(va, categories), yy(va), "regression")
    pred_m2 = sum(np.exp(models_cout[c].predict(xcout(te, categories))) for c in COUTS)
    res["cout"] = {"mape_cout_m2_pct": float(np.mean(np.abs(pred_m2 / te.cost_per_m2_mga - 1)) * 100),
                   "mae_cout_m2_ar": float(np.mean(np.abs(pred_m2 - te.cost_per_m2_mga)))}

    print("TEST synthétique :")
    print(f"  ML04 durée : MAE {res['ml04']['mae_jours_par_etape']:.2f} j par étape ; durée calendaire à {res['ml04']['ecart_calendaire_pct']:.1f} % près")
    print(f"  ML06 matériaux : quantité à {res['ml06']['mape_quantite_par_ligne_pct']:.1f} % près ; coût matériaux du projet à {res['ml06']['mape_cout_materiaux_par_projet_pct']:.1f} %")
    print(f"  Coût du projet : {res['cout']['mape_cout_m2_pct']:.1f} % ({res['cout']['mae_cout_m2_ar']:,.0f} Ar/m²)".replace(",", " "))

    # ---------------- évaluation sur les 10 projets déclarés
    ev = pd.read_csv(ICI / "projets_evaluation_fournis.csv")
    p_m2 = {c: np.exp(models_cout[c].predict(xcout(ev, categories))) for c in COUTS}
    lignes = []
    for i, r in ev.reset_index(drop=True).iterrows():
        g = t04[t04.project_id == r.project_id]
        cal = calendaire(g, np.clip(model_ml04.predict(x04(g, categories)), 0, None)) / 30
        tot_m2 = sum(p_m2[c][i] for c in COUTS)
        lignes.append({"projet": r.project_id, "ville": r.city, "standing": r.standing, "surface": r.surface_m2, "niveaux": r.num_floors,
                       "cout_m2_declare": r.cost_per_m2_mga, "cout_m2_predit": round(tot_m2, -3),
                       "ecart_cout_pct": round((tot_m2 / r.cost_per_m2_mga - 1) * 100, 1),
                       "part_gros_oeuvre_declaree": round(r.total_civil_cost_mga / r.total_project_cost_mga * 100),
                       "part_gros_oeuvre_predite": round(p_m2["total_civil_cost_mga"][i] / tot_m2 * 100),
                       "duree_mois_declaree": r.estimated_duration_months, "duree_mois_predite": round(cal, 1),
                       "ecart_duree_pct": round((cal / r.estimated_duration_months - 1) * 100, 1)})
    t = pd.DataFrame(lignes)
    pd.set_option("display.width", 220)
    print("\nÉVALUATION — 10 projets déclarés :")
    print(t.to_string(index=False))
    res["projets_declares"] = {"mape_cout_m2_pct": float(t.ecart_cout_pct.abs().mean()), "biais_cout_pct": float(t.ecart_cout_pct.mean()),
                               "mape_duree_pct": float(t.ecart_duree_pct.abs().mean()), "biais_duree_pct": float(t.ecart_duree_pct.mean()),
                               "mae_duree_mois": float((t.duree_mois_predite - t.duree_mois_declaree).abs().mean())}
    r = res["projets_declares"]
    print(f"\nCoût au m² : erreur moyenne {r['mape_cout_m2_pct']:.1f} % (biais {r['biais_cout_pct']:+.1f} %) ; "
          f"durée : {r['mape_duree_pct']:.1f} % (biais {r['biais_duree_pct']:+.1f} %, {r['mae_duree_mois']:.1f} mois)")

    (ICI / "modele").mkdir(exist_ok=True)
    joblib.dump({"model_ml04": model_ml04, "model_ml06": model_ml06, "models_cout": models_cout, "categories": categories,
                 "F04_NUM": F04_NUM, "F04_CAT": F04_CAT, "F06_CAT": F06_CAT, "PROJET_NUM": PROJET_NUM, "PROJET_CAT": PROJET_CAT,
                 "COUTS": COUTS, "version": "mada_relationnel_v1",
                 "avertissement": "Synthétique calibré Madagascar ; projets déclarés sans source documentaire."},
                ICI / "modele" / "modeles_mada.joblib")
    (ICI / "modele" / "metriques.json").write_text(json.dumps(res, indent=2, ensure_ascii=False), encoding="utf-8")
    t.to_csv(ICI / "modele" / "evaluation_projets_fournis.csv", index=False)
    print(f"Enregistré dans {ICI / 'modele'}")


if __name__ == "__main__":
    main()
