"""Prédiction complète d'un projet : budget, planning, devis quantitatif et bon de commande quincaillerie.

    from predict import predict_projet, rapport
    r = predict_projet(projet)      # les 18 variables d'entrée
    print(rapport(projet, r))

Post-traitement : arrondi supérieur des sacs de ciment, briques et parpaings ; briques = 0 si parpaing (et inversement) ;
faux plafond = 0 en économique ; fer en barres de 11,8 m (HA6 15 %, HA8 25 %, HA10 35 %, HA12 25 % du poids) ;
camions bennes de 6 m³ pour le sable et le gravier ; sacs de colle à carrelage de 25 kg = ceil(carrelage × 0,2).
Les entrées sont validées (variable manquante, valeur hors bornes, catégorie inconnue -> ValueError).
"""

from __future__ import annotations

import math
from functools import lru_cache
from pathlib import Path

import joblib
import numpy as np
import pandas as pd

ICI = Path(__file__).resolve().parent
BORNES = {"annee": (2023, 2026), "zone_cyclonique": (0, 1), "mur_soutenement_m2": (0, 120), "surface_habitable_m2": (40, 500),
          "nb_niveaux": (1, 4), "hauteur_sous_plafond_m": (2.7, 3.5), "nb_chambres": (1, 20), "nb_sdb_wc": (1, 6)}
BARRES = {"HA6": (2.62, 0.15, "cadres / étriers"), "HA8": (4.66, 0.25, "chaînages"),
          "HA10": (7.28, 0.35, "poteaux / dalles"), "HA12": (10.48, 0.25, "poutres / fondations")}
CAMION_M3, COLLE_PAR_M2 = 6.0, 0.2


@lru_cache(maxsize=1)
def charger(chemin: str | None = None) -> dict:
    if chemin is None:
        candidats = [ICI / "modeles_complets.joblib", ICI / "modele" / "modeles_complets.joblib"]
        chemin = next((c for c in candidats if c.exists()), candidats[-1])
    return joblib.load(chemin)


def valider(p: dict, a: dict, controler_bornes: bool = True) -> pd.DataFrame:
    if "mode_execution" in p:
        raise ValueError("mode_execution n'est pas une variable du modèle.")
    manquantes = [v for v in a["entrees"] if p.get(v) is None]
    if manquantes:
        raise ValueError(f"Variables manquantes : {manquantes}")
    if controler_bornes:
        for v, (lo, hi) in BORNES.items():
            if not lo <= float(p[v]) <= hi:
                raise ValueError(f"{v} = {p[v]} hors du domaine [{lo}, {hi}]")
    for v in a["categorielles"]:
        if str(p[v]) not in a["categories"][v]:
            raise ValueError(f"{v} = {p[v]!r} inconnu ; valeurs possibles : {a['categories'][v]}")
    if p["nature_sol"] in ("pente_moyenne", "pente_forte") and float(p["mur_soutenement_m2"]) <= 0:
        raise ValueError("Un terrain en pente demande un mur de soutènement (mur_soutenement_m2 > 0).")
    return pd.DataFrame([{v: p[v] for v in a["entrees"]}])


