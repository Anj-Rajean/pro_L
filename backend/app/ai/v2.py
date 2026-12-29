"""Prédictions du projet : prix, durées et quantités (ml_complet), coût des matériaux (ml02_v2),
coûts par poste, 14 étapes et matériaux par étape (relationnel), effectif moyen (règle
main-d'œuvre du référentiel de la plateforme).

Reproduit models/ml_complet/predict.py (validation, arrondis, briques ou parpaings selon le mur,
pas de faux plafond en économique, bon de commande) sans exécuter de code du dossier models/ :
seuls les fichiers .joblib du dossier configuré sont chargés (pickles de confiance). Aucune valeur
n'est complétée : chaque variable est fournie par l'utilisateur ou par une correspondance
explicite listée dans « adaptations ».
"""

from __future__ import annotations

import math
import threading
from collections.abc import Mapping
from decimal import Decimal
from functools import cache
from typing import Any

from app.ai import predictor, relational
from app.ai import v2_catalog as v2
from app.ai.predictor import ModelUnavailableError
from app.ai.schemas import AiSimulationIn, ProjectV2In

NOTICE = (
    "Estimation indicative produite par des modèles entraînés sur des données synthétiques. "
    "Elle ne remplace pas l'expertise d'un professionnel."
)
_lock = threading.Lock()


def _gaps() -> str:
    price, duration = predictor.usual_gap("ML01"), predictor.usual_gap("ML02")
    if price is None or duration is None:
        return ""
    return f" Écart habituel : {price} pour le prix, {duration} pour la durée."


class OutOfDomainError(ValueError):
    """Saisie en dehors du domaine d'entraînement des modèles (message, champ)."""

    def __init__(self, message: str, field: str) -> None:
        super().__init__(message)
        self.field = field


def path(code: str) -> Any:
    folder, name = v2.FILES[code]
    return predictor.models_dir() / folder / name


def available(code: str) -> bool:
    return bool(path(code).is_file())


def _check_version(module: str, expected: str) -> None:
    try:
        lib = __import__(module)
    except ImportError as exc:  # pragma: no cover - dépend de l'installation
        raise ModelUnavailableError(f"{module} n'est pas installé.") from exc
    if lib.__version__ != expected:
        raise ModelUnavailableError(
            f"Les modèles exigent {module} {expected} (installé : {lib.__version__})."
        )


@cache
def _load(code: str) -> dict[str, Any]:
    file = path(code)
    if not file.is_file():
        raise ModelUnavailableError(f"Modèle {v2.NAMES[code]} introuvable.")
    import joblib

    if code == v2.PROJECT:
        _check_version("xgboost", v2.XGBOOST_VERSION)
    else:
        _check_version("lightgbm", v2.LIGHTGBM_VERSION)
    artefact = joblib.load(file)  # nosec B301 - fichier local de confiance (dossier models/)
    key = "model_prix" if code == v2.PROJECT else "modeles"
    if not isinstance(artefact, dict) or key not in artefact:
        raise ModelUnavailableError(f"Fichier du modèle {v2.NAMES[code]} inattendu.")
    _check_categories(code, artefact)
    return artefact


def _check_categories(code: str, artefact: dict[str, Any]) -> None:
    """Les valeurs proposées par l'application doivent être exactement celles du modèle."""
    cats: dict[str, list[str]] = artefact["categories"]
    if code == v2.PROJECT:
        expected = {k: set(v) for k, v in v2.CHOICES.items()}
        expected["region"] = {v2.model_region(r) for r in v2.REGIONS}
        for field, values in expected.items():
            known = set(cats.get(field, []))
            # Les régions de l'application doivent toutes exister dans le modèle.
            ok = values <= known if field == "region" else values == known
            if not ok:
                raise ModelUnavailableError(f"Valeurs de « {field} » différentes du modèle.")
        if list(artefact["quantites"]) != list(v2.QUANTITIES):
            raise ModelUnavailableError("Quantités du modèle différentes de celles attendues.")
    else:
        for field, (_, mapping) in v2.MATERIAL_MAP.items():
            if not set(mapping.values()) <= set(cats.get(field, [])):
                raise ModelUnavailableError(f"Valeurs de « {field} » différentes du modèle.")


def load(code: str) -> dict[str, Any]:
    with _lock:
        return _load(code)


def _row(body: ProjectV2In) -> dict[str, Any]:
    row: dict[str, Any] = body.model_dump()
    # Les modèles n'ont pas appris les années futures. On garde des montants
    # à la dernière année connue et on le signale dans la réponse.
    row["annee"] = min(body.annee, v2.MODEL_REFERENCE_YEAR)
    row["region"] = v2.model_region(body.region)
    row["zone_cyclonique"] = int(row["zone_cyclonique"])
    row["saison_demarrage"] = v2.season(body.mois_demarrage)
    return row


