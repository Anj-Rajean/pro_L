"""Routes des prédictions ML01 à ML06. Elles ne font que calculer : aucune tâche, étape ou
dépense n'est créée ; l'ingénieur reste seul responsable de la planification."""

from __future__ import annotations

from datetime import timedelta
from typing import Annotated

from fastapi import APIRouter, Depends

from app.ai import catalog, predictor
from app.ai.schemas import (
    AiCatalogOut,
    AiSimulationIn,
    ModelInfo,
    ProjectAiIn,
    ProjectAiOut,
    StageAiIn,
    StageAiOut,
    TaskAiIn,
    TaskAiOut,
)
from app.auth import rate_limit
from app.auth.deps import AuthContext, Client, DbSession, require_permission
from app.core.errors import AppError, bad_request

router = APIRouter(tags=["Estimation par IA"])
PlanningAuth = Annotated[AuthContext, Depends(require_permission("tasks.create"))]


def _unavailable(exc: predictor.ModelUnavailableError) -> AppError:
    return AppError(503, "model_unavailable", str(exc))


@router.get("/ai/catalog", response_model=AiCatalogOut, summary="Modèles et valeurs acceptées")
def ai_catalog() -> AiCatalogOut:
    return AiCatalogOut(
        models=[
            ModelInfo(code=c, name=catalog.MODEL_NAMES[c], available=predictor.available(c))
            for c in catalog.MODEL_DIRS
        ],
        building_types=catalog.BUILDING_TYPES,
        regions=list(catalog.REGIONS),
        trained_regions=list(catalog.TRAINED_REGIONS),
        optional_choices=catalog.OPTIONAL_CHOICES,
        stages=catalog.STAGES,
        tasks=catalog.TASKS,
        task_units={t: catalog.UNIT_LABEL[u] for t, u in catalog.TASK_UNIT.items()},
        task_stages={t: list(s) for t, s in catalog.TASK_STAGES.items()},
        task_materials={t: list(m) for t, m in catalog.TASK_MATERIALS.items()},
        ml06_tasks=list(catalog.ML06_TASKS),
        notice=predictor.NOTICE,
    )


@router.post(
    "/ai/project",
    response_model=ProjectAiOut,
    summary="Budget, durée et matériaux d'un projet (ML01, ML02, ML03)",
    responses={429: {"description": "Trop de demandes"}, 503: {"description": "Modèle absent"}},
)
def ai_project(body: ProjectAiIn, db: DbSession, client: Client) -> ProjectAiOut:
    rate_limit.hit(db, f"ai:ip:{client.ip}", limit=60, window=timedelta(hours=1))
    try:
        return ProjectAiOut(**predictor.predict_project(body))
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
    summary="Main-d'œuvre et matériaux d'une tâche (ML05, ML06, ingénieur)",
    responses={503: {"description": "Modèle absent"}},
)
def ai_task(body: TaskAiIn, auth: PlanningAuth) -> TaskAiOut:
    try:
        return TaskAiOut(**predictor.predict_task(body))
    except predictor.ModelUnavailableError as exc:
        raise _unavailable(exc) from exc


@router.post(
    "/ai/simulation",
    response_model=ProjectAiOut,
    summary="Estimation IA à partir des caractéristiques de la simulation classique",
    description="Même saisie que /simulations/estimate, plus des précisions facultatives "
    "(mois de démarrage, hauteur sous plafond, fondations, pente, accessibilité), pour afficher "
    "les deux estimations côte à côte. Les champs sans équivalent exact sont listés dans "
    "« adaptations » ; les précisions absentes sont complétées et listées dans « completed ».",
    responses={429: {"description": "Trop de demandes"}, 503: {"description": "Modèle absent"}},
)
def ai_simulation(body: AiSimulationIn, db: DbSession, client: Client) -> ProjectAiOut:
    rate_limit.hit(db, f"ai:ip:{client.ip}", limit=60, window=timedelta(hours=1))
    try:
        return ProjectAiOut(**predictor.predict_from_characteristics(body))
    except ValueError as exc:
        raise bad_request("surface_too_small", str(exc), "surface") from exc
    except predictor.ModelUnavailableError as exc:
        raise _unavailable(exc) from exc
