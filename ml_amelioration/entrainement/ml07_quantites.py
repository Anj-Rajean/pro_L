"""ML07, quantité de travaux par m² : ajout des devis malgaches retrouvés."""

import numpy as np
import pandas as pd
from commun import DONNEES, REGLES, charger_depart, enregistrer, meilleur, resume
from preparer_mada import programme

DOSSIER = "ml07_task_quantity"


def ratios(lignes: pd.DataFrame, regle: tuple[str, float]) -> dict[str, float]:
    """Centre (log) des devis réels par activité, ramené vers les projets générés."""
    centre, poids = regle
    sortie = {}
    for activite, g in lignes.groupby("activity_id"):
        reel, genere = g.log_ratio[g.reel], g.log_ratio[~g.reel]
        k = poids if len(genere) else 0
        if len(reel) + k == 0:
            continue
        valeur = (reel.mean() if centre == "moyenne" else reel.median()) if len(reel) else 0.0
        sortie[activite] = float((len(reel) * valeur + (k * genere.mean() if k else 0)) / (len(reel) + k))
    return sortie


def erreurs(lignes: pd.DataFrame, juges: list[str], regle: tuple[str, float], verite: pd.DataFrame) -> pd.DataFrame:
    """Chaque document de `juges` est prédit sans lui, et comparé aux quantités relues (`verite`), les mêmes pour tous les essais."""
    parts = []
    for projet in juges:
        tenu = verite[verite.document == projet]
        predit = tenu.activity_id.map(ratios(lignes[lignes.project_id.map(programme) != projet], regle))
        parts.append(pd.DataFrame({"project_id": projet, "activity_id": tenu.activity_id, "erreur": predit - tenu.log_ratio}))
    return pd.concat(parts, ignore_index=True).dropna()


def main() -> None:
    anciennes = pd.read_csv(DONNEES / DOSSIER / "quantites.csv")
    n = pd.read_csv(DONNEES / DOSSIER / "reel_quantites.csv")
    n = n[n.usage_conseille.str.startswith("entrainement possible") & (n.work_quantity > 0) & (n.surface_m2 > 0)]
    # MG-WCS est rebâti sur des fondations existantes : ses quantités de fondation ne représentent pas un ouvrage neuf.
    n = n[~((n.project_id == "MG-WCS") & n.activity_id.str.startswith("E02"))]
    n = n.assign(reel=True, log_ratio=np.log(n.work_quantity / n.surface_m2))
    toutes = pd.concat([anciennes, n[anciennes.columns]], ignore_index=True)
    mada = pd.read_csv(DONNEES / DOSSIER / "mada_quantites.csv").assign(reel=True)
    mada = mada[~((mada.project_id == "MG-WCS") & mada.activity_id.str.startswith("E02"))]
    mada["log_ratio"] = np.log(mada.work_quantity / mada.surface_m2)
    # 3 000 m² : limite du formulaire de l'application.
    verite = mada[mada.surface_m2 <= 3000]
    juges = sorted(verite.document.unique())
    connues = set(anciennes.activity_id[~anciennes.reel])

    def garder(e: pd.DataFrame) -> pd.Series:
        return e.erreur[e.activity_id.isin(connues)]

    depart = ("moyenne", float(charger_depart(DOSSIER, f"{DOSSIER}.joblib")["algorithme"].removeprefix("ratio_k")))
    # Essais : données d'origine ou complétées, moyenne ou médiane, poids des projets générés.
    essais = {(nom, r): (lignes, r) for nom, lignes in (("origine", anciennes), ("complétées", toutes)) for r in REGLES}
    # Essais 100 % malgaches, sans projet généré : tous les devis, ou les seules maisons du domaine.
    for nom, lignes in (("malgaches", mada), ("malgaches, maisons", mada[mada.dans_domaine])):
        for centre in ("moyenne", "médiane"):
            essais[(nom, (centre, 0))] = (lignes, (centre, 0))

    def attendues(projets: list[str]) -> int:
        return len(garder(erreurs(anciennes, projets, depart, verite)))

    def choisir(projets: list[str], sans: str | None) -> tuple:
        score = {}
        for cle, (lignes, r) in essais.items():
            reste = lignes[lignes.project_id.map(programme) != sans]
            e = garder(erreurs(reste, projets, r, verite))
            # Un essai qui ne sait pas prédire au moins 90 % des valeurs n'est pas comparable.
            score[cle] = e.abs().mean() if len(e) >= 0.9 * attendues(projets) else np.inf
        return min(score, key=score.get)

    avant = resume(garder(erreurs(anciennes, juges, depart, verite)))
    # Le projet jugé ne participe pas au choix de l'essai.
    imbrique = []
    for j in juges:
        lignes, r = essais[choisir([p for p in juges if p != j], j)]
        imbrique.append(garder(erreurs(lignes, [j], r, verite)))
    apres = resume(pd.concat(imbrique))
    choisi = choisir(juges, None)
    toutes, regle = essais[choisi]
    tous = juges
    e = erreurs(toutes, tous, regle, verite)
    commun = float(np.sqrt((e.erreur**2).mean()))
    activites = {}
    for activite, ratio in ratios(toutes, regle).items():
        propres = e.erreur[e.activity_id == activite]
        activites[activite] = {
            "ratio_m2": float(np.exp(ratio)),
            "ecart_log": float(np.sqrt(((propres**2).sum() + 3 * commun**2) / (len(propres) + 3))),
            "projets_reels": int((toutes.reel & (toutes.activity_id == activite)).sum()),
        }
    artefact = {"code": "ML07", "algorithme": f"ratio_{regle[0]}_k{regle[1]}", "activites": activites,
                "surface": [float(toutes.surface_m2.min()), float(toutes.surface_m2.max())],
                "entrees": ["activity_id", "surface_m2"], "cible": "work_quantity"}
    limites = e.activity_id.map({a: v["ecart_log"] for a, v in activites.items()})
    scores = {f"{nom} | {r[0]} | poids {r[1]}": resume(garder(erreurs(lignes, juges, r, verite))) for (nom, _), (lignes, r) in essais.items() if r[1] == 0}
    mesures = {"essais_sans_projet_genere_impose": scores, "projets_reels": len(tous), "donnees": choisi[0], "estimateur": list(regle), "avant": avant, "apres": apres, 
               "part_dans_la_fourchette_pct": float((e.erreur.abs() <= limites).mean() * 100), "activites": activites}
    enregistrer(DOSSIER, f"{DOSSIER}.joblib", artefact, mesures, meilleur(mesures))


if __name__ == "__main__":
    main()
