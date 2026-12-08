"""Routes de simulation (publiques et client) et d'administration de l'estimation."""

from __future__ import annotations

import uuid
from datetime import timedelta
from typing import Annotated

from fastapi import APIRouter, Depends, File, Response, UploadFile, status

from app.auth import rate_limit
from app.auth.deps import AuthContext, Client, DbSession, require_permission
from app.core.errors import bad_request
from app.estimation import service
from app.estimation.schemas import (
    CharacteristicsIn,
    EstimateOut,
    ImportResultOut,
    PredictionModelOut,
    ReferenceOut,
    ReferenceProjectIn,
    ReferenceProjectOut,
    ReferencesUpdateIn,
    SimulationIn,
    SimulationOut,
    TrainIn,
)

router = APIRouter(tags=["Simulation"])
admin_router = APIRouter(prefix="/admin/estimation", tags=["Administration — estimation"])

SimAuth = Annotated[AuthContext, Depends(require_permission("simulations.run"))]
CatalogAuth = Annotated[AuthContext, Depends(require_permission("catalog.manage"))]


@router.post(
    "/simulations/estimate",
    response_model=EstimateOut,
    summary="Simuler une construction (visiteur, sans enregistrement)",
    responses={
        422: {"description": "Caractéristiques invalides"},
        429: {"description": "Trop de simulations"},
    },
)
def estimate(body: CharacteristicsIn, db: DbSession, client: Client) -> EstimateOut:
    rate_limit.hit(db, f"simulate:ip:{client.ip}", limit=60, window=timedelta(hours=1))
    return service.estimate(db, body)


@router.post(
    "/simulations",
    response_model=SimulationOut,
    status_code=status.HTTP_201_CREATED,
    summary="Enregistrer une simulation (client)",
)
def create_simulation(body: SimulationIn, auth: SimAuth, db: DbSession) -> SimulationOut:
    rate_limit.hit(db, f"simulate:user:{auth.user.id}", limit=60, window=timedelta(hours=1))
    return service.create_simulation(db, auth.user, body)


@router.get("/simulations", response_model=list[SimulationOut], summary="Mes simulations")
def list_simulations(auth: SimAuth, db: DbSession) -> list[SimulationOut]:
    return service.list_simulations(db, auth.user)


@router.get("/simulations/{simulation_id}", response_model=SimulationOut, summary="Une simulation")
def get_simulation(simulation_id: uuid.UUID, auth: SimAuth, db: DbSession) -> SimulationOut:
    return service.get_simulation(db, auth.user, simulation_id)


@router.put(
    "/simulations/{simulation_id}",
    response_model=SimulationOut,
    summary="Renommer ou modifier une simulation",
    description="L'estimation est recalculée si les caractéristiques changent. Les demandes déjà "
    "déposées gardent leur propre copie des caractéristiques.",
)
def update_simulation(
    simulation_id: uuid.UUID, body: SimulationIn, auth: SimAuth, db: DbSession
) -> SimulationOut:
    rate_limit.hit(db, f"simulate:user:{auth.user.id}", limit=60, window=timedelta(hours=1))
    return service.update_simulation(db, auth.user, simulation_id, body)


@router.post(
    "/simulations/{simulation_id}/estimate",
    response_model=SimulationOut,
    summary="Relancer l'estimation d'une simulation",
)
def refresh_simulation(simulation_id: uuid.UUID, auth: SimAuth, db: DbSession) -> SimulationOut:
    rate_limit.hit(db, f"simulate:user:{auth.user.id}", limit=60, window=timedelta(hours=1))
    return service.refresh_simulation(db, auth.user, simulation_id)


@router.delete(
    "/simulations/{simulation_id}",
    status_code=status.HTTP_204_NO_CONTENT,
    summary="Supprimer une simulation",
)
def delete_simulation(simulation_id: uuid.UUID, auth: SimAuth, db: DbSession) -> Response:
    service.delete_simulation(db, auth.user, simulation_id)
    return Response(status_code=status.HTTP_204_NO_CONTENT)


