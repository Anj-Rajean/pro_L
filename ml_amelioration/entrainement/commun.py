"""Chemins, mesures et outils partagés par les scripts d'entraînement."""

from __future__ import annotations

import json
import sys
from pathlib import Path

import joblib
import numpy as np
import pandas as pd
import sklearn
from sklearn.compose import ColumnTransformer, TransformedTargetRegressor
from sklearn.ensemble import RandomForestRegressor
from sklearn.impute import SimpleImputer
from sklearn.pipeline import Pipeline
from sklearn.preprocessing import OneHotEncoder

ICI = Path(__file__).resolve().parent
ESPACE = ICI.parent
RACINE = ESPACE.parent
DONNEES = ESPACE / "datasets"
MODELES = ESPACE / "models"
APPLICATION = RACINE / "models" / "ml_complet"  # écrit seulement par installer.py
COPIE_DEPART = MODELES / "depart"  # modèles d'avant installation : base de comparaison
GENERATEURS = ICI / "generateurs"
GRAINE = 2026

NUMERIQUES = ["work_quantity", "work_area", "work_volume"]
CATEGORIELLES = ["stage_code", "task_type", "work_unit", "material_type"]
# Poids du barème de départ, compté en « projets fictifs », face aux projets réels.
POIDS = (0, 1, 2, 4, 8)
REGLES = [(centre, poids) for centre in ("moyenne", "médiane") for poids in POIDS]
GAIN_MINIMAL = 0.05  # en dessous, quelques documents réels ne distinguent pas un progrès du hasard
MINIMUM = 3  # projets réels nécessaires pour recaler une tâche

if sklearn.__version__ != "1.10.0":
    raise SystemExit(f"scikit-learn 1.10.0 est requis (installé : {sklearn.__version__}) : utiliser backend/.venv.")


def foret() -> TransformedTargetRegressor:
    """Même forêt que le modèle de départ (ML05 et ML06)."""
    preparation = ColumnTransformer(
        [
            ("num", SimpleImputer(strategy="median", add_indicator=True), NUMERIQUES),
            ("cat", OneHotEncoder(handle_unknown="infrequent_if_exist", min_frequency=5, sparse_output=False), CATEGORIELLES),
        ]
    )
    modele = RandomForestRegressor(n_estimators=100, min_samples_leaf=2, random_state=GRAINE, n_jobs=-1)
    return TransformedTargetRegressor(Pipeline([("prep", preparation), ("m", modele)]), func=np.log1p, inverse_func=np.expm1)


def recaler(bareme: float, reels: pd.Series, regle: tuple[str, float]) -> float:
    """Centre (log) des projets réels, moyenne ou médiane, ramené vers le barème qui compte pour `poids` projets."""
    centre, poids = regle
    if len(reels) == 0:
        return bareme
    valeur = reels.mean() if centre == "moyenne" else reels.median()
    return float((len(reels) * valeur + poids * bareme) / (len(reels) + poids))


def _ecarts(lignes: pd.DataFrame, regle: tuple[str, float] | None) -> pd.Series:
    """Écart (log) de chaque ligne, prédite sans son projet ; règle None = barème seul."""
    sortie = lignes.log_bareme - lignes.log_reel
    if regle is None:
        return sortie
    centre, poids = regle
    sortie = sortie.copy()
    for _, g in lignes.groupby("cle"):
        projets, reel, bareme = g.project_id.to_numpy(), g.log_reel.to_numpy(), g.log_bareme.to_numpy()
        for i, indice in enumerate(g.index):
            autres = reel[projets != projets[i]]
            if len(autres):
                valeur = autres.mean() if centre == "moyenne" else np.median(autres)
                sortie[indice] = (len(autres) * valeur + poids * bareme[i]) / (len(autres) + poids) - reel[i]
    return sortie


def _regle(lignes: pd.DataFrame, mode: str) -> tuple[tuple[str, float], list[str]]:
    """Meilleur estimateur, et clés à recaler.

    prudent : au moins MINIMUM projets et un écart réduit sur les projets écartés ; complet : toute clé relevée dans au moins deux projets.
    """
    depart = _ecarts(lignes, None).abs()
    ecarts = {k: _ecarts(lignes, k).abs() for k in REGLES}
    regle = min(REGLES, key=lambda k: ecarts[k].mean())
    if mode == "complet":
        return regle, [c for c, g in lignes.groupby("cle") if g.project_id.nunique() >= 2]
    cles = [c for c, g in lignes.groupby("cle") if g.project_id.nunique() >= MINIMUM and ecarts[regle][g.index].mean() < depart[g.index].mean()]
    return regle, cles


