"""Routes /admin : réservées aux permissions d'administration (contrôlées côté serveur)."""

from __future__ import annotations

import uuid
from datetime import datetime
from typing import Annotated, Any, Literal

from fastapi import APIRouter, Depends, Query, Response, status
from sqlalchemy import select

from app.admin import service
from app.admin.schemas import (
    AdminUserUpdateIn,
    AuditLogOut,
    InvitationIn,
    InvitationOut,
    PermissionOut,
    ReasonIn,
    ReauthReasonIn,
    RoleChangeIn,
    RoleCreateIn,
    RoleOut,
    RolePermissionsIn,
    RoleUpdateIn,
    SecurityPolicyIn,
    SecurityPolicyOut,
    StatisticsOut,
    UserDetailOut,
    UserListItem,
)
from app.audit import service as audit
from app.auth.deps import AuthContext, Client, DbSession, NotifierDep, require_permission
from app.auth.schemas import PasswordIn
from app.core.errors import not_found
from app.core.schemas import Page
from app.invitations import service as invitations
from app.policy.service import get_policy
from app.rbac.models import Permission, Role

router = APIRouter(prefix="/admin", tags=["Administration"])

Responses = dict[int | str, dict[str, Any]]
E403: Responses = {403: {"description": "Permission manquante ou action interdite"}}
E404: Responses = {404: {"description": "Introuvable"}}
E409: Responses = {409: {"description": "Conflit (dernier administrateur, doublon…)"}}


AuditRead = Annotated[AuthContext, Depends(require_permission("audit.read"))]
MfaReset = Annotated[AuthContext, Depends(require_permission("mfa.reset"))]
PermissionsManage = Annotated[AuthContext, Depends(require_permission("permissions.manage"))]
PolicyManage = Annotated[AuthContext, Depends(require_permission("policy.manage"))]
RolesManage = Annotated[AuthContext, Depends(require_permission("roles.manage"))]
RolesRead = Annotated[AuthContext, Depends(require_permission("roles.read"))]
SessionsRevoke = Annotated[AuthContext, Depends(require_permission("sessions.revoke"))]
StatsRead = Annotated[AuthContext, Depends(require_permission("stats.read"))]
UsersActivate = Annotated[AuthContext, Depends(require_permission("users.activate"))]
UsersChangeRole = Annotated[AuthContext, Depends(require_permission("users.change_role"))]
UsersCreate = Annotated[AuthContext, Depends(require_permission("users.create"))]
UsersRead = Annotated[AuthContext, Depends(require_permission("users.read"))]
UsersSuspend = Annotated[AuthContext, Depends(require_permission("users.suspend"))]
UsersUpdate = Annotated[AuthContext, Depends(require_permission("users.update"))]


PageNum = Annotated[int, Query(ge=1, le=10_000)]
PageSize = Annotated[int, Query(ge=1, le=100)]


# --- Utilisateurs ----------------------------------------------------------------------------


@router.get(
    "/users",
    response_model=Page[UserListItem],
    summary="Lister les utilisateurs",
    description="Permission `users.read`. Recherche, filtres, tri et pagination côté serveur.",
    responses=E403,
)
def list_users(
    auth: UsersRead,
    db: DbSession,
    q: Annotated[str | None, Query(max_length=100)] = None,
    role_id: uuid.UUID | None = None,
    status_: Annotated[
        Literal["pending_verification", "active", "suspended", "deactivated"] | None,
        Query(alias="status"),
    ] = None,
    sort: Literal["created_at", "last_login_at", "email", "last_name", "status"] = "created_at",
    order: Literal["asc", "desc"] = "desc",
    page: PageNum = 1,
    page_size: PageSize = 20,
) -> Page[UserListItem]:
    items, total = service.list_users(
        db,
        q=q.strip() if q else None,
        role_id=role_id,
        status=status_,
        sort=sort,
        order=order,
        offset=(page - 1) * page_size,
        limit=page_size,
    )
    return Page(items=items, total=total, page=page, page_size=page_size)


@router.get(
    "/users/statistics",
    response_model=StatisticsOut,
    summary="Statistiques des utilisateurs",
    responses=E403,
)
def statistics(auth: StatsRead, db: DbSession) -> StatisticsOut:
    return service.statistics(db)