def predict_projet(data_dict: dict, controler_bornes: bool = True) -> dict:
    a = charger()
    x = valider(data_dict, a, controler_bornes)
    S = float(data_dict["surface_habitable_m2"])
    prix_m2 = round(float(a["model_prix"].predict(x)[0]), -3)
    go, so = (max(1, int(round(v))) for v in a["model_duree"].predict(x)[0])
    q = {c: max(0.0, float(v)) * S for c, v in zip(a["quantites"], a["model_materiaux"].predict(x)[0])}
    if data_dict["materiau_mur_principal"] == "brique_cuite":
        q["total_parpaings_pcs"] = 0
    else:
        q["total_briques_cuites_pcs"] = 0
    if data_dict["standing"] == "economique":
        q["total_faux_plafond_m2"] = 0.0
    for k in ("total_ciment_sacs_50kg", "total_briques_cuites_pcs", "total_parpaings_pcs"):
        q[k] = int(math.ceil(q[k]))
    for k in a["quantites"]:
        if k not in ("total_ciment_sacs_50kg", "total_briques_cuites_pcs", "total_parpaings_pcs"):
            q[k] = round(q[k], 2)
    barres = {d: {"usage": u, "poids_kg": round(q["total_fer_beton_kg"] * part, 1),
                  "barres_11m8": math.ceil(q["total_fer_beton_kg"] * part / kg)} for d, (kg, part, u) in BARRES.items()}
    return {
        "budget": {"prix_m2_ar": int(prix_m2), "prix_total_ar": int(prix_m2 * S)},
        "planning": {"duree_gros_oeuvre_jours": go, "duree_second_oeuvre_jours": so, "duree_totale_jours": go + so,
                     "duree_totale_mois": round((go + so) / 30, 1)},
        "devis_quantitatif": q,
        "bon_de_commande": {"barres_fer_11m8": barres,
                            "total_barres": sum(b["barres_11m8"] for b in barres.values()),
                            "camions_sable_6m3": math.ceil(q["total_sable_m3"] / CAMION_M3),
                            "camions_gravier_6m3": math.ceil(q["total_gravier_m3"] / CAMION_M3),
                            "sacs_colle_carrelage_25kg": math.ceil(q["total_carrelage_m2"] * COLLE_PAR_M2)},
        "version": a["version"],
    }


def rapport(p: dict, r: dict) -> str:
    f = lambda v: f"{v:,}".replace(",", " ")
    b, pl, q, bc = r["budget"], r["planning"], r["devis_quantitatif"], r["bon_de_commande"]
    l = [f"=== {p['surface_habitable_m2']} m², {p['nb_niveaux']} niveau(x), {p['region']} ({p['zone_urbaine_rurale']}), "
         f"{p['standing']}, {p['annee']}, saison {p['saison_demarrage']} ===",
         f"BUDGET   : {f(b['prix_m2_ar'])} Ar/m²  ->  {f(b['prix_total_ar'])} Ar",
         f"PLANNING : gros œuvre {pl['duree_gros_oeuvre_jours']} j + second œuvre {pl['duree_second_oeuvre_jours']} j "
         f"= {pl['duree_totale_jours']} j ({pl['duree_totale_mois']} mois)", "DEVIS QUANTITATIF :"]
    for k, v in q.items():
        if v:
            l.append(f"   {k.replace('total_', ''):24} {f(v):>12}")
    l.append("BON DE COMMANDE :")
    for d, v in bc["barres_fer_11m8"].items():
        l.append(f"   {d:5} ({v['usage']:20}) {f(v['poids_kg']):>9} kg -> {v['barres_11m8']} barres de 11,8 m")
    l.append(f"   total {bc['total_barres']} barres ; sable {bc['camions_sable_6m3']} camions de 6 m³ ; "
             f"gravier {bc['camions_gravier_6m3']} camions ; colle carrelage {bc['sacs_colle_carrelage_25kg']} sacs de 25 kg")
    return "\n".join(l)


TANA = dict(annee=2026, saison_demarrage="seche", region="Analamanga", zone_urbaine_rurale="peripherie", zone_cyclonique=0,
            acces_chantier="camion_direct", nature_sol="laterite_ferme", mur_soutenement_m2=0, surface_habitable_m2=150,
            nb_niveaux=2, hauteur_sous_plafond_m=3.0, nb_chambres=5, nb_sdb_wc=3, materiau_mur_principal="brique_cuite",
            type_toiture="tole_bac_prelaquee", standing="standard", installation_solaire="aucune", autonomie_eau="cuve_surpresseur")
NOSY_BE = dict(TANA, region="Diana", zone_cyclonique=1, surface_habitable_m2=180, nb_niveaux=1, nb_chambres=5, nb_sdb_wc=4,
               nature_sol="sableux_cotier", materiau_mur_principal="parpaing_creux", type_toiture="tuile", standing="haut_standing",
               installation_solaire="autonomie_lithium_complete", autonomie_eau="forage_chateau_eau", hauteur_sous_plafond_m=3.5)

if __name__ == "__main__":
    for projet in (TANA, NOSY_BE):
        print(rapport(projet, predict_projet(projet)), "\n")
