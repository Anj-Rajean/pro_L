"""Prédiction du prix ET de la durée d'un projet (modèles ml01_v2), pour l'API ou l'interface.

    from predict import predict_projet
    predict_projet({...les 28 variables...})
    -> {"prix_m2_estime_ar", "budget_total_estime_ar", "duree_gros_oeuvre_jours", "duree_second_oeuvre_jours",
        "duree_totale_jours", "duree_totale_mois", "version"}

Les entrées sont validées : variable manquante, valeur hors bornes ou catégorie inconnue -> ValueError
(aucune valeur n'est inventée). La durée totale vient du modèle « durée totale » (qui a vu les durées réelles) ;
le gros œuvre et le second œuvre sont prédits séparément puis remis à l'échelle pour que leur somme soit égale
à la durée totale.
"""

from __future__ import annotations

from functools import lru_cache
from pathlib import Path

import joblib
import numpy as np
import pandas as pd

ICI = Path(__file__).resolve().parent
BORNES = {"annee": (2023, 2026), "zone_cyclonique": (0, 1), "distance_route_carrossable_m": (0, 1000),
          "mur_soutenement_m2": (0, 120), "viabilisation_requise": (0, 1), "surface_habitable_m2": (40, 500),
          "surface_terrasse_m2": (0, 100), "nb_niveaux": (1, 4), "hauteur_sous_plafond_m": (2.7, 3.5),
          "nb_chambres": (1, 20), "nb_sdb_wc": (1, 6), "climatisation": (0, 1)}

EXEMPLE = dict(annee=2026, saison_demarrage="seche", region="Analamanga", zone_urbaine_rurale="peripherie",
               zone_cyclonique=0, acces_camion="poids_lourd_direct", distance_route_carrossable_m=0,
               nature_sol="laterite_ferme", type_fondation="semelle_filante", mur_soutenement_m2=0,
               viabilisation_requise=0, surface_habitable_m2=120, surface_terrasse_m2=10, nb_niveaux=2,
               hauteur_sous_plafond_m=3.0, nb_chambres=4, nb_sdb_wc=2, structure_porteuse="maconnerie_chainee",
               materiau_mur="brique_cuite_artisanale", type_toiture="tole_bac_prelaquee", charpente="bois_pin_local",
               menuiserie_ext="aluminium_simple", standing_global="standard", revetement_sol="carrelage_standard",
               faux_plafond="lambris_bois", installation_solaire="aucune", autonomie_eau="cuve_surpresseur",
               climatisation=0)


@lru_cache(maxsize=1)
def charger(chemin: str | None = None) -> dict:
    """Chargé une seule fois (au démarrage de l'API de préférence). Cherche le modèle à côté de ce fichier
    (dossier models/) ou dans son sous-dossier modele/ (dossier ml01_v2/)."""
    if chemin is None:
        candidats = [ICI / "ml01_v2_lightgbm.joblib", ICI / "modele" / "ml01_v2_lightgbm.joblib"]
        chemin = next((c for c in candidats if c.exists()), candidats[-1])
    return joblib.load(chemin)


def valider(entree: dict, a: dict) -> pd.DataFrame:
    if "mode_execution" in entree:
        raise ValueError("mode_execution n'est pas une variable du modèle.")
    variables = a["variables_numeriques"] + a["variables_categorielles"]
    manquantes = [v for v in variables if entree.get(v) is None]
    if manquantes:
        raise ValueError(f"Variables manquantes : {manquantes}")
    for v, (lo, hi) in BORNES.items():
        if not lo <= float(entree[v]) <= hi:
            raise ValueError(f"{v} = {entree[v]} hors du domaine [{lo}, {hi}]")
    for v in a["variables_categorielles"]:
        if str(entree[v]) not in a["categories"][v]:
            raise ValueError(f"{v} = {entree[v]!r} inconnu ; valeurs possibles : {a['categories'][v]}")
    x = pd.DataFrame([{v: entree[v] for v in variables}])
    for v in a["variables_categorielles"]:
        x[v] = pd.Categorical(x[v].astype(str), categories=a["categories"][v])
    return x


def predict_projet(exemple_dict: dict) -> dict:
    a = charger()
    x = valider(exemple_dict, a)
    sortie = {}
    for cible, m in a["modeles"].items():
        v = float(m.predict(x)[0])
        sortie[cible] = float(np.exp(v)) if a["cibles"][cible]["log"] else max(1.0, v)
    if not all(np.isfinite(v) and v > 0 for v in sortie.values()):
        raise ValueError("Prédiction invalide")
    total = sortie["duree_totale_jours"]
    somme = sortie["duree_gros_oeuvre_jours"] + sortie["duree_second_oeuvre_jours"]
    gros = round(sortie["duree_gros_oeuvre_jours"] * total / somme)
    second = round(total) - gros
    prix_m2 = round(sortie["prix_m2_ar"], -3)
    return {
        "prix_m2_estime_ar": int(prix_m2),
        "budget_total_estime_ar": int(prix_m2 * float(exemple_dict["surface_habitable_m2"])),
        "duree_gros_oeuvre_jours": int(gros),
        "duree_second_oeuvre_jours": int(second),
        "duree_totale_jours": int(gros + second),
        "duree_totale_mois": round((gros + second) / 30.0, 1),
        "version": a["version"],
    }


if __name__ == "__main__":
    print("Maison standard R+1 de 120 m² à Analamanga (2026) :", predict_projet(EXEMPLE))
    print("  même maison en saison des pluies, portage manuel :",
          predict_projet({**EXEMPLE, "saison_demarrage": "pluies", "acces_camion": "portage_manuel_lalankely",
                          "distance_route_carrossable_m": 400}))
    print("  même maison à Diana :", predict_projet({**EXEMPLE, "region": "Diana", "zone_cyclonique": 1}))
    print("  maison R+2 de 250 m² haut standing :",
          predict_projet({**EXEMPLE, "surface_habitable_m2": 250, "nb_niveaux": 3, "structure_porteuse": "poteaux_poutres_ba",
                          "standing_global": "haut_standing", "type_toiture": "dalle_beton_etanche",
                          "revetement_sol": "gres_cerame_importe", "menuiserie_ext": "aluminium_double_vitrage",
                          "faux_plafond": "placo_ba13", "installation_solaire": "autonomie_lithium_complete",
                          "climatisation": 1, "nb_chambres": 8, "nb_sdb_wc": 6}))