@router.post(
    "/users",
    response_model=InvitationOut,
    status_code=status.HTTP_201_CREATED,
    summary="Créer un utilisateur (par invitation)",
    description="Crée une invitation : le compte est créé quand l'invité choisit son mot de passe. Identique à `POST /admin/invitations`.",
    responses={**E403, **E409},
)
def create_user(
    body: InvitationIn,
    auth: UsersCreate,
    db: DbSession,
    client: Client,
    notifier: NotifierDep,
) -> InvitationOut:
    return _invite(body, auth, db, client, notifier)


@router.get(
    "/users/{user_id}",
    response_model=UserDetailOut,
    summary="Détail d'un utilisateur",
    responses={**E403, **E404},
)
def get_user(user_id: uuid.UUID, auth: UsersRead, db: DbSession) -> UserDetailOut:
    return service.user_detail(db, service.get_user(db, user_id))


@router.patch(
    "/users/{user_id}",
    response_model=UserDetailOut,
    summary="Modifier un utilisateur",
    description="Seuls prénom, nom et téléphone sont modifiables ici ; rôle et statut ont leurs propres routes.",
    responses={**E403, **E404},
)
def update_user(
    user_id: uuid.UUID,
    body: AdminUserUpdateIn,
    auth: UsersUpdate,
    db: DbSession,
    client: Client,
) -> UserDetailOut:
    target = service.get_user(db, user_id, lock=True)
    service.update_user(db, auth.user, target, body.model_dump(exclude_unset=True), client)
    return service.user_detail(db, target)


@router.post(
    "/users/{user_id}/activate",
    response_model=UserDetailOut,
    summary="Activer un compte",
    responses={**E403, **E404},
)
def activate(
    user_id: uuid.UUID,
    auth: UsersActivate,
    db: DbSession,
    client: Client,
    notifier: NotifierDep,
) -> UserDetailOut:
    target = service.get_user(db, user_id, lock=True)
    return service.user_detail(db, service.activate(db, auth.user, target, client, notifier))


@router.post(
    "/users/{user_id}/suspend",
    response_model=UserDetailOut,
    summary="Suspendre un compte",
    description="Révoque toutes les sessions du compte. Refusé pour soi-même et pour le dernier administrateur actif.",
    responses={**E403, **E404, **E409},
)
def suspend(
    user_id: uuid.UUID,
    body: ReasonIn,
    auth: UsersSuspend,
    db: DbSession,
    client: Client,
    notifier: NotifierDep,
) -> UserDetailOut:
    target = service.get_user(db, user_id, lock=True)
    return service.user_detail(
        db, service.suspend(db, auth.user, target, body.reason, client, notifier)
    )


@router.post(
    "/users/{user_id}/deactivate",
    response_model=UserDetailOut,
    summary="Désactiver un compte (suppression logique)",
    description="Le compte ne peut plus se connecter ; ses projets, demandes et devis sont conservés.",
    responses={**E403, **E404, **E409},
)
def deactivate(
    user_id: uuid.UUID, body: ReasonIn, auth: UsersSuspend, db: DbSession, client: Client
) -> UserDetailOut:
    target = service.get_user(db, user_id, lock=True)
    return service.user_detail(db, service.deactivate(db, auth.user, target, body.reason, client))


@router.post(
    "/users/{user_id}/anonymize",
    response_model=UserDetailOut,
    summary="Effacer les données personnelles d'un compte désactivé",
    description="Irréversible. Exige le mot de passe de l'administrateur. Les demandes, devis et "
    "projets sont conservés et rattachés à un compte anonyme. Refusé tant que le compte a des "
    "dossiers en cours.",
    responses={**E403, **E404, **E409},
)
def anonymize(
    user_id: uuid.UUID, body: PasswordIn, auth: UsersSuspend, db: DbSession, client: Client
) -> UserDetailOut:
    target = service.get_user(db, user_id, lock=True)
    return service.user_detail(db, service.anonymize(db, auth.user, target, body.password, client))


@router.put(
    "/users/{user_id}/role",
    response_model=UserDetailOut,
    summary="Changer le rôle",
    description="Exige le mot de passe de l'administrateur. Révoque les sessions de l'utilisateur.",
    responses={**E403, **E404, **E409},
)
def change_role(
    user_id: uuid.UUID,
    body: RoleChangeIn,
    auth: UsersChangeRole,
    db: DbSession,
    client: Client,
    notifier: NotifierDep,
) -> UserDetailOut:
    target = service.get_user(db, user_id, lock=True)
    return service.user_detail(
        db,
        service.change_role(db, auth.user, target, body.role_id, body.password, client, notifier),
    )


