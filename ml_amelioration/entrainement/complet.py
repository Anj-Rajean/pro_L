"""ML01 (prix), ML02 (durées) et ML03 (quantités) : données augmentées, cible en log, réglage sur validation.

L'augmentation ajoute des projets tirés par le générateur d'origine, sans le bruit de 2,5 % : le modèle
apprend mieux la formule. Les projets générés ne servent qu'à l'entraînement et au réglage : le test
et le choix du modèle se font sur des projets réels (donnees_reelles.py).

Calage : les cibles générées sont multipliées par l'écart constaté sur les documents malgaches
(tables mada_*.csv), puis le modèle réapprend sur ces cibles. Chaque document est jugé par un calage fait sans lui.
"""

import importlib.util
import os

import numpy as np
import pandas as pd
from sklearn.compose import ColumnTransformer, TransformedTargetRegressor
from sklearn.multioutput import MultiOutputRegressor
from sklearn.pipeline import Pipeline
from sklearn.preprocessing import OneHotEncoder
from xgboost import XGBRegressor

from commun import DONNEES, GAIN_MINIMAL, GENERATEURS, GRAINE, charger_depart, enregistrer, recaler, resume, valider
from donnees_reelles import durees, fiches, prix

DOSSIER, FICHIER = "complet", "modeles_complets.joblib"
AUGMENTES, GRAINE_AUGMENTATION, GRAINE_VALIDATION = 36_000, 11, 77
CANDIDATS = [
    {"max_depth": 4, "learning_rate": 0.08, "n_estimators": 1000},
    {"max_depth": 4, "learning_rate": 0.05, "n_estimators": 1600},
    {"max_depth": 5, "learning_rate": 0.05, "n_estimators": 1000},
    {"max_depth": 3, "learning_rate": 0.10, "n_estimators": 1600},
]

def generer(n: int, graine: int, bruit: bool) -> pd.DataFrame:
    spec = importlib.util.spec_from_file_location("chaine_complete", GENERATEURS / "chaine_complete.py")
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    if not bruit:
        module.BRUIT_SIGMA = 0.0
    return module.generer(n, graine)


def construire(depart: dict, reglage: dict, plusieurs: bool) -> TransformedTargetRegressor:
    preparation = ColumnTransformer(
        [("cat", OneHotEncoder(handle_unknown="ignore", sparse_output=False), depart["categorielles"])], remainder="passthrough")
    arbre = XGBRegressor(objective="reg:squarederror", tree_method="hist", subsample=0.8, colsample_bytree=0.8, min_child_weight=3,
                         random_state=GRAINE, n_jobs=int(os.environ.get("OMP_NUM_THREADS", 0)) or -1, **reglage)
    modele = Pipeline([("prep", preparation), ("m", MultiOutputRegressor(arbre) if plusieurs else arbre)])
    return TransformedTargetRegressor(modele, func=np.log1p, inverse_func=np.expm1, check_inverse=False)


def cibles(d: pd.DataFrame, depart: dict) -> dict[str, pd.DataFrame | pd.Series]:
    return {"model_prix": d.prix_m2_ar, "model_duree": d[depart["durees"]], "model_materiaux": d[depart["quantites"]].div(d.surface_habitable_m2, axis=0)}


def mape(predit: np.ndarray, reel: pd.DataFrame | pd.Series) -> dict[str, float]:
    reel = reel.to_frame() if isinstance(reel, pd.Series) else reel
    predit = np.asarray(predit).reshape(len(reel), -1)
    sortie = {}
    for i, c in enumerate(reel):
        ok = reel[c].to_numpy() > 0
        sortie[c] = float(np.mean(np.abs(predit[ok, i] / reel[c].to_numpy()[ok] - 1)) * 100)
    return sortie


def predire(modele, cle: str, r: pd.DataFrame, depart: dict) -> np.ndarray:
    """Prédiction pour des projets réels. Pour les quantités au m², surface et niveaux sont ramenés aux bornes du modèle."""
    if cle == "model_materiaux":
        r = r.assign(surface_m2=r.surface_m2.clip(40, 500), num_floors=r.num_floors.clip(1, 4))
    p = np.asarray(modele.predict(fiches(r, depart["entrees"])))
    if cle == "model_prix":
        return p.ravel()
    if cle == "model_duree":  # gros œuvre + second œuvre
        return p.sum(axis=1)
    return np.array([p[i, depart["quantites"].index(c)] for i, c in enumerate(r.cle)])  # par m²


def tables() -> dict[str, pd.DataFrame]:
    p, d = prix(), durees()
    q = pd.read_csv(DONNEES / DOSSIER / "mada_quantites.csv")
    dedans = lambda t: t.surface_m2.between(40, 500) & t.num_floors.between(1, 4)
    return {
        "model_prix": p.assign(cle="prix_m2_ar", dans_domaine=dedans(p)),
        "model_duree": d.assign(cle="duree", dans_domaine=dedans(d), region=d.region.fillna("Analamanga")),
        "model_materiaux": q.assign(reel=q.par_m2, region="Analamanga"),
    }


