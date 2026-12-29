"""ML04, durée d'une étape : moyenne de quatre avis.

1. Le modèle de départ, appris sur des durées calculées de projets surtout indiens.
2. Une forêt, apprise sur des projets générés à partir de relevés malgaches : quantités par m² (`mada_quantites.csv`),
   heures par unité (`mada_heures.csv`) et taille d'équipe déduite des étapes réelles (`reel_etapes.csv`).
3. Une régression, apprise directement sur les étapes réelles : durée selon l'étape et la surface.
4. Une forêt, apprise sur des chantiers malgaches générés avec leurs dates, leur effectif et leur délai.

Le quatrième avis pèse autant que les trois premiers réunis. La moyenne se fait sur les logarithmes.

Quand le délai du chantier est connu, la durée est corrigée : un délai long annonce un chantier lent. La correction
compare le délai à la somme des quatre étapes prédites pour un bâtiment type de même surface. Elle est
faible (`FORCE_DELAI`), car la quatrième forêt lit déjà le délai, et reste entre ÷ 2 et × 2.

Le score vient seulement des étapes réelles. Chaque chantier est jugé par des modèles appris sans ses quantités,
ses heures ni ses durées. Les projets générés ne prouvent rien : ils suivent les règles que la forêt a apprises.
"""

import copy

import numpy as np
import pandas as pd
from sklearn.compose import ColumnTransformer
from sklearn.ensemble import ExtraTreesRegressor, VotingRegressor
from sklearn.linear_model import Ridge
from sklearn.pipeline import Pipeline
from sklearn.preprocessing import FunctionTransformer, OneHotEncoder

from commun import DONNEES, GRAINE, charger_depart, enregistrer, meilleur, resume

DOSSIER = "ml04_stage_duration"
ETAPES = {"E02": ("T01", "T02", "T03", "T05"), "E03": ("T03", "T04", "T05", "T06", "T12"), "E04": ("T09", "T10", "T11"), "E05": ("T07", "T08")}
UNITE = {"T01": "m3", "T02": "m3", "T03": "m3", "T05": "kg", "T10": "point", "T11": "m"}  # m² pour les autres
SOMMES = [f"quantity_{u}" for u in ("m3", "m2", "kg", "m", "point")]
NUMERIQUES = ["tasks", *SOMMES, "surface_m2", "num_floors"]
# Aucun relevé malgache : heures par unité de la table d'origine, indienne, et mètres de tuyau par m² de Chennai.
HEURES_INDE = {"T10": 4.84, "T11": 1.32, "T12": 1.49}
TUYAUX_M2 = 2.96
JOURNEE = 8
PROJETS = 4000
CHANTIERS_DATES = 2000
DISPERSION = 0.55  # ramène l'écart entre chantiers générés à celui des chantiers réels
CHAMPS_DATES = ["delai_jours", "effectif_moyen"]
FORCE_DELAI = 0.25
TIRAGES = 5  # le score est refait avec d'autres projets générés, pour voir s'il tient


def releves() -> tuple[pd.DataFrame, pd.DataFrame, pd.DataFrame]:
    quantites = pd.read_csv(DONNEES / "ml07_task_quantity" / "mada_quantites.csv")
    quantites = quantites[quantites.num_floors <= 5].assign(ratio=lambda x: x.work_quantity / x.surface_m2)
    return quantites, pd.read_csv(DONNEES / "ml05_task_duration" / "mada_heures.csv"), pd.read_csv(DONNEES / DOSSIER / "reel_etapes.csv")


