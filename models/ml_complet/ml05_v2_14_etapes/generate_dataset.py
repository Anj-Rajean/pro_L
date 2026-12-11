"""Génère dataset_ml05_madagascar.csv : durée des 14 étapes (E01 à E14) de chantiers de maisons à Madagascar.

- 1 000 projets SYNTHÉTIQUES × 14 étapes = 14 000 lignes, équilibrés sur les 24 régions, calculés par les formules de la
  spécification du 11/12/2026, avec un bruit gaussien de ±5 % (σ = 2,5 %) sur les durées (BRUIT, mettre 0 pour l'enlever).
  Split par projet (GroupShuffleSplit) : 80 % train, 10 % val, 10 % test.
- 5 projets DÉCLARÉS par l'utilisateur (REAL001 à REAL005) × 14 étapes = 70 lignes, donnee_synthetique = False,
  split = test. Seuls la durée totale, la durée du permis (E01) et, pour REAL003, E03 + E04 sont déclarés : la
  répartition entre les étapes est ESTIMÉE (formules, puis mise à l'échelle sur les totaux déclarés). La provenance
  le dit : « total_declare_utilisateur_repartition_estimee ». Aucune source documentaire n'a été fournie pour ces projets.
Pas de variable mode_execution.

Usage : python generate_dataset.py
"""

from __future__ import annotations

from pathlib import Path

import numpy as np
import pandas as pd
from sklearn.model_selection import GroupShuffleSplit

ICI = Path(__file__).resolve().parent
GRAINE = 2026
BRUIT = 0.025
COLONNES = ["id", "project_id", "stage_code", "stage_name", "tasks", "duration_days", "provenance", "quantity_kg",
            "quantity_m", "quantity_m2", "quantity_m3", "quantity_point", "country", "surface_m2", "num_floors",
            "building_type", "city", "region", "acces_chantier", "nature_sol", "zone_cyclonique", "standing",
            "start_year", "start_month", "donnee_synthetique", "split"]
ETAPES = {"E01": "Études & Permis", "E02": "Préparation & Implantation", "E03": "Terrassement & Fouilles",
          "E04": "Fondations & Soutènement", "E05": "Soubassement & Dallage RDC", "E06": "Élévation Gros Œuvre & Dalles Étages",
          "E07": "Charpente & Couverture", "E08": "Menuiseries Extérieures & Ferronnerie",
          "E09": "Réseaux Encastrés Élec & Plomberie", "E10": "Enduits Intérieurs & Extérieurs",
          "E11": "Faux Plafonds & Isolation", "E12": "Revêtements Sols & Faïence",
          "E13": "Peinture, Menuiserie Int. & Équipements", "E14": "VRD, Clôture & Aménagements Ext."}
# région : (chef-lieu, zone_cyclonique)
REGIONS = {
    "Analamanga": ("Antananarivo", 0), "Vakinankaratra": ("Antsirabe", 0), "Itasy": ("Miarinarivo", 0),
    "Bongolava": ("Tsiroanomandidy", 0), "Amoron_i_Mania": ("Ambositra", 0), "Haute_Matsiatra": ("Fianarantsoa", 0),
    "Atsinanana": ("Toamasina", 1), "Analanjirofo": ("Fenoarivo Atsinanana", 1), "Ambatosoa": ("Mananara Avaratra", 1),
    "Alaotra_Mangoro": ("Ambatondrazaka", 0), "Vatovavy": ("Mananjary", 1), "Fitovinany": ("Manakara", 1),
    "Atsimo_Atsinanana": ("Farafangana", 1), "Sava": ("Sambava", 1), "Diana": ("Antsiranana", 1), "Boeny": ("Mahajanga", 1),
    "Sofia": ("Antsohihy", 1), "Betsiboka": ("Maevatanana", 0), "Melaky": ("Maintirano", 0), "Menabe": ("Morondava", 0),
    "Atsimo_Andrefana": ("Toliara", 0), "Anosy": ("Taolagnaro", 0), "Androy": ("Ambovombe", 0), "Ihorombe": ("Ihosy", 0),
}
assert len(REGIONS) == 24
ELOIGNEES = {"Diana", "Sava", "Ambatosoa", "Melaky", "Androy", "Anosy"}
PLUIES = {11, 12, 1, 2, 3}


