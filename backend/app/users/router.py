"""Routes /users/me : profil, avatar, email, préférences, sessions."""

from __future__ import annotations

import uuid
from typing import Annotated

from fastapi import APIRouter, Depends, File, Query, Response, UploadFile, status
from fastapi.responses import FileResponse

from app.auth.deps import AuthContext, Client, DbSession, NotifierDep, require_permission
from app.auth.schemas import TokenIn
from app.core.errors import not_found
from app.core.schemas import Message
from app.users import avatars, service
from app.users.schemas import (
    EmailChangeIn,
    LoginHistoryOut,
    NotificationPreferencesIn,
    NotificationPreferencesOut,
    PermissionsOut,
    ProfileOut,
    ProfileUpdateIn,
    RoleSummary,
    SessionOut,
)

router = APIRouter(prefix="/users/me", tags=["Mon compte"])
media_router = APIRouter(prefix="/media", tags=["Fichiers"])

ReadAuth = Annotated[AuthContext, Depends(require_permission("profile.read"))]
UpdateAuth = Annotated[AuthContext, Depends(require_permission("profile.update"))]
SecurityAuth = Annotated[AuthContext, Depends(require_permission("security.manage"))]


@router.get("", response_model=ProfileOut, summary="Mon profil")
def me(auth: ReadAuth, db: DbSession) -> ProfileOut:
    return service.profile(db, auth.user)


@router.patch(
    "",
    response_model=ProfileOut,
    summary="Modifier mon profil",
    responses={
        403: {"description": "Profil incompatible"},
        422: {"description": "Données invalides"},
    },
)
def update_me(body: ProfileUpdateIn, auth: UpdateAuth, db: DbSession, client: Client) -> ProfileOut:
    return service.update_profile(db, auth.user, body, client)


@router.post(
    "/avatar",
    response_model=ProfileOut,
    summary="Téléverser ma photo",
    description="JPEG, PNG ou WebP, 2 Mo maximum. Le contenu est vérifié puis ré-encodé.",
    responses={422: {"description": "Fichier refusé"}},
)
async def upload_avatar(
    auth: UpdateAuth, db: DbSession, client: Client, file: Annotated[UploadFile, File()]
) -> ProfileOut:
    data = await file.read(3 * 1024 * 1024)
    return service.set_avatar(db, auth.user, data, client)


@router.delete("/avatar", response_model=ProfileOut, summary="Supprimer ma photo")
def delete_avatar(auth: UpdateAuth, db: DbSession, client: Client) -> ProfileOut:
    return service.remove_avatar(db, auth.user, client)


@router.post(
    "/email-change",
    status_code=status.HTTP_202_ACCEPTED,
    response_model=Message,
    summary="Demander un changement d'adresse email",
    description="Exige le mot de passe ; l'adresse ne change qu'après confirmation du lien envoyé à la nouvelle adresse.",
)
def email_change(
    body: EmailChangeIn, auth: SecurityAuth, db: DbSession, client: Client, notifier: NotifierDep
) -> Message:
    service.request_email_change(db, auth.user, body.new_email, body.password, client, notifier)
    return Message(message="Un lien de confirmation a été envoyé à la nouvelle adresse.")


@router.post(
    "/email-change/confirm",
    response_model=Message,
    summary="Confirmer la nouvelle adresse email",
    description="Accessible sans session : le jeton reçu par email fait foi.",
)
def email_change_confirm(
    body: TokenIn, db: DbSession, client: Client, notifier: NotifierDep
) -> Message:
    service.confirm_email_change(db, body.token, client, notifier)
    return Message(message="Adresse modifiée. Reconnectez-vous avec votre nouvelle adresse.")


@router.get("/permissions", response_model=PermissionsOut, summary="Mes permissions")
def my_permissions(auth: ReadAuth) -> PermissionsOut:
    return PermissionsOut(
        role=RoleSummary.model_validate(auth.user.role), permissions=sorted(auth.permissions)
    )


@router.get(
    "/notification-preferences",
    response_model=NotificationPreferencesOut,
    summary="Mes préférences de notification",
)
def get_preferences(auth: ReadAuth) -> NotificationPreferencesOut:
    return service.preferences(auth.user)


@router.patch(
    "/notification-preferences",
    response_model=NotificationPreferencesOut,
    summary="Modifier mes préférences",
    description="Les alertes de sécurité ne sont pas désactivables.",
)
def patch_preferences(
    body: NotificationPreferencesIn, auth: UpdateAuth, db: DbSession
) -> NotificationPreferencesOut:
    return service.update_preferences(db, auth.user, body)


@router.get("/sessions", response_model=list[SessionOut], summary="Mes appareils connectés")
def my_sessions(auth: SecurityAuth, db: DbSession) -> list[SessionOut]:
    return [
        SessionOut(
            id=s.id,
            device=s.device,
            browser=s.browser,
            ip_address=str(s.ip_address) if s.ip_address else None,
            created_at=s.created_at,
            last_activity_at=s.last_activity_at,
            expires_at=s.expires_at,
            current=s.id == auth.session.id,
        )
        for s in service.list_sessions(db, auth.user)
    ]


@router.delete(
    "/sessions/others",
    status_code=status.HTTP_204_NO_CONTENT,
    summary="Fermer toutes mes autres sessions",
)
def revoke_others(auth: SecurityAuth, db: DbSession, client: Client) -> Response:
    service.revoke_other_sessions(db, auth.user, auth.session.id, client)
    return Response(status_code=status.HTTP_204_NO_CONTENT)


@router.delete(
    "/sessions/{session_id}",
    status_code=status.HTTP_204_NO_CONTENT,
    summary="Fermer une session",
    responses={404: {"description": "Session introuvable"}},
)
def revoke_session(
    session_id: uuid.UUID, auth: SecurityAuth, db: DbSession, client: Client
) -> Response:
    service.revoke_own_session(db, auth.user, session_id, client)
    return Response(status_code=status.HTTP_204_NO_CONTENT)


@router.get(
    "/login-history", response_model=list[LoginHistoryOut], summary="Mon historique de connexion"
)
def history(
    auth: SecurityAuth, db: DbSession, limit: Annotated[int, Query(ge=1, le=100)] = 50
) -> list[LoginHistoryOut]:
    return [LoginHistoryOut.model_validate(a) for a in service.login_history(db, auth.user, limit)]


@media_router.get("/avatars/{key}", summary="Photo de profil", response_class=FileResponse)
def avatar(key: str) -> FileResponse:
    path = avatars.path_for(key)
    if path is None:
        raise not_found("Image introuvable.")
    return FileResponse(
        path,
        media_type="image/webp",
        headers={
            "Cache-Control": "private, max-age=86400",
            "Content-Security-Policy": "default-src 'none'; sandbox",
            "Cross-Origin-Resource-Policy": "same-site",
        },
    )