class Chantiers:
    """Règles tirées des relevés malgaches, sans le chantier `sans`."""

    def __init__(self, sans: str | None = None):
        self.sans = sans
        quantites, heures, self.reel = releves()
        quantites, heures = (d[d.project_id != sans] for d in (quantites, heures))
        par_projet = heures.groupby(["task_code", "project_id"]).heures_par_unite.median()
        self.heures = {**HEURES_INDE, **par_projet.groupby("task_code").median()}
        self.ratios = {"E04-T11": (np.log(TUYAUX_M2), 0.3)}
        for cle, g in quantites.groupby("activity_id"):
            ecart = np.log(g.ratio.quantile(0.75) / g.ratio.quantile(0.25)) / 1.349
            self.ratios[cle] = (np.log(g.ratio.median()), float(np.clip(ecart, 0.15, 0.6)))
        self.connus = self.reel[(self.reel.project_id != sans) & self.reel.stage_code.isin(list(ETAPES))]  # une seule étape par durée
        self.equipes = self._equipes(sans)

    def quantite(self, etape: str, tache: str, surface: float) -> float:
        return float(np.exp(self.ratios[f"{etape}-{tache}"][0]) * surface)

    def _equipes(self, sans: str | None) -> dict[str, float]:
        """Équipe type de chaque étape à 300 m² : heures de travail ÷ durée réelle."""
        logs: dict[str, list[float]] = {e: [] for e in ETAPES}
        for r in self.reel[self.reel.project_id != sans].to_dict("records"):
            etapes = r["stage_code"].split("+")
            travail = sum(self._quantite_connue(r, e, t) * self.heures[t] for e in etapes for t in ETAPES[e])
            for e in etapes:
                logs[e].append(np.log(travail / JOURNEE / r["duration_days"] / (r["surface_m2"] / 300) ** 0.5))
        return {e: float(np.exp(np.mean(v))) for e, v in logs.items()}

    def _quantite_connue(self, r: dict, etape: str, tache: str) -> float:
        return r[tache] if pd.notna(r[tache]) else self.quantite(etape, tache, r["surface_m2"])

    def reelles(self, projet: str) -> list[dict]:
        """Entrées du modèle pour chaque étape réelle ; une quantité non publiée est remplacée par le ratio au m²."""
        lignes = []
        for i, r in self.reel[self.reel.project_id == projet].iterrows():
            for e in r.stage_code.split("+"):
                q = {t: self._quantite_connue(r.to_dict(), e, t) for t in ETAPES[e]}
                connus = {"delai_jours": float(r.delai_jours), "effectif_moyen": r.effectif_moyen}
                lignes.append({"ligne": i, **entree(e, q, r.surface_m2, r.num_floors), **connus})
        return lignes

    def generer(self, n: int, graine: int) -> pd.DataFrame:
        alea = np.random.default_rng(graine)
        lignes = []
        for _ in range(n):
            surface, niveaux = float(np.exp(alea.uniform(np.log(30), np.log(2800)))), int(alea.integers(1, 5))
            rendement, taille = 0.25 * alea.standard_normal(), 0.35 * alea.standard_normal()  # propres au chantier
            for etape, taches in ETAPES.items():
                presentes = [t for t in taches if alea.random() < 0.88] or [taches[0]]
                sans_quantite, connues, travail = alea.random() < 0.1, {}, 0.0
                for t in presentes:
                    centre, ecart = self.ratios[f"{etape}-{t}"]
                    q = float(np.exp(centre + ecart * alea.standard_normal())) * surface
                    travail += q * self.heures[t] * np.exp(0.3 * alea.standard_normal())
                    connues[t] = 0.0 if sans_quantite or alea.random() < 0.1 else q  # l'ingénieur peut ne pas l'avoir saisie
                equipe = max(1, round(self.equipes[etape] * (surface / 300) ** 0.5 * np.exp(taille + 0.25 * alea.standard_normal())))
                jours = max(1.0, travail * np.exp(rendement) / JOURNEE / equipe)
                lignes.append({**entree(etape, connues, surface, niveaux), "duration_days": jours})
        return pd.DataFrame(lignes)


    def generer_dates(self, n: int, graine: int) -> pd.DataFrame:
        """Chantiers datés : début et fin de chaque étape, effectif et délai, du lundi au vendredi."""
        alea = np.random.default_rng(graine)
        lignes = []
        for numero in range(1, n + 1):
            surface = float(np.exp(alea.uniform(np.log(30), np.log(2000))))
            plafond = 1 if surface < 60 else 2 if surface < 150 else 4
            niveaux = int(alea.integers(1, plafond + 1))
            rendement, taille = 0.25 * DISPERSION * alea.standard_normal(), 0.45 * DISPERSION * alea.standard_normal()  # propres au chantier
            chevauche, premier = alea.uniform(0, 0.8), np.busday_offset(np.datetime64("2015-01-01") + int(alea.integers(0, 4000)), 0, roll="forward")
            debut, fin_max, etapes = 0, 0, []
            for etape, taches in ETAPES.items():
                quantites, travail = {}, 0.0
                for t in taches:
                    centre, ecart = self.ratios[f"{etape}-{t}"]
                    quantites[t] = float(np.exp(centre + ecart * DISPERSION * alea.standard_normal())) * surface
                    travail += quantites[t] * self.heures[t] * np.exp(0.3 * DISPERSION * alea.standard_normal())
                effectif = max(2, round(self.equipes[etape] * (surface / 300) ** 0.5 * np.exp(taille + 0.25 * DISPERSION * alea.standard_normal())))
                jours = max(1, round(travail * np.exp(rendement) / JOURNEE / effectif))
                if etapes:  # l'étape commence avant la fin de la précédente, ou après un arrêt
                    arret = int(alea.integers(1, 11)) if alea.random() < 0.15 else 0
                    debut = max(debut + 1, fin_max - round(chevauche * min(jours, etapes[-1]["duration_days"])) + arret)
                fin_max = max(fin_max, debut + jours)
                etapes.append({
                    "project_id": f"SYN-MG-{numero:04d}", "donnee_synthetique": True, **entree(etape, quantites, surface, niveaux), "effectif_moyen": effectif,
                    "date_debut": np.busday_offset(premier, debut), "date_fin": np.busday_offset(premier, debut + jours - 1), "duration_days": jours,
                })
            lignes += [{**e, "delai_jours": fin_max} for e in etapes]
        d = pd.DataFrame(lignes)
        d["start_year"], d["start_month"] = d.date_debut.dt.year, d.date_debut.dt.month
        return d


