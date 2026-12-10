"""Chargement des modèles enregistrés (joblib) et préparation des entrées comme dans les scripts
d'entraînement (fonctions completer et enrichir). Les modèles ne sont jamais modifiés ici.

Les fichiers .joblib sont des « pickles » : seuls les modèles du dossier configuré sont chargés,
jamais un fichier envoyé par un utilisateur."""

from __future__ import annotations

import math
import threading
from datetime import date
from functools import cache
from pathlib import Path
from typing import Any

from app.ai import catalog
from app.ai.schemas import AiSimulationIn, ProjectAiIn, StageAiIn, TaskAiIn
from app.core.config import get_settings

NOTICE = (
    "Estimation indicative produite par des modèles entraînés sur des données majoritairement "
    "synthétiques. Elle ne remplace pas l'expertise d'un professionnel."
)
_lock = threading.Lock()


class ModelUnavailableError(Exception):
    """Modèle absent, illisible ou bibliothèques manquantes."""


def models_dir() -> Path:
    configured = get_settings().ml_models_dir
    if configured:
        return Path(configured)
    return Path(__file__).resolve().parents[3] / "models"


def model_path(code: str) -> Path:
    name = catalog.MODEL_DIRS[code]
    return models_dir() / name / f"{name}.joblib"


def available(code: str) -> bool:
    return model_path(code).is_file()


@cache
def _load(code: str) -> dict[str, Any]:
    path = model_path(code)
    if not path.is_file():
        raise ModelUnavailableError(f"Modèle {code} introuvable.")
    try:
        import joblib
        import sklearn
    except ImportError as exc:  # pragma: no cover - dépend de l'installation
        raise ModelUnavailableError("scikit-learn n'est pas installé.") from exc
    if sklearn.__version__ != catalog.SKLEARN_VERSION:
        raise ModelUnavailableError(
            f"Les modèles exigent scikit-learn {catalog.SKLEARN_VERSION} "
            f"(installé : {sklearn.__version__})."
        )
    artefact = joblib.load(path)  # nosec B301 - fichier local de confiance (dossier models/)
    if not isinstance(artefact, dict) or artefact.get("code") != code:
        raise ModelUnavailableError(f"Fichier du modèle {code} inattendu.")
    return artefact


def load(code: str) -> dict[str, Any]:
    with _lock:  # un seul chargement à la fois (ML05 et ML06 pèsent 65 et 84 Mo)
        return _load(code)


def _frame(row: dict[str, Any]) -> Any:
    import pandas as pd

    return pd.DataFrame([row])


def _predict(model: Any, frame: Any, artefact: dict[str, Any]) -> float:
    cols = artefact["entrees_numeriques"] + artefact["entrees_categorielles"]
    value = float(model.predict(frame[cols])[0])
    if not math.isfinite(value):
        raise ModelUnavailableError("Prédiction invalide.")
    return max(value, 0.0)


def _complete(
    row: dict[str, Any], stats: dict[str, Any]
) -> tuple[dict[str, Any], list[tuple[str, str]]]:
    """completer() des scripts ML01/ML02 : moyenne (numériques) ou mode (catégorielles) du pays."""
    row = dict(row)
    done: list[tuple[str, str]] = []
    count = 0
    for col, values in stats["moyenne"].items():
        if row.get(col) is None or (isinstance(row[col], float) and math.isnan(row[col])):
            value = float(values.get(row["country"], values["global"]))
            row[col] = round(value) if col in ("start_year", "start_month") else value
            done.append((col, f"{row[col]:.2f}".rstrip("0").rstrip(".").replace(".", ",")))
            count += 1
    for col, values in stats["mode"].items():
        current: object = row.get(col)
        if (
            current is None
            or current == catalog.UNKNOWN
            or (isinstance(current, float) and math.isnan(current))
        ):
            row[col] = values.get(row["country"], values["global"])
            done.append((col, str(row[col])))
            count += 1
    row["nb_valeurs_completees"] = count
    row["log_surface"] = math.log(row["surface_m2"])
    row["emprise_m2"] = row["surface_m2"] / row["num_floors"]
    return row, done


