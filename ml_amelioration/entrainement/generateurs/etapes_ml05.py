"""Génère dataset_ml05_madagascar.csv (ml05 v3) : durée des 14 étapes E01–E14 de chantiers à Madagascar.

- 1 200 projets SYNTHÉTIQUES × 14 = 16 800 lignes (provenance « synthetique_calibre_mada »), 24 régions, formules de la
  spécification du 11/12/2026 : distances exactes (route carrossable, dépôt de matériaux) sans double pénalité
  (coef_portage sur E02–E06, coef_appro sur E06–E13), saison, standing. Bruit ±5 % (σ = 2,5 %) sur chaque étape active.
  Split groupé par projet (GroupShuffleSplit) 80 / 10 / 10.
- 6 projets DÉCLARÉS (REAL001–REAL006) × 14 = 84 lignes, donnee_synthetique = False, split = test. Seules sont déclarées la
  durée calendaire des travaux (E02–E14) et la durée de E01 : la durée de chaque étape est ESTIMÉE (profil des formules,
  mis à l'échelle pour que somme(E02..E14) × chevauchement = durée calendaire déclarée). Aucune source documentaire n'a
  été fournie : provenance = « chantier_declare_repartition_estimee » (et non « chantier_reel_madagascar »).
Pas de variable mode_execution.
"""

from __future__ import annotations

from pathlib import Path

import numpy as np
import pandas as pd
from sklearn.model_selection import GroupShuffleSplit

ICI = Path(__file__).resolve().parent
GRAINE, BRUIT = 2026, 0.025
COLONNES = ["id", "project_id", "stage_code", "tasks", "duration_days", "provenance", "quantity_kg", "quantity_m",
            "quantity_m2", "quantity_m3", "quantity_point", "country", "surface_m2", "num_floors", "building_type", "city",
            "region", "start_year", "start_month", "acces_chantier", "distance_route_carrossable_m",
            "distance_depot_materiaux_km", "nature_sol", "zone_cyclonique", "standing", "donnee_synthetique", "split"]
ETAPES = ["E01", "E02", "E03", "E04", "E05", "E06", "E07", "E08", "E09", "E10", "E11", "E12", "E13", "E14"]
REGIONS = {  # région : (villes cohérentes, zone_cyclonique)
    "Analamanga": (["Antananarivo"], 0), "Vakinankaratra": (["Antsirabe"], 0), "Itasy": (["Miarinarivo"], 0),
    "Bongolava": (["Tsiroanomandidy"], 0), "Amoron_i_Mania": (["Ambositra"], 0), "Haute_Matsiatra": (["Fianarantsoa"], 0),
    "Atsinanana": (["Toamasina"], 1), "Analanjirofo": (["Fenoarivo Atsinanana"], 1), "Ambatosoa": (["Mananara Avaratra"], 1),
    "Alaotra_Mangoro": (["Ambatondrazaka", "Moramanga"], 0), "Vatovavy": (["Mananjary"], 1), "Fitovinany": (["Manakara"], 1),
    "Atsimo_Atsinanana": (["Farafangana"], 1), "Sava": (["Sambava", "Antalaha"], 1), "Diana": (["Antsiranana", "Nosy Be"], 1),
    "Boeny": (["Mahajanga"], 1), "Sofia": (["Antsohihy"], 1), "Betsiboka": (["Maevatanana"], 0), "Melaky": (["Maintirano"], 0),
    "Menabe": (["Morondava"], 0), "Atsimo_Andrefana": (["Toliara"], 0), "Anosy": (["Taolagnaro"], 0),
    "Androy": (["Ambovombe"], 0), "Ihorombe": (["Ihosy"], 0),
}
assert len(REGIONS) == 24
ELOIGNEES = {"Diana", "Sava", "Ambatosoa", "Melaky", "Androy", "Anosy"}
PLUIES = {11, 12, 1, 2, 3}
COEF_STANDING = {"economique": 0.80, "standard": 1.00, "haut_standing": 1.35}


def chevauchement(num_floors: int) -> float:
    return 0.75 if num_floors == 1 else 0.80


