"""Corrections de l'ancienne table `quantites.csv` et deux projets jamais extraits, relus dans les devis d'origine.

Règles de comptage, les mêmes pour tous les documents :
- béton : tous les m³ de béton de l'ouvrage, propreté, dallage et dalles pleines compris, clôture exclue ;
- acier et coffrage : fondations et superstructure ensemble (activités E03-T05 et E03-T06) ;
- toiture : couverture en tôle et terrasse étanchée ; carrelage : sol et mur ; enduit : ciment et plâtre ;
- peinture : couches de finition, sans badigeon ni enduit de peintre ; points électriques : prises et points lumineux, sans les interrupteurs ;
- sanitaires : tous les appareils posés, sans les accessoires.
`quantites.csv` reste inchangé : les corrections sont appliquées par preparer_mada.py.
"""

import pandas as pd

from commun import DONNEES

CORRECTIONS = [
    ("MG-FID", "E02-T03", [7.854, 80], "béton des fondations oublié"),
    ("MG-FID", "E03-T03", [103, 82.85], "béton de la superstructure oublié (seule la terrasse était comptée)"),
    ("MG-FID", "E03-T04", [1200], "maçonnerie oubliée"),
    ("MG-FID", "E03-T06", [244.8, 1450, 579.97], "seul le coffrage de la terrasse était compté"),
    ("MG-RBJ", "E02-T03", [16.10, 66.98, 113.60], "béton ordinaire à 300 kg/m³ oublié"),
    ("MG-RBJ", "E03-T03", [46.22, 739.76], "béton à 300 kg/m³ oublié"),
    ("MG-RBJ", "E03-T04", [1911.43, 607.43], "maçonnerie oubliée"),
    ("MG-RBJ", "E03-T06", [302.46, 4032.71, 234.96], "coffrage métallique oublié"),
    ("MG-RBJ", "E04-T09", [5038.92, 5156], "enduit de plâtre oublié"),
    ("MG-ANR", "E02-T03", [6.5, 12.5, 95], "béton de superstructure compté en fondation"),
    ("MG-ANR", "E03-T03", [9.5, 450], "béton à 250 kg/m³ rattaché à la superstructure"),
    ("MG-ANR", "E03-T12", [195, 65], "terrasse étanchée oubliée"),
    ("MG-ANR", "E05-T08", [2003, 147], "peinture oubliée"),
    # Le devis note 95,39 m³ pour une dalle de 12 cm, soit 795 m² dans une maison de 299 m² aux chambres et séjours sur solives : ce sont des m².
    ("MG-ANK", "E03-T03", [65.30, 95.39 * 0.12], "dalles pleines de 12 cm oubliées ; 95,39 est une surface en m²"),
    ("MG-ANK", "E05-T08", [960.34, 513.40, 376.56, 235], "peinture à l’huile satinée oubliée"),
    ("MG-ANK", "E04-T10", [20, 17, 29], "points lumineux oubliés"),
    ("MG-AMB", "E02-T02", [8.6, 31.2], "fouilles sous maçonnerie oubliées"),
    ("MG-AMB", "E02-T03", [4.2, 13.6], "béton ordinaire oublié"),
    ("MG-AMB", "E04-T09", [729], "enduit oublié"),
    ("MG-VTP", "E03-T04", [57.96], "maçonnerie oubliée"),
    ("MG-MJ-FTD", "E03-T12", [239.6], "terrasse étanchée"),
    ("MG-MJ-AMBV", "E04-T10", [53, 9, 9, 68, 1], "hublots, appliques et prises"),
    ("MG-MJ-BTK", "E04-T10", [17, 3, 4, 24, 1], "hublots, appliques et prises"),
    ("MG-AMR", "E04-T10", [25, 16, 8], "les 26 interrupteurs étaient comptés"),
    ("MG-IVA", "E04-T10", [20, 8, 80], "points électriques jamais extraits"),
    *[(p, "E02-T05", v, "acier des fondations jamais extrait") for p, v in {
        "MG-AMB": [586.4], "MG-ANK": [1308.75], "MG-ANR": [4000], "MG-FID": [5268.04], "MG-RBJ": [4688.62], "MG-IVA": [662.5], "MG-AMT": [4304]}.items()],
    *[(p, "E05-T16", v, "tous les appareils : WC, lavabos, lave-mains, vasques, éviers, douches, baignoires, bidets") for p, v in {
        "MG-AMB": [4, 4, 3], "MG-ANK": [3, 3, 1, 3, 1, 2, 2], "MG-ANR": [9, 2, 9, 3, 5, 2], "MG-FID": [16, 16, 16, 8, 8], "MG-RBJ": [17, 16, 24, 6],
        "MG-IVA": [4, 4, 4], "MG-AMT": [10, 2], "MG-MJ-AMBV": [5, 1, 4, 1], "MG-MJ-BTK": [2, 1, 2, 1], "MG-MJ-FTD": [5, 1, 4, 1, 1], "MG-MJ-BEL": [2, 2, 1, 1]}.items()],
    *[(p, "E04-T10", v, "hublots, appliques et prises jamais extraits") for p, v in {
        "MG-MJ-FTD": [53, 9, 6, 3, 68, 2], "MG-MJ-BEL": [19, 3, 4, 24, 1], "MG-MJ-BTKG": [2, 2, 3]}.items()],
    *[("MG-AMT", a, v, "projet jamais extrait") for a, v in {
        "E02-T02": [110], "E02-T03": [5, 24, 30], "E03-T03": [269], "E03-T04": [264, 1089], "E03-T05": [4304, 24178], "E03-T06": [478, 4298],
        "E03-T12": [92, 135], "E04-T09": [4159], "E04-T10": [26, 15, 63], "E05-T07": [214, 865], "E05-T08": [1030, 2205, 421]}.items()],
    *[("MG-IVA", a, v, "projet jamais extrait") for a, v in {
        "E02-T02": [26.5], "E02-T03": [13.25, 1.73], "E03-T03": [372.99], "E03-T04": [56.77, 835.45], "E03-T05": [662.5, 18649.5], "E03-T06": [66.25, 2864.95],
        "E04-T09": [1011.88], "E05-T07": [480, 64], "E05-T08": [771.88, 771.88]}.items()],
]