def entree(etape: str, quantites: dict[str, float], surface: float, niveaux: int) -> dict:
    ligne = dict.fromkeys(SOMMES, 0.0)
    for t, q in quantites.items():
        ligne[f"quantity_{UNITE.get(t, 'm2')}"] += q
    return {"stage_code": etape, "tasks": len(quantites), "surface_m2": surface, "num_floors": niveaux, **ligne, "delai_jours": np.nan, "effectif_moyen": np.nan, "country": "Madagascar",
            "region": "Analamanga", "building_type": f"maison individuelle (R+{niveaux - 1})", "start_year": 2016, "start_month": 4}


def foret_datee(chantiers: Chantiers, graine: int) -> Pipeline:
    """Forêt apprise sur les chantiers datés. Des valeurs sont effacées au hasard : l'application ne les connaît pas toujours."""
    d, alea = chantiers.generer_dates(CHANTIERS_DATES, graine), np.random.default_rng(graine)
    for c in CHAMPS_DATES:
        d[c] = d[c].astype(float).where(alea.random(len(d)) < 0.6)
    for c in SOMMES:
        d.loc[alea.random(len(d)) < 0.1, c] = 0.0
    d.loc[alea.random(len(d)) < 0.1, SOMMES] = 0.0
    numeriques = [c for c in NUMERIQUES if c != "tasks"] + CHAMPS_DATES
    preparation = ColumnTransformer([("num", "passthrough", numeriques), ("cat", OneHotEncoder(), ["stage_code"])])
    foret = Pipeline([("prep", preparation), ("m", ExtraTreesRegressor(150, min_samples_leaf=5, n_jobs=-1, random_state=graine))])
    foret.fit(d, np.log1p(d.duration_days))
    foret.named_steps["m"].set_params(n_jobs=1)
    return foret


def melange(depart, chantiers: Chantiers, graine: int):
    """Modèle au format de départ : exp(moyenne des logs) des quatre avis."""
    d = chantiers.generer(PROJETS, graine)
    preparation = ColumnTransformer([("num", "passthrough", NUMERIQUES), ("cat", OneHotEncoder(), ["stage_code"])])
    foret = Pipeline([("prep", preparation), ("m", ExtraTreesRegressor(150, min_samples_leaf=5, n_jobs=-1, random_state=graine))])
    foret.fit(d, np.log1p(d.duration_days))
    foret.named_steps["m"].set_params(n_jobs=1)  # une seule ligne par appel dans l'application
    preparation = ColumnTransformer([("surface", FunctionTransformer(np.log), ["surface_m2"]), ("cat", OneHotEncoder(), ["stage_code"])])
    directe = Pipeline([("prep", preparation), ("m", Ridge(0.5))]).fit(chantiers.connus, np.log1p(chantiers.connus.duration_days))
    datee = foret_datee(chantiers, graine)
    modele, vote = copy.deepcopy(depart), VotingRegressor([("depart", depart.regressor_), ("foret", foret), ("directe", directe), ("datee", datee)], weights=[1, 1, 1, 3])
    vote.estimators_ = [modele.regressor_, foret, directe, datee]  # déjà appris : pas de second apprentissage
    modele.regressor_ = vote
    return modele


def etapes_types(chantiers: Chantiers) -> list[dict]:
    """Quantités types par m² de chaque étape : elles servent de repère pour lire le délai d'un chantier."""
    types = []
    for e, taches in ETAPES.items():
        ligne = entree(e, {t: chantiers.quantite(e, t, 1.0) for t in taches}, 1.0, 1)
        types.append({"stage_code": e, "tasks": len(taches), "par_m2": {c: ligne[c] for c in SOMMES}})
    return types


def reglage_delai(chantiers: Chantiers) -> dict:
    """Le chevauchement est le rapport moyen entre la somme des étapes et le délai du chantier."""
    connus = chantiers.reel[(chantiers.reel.project_id != chantiers.sans) & chantiers.reel.delai_jours.notna()]
    par_projet = connus.groupby("project_id").agg(jours=("duration_days", "sum"), delai=("delai_jours", "first"))
    return {"force": FORCE_DELAI, "chevauchement": float(np.exp(np.log(par_projet.jours / par_projet.delai).mean())), "etapes_types": etapes_types(chantiers)}