@router.post(
    "/users/{user_id}/revoke-sessions",
    status_code=status.HTTP_204_NO_CONTENT,
    summary="Révoquer toutes les sessions",
    responses={**E403, **E404},
)
def revoke_sessions(
    user_id: uuid.UUID, auth: SessionsRevoke, db: DbSession, client: Client
) -> Response:
    service.revoke_sessions(db, auth.user, service.get_user(db, user_id), client)
    return Response(status_code=status.HTTP_204_NO_CONTENT)


@router.delete(
    "/users/{user_id}/sessions/{session_id}",
    status_code=status.HTTP_204_NO_CONTENT,
    summary="Révoquer une session",
    responses={**E403, **E404},
)
def revoke_session(
    user_id: uuid.UUID,
    session_id: uuid.UUID,
    auth: SessionsRevoke,
    db: DbSession,
    client: Client,
) -> Response:
    service.revoke_one_session(db, auth.user, service.get_user(db, user_id), session_id, client)
    return Response(status_code=status.HTTP_204_NO_CONTENT)


@router.post(
    "/users/{user_id}/mfa-recovery",
    response_model=UserDetailOut,
    summary="Récupération MFA",
    description="Réinitialise la MFA d'un utilisateur ayant perdu son appareil : exige le mot de passe de l'administrateur et un motif, ferme toutes les sessions, notifie l'utilisateur et trace l'action. L'utilisateur devra reconfigurer la MFA à sa prochaine connexion si son rôle l'exige.",
    responses={**E403, **E404},
)
def mfa_recovery(
    user_id: uuid.UUID,
    body: ReauthReasonIn,
    auth: MfaReset,
    db: DbSession,
    client: Client,
    notifier: NotifierDep,
) -> UserDetailOut:
    target = service.get_user(db, user_id, lock=True)
    service.mfa_recovery(db, auth.user, target, body.reason, body.password, client, notifier)
    return service.user_detail(db, target)


# --- Invitations -----------------------------------------------------------------------------


def _invite(
    body: InvitationIn, auth: AuthContext, db: DbSession, client: Client, notifier: NotifierDep
) -> InvitationOut:
    role = service.check_invitable_role(auth.user, db.get(Role, body.role_id))
    invitation = invitations.create(
        db,
        inviter=auth.user,
        email=body.email,
        first_name=body.first_name,
        last_name=body.last_name,
        role=role,
        client=client,
        notifier=notifier,
    )
    return service.invitation_out(invitation, auth.user.full_name)


@router.get(
    "/invitations",
    response_model=Page[InvitationOut],
    summary="Lister les invitations",
    responses=E403,
)
def list_invitations(
    auth: UsersCreate,
    db: DbSession,
    status_: Annotated[
        Literal["pending", "accepted", "revoked", "expired"] | None, Query(alias="status")
    ] = None,
    page: PageNum = 1,
    page_size: PageSize = 20,
) -> Page[InvitationOut]:
    items, total = service.list_invitations(db, status_, (page - 1) * page_size, page_size)
    return Page(items=items, total=total, page=page, page_size=page_size)


@router.post(
    "/invitations",
    response_model=InvitationOut,
    status_code=status.HTTP_201_CREATED,
    summary="Inviter un ingénieur ou un administrateur",
    responses={**E403, **E409},
)
def invite(
    body: InvitationIn,
    auth: UsersCreate,
    db: DbSession,
    client: Client,
    notifier: NotifierDep,
) -> InvitationOut:
    return _invite(body, auth, db, client, notifier)


@router.post(
    "/invitations/{invitation_id}/resend",
    response_model=InvitationOut,
    summary="Renvoyer une invitation (nouveau lien)",
    responses={**E403, **E404},
)
def resend_invitation(
    invitation_id: uuid.UUID,
    auth: UsersCreate,
    db: DbSession,
    client: Client,
    notifier: NotifierDep,
) -> InvitationOut:
    invitation = invitations.resend(db, invitation_id, auth.user, client, notifier)
    return service.invitation_out(invitation, auth.user.full_name)


@router.post(
    "/invitations/{invitation_id}/revoke",
    status_code=status.HTTP_204_NO_CONTENT,
    summary="Révoquer une invitation",
    responses={**E403, **E404},
)
def revoke_invitation(
    invitation_id: uuid.UUID, auth: UsersCreate, db: DbSession, client: Client
) -> Response:
    invitations.revoke(db, invitation_id, auth.user, client)
    return Response(status_code=status.HTTP_204_NO_CONTENT)


# --- Rôles et permissions --------------------------------------------------------------------


