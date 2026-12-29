"""Installe dans l'application (`models/ml_complet/`) les modèles retenus sur les documents malgaches.

- ML03 (dans `complet/`), ML05 et ML06 : modèles recalés, même format que ceux de départ.
- Modèle relationnel : ses quantités d'acier, de carrelage et de toiture reçoivent les facteurs de ML03, sans autre
  changement. C'est lui que la page de simulation affiche ; l'écart passe de 65 % à 33 % sur 39 mesures malgaches.
- ML07 : une formule de métier par tâche, avec son écart mesuré ; T11 et T14 gardent leur ratio par m² bâti.
- ML04 : moyenne du modèle de départ, de deux forêts apprises sur des chantiers malgaches générés et d'une régression
  apprise sur les étapes réelles. Deux entrées facultatives s'ajoutent : le délai du chantier et l'effectif moyen.
- ML01 et ML02 ne changent pas : aucun candidat ne fait mieux de façon fiable.

Les modèles de départ sont d'abord copiés dans `../models/depart/`, que les scripts d'entraînement relisent.
"""

import json
import shutil

import joblib
import numpy as np

import boucle_champs as b
import boucle_retenus as r
from commun import APPLICATION, COPIE_DEPART, MODELES, charger_depart
from evaluer import ecrire_evaluation

RECALES = {"complet": "modeles_complets.joblib"} | {d: f"{d}.joblib" for d in ("ml04_stage_duration", "ml05_task_duration", "ml06_task_materials")}
ML07 = "ml07_task_quantity"
RELATIONNEL = ("relationnel", "modeles_mada.joblib")
MATERIAUX = {"total_fer_beton_kg": "MAT_FER", "total_carrelage_m2": "MAT_CAR", "total_toiture_m2": "MAT_TOL"}
SANS_FORMULE = ("E04-T11", "E04-T14")

# Formules de boucle_retenus.FORMULES sous forme de données : coefficient × produit des champs élevés à une puissance.
# `niveaux_min` : le terme ne compte qu'à partir de ce nombre de niveaux.
TERMES = {
    "E02-T01": [{"puissances": {"excavation": 1}}],
    "E02-T02": [{"puissances": {"foundation_concrete": 1}}],
    "E02-T03": [{"puissances": {"footprint": 0.5, "surface": 0.5}}],
    "E02-T05": [{"puissances": {"foundation_concrete": 1}}],
    "E03-T03": [{"puissances": {"surface": 1, "levels": 0.5}}],
    "E03-T04": [{"facteur": 2, "puissances": {"surface": 0.5, "footprint": 0.25, "levels": 0.5}}],
    "E03-T05": [{"puissances": {"total_concrete": 1}}],
    "E03-T06": [{"puissances": {"total_concrete": 0.5, "surface": 0.5}}],
    "E03-T12": [{"puissances": {"footprint": 1}}],
    "E04-T09": [{"facteur": 2, "puissances": {"wall_area": 1}}, {"puissances": {"surface": 1}, "niveaux_min": 2}],
    "E04-T10": [{"puissances": {"doors": 1}}],
    "E05-T07": [{"puissances": {"surface": 1}}],
    "E05-T08": [{"puissances": {"plaster_area": 1}}],
    "E05-T16": [{"puissances": {"toilets": 1}}],
}
CHAMPS = {
    "surface": "surface", "footprint": "emprise", "levels": "niveaux", "doors": "portes", "toilets": "wc",
    "excavation": "E02-T02", "foundation_concrete": "E02-T03", "total_concrete": "béton total",
    "wall_area": "E03-T04", "plaster_area": "E04-T09",
}


def termes(cle: str, coefficient: float) -> list[dict]:
    return [{"coefficient": coefficient * t.get("facteur", 1), "puissances": t["puissances"], "niveaux_min": t.get("niveaux_min", 1)} for t in TERMES[cle]]