def etapes(p: dict) -> list[dict]:
    """Formules de la spécification : 14 étapes (sans bruit). p : caractéristiques du projet."""
    S, n = p["surface_m2"], p["num_floors"]
    pluie, portage = p["start_month"] in PLUIES, p["acces_chantier"] == "portage_manuel"
    sol, cyc, st = p["nature_sol"], p["zone_cyclonique"] == 1, p["standing"]
    centre = "(périphérie)" not in p["city"] and "zone rurale" not in p["city"]
    emprise = S / n
    L = []

    def add(code, tasks, d, kg=0.0, m=0.0, m2=0.0, m3=0.0, pt=0):
        L.append(dict(stage_code=code, stage_name=ETAPES[code], tasks=tasks, duration_days=d, quantity_kg=kg,
                      quantity_m=m, quantity_m2=m2, quantity_m3=m3, quantity_point=pt))

    add("E01", 3, 15 + 0.05 * S + (10 if centre else 0), m2=S)
    add("E02", 3, (3 + 0.02 * S) * (1.3 if (sol == "pente_forte" or portage) else 1), m2=S * 1.5)
    q3 = emprise * 0.45
    add("E03", 3, (4 + 0.08 * q3) * (2.2 if sol in ("remblai_riziere", "pente_forte") else 1) * (1.25 if pluie else 1), m3=q3)
    q4 = emprise * 0.35
    add("E04", 4, (6 + 0.18 * q4) * (2.0 if sol in ("remblai_riziere", "pente_forte") else 1), m3=q4, kg=q4 * 65)
    add("E05", 4, (6 + 0.05 * emprise) * (1.2 if portage else 1), m3=emprise * 0.25, m2=emprise)
    add("E06", 6, (18 + 0.28 * S + (n - 1) * 28) * (1.25 if pluie else 1) * (1.20 if portage else 1) * (1.15 if cyc else 1),
        m2=S * 2.4, m3=S * 0.22, kg=S * 24)
    q7 = emprise * 1.32
    add("E07", 4, (6 + 0.06 * q7) * (1.15 if cyc else 1), m2=q7, m=q7 * 1.8)
    pt8 = int(S * 0.14)
    add("E08", 3, (4 + 0.5 * pt8) * (1.25 if st == "haut_standing" else 1), pt=pt8, m2=pt8 * 1.8)
    add("E09", 4, 7 + 0.07 * S, m=S * 2.2, pt=int(S * 0.35))
    q10 = S * 3.1
    add("E10", 3, (8 + 0.04 * q10) * (1.30 if st == "haut_standing" else 1), m2=q10, m3=q10 * 0.02)
    if st == "economique":
        add("E11", 0, 0.0, m2=0.0)
    else:
        add("E11", 3, 4 + 0.06 * S * 0.85, m2=S * 0.85)
    q12 = S * (0.35 if st == "economique" else 1.15)
    add("E12", 3, 5 + 0.07 * q12, m2=q12)
    add("E13", 5, (8 + 0.06 * S) * (1.35 if st == "haut_standing" else 1) * (1.20 if p["region"] in ELOIGNEES else 1),
        m2=S * 3.1, pt=int(S * 0.25))
    add("E14", 4, 8 + 0.04 * S, m=45.0, m2=60.0, m3=12.0)
    return L


