"""ML02 v2, coût des matériaux au m² : coûts recalculés avec les prix unitaires réels.

Aucun coût de matériaux réel par projet n'existe pour juger le résultat : le modèle de départ reste en place.
"""

import numpy as np
import pandas as pd
from commun import DONNEES, GRAINE, charger_depart, enregistrer
from prix_reels import prix
from sklearn.base import clone
from sklearn.model_selection import train_test_split

DOSSIER, FICHIER = "ml02_v2_materiaux", "materiaux_lightgbm.joblib"
POSTES = {"ciment": ("pu_ciment_sac_50kg", "qte_ciment_sacs_m2"), "fer": ("pu_fer_beton_kg", "qte_fer_kg_m2"),
          "brique": ("pu_brique_unite", "qte_briques_m2"), "parpaing": ("pu_parpaing_unite", "qte_parpaings_m2"),
          "sable": ("pu_sable_m3", "qte_sable_m3_m2"), "gravier": ("pu_gravier_m3", "qte_gravier_m3_m2")}
GROS, SECOND, TOTAL = "cout_gros_oeuvre_materiaux_m2_ar", "cout_second_oeuvre_materiaux_m2_ar", "cout_materiaux_m2_ar"


def main() -> None:
    d = pd.read_csv(DONNEES / DOSSIER / "dataset_materiaux_madagascar.csv")
    depart = charger_depart(DOSSIER, FICHIER)
    reference = d[(d.annee == 2026) & (d.region == "Analamanga")]
    direct = sum(d[pu] * d[q] for pu, q in POSTES.values()) + d.pu_moellon_m3 * d.qte_moellon_m3_m2
    facteurs = {nom: prix()[nom] / reference[pu].median() for nom, (pu, _) in POSTES.items()}
    corrige = sum(d[pu] * facteurs[nom] * d[q] for nom, (pu, q) in POSTES.items()) + d.pu_moellon_m3 * d.qte_moellon_m3_m2
    nouveau = d.assign(**{GROS: d[GROS] * corrige / direct})  # garde le bruit et les frais d'accès de chaque ligne
    nouveau[TOTAL] = nouveau[GROS] + nouveau[SECOND]

    numeriques, categorielles = depart["variables_numeriques"], depart["variables_categorielles"]
    x = d[numeriques + categorielles].copy()
    for c in categorielles:
        x[c] = pd.Categorical(x[c], categories=depart["categories"][c])
    train, test = train_test_split(np.arange(len(d)), test_size=0.2, random_state=GRAINE)
    scores = {}
    for cible in depart["cibles"]:
        modele = clone(depart["modeles"][cible]).fit(x.iloc[train], np.log(nouveau[cible].iloc[train]))
        scores[cible] = float(np.mean(np.abs(np.exp(modele.predict(x.iloc[test])) / nouveau[cible].iloc[test] - 1)) * 100)
    mesures = {"raison": "aucun coût de matériaux réel par projet pour vérifier un gain ; les mêmes prix n'améliorent pas le modèle « complet »",
               "facteurs_de_prix": facteurs, "hausse_mediane_du_cout_pct": float((nouveau[TOTAL] / d[TOTAL]).median() * 100 - 100),
               "test_synthetique_mape_pct": scores}
    enregistrer(DOSSIER, FICHIER, depart, mesures, False)


if __name__ == "__main__":
    main()