def _apres(lignes: pd.DataFrame, mode: str | None) -> pd.Series:
    """Écart de chaque projet, estimateur, clés et (mode None) mode choisis sans lui."""
    sortie = _ecarts(lignes, None)
    for projet in lignes.project_id.unique():
        dehors = lignes.project_id == projet
        autres = lignes[~dehors]
        regle, cles = _regle(autres, mode or _mode(autres))
        concernees = dehors & lignes.cle.isin(cles)
        sortie[concernees] = _ecarts(lignes, regle)[concernees]
    return sortie


def _mode(lignes: pd.DataFrame) -> str:
    return min(("prudent", "complet"), key=lambda m: _apres(lignes, m).abs().mean())


def valider(lignes: pd.DataFrame) -> dict:
    """Validation par projet écarté. `lignes` : project_id, cle, log_bareme, log_reel (une par projet et par clé).

    L'estimateur et les clés recalées sont aussi choisis sans le projet jugé : le score « après » n'en profite pas.
    """
    depart, apres = _ecarts(lignes, None), _apres(lignes, None)
    mode = _mode(lignes)
    regle, cles = _regle(lignes, mode)
    return {
        "projets_reels": int(lignes.project_id.nunique()),
        "mesures": len(lignes),
        "avant": resume(depart),
        "apres": resume(apres),
        "ecarts_apres": apres,
        "mode": mode,
        "estimateur": list(regle),
        "cles_recalees": cles,
        "par_cle": {
            cle: {"n": len(g), "avant_ecart_median_pct": resume(depart[g.index])["ecart_median_pct"], "apres_ecart_median_pct": resume(apres[g.index])["ecart_median_pct"]}
            for cle, g in lignes.groupby("cle")
        },
    }


def resume(ecart_log: pd.Series | np.ndarray) -> dict:
    absolu = np.abs(np.asarray(ecart_log, dtype=float))
    return {"mae_log": float(absolu.mean()), "ecart_median_pct": float((np.exp(np.median(absolu)) - 1) * 100), "n": len(absolu)}


def meilleur(mesures: dict) -> bool:
    return mesures["apres"]["mae_log"] < mesures["avant"]["mae_log"] * (1 - GAIN_MINIMAL)


def chemin_depart(dossier: str, fichier: str) -> Path:
    copie = COPIE_DEPART / dossier / fichier
    return copie if copie.is_file() else APPLICATION / dossier / fichier


def charger_depart(dossier: str, fichier: str) -> dict:
    return joblib.load(chemin_depart(dossier, fichier))


def enregistrer(dossier: str, fichier: str, artefact: dict, metriques: dict, retenu: bool) -> None:
    """Écrit le modèle retenu. Un candidat moins bon laisse la place au modèle de départ."""
    sortie = MODELES / dossier
    sortie.mkdir(parents=True, exist_ok=True)
    if retenu:
        joblib.dump(artefact, sortie / fichier, compress=3)
    else:
        (sortie / fichier).write_bytes(chemin_depart(dossier, fichier).read_bytes())
    metriques = {k: v for k, v in metriques.items() if k != "ecarts_apres"}
    metriques = {"modele_retenu": "réentraîné" if retenu else "départ (inchangé)", **metriques}
    (sortie / "metriques.json").write_text(json.dumps(metriques, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    print(dossier, json.dumps(metriques, ensure_ascii=False, indent=1))


def malgaches(d: pd.DataFrame) -> pd.DataFrame:
    """Retire les projets indiens `PRJ-…`, marqués « non synthétiques » dans les tables d'origine."""
    return d[~d.project_id.astype(str).str.startswith("PRJ")].reset_index(drop=True)


def reel_seul(lignes: pd.DataFrame) -> dict:
    """Essai sans barème : chaque clé prédite par la moyenne des autres projets malgaches, quand il y en a."""
    autres = lignes.apply(lambda x: lignes[(lignes.cle == x.cle) & (lignes.project_id != x.project_id)].log_reel.mean(), axis=1)
    ok = autres.notna()
    return {"reel_seul": resume((autres - lignes.log_reel)[ok]), "bareme_memes_lignes": resume((lignes.log_bareme - lignes.log_reel)[ok])}


def facteur_ipc(de: int, vers: int) -> float:
    """Indice des prix à la consommation, tel qu'utilisé pour préparer les données."""
    sys.path.insert(0, str(RACINE / "ml" / "src"))
    from features.mada import cpi_factor

    return float(cpi_factor(de, vers))