def tirer_projet(rng, pid: str, region: str) -> dict:
    standing = rng.choice(["economique", "standard", "haut_standing"], p=[0.40, 0.42, 0.18])
    S = int(np.clip(rng.lognormal(np.log({"economique": 80, "standard": 140, "haut_standing": 230}[standing]), 0.35), 45, 500))
    niv_max = 4 if S >= 120 else (3 if S >= 70 else 2)
    pn = np.array({"economique": [0.70, 0.25, 0.05, 0.0], "standard": [0.35, 0.45, 0.15, 0.05],
                   "haut_standing": [0.15, 0.45, 0.28, 0.12]}[standing][:niv_max])
    n = int(rng.choice([1, 2, 3, 4][:niv_max], p=pn / pn.sum()))
    chef_lieu, cyc = REGIONS[region]
    zone = rng.choice(["centre", "peripherie", "rurale"], p=[0.35, 0.45, 0.20])
    city = chef_lieu if zone == "centre" else (f"{chef_lieu} (périphérie)" if zone == "peripherie" else f"{chef_lieu} (zone rurale)")
    acces = rng.choice(["camion_direct", "petit_camion", "portage_manuel"],
                       p={"centre": [0.65, 0.25, 0.10], "peripherie": [0.45, 0.35, 0.20], "rurale": [0.0, 0.35, 0.65]}[zone])
    hautes = region in ("Analamanga", "Vakinankaratra", "Itasy", "Bongolava", "Amoron_i_Mania", "Haute_Matsiatra")
    sol = rng.choice(["laterite_ferme", "rocheux", "pente_moyenne", "pente_forte", "remblai_riziere", "sableux_cotier"],
                     p=[0.40, 0.08, 0.20, 0.10, 0.22, 0.0] if hautes else [0.35, 0.05, 0.10, 0.03, 0.12, 0.35])
    type_bat = "villa" if standing == "haut_standing" else "maison individuelle"
    return dict(project_id=pid, surface_m2=S, num_floors=n, building_type=f"{type_bat} ({'RDC' if n == 1 else f'R+{n - 1}'})",
                city=city, region=region, acces_chantier=acces, nature_sol=sol, zone_cyclonique=cyc, standing=standing,
                start_year=int(rng.choice([2023, 2024, 2025, 2026])), start_month=int(rng.integers(1, 13)))


# ------------------------------------------------------------------- projets déclarés par l'utilisateur
REELS = [  # (projet, durée E01 déclarée, durée E02..E14 déclarée, contrainte E03+E04 ou None)
    (dict(project_id="REAL001", surface_m2=75, num_floors=1, building_type="maison individuelle (RDC)",
          city="Ambohidratrimo (périphérie)", region="Analamanga", acces_chantier="camion_direct", nature_sol="laterite_ferme",
          zone_cyclonique=0, standing="economique", start_year=2025, start_month=5), 15, 105, None),
    (dict(project_id="REAL002", surface_m2=160, num_floors=2, building_type="villa (R+1)", city="Antananarivo (Ivandry)",
          region="Analamanga", acces_chantier="camion_direct", nature_sol="laterite_ferme", zone_cyclonique=0,
          standing="standard", start_year=2025, start_month=5), 25, 210, None),
    (dict(project_id="REAL003", surface_m2=180, num_floors=2, building_type="villa (R+1)", city="Antananarivo (By-Pass, Alasora)",
          region="Analamanga", acces_chantier="camion_direct", nature_sol="remblai_riziere", zone_cyclonique=0,
          standing="standard", start_year=2025, start_month=11), 25, 315, 68),
    (dict(project_id="REAL004", surface_m2=130, num_floors=2, building_type="villa (R+1)", city="Antananarivo (Andohalo)",
          region="Analamanga", acces_chantier="portage_manuel", nature_sol="pente_forte", zone_cyclonique=0,
          standing="standard", start_year=2025, start_month=5), 25, 285, None),
    (dict(project_id="REAL005", surface_m2=240, num_floors=2, building_type="villa (R+1)", city="Nosy Be (Ambatoloaka)",
          region="Diana", acces_chantier="petit_camion", nature_sol="pente_moyenne", zone_cyclonique=1,
          standing="haut_standing", start_year=2025, start_month=5), 20, 360, None),
]


def projet_declare(p: dict, e01: float, travaux: float, e03_e04: float | None) -> list[dict]:
    """Répartition ESTIMÉE : profil des formules, mis à l'échelle sur les totaux déclarés."""
    L = etapes(p)
    d = {l["stage_code"]: l["duration_days"] for l in L}
    d["E01"] = e01
    reste = [c for c in d if c != "E01"]
    if e03_e04 is not None:
        k = e03_e04 / (d["E03"] + d["E04"])
        d["E03"], d["E04"] = d["E03"] * k, d["E04"] * k
        autres = [c for c in reste if c not in ("E03", "E04")]
        k2 = (travaux - e03_e04) / sum(d[c] for c in autres)
        for c in autres:
            d[c] *= k2
    else:
        k = travaux / sum(d[c] for c in reste)
        for c in reste:
            d[c] *= k
    jours = arrondir_somme({c: d[c] for c in reste}, travaux)
    jours["E01"] = int(e01)
    for l in L:
        l["duration_days"] = jours[l["stage_code"]]
    return L