def _project_row(body: ProjectAiIn) -> dict[str, Any]:
    row: dict[str, Any] = {
        "surface_m2": body.surface_m2,
        "num_floors": body.num_floors,
        "start_year": body.start_year or date.today().year,
        "start_month": body.start_month,
        "floor_height": body.floor_height if body.floor_height is not None else math.nan,
        "country": "Madagascar",
        "building_type": catalog.model_building_type(body.building_type, body.num_floors),
        "region": body.region or catalog.UNKNOWN,
    }
    for col in catalog.OPTIONAL_CHOICES:
        row[col] = getattr(body, col) or catalog.UNKNOWN
    return row


def _domain_warnings(surface: float, region: str) -> list[str]:
    warnings = []
    low, high = catalog.SURFACE_TRAINED
    if not low <= surface <= high:
        warnings.append(
            f"Surface hors du domaine d'entraînement ({low} à {high} m²) : estimation peu fiable."
        )
    if region not in catalog.TRAINED_REGIONS:
        warnings.append(
            f"La région {region} n'apparaît pas dans les données d'entraînement : "
            "elle est traitée comme une région inconnue."
        )
    return warnings


def _materials(artefact: dict[str, Any], frame: Any, factor: float) -> list[dict[str, Any]]:
    out = []
    for code in artefact["cibles"]:
        label, unit = catalog.MATERIALS[code]
        qty = _predict(artefact["modeles"][code], frame, artefact) * factor
        # Les briques se comptent à l'unité : une fraction de brique n'est que du bruit du modèle.
        qty = round(qty) if unit == "unités" else round(qty, 2)
        out.append({"code": code, "label": label, "unit": unit, "quantity": qty})
    return out


def predict_project(body: ProjectAiIn) -> dict[str, Any]:
    """ML01 (coût au m² × surface), ML02 (durée en mois) et ML03 (quantités au m² × surface)."""
    ml01, ml02, ml03 = load("ML01"), load("ML02"), load("ML03")
    base = _project_row(body)

    row01, done01 = _complete(base, ml01["completion"])
    cost_m2 = _predict(ml01["modele"], _frame(row01), ml01)
    row02, done02 = _complete(base, ml02["completion"])
    duration = _predict(ml02["modele"], _frame(row02), ml02)

    # ML03 n'a pas de complétion des listes : « inconnu » n'y figure que sur des lignes synthétiques
    # d'IOLTY. Il reçoit donc les choix complétés de ML01, ceux affichés à l'utilisateur ; les
    # nombres manquants restent vides, remplacés par son propre imputeur (comme dans le script).
    row03 = {
        **base,
        **{k: row01[k] for k in (*catalog.OPTIONAL_CHOICES, "region")},
        "footprint_m2": body.surface_m2 / body.num_floors,
        "wall_thickness_m": body.wall_thickness_m,
    }
    row03["side_m_estimated"] = math.sqrt(row03["footprint_m2"])
    materials = _materials(ml03, _frame(row03), body.surface_m2)

    completed = dict(done02 + done01)  # ML01 en dernier : ce sont aussi les valeurs de ML03
    return {
        "cost_m2_mga": round(cost_m2),
        "cost_mga": round(cost_m2 * body.surface_m2),
        "duration_months": round(duration, 1),
        "materials": materials,
        "completed": [
            {
                "field": catalog.FIELD_LABELS.get(f, f),
                "value": catalog.OPTIONAL_CHOICES.get(f, {}).get(v, v),
            }
            for f, v in completed.items()
        ],
        "warnings": _domain_warnings(body.surface_m2, row01["region"]),
        "notice": NOTICE,
    }


