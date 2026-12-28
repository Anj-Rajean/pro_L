"""Second tour après boucle_champs.py : champs fixés par la logique du métier, sans choix automatique.

La boucle automatique choisit mal avec 5 à 13 documents : refaite sans le document jugé, elle change de champs.
Ici chaque grandeur garde les mêmes champs pour tous les documents, et chaque document reste prédit sans lui.
Limite : ces variantes ont été comparées sur les mêmes documents, leur score est donc un peu optimiste.

ML05 : les coefficients des champs sont communs à toutes les tâches, ce qui les rend plus stables. Avec le rendement
et tout l'effectif, les heures sont un calcul exact (effectif × 8 h ÷ rendement) et non une prédiction : ce cas est écarté.
"""

import json

import joblib
import numpy as np
import pandas as pd

import boucle_champs as b
from commun import DONNEES, MODELES

RIDGE_ML05 = 0.3
VIDE = frozenset()


def fixes(essai: b.Essai, champs) -> tuple[pd.DataFrame, dict]:
    """Moyenne (log) des prédictions de chaque combinaison (base, effets) donnée par `champs(cle)`."""
    lignes, formules = [], {}
    for cle, d in essai.d.groupby("cle"):
        if d[d.juge].document.nunique() < b.MINIMUM:
            continue
        combinaisons = champs(cle)
        e = pd.concat([b.ecarts(d, c, essai.depart[0]) for c in combinaisons], axis=1).mean(axis=1)
        lignes.append(pd.DataFrame({"cle": cle, "document": d.document[e.index], "ecart": e}))
        formules[cle] = []
        for base, effets in combinaisons:
            noms = sorted(effets)
            centre, k = b.apprendre(d.dropna(subset=[c for c in [base, *noms] if c]), base, noms)
            formules[cle].append({"base": base, "effets": dict(zip(noms, map(float, k))), "centre": centre})
    return pd.concat(lignes).dropna(), formules


def ml05(champs: list[str]) -> tuple[pd.DataFrame, dict]:
    d = b.ml05(True, True).d
    h = pd.read_csv(DONNEES / "ml05_task_duration" / "mada_heures.csv")
    d["manœuvres"] = np.log1p(h.heures_manoeuvre / 8)
    d = d[d.groupby("cle").document.transform("nunique") >= b.MINIMUM]

    def apprendre(a: pd.DataFrame) -> tuple[np.ndarray, dict]:
        y = a.y - a.rendement
        centrer = lambda s: s - s.groupby(a.cle).transform("mean")
        x = np.column_stack([centrer(a[c]) for c in champs])
        k = np.linalg.solve(x.T @ x + RIDGE_ML05 * np.eye(len(champs)), x.T @ centrer(y))
        reste = y - a[champs].to_numpy(float) @ k
        return k, {t: float(g.groupby(a.document[g.index]).median().median()) for t, g in reste.groupby(a.cle)}

    lignes = []
    for doc in d.document.unique():
        k, centres = apprendre(d[d.document != doc])
        for x in d[d.document == doc].to_dict("records"):
            lignes.append({"cle": x["cle"], "document": doc, "ecart": centres[x["cle"]] + x["rendement"] + sum(x[c] * v for c, v in zip(champs, k)) - x["y"]})
    k, centres = apprendre(d)
    return pd.DataFrame(lignes), {"effets": dict(zip(champs, map(float, k))), "centres": centres}


# ML07 : une formule par tâche, écrite d'après le métier. `base` est multipliée par un coefficient appris, sauf l'enduit.
FORMULES = {
    "E02-T01": ("volume des fouilles", lambda w: w["E02-T02"]),
    "E02-T02": ("béton de fondation", lambda w: w["E02-T03"]),
    "E02-T03": ("√(emprise × surface)", lambda w: (w.emprise * w.surface) ** 0.5),
    "E02-T05": ("béton de fondation", lambda w: w["E02-T03"]),
    "E03-T03": ("surface × √niveaux", lambda w: w.surface * w.niveaux**0.5),
    "E03-T04": ("√(surface × façade), façade = 4 × √emprise × niveaux", lambda w: (w.surface * 4 * w.emprise**0.5 * w.niveaux) ** 0.5),
    "E03-T05": ("béton total", lambda w: w["béton total"]),
    "E03-T06": ("√(béton total × surface)", lambda w: (w["béton total"] * w.surface) ** 0.5),
    "E03-T12": ("emprise", lambda w: w.emprise),
    # Deux faces de mur, plus les plafonds quand il y a un étage : calcul direct, aucun coefficient appris.
    "E04-T09": ("2 × murs + plafonds", lambda w: 2 * w["E03-T04"] + w.surface.where(w.niveaux > 1, 0)),
    "E04-T10": ("nombre de portes", lambda w: w.portes),
    "E05-T07": ("surface", lambda w: w.surface),
    "E05-T08": ("surface d'enduit", lambda w: w["E04-T09"]),
    "E05-T16": ("nombre de WC", lambda w: w.wc),
}
SANS_COEFFICIENT = {"E04-T09"}


