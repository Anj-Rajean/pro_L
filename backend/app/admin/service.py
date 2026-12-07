"""Cas d'utilisation de l'administration des comptes, rôles et sécurité."""

from __future__ import annotations

import uuid
from datetime import date, datetime, time, timedelta
from typing import Any, Literal

from sqlalchemy import Date, cast, func, or_, select
from sqlalchemy.orm import Session

from app.admin.schemas import (
    AdminSessionOut,
    AuditLogOut,
    CountBy,
    DailyCount,
    InvitationOut,
    RoleOut,
    StatisticsOut,
    UserDetailOut,
    UserListItem,
)
from app.audit import service as audit
from app.audit.models import AuditLog
from app.auth import sessions
from app.auth.models import LoginAttempt, UserSession
from app.auth.service import reauthenticate
from app.construction.models import ConstructionRequest
from app.core import clock
from app.core.errors import bad_request, conflict, forbidden, not_found, validation_failed
from app.core.request_meta import ClientInfo
from app.invitations.models import UserInvitation
from app.mfa import service as mfa
from app.mfa.models import UserMfa
from app.notifications.service import Notifier
from app.projects.models import Project
from app.rbac.catalog import ADMIN_PERMISSION_CODES, LOCKED_ADMIN_PERMISSIONS, PERMISSION_CODES
from app.rbac.models import Permission, Role
from app.users import repository as users
from app.users.models import User
from app.users.presenters import avatar_url
from app.users.schemas import RoleSummary

STATUS_LABELS = {
    "pending_verification": "En attente de vérification",
    "active": "Actif",
    "suspended": "Suspendu",
    "deactivated": "Désactivé",
}
SORTABLE = {
    "created_at": User.created_at,
    "last_login_at": User.last_login_at,
    "email": User.email,
    "last_name": User.last_name,
    "status": User.status,
}


# --- Lecture ---------------------------------------------------------------------------------


def _mfa_enabled_ids(db: Session, ids: list[uuid.UUID]) -> set[uuid.UUID]:
    if not ids:
        return set()
    return set(
        db.scalars(
            select(UserMfa.user_id).where(UserMfa.user_id.in_(ids), UserMfa.enabled_at.is_not(None))
        )
    )


def _item(user: User, mfa_ids: set[uuid.UUID]) -> UserListItem:
    return UserListItem(
        id=user.id,
        email=user.email,
        first_name=user.first_name,
        last_name=user.last_name,
        status=user.status,
        role=RoleSummary.model_validate(user.role),
        avatar_url=avatar_url(user),
        mfa_enabled=user.id in mfa_ids,
        created_at=user.created_at,
        last_login_at=user.last_login_at,
        anonymized_at=user.anonymized_at,
    )


def list_users(
    db: Session,
    *,
    q: str | None,
    role_id: uuid.UUID | None,
    status: str | None,
    sort: str,
    order: Literal["asc", "desc"],
    offset: int,
    limit: int,
) -> tuple[list[UserListItem], int]:
    stmt = select(User)
    if q:
        # Recherche paramétrée (aucune concaténation SQL) ; les jokers saisis sont neutralisés.
        escaped = q.replace("\\", "\\\\").replace("%", r"\%").replace("_", r"\_")
        pattern = f"%{escaped}%"
        stmt = stmt.where(
            or_(
                User.email.ilike(pattern, escape="\\"),
                User.first_name.ilike(pattern, escape="\\"),
                User.last_name.ilike(pattern, escape="\\"),
                (User.first_name + " " + User.last_name).ilike(pattern, escape="\\"),
            )
        )
    if role_id:
        stmt = stmt.where(User.role_id == role_id)
    if status:
        stmt = stmt.where(User.status == status)
    total = db.scalar(select(func.count()).select_from(stmt.subquery())) or 0
    column = SORTABLE[sort]
    ordering = column.asc().nulls_last() if order == "asc" else column.desc().nulls_last()
    rows = list(db.scalars(stmt.order_by(ordering, User.id).offset(offset).limit(limit)))
    mfa_ids = _mfa_enabled_ids(db, [u.id for u in rows])
    return [_item(u, mfa_ids) for u in rows], total


def get_user(db: Session, user_id: uuid.UUID, *, lock: bool = False) -> User:
    user = users.by_id(db, user_id, lock=lock)
    if user is None:
        raise not_found("Utilisateur introuvable.")
    return user


