"""ML05 avec un nouveau champ : le rendement journalier de l'équipe (quantité faite par jour).

Dans les sous-détails malgaches, `work_quantity` est ce rendement et `labour_hours` les heures de l'équipe sur la journée.
Variantes, chaque document étant prédit sans lui, sans aucun réglage :
- sans champ : médiane des heures par unité des autres documents ;
- avec rendement : médiane des heures d'équipe par jour des autres documents, divisée par le rendement saisi.
Si l'effectif est connu aussi, le résultat est un simple calcul (effectif × 8 h ÷ rendement) : ce n'est plus une prédiction.
"""

import json

import numpy as np
import pandas as pd

from commun import DONNEES, MODELES, resume


def main() -> None:
    d = pd.read_csv(DONNEES / "ml05_task_duration" / "mada_heures.csv")
    d = d[(d.work_quantity > 0) & (d.labour_hours > 0)].assign(unite=lambda x: np.log(x.heures_par_unite), jour=lambda x: np.log(x.labour_hours), rendement=lambda x: np.log(x.work_quantity))
    lignes = []
    for i, x in d.iterrows():
        autres = d[(d.task_code == x.task_code) & (d.document != x.document)]
        if autres.document.nunique() < 2:
            continue
        centre = lambda c: autres.groupby("document")[c].median().median()
        lignes.append({"document": x.document, "task_code": x.task_code, "reel": x.heures_par_unite, "sans_champ": centre("unite") - x.unite, "rendement": centre("jour") - x.rendement - x.unite})
    e = pd.DataFrame(lignes)
    dossier = MODELES / "ml05_task_duration"
    e.to_csv(dossier / "ecarts_champs.csv", index=False)
    m = {v: {**resume(e[v]), "part_sous_20_pct": float((np.abs(np.expm1(e[v])) < 0.2).mean() * 100)} for v in ("sans_champ", "rendement")}
    m["par_tache_rendement"] = {t: resume(g.rendement) for t, g in e.groupby("task_code")}
    m["heures_equipe_par_jour"] = {t: float(g.groupby("document").labour_hours.median().median()) for t, g in d.groupby("task_code")}
    (dossier / "metriques_champs.json").write_text(json.dumps(m, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    print(json.dumps(m, ensure_ascii=False))


if __name__ == "__main__":
    main()
