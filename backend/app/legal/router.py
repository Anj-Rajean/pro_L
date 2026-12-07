"""Routes des documents juridiques : public, utilisateur connecté, administration."""

from __future__ import annotations

import uuid
from typing import Annotated

from fastapi import APIRouter, Depends, Path, Query, Response, status

from app.auth.deps import Auth, AuthContext, Client, DbSession, NotifierDep, require_permission
from app.core.schemas import Page, PageParams
from app.legal import pdf, service
from app.legal.schemas import (
    AcceptanceIn,
    AcceptanceOut,
    AdminAcceptanceOut,
    AdminDocumentOut,
    AdminVersionDetailOut,
    DocumentIn,
    DocumentOut,
    LegalStatisticsOut,
    LegalStatusOut,
    PrivacyPreferenceIn,
    PrivacyPreferenceOut,
    PublishIn,
    VersionIn,
    VersionNumber,
    VersionOut,
    VersionPatchIn,
    VersionSummaryOut,
)

router = APIRouter(prefix="/legal", tags=["Documents juridiques"])
me_router = APIRouter(prefix="/users/me", tags=["Mon compte"])
admin_router = APIRouter(prefix="/admin/legal", tags=["Administration — documents juridiques"])

Code = Annotated[str, Path(max_length=50)]
E404 = {"description": "Document absent ou non publié"}
E409 = {"description": "Opération incompatible avec l'état de la version"}

ReadAuth = Annotated[AuthContext, Depends(require_permission("legal.documents.read"))]
CreateAuth = Annotated[AuthContext, Depends(require_permission("legal.documents.create"))]
UpdateAuth = Annotated[AuthContext, Depends(require_permission("legal.documents.update"))]
PublishAuth = Annotated[AuthContext, Depends(require_permission("legal.documents.publish"))]
ArchiveAuth = Annotated[AuthContext, Depends(require_permission("legal.documents.archive"))]
StatsAuth = Annotated[AuthContext, Depends(require_permission("legal.statistics.read"))]
AllAcceptancesAuth = Annotated[
    AuthContext, Depends(require_permission("legal.acceptances.read_all"))
]
OwnAcceptancesAuth = Annotated[
    AuthContext, Depends(require_permission("legal.acceptances.read_own"))
]
PrivacyReadAuth = Annotated[
    AuthContext, Depends(require_permission("privacy.preferences.read_own"))
]
PrivacyUpdateAuth = Annotated[
    AuthContext, Depends(require_permission("privacy.preferences.update_own"))
]


# --- Public -----------------------------------------------------------------------------------


@router.get("/documents", response_model=list[DocumentOut], summary="Documents juridiques")
def documents(db: DbSession) -> list[DocumentOut]:
    return service.list_documents(db)


@router.get(
    "/documents/{code}/current",
    response_model=VersionOut,
    summary="Version en vigueur",
    responses={404: E404},
)
def current(code: Code, db: DbSession) -> VersionOut:
    return service.version_out(db, service.public_version(db, code))


@router.get(
    "/documents/{code}/versions",
    response_model=list[VersionSummaryOut],
    summary="Versions publiées, programmées et archivées",
    responses={404: E404},
)
def versions(code: Code, db: DbSession) -> list[VersionSummaryOut]:
    return service.list_public_versions(db, code)


@router.get(
    "/documents/{code}/versions/{version}",
    response_model=VersionOut,
    summary="Une version publiée",
    responses={404: E404},
)
def version(code: Code, version: VersionNumber, db: DbSession) -> VersionOut:
    return service.version_out(db, service.public_version(db, code, version))


@router.get(
    "/documents/{code}/pdf",
    response_class=Response,
    summary="Télécharger en PDF",
    description="Version en vigueur, ou celle indiquée par `version`.",
    responses={200: {"content": {"application/pdf": {}}}, 404: E404},
)
def document_pdf(
    code: Code, db: DbSession, version: Annotated[VersionNumber | None, Query()] = None
) -> Response:
    found = service.public_version(db, code, version)
    return Response(
        pdf.render(found),
        media_type="application/pdf",
        headers={
            "Content-Disposition": f'attachment; filename="iolty-{found.document.code}-{found.version}.pdf"'
        },
    )


# --- Utilisateur connecté ---------------------------------------------------------------------
# L'état et l'acceptation n'exigent aucune permission : un rôle personnalisé incomplet ne doit pas
# empêcher d'accepter les conditions.


@me_router.get("/legal/status", response_model=LegalStatusOut, summary="Documents à accepter")
def legal_status(auth: Auth, db: DbSession) -> LegalStatusOut:
    return service.legal_status(db, auth.user)


@me_router.get(
    "/legal/acceptances",
    response_model=list[AcceptanceOut],
    summary="Historique de mes acceptations",
)
def acceptances(auth: OwnAcceptancesAuth, db: DbSession) -> list[AcceptanceOut]:
    return service.list_acceptances(db, auth.user)