def _quantities(a: dict[str, Any], frame: Any, row: dict[str, Any]) -> dict[str, float]:
    """ML3 et post-traitement de predict.py."""
    surface = float(row["surface_habitable_m2"])
    raw = a["model_materiaux"].predict(frame)[0]
    q = {c: max(0.0, float(v)) * surface for c, v in zip(a["quantites"], raw, strict=True)}
    if row["materiau_mur_principal"] == "brique_cuite":
        q["total_parpaings_pcs"] = 0
    else:
        q["total_briques_cuites_pcs"] = 0
    if row["standing"] == "economique":
        q["total_faux_plafond_m2"] = 0.0
    for k, v in q.items():
        q[k] = math.ceil(v) if k in v2.WHOLE_UNITS else round(v, 2)
    return q


def _purchase_order(q: Mapping[str, float]) -> dict[str, Any]:
    steel = q["total_fer_beton_kg"]
    rebars = [
        {
            "diameter": d,
            "usage": usage,
            "weight_kg": round(steel * share, 1),
            "bars": math.ceil(steel * share / kg),
        }
        for d, (kg, share, usage) in v2.BARS.items()
    ]
    return {
        "rebars": rebars,
        "total_bars": sum(r["bars"] for r in rebars),
        "sand_trucks": math.ceil(q["total_sable_m3"] / v2.TRUCK_M3),
        "gravel_trucks": math.ceil(q["total_gravier_m3"] / v2.TRUCK_M3),
        "tile_glue_bags": math.ceil(q["total_carrelage_m2"] * v2.GLUE_BAGS_PER_M2),
    }


def _material_costs(row: dict[str, Any], surface: float) -> tuple[dict[str, float] | None, str]:
    """ml02_v2 ; None (avec la raison) si une variable n'a pas d'équivalent dans ce modèle."""
    import pandas as pd

    mapped: dict[str, Any] = {
        "annee": row["annee"],
        "surface_habitable_m2": row["surface_habitable_m2"],
        "nb_niveaux": row["nb_niveaux"],
        "region": row["region"],
    }
    for field, (source, mapping) in v2.MATERIAL_MAP.items():
        if row[source] not in mapping:
            label = v2.CHOICES[source][row[source]]
            return None, (
                f"Coût des matériaux non estimé : « {label} » ({v2.LABELS[source].lower()}) "
                "n'existe pas dans le modèle des coûts."
            )
        mapped[field] = mapping[row[source]]
    a = load(v2.MATERIAL_COSTS)
    nums: list[str] = a["variables_numeriques"]
    cats: list[str] = a["variables_categorielles"]
    frame = pd.DataFrame([{v: mapped[v] for v in nums + cats}])
    for v in cats:
        frame[v] = pd.Categorical(frame[v].astype(str), categories=a["categories"][v])
    out: dict[str, float] = {}
    for target, key in v2.MATERIAL_TARGETS.items():
        per_m2 = math.exp(float(a["modeles"][target].predict(frame)[0]))
        if not math.isfinite(per_m2) or per_m2 <= 0:
            raise ModelUnavailableError("Prédiction invalide.")
        out[f"{key}_m2_mga"] = round(per_m2, -2)
        out[f"{key}_mga"] = round(per_m2 * surface, -3)
    return out, ""


def _relational(row: dict[str, Any]) -> tuple[dict[str, Any] | None, str]:
    """Modèle relationnel ; None (avec la raison) hors de son domaine ou s'il n'est pas installé."""
    surface = float(row["surface_habitable_m2"])
    if not relational.MIN_SURFACE <= surface <= relational.MAX_SURFACE:
        return None, (
            "Coûts par poste et planning par étape non estimés : le modèle relationnel couvre "
            f"{relational.MIN_SURFACE} à {relational.MAX_SURFACE} m²."
        )
    try:
        return relational.predict(row), ""
    except ModelUnavailableError as exc:
        return None, f"Coûts par poste et planning par étape indisponibles : {exc}"


def _plain(d: Decimal) -> str:
    """35.0000 → « 35 », 22.5 → « 22,5 » (les valeurs du référentiel ont 4 décimales en base)."""
    return format(d.normalize(), "f").replace(".", ",")


def labour(cost: float, total_days: int, refs: Mapping[str, Decimal]) -> dict[str, Any]:
    """Effectif moyen : même règle que le référentiel (part main-d'œuvre du coût ÷ salaire
    journalier = jours de travail, répartis sur les jours ouvrés de la durée prédite)."""
    share, wage, per_month = (
        refs["labour.share"],
        refs["labour.daily_wage"],
        refs["labour.days_per_month"],
    )
    worker_days = Decimal(str(cost)) * share / 100 / wage
    working_days = max(Decimal(1), Decimal(total_days) * per_month / 30)
    wage_txt = f"{int(wage):,}".replace(",", " ")
    return {
        "workers": max(2, math.ceil(worker_days / working_days)),
        "worker_days": int(worker_days),
        "basis": (
            f"Référentiel de la plateforme : main-d'œuvre {_plain(share)} % du coût, salaire "
            f"journalier {wage_txt} Ar, {_plain(per_month)} jours travaillés par mois."
        ),
    }


