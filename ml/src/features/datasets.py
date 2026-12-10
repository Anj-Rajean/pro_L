"""Tables d'entraînement ML01–ML06 (§18–§24) et découpage par projet (§28)."""

from __future__ import annotations

import math
import random
from collections.abc import Iterable

import pandas as pd

from features.reference import MATERIALS

SEED = 2026
SPLIT = (0.70, 0.15, 0.15)
MODEL_FOLDERS = {
    "ML01": "ml01_budget",
    "ML02": "ml02_project_duration",
    "ML03": "ml03_project_materials",
    "ML04": "ml04_stage_duration",
    "ML05": "ml05_task_duration",
    "ML06": "ml06_task_materials",
}
MATERIAL_TARGETS = [f"{m.lower()}_{u}" for m, u in zip(MATERIALS.material, MATERIALS.unit.str.replace("³", "3").str.replace("²", "2").str.replace("unité", "u"), strict=True)]
_MATERIAL_COLUMN = dict(zip(MATERIALS.material, MATERIAL_TARGETS, strict=True))


def assign_split(project_ids: Iterable[str], seed: int = SEED) -> dict[str, str]:
    """70 / 15 / 15 par projet, indépendant de l'ordre d'entrée."""
    ids = sorted(set(project_ids))
    random.Random(seed).shuffle(ids)
    n_train = math.floor(len(ids) * SPLIT[0] + 1e-9)
    n_val = math.floor(len(ids) * SPLIT[1] + 1e-9)
    split = {}
    for i, pid in enumerate(ids):
        split[pid] = "train" if i < n_train else "validation" if i < n_train + n_val else "test"
    return split


def _column(projects: pd.DataFrame, name: str, default: object) -> pd.Series:
    if name in projects:
        return projects[name].where(projects[name].notna(), default)
    return pd.Series(default, index=projects.index)


def _project_inputs(projects: pd.DataFrame) -> pd.DataFrame:
    start = pd.to_datetime(projects.project_start_date)
    return pd.DataFrame(
        {
            "id": projects.project_id,
            "project_id": projects.project_id,
            "country": _column(projects, "country", "Inde"),
            "surface_m2": projects.surface_m2.round(2),
            "num_floors": projects.num_floors,
            "building_type": _column(projects, "building_type", "maison individuelle"),
            "city": projects.city,
            "region": projects.state,
            "start_year": start.dt.year,
            "start_month": start.dt.month,
        }
    )


def _materials_wide(task_mats: pd.DataFrame, keys: list[str], missing: float) -> pd.DataFrame:
    """`missing` : 0 pour une tâche (elle ne consomme pas ce matériau), NaN pour un projet (aucune ligne du métré ne le produit)."""
    wide = task_mats.pivot_table(index=keys, columns="material", values="quantity", aggfunc="sum")
    wide = wide.reindex(columns=list(MATERIALS.material)).fillna(missing).rename(columns=_MATERIAL_COLUMN)
    return wide.round(3).reset_index()