def user_detail(db: Session, user: User) -> UserDetailOut:
    record = mfa.get_mfa(db, user)
    enabled = bool(record and record.enabled_at)
    base = _item(user, {user.id} if enabled else set())
    active = [
        AdminSessionOut(
            id=s.id,
            device=s.device,
            browser=s.browser,
            ip_address=str(s.ip_address) if s.ip_address else None,
            created_at=s.created_at,
            last_activity_at=s.last_activity_at,
            expires_at=s.expires_at,
        )
        for s in db.scalars(
            select(UserSession)
            .where(UserSession.user_id == user.id, UserSession.revoked_at.is_(None))
            .order_by(UserSession.last_activity_at.desc())
        )
        if sessions.is_session_usable(s)
    ]
    return UserDetailOut(
        **base.model_dump(),
        phone=user.phone,
        email_verified=user.email_verified_at is not None,
        mfa_enabled_at=record.enabled_at if record else None,
        recovery_codes_remaining=mfa.remaining_recovery_codes(db, user) if enabled else 0,
        client_profile=user.client_profile if user.role.kind == "CLIENT" else None,
        engineer_profile=user.engineer_profile if user.role.kind == "ENGINEER" else None,
        sessions=active,
    )


# --- Garde-fous ------------------------------------------------------------------------------


def _not_self(actor: User, target: User) -> None:
    if actor.id == target.id:
        raise forbidden(
            "self_action_forbidden",
            "Vous ne pouvez pas effectuer cette action sur votre propre compte.",
        )


def _not_anonymized(target: User) -> None:
    if target.anonymized_at is not None:
        raise conflict(
            "account_anonymized", "Ce compte a été supprimé : ses données ont été effacées."
        )


def _active_admin_count(db: Session, *, excluding: uuid.UUID | None = None) -> int:
    stmt = (
        select(func.count())
        .select_from(User)
        .join(Role, Role.id == User.role_id)
        .where(Role.kind == "ADMIN", User.status == "active")
    )
    if excluding:
        stmt = stmt.where(User.id != excluding)
    return int(db.scalar(stmt) or 0)


def _protect_last_admin(db: Session, target: User) -> None:
    if (
        target.role.kind == "ADMIN"
        and target.status == "active"
        and _active_admin_count(db, excluding=target.id) == 0
    ):
        raise conflict("last_admin", "Impossible : c'est le dernier administrateur actif.")


# Affectations « en cours » d'un ingénieur :
# demandes à l'étude ou en devis, projets non réceptionnés.
ACTIVE_REQUEST_STATUSES = ("affectee", "etude", "faisable", "devis")
ACTIVE_PROJECT_STATUSES = ("planifie", "en_cours", "suspendu", "termine")


def _protect_engineer_assignments(db: Session, target: User) -> None:
    """Refuse de retirer un ingénieur qui a des affectations en cours (à réaffecter d'abord)."""
    if target.role.kind != "ENGINEER":
        return
    demands = (
        db.scalar(
            select(func.count())
            .select_from(ConstructionRequest)
            .where(
                ConstructionRequest.engineer_id == target.id,
                ConstructionRequest.status.in_(ACTIVE_REQUEST_STATUSES),
            )
        )
        or 0
    )
    projects = (
        db.scalar(
            select(func.count())
            .select_from(Project)
            .where(Project.engineer_id == target.id, Project.status.in_(ACTIVE_PROJECT_STATUSES))
        )
        or 0
    )
    if demands or projects:
        parts = [f"{demands} demande{'s' if demands > 1 else ''}"] if demands else []
        parts += [f"{projects} projet{'s' if projects > 1 else ''}"] if projects else []
        raise conflict(
            "engineer_has_assignments",
            "Impossible : cet ingénieur a des affectations en cours "
            f"({' et '.join(parts)}). Réaffectez-les d'abord.",
        )


def _can_grant(actor: User, codes: set[str]) -> None:
    """Empêche l'élévation de privilèges : un pouvoir d'administration ne se délègue que si on le
    détient. Les permissions métier (demandes, devis, tâches) relèvent du rôle attribué."""
    excess = (codes & ADMIN_PERMISSION_CODES) - actor.role.permission_codes
    if excess:
        raise forbidden(
            "privilege_escalation",
            "Vous ne pouvez pas accorder des permissions que vous ne possédez pas.",
        )


# --- Actions sur les comptes -----------------------------------------------------------------


