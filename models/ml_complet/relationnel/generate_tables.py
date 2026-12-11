"""Régénère les 3 tables relationnelles 100 % Madagascar (MGA, m², 24 régions), liées par project_id :

  projects_master.csv      1 ligne par projet : caractéristiques, coûts en Ariary (gros œuvre, électricité, plomberie,
                           finitions, total, au m²), durée calendaire estimée, split
  ml04_stage_duration.csv  14 lignes par projet (E01..E14) : durée et quantités de chaque étape
  ml06_task_materials.csv  lignes (projet, étape, matériau) : quantité, prix unitaire régional, coût

Règles réutilisées (déjà validées) : 14 étapes de ../ml05_v3 (distances sans double pénalité, chevauchement 0,75 / 0,80) ;
quantités et chaîne de prix de ../ml_complet (prix de base Tana 2026 de la spécification, indices régionaux, inflation,
saison, portage, main-d'œuvre, frais généraux, équipements) avec frais fixes de 35 000 Ar par jour calendaire.
Données : 1 200 projets synthétiques (split groupé par projet, identique dans les 3 tables) + 10 projets déclarés par
l'utilisateur (projets_evaluation_fournis.csv, split = test). Pour ces derniers, seules les valeurs PROJET sont déclarées :
leurs lignes d'étapes et de matériaux sont ESTIMÉES (provenance « chantier_declare_detail_estime »).
Aucune donnée indienne, aucune colonne *_inr, aucune variable mode_execution.

Usage : python generate_tables.py
"""

from __future__ import annotations

import importlib.util
from pathlib import Path

import numpy as np
import pandas as pd
from sklearn.model_selection import GroupShuffleSplit

ICI = Path(__file__).resolve().parent
RACINE = ICI.parent
GRAINE, BRUIT = 2026, 0.025


def charger_module(nom, chemin):
    spec = importlib.util.spec_from_file_location(nom, chemin)
    m = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(m)
    return m


def _chemin(local, origine):
    """Copie locale (dossier models/) en priorité, sinon le dossier d'origine du projet."""
    return ICI / local if (ICI / local).exists() else RACINE / origine


E = charger_module("etapes_ml05", _chemin("etapes_ml05.py", "ml05_v3/generate_dataset.py"))           # 14 étapes
C = charger_module("chaine_complete", _chemin("chaine_complete.py", "ml_complet/generate_dataset.py"))  # quantités + prix

REGIONS = list(E.REGIONS)
assert len(REGIONS) == 24
TYPES = {1: "Residential - Independent House", 2: "Residential - Villa R+1"}
FORETS_EST = {"Atsinanana", "Analanjirofo", "Ambatosoa", "Sava", "Alaotra_Mangoro", "Vatovavy", "Fitovinany", "Atsimo_Atsinanana"}
MATERIAUX = {  # code : (nom, unité, prix de base Tana 2026, quantité ml_complet)
    "MAT_CIM": ("Ciment 50 kg", "sac", 41_000, "total_ciment_sacs_50kg"),
    "MAT_FER": ("Fer à béton HA6-HA12", "kg", 5_200, "total_fer_beton_kg"),
    "MAT_BRI": ("Brique cuite artisanale", "unite", 110, "total_briques_cuites_pcs"),
    "MAT_PAR": ("Parpaing creux", "unite", 3_500, "total_parpaings_pcs"),
    "MAT_SAB": ("Sable de rivière", "m3", 38_000, "total_sable_m3"),
    "MAT_GRA": ("Gravier concassé", "m3", 90_000, "total_gravier_m3"),
    "MAT_MOE": ("Moellons", "m3", 55_000, "total_moellons_m3"),
    "MAT_BOI": ("Bois de charpente / coffrage", "m3", 850_000, "total_bois_charpente_m3"),
    "MAT_TOL": ("Tôle bac / galva", "m2", 36_000, "total_toiture_m2"),
    "MAT_CAR": ("Carrelage grès cérame", "m2", 40_000, "total_carrelage_m2"),
    "MAT_PEI": ("Peinture int/ext", "litre", 18_000, "total_peinture_litres"),
}
REPARTITION = {  # part de chaque matériau par étape (somme = 1)
    "MAT_CIM": {"E03": 0.04, "E04": 0.20, "E05": 0.12, "E06": 0.42, "E10": 0.16, "E12": 0.06},
    "MAT_FER": {"E03": 0.04, "E04": 0.30, "E05": 0.06, "E06": 0.60},
    "MAT_BRI": {"E05": 0.05, "E06": 0.90, "E14": 0.05}, "MAT_PAR": {"E05": 0.05, "E06": 0.85, "E14": 0.10},
    "MAT_SAB": {"E04": 0.15, "E05": 0.15, "E06": 0.40, "E10": 0.25, "E12": 0.05},
    "MAT_GRA": {"E04": 0.35, "E05": 0.20, "E06": 0.45}, "MAT_MOE": {"E03": 0.35, "E05": 0.55, "E14": 0.10},
    "MAT_BOI": {"E06": 0.55, "E07": 0.45}, "MAT_TOL": {"E07": 1.0}, "MAT_CAR": {"E12": 1.0}, "MAT_PEI": {"E13": 1.0},
}


