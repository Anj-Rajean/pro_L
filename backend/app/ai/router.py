"""Routes des prédictions : projet (modèles v2), étapes et tâches (ML04 à ML07). Elles ne font que calculer : aucune tâche, étape ou
dépense n'est créée ; l'ingénieur reste seul responsable de la planification."""

from __future__ import annotations

from datetime import timedelta
from typing import Annotated, Any

from fastapi import APIRouter, Depends

from app.ai import catalog, costs, predictor, quantities, relational, takeoff, v03, v2
from app.ai import v2_catalog as v2c
from app.ai.schemas import (
    AiCatalogOut,
    AiSimulationIn,
    ModelInfo,
    ProjectAiOut,
    ProjectV2In,
    QuantityAiIn,
    QuantityAiOut,
    StageAiIn,
    StageAiOut,
    TaskAiIn,
    TaskAiOut,
)
from app.auth import rate_limit
from app.auth.deps import AuthContext, Client, DbSession, require_permission
from app.core.errors import AppError, bad_request
from app.estimation.service import reference_values

router = APIRouter(tags=["Estimation par IA"])
PlanningAuth = Annotated[AuthContext, Depends(require_permission("tasks.create"))]


def _unavailable(exc: predictor.ModelUnavailableError) -> AppError:
    return AppError(503, "model_unavailable", str(exc))


def _check_start_date(year: int, month: int, prefix: str = "") -> int:
    horizon = v2c.start_month_offset(year, month)
    if 0 <= horizon <= 36:
        return horizon
    message = v2c.start_date_message()
    raise AppError(
        422,
        "invalid_start_date",
        message,
        [
            {"field": f"{prefix}annee", "message": message},
            {"field": f"{prefix}mois_demarrage", "message": message},
        ],
    )


def _with_horizon_warning(result: dict[str, Any], horizon: int) -> dict[str, Any]:
    if horizon > 24:
        result["warnings"].insert(
            0,
            "Démarrage dans plus de 24 mois : les résultats sont indicatifs. "
            "Les modèles de prix utilisent les années couvertes par leurs données d'entraînement.",
        )
    return result


def _task_quantities() -> dict[str, Any]:
    try:
        return quantities.fields(predictor.load("ML07"))
    except predictor.ModelUnavailableError:
        return {}  # le catalogue reste lisible ; /ai/quantity répondra 503


@router.get("/ai/catalog", response_model=AiCatalogOut, summary="Modèles et valeurs acceptées")
def ai_catalog() -> AiCatalogOut:
    current_year = v2c.allowed_start_months()[0][0]
    return AiCatalogOut(
        models=[
            *(ModelInfo(code=c, name=v2c.NAMES[c], available=v2.available(c)) for c in v2c.FILES),
            ModelInfo(code="relationnel", name=relational.NAME, available=relational.available()),
            *(
                ModelInfo(code=c, name=catalog.MODEL_NAMES[c], available=predictor.available(c))
                for c in catalog.MODEL_DIRS
            ),
        ],
        building_types=catalog.BUILDING_TYPES,
        regions=list(catalog.REGIONS),
        v2_choices=v2c.CHOICES,
        v2_bounds={
            **{k: [lo, hi] for k, (lo, hi) in v2c.BOUNDS.items()},
            "annee": [current_year, current_year + 3],
        },
        v2_defaults=v2c.catalog_defaults(),
        v2_labels=v2c.LABELS,
        v2_detail_fields=list(v2c.DETAIL_FIELDS),
        stages=catalog.STAGES,
        tasks=catalog.TASKS,
        task_units={t: catalog.UNIT_LABEL[u] for t, u in catalog.TASK_UNIT.items()},
        task_stages={t: list(s) for t, s in catalog.TASK_STAGES.items()},
        task_materials={t: list(m) for t, m in catalog.TASK_MATERIALS.items()},
        ml06_tasks=list(catalog.ML06_TASKS),
        ml07_tasks=list(catalog.ML07_TASKS),
        task_quantities=_task_quantities(),
        task_measurements=takeoff.fields(),
        notice=predictor.NOTICE,
    )


