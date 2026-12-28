"""ML07 avec de nouveaux champs : niveaux et quantités déjà saisies dans les tâches liées.

Quatre variantes jugées sur les mêmes devis réels, chaque document (programme entier) étant écarté :
- A : surface seule, comme l'application ;
- B : surface et nombre de niveaux ;
- C : surface, niveaux et quantité d'une tâche liée (acier par m³ de béton, enduit par m² de mur…).
Pour A, B et C, le diviseur et l'estimateur sont choisis sans le document jugé.
- D : diviseur fixé par la logique du métier (FIXES), médiane des documents, aucun choix fait sur les scores.
  Limite : ces diviseurs ont été écrits après une première lecture des ratios, D est donc un peu optimiste.
Le résultat est écrit à part (ml07_champs.joblib) : l'application actuelle n'envoie pas ces champs.
"""

import json

import joblib
import numpy as np
import pandas as pd

from commun import DONNEES, MODELES, charger_depart, resume

DOSSIER = "ml07_task_quantity"
SURFACE_MAX = 3000  # limite du formulaire de l'application
GEOMETRIE = {"A": ["surface"], "B": ["surface", "surface/√niveaux", "surface/niveaux"], "C": ["surface", "surface/√niveaux", "surface/niveaux"]}
# Tâches dont la quantité détermine physiquement l'autre.
LIEES = {"E02-T01": ["E02-T02"], "E03-T03": ["E03-T04"], "E03-T05": ["E03-T03", "beton_total"], "E03-T06": ["E03-T03", "beton_total"],
         "E04-T09": ["E03-T04"], "E05-T08": ["E04-T09", "E03-T04"]}
# La toiture et les fondations suivent l'emprise, l'acier et le coffrage le béton, l'enduit les murs, la peinture l'enduit.
FIXES = {"E02-T01": "E02-T02", "E02-T02": "surface/niveaux", "E02-T03": "surface/niveaux", "E03-T05": "beton_total", "E03-T06": "beton_total",
         "E03-T12": "surface/niveaux", "E04-T09": "E03-T04", "E05-T08": "E04-T09"}
MINIMUM = 3


def table() -> tuple[pd.DataFrame, pd.Series]:
    d = pd.read_csv(DONNEES / DOSSIER / "mada_quantites.csv")
    d = d[d.surface_m2 <= SURFACE_MAX]
    # MG-WCS est rebâti sur des fondations existantes.
    d = d[~((d.project_id == "MG-WCS") & d.activity_id.str.startswith("E02"))]
    w = d.pivot(index="project_id", columns="activity_id", values="work_quantity")
    f = d.groupby("project_id")[["document", "surface_m2", "num_floors"]].first()
    w["surface"], w["surface/√niveaux"], w["surface/niveaux"] = f.surface_m2, f.surface_m2 / np.sqrt(f.num_floors), f.surface_m2 / f.num_floors
    w["beton_total"] = w["E02-T03"] + w["E03-T03"]
    return w, f.document


def centre(z: pd.Series, documents: pd.Series, estimateur: str) -> float:
    """Chaque document compte une fois, quel que soit son nombre de bâtiments."""
    par_document = z.groupby(documents.reindex(z.index)).median()
    return float(par_document.mean() if estimateur == "moyenne" else par_document.median())


def ecarts(w: pd.DataFrame, documents: pd.Series, activite: str, diviseur: str, estimateur: str) -> pd.Series:
    z = np.log(w[activite] / w[diviseur]).dropna()
    doc = documents.reindex(z.index)
    sortie = {i: centre(z[doc != doc[i]], documents, estimateur) - z[i] for i in z.index if doc[doc != doc[i]].nunique() >= MINIMUM - 1}
    return pd.Series(sortie, dtype=float)


def choix(w: pd.DataFrame, documents: pd.Series, activite: str, variante: str) -> tuple[str, str]:
    if variante == "D":
        return FIXES.get(activite, "surface"), "médiane"
    diviseurs = GEOMETRIE[variante] + (LIEES.get(activite, []) if variante == "C" else [])
    # Un diviseur ne concourt que s'il est connu pour au moins les deux tiers des bâtiments.
    n = w[activite].notna().sum()
    diviseurs = [x for x in diviseurs if (w[activite].notna() & w[x].notna()).sum() >= 2 * n / 3]
    score = {(x, e): ecarts(w, documents, activite, x, e).abs().mean() for x in diviseurs for e in ("moyenne", "médiane")}
    score = {k: v for k, v in score.items() if np.isfinite(v)}
    return min(score, key=score.get) if score else ("surface", "médiane")


