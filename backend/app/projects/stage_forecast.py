"""Prévision par étape du projet, tirée du modèle relationnel (14 étapes).

Lecture seule : les 14 étapes du modèle sont rapprochées des étapes du planning par leur nom, sans
modifier aucune durée. Elle couvre notamment les études, absentes de ML04. Le modèle ne connaît pas
la réception : cette étape reste sans prévision."""

from __future__ import annotations

import re
import unicodedata
import uuid
from typing import Any

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.ai import predictor, relational
from app.ai import v2_catalog as v2
from app.auth.deps import AuthContext
from app.construction.models import ConstructionRequest
from app.core import clock
from app.core.errors import AppError, bad_request
from app.core.schemas import OutputModel
from app.projects import estimates
from app.projects.models import Stage

# Étape du modèle : mots d'une étape dédiée, puis étape générale qui la contient.
KEYWORDS: dict[str, tuple[tuple[str, ...], tuple[str, ...]]] = {
    "E01": (("etude", "conception", "permis"), ()),
    "E02": (("preparation", "implantation"), ("terrassement", "fondation", "infrastructure")),
    "E03": (("terrassement", "fouille"), ("fondation", "infrastructure")),
    "E04": (("fondation", "infrastructure", "soutenement"), ()),
    "E05": (("soubassement", "dallage"), ("fondation", "infrastructure")),
    "E06": (("elevation", "gros oeuvre", "superstructure", "maconnerie"), ()),
    "E07": (("charpente", "couverture", "toiture"), ("gros oeuvre",)),
    "E08": (("menuiserie", "ferronnerie"), ("second oeuvre",)),
    "E09": (("electricite", "plomberie", "reseaux"), ("second oeuvre",)),
    "E10": (("enduit",), ("second oeuvre",)),
    "E11": (("faux plafond", "plafond", "isolation"), ("second oeuvre",)),
    "E12": (("carrelage", "revetement", "faience"), ("finition",)),
    "E13": (("peinture",), ("finition",)),
    "E14": (("vrd", "amenagement"), ()),
}
# Informations du modèle que le dossier ne contient pas : valeurs de la maison de référence.
ASSUMED = (
    "nature_sol",
    "acces_chantier",
    "distance_route_carrossable_m",
    "distance_depot_materiaux_km",
    "zone_cyclonique",
    "installation_solaire",
    "autonomie_eau",
)


class ForecastMaterialOut(OutputModel):
    code: str
    name: str
    unit: str
    quantity: float
    cost_mga: float


class ForecastStageOut(OutputModel):
    stage_id: uuid.UUID
    name: str
    sources: list[str]
    days: int | None
    planned_days: int | None
    materials: list[ForecastMaterialOut]
    materials_cost_mga: float


class ForecastUnmatchedOut(OutputModel):
    label: str
    days: int


class ForecastCostOut(OutputModel):
    label: str
    amount_mga: float


class ProjectForecastOut(OutputModel):
    stages: list[ForecastStageOut]
    unmatched: list[ForecastUnmatchedOut]
    calendar_days: int
    costs: list[ForecastCostOut]
    total_mga: float
    assumptions: list[str]
    warnings: list[str]
    model_version: str
    notice: str


def _normalize(text: str) -> str:
    plain = unicodedata.normalize("NFD", text.lower().replace("œ", "oe"))
    return " " + re.sub(r"[^a-z0-9]+", " ", plain.encode("ascii", "ignore").decode()).strip()


def match_stages(names: list[str]) -> dict[str, int]:
    """Étape du modèle → position de l'étape du planning qui la contient."""
    normalized = [_normalize(n) for n in names]
    out: dict[str, int] = {}
    for code, groups in KEYWORDS.items():
        for words in groups:
            found = next(
                (i for i, n in enumerate(normalized) if any(f" {w}" in n for w in words)), None
            )
            if found is not None:
                out[code] = found
                break
    return out


