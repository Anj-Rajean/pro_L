"""Génère dataset_btp_mada_complet.csv : quantités (DQE), durées et prix de construction à Madagascar.

4 000 projets SYNTHÉTIQUES, équilibrés sur les 24 régions, calculés EN CHAÎNE (spécification du 11/12/2026) :
  1. quantités physiques (métré) -> 2. durées -> 3. prix (matériaux issus des quantités + frais liés à la durée).
18 variables d'entrée, 12 quantités, 3 durées, 2 prix. Bruit gaussien de ±5 % (σ = 2,5 %) sur les cibles finales.
Les postes que la spécification ne chiffre pas sont marqués « COMPLÉTÉ » (main-d'œuvre, frais généraux, lots
plomberie/électricité/menuiserie, faux plafond, équipements). Pas de variable mode_execution.

Usage : python generate_dataset.py [--lignes 4000] [--graine 2026]
"""

from __future__ import annotations

import argparse
import math
from pathlib import Path

import numpy as np
import pandas as pd

ICI = Path(__file__).resolve().parent
BRUIT_SIGMA = 0.025

# région : (groupe, zone_cyclonique, indice de prix, enclavement de la durée)
REGIONS = {
    "Analamanga": ("hautes_terres", 0, 1.00, 1.00), "Vakinankaratra": ("hautes_terres", 0, 0.88, 1.00),
    "Itasy": ("hautes_terres", 0, 0.90, 1.00), "Bongolava": ("hautes_terres", 0, 0.94, 1.12),
    "Amoron_i_Mania": ("hautes_terres", 0, 0.90, 1.12), "Haute_Matsiatra": ("hautes_terres", 0, 0.92, 1.05),
    "Atsinanana": ("cote", 1, 1.18, 1.05), "Analanjirofo": ("cote", 1, 1.28, 1.12), "Ambatosoa": ("cote", 1, 1.42, 1.20),
    "Alaotra_Mangoro": ("interieur", 0, 1.05, 1.05), "Vatovavy": ("cote", 1, 1.22, 1.12), "Fitovinany": ("cote", 1, 1.22, 1.12),
    "Atsimo_Atsinanana": ("cote", 1, 1.25, 1.12), "Sava": ("cote", 1, 1.32, 1.12), "Diana": ("cote", 1, 1.45, 1.20),
    "Boeny": ("cote", 1, 1.15, 1.05), "Sofia": ("cote", 1, 1.22, 1.12), "Betsiboka": ("interieur", 0, 1.18, 1.12),
    "Melaky": ("cote", 0, 1.40, 1.20), "Menabe": ("cote", 0, 1.20, 1.12), "Atsimo_Andrefana": ("cote", 0, 1.18, 1.12),
    "Anosy": ("cote", 0, 1.30, 1.20), "Androy": ("cote", 0, 1.32, 1.20), "Ihorombe": ("interieur", 0, 1.15, 1.12),
}
assert len(REGIONS) == 24
ANALAMANGA_CENTRE = 1.15
ELOIGNEES_FINITIONS = {"Diana", "Sava", "Ambatosoa", "Melaky", "Androy", "Anosy"}

# ---- prix unitaires de base, Antananarivo 2026 (valeurs de la spécification)
PU = dict(ciment=41_000, fer=5_200, brique=110, parpaing=3_500, sable=38_000, gravier=90_000, moellon=55_000,
          bois=850_000, peinture=18_000)                                   # bois, peinture : valeurs de ml02_v2
PU_TOITURE = {"tole_galva": 22_000, "tole_bac_prelaquee": 36_000, "tuile": 55_000, "dalle_beton": 120_000}
PU_CARRELAGE = {"economique": 18_000, "standard": 40_000, "haut_standing": 85_000}
PU_FAUX_PLAFOND = {"economique": 0, "standard": 35_000, "haut_standing": 60_000}            # COMPLÉTÉ
LOTS_SECOND_OEUVRE_M2 = {"economique": 120_000, "standard": 280_000, "haut_standing": 650_000}  # COMPLÉTÉ (plomberie, élec, menuiseries)
EQUIPEMENTS = {"aucune": 0, "hybride_3kva": 9_000_000, "autonomie_lithium_complete": 38_000_000,   # COMPLÉTÉ
               "reseau_seul": 0, "cuve_surpresseur": 4_000_000, "forage_chateau_eau": 22_000_000}