def update_user(
    db: Session, actor: User, target: User, data: dict[str, Any], client: ClientInfo
) -> User:
    _not_anonymized(target)
    for field in ("first_name", "last_name"):
        if field in data and data[field] is None:
            raise validation_failed(field, "Ce champ est obligatoire.")
    for key, value in data.items():
        setattr(target, key, value)
    if data:
        audit.record(
            db,
            "admin.user_updated",
            actor_id=actor.id,
            target_type="user",
            target_id=target.id,
            client=client,
            details={"fields": sorted(data)},
        )
    db.commit()
    return target


def suspend(
    db: Session, actor: User, target: User, reason: str, client: ClientInfo, notifier: Notifier
) -> User:
    _not_self(actor, target)
    if target.status == "deactivated":
        raise bad_request("invalid_status", "Ce compte est désactivé.")
    if target.status == "suspended":
        return target
    _protect_last_admin(db, target)
    _protect_engineer_assignments(db, target)
    target.status = "suspended"
    count = sessions.revoke_all(db, target.id, "account_suspended")
    audit.record(
        db,
        "admin.user_suspended",
        actor_id=actor.id,
        target_type="user",
        target_id=target.id,
        client=client,
        details={"reason": reason, "sessions_revoked": count},
    )
    db.commit()
    notifier.account_suspended(target.email, target.first_name)
    return target


def activate(
    db: Session, actor: User, target: User, client: ClientInfo, notifier: Notifier
) -> User:
    _not_self(actor, target)
    _not_anonymized(target)
    if target.status == "active":
        return target
    was = target.status
    target.status = "active"
    target.deleted_at = None
    if was == "pending_verification":
        target.email_verified_at = target.email_verified_at or clock.utcnow()
    audit.record(
        db,
        "admin.user_activated",
        actor_id=actor.id,
        target_type="user",
        target_id=target.id,
        client=client,
        details={"previous_status": was},
    )
    db.commit()
    notifier.account_activated(target.email, target.first_name)
    return target


def deactivate(db: Session, actor: User, target: User, reason: str, client: ClientInfo) -> User:
    """Suppression logique : le compte et ses données liées (projets, devis…) sont conservés."""
    _not_self(actor, target)
    if target.status == "deactivated":
        return target
    _protect_last_admin(db, target)
    _protect_engineer_assignments(db, target)
    target.status = "deactivated"
    target.deleted_at = clock.utcnow()
    sessions.revoke_all(db, target.id, "account_deactivated")
    audit.record(
        db,
        "admin.user_deactivated",
        actor_id=actor.id,
        target_type="user",
        target_id=target.id,
        client=client,
        details={"reason": reason},
    )
    db.commit()
    return target


def anonymize(db: Session, actor: User, target: User, password: str, client: ClientInfo) -> User:
    """Effacement définitif des données personnelles d'un compte déjà désactivé."""
    from app.users import privacy

    _not_self(actor, target)
    if target.status != "deactivated":
        raise conflict(
            "not_deactivated", "Désactivez d'abord le compte avant d'effacer ses données."
        )
    reauthenticate(db, actor, password)
    privacy.anonymize(db, target, actor_id=actor.id, client=client)
    db.commit()
    return target


def change_role(
    db: Session,
    actor: User,
    target: User,
    role_id: uuid.UUID,
    password: str,
    client: ClientInfo,
    notifier: Notifier,
) -> User:
    _not_self(actor, target)
    _not_anonymized(target)
    reauthenticate(db, actor, password)
    role = db.get(Role, role_id)
    if role is None:
        raise validation_failed("role_id", "Rôle inconnu.")
    if role.id == target.role_id:
        return target
    _can_grant(actor, role.permission_codes)
    if target.role.kind == "ADMIN" and role.kind != "ADMIN":
        _protect_last_admin(db, target)
    if role.kind != "ENGINEER":
        _protect_engineer_assignments(db, target)
    previous = target.role
    target.role = role
    target.role_id = role.id
    users.ensure_profiles(target)
    # Droits et espace changent : reconnexion obligatoire (et activation MFA si requise).
    sessions.revoke_all(db, target.id, "role_changed")
    audit.record(
        db,
        "admin.user_role_changed",
        actor_id=actor.id,
        target_type="user",
        target_id=target.id,
        client=client,
        details={"from": previous.code, "to": role.code},
    )
    db.commit()
    notifier.role_changed(target.email, target.first_name, role.name)
    return target


def revoke_sessions(db: Session, actor: User, target: User, client: ClientInfo) -> int:
    count = sessions.revoke_all(db, target.id, "admin_revoked")
    audit.record(
        db,
        "admin.sessions_revoked",
        actor_id=actor.id,
        target_type="user",
        target_id=target.id,
        client=client,
        details={"sessions": count},
    )
    db.commit()
    return count


