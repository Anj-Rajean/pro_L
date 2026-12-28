"""ML04, durée d'une étape : projets générés en plus (augmenter_ml04.py) et réglage du boosting.

Les cibles viennent toutes d'un calcul de planning. Une seule maison malgache a des durées d'étape mesurées (MG-DIEGO),
sans les quantités que le modèle demande en entrée. Aucun test réel n'est possible : le modèle de départ reste en place, le candidat est seulement mesuré sur ce calcul.
"""

import numpy as np
import pandas as pd
from sklearn.base import clone

from commun import DONNEES, charger_depart, enregistrer

DOSSIER = "ml04_stage_duration"
REGLAGES = [
    {},
    {"max_iter": 1500, "max_leaf_nodes": 31, "learning_rate": 0.05},
    {"max_iter": 1500, "max_leaf_nodes": 63, "learning_rate": 0.05, "min_samples_leaf": 10},
    {"max_iter": 1500, "max_leaf_nodes": 15, "learning_rate": 0.08, "l2_regularization": 1.0},
    {"max_iter": 1500, "max_leaf_nodes": 63, "learning_rate": 0.05, "loss": "absolute_error"},
]


def main() -> None:
    lire = lambda nom: pd.read_csv(DONNEES / DOSSIER / f"{nom}.csv")
    depart = charger_depart(DOSSIER, f"{DOSSIER}.joblib")
    entrees = depart["entrees_numeriques"] + depart["entrees_categorielles"]
    train, validation, test, ajout = (lire(n) for n in ("train", "validation", "test", "augmentation"))

    def apprendre(d: pd.DataFrame, reglage: dict):
        m = clone(depart["modele"]).set_params(**{f"regressor__m__{k}": v for k, v in reglage.items()})
        return m.fit(d[entrees], d.duration_days)

    def erreur(m, d: pd.DataFrame) -> dict[str, float]:
        p = m.predict(d[entrees])
        e = pd.Series(np.abs(p / d.duration_days - 1) * 100)
        reel = ~d.donnee_synthetique.astype(bool)
        return {"mape_pct": float(e.mean()), "mape_devis_reels_pct": float(e[reel].mean()), "mape_generes_pct": float(e[~reel].mean()),
                "mae_jours": float(np.mean(np.abs(p - d.duration_days)))}

    essais = {}
    for nom, donnees in (("origine", train), ("augmentées", pd.concat([train, ajout], ignore_index=True))):
        for i, reglage in enumerate(REGLAGES):
            essais[(nom, i)] = erreur(apprendre(donnees, reglage), validation)["mape_pct"]
    nom, i = min(essais, key=essais.get)
    final = pd.concat([train, validation] + ([ajout] if nom == "augmentées" else []), ignore_index=True)
    modele = apprendre(final, REGLAGES[i])
    avant, apres = erreur(depart["modele"], test), erreur(modele, test)
    mesures = {"test_reel": None, "calcul_avant": avant, "calcul_candidat": apres, "donnees": nom, "lignes_entrainement": len(final), "reglage": REGLAGES[i],
               "essais_validation_mape_pct": {f"{a} | réglage {b}": v for (a, b), v in essais.items()},
               "limite": "durées calculées par un planning type, jamais mesurées sur un chantier"}
    enregistrer(DOSSIER, f"{DOSSIER}.joblib", {**depart, "modele": modele}, mesures, False)


if __name__ == "__main__":
    main()
