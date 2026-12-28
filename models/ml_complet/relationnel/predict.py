"""Prédiction complète d'un projet malgache avec les 3 modèles relationnels (durée, matériaux, coûts).

    from predict import predire_projet
    predire_projet(projet)   # colonnes d'entrée de projects_master (sans les coûts ni la durée)

Champs : project_id, building_type, city, region, surface_m2, num_floors, start_year, start_month, standing, nature_sol,
acces_chantier, distance_route_carrossable_m, distance_depot_materiaux_km, zone_cyclonique, installation_solaire,
autonomie_eau. Renvoie : coûts (gros œuvre, électricité, plomberie, finitions, total, au m²), planning (14 étapes,
E01 à part, durée calendaire), matériaux par étape (quantité, prix unitaire régional, coût).
"""

from __future__ import annotations

from functools import lru_cache
from pathlib import Path

import joblib
import numpy as np
import pandas as pd

import generate_tables as G
import train_models as T

ICI = Path(__file__).resolve().parent


@lru_cache(maxsize=1)
def charger():
    candidats = [ICI / "modeles_mada.joblib", ICI / "modele" / "modeles_mada.joblib"]
    return joblib.load(next((c for c in candidats if c.exists()), candidats[-1]))


def predire_projet(projet: dict) -> dict:
    if "mode_execution" in projet:
        raise ValueError("mode_execution n'est pas une variable du modèle.")
    a = charger()
    p = {"project_id": "PRED", "country": "Madagascar", "building_type": "", "city": "", **projet}
    if p["region"] not in G.REGIONS or not 45 <= p["surface_m2"] <= 500 or not 1 <= p["num_floors"] <= 4:
        raise ValueError("région, surface (45–500 m²) ou niveaux (1–4) hors domaine")
    c = G.calcul_projet(p)
    l04, l06, _ = G.lignes_projet(p, c, None, "prediction", True, "prediction")
    t04, t06, mp = pd.DataFrame(l04), pd.DataFrame(l06), pd.DataFrame([p])
    d = np.clip(a["model_ml04"].predict(T.x04(t04, a["categories"])), 0, None)
    d[(t04.stage_code == "E11").to_numpy() & (p["standing"] == "economique")] = 0
    t04["duree_jours"] = np.round(d).astype(int)
    q = np.expm1(a["model_ml06"].predict(T.x06(t06, mp, a["categories"]))) * p["surface_m2"]
    q = q * t06.material_code.map(a.get("facteurs_materiaux", {})).fillna(1.0).to_numpy()  # recalage sur des devis malgaches
    t06["quantite"], t06["cout"] = q.round(2), (q * t06.unit_price_mga).round(-2)
    couts = {k: float(np.exp(a["models_cout"][k].predict(T.xcout(mp, a["categories"]))[0]) * p["surface_m2"]) for k in a["COUTS"]}
    total = sum(couts.values())
    brut = int(t04.loc[t04.stage_code != "E01", "duree_jours"].sum())
    cal = brut * T.chevauchement(p["num_floors"])
    return {"couts_mga": {**{k: round(v, -3) for k, v in couts.items()}, "total_project_cost_mga": round(total, -3),
                          "cost_per_m2_mga": round(total / p["surface_m2"], -3)},
            "planning": {"E01_delai_administratif_jours": int(t04.loc[t04.stage_code == "E01", "duree_jours"].iloc[0]),
                         "duree_brute_travaux_jours": brut, "duree_calendaire_jours": round(cal),
                         "estimated_duration_months": round(cal / 30, 1),
                         "etapes": t04[["stage_code", "duree_jours"]].to_dict("records")},
            "materiaux": t06[["stage_code", "material_code", "material_name", "unit", "quantite", "unit_price_mga", "cout"]].to_dict("records"),
            "cout_materiaux_base_mga": round(float(t06.cout.sum()), -3), "version": a["version"]}


if __name__ == "__main__":
    r = predire_projet(dict(region="Analamanga", city="Antananarivo", surface_m2=150, num_floors=2, start_year=2026, start_month=5,
                            standing="standard", nature_sol="laterite_ferme", acces_chantier="camion_direct",
                            distance_route_carrossable_m=0, distance_depot_materiaux_km=8, zone_cyclonique=0,
                            installation_solaire="aucune", autonomie_eau="cuve_surpresseur"))
    print("Villa standard R+1 de 150 m², Antananarivo, mai 2026 :")
    print("  coûts :", r["couts_mga"])
    print("  planning : E01", r["planning"]["E01_delai_administratif_jours"], "j ; travaux", r["planning"]["duree_calendaire_jours"],
          "j calendaires (", r["planning"]["estimated_duration_months"], "mois )")
    print("  matériaux de base :", f"{r['cout_materiaux_base_mga']:,.0f} Ar".replace(",", " "))