# Emprises au sol écrites dans les mémoires. Les autres restent vides : elles ne sont pas déduites de la surface.
EMPRISES = {"MG-ANK": 117.30, "MG-ANR": 280.88, "MG-AMT": 207.36, "MG-FID": 336.28, "MG-IVA": 185.4}

# Champs connus de l'ingénieur dès le plan, comptés dans les devis : (WC, portes). Portes : toutes, intérieures et extérieures, sans les portails.
# MG-AMT donne ses portes en m² : 30,24 ÷ 1,68 + 39,69 ÷ 1,89 + 2,31 ÷ 2,31 + 30,24 ÷ 3,36 = 49. MG-MJ-BTKG a ses WC dans un bloc séparé.
WC_PORTES = {"MG-AMB": (4, 24), "MG-ANK": (3, 25), "MG-ANR": (9, 34), "MG-AMT": (10, 49), "MG-IVA": (4, 44), "MG-FID": (16, 76), "MG-RBJ": (17, 83), "MG-AMR": (3, 16),
             "MG-MJ-AMBV": (5, 35), "MG-MJ-BTK": (2, 17), "MG-MJ-BTKG": (None, 7), "MG-MJ-FTD": (5, 34), "MG-MJ-BEL": (2, 17)}


def main() -> None:
    projets = pd.read_csv(DONNEES / "complet" / "reel_projets.csv").set_index("project_id")
    for p, emprise in EMPRISES.items():
        projets.loc[p, "emprise_sol_m2"] = emprise
    for p, (wc, portes) in WC_PORTES.items():
        projets.loc[p, ["nombre_wc", "nombre_portes"]] = wc, portes
    projets.reset_index().to_csv(DONNEES / "complet" / "reel_projets.csv", index=False)
    ancien = pd.concat([pd.read_csv(DONNEES / "ml07_task_quantity" / f"{n}.csv") for n in ("quantites", "reel_quantites")])
    ancien = ancien[ancien.reel].drop_duplicates(["project_id", "activity_id"]).set_index(["project_id", "activity_id"]).work_quantity
    d = pd.DataFrame([{"project_id": p, "activity_id": a, "work_quantity": round(sum(v), 3), "ancienne_valeur": ancien.get((p, a)), "detail": " + ".join(f"{x:g}" for x in v),
                       "surface_m2": projets.surface_m2[p], "num_floors": projets.num_floors[p], "motif": m, "source": projets.source[p], "url": projets.url[p]}
                      for p, a, v, m in CORRECTIONS])
    d.to_csv(DONNEES / "ml07_task_quantity" / "corrections_devis.csv", index=False)
    print(f"{len(d)} valeurs : {d.ancienne_valeur.notna().sum()} corrigées, {d.ancienne_valeur.isna().sum()} ajoutées")


if __name__ == "__main__":
    main()