def valeur(liste: list[dict], x: dict[str, float]) -> float:
    return sum(t["coefficient"] * np.prod([x[c] ** p for c, p in t["puissances"].items()]) for t in liste if t["niveaux_min"] == 1 or x["levels"] >= t["niveaux_min"])


def ml07() -> dict:
    lignes, formules = r.formules_metier()
    w, activites = b.quantites(), {}
    table = w[list(CHAMPS.values())].astype(float).set_axis(list(CHAMPS), axis=1)
    assert set(TERMES) == set(r.FORMULES)
    for cle, (_, base) in r.FORMULES.items():
        attendu, ecrit = base(w).astype(float), termes(cle, 1.0)
        for i in attendu.dropna().index:  # la forme écrite ici doit rester celle qui a été évaluée
            assert np.isclose(attendu[i], valeur(ecrit, table.loc[i].to_dict())), cle
        e = lignes.ecart[lignes.cle == cle].abs()
        activites[cle] = {
            "termes": termes(cle, formules[cle]["coefficient"]),
            "ecart_pct": float((np.exp(e.median()) - 1) * 100),
            "ecart_log": float(e.quantile(0.75)),  # fourchette dépassée une fois sur quatre
            "projets_reels": int(w.document[w[cle].notna() & base(w).notna()].nunique()),
        }
    depart = charger_depart(ML07, f"{ML07}.joblib")["activites"]
    for cle in SANS_FORMULE:
        a = depart[cle]
        activites[cle] = {"termes": [{"coefficient": a["ratio_m2"], "puissances": {"surface": 1}, "niveaux_min": 1}],
                          "ecart_pct": None, "ecart_log": a["ecart_log"], "projets_reels": a["projets_reels"]}
    surfaces = w.surface[w.dans_domaine]
    return {"code": "ML07", "algorithme": "formules_metier_1", "activites": activites,
            "surface": [float(surfaces.min()), float(surfaces.max())], "cible": "work_quantity"}


def main() -> None:
    for dossier in (*RECALES, ML07, RELATIONNEL[0]):
        copie = COPIE_DEPART / dossier
        if not copie.exists():
            shutil.copytree(APPLICATION / dossier, copie, ignore=shutil.ignore_patterns("figures", "*.py", "*.csv"))
    for dossier, fichier in RECALES.items():
        mesures = json.loads((MODELES / dossier / "metriques.json").read_text(encoding="utf-8"))
        a = joblib.load(MODELES / dossier / fichier)
        if "facteurs_appliques" in mesures:
            a["taches_recalees"] = sorted({cle.split(" | ")[0] for cle in mesures["facteurs_appliques"]})
        joblib.dump(a, APPLICATION / dossier / fichier, compress=3)
        shutil.copy(MODELES / dossier / "metriques.json", APPLICATION / dossier / "metriques.json")
    facteurs = json.loads((MODELES / "complet" / "metriques.json").read_text(encoding="utf-8"))["ML03"]["facteurs"]
    relationnel = charger_depart(*RELATIONNEL)
    relationnel["facteurs_materiaux"] = {MATERIAUX[k]: f for k, f in facteurs.items()}
    joblib.dump({**relationnel, "version": "mada_relationnel_v1_recale"}, APPLICATION.joinpath(*RELATIONNEL), compress=3)
    a = ml07()
    joblib.dump(a, APPLICATION / ML07 / f"{ML07}.joblib", compress=3)
    globales = json.loads((MODELES / "boucle_champs" / "metriques_retenus.json").read_text(encoding="utf-8"))["ML07"]
    (APPLICATION / ML07 / "metriques.json").write_text(json.dumps({"evaluation": globales, "activites": a["activites"]}, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    ecrire_evaluation()
    for cle, v in a["activites"].items():
        print(cle, v["projets_reels"], "devis, écart", v["ecart_pct"] and round(v["ecart_pct"], 1), "fourchette ×", round(float(np.exp(v["ecart_log"])), 2))


if __name__ == "__main__":
    main()