PART_MAIN_OEUVRE = {"economique": 0.30, "standard": 0.42, "haut_standing": 0.55}   # COMPLÉTÉ : main-d'œuvre, en part des matériaux et lots
FRAIS_GENERAUX_MARGE = 0.15      # COMPLÉTÉ : frais généraux et marge de l'entreprise
FRAIS_FIXES_JOUR = 35_000        # Ar par jour de chantier (gardiennage, location d'étais)
INFLATION, ANNEE_REF = 0.075, 2026
SAISON_PLUIES_GLOBAL, SAISON_PLUIES_BRIQUE, PORTAGE_MANUEL = 0.06, 0.30, 0.18

QUANTITES = ["total_ciment_sacs_50kg", "total_fer_beton_kg", "total_briques_cuites_pcs", "total_parpaings_pcs",
             "total_sable_m3", "total_gravier_m3", "total_moellons_m3", "total_bois_charpente_m3", "total_toiture_m2",
             "total_carrelage_m2", "total_peinture_litres", "total_faux_plafond_m2"]
DUREES = ["duree_gros_oeuvre_jours", "duree_second_oeuvre_jours"]
ENTREES = ["annee", "saison_demarrage", "region", "zone_urbaine_rurale", "zone_cyclonique", "acces_chantier", "nature_sol",
           "mur_soutenement_m2", "surface_habitable_m2", "nb_niveaux", "hauteur_sous_plafond_m", "nb_chambres", "nb_sdb_wc",
           "materiau_mur_principal", "type_toiture", "standing", "installation_solaire", "autonomie_eau"]
assert len(ENTREES) == 18 and "mode_execution" not in ENTREES


# ------------------------------------------------------------------------------------------- étape 1 : quantités
def quantites(p: dict) -> dict:
    S, n = p["surface_habitable_m2"], p["nb_niveaux"]
    coef_h = p["hauteur_sous_plafond_m"] / 2.8
    coef_c = 1.0 + 0.04 * (p["nb_chambres"] + p["nb_sdb_wc"])
    brique = p["materiau_mur_principal"] == "brique_cuite"
    remblai, dalle = p["nature_sol"] == "remblai_riziere", p["type_toiture"] == "dalle_beton"
    sout, eco = p["mur_soutenement_m2"], p["standing"] == "economique"
    ciment = 3.8 * S + (n - 1) * 0.65 * S + sout * 1.4 + (0.8 * S if remblai else 0) + (0.9 * S / n if dalle else 0) \
        + (0.3 * S if not brique else 0)
    fer = (26.0 * S + (n - 1) * 8.5 * S) * (1.15 if p["zone_cyclonique"] == 1 else 1.0) \
        + (12.0 * S if remblai else 0) + sout * 6.5 + (11.0 * S / n if dalle else 0)
    return {
        "total_ciment_sacs_50kg": ciment, "total_fer_beton_kg": fer,
        "total_briques_cuites_pcs": S * 125 * coef_h * coef_c if brique else 0.0,
        "total_parpaings_pcs": 0.0 if brique else S * 20 * coef_h * coef_c,
        "total_sable_m3": 0.38 * S * coef_h + (n - 1) * 0.05 * S + sout * 0.12,
        "total_gravier_m3": 0.26 * S + (n - 1) * 0.08 * S + sout * 0.10 + (0.12 * S if (remblai or dalle) else 0),
        "total_moellons_m3": 0.22 * S / n + sout * 0.35,
        "total_bois_charpente_m3": 0.075 * S,
        "total_toiture_m2": (S / n) * (1.05 if dalle else 1.32),
        "total_carrelage_m2": (S * 0.35 + p["nb_sdb_wc"] * 12) if eco else (S * 1.12 + p["nb_sdb_wc"] * 18),
        "total_peinture_litres": 1.0 * S * coef_h,
        "total_faux_plafond_m2": 0.0 if eco else 0.85 * S,
    }