def revoke_one_session(
    db: Session, actor: User, target: User, session_id: uuid.UUID, client: ClientInfo
) -> None:
    session = db.get(UserSession, session_id)
    if session is None or session.user_id != target.id:
        raise not_found("Session introuvable.")
    sessions.revoke(db, session, "admin_revoked")
    audit.record(
        db,
        "admin.session_revoked",
        actor_id=actor.id,
        target_type="session",
        target_id=session.id,
        client=client,
        details={"user_id": target.id},
    )
    db.commit()


def mfa_recovery(
    db: Session,
    actor: User,
    target: User,
    reason: str,
    password: str,
    client: ClientInfo,
    notifier: Notifier,
) -> None:
    """Procédure de récupération MFA : réinitialisation tracée, notifiée, sessions fermées."""
    _not_self(actor, target)
    reauthenticate(db, actor, password)
    if not mfa.is_enabled(db, target):
        raise bad_request(
            "mfa_not_enabled", "La double authentification n'est pas active pour ce compte."
        )
    mfa.disable(db, target)
    count = sessions.revoke_all(db, target.id, "mfa_reset")
    audit.record(
        db,
        "admin.mfa_reset",
        actor_id=actor.id,
        target_type="user",
        target_id=target.id,
        client=client,
        details={"reason": reason, "sessions_revoked": count},
    )
    db.commit()
    notifier.mfa_reset_by_admin(target.email, target.first_name)


# --- Invitations -----------------------------------------------------------------------------


def invitation_out(invitation: UserInvitation, inviter_name: str | None) -> InvitationOut:
    now = clock.utcnow()
    if invitation.accepted_at:
        status = "accepted"
    elif invitation.revoked_at:
        status = "revoked"
    elif invitation.expires_at <= now:
        status = "expired"
    else:
        status = "pending"
    return InvitationOut(
        id=invitation.id,
        email=invitation.email,
        first_name=invitation.first_name,
        last_name=invitation.last_name,
        role=RoleSummary.model_validate(invitation.role),
        status=status,
        created_at=invitation.created_at,
        expires_at=invitation.expires_at,
        accepted_at=invitation.accepted_at,
        invited_by=inviter_name,
    )


def list_invitations(
    db: Session, status: str | None, offset: int, limit: int
) -> tuple[list[InvitationOut], int]:
    now = clock.utcnow()
    stmt = select(UserInvitation, User).outerjoin(User, User.id == UserInvitation.invited_by_id)
    conditions: dict[str, list[Any]] = {
        "pending": [
            UserInvitation.accepted_at.is_(None),
            UserInvitation.revoked_at.is_(None),
            UserInvitation.expires_at > now,
        ],
        "accepted": [UserInvitation.accepted_at.is_not(None)],
        "revoked": [UserInvitation.revoked_at.is_not(None)],
        "expired": [
            UserInvitation.accepted_at.is_(None),
            UserInvitation.revoked_at.is_(None),
            UserInvitation.expires_at <= now,
        ],
    }
    if status:
        stmt = stmt.where(*conditions[status])
    total = db.scalar(select(func.count()).select_from(stmt.subquery())) or 0
    rows = db.execute(
        stmt.order_by(UserInvitation.created_at.desc()).offset(offset).limit(limit)
    ).all()
    return [
        invitation_out(inv, inviter.full_name if inviter else None) for inv, inviter in rows
    ], total


def check_invitable_role(actor: User, role: Role | None) -> Role:
    if role is None:
        raise validation_failed("role_id", "Rôle inconnu.")
    if role.kind == "CLIENT":
        raise validation_failed("role_id", "Les clients créent leur compte eux-mêmes.")
    _can_grant(actor, role.permission_codes)
    return role


# --- Rôles et permissions --------------------------------------------------------------------


def _user_counts(db: Session) -> dict[uuid.UUID, int]:
    return dict(db.execute(select(User.role_id, func.count()).group_by(User.role_id)).all())


def role_out(role: Role, counts: dict[uuid.UUID, int]) -> RoleOut:
    return RoleOut(
        id=role.id,
        code=role.code,
        name=role.name,
        description=role.description,
        kind=role.kind,
        is_system=role.is_system,
        mfa_required=role.mfa_required,
        user_count=counts.get(role.id, 0),
        permissions=sorted(role.permission_codes),
    )


