"""Routes des demandes de construction et des études techniques."""

from __future__ import annotations

import uuid
from datetime import date
from typing import Annotated, Literal

from fastapi import APIRouter, Depends, Query, status

from app.auth.deps import Auth, AuthContext, Client, DbSession, NotifierDep, require_permission
from app.construction import service
from app.construction.schemas import (
    AssignIn,
    CancelIn,
    EngineerChoiceOut,
    PersonDetailsOut,
    RequestCreateIn,
    RequestDetailOut,
    RequestSummaryOut,
    RequestUpdateIn,
    StudyIn,
    StudyValidateIn,
    VisitAgendaOut,
    VisitIn,
)

router = APIRouter(prefix="/demands", tags=["Demandes de construction"])

CreateAuth = Annotated[AuthContext, Depends(require_permission("demands.create"))]
AssignAuth = Annotated[AuthContext, Depends(require_permission("demands.assign"))]
StudyAuth = Annotated[AuthContext, Depends(require_permission("studies.manage"))]

StatusFilter = Literal[
    "ouvertes",
    "soumise",
    "affectee",
    "etude",
    "faisable",
    "non_faisable",
    "devis",
    "acceptee",
    "annulee",
]


@router.get(
    "",
    response_model=list[RequestSummaryOut],
    summary="Demandes visibles",
    description="Client : ses demandes. Ingénieur : les demandes attribuées. Administration : toutes.",
)
def list_requests(
    auth: Auth,
    db: DbSession,
    status_filter: Annotated[StatusFilter | None, Query(alias="status")] = None,
    q: Annotated[str | None, Query(max_length=100)] = None,
) -> list[RequestSummaryOut]:
    return service.list_requests(db, auth, status_filter, q.strip() if q else None)


@router.post(
    "",
    response_model=RequestDetailOut,
    status_code=status.HTTP_201_CREATED,
    summary="Soumettre une demande de construction (client)",
    responses={409: {"description": "Trop de demandes en cours"}},
)
def create(
    body: RequestCreateIn, auth: CreateAuth, db: DbSession, client: Client, notifier: NotifierDep
) -> RequestDetailOut:
    return service.create(db, auth, body, client, notifier)


@router.get("/engineers", response_model=list[EngineerChoiceOut], summary="Ingénieurs affectables")
def engineers(auth: AssignAuth, db: DbSession) -> list[EngineerChoiceOut]:
    return service.engineers(db)


@router.get("/{request_id}", response_model=RequestDetailOut, summary="Détail d'une demande")
def detail(request_id: uuid.UUID, auth: Auth, db: DbSession) -> RequestDetailOut:
    return service.detail(db, auth, request_id)


@router.put(
    "/{request_id}",
    response_model=RequestDetailOut,
    summary="Modifier ma demande (avant prise en charge)",
)
def update(
    request_id: uuid.UUID, body: RequestUpdateIn, auth: CreateAuth, db: DbSession
) -> RequestDetailOut:
    return service.update(db, auth, request_id, body)


@router.post("/{request_id}/cancel", response_model=RequestDetailOut, summary="Annuler une demande")
def cancel(
    request_id: uuid.UUID,
    body: CancelIn,
    auth: Auth,
    db: DbSession,
    client: Client,
    notifier: NotifierDep,
) -> RequestDetailOut:
    return service.cancel(db, auth, request_id, body, client, notifier)


@router.post(
    "/{request_id}/assign", response_model=RequestDetailOut, summary="Affecter un ingénieur"
)
def assign(
    request_id: uuid.UUID,
    body: AssignIn,
    auth: AssignAuth,
    db: DbSession,
    client: Client,
    notifier: NotifierDep,
) -> RequestDetailOut:
    return service.assign(db, auth, request_id, body, client, notifier)


@router.put(
    "/{request_id}/visit",
    response_model=RequestDetailOut,
    summary="Planifier, reporter ou annuler la visite technique",
)
def plan_visit(
    request_id: uuid.UUID,
    body: VisitIn,
    auth: StudyAuth,
    db: DbSession,
    client: Client,
    notifier: NotifierDep,
) -> RequestDetailOut:
    return service.plan_visit(db, auth, request_id, body, client, notifier)


@router.put(
    "/{request_id}/study", response_model=RequestDetailOut, summary="Enregistrer l'étude technique"
)
def save_study(
    request_id: uuid.UUID, body: StudyIn, auth: StudyAuth, db: DbSession
) -> RequestDetailOut:
    return service.save_study(db, auth, request_id, body)


@router.post(
    "/{request_id}/study/validate",
    response_model=RequestDetailOut,
    summary="Valider l'étude (faisabilité)",
)
def validate_study(
    request_id: uuid.UUID,
    body: StudyValidateIn,
    auth: StudyAuth,
    db: DbSession,
    client: Client,
    notifier: NotifierDep,
) -> RequestDetailOut:
    return service.validate_study(db, auth, request_id, body, client, notifier)


@router.get(
    "/{request_id}/people/{kind}",
    response_model=PersonDetailsOut,
    summary="Coordonnées du client ou de l'ingénieur du dossier",
)
def person_details(
    request_id: uuid.UUID, kind: Literal["client", "engineer"], auth: Auth, db: DbSession
) -> PersonDetailsOut:
    return service.person_details(db, auth, request_id, kind)


@router.get(
    "/{request_id}/visit/availability",
    response_model=VisitAgendaOut,
    summary="Agenda des visites de l'ingénieur affecté",
)
def visit_agenda(
    request_id: uuid.UUID,
    auth: StudyAuth,
    db: DbSession,
    start: date,
    days: Annotated[int, Query(ge=1, le=14)] = 7,
) -> VisitAgendaOut:
    return service.visit_agenda(db, auth, request_id, start, days)
