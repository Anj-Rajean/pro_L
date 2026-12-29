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
MORTIER = ("ciment_kg", "sable_m3")  # mêmes joints pour la brique et le bloc : un seul facteur pour tous les murs
CIBLES = {("ciment", "kg"): ("ciment_kg", 1), ("sable", "m3"): ("sable_m3", 1), ("gravillon", "m3"): ("gravier_m3", 1),
          ("acier", "kg"): ("acier_kg", 1), ("brique", "u"): ("briques_u", 1), ("eau", "l"): ("eau_L", 1), ("eau", "m3"): ("eau_L", 1000)}


def type_materiau(tache: str, designation: str) -> str | None:
    """Type du modèle correspondant à l'ouvrage malgache ; None si aucun ne correspond (chape, cloison de 10 cm…)."""
    if tache == "T03":
        if designation.startswith("chape"):
            return None
        dosage = int(re.search(r"(\d+) kg/m³", designation).group(1))
        return BETON_ARME if dosage >= 300 else PROPRETE if dosage <= 200 else None
    if tache == "T04":
        if "10 cm" in designation or "10x20" in designation:
            return None
        return "brique" if "brique" in designation else "bloc AAC"  # parpaing : le bloc du barème, pour le mortier seulement
    return {"T05": "acier Fe 500", "T07": "grès cérame", "T09": "mortier 1:6"}.get(tache)


def enduits_impossibles(r: pd.DataFrame) -> set[str]:
    """Sous-détails dont le sable (en m³ par m²) remplit moins que l'épaisseur d'enduit annoncée."""
    epaisseur = r.designation.str.extract(r"^enduit (\d+(?:,\d+)?) cm")[0].str.replace(",", ".").astype(float) / 100
    return set(r.sous_detail_id[(r.material == "sable") & (r.quantite_par_unite < epaisseur)])


def reels(bareme: pd.DataFrame) -> pd.DataFrame:
    """Rapport (log) entre chaque quantité relevée et le barème, qui vaut donc 0."""
    r = pd.read_csv(DONNEES / DOSSIER / "reel_materiaux_par_unite.csv")
    # Moins de 1 kg d'acier acheté par kg posé est impossible : erreur du sous-détail.
    r = r[~((r.task_code == "T05") & (r.material == "acier") & (r.quantite_par_unite < 1))]
    r = r[~r.sous_detail_id.isin(enduits_impossibles(r))]
    sortie = []
    for x in r.itertuples():
        type_, cible = type_materiau(x.task_code, x.designation), CIBLES.get((x.material, x.unit))
        if type_ is None or cible is None or not x.quantite_par_unite > 0:
            continue
        depart = bareme.loc[(x.task_code, type_), cible[0]]
        if depart > 0:
            sortie.append((x.project_id, x.task_code, type_, cible[0], 0.0, np.log(x.quantite_par_unite * cible[1] / depart)))
    d = pd.DataFrame(sortie, columns=["project_id", "tache", "type", "cible", "log_bareme", "log_reel"])
    d = d.groupby(["project_id", "tache", "type", "cible"], as_index=False).mean()
    murs = (d.tache == "T04") & d.cible.isin(MORTIER)
    return d.assign(cle=d.tache + " | " + d.type.mask(murs, "mortier des murs") + " | " + d.cible)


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
    for cle, g in retenues.groupby("cle"):
        facteurs[cle] = f = float(np.exp(recaler(0.0, g.log_reel, mesures["estimateur"])))
        tache, type_, cible = cle.split(" | ")
        concernees = train.task_type == tache
        if tache == "T03":  # la même tâche mêle deux bétons
            concernees &= train.material_type.isin([type_, MIXTE] if type_ == BETON_ARME else [type_])
        if tache == "T09":  # le barème mêle deux épaisseurs selon les projets : la valeur évaluée est la médiane
            unitaires.loc[concernees, cible] = bareme.loc[(tache, type_), cible]
        unitaires.loc[concernees, cible] *= f
    modeles = dict(depart["modeles"])
    for cible in sorted(set(retenues.cible)):  # les autres matériaux gardent leur modèle de départ
        modeles[cible] = foret().fit(train[NUMERIQUES + CATEGORIELLES], unitaires[cible])
    artefact = {**depart, "modeles": modeles,
                "avertissement": "Barème APSR 2021 recalé sur des sous-détails de prix malgaches (études, pas des chantiers mesurés)."}
    mesures["essai_reel_seul"] = reel_seul(lignes)
    retenu = meilleur(mesures)
    mesures["par_tache"] = {t: resume(e) for t, e in (mesures["ecarts_apres"] if retenu else d.log_bareme - d.log_reel).groupby(lignes.tache)}
    mesures["facteurs_appliques"] = facteurs
    mesures["materiaux_inchanges"] = sorted(set(cibles) - set(retenues.cible))
    enregistrer(DOSSIER, f"{DOSSIER}.joblib", artefact, mesures, retenu)


if __name__ == "__main__":
    main()
