"""ML06, matériaux par unité d'ouvrage : barème recalé sur les sous-détails malgaches."""

import re

import numpy as np
import pandas as pd
from commun import (
    CATEGORIELLES,
    DONNEES,
    NUMERIQUES,
    charger_depart,
    enregistrer,
    foret,
    malgaches,
    meilleur,
    recaler,
    reel_seul,
    resume,
    valider,
)

DOSSIER = "ml06_task_materials"
BETON_ARME, PROPRETE = "béton armé M25", "béton 1:4:8"
MIXTE = "béton 1:4:8 + béton armé M25"
CIBLES = {("ciment", "kg"): ("ciment_kg", 1), ("sable", "m3"): ("sable_m3", 1), ("gravillon", "m3"): ("gravier_m3", 1),
          ("acier", "kg"): ("acier_kg", 1), ("brique", "u"): ("briques_u", 1), ("eau", "l"): ("eau_L", 1), ("eau", "m3"): ("eau_L", 1000)}


def type_materiau(tache: str, designation: str) -> str | None:
    """Type du modèle correspondant à l'ouvrage malgache ; None si aucun ne correspond (parpaing, brique de 10 cm…)."""
    if tache == "T03":
        dosage = int(re.search(r"(\d+) kg/m³", designation).group(1))
        return BETON_ARME if dosage >= 300 else PROPRETE if dosage <= 200 else None
    if tache == "T04":
        return "brique" if "brique" in designation and "10 cm" not in designation else None
    return {"T05": "acier Fe 500", "T07": "grès cérame", "T09": "mortier 1:6"}.get(tache)


def reels(bareme: pd.DataFrame) -> pd.DataFrame:
    r = pd.read_csv(DONNEES / DOSSIER / "reel_materiaux_par_unite.csv")
    # Moins de 1 kg d'acier acheté par kg posé est impossible : erreur du sous-détail.
    r = r[~((r.task_code == "T05") & (r.material == "acier") & (r.quantite_par_unite < 1))]
    sortie = []
    for x in r.itertuples():
        type_, cible = type_materiau(x.task_code, x.designation), CIBLES.get((x.material, x.unit))
        if type_ is None or cible is None or not x.quantite_par_unite > 0:
            continue
        depart = bareme.loc[(x.task_code, type_), cible[0]]
        if depart > 0:
            sortie.append((x.project_id, x.task_code, type_, cible[0], np.log(depart), np.log(x.quantite_par_unite * cible[1])))
    d = pd.DataFrame(sortie, columns=["project_id", "tache", "type", "cible", "log_bareme", "log_reel"])
    d = d.groupby(["project_id", "tache", "type", "cible"], as_index=False).mean()
    return d.assign(cle=d.tache + " | " + d.type + " | " + d.cible)


def main() -> None:
    train = malgaches(pd.read_csv(DONNEES / DOSSIER / "train.csv"))
    depart = charger_depart(DOSSIER, f"{DOSSIER}.joblib")
    cibles = depart["cibles"]
    unitaires = train[cibles].fillna(0.0).div(train.work_quantity, axis=0)
    bareme = unitaires.groupby([train.task_type, train.material_type]).median()
    lignes = reels(bareme)
    mesures = valider(lignes)
    origine = pd.read_csv(DONNEES / DOSSIER / "train.csv")  # barème de l'application, projets indiens compris
    d = reels(origine[cibles].fillna(0.0).div(origine.work_quantity, axis=0).groupby([origine.task_type, origine.material_type]).median())
    mesures["avant"] = resume(d.log_bareme - d.log_reel)
    facteurs = {}
    retenues = lignes[lignes.cle.isin(mesures["cles_recalees"])]
    for (tache, type_, cible), g in retenues.groupby(["tache", "type", "cible"]):
        f = float(np.exp(recaler(g.log_bareme.iloc[0], g.log_reel, mesures["estimateur"]) - g.log_bareme.iloc[0]))
        facteurs[f"{tache} | {type_} | {cible}"] = f
        types = [type_] + ([MIXTE] if type_ == BETON_ARME else []) + (["granit", "granit + grès cérame"] if tache == "T07" else [])
        unitaires.loc[(train.task_type == tache) & train.material_type.isin(types), cible] *= f
    modeles = dict(depart["modeles"])
    for cible in sorted(set(retenues.cible)):  # les autres matériaux gardent leur modèle de départ
        modeles[cible] = foret().fit(train[NUMERIQUES + CATEGORIELLES], unitaires[cible])
    artefact = {**depart, "modeles": modeles,
                "avertissement": "Barème APSR 2021 recalé sur des sous-détails de prix malgaches (études, pas des chantiers mesurés)."}
    mesures["essai_reel_seul"] = reel_seul(lignes)
    mesures["facteurs_appliques"] = facteurs
    mesures["materiaux_inchanges"] = sorted(set(cibles) - set(retenues.cible))
    enregistrer(DOSSIER, f"{DOSSIER}.joblib", artefact, mesures, meilleur(mesures))


if __name__ == "__main__":
    main()