@me_router.post(
    "/legal/acceptances",
    response_model=AcceptanceOut,
    summary="Accepter la version en vigueur",
    description="Idempotent : accepter deux fois renvoie la première acceptation.",
    responses={404: E404, 409: E409},
)
def accept(body: AcceptanceIn, auth: Auth, db: DbSession, client: Client) -> AcceptanceOut:
    return service.accept(db, auth.user, body.version_id, body.source, client)


@me_router.get(
    "/privacy/preferences",
    response_model=list[PrivacyPreferenceOut],
    summary="Mes choix de confidentialité",
)
def privacy_preferences(auth: PrivacyReadAuth, db: DbSession) -> list[PrivacyPreferenceOut]:
    return service.preferences(db, auth.user)


@me_router.patch(
    "/privacy/preferences",
    response_model=list[PrivacyPreferenceOut],
    summary="Donner ou retirer un accord facultatif",
    responses={409: E409},
)
def update_privacy_preference(
    body: PrivacyPreferenceIn, auth: PrivacyUpdateAuth, db: DbSession, client: Client
) -> list[PrivacyPreferenceOut]:
    return service.set_preference(db, auth.user, body, client)


# --- Administration ---------------------------------------------------------------------------


@admin_router.get(
    "/documents", response_model=list[AdminDocumentOut], summary="Documents et versions"
)
def admin_documents(auth: ReadAuth, db: DbSession) -> list[AdminDocumentOut]:
    return service.admin_documents(db)


@admin_router.post(
    "/documents",
    response_model=AdminDocumentOut,
    status_code=status.HTTP_201_CREATED,
    summary="Créer un document",
    responses={409: E409},
)
def create_document(
    body: DocumentIn, auth: CreateAuth, db: DbSession, client: Client
) -> AdminDocumentOut:
    return service.create_document(db, auth.user, body, client)


@admin_router.post(
    "/documents/{document_id}/versions",
    response_model=AdminVersionDetailOut,
    status_code=status.HTTP_201_CREATED,
    summary="Créer un brouillon",
    responses={409: E409},
)
def create_version(
    document_id: uuid.UUID, body: VersionIn, auth: CreateAuth, db: DbSession, client: Client
) -> AdminVersionDetailOut:
    return service.create_version(db, auth.user, document_id, body, client)


@admin_router.get(
    "/versions/{version_id}", response_model=AdminVersionDetailOut, summary="Contenu d'une version"
)
def get_version(version_id: uuid.UUID, auth: ReadAuth, db: DbSession) -> AdminVersionDetailOut:
    return service.admin_version(db, version_id)


@admin_router.patch(
    "/versions/{version_id}",
    response_model=AdminVersionDetailOut,
    summary="Modifier un brouillon",
    responses={409: E409},
)
def update_version(
    version_id: uuid.UUID, body: VersionPatchIn, auth: UpdateAuth, db: DbSession, client: Client
) -> AdminVersionDetailOut:
    return service.update_version(db, auth.user, version_id, body, client)


@admin_router.post(
    "/versions/{version_id}/publish",
    response_model=AdminVersionDetailOut,
    summary="Publier ou programmer une version",
    description="Une date d'effet future programme la publication. Le texte devient immuable.",
    responses={409: E409},
)
def publish(
    version_id: uuid.UUID,
    body: PublishIn,
    auth: PublishAuth,
    db: DbSession,
    client: Client,
    notifier: NotifierDep,
) -> AdminVersionDetailOut:
    return service.publish(db, auth.user, version_id, body, client, notifier)


@admin_router.post(
    "/versions/{version_id}/archive",
    response_model=AdminVersionDetailOut,
    summary="Abandonner un brouillon ou annuler une programmation",
    responses={409: E409},
)
def archive(
    version_id: uuid.UUID, auth: ArchiveAuth, db: DbSession, client: Client
) -> AdminVersionDetailOut:
    return service.archive(db, auth.user, version_id, client)


@admin_router.get(
    "/versions/{version_id}/acceptances",
    response_model=Page[AdminAcceptanceOut],
    summary="Acceptations d'une version",
)
def version_acceptances(
    version_id: uuid.UUID,
    auth: AllAcceptancesAuth,
    db: DbSession,
    page: Annotated[PageParams, Query()],
) -> Page[AdminAcceptanceOut]:
    items, total = service.version_acceptances(db, version_id, page)
    return Page(items=items, total=total, page=page.page, page_size=page.page_size)


@admin_router.get(
    "/statistics", response_model=list[LegalStatisticsOut], summary="Statistiques d'acceptation"
)
def statistics(auth: StatsAuth, db: DbSession) -> list[LegalStatisticsOut]:
    return service.statistics(db)
