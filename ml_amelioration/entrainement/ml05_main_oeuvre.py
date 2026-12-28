"""ML05, heures de main-d'œuvre : barème de départ recalé sur les sous-détails malgaches."""

import numpy as np
import pandas as pd
from commun import (
    CATEGORIELLES,
    DONNEES,
    GRAINE,
    NUMERIQUES,
    enregistrer,
    foret,
    malgaches,
    meilleur,
    recaler,
    reel_seul,
    resume,
    valider,
)

DOSSIER = "ml05_task_duration"


def reels(bareme: pd.Series) -> pd.DataFrame:
    r = pd.read_csv(DONNEES / DOSSIER / "reel_main_oeuvre.csv")
    r = r[(r.heures_par_unite > 0) & r.task_code.isin(bareme.index)]
    r = r.assign(log_reel=np.log(r.heures_par_unite)).groupby(["project_id", "task_code"], as_index=False).log_reel.mean()
    return r.rename(columns={"task_code": "cle"}).assign(log_bareme=lambda d: d.cle.map(bareme))


def foret_augmentee(train: pd.DataFrame, lignes: pd.DataFrame, copies: int = 40) -> dict:
    """Essai : chaque relevé réel est copié avec une quantité et un bruit tirés au hasard, puis ajouté au barème.

    Chaque projet est prédit par une forêt entraînée sans lui ni ses copies.
    """
    alea = np.random.default_rng(GRAINE)
    colonnes = NUMERIQUES + CATEGORIELLES
    reference = train[train.task_type.isin(lignes.cle)].groupby("task_type").sample(copies, random_state=GRAINE, replace=True)
    modeles = reference.drop_duplicates("task_type").set_index("task_type")
    ecarts = []
    for projet in lignes.project_id.unique():
        x, y = [reference[colonnes]], [np.log(reference.labour_hours / reference.work_quantity)]
        for r in lignes[lignes.project_id != projet].itertuples():
            copie = pd.DataFrame([modeles.loc[r.cle]] * copies).assign(task_type=r.cle)
            q = np.exp(alea.uniform(np.log(0.5), np.log(500), copies))
            copie["work_quantity"] = q
            copie["work_area"] = np.where(copie.work_area.notna(), q, np.nan)
            copie["work_volume"] = np.where(copie.work_volume.notna(), q, np.nan)
            x.append(copie[colonnes])
            y.append(pd.Series(r.log_reel + alea.normal(0, 0.1, copies)))
        x = pd.concat(x, ignore_index=True)
        x[NUMERIQUES] = x[NUMERIQUES].astype(float)
        modele = foret().fit(x, np.exp(np.concatenate(y)))
        tenu = lignes[lignes.project_id == projet]
        cible = modeles.loc[tenu.cle].assign(task_type=tenu.cle.to_numpy())[colonnes]
        cible[NUMERIQUES] = cible[NUMERIQUES].astype(float)
        ecarts.append(np.log(modele.predict(cible)) - tenu.log_reel.to_numpy())
    return resume(np.concatenate(ecarts))


def main() -> None:
    train = malgaches(pd.read_csv(DONNEES / DOSSIER / "train.csv"))
    unitaire = train.labour_hours / train.work_quantity
    bareme = np.log(unitaire).groupby(train.task_type).median()
    lignes = reels(bareme)
    mesures = valider(lignes)
    origine = pd.read_csv(DONNEES / DOSSIER / "train.csv")  # barème de l'application, projets indiens compris
    depart = reels(np.log(origine.labour_hours / origine.work_quantity).groupby(origine.task_type).median())
    mesures["avant"] = resume(depart.log_bareme - depart.log_reel)
    facteurs = {t: float(np.exp(recaler(bareme[t], g.log_reel, mesures["estimateur"]) - bareme[t])) for t, g in lignes.groupby("cle") if t in mesures["cles_recalees"]}
    modele = foret().fit(train[NUMERIQUES + CATEGORIELLES], unitaire * train.task_type.map(facteurs).fillna(1.0))
    artefact = {
        "code": "ML05", "algorithme": "foret", "modele": modele,
        "entrees_numeriques": NUMERIQUES, "entrees_categorielles": CATEGORIELLES,
        "cible": "labour_hours", "cible_apprise": "labour_hours / work_quantity (log1p)",
        "avertissement": "Barème APSR 2021 recalé sur des sous-détails de prix malgaches (études, pas des chantiers mesurés).",
    }
    mesures["essai_foret_augmentee"] = foret_augmentee(train, lignes)
    mesures["essai_reel_seul"] = reel_seul(lignes)
    mesures["facteurs_appliques"] = facteurs
    mesures["taches_au_bareme_de_depart"] = sorted(set(train.task_type) - set(facteurs))
    enregistrer(DOSSIER, f"{DOSSIER}.joblib", artefact, mesures, meilleur(mesures))


if __name__ == "__main__":
    main()