# ------------------------------------------------------------------------------------------- étape 2 : durées
def durees(p: dict, rng=None) -> dict:
    S, n = p["surface_habitable_m2"], p["nb_niveaux"]
    gros = 20 + 0.40 * S + (n - 1) * 32 + (28 if p["nature_sol"] in ("remblai_riziere", "pente_forte") else 0)
    gros *= 0.88 if p["materiau_mur_principal"] == "parpaing_creux" else 1.0
    gros *= 1.22 if p["acces_chantier"] == "portage_manuel" else 1.0
    gros *= 1.25 if p["saison_demarrage"] == "pluies" else 1.0
    gros *= REGIONS[p["region"]][3]
    gros = max(gros, 20 + 21 * (n - 1))                     # jamais moins que la cure des dalles
    second = (25 + 0.45 * S + p["nb_sdb_wc"] * 4) * {"economique": 0.80, "standard": 1.00, "haut_standing": 1.35}[p["standing"]]
    if p["region"] in ELOIGNEES_FINITIONS:
        second *= 1 + (rng.uniform(0.10, 0.18) if rng is not None else 0.14)
    return {"duree_gros_oeuvre_jours": gros, "duree_second_oeuvre_jours": second}


# ------------------------------------------------------------------------------------------- étape 3 : prix
def prix_total(p: dict, q: dict, d: dict) -> float:
    pluies = p["saison_demarrage"] == "pluies"
    brique_pu = PU["brique"] * (1 + SAISON_PLUIES_BRIQUE if pluies else 1)
    gros_oeuvre = (q["total_ciment_sacs_50kg"] * PU["ciment"] + q["total_fer_beton_kg"] * PU["fer"]
                   + q["total_briques_cuites_pcs"] * brique_pu + q["total_parpaings_pcs"] * PU["parpaing"]
                   + q["total_sable_m3"] * PU["sable"] + q["total_gravier_m3"] * PU["gravier"]
                   + q["total_moellons_m3"] * PU["moellon"] + q["total_bois_charpente_m3"] * PU["bois"]
                   + q["total_toiture_m2"] * PU_TOITURE[p["type_toiture"]])
    if p["acces_chantier"] == "portage_manuel":
        gros_oeuvre *= 1 + PORTAGE_MANUEL
    second_oeuvre = (q["total_carrelage_m2"] * PU_CARRELAGE[p["standing"]] + q["total_peinture_litres"] * PU["peinture"]
                     + q["total_faux_plafond_m2"] * PU_FAUX_PLAFOND[p["standing"]]
                     + LOTS_SECOND_OEUVRE_M2[p["standing"]] * p["surface_habitable_m2"])
    travaux = (gros_oeuvre + second_oeuvre) * (1 + PART_MAIN_OEUVRE[p["standing"]])
    equipements = EQUIPEMENTS[p["installation_solaire"]] + EQUIPEMENTS[p["autonomie_eau"]]
    indice = REGIONS[p["region"]][2] * (ANALAMANGA_CENTRE if p["region"] == "Analamanga" and p["zone_urbaine_rurale"] == "centre_urbain" else 1.0)
    total = (travaux + equipements) * indice * (1 + SAISON_PLUIES_GLOBAL if pluies else 1)
    total += FRAIS_FIXES_JOUR * (d["duree_gros_oeuvre_jours"] + d["duree_second_oeuvre_jours"])
    total *= 1 + FRAIS_GENERAUX_MARGE
    return total * (1 + INFLATION) ** (p["annee"] - ANNEE_REF)


def calcul_complet(p: dict, rng=None) -> dict:
    """Chaîne déterministe (sans bruit) : utilisée aussi pour vérifier les données de test."""
    q = quantites(p)
    d = durees(p, rng)
    pt = prix_total(p, q, d)
    return {**q, **d, "prix_total_ar": pt, "prix_m2_ar": pt / p["surface_habitable_m2"]}


