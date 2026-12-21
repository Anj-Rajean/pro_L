"""Routes des prestations et des devis."""

from __future__ import annotations

import uuid
from typing import Annotated

from fastapi import APIRouter, Depends, Response, status

from app.auth.deps import Auth, AuthContext, Client, DbSession, NotifierDep, require_permission
from app.core.errors import forbidden
from app.quotes import service
from app.quotes.pdf import render_quote_pdf
from app.quotes.schemas import (
    AmendmentDecisionIn,
    AmendmentIn,
    PredictionIn,
    PredictionOut,
    QuoteCreateIn,
    QuoteOut,
    QuoteResponseIn,
    QuoteReviewIn,
    QuoteSettingsIn,
    QuoteSettingsOut,
    QuoteUpdateIn,
    ServiceIn,
    ServiceOut,
)

router = APIRouter(tags=["Devis"])
admin_router = APIRouter(prefix="/admin/services", tags=["Administration — prestations"])

ManageAuth = Annotated[AuthContext, Depends(require_permission("quotes.manage_assigned"))]
RespondAuth = Annotated[AuthContext, Depends(require_permission("quotes.respond"))]
CatalogAuth = Annotated[AuthContext, Depends(require_permission("catalog.manage"))]


@router.get(
    "/services", response_model=list[ServiceOut], summary="Catalogue des prestations actives"
)
def list_services(auth: Auth, db: DbSession) -> list[ServiceOut]:
    if not (auth.can("quotes.manage_assigned") or auth.can("catalog.manage")):
        raise forbidden("permission_denied", "Vous n'avez pas les droits nécessaires.")
    return service.list_services(db, include_inactive=False)


@router.get("/quotes", response_model=list[QuoteOut], summary="Devis visibles")
def list_quotes(auth: Auth, db: DbSession) -> list[QuoteOut]:
    return service.list_visible(db, auth)


@router.post(
    "/demands/{request_id}/quotes",
    response_model=QuoteOut,
    status_code=status.HTTP_201_CREATED,
    summary="Créer une version de devis (ingénieur responsable)",
)
def create_quote(
    request_id: uuid.UUID, body: QuoteCreateIn, auth: ManageAuth, db: DbSession, client: Client
) -> QuoteOut:
    return service.create(db, auth, request_id, body, client)


@router.get("/quotes/{quote_id}", response_model=QuoteOut, summary="Détail d'un devis")
def get_quote(quote_id: uuid.UUID, auth: Auth, db: DbSession) -> QuoteOut:
    return service.get(db, auth, quote_id)


@router.get(
    "/quotes/{quote_id}/pdf",
    summary="Exporter le devis au format PDF",
    description="Même visibilité que le détail du devis (404 sinon). Le document est généré à partir "
    "des montants enregistrés.",
    response_class=Response,
    responses={200: {"content": {"application/pdf": {}}, "description": "Document PDF"}},
)
def quote_pdf(quote_id: uuid.UUID, auth: Auth, db: DbSession) -> Response:
    quote = service.get(db, auth, quote_id)
    return Response(
        content=render_quote_pdf(quote),
        media_type="application/pdf",
        headers={
            "Content-Disposition": f'attachment; filename="{quote.reference}.pdf"',
            "Cache-Control": "no-store",
        },
    )


@router.put("/quotes/{quote_id}", response_model=QuoteOut, summary="Modifier un brouillon de devis")
def update_quote(
    quote_id: uuid.UUID, body: QuoteUpdateIn, auth: ManageAuth, db: DbSession
) -> QuoteOut:
    return service.update(db, auth, quote_id, body)


@router.delete(
    "/quotes/{quote_id}", status_code=status.HTTP_204_NO_CONTENT, summary="Supprimer un brouillon"
)
def delete_quote(quote_id: uuid.UUID, auth: ManageAuth, db: DbSession) -> Response:
    service.delete(db, auth, quote_id)
    return Response(status_code=status.HTTP_204_NO_CONTENT)


@router.post(
    "/quotes/{quote_id}/send", response_model=QuoteOut, summary="Transmettre le devis au client"
)
def send_quote(
    quote_id: uuid.UUID, auth: ManageAuth, db: DbSession, client: Client, notifier: NotifierDep
) -> QuoteOut:
    return service.send(db, auth, quote_id, client, notifier)


