"""Chargement des modèles ML04 à ML07 (joblib) et préparation des entrées comme dans les scripts
d'entraînement. Le projet (prix, durées, matériaux) est prédit par les modèles v2 : app.ai.v2.

Les fichiers .joblib sont des « pickles » : seuls les modèles du dossier configuré sont chargés,
jamais un fichier envoyé par un utilisateur."""

from __future__ import annotations

import json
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
from app.projects import cpm

NOTICE = (
    "Estimation indicative produite par des modèles entraînés sur des données majoritairement "
    "synthétiques. Elle ne remplace pas l'expertise d'un professionnel."
)
SCALE = "d’un barème de référence (APSR)"
STUDIES = "d’études de prix malgaches"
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


@cache
def _evaluation() -> dict[str, Any]:
    """Écarts mesurés sur des documents réels ; vide si le fichier manque."""
    try:
        found = json.loads((models_dir() / "evaluation.json").read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return {}
    return found if isinstance(found, dict) else {}


def usual_gap(code: str, key: str | None = None, *, own: bool = False) -> str | None:
    """Écart habituel d'un modèle (« 28 % »), pour l'étape ou la tâche si au moins 5 valeurs.

    `own` : sans assez de valeurs pour la clé, aucun écart, au lieu de celui du modèle entier.
    """
    model = _evaluation().get(code)
    if model is None:
        return None
    detail = model.get("par_cle", {}).get(key)
    if detail and detail["valeurs"] >= 5:
        model = detail
    elif own:
        return None
    return f"{model['ecart_pct']:.0f} %"


def _basis(hours: bool | None, materials: bool | None) -> str:
    """Origine affichée : études malgaches (True), barème (False), valeur absente (None)."""
    parts = [
        f"{label} viennent {STUDIES if studied else SCALE}"
        for label, studied in (("les heures", hours), ("les matériaux", materials))
        if studied is not None
    ]
    if hours is materials:
        parts = [f"les heures et les matériaux viennent {STUDIES if hours else SCALE}"]
    text = " ; ".join(parts)
    return f"{text[0].upper()}{text[1:]}, pas de chantiers."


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


def _deadline_factor(ml04: dict[str, Any], row: dict[str, Any], deadline: int) -> float:
    """Correction de rythme : délai du chantier comparé aux quatre étapes d'un bâtiment type."""
    setting = ml04["delai"]
    unknown = {"delai_jours": math.nan, "effectif_moyen": math.nan}
    typical = sum(
        _predict(
            ml04["modele"],
            _frame(
                {
                    **row,
                    **unknown,
                    "stage_code": stage["stage_code"],
                    "tasks": stage["tasks"],
                    **{k: v * row["surface_m2"] for k, v in stage["par_m2"].items()},
                }
            ),
            ml04,
        )
        for stage in setting["etapes_types"]
    )
    if typical <= 0:
        raise ModelUnavailableError("Prédiction invalide.")
    factor = (max(deadline, 1) * setting["chevauchement"] / typical) ** setting["force"]
    return float(min(max(factor, 0.5), 2.0))


def predict_stage(body: StageAiIn) -> dict[str, Any]:
    """ML04 : durée d'une étape en jours."""
    row = body.model_dump(exclude={"site_start", "site_end", "average_workers"})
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
    notice = NOTICE
    deadline = (
        cpm.working_days(body.site_start, body.site_end)
        if body.site_start and body.site_end
        else None
    )
    row["delai_jours"] = math.nan if deadline is None else deadline
    row["effectif_moyen"] = body.average_workers or math.nan
    days = _predict(ml04["modele"], _frame(row), ml04)
    if deadline is not None:
        days *= _deadline_factor(ml04, row, deadline)
        notice += f" Délai du chantier pris en compte : {deadline} jours ouvrés."
    if body.average_workers:
        notice += " Effectif prévu pris en compte."
    if gap := usual_gap("ML04", body.stage_code):
        notice += f" Écart habituel : {gap}."
    return {
        "duration_days": round(days, 1),
        "warnings": _domain_warnings(body.surface_m2, body.region or "Analamanga"),
        "notice": notice,
    }


def _task_gaps(body: TaskAiIn, materials: bool) -> str:
    """Écarts habituels des heures (sauf rendement saisi) et des matériaux ; aucun pour V03."""
    if body.engine == "v03":
        return ""
    hours_gap = None if body.daily_output else usual_gap("ML05", body.task_type)
    materials_gap = usual_gap("ML06", body.task_type, own=True) if materials else None
    gaps = [
        f"{gap} pour {label}"
        for gap, label in ((hours_gap, "les heures"), (materials_gap, "les matériaux"))
        if gap
    ]
    return f" Écart habituel : {', '.join(gaps)}." if gaps else ""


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
    hours_studied = False
    materials_studied: bool | None = None
    output = body.daily_output
    hours = q / output * body.workers * body.hours_per_day if output else 0.0
    if body.engine == "v03":
        if not output:
            hours = v03.predict("ML05", row)["labour_hours"]
        if body.task_type in catalog.ML06_TASKS:
            materials = [m for m in v03.materials(v03.predict("ML06", row)) if m["quantity"] > 0]
            materials_studied = False
    else:
        frame = _frame(row)
        if not output:
            ml05 = load("ML05")
            hours = _predict(ml05["modele"], frame, ml05) * q
            hours_studied = body.task_type in ml05.get("taches_recalees", ())
        if body.task_type in catalog.ML06_TASKS:
            ml06 = load("ML06")
            materials = [m for m in _materials(ml06, frame, q) if m["quantity"] > 0]
            materials_studied = body.task_type in ml06.get("taches_recalees", ())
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
    notice += _task_gaps(body, bool(materials))
    if output:
        crew = f"{body.workers} ouvrier{'s' if body.workers > 1 else ''}"
        basis = [
            f"Durée et heures calculées avec votre rendement : {takeoff.number_text(output)} "
            f"{catalog.UNIT_LABEL[unit]} par jour avec {crew}."
        ]
        if materials is None:
            notice = "Calcul à partir de votre rendement, sans modèle."
        else:
            basis.append(_basis(None, materials_studied))
    else:
        basis = [_basis(hours_studied, materials_studied)]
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
    if terms is None:  # pragma: no cover — garanti par QuantityAiIn
        raise bad_request(
            "invalid_measurements", "Métré indisponible pour cette tâche.", "task_type"
        )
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
    if body.surface_m2 is None:  # pragma: no cover — garanti par QuantityAiIn
        raise bad_request("surface_required", "Indiquez la surface.", "surface_m2")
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