def _row(request: ConstructionRequest, year: int, month: int) -> dict[str, Any]:
    surface = float(request.surface)
    if not request.region:
        raise bad_request("out_of_domain", "La région du projet n’est pas renseignée.", "region")
    if not relational.MIN_SURFACE <= surface <= relational.MAX_SURFACE:
        raise bad_request(
            "out_of_domain",
            f"Le modèle couvre {relational.MIN_SURFACE} à {relational.MAX_SURFACE} m².",
            "surface",
        )
    if request.levels > v2.BOUNDS["nb_niveaux"][1]:
        raise bad_request("out_of_domain", "Le modèle couvre 4 niveaux au maximum.", "levels")
    region = v2.model_region(request.region)
    return {
        **v2.DEFAULTS,
        "region": region,
        "surface_habitable_m2": surface,
        "nb_niveaux": request.levels,
        "standing": request.finish_level,
        "annee": min(year, v2.MODEL_REFERENCE_YEAR),
        "mois_demarrage": month,
        # Le modèle relationnel choisit lui-même le mur selon la région.
        "materiau_mur_principal": relational.wall_assumed(region),
    }


def _assumption(field: str) -> str:
    value = v2.DEFAULTS[field]
    if field == "zone_cyclonique":
        text = "oui" if value else "non"
    else:
        text = v2.CHOICES.get(field, {}).get(str(value), str(value))
    return f"{v2.LABELS[field]} : {text}"


def project_forecast(db: Session, auth: AuthContext, project_id: uuid.UUID) -> ProjectForecastOut:
    project = estimates._read(db, auth, project_id)
    request = db.get_one(ConstructionRequest, project.request_id)
    start = project.start_date or clock.today()
    row = _row(request, start.year, start.month)
    try:
        result = relational.predict(row)
    except predictor.ModelUnavailableError as exc:
        raise AppError(503, "model_unavailable", str(exc)) from exc

    stages = list(
        db.scalars(select(Stage).where(Stage.project_id == project.id).order_by(Stage.position))
    )
    matched = match_stages([s.name for s in stages])
    days = {s["code"]: s["days"] for s in result["stages"]}
    out = []
    for i, stage in enumerate(stages):
        codes = [c for c in days if matched.get(c) == i]
        materials: dict[str, dict[str, Any]] = {}
        for m in result["materials"]:
            if m["stage_code"] in codes:
                line = materials.setdefault(
                    m["code"],
                    {**{k: m[k] for k in ("code", "name", "unit")}, "quantity": 0, "cost_mga": 0},
                )
                line["quantity"] = round(line["quantity"] + m["quantity"], 2)
                line["cost_mga"] += m["cost_mga"]
        planned = estimates._stage_snapshot(db, stage, 0).get("comparison", {}).get("working_days")
        out.append(
            ForecastStageOut(
                stage_id=stage.id,
                name=stage.name,
                sources=[relational.STAGES[c] for c in codes],
                days=sum(days[c] for c in codes) if codes else None,
                planned_days=planned,
                materials=[ForecastMaterialOut(**m) for m in materials.values()],
                materials_cost_mga=sum(m["cost_mga"] for m in materials.values()),
            )
        )
    wall = v2.CHOICES["materiau_mur_principal"][row["materiau_mur_principal"]]
    warnings = list(result["warnings"])
    if request.roof_type != "tole":
        warnings.append(
            "Le modèle ne compte qu'une couverture en tôle : charpente et couverture à revoir."
        )
    return ProjectForecastOut(
        stages=out,
        unmatched=[
            ForecastUnmatchedOut(label=relational.STAGES[c], days=d)
            for c, d in days.items()
            if c not in matched and d > 0
        ],
        calendar_days=result["calendar_days"],
        costs=[
            ForecastCostOut(**{k: c[k] for k in ("label", "amount_mga")}) for c in result["costs"]
        ],
        total_mga=result["total_mga"],
        assumptions=[f"{v2.LABELS['materiau_mur_principal']} : {wall}", *map(_assumption, ASSUMED)],
        warnings=warnings,
        model_version=result["model_version"],
        notice=predictor.NOTICE,
    )
