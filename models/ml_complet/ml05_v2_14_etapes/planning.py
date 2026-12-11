"""Reconstruction du planning d'un projet avec le modèle ml05 v2 (14 étapes).

    from planning import reconstruire_planning
    reconstruire_planning(projet)

`projet` : surface_m2 (45–500), num_floors (1–4), city, region, acces_chantier, nature_sol, zone_cyclonique, standing,
start_year, start_month. Les quantités de chaque étape sont calculées par les formules de métré ; la durée de chaque
étape est PRÉDITE par le modèle. Renvoie :
  - charge_cumulee_jours      = somme des durées des 14 étapes (E01 à E14) ;
  - duree_calendaire_jours    = somme(E02..E14) × 0,85 (chevauchement des tâches sur chantier) ;
  - delai_global_jours        = E01 (études et permis) + durée calendaire des travaux ;
  - le détail par étape.
"""

from __future__ import annotations

import sys
from functools import lru_cache
from pathlib import Path

import joblib
import numpy as np
import pandas as pd

ICI = Path(__file__).resolve().parent
sys.path.insert(0, str(ICI))
from generate_dataset import REGIONS, etapes  # noqa: E402

CHEVAUCHEMENT = 0.85
CHAMPS = ["surface_m2", "num_floors", "city", "region", "acces_chantier", "nature_sol", "zone_cyclonique", "standing",
          "start_year", "start_month"]


@lru_cache(maxsize=1)
def charger():
    candidats = [ICI / "ml05_v2_lightgbm.joblib", ICI / "modele" / "ml05_v2_lightgbm.joblib"]
    return joblib.load(next((c for c in candidats if c.exists()), candidats[-1]))


def reconstruire_planning(projet: dict) -> dict:
    from train_model import preparer
    a = charger()
    manquants = [c for c in CHAMPS if projet.get(c) is None]
    if manquants:
        raise ValueError(f"Champs manquants : {manquants}")
    if "mode_execution" in projet:
        raise ValueError("mode_execution n'est pas une variable du modèle.")
    if not 45 <= projet["surface_m2"] <= 500 or not 1 <= projet["num_floors"] <= 4 or projet["region"] not in REGIONS:
        raise ValueError("surface (45–500 m²), niveaux (1–4) ou région hors domaine")
    lignes = pd.DataFrame([{**projet, **l} for l in etapes(projet)])
    d = np.clip(a["modele"].predict(preparer(lignes, a["categories"])), 0, None)
    d[(lignes.stage_code == "E11").to_numpy() & (projet["standing"] == "economique")] = 0
    lignes["duree_jours"] = np.round(d).astype(int)
    travaux = int(lignes.loc[lignes.stage_code != "E01", "duree_jours"].sum())
    calendaire = round(travaux * CHEVAUCHEMENT)
    e01 = int(lignes.loc[lignes.stage_code == "E01", "duree_jours"].iloc[0])
    return {"etapes": lignes[["stage_code", "stage_name", "tasks", "duree_jours"]].to_dict("records"),
            "charge_cumulee_jours": int(lignes.duree_jours.sum()), "charge_travaux_E02_E14_jours": travaux,
            "duree_calendaire_jours": calendaire, "duree_calendaire_mois": round(calendaire / 30, 1),
            "delai_global_jours": e01 + calendaire, "delai_global_mois": round((e01 + calendaire) / 30, 1)}


if __name__ == "__main__":
    projet = dict(surface_m2=150, num_floors=2, city="Antananarivo (périphérie)", region="Analamanga",
                  acces_chantier="camion_direct", nature_sol="laterite_ferme", zone_cyclonique=0, standing="standard",
                  start_year=2026, start_month=5)
    r = reconstruire_planning(projet)
    print("Villa standard R+1 de 150 m², périphérie d'Antananarivo, démarrage en mai 2026 :")
    print(pd.DataFrame(r["etapes"]).to_string(index=False))
    print(f"Charge cumulée : {r['charge_cumulee_jours']} j | travaux E02–E14 : {r['charge_travaux_E02_E14_jours']} j | "
          f"durée calendaire (×0,85) : {r['duree_calendaire_jours']} j ({r['duree_calendaire_mois']} mois) | "
          f"délai global avec permis : {r['delai_global_jours']} j ({r['delai_global_mois']} mois)")