@router.post(
    "/ai/project",
    response_model=ProjectAiOut,
    summary="Prix, durées, quantités et coût des matériaux d'un projet (ml_complet, ml02_v2)",
    description="Les 18 variables de ml_complet sont obligatoires (aucune n'est complétée). "
    "Le coût des matériaux (ml02_v2) est absent si une variable n'a pas d'équivalent. L'effectif "
    "moyen applique la règle main-d'œuvre du référentiel au coût et à la durée prédits.",
    responses={429: {"description": "Trop de demandes"}, 503: {"description": "Modèle absent"}},
)
def ai_project(
    body: ProjectV2In, db: DbSession, client: Client, compare_v03: bool = False
) -> ProjectAiOut:
    rate_limit.hit(db, f"ai:ip:{client.ip}", limit=60, window=timedelta(hours=1))
    horizon = _check_start_date(body.annee, body.mois_demarrage)
    try:
        return ProjectAiOut(
            **_with_horizon_warning(v2.predict_project(body, refs=reference_values(db)), horizon),
            v03=v03.project(body) if compare_v03 else None,
        )
    except predictor.ModelUnavailableError as exc:
        raise _unavailable(exc) from exc


@router.post(
    "/ai/stage",
    response_model=StageAiOut,
    summary="Durée d'une étape (ML04, ingénieur)",
    responses={503: {"description": "Modèle absent"}},
)
def ai_stage(body: StageAiIn, auth: PlanningAuth) -> StageAiOut:
    try:
        return StageAiOut(**predictor.predict_stage(body))
    except predictor.ModelUnavailableError as exc:
        raise _unavailable(exc) from exc


@router.post(
    "/ai/task",
    response_model=TaskAiOut,
    summary="Main-d'œuvre, matériaux et coût d'une tâche (ML05, ML06, ingénieur)",
    responses={503: {"description": "Modèle absent"}},
)
def ai_task(body: TaskAiIn, auth: PlanningAuth, db: DbSession) -> TaskAiOut:
    try:
        result = predictor.predict_task(body)
    except predictor.ModelUnavailableError as exc:
        raise _unavailable(exc) from exc
    return TaskAiOut(**result, cost=costs.task_cost(result, body, reference_values(db)))


@router.post(
    "/ai/quantity",
    response_model=QuantityAiOut,
    summary="Quantité de travaux d'une tâche : ML07 ou métré du plan (ingénieur)",
    description="Avec `surface_m2`, `num_floors` et les `inputs` de la tâche (voir `task_quantities` "
    "du catalogue), ML07 estime la quantité pour tout le bâtiment, avec son écart. Avec "
    "`measurements`, la quantité est un calcul géométrique : aucun modèle n'est utilisé.",
    responses={503: {"description": "Modèle absent"}},
)
def ai_quantity(body: QuantityAiIn, auth: PlanningAuth) -> QuantityAiOut:
    try:
        return QuantityAiOut(**predictor.predict_quantity(body))
    except predictor.ModelUnavailableError as exc:
        raise _unavailable(exc) from exc


@router.post(
    "/ai/simulation",
    response_model=ProjectAiOut,
    summary="Estimation IA à partir des caractéristiques de la simulation classique",
    description="Même saisie que /simulations/estimate, plus les « Détails du projet » (12 "
    "variables de ml_complet). Les correspondances approximatives sont listées dans "
    "« adaptations ». Hors domaine : 400 out_of_domain.",
    responses={429: {"description": "Trop de demandes"}, 503: {"description": "Modèle absent"}},
)
def ai_simulation(
    body: AiSimulationIn, db: DbSession, client: Client, compare_v03: bool = False
) -> ProjectAiOut:
    rate_limit.hit(db, f"ai:ip:{client.ip}", limit=60, window=timedelta(hours=1))
    horizon = _check_start_date(body.details.annee, body.details.mois_demarrage, "details.")
    try:
        project, notes = v2.from_characteristics(body)
        return ProjectAiOut(
            **_with_horizon_warning(
                v2.predict_project(project, notes, reference_values(db)), horizon
            ),
            v03=v03.project(project) if compare_v03 else None,
        )
    except v2.OutOfDomainError as exc:
        raise bad_request("out_of_domain", str(exc), exc.field) from exc
    except predictor.ModelUnavailableError as exc:
        raise _unavailable(exc) from exc