def predict_stage(body: StageAiIn) -> dict[str, Any]:
    """ML04 : durée d'une étape en jours."""
    ml04 = load("ML04")
    row = body.model_dump()
    row.update(
        country="Madagascar",
        building_type=catalog.model_building_type(body.building_type, body.num_floors),
        start_year=body.start_year or date.today().year,
        start_month=body.start_month if body.start_month is not None else math.nan,
    )
    days = _predict(ml04["modele"], _frame(row), ml04)
    return {
        "duration_days": round(days, 1),
        "warnings": _domain_warnings(body.surface_m2, body.region or "Analamanga"),
        "notice": NOTICE,
    }


def predict_task(body: TaskAiIn) -> dict[str, Any]:
    """ML05 (heures par unité × quantité) et ML06 (consommations par unité × quantité)."""
    ml05 = load("ML05")
    unit = catalog.TASK_UNIT[body.task_type]
    q = body.work_quantity
    row = {
        "work_quantity": q,
        "work_area": q if unit == "sqm" else math.nan,
        "work_volume": q if unit == "cum" else math.nan,
        "stage_code": body.stage_code,
        "task_type": body.task_type,
        "work_unit": unit,
        "material_type": body.material_type,
    }
    frame = _frame(row)
    hours = _predict(ml05["modele"], frame, ml05) * q
    materials = None
    if body.task_type in catalog.ML06_TASKS:
        materials = [m for m in _materials(load("ML06"), frame, q) if m["quantity"] > 0]
    return {
        "unit": catalog.UNIT_LABEL[unit],
        "labour_hours": round(hours, 1),
        "duration_days": round(hours / (body.workers * body.hours_per_day), 1),
        "materials": materials,
        "warnings": [
            "ML05 et ML06 reproduisent un barème de référence (APSR) : leur précision apparente "
            "ne mesure pas des chantiers réels."
        ],
        "notice": NOTICE,
    }


# Simulation classique → entrées des modèles. Ce qui n'a pas d'équivalent est dit à l'utilisateur.
_STRUCTURE = {
    "maconnerie_briques": ("maconnerie", "brique_cuite"),
    "beton_arme": ("beton_arme", None),
    "bois": ("bois", "bois"),
    "mixte": ("beton_arme", "brique_cuite"),
}
_ROOF = {"tole": "inclinee", "tuiles": "inclinee", "dalle": "plate"}
_FINISH = {"economique": "economique", "standard": "standard", "haut_standing": "haut_de_gamme"}
MIN_SURFACE = 20


def from_characteristics(c: AiSimulationIn) -> tuple[ProjectAiIn, list[str]]:
    """Traduit les caractéristiques de la simulation classique pour ML01, ML02 et ML03."""
    if c.surface < MIN_SURFACE:
        raise ValueError(f"Les modèles d'IA demandent au moins {MIN_SURFACE} m².")
    structure, walls = _STRUCTURE[c.construction_type]
    notes = ["Le nombre de pièces n'est pas utilisé par les modèles d'IA."]
    if c.construction_type == "mixte":
        notes.append("« Mixte » est traité comme une ossature en béton armé avec murs en briques.")
    if c.roof_type in ("tole", "tuiles"):
        notes.append("Tôle ou tuiles : les modèles ne distinguent qu'une toiture inclinée.")
    body = ProjectAiIn(
        surface_m2=float(c.surface),
        num_floors=c.levels,
        region=c.region,
        structure_type=structure,
        wall_material=walls,
        roof_type=_ROOF[c.roof_type],
        finishing_level=_FINISH[c.finish_level],
        start_month=c.start_month,
        floor_height=c.floor_height,
        foundation_type=c.foundation_type,
        terrain_slope=c.terrain_slope,
        site_accessibility=c.site_accessibility,
    )
    return body, notes


def predict_from_characteristics(c: AiSimulationIn) -> dict[str, Any]:
    body, notes = from_characteristics(c)
    return {**predict_project(body), "adaptations": notes}
