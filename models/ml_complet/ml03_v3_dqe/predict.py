"""Prédiction des 9 quantités de matériaux de base (DQE) d'un projet + bon de commande quincaillerie.

    from predict import predict_quantites_materiaux, EXEMPLE
    predict_quantites_materiaux(EXEMPLE)

Post-traitement métier :
  - arrondi supérieur (math.ceil) du ciment en sacs, des briques et des parpaings ;
  - briques forcées à 0 si le mur est en parpaing, et inversement ;
  - detail_barres_fer_11m8 : conversion du fer en barres commerciales de 11,8 m selon la répartition structurelle
    standard (HA6 15 %, HA8 25 %, HA10 35 %, HA12 25 % du poids), arrondie à la barre supérieure.
Les entrées sont validées (variable manquante, valeur hors bornes, catégorie inconnue -> ValueError).
"""

from __future__ import annotations

import math
from functools import lru_cache
from pathlib import Path

import joblib
import pandas as pd

ICI = Path(__file__).resolve().parent
BORNES = {"zone_cyclonique": (0, 1), "surface_habitable_m2": (40, 500), "nb_niveaux": (1, 4),
          "hauteur_sous_plafond_m": (2.7, 3.5), "nb_chambres": (1, 20), "nb_sdb_wc": (1, 6), "mur_soutenement_m2": (0, 120)}
BARRES_11M8 = {  # diamètre : (kg par barre de 11,8 m, part du poids total, usage)
    "HA6": (2.62, 0.15, "cadres / étriers"), "HA8": (4.66, 0.25, "chaînages"),
    "HA10": (7.28, 0.35, "poteaux / dalles"), "HA12": (10.48, 0.25, "poutres / fondations"),
}
UNITES = {"total_ciment_sacs_50kg": "sacs de 50 kg", "total_fer_beton_kg": "kg", "total_briques_cuites_pcs": "pièces",
          "total_parpaings_pcs": "pièces", "total_sable_m3": "m³", "total_gravier_m3": "m³", "total_moellons_m3": "m³",
          "total_toiture_m2": "m²", "total_carrelage_m2": "m²"}
EXEMPLE = dict(region="Analamanga", zone_cyclonique=0, surface_habitable_m2=140, nb_niveaux=2, hauteur_sous_plafond_m=3.0,
               nb_chambres=4, nb_sdb_wc=2, nature_sol="pente_moyenne", mur_soutenement_m2=40,
               materiau_mur_principal="brique_cuite", type_toiture="tole_bac_prelaquee", standing="standard")


@lru_cache(maxsize=1)
def charger(chemin: str | None = None) -> dict:
    if chemin is None:
        candidats = [ICI / "dqe_xgboost.joblib", ICI / "modele" / "dqe_xgboost.joblib"]
        chemin = next((c for c in candidats if c.exists()), candidats[-1])
    return joblib.load(chemin)


def valider(projet: dict, a: dict, controler_bornes: bool = True) -> pd.DataFrame:
    if "mode_execution" in projet:
        raise ValueError("mode_execution n'est pas une variable du modèle.")
    manquantes = [v for v in a["variables"] if projet.get(v) is None]
    if manquantes:
        raise ValueError(f"Variables manquantes : {manquantes}")
    if controler_bornes:
        for v, (lo, hi) in BORNES.items():
            if not lo <= float(projet[v]) <= hi:
                raise ValueError(f"{v} = {projet[v]} hors du domaine [{lo}, {hi}]")
    for v in a["categorielles"]:
        if str(projet[v]) not in a["categories"][v]:
            raise ValueError(f"{v} = {projet[v]!r} inconnu ; valeurs possibles : {a['categories'][v]}")
    if projet["nature_sol"] in ("pente_moyenne", "pente_forte") and float(projet["mur_soutenement_m2"]) <= 0:
        raise ValueError("Un terrain en pente demande un mur de soutènement (mur_soutenement_m2 > 0).")
    return pd.DataFrame([{v: projet[v] for v in a["variables"]}])


def barres_fer(fer_kg: float) -> dict:
    detail = {}
    for d, (kg_barre, part, usage) in BARRES_11M8.items():
        kg = fer_kg * part
        detail[d] = {"usage": usage, "poids_kg": round(kg, 1), "kg_par_barre": kg_barre, "barres_11m8": math.ceil(kg / kg_barre)}
    return detail


def predict_quantites_materiaux(projet_dict: dict, controler_bornes: bool = True) -> dict:
    a = charger()
    x = valider(projet_dict, a, controler_bornes)
    par_m2 = a["modele"].predict(x)[0]
    S = float(projet_dict["surface_habitable_m2"])
    q = {c: max(0.0, float(v)) * S for c, v in zip(a["cibles"], par_m2)}
    if projet_dict["materiau_mur_principal"] == "brique_cuite":
        q["total_parpaings_pcs"] = 0
    else:
        q["total_briques_cuites_pcs"] = 0
    for k in ("total_ciment_sacs_50kg", "total_briques_cuites_pcs", "total_parpaings_pcs"):
        q[k] = int(math.ceil(q[k]))
    for k in ("total_fer_beton_kg", "total_sable_m3", "total_gravier_m3", "total_moellons_m3", "total_toiture_m2", "total_carrelage_m2"):
        q[k] = round(q[k], 2)
    q["detail_barres_fer_11m8"] = barres_fer(q["total_fer_beton_kg"])
    q["version"] = a["version"]
    return q


def bon_de_commande(projet: dict, q: dict) -> str:
    lignes = [f"BON DE COMMANDE — {projet['surface_habitable_m2']} m², {projet['nb_niveaux']} niveau(x), {projet['region']}, "
              f"{projet['nature_sol']}, mur {projet['materiau_mur_principal']}, toiture {projet['type_toiture']}, {projet['standing']}"]
    for c, u in UNITES.items():
        if q[c]:
            lignes.append(f"  {c.replace('total_', '').replace('_', ' '):24} {q[c]:>12,} {u}".replace(",", " "))
    lignes.append("  Fer en barres de 11,8 m :")
    for d, v in q["detail_barres_fer_11m8"].items():
        lignes.append(f"    {d:5} ({v['usage']:20}) {v['poids_kg']:>8,.1f} kg -> {v['barres_11m8']:>4} barres".replace(",", " "))
    lignes.append(f"    Total : {sum(v['barres_11m8'] for v in q['detail_barres_fer_11m8'].values())} barres")
    return "\n".join(lignes)


if __name__ == "__main__":
    print(bon_de_commande(EXEMPLE, predict_quantites_materiaux(EXEMPLE)))
