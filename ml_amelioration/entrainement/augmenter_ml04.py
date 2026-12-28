"""Données supplémentaires pour ML04, écrites dans datasets/ml04_stage_duration/augmentation.csv.

Reprend le générateur de `ml/src` (lit MLdata/). Les projets donneurs viennent du seul jeu d'entraînement :
aucun projet de validation ou de test ne sert de modèle aux projets ajoutés. À lancer avec ml/.venv.
"""

import dataclasses
import sys
from pathlib import Path

import pandas as pd

RACINE = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(RACINE / "ml" / "src"))
from build_datasets import build_model_tables, correct, load_boq  # noqa: E402
from features.catalog import map_items  # noqa: E402
from features.derive import derive_stages, derive_tasks, task_materials  # noqa: E402
from features.mada import mada_items, mada_projects  # noqa: E402
from features.synthetic import attach_durations, calibrate_crew_scale, crew_scales, donor_pool, generate  # noqa: E402

DOSSIER = RACINE / "ml_amelioration" / "datasets" / "ml04_stage_duration"
INR_MGA = 49.5153


def main(n: int = 6000, graine: int = 11) -> None:
    train = pd.read_csv(DOSSIER / "train.csv")
    inde, lignes, _ = correct(*load_boq(RACINE / "MLdata"))
    donneurs = donor_pool(inde, lignes)
    permis = donneurs.projects[donneurs.projects.project_id.isin(set(train.project_id))]
    permis = permis.assign(weight=permis.weight / permis.weight.sum()).reset_index(drop=True)
    projets, metres = generate(n, dataclasses.replace(donneurs, projects=permis), seed=graine)
    nouveaux = {p: p.replace("SY-", "AU-") for p in projets.project_id}
    projets["project_id"], metres["project_id"] = projets.project_id.map(nouveaux), metres.project_id.map(nouveaux)
    equipe = calibrate_crew_scale(map_items(mada_items()), mada_projects())
    taches = derive_tasks(map_items(metres), projets, crew_scale=crew_scales(projets, equipe))
    projets = attach_durations(projets, taches, seed=graine)
    table = build_model_tables(projets, taches, derive_stages(taches), task_materials(taches), INR_MGA)["ML04"]
    table[train.columns].assign(split="train").to_csv(DOSSIER / "augmentation.csv", index=False)
    print(len(table), "lignes ;", permis.project_id.nunique(), "donneurs")


if __name__ == "__main__":
    main()