def caches(p: dict, rng) -> dict:
    """Variables internes nécessaires aux formules mais absentes du schéma (hauteur, pièces, mur, toiture, soutènement)."""
    st, S = p["standing"], p["surface_m2"]
    hautes = p["region"] in ("Analamanga", "Vakinankaratra", "Itasy", "Bongolava", "Amoron_i_Mania", "Haute_Matsiatra")
    chambres = int(max(1, round(S / (rng.uniform(25, 35) if rng is not None else 30))))
    return dict(hauteur_sous_plafond_m={"economique": 2.7, "standard": 3.0, "haut_standing": 3.5}[st],
                nb_chambres=chambres, nb_sdb_wc=int(np.clip(round(chambres * {"economique": 0.35, "standard": 0.55, "haut_standing": 0.85}[st]) + 1, 1, 6)),
                materiau_mur_principal="brique_cuite" if hautes else "parpaing_creux",
                type_toiture="tole_bac_prelaquee" if st != "economique" else "tole_galva",
                mur_soutenement_m2={"pente_moyenne": 40, "pente_forte": 80}.get(p["nature_sol"], 0))


def calcul_projet(p: dict, rng=None) -> dict:
    """Chaîne complète pour un projet : étapes (durées), quantités, coûts. Sans bruit si rng est None."""
    etp = E.etapes(p, rng)
    coef = E.chevauchement(p["num_floors"])
    charge = sum(l["duration_days"] for l in etp if l["stage_code"] != "E01")
    cal = charge * coef
    zone = "centre_urbain" if p["distance_depot_materiaux_km"] <= 15 else ("peripherie" if p["distance_depot_materiaux_km"] <= 45 else "zone_enclavee")
    pc = dict(annee=p["start_year"], saison_demarrage="pluies" if p["start_month"] in E.PLUIES else "seche", region=p["region"],
              zone_urbaine_rurale=zone, zone_cyclonique=p["zone_cyclonique"], acces_chantier=p["acces_chantier"],
              nature_sol=p["nature_sol"], surface_habitable_m2=p["surface_m2"], nb_niveaux=p["num_floors"], standing=p["standing"],
              installation_solaire=p["installation_solaire"], autonomie_eau=p["autonomie_eau"], **caches(p, rng))
    q = C.quantites(pc)
    total = C.prix_total(pc, q, {"duree_gros_oeuvre_jours": cal, "duree_second_oeuvre_jours": 0.0})
    elec = 0.12 + {"aucune": 0, "hybride_3kva": 0.02, "autonomie_lithium_complete": 0.04}[p["installation_solaire"]]
    plomb = 0.10 + {"reseau_seul": 0, "cuve_surpresseur": 0.01, "forage_chateau_eau": 0.02}[p["autonomie_eau"]]
    fin = {"economique": 0.14, "standard": 0.14, "haut_standing": 0.16}[p["standing"]]
    return dict(etapes=etp, charge=charge, calendaire=cal, quantites=q, total=total, parts=dict(elec=elec, plomb=plomb, fin=fin), pc=pc)


def prix_unitaire(code: str, p: dict) -> float:
    base = MATERIAUX[code][2] * C.REGIONS[p["region"]][2] * (1 + C.INFLATION) ** (p["start_year"] - C.ANNEE_REF)
    if code == "MAT_BOI" and p["region"] in FORETS_EST:
        base *= 0.80
    if code == "MAT_BRI" and p["start_month"] in E.PLUIES:
        base *= 1.30
    return base