# ------------------------------------------------------------------------------------------- tirage des projets
def tirer_projet(rng, region) -> dict:
    groupe, cyclone, _, _ = REGIONS[region]
    standing = rng.choice(["economique", "standard", "haut_standing"], p=[0.40, 0.42, 0.18])
    S = int(np.clip(rng.lognormal(np.log({"economique": 75, "standard": 130, "haut_standing": 230}[standing]), 0.35), 40, 500))
    niv_max = 4 if S >= 120 else (3 if S >= 70 else 2)
    pn = np.array({"economique": [0.70, 0.25, 0.05, 0.00], "standard": [0.35, 0.45, 0.15, 0.05],
                   "haut_standing": [0.15, 0.45, 0.28, 0.12]}[standing][:niv_max])
    n = int(rng.choice([1, 2, 3, 4][:niv_max], p=pn / pn.sum()))
    zone = rng.choice(["centre_urbain", "peripherie", "zone_enclavee"], p=[0.35, 0.45, 0.20])
    acces = rng.choice(["camion_direct", "petit_camion", "portage_manuel"],
                       p={"centre_urbain": [0.65, 0.25, 0.10], "peripherie": [0.45, 0.35, 0.20], "zone_enclavee": [0.0, 0.35, 0.65]}[zone])
    sols = ["laterite_ferme", "rocheux", "pente_moyenne", "pente_forte", "remblai_riziere", "sableux_cotier"]
    sol = rng.choice(sols, p={"hautes_terres": [0.40, 0.08, 0.20, 0.10, 0.22, 0.00], "cote": [0.30, 0.05, 0.08, 0.02, 0.10, 0.45],
                              "interieur": [0.50, 0.10, 0.15, 0.05, 0.15, 0.05]}[groupe])
    sout = int(rng.integers(20, 121)) if sol == "pente_moyenne" else (int(rng.integers(50, 121)) if sol == "pente_forte" else 0)
    chambres = int(max(1, round(S / rng.uniform(25, 35))))
    sdb = int(np.clip(round(chambres * {"economique": 0.35, "standard": 0.55, "haut_standing": 0.85}[standing] + rng.integers(0, 2)), 1, 6))
    toiture = rng.choice(list(PU_TOITURE), p={"economique": [0.85, 0.15, 0.0, 0.0], "standard": [0.25, 0.55, 0.10, 0.10],
                                              "haut_standing": [0.0, 0.25, 0.30, 0.45]}[standing])
    if n >= 3 and toiture == "tole_galva":
        toiture = "tole_bac_prelaquee"
    return dict(
        annee=int(rng.choice([2023, 2024, 2025, 2026])), saison_demarrage=rng.choice(["seche", "pluies"], p=[7 / 12, 5 / 12]),
        region=region, zone_urbaine_rurale=zone, zone_cyclonique=cyclone, acces_chantier=acces, nature_sol=sol,
        mur_soutenement_m2=sout, surface_habitable_m2=S, nb_niveaux=n,
        hauteur_sous_plafond_m=float(rng.choice([2.7, 3.0, 3.5], p={"economique": [0.75, 0.25, 0.0], "standard": [0.25, 0.65, 0.10],
                                                                    "haut_standing": [0.0, 0.45, 0.55]}[standing])),
        nb_chambres=chambres, nb_sdb_wc=sdb,
        materiau_mur_principal=rng.choice(["brique_cuite", "parpaing_creux"], p=[0.85, 0.15] if groupe == "hautes_terres" else [0.10, 0.90]),
        type_toiture=toiture, standing=standing,
        installation_solaire="autonomie_lithium_complete" if standing == "haut_standing" else
        (rng.choice(["aucune", "hybride_3kva"], p=[0.7, 0.3]) if standing == "standard" else "aucune"),
        autonomie_eau=rng.choice(["cuve_surpresseur", "forage_chateau_eau"], p=[0.4, 0.6]) if standing == "haut_standing" else
        ("cuve_surpresseur" if standing == "standard" else rng.choice(["reseau_seul", "cuve_surpresseur"], p=[0.85, 0.15])),
    )


