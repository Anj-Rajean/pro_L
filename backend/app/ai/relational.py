"""Modèle relationnel Madagascar (models/ml_complet/relationnel) : coûts par poste, durée des 14
étapes (E01 études et permis à part) et matériaux par étape avec leur prix unitaire régional.

Reproduit relationnel/predict.py sans exécuter de code du dossier models/ : les quantités de
chaque étape (entrées du modèle de durée) et les prix unitaires sont les formules recopiées de
etapes_ml05.py, generate_tables.py et chaine_complete.py ; seul modeles_mada.joblib est chargé.
"""

from __future__ import annotations

import math
import threading
from functools import cache
from typing import Any

from app.ai import predictor
from app.ai import v2_catalog as v2
from app.ai.predictor import ModelUnavailableError

LIGHTGBM_VERSION = "4.7.0"
FILE = ("relationnel", "modeles_mada.joblib")
NAME = "Coûts par poste, 14 étapes et matériaux par étape (relationnel)"
MIN_SURFACE, MAX_SURFACE = 45, 500

STAGES = {
    "E01": "Études et permis",
    "E02": "Préparation et implantation",
    "E03": "Terrassement et fouilles",
    "E04": "Fondations et soutènement",
    "E05": "Soubassement et dallage RDC",
    "E06": "Élévation gros œuvre et dalles d'étage",
    "E07": "Charpente et couverture",
    "E08": "Menuiseries extérieures et ferronnerie",
    "E09": "Réseaux encastrés électricité et plomberie",
    "E10": "Enduits intérieurs et extérieurs",
    "E11": "Faux plafonds et isolation",
    "E12": "Revêtements de sols et faïence",
    "E13": "Peinture, menuiserie intérieure et équipements",
    "E14": "VRD, clôture et aménagements extérieurs",
}
TASKS = {"E01": 3, "E02": 3, "E03": 4, "E04": 4, "E05": 3, "E06": 6, "E07": 4, "E08": 3,
         "E09": 4, "E10": 4, "E11": 2, "E12": 3, "E13": 5, "E14": 4}  # fmt: skip
COSTS = {
    "total_civil_cost_mga": "Gros œuvre",
    "total_electrical_cost_mga": "Électricité",
    "total_plumbing_cost_mga": "Plomberie",
    "total_finishing_cost_mga": "Finitions",
}
# code : (nom, unité, prix de base Antananarivo 2026 en Ar)
MATERIALS: dict[str, tuple[str, str, int]] = {
    "MAT_CIM": ("Ciment 50 kg", "sacs", 41_000),
    "MAT_FER": ("Fer à béton HA6 à HA12", "kg", 5_200),
    "MAT_BRI": ("Brique cuite artisanale", "pièces", 110),
    "MAT_PAR": ("Parpaing creux", "pièces", 3_500),
    "MAT_SAB": ("Sable de rivière", "m³", 38_000),
    "MAT_GRA": ("Gravier concassé", "m³", 90_000),
    "MAT_MOE": ("Moellons", "m³", 55_000),
    "MAT_BOI": ("Bois de charpente et coffrage", "m³", 850_000),
    "MAT_TOL": ("Tôle bac ou galvanisée", "m²", 36_000),
    "MAT_CAR": ("Carrelage grès cérame", "m²", 40_000),
    "MAT_PEI": ("Peinture intérieure et extérieure", "litres", 18_000),
}
# Étapes où chaque matériau est utilisé (generate_tables.py, REPARTITION).
MATERIAL_STAGES: dict[str, tuple[str, ...]] = {
    "MAT_CIM": ("E03", "E04", "E05", "E06", "E10", "E12"),
    "MAT_FER": ("E03", "E04", "E05", "E06"),
    "MAT_BRI": ("E05", "E06", "E14"),
    "MAT_PAR": ("E05", "E06", "E14"),
    "MAT_SAB": ("E04", "E05", "E06", "E10", "E12"),
    "MAT_GRA": ("E04", "E05", "E06"),
    "MAT_MOE": ("E03", "E05", "E14"),
    "MAT_BOI": ("E06", "E07"),
    "MAT_TOL": ("E07",),
    "MAT_CAR": ("E12",),
    "MAT_PEI": ("E13",),
}
# Indice de prix régional (chaine_complete.py, REGIONS) et inflation annuelle depuis 2026.
PRICE_INDEX = {
    "Analamanga": 1.00, "Vakinankaratra": 0.88, "Itasy": 0.90, "Bongolava": 0.94,
    "Amoron_i_Mania": 0.90, "Haute_Matsiatra": 0.92, "Atsinanana": 1.18, "Analanjirofo": 1.28,
    "Ambatosoa": 1.42, "Alaotra_Mangoro": 1.05, "Vatovavy": 1.22, "Fitovinany": 1.22,
    "Atsimo_Atsinanana": 1.25, "Sava": 1.32, "Diana": 1.45, "Boeny": 1.15, "Sofia": 1.22,
    "Betsiboka": 1.18, "Melaky": 1.40, "Menabe": 1.20, "Atsimo_Andrefana": 1.18, "Anosy": 1.30,
    "Androy": 1.32, "Ihorombe": 1.15,
}  # fmt: skip
INFLATION, REFERENCE_YEAR = 0.075, 2026
EAST_FORESTS = {"Atsinanana", "Analanjirofo", "Ambatosoa", "Sava", "Alaotra_Mangoro", "Vatovavy",
                "Fitovinany", "Atsimo_Atsinanana"}  # fmt: skip
