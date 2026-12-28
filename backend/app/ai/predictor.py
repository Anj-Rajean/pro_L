"""Chargement des modèles ML04 à ML07 (joblib) et préparation des entrées comme dans les scripts
d'entraînement. Le projet (prix, durées, matériaux) est prédit par les modèles v2 : app.ai.v2.

Les fichiers .joblib sont des « pickles » : seuls les modèles du dossier configuré sont chargés,
jamais un fichier envoyé par un utilisateur."""

from __future__ import annotations

import math
import threading
from functools import cache
from pathlib import Path
from typing import Any

from app.ai import catalog, quantities, takeoff, v03
from app.ai.schemas import QuantityAiIn, StageAiIn, TaskAiIn
from app.core import clock
from app.core.config import get_settings
from app.core.errors import bad_request

NOTICE = (
    "Estimation indicative produite par des modèles entraînés sur des données majoritairement "
    "synthétiques. Elle ne remplace pas l'expertise d'un professionnel."
)
SCALE_BASIS = (
    "ML05 et ML06 reproduisent un barème de référence (APSR) : leur précision apparente "
    "ne mesure pas des chantiers réels."
)
RECALIBRATED_BASIS = (
    "Les heures sont recalées sur des études de prix malgaches ; les matériaux viennent "
    "d’un barème de référence (APSR). Ce ne sont pas des mesures de chantier."
)
_lock = threading.Lock()


class ModelUnavailableError(Exception):
    """Modèle absent, illisible ou bibliothèques manquantes."""


def models_dir() -> Path:
    configured = get_settings().ml_models_dir
    if configured:
        return Path(configured)
    return Path(__file__).resolve().parents[3] / "models" / "ml_complet"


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
    with _lock:  # un seul chargement à la fois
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


def predict_stage(body: StageAiIn) -> dict[str, Any]:
    """ML04 : durée d'une étape en jours."""
    row = body.model_dump()
    row.update(
        country="Madagascar",
        building_type=catalog.model_building_type(body.building_type, body.num_floors),
        start_year=body.start_year or clock.today().year,
        start_month=body.start_month if body.start_month is not None else math.nan,
    )
    if body.engine == "v03":
        warnings: list[str] = []
        if not 40 <= body.surface_m2 <= 1012.6:
            warnings.append("Surface hors du domaine V03 (40 à 1 012,6 m²).")
        days = v03.predict("ML04", row, warnings)["duration_days"]
        return {"duration_days": round(days, 1), "warnings": warnings, "notice": v03.NOTICE}
    ml04 = load("ML04")
    days = _predict(ml04["modele"], _frame(row), ml04)
    return {
        "duration_days": round(days, 1),
        "warnings": _domain_warnings(body.surface_m2, body.region or "Analamanga"),
        "notice": NOTICE,
    }


def predict_task(body: TaskAiIn) -> dict[str, Any]:
    """ML05 (heures par unité × quantité) et ML06 (consommations par unité × quantité).

    Avec un rendement journalier, durée et heures sont calculées ; ML05 n'est pas utilisé."""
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
    materials = None
    recalibrated = False
    output = body.daily_output
    hours = q / output * body.workers * body.hours_per_day if output else 0.0
    if body.engine == "v03":
        if not output:
            hours = v03.predict("ML05", row)["labour_hours"]
        if body.task_type in catalog.ML06_TASKS:
            materials = [m for m in v03.materials(v03.predict("ML06", row)) if m["quantity"] > 0]
    else:
        frame = _frame(row)
        if not output:
            ml05 = load("ML05")
            hours = _predict(ml05["modele"], frame, ml05) * q
            recalibrated = body.task_type in ml05.get("taches_recalees", ())
        if body.task_type in catalog.ML06_TASKS:
            materials = [m for m in _materials(load("ML06"), frame, q) if m["quantity"] > 0]
    duration = hours / (body.workers * body.hours_per_day)
    checked = "le rendement" if output else "l’effectif"
    if duration > 1000:
        raise bad_request(
            "invalid_duration",
            "La durée dépasse 1 000 jours ouvrés. "
            f"Vérifiez la quantité et {checked} ou scindez la tâche.",
            "daily_output" if output else "work_quantity",
        )
    if round(duration, 1) <= 0 or round(hours, 1) <= 0:
        raise bad_request(
            "invalid_duration",
            "Durée trop courte pour être estimée au dixième de jour. "
            f"Vérifiez la quantité et {checked}.",
            "daily_output" if output else "work_quantity",
        )
    notice = v03.NOTICE if body.engine == "v03" else NOTICE
    if output:
        crew = f"{body.workers} ouvrier{'s' if body.workers > 1 else ''}"
        basis = [
            f"Durée et heures calculées avec votre rendement : {takeoff.number_text(output)} "
            f"{catalog.UNIT_LABEL[unit]} par jour avec {crew}."
        ]
        if materials is None:
            notice = "Calcul à partir de votre rendement, sans modèle."
        else:
            basis.append(
                "Les matériaux viennent d’un barème de référence (APSR), pas de chantiers."
            )
    else:
        basis = [RECALIBRATED_BASIS if recalibrated else SCALE_BASIS]
    return {
        "unit": catalog.UNIT_LABEL[unit],
        "labour_hours": round(hours, 1),
        "duration_days": round(duration, 1),
        "materials": materials,
        "warnings": [
            *basis,
            *([limit] if (limit := catalog.TASK_LIMITS.get(body.task_type)) else []),
        ],
        "notice": notice,
    }