def generer(n: int = 4000, graine: int = 2026) -> pd.DataFrame:
    rng = np.random.default_rng(graine)
    regions = np.resize(np.array(list(REGIONS)), n)
    rng.shuffle(regions)
    lignes = []
    for i, region in enumerate(regions):
        p = tirer_projet(rng, region)
        c = calcul_complet(p, rng)
        bruit = lambda v: v * (1 + rng.normal(0, BRUIT_SIGMA))
        q = {k: bruit(c[k]) for k in QUANTITES}
        for k in ("total_ciment_sacs_50kg", "total_briques_cuites_pcs", "total_parpaings_pcs"):
            q[k] = int(math.ceil(q[k]))
        for k in QUANTITES[4:]:
            q[k] = round(q[k], 2)
        q["total_fer_beton_kg"] = round(q["total_fer_beton_kg"], 1)
        go, so = int(round(bruit(c["duree_gros_oeuvre_jours"]))), int(round(bruit(c["duree_second_oeuvre_jours"])))
        go = max(go, 20 + 21 * (p["nb_niveaux"] - 1))
        prix_m2 = round(bruit(c["prix_m2_ar"]), -3)
        lignes.append({"id_projet": i + 1, **p, **q, "duree_gros_oeuvre_jours": go, "duree_second_oeuvre_jours": so,
                       "duree_totale_jours": go + so, "prix_m2_ar": prix_m2, "prix_total_ar": prix_m2 * p["surface_habitable_m2"]})
    return pd.DataFrame(lignes)


def controles(df: pd.DataFrame) -> None:
    f = lambda v: f"{v:,.0f}".replace(",", " ")
    print(f"\n{len(df)} lignes, {df.shape[1]} colonnes, {df.region.nunique()} régions "
          f"({df.region.value_counts().min()} à {df.region.value_counts().max()} par région)")
    ctl = {"mode_execution présent": int("mode_execution" in df.columns),
           "brique ET parpaings": int(((df.materiau_mur_principal == "brique_cuite") & (df.total_parpaings_pcs > 0)).sum()),
           "parpaing ET briques": int(((df.materiau_mur_principal == "parpaing_creux") & (df.total_briques_cuites_pcs > 0)).sum()),
           "faux plafond en économique": int(((df.standing == "economique") & (df.total_faux_plafond_m2 > 0)).sum()),
           "pente sans soutènement": int((df.nature_sol.isin(["pente_moyenne", "pente_forte"]) & (df.mur_soutenement_m2 <= 0)).sum()),
           "durée totale ≠ GO + SO": int((df.duree_totale_jours != df.duree_gros_oeuvre_jours + df.duree_second_oeuvre_jours).sum()),
           "GO < cure des dalles": int((df.duree_gros_oeuvre_jours < 20 + 21 * (df.nb_niveaux - 1)).sum()),
           "prix_total ≠ prix_m2 × surface": int((df.prix_total_ar != df.prix_m2_ar * df.surface_habitable_m2).sum()),
           "valeurs négatives": int((df.select_dtypes("number") < 0).sum().sum())}
    print("Contrôles (doivent valoir 0) :")
    for k, v in ctl.items():
        print(f"  {k:32} {v}")
    s = df[(df.annee == 2026) & (df.region == "Analamanga") & (df.zone_urbaine_rurale == "peripherie")]
    print("\nPrix au m² médian, Analamanga périphérie 2026 :", {k: f(v) for k, v in s.groupby("standing").prix_m2_ar.median().items()})
    print("Prix au m² médian, toutes régions et années :", {k: f(v) for k, v in df.groupby("standing").prix_m2_ar.median().items()})
    print("Durée totale médiane (mois) :", (df.groupby("standing").duree_totale_jours.median() / 30).round(1).to_dict())


def main():
    a = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    a.add_argument("--lignes", type=int, default=4000)
    a.add_argument("--graine", type=int, default=2026)
    args = a.parse_args()
    df = generer(args.lignes, args.graine)
    df.to_csv(ICI / "dataset_btp_mada_complet.csv", index=False)
    print(f"Écrit : {ICI / 'dataset_btp_mada_complet.csv'}")
    controles(df)


if __name__ == "__main__":
    main()