def build_model_tables(
    projects: pd.DataFrame, tasks: pd.DataFrame, stages: pd.DataFrame, task_mats: pd.DataFrame, inr_mga: float
) -> dict[str, pd.DataFrame]:
    synthetic = _column(projects, "donnee_synthetique", False).astype(bool)
    # Réel et synthétique découpés séparément : chaque ensemble garde ses 70 / 15 / 15 de projets réels.
    split = {**assign_split(projects.project_id[~synthetic]), **assign_split(projects.project_id[synthetic])}
    is_synthetic = dict(zip(projects.project_id, synthetic, strict=True))
    project_provenance = dict(zip(projects.project_id, projects.provenance, strict=True))
    base = _project_inputs(projects)
    out: dict[str, pd.DataFrame] = {}

    # Coût en roupies et coût d'origine : feuille Projets seulement (cost_mga en découle exactement).
    cost = _column(projects, "cost_mga_direct", float("nan")).astype(float).fillna(projects.cost_inr * inr_mga)
    ml01 = base.assign(cost_mga=cost.round(0).values, provenance=projects.provenance.values)
    out["ML01"] = ml01[ml01.cost_mga.notna()]

    has_duration = projects.estimated_duration_months.notna().values
    out["ML02"] = base[has_duration].assign(
        duration_months=projects.estimated_duration_months[has_duration].values,
        cible_apprenable=_column(projects, "duration_learnable", False).astype(bool)[has_duration].values,
        provenance=projects.provenance.replace({"corrige": "public"})[has_duration].values,
    )

    # Pas de surface de toiture en entrée : couverture_m2 en est le produit exact par 1,1 (fuite de cible).
    ml03 = base.assign(
        footprint_m2=(projects.surface_m2 / projects.num_floors).round(2).values,
        side_m_estimated=(projects.surface_m2 / projects.num_floors).pow(0.5).round(2).values,
    )
    ml03 = ml03.merge(_materials_wide(task_mats, ["project_id"], missing=float("nan")), on="project_id", how="inner")
    out["ML03"] = ml03.assign(provenance="derive")

    t = tasks.copy()
    t["unit_group"] = t.work_unit.map({"cum": "m3", "sqm": "m2", "kg": "kg", "meter": "m", "nos": "point"})
    qty = t.pivot_table(index=["project_id", "stage_code"], columns="unit_group", values="work_quantity", aggfunc="sum", fill_value=0.0)
    qty = qty.add_prefix("quantity_").round(3).reset_index()
    ml04 = stages.merge(qty, on=["project_id", "stage_code"], how="left").merge(base.drop(columns="id"), on="project_id")
    ml04.insert(0, "id", ml04.project_id + "-" + ml04.stage_code)
    out["ML04"] = ml04.drop(columns=["es", "ef", "labour_hours"]).assign(provenance="synthetique")

    ml05 = pd.DataFrame(
        {
            "id": tasks.project_id + "-" + tasks.activity_id,
            "project_id": tasks.project_id,
            "stage_code": tasks.stage_code,
            "task_type": tasks.task_code,
            "work_quantity": tasks.work_quantity.round(3),
            "work_unit": tasks.work_unit,
            "work_area": tasks.work_quantity.where(tasks.work_unit == "sqm").round(3),
            "work_volume": tasks.work_quantity.where(tasks.work_unit == "cum").round(3),
            "material_type": tasks.material_type,
            # duration_hours = labour_hours ÷ équipe (hypothèse) : feuille Tâches seulement, pas dans les fichiers d'entraînement.
            "labour_hours": tasks.labour_hours,
            "provenance": "derive",
        }
    )
    out["ML05"] = ml05

    mats = _materials_wide(task_mats, ["project_id", "activity_id"], missing=0.0)
    ml06 = ml05.drop(columns=["labour_hours"]).merge(
        mats.assign(id=mats.project_id + "-" + mats.activity_id).drop(columns=["project_id", "activity_id"]), on="id", how="inner"
    )
    out["ML06"] = ml06

    for name, table in out.items():
        table = table.copy()
        syn = table.project_id.map(is_synthetic).astype(bool)
        if name in ("ML03", "ML05", "ML06"):
            table["provenance"] = table.project_id.map(project_provenance).map(lambda p: p if p in ("synthetique", "mada_these") else "derive")
        table.loc[syn, "provenance"] = "synthetique"
        table["donnee_synthetique"] = syn
        table["split"] = table.project_id.map(split)
        out[name] = table.sort_values("id").reset_index(drop=True)
    return out


_NOT_FEATURES = ("id", "project_id", "split", "provenance", "donnee_synthetique")


def drop_redundant_synthetic(tables: dict[str, pd.DataFrame]) -> tuple[dict[str, pd.DataFrame], dict[str, int]]:
    """Retire les lignes synthétiques identiques (entrées et cible) à une ligne réelle ou à une ligne synthétique
    déjà gardée : le générateur recopie parfois une ligne de métré, ce qui doublonne et fuit entre partitions.
    Les lignes réelles ne sont jamais retirées (deux projets réels peuvent avoir les mêmes quantités)."""
    out, removed = {}, {}
    for name, t in tables.items():
        feat = [c for c in t.columns if c not in _NOT_FEATURES]
        ordered = pd.concat([t[~t.donnee_synthetique], t[t.donnee_synthetique].sort_values(["project_id", "id"])])
        dup = ordered.duplicated(subset=feat, keep="first") & ordered.donnee_synthetique
        removed[name] = int(dup.sum())
        out[name] = ordered[~dup].sort_values("id").reset_index(drop=True)
    return out, removed


def cap_rows(tables: dict[str, pd.DataFrame], n: int) -> dict[str, pd.DataFrame]:
    """Toutes les lignes réelles, complétées par des lignes synthétiques (dans l'ordre des projets) jusqu'à `n` lignes."""
    out = {}
    for name, t in tables.items():
        real = t[~t.donnee_synthetique]
        syn = t[t.donnee_synthetique].sort_values(["project_id", "id"]).head(max(0, n - len(real)))
        out[name] = pd.concat([real, syn]).sort_values("id").reset_index(drop=True)
    return out