def list_roles(db: Session) -> list[RoleOut]:
    counts = _user_counts(db)
    return [
        role_out(r, counts)
        for r in db.scalars(select(Role).order_by(Role.is_system.desc(), Role.name))
    ]


def _permissions_for(db: Session, codes: list[str]) -> list[Permission]:
    unknown = set(codes) - PERMISSION_CODES
    if unknown:
        raise validation_failed(
            "permission_codes", f"Permissions inconnues : {', '.join(sorted(unknown))}."
        )
    return list(db.scalars(select(Permission).where(Permission.code.in_(set(codes)))))


def _check_known(codes: set[str]) -> None:
    unknown = codes - PERMISSION_CODES
    if unknown:
        raise validation_failed(
            "permission_codes", f"Permissions inconnues : {', '.join(sorted(unknown))}."
        )


def create_role(db: Session, actor: User, data: dict[str, Any], client: ClientInfo) -> RoleOut:
    codes = set(data.pop("permission_codes"))
    _check_known(codes)
    _can_grant(actor, codes)
    if db.scalar(
        select(Role).where(
            or_(Role.code == data["code"], func.lower(Role.name) == data["name"].lower())
        )
    ):
        raise conflict("role_exists", "Un rôle porte déjà ce code ou ce nom.", "code")
    role = Role(**data, is_system=False)
    role.permissions = _permissions_for(db, sorted(codes))
    db.add(role)
    db.flush()
    audit.record(
        db,
        "admin.role_created",
        actor_id=actor.id,
        target_type="role",
        target_id=role.id,
        client=client,
        details={"code": role.code, "permissions": sorted(codes)},
    )
    db.commit()
    return role_out(role, {})


def update_role(
    db: Session, actor: User, role: Role, data: dict[str, Any], client: ClientInfo
) -> RoleOut:
    if "name" in data:
        if data["name"] is None or len(data["name"]) < 2:
            raise validation_failed("name", "2 caractères minimum.")
        clash = db.scalar(
            select(Role).where(func.lower(Role.name) == data["name"].lower(), Role.id != role.id)
        )
        if clash:
            raise conflict("role_exists", "Un rôle porte déjà ce nom.", "name")
    if data.get("mfa_required") is False and role.kind == "ADMIN":
        raise forbidden(
            "mfa_required_for_admin",
            "La double authentification reste obligatoire pour les administrateurs.",
        )
    for key, value in data.items():
        if value is not None:
            setattr(role, key, value)
    audit.record(
        db,
        "admin.role_updated",
        actor_id=actor.id,
        target_type="role",
        target_id=role.id,
        client=client,
        details={"fields": sorted(data)},
    )
    db.commit()
    return role_out(role, _user_counts(db))


def set_role_permissions(
    db: Session, actor: User, role: Role, codes: list[str], client: ClientInfo
) -> RoleOut:
    if role.id == actor.role_id:
        raise forbidden(
            "self_role_edit", "Vous ne pouvez pas modifier les permissions de votre propre rôle."
        )
    wanted = set(codes)
    _check_known(wanted)
    before = role.permission_codes
    # Ajouts comme retraits ne portent que sur des permissions détenues par l'acteur.
    _can_grant(actor, wanted ^ before)
    if role.is_system and role.code == "ADMIN":
        missing = LOCKED_ADMIN_PERMISSIONS - wanted
        if missing:
            raise forbidden(
                "locked_permission",
                "Ces permissions sont indispensables au rôle Administrateur : "
                + ", ".join(sorted(missing))
                + ".",
            )
    role.permissions = _permissions_for(db, sorted(wanted))
    audit.record(
        db,
        "admin.role_permissions_changed",
        actor_id=actor.id,
        target_type="role",
        target_id=role.id,
        client=client,
        details={"added": sorted(wanted - before), "removed": sorted(before - wanted)},
    )
    db.commit()
    return role_out(role, _user_counts(db))


def delete_role(db: Session, actor: User, role: Role, client: ClientInfo) -> None:
    if role.is_system:
        raise forbidden("system_role", "Les rôles système ne peuvent pas être supprimés.")
    if _user_counts(db).get(role.id, 0) or db.scalar(
        select(func.count())
        .select_from(UserInvitation)
        .where(
            UserInvitation.role_id == role.id,
            UserInvitation.accepted_at.is_(None),
            UserInvitation.revoked_at.is_(None),
        )
    ):
        raise conflict(
            "role_in_use", "Ce rôle est attribué à des utilisateurs ou à des invitations."
        )
    audit.record(
        db,
        "admin.role_deleted",
        actor_id=actor.id,
        target_type="role",
        target_id=role.id,
        client=client,
        details={"code": role.code},
    )
    db.delete(role)
    db.commit()