def predict_project(
    body: ProjectV2In,
    adaptations: list[str] | None = None,
    refs: Mapping[str, Decimal] | None = None,
) -> dict[str, Any]:
    import pandas as pd

    a = load(v2.PROJECT)
    row = _row(body)
    frame = pd.DataFrame([{v: row[v] for v in a["entrees"]}])
    surface = float(body.surface_habitable_m2)
    # Mêmes règles que predict.py : prix arrondi à 1 000 Ar, durées entières d'au moins 1 jour.
    price_m2 = round(float(a["model_prix"].predict(frame)[0]), -3)
    structural, finishing = (max(1, round(float(v))) for v in a["model_duree"].predict(frame)[0])
    if not (math.isfinite(price_m2) and price_m2 > 0):
        raise ModelUnavailableError("Prédiction invalide.")
    q = _quantities(a, frame, row)
    costs, note = _material_costs(row, surface)
    detail, detail_note = _relational(row)
    cost = int(price_m2 * surface)
    total = structural + finishing
    warnings = [n for n in (note, detail_note) if n]
    if body.annee > v2.MODEL_REFERENCE_YEAR:
        warnings.insert(
            0,
            f"Année {body.annee} : montants exprimés en ariary de {v2.MODEL_REFERENCE_YEAR}, "
            "sans prévision d'inflation. Les durées restent estimées en jours et en mois.",
        )
    return {
        "cost_mga": cost,
        "cost_m2_mga": int(price_m2),
        "duration_structural_days": structural,
        "duration_finishing_days": finishing,
        "duration_total_days": total,
        "duration_months": round(total / 30, 1),
        "quantities": [
            {"code": k, "label": v2.QUANTITIES[k][0], "unit": v2.QUANTITIES[k][1], "quantity": v}
            for k, v in q.items()
            if v > 0
        ],
        "purchase_order": _purchase_order(q),
        "labour": labour(cost, total, refs) if refs is not None else None,
        "material_costs": costs,
        "relational": detail,
        "adaptations": adaptations or [],
        "warnings": warnings,
        "model_version": str(a.get("version", v2.PROJECT)),
        "notice": NOTICE + _gaps(),
    }


def from_characteristics(c: AiSimulationIn) -> tuple[ProjectV2In, list[str]]:
    """Simulation + « Détails du projet » → les 18 variables de ml_complet."""
    if c.region is None:
        raise OutOfDomainError("Indiquez la région : le modèle en a besoin.", "region")
    low, high = v2.BOUNDS["surface_habitable_m2"]
    if not low <= c.surface <= high:
        raise OutOfDomainError(
            f"Le modèle d'IA couvre les surfaces de {low:g} à {high:g} m².", "surface"
        )
    if c.levels > v2.BOUNDS["nb_niveaux"][1]:
        raise OutOfDomainError("Le modèle d'IA couvre 4 niveaux au maximum.", "levels")
    if c.materiau_mur_principal is None and c.construction_type not in v2.WALL_FROM_CLASSIC:
        raise OutOfDomainError(
            "Le modèle d'IA ne connaît que les murs en brique cuite ou en parpaing : "
            "précisez le matériau des murs dans « Détails du projet ».",
            "construction_type",
        )
    notes = ["Le nombre de pièces n'est pas utilisé : le modèle compte chambres et salles d'eau."]
    wall = c.materiau_mur_principal or v2.WALL_FROM_CLASSIC[c.construction_type]
    roof = c.type_toiture or v2.ROOF_FROM_CLASSIC[c.roof_type]
    if c.materiau_mur_principal is None and c.construction_type == "mixte":
        notes.append("Murs : brique cuite (remplissage de l'ossature ; précisez-le si besoin).")
    if c.type_toiture is None and c.roof_type == "tole":
        notes.append("Tôle : tôle bac prélaquée (précisez-la dans les détails si besoin).")
    if c.construction_type == "bois":
        notes.append(
            "Le calcul utilise le matériau des murs choisi et ne modélise pas l’ossature bois."
        )
    body = ProjectV2In(
        **c.details.model_dump(),
        region=c.region,
        surface_habitable_m2=float(c.surface),
        nb_niveaux=c.levels,
        materiau_mur_principal=wall,
        type_toiture=roof,
        standing=c.finish_level,
    )
    return body, notes


def predict_from_characteristics(
    c: AiSimulationIn, refs: Mapping[str, Decimal] | None = None
) -> dict[str, Any]:
    body, notes = from_characteristics(c)
    return predict_project(body, notes, refs)