def predire(w: pd.DataFrame, documents: pd.Series, activite: str, i: str, variante: str) -> tuple[float, str]:
    """Écart (log) du bâtiment i, prédit sans son document ; repli sur la géométrie si la quantité liée manque."""
    autres = documents != documents[i]
    wa = w[autres]
    if documents[wa.index[wa[activite].notna()]].nunique() < MINIMUM - 1:
        return np.nan, ""
    x, e = choix(wa, documents, activite, variante)
    if pd.isna(w.at[i, x]):
        x, e = choix(wa, documents, activite, "B" if variante == "C" else "A")
    z = np.log(wa[activite] / wa[x]).dropna()
    return centre(z, documents, e) + np.log(w.at[i, x]) - np.log(w.at[i, activite]), x


def depart_sans(document_ids: list[str]) -> dict[str, float]:
    """Calcul de l'application refait sans le document jugé (moyenne des log, projets générés comptés pour k)."""
    q = pd.read_csv(DONNEES / DOSSIER / "quantites.csv")
    q = q[~q.project_id.isin(document_ids)]
    k = float(charger_depart(DOSSIER, f"{DOSSIER}.joblib")["algorithme"].removeprefix("ratio_k"))
    sortie = {}
    for a, g in q.groupby("activity_id"):
        reel, genere = g.log_ratio[g.reel], g.log_ratio[~g.reel]
        poids = k if len(genere) else 0
        if len(reel) + poids:
            sortie[a] = (reel.sum() + (poids * genere.mean() if poids else 0)) / (len(reel) + poids)
    return sortie


def evaluer() -> pd.DataFrame:
    w, documents = table()
    activites = [c for c in w.columns if c.startswith("E0") and documents[w.index[w[c].notna()]].nunique() >= MINIMUM]
    lignes = []
    for i in w.index:
        ancien = depart_sans(list(documents.index[documents == documents[i]]))
        for a in activites:
            if pd.isna(w.at[i, a]) or a not in ancien:
                continue
            l = {"project_id": i, "document": documents[i], "activity_id": a, "reel": w.at[i, a], "maison": w.at[i, "surface"] <= 500,
                 "app": ancien[a] + np.log(w.at[i, "surface"]) - np.log(w.at[i, a])}
            for v in "ABCD":
                l[v], l[f"champ_{v}"] = predire(w, documents, a, i, v)
            lignes.append(l)
    return pd.DataFrame(lignes).dropna(subset=["app", "A", "B", "C", "D"])


def main() -> None:
    e = evaluer()
    sortie = MODELES / DOSSIER
    sortie.mkdir(parents=True, exist_ok=True)
    e.to_csv(sortie / "ecarts_champs.csv", index=False)
    mesures = {"documents": int(e.document.nunique()), "batiments": int(e.project_id.nunique())}
    for nom, d in (("tous", e), ("maisons (500 m² au plus)", e[e.maison])):
        mesures[nom] = {v: {**resume(d[v]), "part_sous_20_pct": float((np.abs(np.expm1(d[v])) < 0.20).mean() * 100)} for v in ("app", "A", "B", "C", "D")}
    mesures["par_activite_maisons"] = {a: {"n": len(g), **{v: round(resume(g[v])["ecart_median_pct"], 1) for v in ("app", "A", "B", "C", "D")}} for a, g in e[e.maison].groupby("activity_id")}
    w, documents = table()
    formules = {}
    for a in sorted(e.activity_id.unique()):
        formules[a] = {}
        for v in "ABCD":
            x, est = choix(w, documents, a, v)
            z = np.log(w[a] / w[x]).dropna()
            formules[a][v] = {"diviseur": x, "ratio": float(np.exp(centre(z, documents, est))), "estimateur": est,
                              "ecart_log": float(np.sqrt((e[v][e.activity_id == a] ** 2).mean())), "batiments": len(z), "documents": int(documents[z.index].nunique())}
    joblib.dump({"code": "ML07", "version": "champs_1", "formules": formules, "entrees": ["activity_id", "surface_m2", "num_floors", "quantité liée"]}, sortie / "ml07_champs.joblib", compress=3)
    mesures["formules"] = formules
    (sortie / "metriques_champs.json").write_text(json.dumps(mesures, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    for k in ("tous", "maisons (500 m² au plus)", "par_activite_maisons"):
        print(k); print(pd.DataFrame(mesures[k]).T.round(3).to_string())
    print({a: {v: (f["diviseur"], round(f["ratio"], 3)) for v, f in x.items()} for a, x in formules.items()})


if __name__ == "__main__":
    main()