def arrondir_somme(d: dict, total: float) -> dict:
    """Arrondit des durées en gardant exactement la somme (méthode des plus forts restes)."""
    base = {k: int(np.floor(v)) for k, v in d.items()}
    manque = int(round(total)) - sum(base.values())
    for k in sorted(d, key=lambda k: d[k] - base[k], reverse=True)[:max(0, manque)]:
        base[k] += 1
    return base


def lignes_projet(p, L, provenance, synthetique, split):
    return [{**p, **l, "id": f"{p['project_id']}-{l['stage_code']}", "provenance": provenance, "country": "Madagascar",
             "donnee_synthetique": synthetique, "split": split} for l in L]


def generer(n_projets: int = 1000) -> pd.DataFrame:
    rng = np.random.default_rng(GRAINE)
    regions = np.resize(np.array(list(REGIONS)), n_projets)
    rng.shuffle(regions)
    projets = [tirer_projet(rng, f"SYN{i + 1:04d}", r) for i, r in enumerate(regions)]
    ids = np.array([p["project_id"] for p in projets])
    i_app, i_reste = next(GroupShuffleSplit(1, test_size=0.2, random_state=GRAINE).split(ids, groups=ids))
    i_val, i_test = next(GroupShuffleSplit(1, test_size=0.5, random_state=GRAINE).split(i_reste, groups=ids[i_reste]))
    split = {**{ids[i]: "train" for i in i_app}, **{ids[i_reste[j]]: "val" for j in i_val}, **{ids[i_reste[j]]: "test" for j in i_test}}
    lignes = []
    for p in projets:
        L = etapes(p)
        for l in L:
            l["duration_days"] = int(round(l["duration_days"] * (1 + rng.normal(0, BRUIT)))) if l["duration_days"] > 0 else 0
        lignes += lignes_projet(p, L, "synthetique", True, split[p["project_id"]])
    for p, e01, travaux, e34 in REELS:
        lignes += lignes_projet(p, projet_declare(p, e01, travaux, e34), "total_declare_utilisateur_repartition_estimee", False, "test")
    df = pd.DataFrame(lignes)[COLONNES]
    for c in ("quantity_kg", "quantity_m", "quantity_m2", "quantity_m3"):
        df[c] = df[c].round(2)
    return df


def main():
    df = generer()
    df.to_csv(ICI / "dataset_ml05_madagascar.csv", index=False)
    print(f"Écrit : {ICI / 'dataset_ml05_madagascar.csv'} — {len(df)} lignes, {df.project_id.nunique()} projets")
    print(df.groupby(["donnee_synthetique", "split"]).project_id.nunique().rename("projets").to_string())
    s = df[df.donnee_synthetique]
    ctl = {"mode_execution présent": int("mode_execution" in df.columns),
           "projets sans 14 étapes": int((df.groupby("project_id").size() != 14).sum()),
           "projet dans plusieurs splits": int((df.groupby("project_id").split.nunique() > 1).sum()),
           "E11 non nul en économique": int(((df.stage_code == "E11") & (df.standing == "economique") & (df.duration_days > 0)).sum()),
           "durée négative": int((df.duration_days < 0).sum()),
           "régions": df.region.nunique()}
    print("Contrôles :", ctl)
    tot = s.groupby("project_id").agg(total=("duration_days", "sum"), standing=("standing", "first"))
    print("Charge cumulée médiane (jours) par standing :", tot.groupby("standing").total.median().to_dict())
    print("Durée médiane par étape (jours) :", s.groupby("stage_code").duration_days.median().to_dict())
    r = df[~df.donnee_synthetique].pivot_table(index="project_id", columns="stage_code", values="duration_days", aggfunc="sum")
    r["TOTAL"] = r.sum(axis=1)
    print("\nProjets déclarés (répartition estimée) :\n" + r.to_string())


if __name__ == "__main__":
    main()