def formules_metier() -> tuple[pd.DataFrame, dict]:
    """Coefficient = médiane des rapports des autres documents, un rapport par document. Champ inconnu : pas de réponse."""
    w = b.quantites()
    lignes, formules = [], {}
    for cle, (nom, base) in FORMULES.items():
        x = base(w).astype(float)
        r = np.log(w[cle].astype(float) / x.where(x > 0)).dropna()
        coefficient = lambda s: 0.0 if cle in SANS_COEFFICIENT else s.groupby(w.document[s.index]).median().median()
        for i in r.index[w.dans_domaine[r.index]]:
            autres = r[w.document[r.index] != w.document[i]]
            if w.document[autres.index].nunique() >= b.MINIMUM:
                lignes.append({"cle": cle, "document": w.document[i], "ecart": coefficient(autres) - r[i]})
        formules[cle] = {"base": nom, "coefficient": float(np.exp(coefficient(r)))}
    return pd.DataFrame(lignes), formules


def main() -> None:
    un = lambda base, *effets: lambda _: [(base, frozenset(effets))]
    e3, e7 = b.ml03(), b.ml07()
    seuls = lambda *noms: [(c, VIDE) for c in noms]
    champs3 = {"total_fer_beton_kg": seuls("béton total"), "total_toiture_m2": seuls("emprise"), "total_carrelage_m2": seuls("surface")}
    # Contrôle ML07 : tâche liée, surface et emprise pour toutes les tâches, sans choix par tâche.
    uniforme = lambda k: seuls("emprise") if k == "E03-T12" else seuls(*b.LIENS[k], "surface", "emprise")
    essais = {
        "ML01": ("montant du gros œuvre", fixes(b.ml01_lots(), un("gros œuvre"))),
        "ML02": ("surface, apprise sur les chantiers réels", fixes(b.ml02(), un("", "surface"))),
        "ML03": ("emprise (toiture), béton total (acier), surface (carrelage)", fixes(e3, champs3.get)),
        "ML05": ("rendement par jour et nombre de manœuvres", ml05(["manœuvres"])),
        "ML07": ("une formule de métier par tâche", formules_metier()),
        "ML07 règle uniforme": ("tâche liée, surface et emprise pour toutes les tâches", fixes(e7, uniforme)),
    }
    mesures = {}
    for code, (champs, (l, _)) in essais.items():
        m = b.bilan(l.ecart)
        mesures[code] = {"champs": champs, "documents": int(l.document.nunique()), **m, "but_atteint": m["ecart_median_pct"] < b.BUT,
                         "par_cle": {k: {"n": len(g), "documents": int(g.document.nunique()), "ecart_median_pct": round(b.resume(g.ecart)["ecart_median_pct"], 1)} for k, g in l.groupby("cle")}}
        print(f"{code} {m['ecart_median_pct']:5.1f} % n {m['n']:3} docs {mesures[code]['documents']:2} sous 20 % : {m['part_sous_20_pct']:.0f} % | {champs}\n   ", {k: v["ecart_median_pct"] for k, v in mesures[code]["par_cle"].items()})
    # Les réglages voisins montrent si le résultat tient à un détail.
    sensibilite, garde = {}, b.RIDGE
    for ridge in (0.3, 1.0, 3.0):
        b.RIDGE = ridge
        sensibilite[str(ridge)] = b.bilan(fixes(b.ml02(), un("", "surface"))[0].ecart)["ecart_median_pct"]
    b.RIDGE = garde
    mesures["ML02"]["sensibilite_au_reglage"] = sensibilite
    print("ML02 selon le réglage", sensibilite)
    sortie = MODELES / "boucle_champs"
    sortie.mkdir(parents=True, exist_ok=True)
    pd.concat([l.assign(modele=c) for c, (_, (l, _)) in essais.items()]).to_csv(sortie / "ecarts_retenus.csv", index=False)
    joblib.dump({"version": "retenus_1", "formules": {c: f for c, (_, (_, f)) in essais.items()}, "champs": {c: x for c, (x, _) in essais.items()}}, sortie / "retenus.joblib", compress=3)
    (sortie / "metriques_retenus.json").write_text(json.dumps(mesures, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")


if __name__ == "__main__":
    main()