def ecarts_malgaches(modele, cle: str, r: pd.DataFrame, depart: dict) -> pd.DataFrame:
    """Une ligne par document et par grandeur : log du modèle et log du réel, au format de `valider`."""
    t = pd.DataFrame({"project_id": r.document, "cle": r.cle, "dans_domaine": r.dans_domaine,
                      "log_bareme": np.log(predire(modele, cle, r, depart)), "log_reel": np.log(r.reel)})
    # Seul l'écart compte : le barème est ramené à 0 pour que `recaler` moyenne des écarts et non des prix.
    t["log_reel"], t["log_bareme"] = t.log_reel - t.log_bareme, 0.0
    return t.groupby(["project_id", "cle"], as_index=False).agg({"dans_domaine": "max", "log_bareme": "mean", "log_reel": "median"})


def resume_domaine(t: pd.DataFrame, ecarts: pd.Series) -> dict:
    d = ecarts[t.dans_domaine.astype(bool)].abs()
    return {"n": len(d), "ecart_median_pct": float((np.exp(d.median()) - 1) * 100), "mae_log": float(d.mean())} if len(d) else {"n": 0}


def main() -> None:
    depart = charger_depart(DOSSIER, FICHIER)
    entrees = depart["entrees"]
    origine = pd.read_csv(DONNEES / DOSSIER / "dataset_btp_mada_complet.csv")
    train = pd.concat([origine, generer(AUGMENTES, GRAINE_AUGMENTATION, bruit=False)], ignore_index=True)
    validation = generer(2000, GRAINE_VALIDATION, True)
    y_train, y_val = cibles(train, depart), cibles(validation, depart)

    essais = {}
    for i, reglage in enumerate(CANDIDATS):
        m = construire(depart, reglage, False).fit(train[entrees], y_train["model_prix"])
        essais[i] = mape(m.predict(validation[entrees]), y_val["model_prix"])["prix_m2_ar"]
    reglage = CANDIDATS[min(essais, key=essais.get)]

    artefact, gains = dict(depart), []
    mesures = {"lignes_entrainement": len(train), "reglage": reglage}
    reels = tables()
    for code, cle in (("ML01", "model_prix"), ("ML02", "model_duree"), ("ML03", "model_materiaux")):
        r = reels[cle]
        base = construire(depart, reglage, cle != "model_prix").fit(train[entrees], y_train[cle])
        avant, brut = ecarts_malgaches(depart[cle], cle, r, depart), ecarts_malgaches(base, cle, r, depart)
        v = valider(brut)
        bloc = {"documents": v["projets_reels"], "valeurs": v["mesures"],
                "avant": {**resume(avant.log_reel), "maisons": resume_domaine(avant, avant.log_reel)},
                "genere_seul": {**v["avant"], "maisons": resume_domaine(brut, brut.log_reel)},
                "apres": {**v["apres"], "maisons": resume_domaine(brut, v["ecarts_apres"])},
                "estimateur": v["estimateur"], "grandeurs_calees": v["cles_recalees"]}
        facteurs = {k: float(np.exp(recaler(0.0, g.log_reel, v["estimateur"]))) for k, g in brut.groupby("cle") if k in v["cles_recalees"]}
        bloc["facteurs"] = facteurs
        # Un calage appris hors du domaine (grands immeubles seulement) n'est pas transposable aux maisons.
        dedans = bloc["avant"]["maisons"]["n"] > 0
        gagne = lambda a, b: a["mae_log"] < b["mae_log"] * (1 - GAIN_MINIMAL)
        retenu = dedans and gagne(bloc["apres"], bloc["avant"]) and gagne(bloc["apres"]["maisons"], bloc["avant"]["maisons"])
        mesures[code] = {"retenu": "calé sur le réel" if retenu else "départ (inchangé)", **bloc}
        if retenu:
            y = y_train[cle].copy()
            if cle == "model_prix":
                y = y * facteurs.get("prix_m2_ar", 1.0)
            else:
                for c, f in facteurs.items():
                    y[c] = y[c] * f
            artefact[cle] = construire(depart, reglage, cle != "model_prix").fit(train[entrees], y)
            mesures[code]["modele_final_ecart_median_sur_ses_donnees_pct"] = resume(ecarts_malgaches(artefact[cle], cle, r, depart).log_reel)["ecart_median_pct"]
            gains.append(code)
    artefact["version"] = "ml_complet_v2_mada"
    enregistrer(DOSSIER, FICHIER, artefact, mesures, bool(gains))


if __name__ == "__main__":
    main()