# Le modèle suppose des murs en brique cuite sur les hautes terres, en parpaing ailleurs.
HIGHLANDS = {"Analamanga", "Vakinankaratra", "Itasy", "Bongolava", "Amoron_i_Mania",
             "Haute_Matsiatra"}  # fmt: skip
_lock = threading.Lock()


def path() -> Any:
    return predictor.models_dir() / FILE[0] / FILE[1]


def available() -> bool:
    return bool(path().is_file())


@cache
def _load() -> dict[str, Any]:
    file = path()
    if not file.is_file():
        raise ModelUnavailableError(f"Modèle {NAME} introuvable.")
    import joblib
    import lightgbm

    if lightgbm.__version__ != LIGHTGBM_VERSION:
        raise ModelUnavailableError(
            f"Les modèles exigent lightgbm {LIGHTGBM_VERSION} (installé : {lightgbm.__version__})."
        )
    a = joblib.load(file)  # nosec B301 - fichier local de confiance (dossier models/)
    if not isinstance(a, dict) or not {"model_ml04", "model_ml06", "models_cout"} <= set(a):
        raise ModelUnavailableError(f"Fichier du modèle {NAME} inattendu.")
    _check_categories(a)
    return a


def _check_categories(a: dict[str, Any]) -> None:
    cats: dict[str, list[str]] = a["categories"]
    expected: dict[str, set[str]] = {
        f: set(v2.CHOICES[f])
        for f in (
            "standing",
            "nature_sol",
            "acces_chantier",
            "installation_solaire",
            "autonomie_eau",
        )
    }
    expected["stage_code"] = set(STAGES)
    expected["material_code"] = set(MATERIALS)
    expected["region"] = set(PRICE_INDEX)
    for field, values in expected.items():
        if set(cats.get(field, [])) != values:
            raise ModelUnavailableError(
                f"Valeurs de « {field} » différentes du modèle relationnel."
            )
    if not {v2.model_region(r) for r in v2.REGIONS} <= set(PRICE_INDEX):
        raise ModelUnavailableError("Régions de l'application absentes du modèle relationnel.")
    if list(a["COUTS"]) != list(COSTS):
        raise ModelUnavailableError("Postes de coût du modèle relationnel inattendus.")


def load() -> dict[str, Any]:
    with _lock:
        return _load()


