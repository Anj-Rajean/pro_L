"""Écart minimal atteignable par un coefficient par grandeur, avec les champs actuels de chaque modèle.

Le coefficient est la médiane des documents, document jugé COMPRIS : ce n'est pas un score mais une estimation optimiste.
Si elle dépasse 20 %, réentraîner ou recaler sur ces champs ne suffit pas : il faut d'autres champs ou d'autres mesures.
"""

import json

import numpy as np
import pandas as pd

import complet
from commun import DONNEES, MODELES, resume
from ml07_champs import FIXES, SURFACE_MAX


def borne(d: pd.DataFrame, cle: str, log: str) -> dict:
    e = (d[log] - d.groupby(cle)[log].transform("median")).abs()
    return {**resume(e), "part_sous_20_pct": float((np.expm1(e) < 0.2).mean() * 100)}


def main() -> None:
    depart, sortie = complet.charger_depart(complet.DOSSIER, complet.FICHIER), {}
    for code, cle in (("ML01", "model_prix"), ("ML02", "model_duree"), ("ML03", "model_materiaux")):
        e = complet.ecarts_malgaches(depart[cle], cle, complet.tables()[cle], depart)
        sortie[code] = borne(e, "cle", "log_reel")
    h = pd.read_csv(DONNEES / "ml05_task_duration" / "mada_heures.csv")
    h = h.assign(unite=np.log(h.heures_par_unite), jour=np.log(h.labour_hours))
    h = h[h.groupby("task_code").document.transform("nunique") >= 3]
    sortie["ML05"], sortie["ML05 + rendement"] = borne(h, "task_code", "unite"), borne(h, "task_code", "jour")
    q = pd.read_csv(DONNEES / "ml07_task_quantity" / "mada_quantites.csv")
    q = q[q.surface_m2 <= SURFACE_MAX]
    w = q.pivot_table(index="project_id", columns="activity_id", values="work_quantity")
    geo = q.drop_duplicates("project_id").set_index("project_id")
    w["surface"], w["surface/niveaux"] = geo.surface_m2, geo.surface_m2 / geo.num_floors
    w["beton_total"] = w["E02-T03"] + w["E03-T03"]
    for nom, champs in (("ML07", {}), ("ML07 + niveaux et tâches liées", FIXES)):
        l = q.assign(log=[np.log(x.work_quantity / w.at[x.project_id, champs.get(x.activity_id, "surface")]) for x in q.itertuples()]).dropna(subset=["log"])
        sortie[nom] = borne(l[l.groupby("activity_id").project_id.transform("nunique") >= 3], "activity_id", "log")
    (MODELES / "plafonds.json").write_text(json.dumps(sortie, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    for k, v in sortie.items():
        print(f"{k:32} écart médian {v['ecart_median_pct']:5.1f} %  | sous 20 % : {v['part_sous_20_pct']:3.0f} %  | n = {v['n']}")


if __name__ == "__main__":
    main()
