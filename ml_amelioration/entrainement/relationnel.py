"""Modèle relationnel : coûts par poste, durées d'étape, matériaux par étape. Données régénérées avec les prix réels."""

import contextlib
import importlib.util
import io
import json
import shutil
import tempfile
from pathlib import Path

import joblib
import numpy as np
import pandas as pd
from commun import DONNEES, GENERATEURS, chemin_depart, enregistrer, facteur_ipc, resume
from prix_reels import prix, projets_reels

DOSSIER, FICHIER = "relationnel", "modeles_mada.joblib"
CODES = {"MAT_CIM": "ciment", "MAT_FER": "fer", "MAT_BRI": "brique", "MAT_PAR": "parpaing", "MAT_SAB": "sable", "MAT_GRA": "gravier"}


def module(dossier: Path, nom: str):
    spec = importlib.util.spec_from_file_location(nom, dossier / f"{nom}.py")
    m = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(m)
    return m


def entrainer(nouveaux: dict[str, float] | None) -> tuple[dict, dict]:
    """Génère les tables puis entraîne, dans un dossier temporaire. Sans nouveaux prix : reproduit le départ."""
    with tempfile.TemporaryDirectory() as t:
        d = Path(t)
        for f in GENERATEURS.glob("*.py"):
            shutil.copy(f, d)
        shutil.copy(DONNEES / DOSSIER / "projets_evaluation_fournis.csv", d)
        g = module(d, "generate_tables")
        if nouveaux:
            g.C.PU.update(nouveaux)
            for code, cle in CODES.items():
                nom, unite, _, quantite = g.MATERIAUX[code]
                g.MATERIAUX[code] = (nom, unite, nouveaux[cle], quantite)
        with contextlib.redirect_stdout(io.StringIO()):
            g.main()
            module(d, "train_models").main()
        return joblib.load(d / "modele" / FICHIER), json.loads((d / "modele" / "metriques.json").read_text())


def cout_m2(artefact: dict) -> np.ndarray:
    r = projets_reels()
    x = pd.DataFrame({"surface_m2": r.surface_m2, "num_floors": r.num_floors.astype(int), "start_year": 2025, "start_month": 6,
                      "distance_route_carrossable_m": 0, "distance_depot_materiaux_km": 20, "zone_cyclonique": 0, "saison_pluies": 0,
                      "region": r.region.str.replace("[' ]", "_", regex=True), "standing": "standard", "nature_sol": "laterite_ferme",
                      "acces_chantier": "camion_direct", "installation_solaire": "aucune", "autonomie_eau": "cuve_surpresseur"})
    for c in artefact["PROJET_CAT"]:
        x[c] = pd.Categorical(x[c], categories=artefact["categories"][c])
    x = x[artefact["PROJET_NUM"] + ["saison_pluies"] + artefact["PROJET_CAT"]]
    return sum(np.exp(artefact["models_cout"][c].predict(x)) for c in artefact["COUTS"])


def main() -> None:
    r = projets_reels()
    reel = (r.cout_mga / r.surface_m2 * [facteur_ipc(int(a), 2025) for a in r.annee]).to_numpy()
    depart = joblib.load(chemin_depart(DOSSIER, FICHIER))
    _, controle = entrainer(None)
    nouveau, mesures_apres = entrainer(prix())
    avant, apres = resume(np.log(cout_m2(depart) / reel)), resume(np.log(cout_m2(nouveau) / reel))
    mesures = {"projets_reels": len(r), "avant": avant, "apres": apres,
               "controle_et_test_synthetique": {"avant": json.loads(chemin_depart(DOSSIER, "metriques.json").read_text()),
                                                "avant_reproduit": controle, "apres": mesures_apres}}
    enregistrer(DOSSIER, FICHIER, {**nouveau, "version": "mada_relationnel_v2_prix_reels"}, mesures, apres["mae_log"] < avant["mae_log"])


if __name__ == "__main__":
    main()