def _stage_rows(p: dict[str, Any]) -> list[dict[str, Any]]:
    """Quantités de chaque étape (etapes_ml05.py, etapes) : entrées du modèle de durée."""
    s, n, st = p["surface_m2"], p["num_floors"], p["standing"]
    soil, footprint = p["nature_sol"], s / n
    retaining = soil in v2.SLOPES
    eco = st == "economique"
    points_e08 = int(s * 0.14)
    q: dict[str, dict[str, float]] = {
        "E01": {"m2": s},
        "E02": {"m2": s * 1.5},
        "E03": {
            "m3": footprint * 0.45 + (footprint * 0.25 if retaining else 0),
            "kg": footprint * 4.0 if retaining else 0,
        },
        "E04": {
            "m3": footprint * 0.35 * (1.6 if soil == "remblai_riziere" else 1),
            "kg": footprint * 0.35 * 65,
        },
        "E05": {"m3": footprint * 0.25, "m2": footprint},
        "E06": {"m2": s * 2.4, "m3": s * 0.22, "kg": s * 24},
        "E07": {"m2": footprint * 1.32, "m": footprint * 1.32 * 1.8},
        "E08": {"pt": points_e08, "m2": points_e08 * 1.8},
        "E09": {"m": s * 2.2, "pt": int(s * 0.35)},
        "E10": {"m2": s * 3.1, "m3": s * 3.1 * 0.02},
        "E11": {"m2": 0.0 if eco else s * 0.85},
        "E12": {"m2": s * (0.35 if eco else 1.15)},
        "E13": {"m2": s * 3.1, "pt": int(s * 0.25)},
        "E14": {"m": 45.0, "m2": 60.0, "m3": 12.0},
    }
    return [
        {
            **p,
            "stage_code": code,
            "tasks": TASKS[code],
            "quantity_kg": q[code].get("kg", 0.0),
            "quantity_m": q[code].get("m", 0.0),
            "quantity_m2": q[code].get("m2", 0.0),
            "quantity_m3": q[code].get("m3", 0.0),
            "quantity_point": q[code].get("pt", 0),
        }
        for code in STAGES
    ]


def _frame(rows: list[dict[str, Any]], nums: list[str], cats: list[str], a: dict[str, Any]) -> Any:
    import pandas as pd

    frame = pd.DataFrame([{c: r[c] for c in nums + cats} for r in rows])
    for c in cats:
        frame[c] = pd.Categorical(frame[c].astype(str), categories=a["categories"][c])
    return frame


def unit_price(code: str, p: dict[str, Any]) -> float:
    """Prix unitaire régional (generate_tables.py, prix_unitaire)."""
    base: float = MATERIALS[code][2] * PRICE_INDEX[p["region"]]
    base *= (1 + INFLATION) ** (p["start_year"] - REFERENCE_YEAR)
    if code == "MAT_BOI" and p["region"] in EAST_FORESTS:
        base *= 0.80
    if code == "MAT_BRI" and p["start_month"] in v2.RAINY_MONTHS:
        base *= 1.30
    return base


def wall_assumed(region: str) -> str:
    return "brique_cuite" if region in HIGHLANDS else "parpaing_creux"