def etapes(p: dict, rng=None) -> list[dict]:
    """Formules de la spécification. rng : tirage du supplément de sol E03 (milieu de fourchette si None)."""
    S, n, st = p["surface_m2"], p["num_floors"], p["standing"]
    c_port = 1.0 + p["distance_route_carrossable_m"] / 800.0
    c_appro = 1.0 + p["distance_depot_materiaux_km"] / 600.0
    c_pluie = 1.25 if p["start_month"] in PLUIES else 1.0
    c_st = COEF_STANDING[st]
    sol, emprise = p["nature_sol"], S / n
    sup_sol = (rng.uniform(18, 25) if rng is not None else 21.5) if sol in ("remblai_riziere", "pente_forte") else 0.0
    sout = sol in ("pente_moyenne", "pente_forte")
    d = {
        "E01": 15 + 0.06 * S + (n - 1) * 4,
        "E02": (3 + 0.015 * S) * c_port,
        "E03": (4 + 0.03 * S) * c_port * c_pluie + sup_sol,
        "E04": (6 + 0.04 * S) * c_port * c_pluie + (15 if sol == "remblai_riziere" else 0),
        "E05": (5 + 0.035 * S) * c_port,
        "E06": ((14 + 0.22 * S) + (n - 1) * 28) * c_port * c_pluie * c_appro,
        "E07": (5 + 0.05 * emprise) * c_appro * (1.15 if p["zone_cyclonique"] == 1 else 1),
        "E08": (3 + 0.04 * S) * c_st * c_appro,
        "E09": (5 + 0.09 * S) * c_st * c_appro,
        "E10": (6 + 0.11 * S) * c_st,
        "E11": 0.0 if st == "economique" else (4 + 0.06 * S) * c_appro,
        "E12": (5 + 0.09 * S) * c_st * c_appro * (0.55 if st == "economique" else 1),
        "E13": (6 + 0.10 * S) * c_st * c_appro,
        "E14": 6 + 0.05 * S,
    }
    # quantités (métré indicatif ; la spécification n'en donne pas toutes les formules)
    q = {
        "E01": dict(m2=S), "E02": dict(m2=S * 1.5),
        "E03": dict(m3=emprise * 0.45 + (emprise * 0.25 if sout else 0), kg=(emprise * 4.0 if sout else 0)),
        "E04": dict(m3=emprise * 0.35 * (1.6 if sol == "remblai_riziere" else 1), kg=emprise * 0.35 * 65),
        "E05": dict(m3=emprise * 0.25, m2=emprise),
        "E06": dict(m2=S * 2.4, m3=S * 0.22, kg=S * 24),
        "E07": dict(m2=emprise * 1.32, m=emprise * 1.32 * 1.8),
        "E08": dict(pt=int(S * 0.14), m2=int(S * 0.14) * 1.8),
        "E09": dict(m=S * 2.2, pt=int(S * 0.35)),
        "E10": dict(m2=S * 3.1, m3=S * 3.1 * 0.02),
        "E11": dict(m2=0.0 if st == "economique" else S * 0.85),
        "E12": dict(m2=S * (0.35 if st == "economique" else 1.15)),
        "E13": dict(m2=S * 3.1, pt=int(S * 0.25)),
        "E14": dict(m=45.0, m2=60.0, m3=12.0),
    }
    taches = {"E01": 3, "E02": 3, "E03": 4, "E04": 4, "E05": 3, "E06": 6, "E07": 4, "E08": 3, "E09": 4, "E10": 4,
              "E11": 2, "E12": 3, "E13": 5, "E14": 4}
    return [dict(stage_code=e, tasks=taches[e], duration_days=d[e], quantity_kg=q[e].get("kg", 0.0),
                 quantity_m=q[e].get("m", 0.0), quantity_m2=q[e].get("m2", 0.0), quantity_m3=q[e].get("m3", 0.0),
                 quantity_point=q[e].get("pt", 0)) for e in ETAPES]