def facteur_delai(modele, reglage: dict, x: pd.DataFrame, entrees: list[str], delai: float) -> float:
    """Même calcul que `_deadline_factor` dans l'application."""
    if pd.isna(delai):
        return 1.0
    premier = {**x.iloc[0].to_dict(), **dict.fromkeys(CHAMPS_DATES, np.nan)}
    types = pd.DataFrame([
        {**premier, "stage_code": t["stage_code"], "tasks": t["tasks"], **{c: r * premier["surface_m2"] for c, r in t["par_m2"].items()}} for t in reglage["etapes_types"]
    ])
    ecart = delai * reglage["chevauchement"] / modele.predict(types[entrees]).sum()
    return float(np.clip(ecart ** reglage["force"], 0.5, 2))


def bilan(predit: pd.Series, reel: pd.Series) -> dict:
    e = (predit / reel - 1).abs()
    return {**resume(np.log(predit / reel)), "ecart_relatif_median_pct": float(e.median() * 100), "ecart_relatif_moyen_pct": float(e.mean() * 100),
            "a_moins_de_20_pct": int((e < 0.2).sum())}


def main() -> None:
    artefact = charger_depart(DOSSIER, f"{DOSSIER}.joblib")
    depart = artefact["modele"]
    numeriques = artefact["entrees_numeriques"] + CHAMPS_DATES
    entrees = numeriques + artefact["entrees_categorielles"]
    _, _, reel = releves()
    avant, apres = pd.Series(0.0, reel.index), pd.DataFrame(0.0, reel.index, range(TIRAGES))
    sans_correction = pd.Series(0.0, reel.index)
    generes = []
    for projet in reel.project_id.unique():
        chantiers = Chantiers(sans=projet)
        x = pd.DataFrame(chantiers.reelles(projet))
        jours = lambda m: pd.Series(m.predict(x[entrees])).groupby(x.ligne).sum()  # E04+E05 : somme des deux étapes
        avant.update(jours(depart))
        for k in range(TIRAGES):
            modele = melange(depart, chantiers, GRAINE + k)
            facteur = facteur_delai(modele, reglage_delai(chantiers), x, entrees, reel.delai_jours[reel.project_id == projet].iloc[0])
            apres[k] = apres[k].where(reel.project_id != projet, jours(modele) * facteur)
            if k == 0:
                sans_correction.update(jours(modele))
        controle = chantiers.generer(500, 1)
        generes.append([resume(np.log(m.predict(controle[entrees]) / controle.duration_days))["ecart_median_pct"] for m in (depart, modele)])
    retenu = apres[0]
    mesures = {"projets_reels": int(reel.project_id.nunique()), "mesures": len(reel), "avant": bilan(avant, reel.duration_days), "apres": bilan(retenu, reel.duration_days)}
    groupes = {"madagascar_seul": reel.project_id.str.startswith("MG-"), "mesurees_seules": reel.nature == "mesurée", "delai_connu": reel.delai_jours.notna()}
    for nom, choix in {"toutes": reel.duration_days > 0, **groupes}.items():
        scores = {n: bilan(p[choix], reel.duration_days[choix]) for n, p in (("avant", avant), ("sans_correction", sans_correction), ("apres", retenu))}
        mesures[nom] = {"etapes": int(choix.sum()), **scores}
    mesures["autres_tirages_mae_log"] = [resume(np.log(apres[k] / reel.duration_days))["mae_log"] for k in range(TIRAGES)]
    mesures["par_etape"] = [
        {"projet": r.project_id, "etape": r.stage_code, "nature": r.nature, "reel": r.duration_days, "avant": round(avant[i], 1), "sans_correction": round(sans_correction[i], 1), "apres": round(retenu[i], 1)} for i, r in reel.iterrows()
    ]
    mesures["projets_generes_ecart_median_pct"] = dict(zip(("avant", "apres"), np.mean(generes, axis=0).tolist()))
    tous = Chantiers()
    final = melange(depart, tous, GRAINE)
    test = pd.read_csv(DONNEES / DOSSIER / "test.csv").assign(**dict.fromkeys(CHAMPS_DATES, np.nan))
    mesures["planning_calcule_ecart_median_pct"] = {
        nom: resume(np.log(m.predict(test[entrees]) / test.duration_days))["ecart_median_pct"] for nom, m in (("avant", depart), ("apres", final))
    }
    mesures["limite"] = "3 chantiers malgaches sur 9, dont un seul mesuré ; l'effectif n'est connu que pour 10 étapes"
    enregistrer(DOSSIER, f"{DOSSIER}.joblib", {**artefact, "entrees_numeriques": numeriques, "modele": final, "delai": reglage_delai(tous), "algorithme": "boosting + 2 extra_trees + ridge"}, mesures, meilleur(mesures))


if __name__ == "__main__":
    main()