_ABSENT = "absente des sources"
_OK = "disponible"
VARIABLES = pd.DataFrame(
    [
        ("identifiant", "id", "", "Identifiant de la ligne (projet, projet-étape ou projet-activité)", "ML01–ML06", _OK),
        ("identifiant", "project_id", "", "Projet d'origine (MG- : mémoire malgache, SY- : synthétique) ; sert au découpage sans fuite", "ML01–ML06", _OK),
        ("information", "donnee_synthetique", "", "Vrai si la ligne est synthétique (générée, pas observée) ; ne pas utiliser en entrée", "ML01–ML06", _OK),
        ("information", "provenance", "", "public, corrige, derive, mada_these ou synthetique", "ML01–ML06", _OK),
        ("information", "cible_apprenable", "", "Vrai si la durée est liée au projet (mémoire ou chemin critique) ; faux pour les durées indiennes", "ML02", _OK),
        ("entrée", "surface_m2", "m²", "Surface bâtie (C02)", "ML01–ML04", _OK),
        ("entrée", "num_floors", "niveaux", "Nombre de niveaux (1 à 5, C03)", "ML01–ML04", _OK),
        ("entrée", "building_type", "", "Type de bâtiment", "ML01–ML04", _OK),
        ("entrée", "country", "", "Pays du projet (Inde ou Madagascar)", "ML01–ML04", _OK),
        ("entrée", "city", "", "Ville", "ML01–ML04", _OK),
        ("entrée", "region", "", "État (Inde) ou région (Madagascar)", "ML01–ML04", _OK),
        ("entrée", "start_year", "année", "Année de démarrage", "ML01–ML04", _OK),
        ("entrée", "start_month", "mois", "Mois de démarrage", "ML02, ML04", _OK),
        ("entrée", "footprint_m2", "m²", "Emprise = surface ÷ niveaux (dérivée)", "ML03", _OK),
        ("entrée", "side_m_estimated", "m", "Côté d'une emprise carrée équivalente (dérivé ; longueur et largeur réelles absentes)", "ML03", _OK),
        ("entrée", "stage_code", "", "Étape standard E02–E05", "ML04, ML05", _OK),
        ("entrée", "quantity_m3 / m2 / kg / m / point", "", "Quantités de travaux de l'étape par unité", "ML04", _OK),
        ("entrée", "task_type", "", "Catégorie technique T01–T12", "ML05, ML06", _OK),
        ("entrée", "work_quantity", "", "Quantité de travaux", "ML05, ML06", _OK),
        ("entrée", "work_unit", "", "Unité de la quantité", "ML05, ML06", _OK),
        ("entrée", "work_area", "m²", "Surface de travaux si l'unité est le m²", "ML05, ML06", _OK),
        ("entrée", "work_volume", "m³", "Volume de travaux si l'unité est le m³", "ML05, ML06", _OK),
        ("entrée", "material_type", "", "Type de matériau ou d'ouvrage", "ML05, ML06", _OK),
        ("information", "workers", "personnes", "Taille d'équipe : hypothèse, aucune source publique", "Tâches", "hypothèse"),
        ("information", "cost_inr", "INR", "Coût résidentiel recalculé (C01, C04, C05)", "Projets", _OK),
        ("cible", "cost_mga", "Ar", "Coût TTC du mémoire (Madagascar), cost_inr × taux INR→MGA (Inde) ou coût synthétique", "ML01", _OK),
        ("information", "cost_inr_original", "INR", "Coût de la source avant corrections", "Projets", _OK),
        ("cible", "duration_months", "mois", "Durée de la source ; non apprenable (aucun lien avec les entrées)", "ML02", _OK),
        ("cible", "duration_days", "jours", "Durée d'étape = enveloppe CPM de ses tâches", "ML04", _OK),
        ("cible", "labour_hours", "h", "Heures de main-d'œuvre (APSR 2021 / DAR E&M)", "ML05", _OK),
        ("information", "duration_hours", "h", "labour_hours ÷ taille d'équipe (hypothèse) ; hors fichiers d'entraînement", "Tâches", "hypothèse"),
        *[("cible", c, "", f"Quantité de {m.lower()}", "ML03, ML06", _OK) for m, c in _MATERIAL_COLUMN.items()],
        *[
            ("entrée", name, "", desc, models, _ABSENT)
            for name, desc, models in [
                ("land_area", "Surface du terrain", "ML01"),
                ("nature_sol", "Nature du sol", "ML01, ML02"),
                ("pente", "Pente du terrain", "ML01, ML02"),
                ("fondation", "Type de fondation", "ML01–ML03"),
                ("structure", "Type de structure", "ML01–ML03"),
                ("toiture_type", "Type de toiture", "ML01–ML03"),
                ("finition", "Niveau de finition", "ML01, ML02"),
                ("chambres / salons / cuisines / sanitaires", "Nombre de pièces", "ML01–ML03"),
                ("accessibilite", "Accessibilité du chantier", "ML02, ML04, ML05"),
                ("complexite", "Complexité", "ML02, ML04, ML05"),
                ("indice_prix", "Indice des prix", "ML01"),
                ("longueur / largeur / hauteur", "Dimensions réelles", "ML03, ML05"),
                ("portes / fenetres", "Nombre de portes et fenêtres", "ML03"),
                ("equipment_type / execution_method", "Équipement et méthode d'exécution", "ML05, ML06"),
                ("team_productivity", "Productivité réelle de l'équipe", "ML05"),
            ]
        ],
    ],
    columns=["type", "name", "unit", "description", "models", "available"],
)


def _expand(models: str) -> str:
    """« ML01–ML04, ML06 » → « ML01, ML02, ML03, ML04, ML06 » : une recherche exacte par modèle."""
    out: list[str] = []
    for part in models.split(", "):
        if "–" in part:
            a, b = (int(x[2:]) for x in part.split("–"))
            out += [f"ML0{n}" for n in range(a, b + 1)]
        else:
            out.append(part)
    return ", ".join(out)


VARIABLES["models"] = VARIABLES.models.map(_expand)


def variables_of(model: str) -> pd.DataFrame:
    return VARIABLES[VARIABLES.models.str.split(", ").map(lambda ms: model in ms)]