def tirer_projet(rng, pid: str, region: str) -> dict:
    standing = rng.choice(["economique", "standard", "haut_standing"], p=[0.40, 0.42, 0.18])
    S = int(np.clip(rng.lognormal(np.log({"economique": 80, "standard": 140, "haut_standing": 230}[standing]), 0.35), 45, 500))
    niv_max = 4 if S >= 120 else (3 if S >= 70 else 2)
    pn = np.array({"economique": [0.70, 0.25, 0.05, 0.0], "standard": [0.35, 0.45, 0.15, 0.05],
                   "haut_standing": [0.15, 0.45, 0.28, 0.12]}[standing][:niv_max])
    n = int(rng.choice([1, 2, 3, 4][:niv_max], p=pn / pn.sum()))
    villes, cyc = REGIONS[region]
    ville = str(rng.choice(villes))
    zone = rng.choice(["centre", "peripherie", "enclavee"], p=[0.35, 0.45, 0.20])
    city = ville if zone == "centre" else f"{ville} ({'périphérie' if zone == 'peripherie' else 'zone enclavée'})"
    acces = rng.choice(["camion_direct", "petit_camion", "portage_manuel"],
                       p={"centre": [0.65, 0.25, 0.10], "peripherie": [0.45, 0.35, 0.20], "enclavee": [0.0, 0.35, 0.65]}[zone])
    d_route = 0 if acces == "camion_direct" else int(rng.integers(10, 81) if acces == "petit_camion" else rng.integers(50, 601))
    if zone == "enclavee" or region in ELOIGNEES:
        d_depot = round(float(rng.uniform(45, 150)), 1)
    else:
        d_depot = round(float(rng.uniform(2, 15) if zone == "centre" else rng.uniform(15, 45)), 1)
    hautes = region in ("Analamanga", "Vakinankaratra", "Itasy", "Bongolava", "Amoron_i_Mania", "Haute_Matsiatra")
    sol = rng.choice(["laterite_ferme", "rocheux", "pente_moyenne", "pente_forte", "remblai_riziere", "sableux_cotier"],
                     p=[0.40, 0.08, 0.20, 0.10, 0.22, 0.0] if hautes else [0.35, 0.05, 0.10, 0.03, 0.12, 0.35])
    bat = "villa" if standing == "haut_standing" else "maison individuelle"
    return dict(project_id=pid, surface_m2=S, num_floors=n, building_type=f"{bat} ({'RDC' if n == 1 else f'R+{n - 1}'})",
                city=city, region=region, start_year=int(rng.choice([2023, 2024, 2025, 2026])), start_month=int(rng.integers(1, 13)),
                acces_chantier=acces, distance_route_carrossable_m=d_route, distance_depot_materiaux_km=d_depot,
                nature_sol=sol, zone_cyclonique=cyc, standing=standing)


def _reel(pid, city, region, S, n, st, acces, d_route, d_depot, sol, cyc, mois, calendaire, e01):
    bat = "villa" if st != "economique" else "maison individuelle"
    p = dict(project_id=pid, surface_m2=S, num_floors=n, building_type=f"{bat} ({'RDC' if n == 1 else f'R+{n - 1}'})",
             city=city, region=region, start_year=2025, start_month=mois, acces_chantier=acces,
             distance_route_carrossable_m=d_route, distance_depot_materiaux_km=d_depot, nature_sol=sol,
             zone_cyclonique=cyc, standing=st)
    return p, calendaire, e01


REELS = [
    _reel("REAL001", "Ambohidratrimo", "Analamanga", 75, 1, "economique", "camion_direct", 0, 14, "laterite_ferme", 0, 5, 105, 20),
    _reel("REAL002", "Antananarivo (Ivandry)", "Analamanga", 160, 2, "standard", "camion_direct", 0, 5, "laterite_ferme", 0, 6, 210, 30),
    _reel("REAL003", "Alasora (By-Pass)", "Analamanga", 180, 2, "standard", "camion_direct", 0, 10, "remblai_riziere", 0, 11, 315, 35),
    _reel("REAL004", "Antananarivo (Andohalo)", "Analamanga", 130, 2, "standard", "portage_manuel", 120, 6, "pente_forte", 0, 4, 285, 30),
    _reel("REAL005", "Toamasina", "Atsinanana", 115, 1, "standard", "camion_direct", 0, 6, "sableux_cotier", 1, 8, 135, 25),
    _reel("REAL006", "Nosy Be", "Diana", 240, 2, "haut_standing", "petit_camion", 30, 85, "pente_moyenne", 1, 7, 360, 40),
]