def _role(db: DbSession, role_id: uuid.UUID) -> Role:
    role = db.get(Role, role_id, with_for_update=True)
    if role is None:
        raise not_found("Rôle introuvable.")
    return role


@router.get("/roles", response_model=list[RoleOut], summary="Lister les rôles", responses=E403)
def list_roles(auth: RolesRead, db: DbSession) -> list[RoleOut]:
    return service.list_roles(db)


@router.post(
    "/roles",
    response_model=RoleOut,
    status_code=status.HTTP_201_CREATED,
    summary="Créer un rôle",
    responses={**E403, **E409},
)
def create_role(body: RoleCreateIn, auth: RolesManage, db: DbSession, client: Client) -> RoleOut:
    return service.create_role(db, auth.user, body.model_dump(), client)


@router.patch(
    "/roles/{role_id}",
    response_model=RoleOut,
    summary="Modifier un rôle",
    responses={**E403, **E404, **E409},
)
def update_role(
    role_id: uuid.UUID,
    body: RoleUpdateIn,
    auth: RolesManage,
    db: DbSession,
    client: Client,
) -> RoleOut:
    return service.update_role(
        db, auth.user, _role(db, role_id), body.model_dump(exclude_unset=True), client
    )


@router.delete(
    "/roles/{role_id}",
    status_code=status.HTTP_204_NO_CONTENT,
    summary="Supprimer un rôle personnalisé",
    responses={**E403, **E404, **E409},
)
def delete_role(role_id: uuid.UUID, auth: RolesManage, db: DbSession, client: Client) -> Response:
    service.delete_role(db, auth.user, _role(db, role_id), client)
    return Response(status_code=status.HTTP_204_NO_CONTENT)


@router.get(
    "/permissions",
    response_model=list[PermissionOut],
    summary="Lister les permissions",
    responses=E403,
)
def list_permissions(auth: RolesRead, db: DbSession) -> list[PermissionOut]:
    return [
        PermissionOut.model_validate(p)
        for p in db.scalars(select(Permission).order_by(Permission.category, Permission.code))
    ]


@router.put(
    "/roles/{role_id}/permissions",
    response_model=RoleOut,
    summary="Définir les permissions d'un rôle",
    description="Remplace la liste des permissions. Interdit sur son propre rôle ; seules des permissions détenues par l'administrateur peuvent être accordées ou retirées.",
    responses={**E403, **E404},
)
def set_permissions(
    role_id: uuid.UUID,
    body: RolePermissionsIn,
    auth: PermissionsManage,
    db: DbSession,
    client: Client,
) -> RoleOut:
    return service.set_role_permissions(
        db, auth.user, _role(db, role_id), body.permission_codes, client
    )


# --- Audit et politique ----------------------------------------------------------------------


@router.get(
    "/audit-logs", response_model=Page[AuditLogOut], summary="Journal d'audit", responses=E403
)
def audit_logs(
    auth: AuditRead,
    db: DbSession,
    action: Annotated[str | None, Query(max_length=60, pattern=r"^[a-z_.]+$")] = None,
    actor_id: uuid.UUID | None = None,
    target_id: uuid.UUID | None = None,
    since: datetime | None = None,
    until: datetime | None = None,
    page: PageNum = 1,
    page_size: PageSize = 50,
) -> Page[AuditLogOut]:
    items, total = service.list_audit(
        db,
        action=action,
        actor_id=actor_id,
        target_id=target_id,
        since=since,
        until=until,
        offset=(page - 1) * page_size,
        limit=page_size,
    )
    return Page(items=items, total=total, page=page, page_size=page_size)


@router.get(
    "/security-policy",
    response_model=SecurityPolicyOut,
    summary="Politique de sécurité",
    responses=E403,
)
def get_security_policy(auth: PolicyManage, db: DbSession) -> SecurityPolicyOut:
    return SecurityPolicyOut.model_validate(get_policy(db))


@router.patch(
    "/security-policy",
    response_model=SecurityPolicyOut,
    summary="Modifier la politique de sécurité",
    responses=E403,
)
def update_security_policy(
    body: SecurityPolicyIn, auth: PolicyManage, db: DbSession, client: Client
) -> SecurityPolicyOut:
    policy = get_policy(db)
    changes = {k: v for k, v in body.model_dump(exclude_unset=True).items() if v is not None}
    for key, value in changes.items():
        setattr(policy, key, value)
    audit.record(db, "admin.policy_updated", actor_id=auth.user.id, client=client, details=changes)
    db.commit()
    db.refresh(policy)
    return SecurityPolicyOut.model_validate(policy)