# --- Administration ---------------------------------------------------------------------


@admin_router.get(
    "/references", response_model=list[ReferenceOut], summary="Référentiel d'estimation"
)
def list_references(auth: CatalogAuth, db: DbSession) -> list[ReferenceOut]:
    return service.list_references(db)


@admin_router.put(
    "/references", response_model=list[ReferenceOut], summary="Modifier le référentiel"
)
def update_references(
    body: ReferencesUpdateIn, auth: CatalogAuth, db: DbSession, client: Client
) -> list[ReferenceOut]:
    return service.update_references(db, auth.user, body, client)


@admin_router.get(
    "/reference-projects",
    response_model=list[ReferenceProjectOut],
    summary="Chantiers de référence",
)
def list_reference_projects(auth: CatalogAuth, db: DbSession) -> list[ReferenceProjectOut]:
    return service.list_reference_projects(db)


@admin_router.post(
    "/reference-projects",
    response_model=ReferenceProjectOut,
    status_code=status.HTTP_201_CREATED,
    summary="Ajouter un chantier de référence",
)
def add_reference_project(
    body: ReferenceProjectIn, auth: CatalogAuth, db: DbSession, client: Client
) -> ReferenceProjectOut:
    row = service.add_reference_project(db, auth.user, body, client)
    db.commit()
    db.refresh(row)
    return ReferenceProjectOut.model_validate(row)


@admin_router.post(
    "/reference-projects/import",
    response_model=ImportResultOut,
    summary="Importer des chantiers de référence (CSV)",
    description="Colonnes : surface, levels, rooms, construction_type, roof_type, finish_level, "
    "region, cost, duration_months, year, note. 1 Mo maximum. Tout ou rien.",
)
async def import_reference_projects(
    auth: CatalogAuth, db: DbSession, client: Client, file: Annotated[UploadFile, File()]
) -> ImportResultOut:
    data = await file.read(1024 * 1024 + 1)
    if len(data) > 1024 * 1024:
        raise bad_request("file_too_large", "1 Mo maximum.", "file")
    return service.import_reference_csv(db, auth.user, data, client)


@admin_router.delete(
    "/reference-projects/{reference_id}",
    status_code=status.HTTP_204_NO_CONTENT,
    summary="Supprimer un chantier de référence",
)
def delete_reference_project(
    reference_id: uuid.UUID, auth: CatalogAuth, db: DbSession, client: Client
) -> Response:
    service.delete_reference_project(db, auth.user, reference_id, client)
    return Response(status_code=status.HTTP_204_NO_CONTENT)


@admin_router.get("/models", response_model=list[PredictionModelOut], summary="Modèles entraînés")
def list_models(auth: CatalogAuth, db: DbSession) -> list[PredictionModelOut]:
    return service.list_models(db)


@admin_router.post(
    "/models/train",
    response_model=PredictionModelOut,
    status_code=status.HTTP_201_CREATED,
    summary="Entraîner le modèle de prédiction",
    responses={409: {"description": "Pas assez de données"}},
)
def train(body: TrainIn, auth: CatalogAuth, db: DbSession, client: Client) -> PredictionModelOut:
    return service.train(db, auth.user, body, client)


@admin_router.post(
    "/models/{model_id}/activate", response_model=PredictionModelOut, summary="Activer un modèle"
)
def activate(
    model_id: uuid.UUID, auth: CatalogAuth, db: DbSession, client: Client
) -> PredictionModelOut:
    return service.activate_model(db, auth.user, model_id, client)


@admin_router.post(
    "/models/deactivate",
    status_code=status.HTTP_204_NO_CONTENT,
    summary="Revenir à l'estimation par règles",
)
def deactivate(auth: CatalogAuth, db: DbSession, client: Client) -> Response:
    service.deactivate_models(db, auth.user, client)
    return Response(status_code=status.HTTP_204_NO_CONTENT)