@router.post(
    "/quotes/{quote_id}/respond",
    response_model=QuoteOut,
    summary="Accepter, refuser ou faire réviser un devis (client)",
    description="L'acceptation crée le projet de construction (RG10).",
)
def respond_quote(
    quote_id: uuid.UUID,
    body: QuoteResponseIn,
    auth: RespondAuth,
    db: DbSession,
    client: Client,
    notifier: NotifierDep,
) -> QuoteOut:
    return service.respond(db, auth, quote_id, body, client, notifier)


@admin_router.get("", response_model=list[ServiceOut], summary="Toutes les prestations")
def admin_list(auth: CatalogAuth, db: DbSession) -> list[ServiceOut]:
    return service.list_services(db, include_inactive=True)


@admin_router.post(
    "",
    response_model=ServiceOut,
    status_code=status.HTTP_201_CREATED,
    summary="Créer une prestation",
)
def admin_create(body: ServiceIn, auth: CatalogAuth, db: DbSession, client: Client) -> ServiceOut:
    return service.save_service(db, auth, body, client)


@admin_router.put("/{service_id}", response_model=ServiceOut, summary="Modifier une prestation")
def admin_update(
    service_id: uuid.UUID, body: ServiceIn, auth: CatalogAuth, db: DbSession, client: Client
) -> ServiceOut:
    return service.save_service(db, auth, body, client, service_id)


@router.get(
    "/admin/quotes/settings",
    response_model=QuoteSettingsOut,
    summary="Taux de TVA proposé pour les nouveaux devis",
)
def quote_settings(auth: CatalogAuth, db: DbSession) -> QuoteSettingsOut:
    return service.quote_settings(db, auth)


@router.put(
    "/admin/quotes/settings",
    response_model=QuoteSettingsOut,
    summary="Configurer le taux de TVA proposé",
)
def update_quote_settings(
    body: QuoteSettingsIn, auth: CatalogAuth, db: DbSession, client: Client
) -> QuoteSettingsOut:
    return service.update_quote_settings(db, auth, body, client)


@router.post("/quotes/{quote_id}/withdraw", summary="Retirer une offre en cours")
def withdraw(
    quote_id: uuid.UUID, auth: ManageAuth, db: DbSession, client: Client, notifier: NotifierDep
) -> QuoteOut:
    return service.withdraw(db, auth, quote_id, client, notifier)


@router.get("/quotes/{quote_id}/predictions", summary="Historique des chiffrages de l'étude")
def predictions(quote_id: uuid.UUID, auth: ManageAuth, db: DbSession) -> list[PredictionOut]:
    return service.predictions(db, auth, quote_id)


@router.post("/quotes/{quote_id}/predictions", summary="Estimer sans modifier les lignes")
def predict(
    quote_id: uuid.UUID, body: PredictionIn, auth: ManageAuth, db: DbSession
) -> PredictionOut:
    return service.predict(db, auth, quote_id, body)


@router.post("/quotes/{quote_id}/amendments", summary="Proposer un avenant")
def amend(
    quote_id: uuid.UUID,
    body: AmendmentIn,
    auth: ManageAuth,
    db: DbSession,
    client: Client,
    notifier: NotifierDep,
) -> QuoteOut:
    return service.amend(db, auth, quote_id, body, client, notifier)


@router.post("/quotes/{quote_id}/amendments/respond", summary="Accepter ou refuser un avenant")
def decide_amendment(
    quote_id: uuid.UUID,
    body: AmendmentDecisionIn,
    auth: RespondAuth,
    db: DbSession,
    client: Client,
    notifier: NotifierDep,
) -> QuoteOut:
    return service.amend(db, auth, quote_id, body, client, notifier)


@router.post(
    "/quotes/{quote_id}/review", response_model=QuoteOut, summary="Préparation interne du devis"
)
def review_quote(
    quote_id: uuid.UUID, body: QuoteReviewIn, auth: ManageAuth, db: DbSession
) -> QuoteOut:
    return service.review(db, auth, quote_id, body.state)