def tirer_projet(rng, pid, region):
    p = E.tirer_projet(rng, pid, region)
    p["building_type"] = TYPES.get(p["num_floors"], "Residential - Small Building")
    p["country"] = "Madagascar"
    st = p["standing"]
    p["installation_solaire"] = "autonomie_lithium_complete" if st == "haut_standing" else (
        str(rng.choice(["aucune", "hybride_3kva"], p=[0.6, 0.4])) if st == "standard" else "aucune")
    p["autonomie_eau"] = str(rng.choice(["cuve_surpresseur", "forage_chateau_eau"], p=[0.4, 0.6])) if st == "haut_standing" else (
        "cuve_surpresseur" if st == "standard" else str(rng.choice(["reseau_seul", "cuve_surpresseur"], p=[0.85, 0.15])))
    p["project_start_date"] = f"{p['start_year']}-{p['start_month']:02d}-{int(rng.integers(1, 29)):02d}"
    return p


def lignes_projet(p, c, rng, provenance, synth, split, cible_calendaire=None):
    """Lignes des 3 tables pour un projet. cible_calendaire : durée calendaire déclarée (jours) pour un projet déclaré."""
    bruit = (lambda v: v * (1 + rng.normal(0, BRUIT))) if rng is not None else (lambda v: v)
    etp = [dict(l) for l in c["etapes"]]
    if cible_calendaire is not None:                     # répartition estimée : mise à l'échelle sur le calendaire déclaré
        k = cible_calendaire / c["calendaire"]
        for l in etp:
            if l["stage_code"] != "E01":
                l["duration_days"] *= k
    for l in etp:
        l["duration_days"] = int(max(1, round(bruit(l["duration_days"])))) if l["duration_days"] >= 1 else 0
    ml04 = [{**{k: p[k] for k in ("project_id", "country", "surface_m2", "num_floors", "building_type", "city", "region",
                                   "start_year", "start_month", "standing", "nature_sol", "acces_chantier",
                                   "distance_route_carrossable_m", "distance_depot_materiaux_km", "zone_cyclonique")},
             **l, "id": f"{p['project_id']}-{l['stage_code']}", "provenance": provenance, "donnee_synthetique": synth, "split": split}
            for l in etp]
    ml06 = []
    for code, parts in REPARTITION.items():
        q_tot = bruit(c["quantites"][MATERIAUX[code][3]])
        if q_tot <= 0:
            continue
        pu = prix_unitaire(code, p)
        for etape, part in parts.items():
            q = round(q_tot * part, 3)
            ml06.append({"id": f"{p['project_id']}-{etape}-{code}", "project_id": p["project_id"], "stage_code": etape,
                         "material_code": code, "material_name": MATERIAUX[code][0], "unit": MATERIAUX[code][1], "quantity": q,
                         "unit_price_mga": round(pu), "total_cost_mga": round(q * pu), "region": p["region"], "city": p["city"],
                         "start_year": p["start_year"], "start_month": p["start_month"], "provenance": provenance,
                         "donnee_synthetique": synth, "split": split})
    charge = sum(l["duration_days"] for l in etp if l["stage_code"] != "E01")
    return ml04, ml06, round(charge * E.chevauchement(p["num_floors"]) / 30.0, 1)


def ligne_master(p, total, parts, mois, provenance, synth, split):
    elec, plomb, fin = (round(total * parts[k]) for k in ("elec", "plomb", "fin"))
    return {**{k: p[k] for k in ("project_id", "building_type", "city", "region", "surface_m2", "num_floors", "project_start_date",
                                  "start_year", "start_month", "standing", "nature_sol", "acces_chantier", "distance_route_carrossable_m",
                                  "distance_depot_materiaux_km", "zone_cyclonique", "installation_solaire", "autonomie_eau")},
            "country": "Madagascar", "total_civil_cost_mga": round(total) - elec - plomb - fin, "total_electrical_cost_mga": elec,
            "total_plumbing_cost_mga": plomb, "total_finishing_cost_mga": fin, "total_project_cost_mga": round(total),
            "cost_per_m2_mga": round(total / p["surface_m2"]), "provenance": provenance, "donnee_synthetique": synth,
            "duration_learnable": True, "estimated_duration_months": mois, "split": split}