def arrondir_somme(d: dict, total: int) -> dict:
    base = {k: int(np.floor(v)) for k, v in d.items()}
    for k in sorted(d, key=lambda k: d[k] - base[k], reverse=True)[:max(0, total - sum(base.values()))]:
        base[k] += 1
    return base


def projet_declare(p: dict, calendaire: int, e01: int) -> list[dict]:
    L = etapes(p)
    charge = calendaire / chevauchement(p["num_floors"])              # somme(E02..E14) correspondant au calendaire déclaré
    brut = {l["stage_code"]: l["duration_days"] for l in L if l["stage_code"] != "E01"}
    k = charge / sum(brut.values())
    jours = arrondir_somme({c: v * k for c, v in brut.items()}, int(round(charge)))
    jours["E01"] = e01
    for l in L:
        l["duration_days"] = jours[l["stage_code"]]
    return L


def generer(n_projets: int = 1200) -> pd.DataFrame:
    rng = np.random.default_rng(GRAINE)
    regions = np.resize(np.array(list(REGIONS)), n_projets)
    rng.shuffle(regions)
    projets = [tirer_projet(rng, f"SYN{i + 1:04d}", r) for i, r in enumerate(regions)]
    ids = np.array([p["project_id"] for p in projets])
    i_app, i_reste = next(GroupShuffleSplit(1, test_size=0.2, random_state=GRAINE).split(ids, groups=ids))
    i_val, i_test = next(GroupShuffleSplit(1, test_size=0.5, random_state=GRAINE).split(i_reste, groups=ids[i_reste]))
    split = {**{ids[i]: "train" for i in i_app}, **{ids[i_reste[j]]: "val" for j in i_val},
             **{ids[i_reste[j]]: "test" for j in i_test}}
    lignes = []
    for p in projets:
        for l in etapes(p, rng):
            if l["duration_days"] >= 1:
                l["duration_days"] = max(1, int(round(l["duration_days"] * (1 + rng.normal(0, BRUIT)))))
            else:
                l["duration_days"] = 0
            lignes.append({**p, **l, "provenance": "synthetique_calibre_mada", "donnee_synthetique": True, "split": split[p["project_id"]]})
    for p, cal, e01 in REELS:
        for l in projet_declare(p, cal, e01):
            lignes.append({**p, **l, "provenance": "chantier_declare_repartition_estimee", "donnee_synthetique": False, "split": "test"})
    df = pd.DataFrame(lignes)
    df["id"] = df["project_id"] + "-" + df["stage_code"]
    df["country"] = "Madagascar"
    for c in ("quantity_kg", "quantity_m", "quantity_m2", "quantity_m3"):
        df[c] = df[c].round(2)
    return df[COLONNES]


def main():
    df = generer()
    df.to_csv(ICI / "dataset_ml05_madagascar.csv", index=False)
    print(f"Écrit : {len(df)} lignes, {df.project_id.nunique()} projets")
    print(df.groupby(["donnee_synthetique", "split"]).project_id.nunique().rename("projets").to_string())
    ctl = {"mode_execution": int("mode_execution" in df.columns), "projets sans 14 étapes": int((df.groupby("project_id").size() != 14).sum()),
           "projet sur plusieurs splits": int((df.groupby("project_id").split.nunique() > 1).sum()),
           "E11 non nul en économique": int(((df.stage_code == "E11") & (df.standing == "economique") & (df.duration_days > 0)).sum()),
           "camion direct avec distance route > 0": int(((df.acces_chantier == "camion_direct") & (df.distance_route_carrossable_m > 0)).sum()),
           "régions": df.region.nunique()}
    print("Contrôles :", ctl)
    s = df[df.donnee_synthetique]
    t = s[s.stage_code != "E01"].groupby("project_id").agg(charge=("duration_days", "sum"), n=("num_floors", "first"), st=("standing", "first"))
    t["calendaire"] = t.charge * t.n.map(lambda n: chevauchement(n))
    print("Durée calendaire médiane des travaux (mois) par standing :", (t.groupby("st").calendaire.median() / 30).round(1).to_dict())


if __name__ == "__main__":
    main()
