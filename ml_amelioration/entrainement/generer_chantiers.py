"""Écrit les chantiers malgaches synthétiques datés dont la quatrième voix de ML04 se sert.

Chaque ligne donne une étape : début, fin, surface, niveaux, quantités, effectif et délai du chantier. Les règles viennent
des relevés réels (`Chantiers.generer_dates`, dans `ml04_etapes.py`). Les lignes portent `donnee_synthetique = True` :
elles servent à apprendre, jamais à noter le modèle.
"""

from commun import DONNEES, GRAINE
from ml04_etapes import CHANTIERS_DATES, DOSSIER, Chantiers

SORTIE = DONNEES / DOSSIER / "synthetique_chantiers.csv"

if __name__ == "__main__":
    d = Chantiers().generer_dates(CHANTIERS_DATES, GRAINE)
    d.round({c: 1 for c in d.columns if c.startswith("quantity_") or c == "surface_m2"}).to_csv(SORTIE, index=False)
    print(f"{SORTIE.name} : {d.project_id.nunique()} chantiers, {len(d)} étapes")
