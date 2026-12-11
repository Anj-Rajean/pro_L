"""Calculateur de matériaux d'un projet : quantités (modèle ML03 v2) × prix unitaires régionaux (règles ml02_v2).

    from calcul_materiaux import calculer_materiaux, EXEMPLE
    calculer_materiaux(EXEMPLE)

Renvoie, pour chaque matériau : quantité par m², quantité totale, unité, prix unitaire (région, année, saison, accès)
et coût ; plus le forfait plomberie / électricité / menuiserie et les totaux.
- Quantités : PRÉDITES par ML03 v2 (synthétique + 8 projets réels malgaches).
- Prix unitaires : CALCULÉS par les règles de ml02_v2 (prix de base Antananarivo 2026 rapprochés du cours de 12/2026,
  indices régionaux, inflation 7,5 %/an, saison des pluies, accès), sans bruit.
Les entrées sont validées ; aucune valeur n'est inventée.
"""

from __future__ import annotations

from functools import lru_cache
from pathlib import Path

import joblib
import numpy as np
import pandas as pd

ICI = Path(__file__).resolve().parent
BORNES = {"annee": (2023, 2026), "surface_habitable_m2": (40, 450), "nb_niveaux": (1, 4)}
EXEMPLE = dict(annee=2026, saison="seche", region="Analamanga", acces_chantier="camion_direct", surface_habitable_m2=120,
               nb_niveaux=2, nature_sol="laterite_ferme", materiau_mur_principal="brique_cuite",
               type_toiture="tole_bac_prelaquee", standing="standard")
# matériau -> (colonne de quantité, clé de prix unitaire)
LIGNES = [("qte_ciment_sacs_m2", "ciment_sac_50kg"), ("qte_fer_kg_m2", "fer_beton_kg"), ("qte_briques_m2", "brique_unite"),
          ("qte_parpaings_m2", "parpaing_unite"), ("qte_sable_m3_m2", "sable_m3"), ("qte_gravier_m3_m2", "gravier_m3"),
          ("qte_moellon_m3_m2", "moellon_m3"), ("qte_toiture_m2_par_m2", "toiture"), ("qte_bois_m3_m2", "bois_charpente_m3"),
          ("qte_carrelage_m2_par_m2", "carrelage"), ("qte_peinture_litres_m2", "peinture_litre")]


@lru_cache(maxsize=1)
def charger(chemin: str | None = None) -> dict:
    if chemin is None:
        candidats = [ICI / "quantites_lightgbm.joblib", ICI.parent / "models" / "ml03_v2_quantites" / "quantites_lightgbm.joblib"]
        chemin = next((c for c in candidats if c.exists()), candidats[0])
    return joblib.load(chemin)


def valider(projet: dict, a: dict) -> pd.DataFrame:
    if "mode_execution" in projet:
        raise ValueError("mode_execution n'est pas une variable du modèle.")
    variables = a["variables_numeriques"] + a["variables_categorielles"]
    manquantes = [v for v in variables if projet.get(v) is None]
    if manquantes:
        raise ValueError(f"Variables manquantes : {manquantes}")
    for v, (lo, hi) in BORNES.items():
        if not lo <= float(projet[v]) <= hi:
            raise ValueError(f"{v} = {projet[v]} hors du domaine [{lo}, {hi}]")
    for v in a["variables_categorielles"]:
        if str(projet[v]) not in a["categories"][v]:
            raise ValueError(f"{v} = {projet[v]!r} inconnu ; valeurs possibles : {a['categories'][v]}")
    x = pd.DataFrame([{v: projet[v] for v in variables}])
    for v in a["variables_categorielles"]:
        x[v] = pd.Categorical(x[v].astype(str), categories=a["categories"][v])
    return x


def prix_unitaire(cle: str, projet: dict, R: dict) -> float:
    """Règle de ml02_v2, sans bruit."""
    i_imp, i_agr, i_bois = R["INDICES"][projet["region"]]
    if cle == "toiture":
        base, indice = R["PU_TOITURE"][projet["type_toiture"]], i_imp
    elif cle == "carrelage":
        base, indice = R["PU_CARRELAGE"][projet["standing"]], i_imp
    elif cle == "forfait":
        base, indice = R["FORFAIT_SECOND_OEUVRE"][projet["standing"]], i_imp
    else:
        base = R["PU_BASE"][cle]
        indice = i_imp if cle in R["IMPORTES"] else (i_agr if cle in R["AGREGATS"] else (i_bois if cle == "bois_charpente_m3" else 1.0))
    pu = base * indice * (1 + R["INFLATION"]) ** (float(projet["annee"]) - R["ANNEE_REFERENCE"])
    if cle in R["LOURDS"]:
        pu *= 1 + R["SURCOUT_ACCES"][projet["acces_chantier"]]
    if projet["saison"] == "pluies":
        pu *= 1 + R["SAISON_PLUIES"].get(cle, 0.0)
    return pu


def calculer_materiaux(projet: dict) -> dict:
    a = charger()
    x = valider(projet, a)
    R, surface = a["regles_prix"], float(projet["surface_habitable_m2"])
    lignes, total = [], 0.0
    for col, cle in LIGNES:
        q_m2 = max(0.0, float(a["modeles"][col].predict(x)[0]))
        if col == "qte_briques_m2" and projet["materiau_mur_principal"] != "brique_cuite":
            q_m2 = 0.0
        if col == "qte_parpaings_m2" and projet["materiau_mur_principal"] != "parpaing_creux":
            q_m2 = 0.0
        if q_m2 == 0.0:
            continue
        pu = prix_unitaire(cle, projet, R)
        unite, libelle = a["quantites"][col]
        cout = q_m2 * surface * pu
        total += cout
        lignes.append({"materiau": libelle, "unite": unite, "quantite_par_m2": round(q_m2, 4),
                       "quantite_totale": round(q_m2 * surface, 2), "prix_unitaire_ar": int(round(pu, -1)),
                       "cout_ar": int(round(cout, -3))})
    forfait = prix_unitaire("forfait", projet, R) * surface
    total += forfait
    return {"materiaux": lignes,
            "forfait_plomberie_electricite_menuiserie_ar": int(round(forfait, -3)),
            "cout_materiaux_total_ar": int(round(total, -3)),
            "cout_materiaux_m2_ar": int(round(total / surface, -2)),
            "version": a["version"],
            "methode": "quantités prédites (ML03 v2) × prix unitaires calculés (règles ml02_v2)"}


if __name__ == "__main__":
    r = calculer_materiaux(EXEMPLE)
    print("Maison standard R+1 de 120 m² en brique, Analamanga, 2026, saison sèche :")
    print(pd.DataFrame(r["materiaux"]).to_string(index=False))
    print(f"Forfait plomberie / électricité / menuiserie : {r['forfait_plomberie_electricite_menuiserie_ar']:,} Ar")
    print(f"TOTAL matériaux : {r['cout_materiaux_total_ar']:,} Ar  ({r['cout_materiaux_m2_ar']:,} Ar/m²)")