def predict(row: dict[str, Any]) -> dict[str, Any]:
    """row : variables de ml_complet (région au format du modèle) plus mois et distances."""
    import numpy as np

    a = load()
    s = float(row["surface_habitable_m2"])
    p: dict[str, Any] = {
        "region": row["region"],
        "surface_m2": s,
        "num_floors": int(row["nb_niveaux"]),
        "start_year": int(row["annee"]),
        "start_month": int(row["mois_demarrage"]),
        "standing": row["standing"],
        "nature_sol": row["nature_sol"],
        "acces_chantier": row["acces_chantier"],
        "distance_route_carrossable_m": float(row["distance_route_carrossable_m"]),
        "distance_depot_materiaux_km": float(row["distance_depot_materiaux_km"]),
        "zone_cyclonique": int(row["zone_cyclonique"]),
        "installation_solaire": row["installation_solaire"],
        "autonomie_eau": row["autonomie_eau"],
    }
    p["saison_pluies"] = int(p["start_month"] in v2.RAINY_MONTHS)

    # Durée de chaque étape (jours entiers, pas de faux plafond en économique).
    stage_rows = _stage_rows(p)
    raw = np.clip(
        a["model_ml04"].predict(_frame(stage_rows, a["F04_NUM"], a["F04_CAT"], a)), 0, None
    )
    days = {r["stage_code"]: int(np.round(d)) for r, d in zip(stage_rows, raw, strict=True)}
    if p["standing"] == "economique":
        days["E11"] = 0
    works = sum(d for code, d in days.items() if code != "E01")
    calendar = works * (0.75 if p["num_floors"] == 1 else 0.80)

    # Matériaux par étape : quantité prédite par m² × surface, prix unitaire régional.
    wall = wall_assumed(p["region"])
    skip = "MAT_PAR" if wall == "brique_cuite" else "MAT_BRI"
    mat_rows = [
        {**p, "stage_code": stage, "material_code": code}
        for code, stages in MATERIAL_STAGES.items()
        if code != skip
        for stage in stages
    ]
    mat_cats: list[str] = a["F06_CAT"]
    mat_nums: list[str] = [*a["PROJET_NUM"], "saison_pluies"]
    per_m2 = np.expm1(a["model_ml06"].predict(_frame(mat_rows, mat_nums, mat_cats, a))) * s
    # Recalage de l'acier, du carrelage et de la toiture sur des devis malgaches (installer.py).
    factors: dict[str, float] = a.get("facteurs_materiaux", {})
    materials = []
    for r, raw_qty in zip(mat_rows, per_m2, strict=True):
        code = r["material_code"]
        qty = float(raw_qty) * factors.get(code, 1.0)
        price = round(unit_price(code, p))
        materials.append(
            {
                "stage_code": r["stage_code"],
                "stage_label": STAGES[r["stage_code"]],
                "code": code,
                "name": MATERIALS[code][0],
                "unit": MATERIALS[code][1],
                "quantity": round(float(qty), 2),
                "unit_price_mga": price,
                "cost_mga": round(float(qty) * price, -2),
            }
        )
    materials.sort(key=lambda m: m["stage_code"])

    # Coûts par poste (au m², en log) multipliés par la surface.
    cost_nums: list[str] = [*a["PROJET_NUM"], "saison_pluies"]
    cost_frame = _frame([p], cost_nums, a["PROJET_CAT"], a)
    amounts = {k: math.exp(float(a["models_cout"][k].predict(cost_frame)[0])) * s for k in COSTS}
    if not all(math.isfinite(v) and v > 0 for v in amounts.values()):
        raise ModelUnavailableError("Prédiction invalide.")
    total = sum(amounts.values())

    warnings = []
    if row["materiau_mur_principal"] != wall:
        warnings.append(
            "Matériaux par étape : ce modèle compte des murs en "
            f"{v2.CHOICES['materiau_mur_principal'][wall].lower()} dans cette région."
        )
    return {
        "costs": [
            {"code": k, "label": label, "amount_mga": round(amounts[k], -3)}
            for k, label in COSTS.items()
        ],
        "total_mga": round(total, -3),
        "cost_m2_mga": round(total / s, -3),
        "admin_days": days["E01"],
        "works_days": works,
        "calendar_days": round(calendar),
        "calendar_months": round(calendar / 30, 1),
        "stages": [{"code": c, "label": STAGES[c], "days": d} for c, d in days.items()],
        "materials": materials,
        "materials_cost_mga": round(sum(m["cost_mga"] for m in materials), -3),
        "warnings": warnings,
        "model_version": str(a.get("version", "relationnel")),
    }