# --- Audit et statistiques -------------------------------------------------------------------


def list_audit(
    db: Session,
    *,
    action: str | None,
    actor_id: uuid.UUID | None,
    target_id: uuid.UUID | None,
    since: datetime | None,
    until: datetime | None,
    offset: int,
    limit: int,
) -> tuple[list[AuditLogOut], int]:
    stmt = select(AuditLog, User.email).outerjoin(User, User.id == AuditLog.actor_id)
    if action:
        stmt = stmt.where(AuditLog.action.startswith(action, autoescape=True))
    if actor_id:
        stmt = stmt.where(AuditLog.actor_id == actor_id)
    if target_id:
        stmt = stmt.where(AuditLog.target_id == target_id)
    if since:
        stmt = stmt.where(AuditLog.created_at >= since)
    if until:
        stmt = stmt.where(AuditLog.created_at <= until)
    total = db.scalar(select(func.count()).select_from(stmt.subquery())) or 0
    rows = db.execute(
        stmt.order_by(AuditLog.created_at.desc(), AuditLog.id).offset(offset).limit(limit)
    ).all()
    return [
        AuditLogOut(
            id=log.id,
            created_at=log.created_at,
            action=log.action,
            actor_id=log.actor_id,
            actor_email=email,
            target_type=log.target_type,
            target_id=log.target_id,
            ip_address=str(log.ip_address) if log.ip_address else None,
            details=log.details,
        )
        for log, email in rows
    ], total


def _daily(db: Session, column: Any, since: datetime, *where: Any, days: int) -> list[DailyCount]:
    # Les jours sont ceux de Madagascar, comme partout dans l'application.
    day = cast(func.timezone(clock.MADAGASCAR.utcoffset(None), column), Date)
    counts: dict[date, int] = dict(
        db.execute(select(day, func.count()).where(column >= since, *where).group_by(day)).all()
    )
    start = since.date()
    return [
        DailyCount(day=start + timedelta(days=i), count=counts.get(start + timedelta(days=i), 0))
        for i in range(days + 1)
    ]


def statistics(db: Session) -> StatisticsOut:
    now = clock.utcnow()
    total = int(db.scalar(select(func.count()).select_from(User)) or 0)
    by_role = [
        CountBy(key=code, label=name, count=n)
        for code, name, n in db.execute(
            select(Role.code, Role.name, func.count(User.id))
            .outerjoin(User, User.role_id == Role.id)
            .group_by(Role.id)
            .order_by(Role.name)
        ).all()
    ]
    status_counts = dict(db.execute(select(User.status, func.count()).group_by(User.status)).all())
    by_status = [
        CountBy(key=k, label=v, count=int(status_counts.get(k, 0)))
        for k, v in STATUS_LABELS.items()
    ]
    mfa_count = int(
        db.scalar(select(func.count()).select_from(UserMfa).where(UserMfa.enabled_at.is_not(None)))
        or 0
    )
    active_sessions = int(
        db.scalar(
            select(func.count())
            .select_from(UserSession)
            .where(UserSession.revoked_at.is_(None), UserSession.expires_at > now)
        )
        or 0
    )
    midnight = datetime.combine(clock.today(), time.min, tzinfo=clock.MADAGASCAR)
    since30 = midnight - timedelta(days=30)
    since7 = midnight - timedelta(days=7)
    failed = int(
        db.scalar(
            select(func.count())
            .select_from(LoginAttempt)
            .where(LoginAttempt.created_at >= since7, LoginAttempt.success.is_(False))
        )
        or 0
    )
    pending_inv = int(
        db.scalar(
            select(func.count())
            .select_from(UserInvitation)
            .where(
                UserInvitation.accepted_at.is_(None),
                UserInvitation.revoked_at.is_(None),
                UserInvitation.expires_at > now,
            )
        )
        or 0
    )
    return StatisticsOut(
        total_users=total,
        by_role=by_role,
        by_status=by_status,
        mfa_enabled=mfa_count,
        mfa_rate=round(mfa_count / total, 4) if total else 0.0,
        active_sessions=active_sessions,
        registrations_last_30_days=_daily(db, User.created_at, since30, days=30),
        logins_last_7_days=_daily(
            db, LoginAttempt.created_at, since7, LoginAttempt.success.is_(True), days=7
        ),
        failed_logins_last_7_days=failed,
        pending_invitations=pending_inv,
    )