def _rounded(q: float, unit: str) -> float:
    return float(max(1, round(q))) if unit in catalog.WHOLE_UNITS else round(q, 2)


def _measured_quantity(body: QuantityAiIn, values: dict[str, float]) -> dict[str, Any]:
    terms = takeoff.formula(body.task_type, body.stage_code)
    assert terms is not None  # garanti par QuantityAiIn  # noqa: S101
    value, text = takeoff.compute(terms, values)
    unit = catalog.TASK_UNIT[body.task_type]
    if round(value, 2) <= 0:
        raise bad_request(
            "invalid_measurements", "Quantité trop petite. Vérifiez les mesures.", "measurements"
        )
    return {
        "unit": catalog.UNIT_LABEL[unit],
        "quantity": _rounded(value, unit),
        "method": "metre",
        "low": None,
        "high": None,
        "formula": text,
        "projects": 0,
        "warnings": ["Seuls les ouvrages mesurés sont comptés, sans pertes ni chutes."],
        "notice": "Calcul à partir de vos mesures, sans modèle.",
    }


def predict_quantity(body: QuantityAiIn) -> dict[str, Any]:
    """ML07 : formule de métier recalée sur des devis malgaches, avec la fourchette observée.

    Avec les mesures du plan, la quantité est un métré : ML07 n'est pas utilisé."""
    if body.measurements is not None:
        return _measured_quantity(body, body.measurements)
    assert body.surface_m2 is not None  # garanti par QuantityAiIn  # noqa: S101
    ml07 = load("ML07")
    stages = [body.stage_code] if body.stage_code else []
    keys = [f"{s}-{body.task_type}" for s in (*stages, *catalog.TASK_STAGES[body.task_type])]
    found = next((ml07["activites"][k] for k in keys if k in ml07["activites"]), None)
    if found is None:
        raise ModelUnavailableError(f"Tâche {body.task_type} absente du modèle ML07.")
    unit = catalog.TASK_UNIT[body.task_type]
    value, basis = quantities.compute(found, body.surface_m2, body.num_floors, body.inputs)
    spread = math.exp(found["ecart_log"])
    if not math.isfinite(value) or not math.isfinite(spread):
        raise ModelUnavailableError("Prédiction invalide.")

    projects = int(found["projets_reels"])
    low, high = ml07["surface"]
    outside = not low <= body.surface_m2 <= high
    gap = found["ecart_pct"]
    gap_text = f"écart habituel de {gap:.0f} %" if gap is not None else "écart non mesuré"
    return {
        "unit": catalog.UNIT_LABEL[unit],
        "quantity": _rounded(value, unit),
        "method": "devis",
        "low": _rounded(value / spread, unit),
        "high": _rounded(value * spread, unit),
        "formula": basis,
        "projects": projects,
        "warnings": [
            f"Estimé avec {projects} devis malgaches, {gap_text}. La quantité réelle sort de la "
            "fourchette environ une fois sur quatre.",
            *(
                [f"Surface hors des projets étudiés ({low:.0f} à {high:.0f} m²)."]
                if outside
                else []
            ),
        ],
        "notice": NOTICE,
    }