def generer(n=1200):
    rng = np.random.default_rng(GRAINE)
    regions = np.resize(np.array(REGIONS), n)
    rng.shuffle(regions)
    projets = [tirer_projet(rng, f"SYN{i + 1:04d}", r) for i, r in enumerate(regions)]
    ids = np.array([p["project_id"] for p in projets])
    i_a, i_r = next(GroupShuffleSplit(1, test_size=0.2, random_state=GRAINE).split(ids, groups=ids))
    i_v, i_t = next(GroupShuffleSplit(1, test_size=0.5, random_state=GRAINE).split(i_r, groups=ids[i_r]))
    split = {**{ids[i]: "train" for i in i_a}, **{ids[i_r[j]]: "val" for j in i_v}, **{ids[i_r[j]]: "test" for j in i_t}}
    master, t04, t06 = [], [], []
    for p in projets:
        c = calcul_projet(p, rng)
        a, b, mois = lignes_projet(p, c, rng, "synthetique_calibre_mada", True, split[p["project_id"]])
        parts = {k: v + rng.normal(0, 0.01) for k, v in c["parts"].items()}
        master.append(ligne_master(p, c["total"] * (1 + rng.normal(0, BRUIT)), parts, mois, "synthetique_calibre_mada", True, split[p["project_id"]]))
        t04 += a
        t06 += b
    # ---- projets déclarés : valeurs projet telles que fournies ; étapes et matériaux estimés
    fournis = pd.read_csv(ICI / "projets_evaluation_fournis.csv")
    for _, r in fournis.iterrows():
        p = {k: (r[k].item() if hasattr(r[k], "item") else r[k]) for k in r.index}
        c = calcul_projet(p)
        a, b, _ = lignes_projet(p, c, None, "chantier_declare_detail_estime", False, "test",
                                cible_calendaire=float(r["estimated_duration_months"]) * 30)
        t04 += a
        t06 += b
        m = r.to_dict()
        m["provenance"] = "chantier_declare_utilisateur"      # valeurs projet déclarées, sans source documentaire
        master.append(m)
    cols04 = ["id", "project_id", "stage_code", "tasks", "duration_days", "provenance", "quantity_kg", "quantity_m", "quantity_m2",
              "quantity_m3", "quantity_point", "country", "surface_m2", "num_floors", "building_type", "city", "region", "start_year",
              "start_month", "standing", "nature_sol", "acces_chantier", "distance_route_carrossable_m", "distance_depot_materiaux_km",
              "zone_cyclonique", "donnee_synthetique", "split"]
    d04 = pd.DataFrame(t04)
    for col in ("quantity_kg", "quantity_m", "quantity_m2", "quantity_m3"):
        d04[col] = d04[col].round(2)
    return pd.DataFrame(master), d04[cols04], pd.DataFrame(t06)


def controles(m, t04, t06):
    f = lambda v: f"{v:,.0f}".replace(",", " ")
    print(f"projects_master : {len(m)} projets | ml04_stage_duration : {len(t04)} lignes | ml06_task_materials : {len(t06)} lignes")
    print(m.groupby(["donnee_synthetique", "split"]).project_id.count().rename("projets").to_string())
    tout = pd.concat([m.astype(str), t04.astype(str), t06.astype(str)])
    ctl = {
        "données indiennes (Inde, INR, sqft)": int(tout.apply(lambda s: s.str.contains(r"\bInde\b|\bIndia\b|\bINR\b|sqft|Mumbai", regex=True)).sum().sum()),
        "colonnes *_inr": sum(c.endswith("_inr") for d in (m, t04, t06) for c in d.columns),
        "mode_execution": sum("mode_execution" in d.columns for d in (m, t04, t06)),
        "projets ml04 sans 14 étapes": int((t04.groupby("project_id").size() != 14).sum()),
        "project_id absents d'une table": len(set(m.project_id) ^ set(t04.project_id)) + len(set(m.project_id) ^ set(t06.project_id)),
        "split différent entre tables": int((t04.groupby("project_id").split.first().reindex(m.project_id).values != m.split.values).sum()
                                            + (t06.groupby("project_id").split.first().reindex(m.project_id).values != m.split.values).sum()),
        "régions": m.region.nunique(),
    }
    print("Contrôles :", ctl)
    s = m[m.donnee_synthetique == True]  # noqa: E712
    print("Coût au m² médian (Ar) par standing :", {k: f(v) for k, v in s.groupby("standing").cost_per_m2_mga.median().items()})
    mat = t06[t06.donnee_synthetique == True].groupby("project_id").total_cost_mga.sum()  # noqa: E712
    part = (mat / s.set_index("project_id").total_project_cost_mga).dropna()
    print("Part des 11 matériaux de base dans le coût total (médiane) :",
          {k: f"{v * 100:.0f} %" for k, v in part.groupby(s.set_index("project_id").standing).median().items()})
    print("Durée calendaire médiane (mois) :", s.groupby("standing").estimated_duration_months.median().to_dict())


def main():
    m, t04, t06 = generer()
    m.to_csv(ICI / "projects_master.csv", index=False)
    t04.to_csv(ICI / "ml04_stage_duration.csv", index=False)
    t06.to_csv(ICI / "ml06_task_materials.csv", index=False)
    controles(m, t04, t06)


if __name__ == "__main__":
    main()
