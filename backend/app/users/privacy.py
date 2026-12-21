"""Données personnelles : export (portabilité) et suppression du compte par anonymisation.

Principes :
- L'export ne contient aucun secret : ni hash de mot de passe, ni secret MFA, ni jeton.
- La suppression efface ce qui identifie la personne et conserve les données métier (demandes,
  devis, projets) indispensables aux autres parties ; elles ne pointent plus que vers un compte
  anonyme. Elle est irréversible.
"""

from __future__ import annotations

import uuid
from datetime import timedelta
from typing import Any

from fastapi.encoders import jsonable_encoder
from sqlalchemy import Select, delete, func, or_, select, update
from sqlalchemy.orm import Session

from app.audit import service as audit
from app.audit.models import AuditLog
from app.auth import rate_limit, sessions
from app.auth.models import (
    EmailVerificationToken,
    KnownDevice,
    LoginAttempt,
    OAuthLoginTicket,
    PasswordResetToken,
    UserIdentity,
    UserSession,
)
from app.construction.models import (
    ConstructionRequest,
    MatchingMessage,
    OpportunityFavorite,
    OpportunityReport,
    RequestApplication,
    RequestAssignment,
)
from app.core import clock
from app.core.errors import bad_request, conflict, validation_failed
from app.core.request_meta import ClientInfo
from app.core.security import has_usable_password, unusable_password, verify_password
from app.db.base import Base
from app.estimation.models import Simulation
from app.legal import service as legal
from app.legal.models import UserPrivacyPreference
from app.mfa import service as mfa
from app.mfa.models import MfaChallenge, MfaRecoveryCode, UserMfa
from app.notifications.models import Notification
from app.projects.models import Project
from app.quotes.models import Quote
from app.users import avatars
from app.users.models import EngineerVerificationEvent, User

EXPORT_FORMAT_VERSION = 1
DELETE_CONFIRMATION = "SUPPRIMER"
ANONYMOUS_DOMAIN = "anonyme.invalid"

# Demandes encore en cours (un projet en cours est contrôlé séparément).
OPEN_REQUEST_STATUSES = ("soumise", "affectee", "etude", "faisable", "devis")
OPEN_PROJECT_STATUSES = ("planifie", "en_cours", "suspendu", "termine", "receptionne")

# Colonnes jamais exportées, quelle que soit la table.
_NEVER_EXPORTED = {"password_hash", "token_hash", "secret_encrypted", "code_hash"}


def _row(obj: Base, *, exclude: set[str] = frozenset()) -> dict[str, Any]:  # type: ignore[assignment]
    mapper = obj.__mapper__
    return {
        attr.key: getattr(obj, attr.key)
        for attr in mapper.column_attrs
        if attr.key not in _NEVER_EXPORTED and attr.key not in exclude
    }


def _rows(db: Session, stmt: Select[Any], **kwargs: Any) -> list[dict[str, Any]]:
    return [_row(obj, **kwargs) for obj in db.scalars(stmt)]


# --- Export ----------------------------------------------------------------------------------


def export_data(db: Session, user: User, client: ClientInfo) -> dict[str, Any]:
    """Toutes les données personnelles du compte, dans un format lisible par une machine."""
    rate_limit.hit(db, f"export:user:{user.id}", limit=5, window=timedelta(hours=1))
    request_ids = select(ConstructionRequest.id).where(ConstructionRequest.client_id == user.id)
    data = {
        "format": "iolty-export",
        "version": EXPORT_FORMAT_VERSION,
        "generated_at": clock.utcnow(),
        "account": {
            **_row(user, exclude={"avatar_key"}),
            "role": {"code": user.role.code, "name": user.role.name},
            "has_password": has_usable_password(user.password_hash),
            "has_photo": user.avatar_key is not None,
            "mfa_enabled": mfa.is_enabled(db, user),
        },
        "client_profile": _row(user.client_profile) if user.client_profile else None,
        "engineer_profile": _row(user.engineer_profile) if user.engineer_profile else None,
        "engineer_verification_history": _rows(
            db,
            select(EngineerVerificationEvent)
            .where(EngineerVerificationEvent.engineer_id == user.id)
            .order_by(EngineerVerificationEvent.created_at.desc()),
        ),
        "notification_preferences": (
            _row(user.notification_preferences) if user.notification_preferences else None
        ),
        "notifications": _rows(
            db,
            select(Notification)
            .where(Notification.user_id == user.id)
            .order_by(Notification.created_at.desc()),
        ),
        "legal_acceptances": legal.list_acceptances(db, user),
        "privacy_preferences": legal.preferences(db, user),
        "linked_accounts": _rows(
            db, select(UserIdentity).where(UserIdentity.user_id == user.id), exclude={"user_id"}
        ),
        "sessions": _rows(
            db,
            select(UserSession)
            .where(UserSession.user_id == user.id)
            .order_by(UserSession.created_at.desc()),
        ),
        "login_history": _rows(
            db,
            select(LoginAttempt)
            .where(LoginAttempt.user_id == user.id)
            .order_by(LoginAttempt.created_at.desc())
            .limit(1000),
        ),
        "simulations": _rows(
            db,
            select(Simulation)
            .where(Simulation.user_id == user.id)
            .order_by(Simulation.created_at.desc()),
        ),
        "matching_messages": _rows(
            db, select(MatchingMessage).where(MatchingMessage.author_id == user.id)
        ),
        "opportunity_reports": _rows(
            db, select(OpportunityReport).where(OpportunityReport.reporter_id == user.id)
        ),
        "applications": _rows(
            db, select(RequestApplication).where(RequestApplication.engineer_id == user.id)
        ),
        "matching_assignments": _rows(
            db,
            select(RequestAssignment).where(
                or_(
                    RequestAssignment.engineer_id == user.id,
                    RequestAssignment.proposed_by == user.id,
                )
            ),
        ),
        "opportunity_favorites": _rows(
            db, select(OpportunityFavorite).where(OpportunityFavorite.engineer_id == user.id)
        ),
        "construction_requests": _rows(
            db,
            select(ConstructionRequest)
            .where(ConstructionRequest.client_id == user.id)
            .order_by(ConstructionRequest.created_at.desc()),
        ),
        # Seuls les devis transmis au client lui appartiennent (un brouillon est interne).
        "quotes": [
            {**_row(q), "lines": [_row(line) for line in q.lines]}
            for q in db.scalars(
                select(Quote)
                .where(Quote.request_id.in_(request_ids), Quote.status != "brouillon")
                .order_by(Quote.created_at.desc())
            )
        ],
        "projects": _rows(
            db,
            select(Project).where(Project.client_id == user.id).order_by(Project.created_at.desc()),
        ),
        "activity_log": _rows(
            db,
            select(AuditLog)
            .where(AuditLog.actor_id == user.id)
            .order_by(AuditLog.created_at.desc())
            .limit(1000),
        ),
    }
    audit.record(
        db,
        "user.data_exported",
        actor_id=user.id,
        target_type="user",
        target_id=user.id,
        client=client,
    )
    db.commit()
    result: dict[str, Any] = jsonable_encoder(data)
    return result


# --- Suppression (anonymisation) -------------------------------------------------------------


def blocking_reasons(db: Session, user: User) -> list[str]:
    """Ce qui empêche d'effacer le compte maintenant (travail en cours pour d'autres parties)."""
    reasons: list[str] = []
    open_requests = db.scalar(
        select(func.count())
        .select_from(ConstructionRequest)
        .where(
            or_(
                ConstructionRequest.client_id == user.id, ConstructionRequest.engineer_id == user.id
            ),
            ConstructionRequest.status.in_(OPEN_REQUEST_STATUSES),
        )
    )
    if open_requests:
        reasons.append(f"{open_requests} demande(s) de construction en cours")
    open_projects = db.scalar(
        select(func.count())
        .select_from(Project)
        .where(
            or_(Project.client_id == user.id, Project.engineer_id == user.id),
            Project.status.in_(OPEN_PROJECT_STATUSES),
        )
    )
    if open_projects:
        reasons.append(f"{open_projects} projet(s) non clôturé(s)")
    if user.role.kind == "ADMIN" and user.status == "active":
        others = db.scalar(
            select(func.count())
            .select_from(User)
            .where(User.id != user.id, User.status == "active", User.role_id.in_(_admin_roles()))
        )
        if not others:
            reasons.append("c'est le dernier administrateur actif")
    return reasons


def _admin_roles() -> Select[Any]:
    from app.rbac.models import Role

    return select(Role.id).where(Role.kind == "ADMIN")


def _ensure_deletable(db: Session, user: User) -> None:
    if user.anonymized_at is not None:
        raise conflict("already_anonymized", "Ce compte a déjà été supprimé.")
    reasons = blocking_reasons(db, user)
    if reasons:
        raise conflict(
            "account_in_use",
            "Suppression impossible pour l'instant : " + " ; ".join(reasons) + ". "
            "Terminez, annulez ou faites réaffecter ces dossiers d'abord.",
        )


def anonymize(db: Session, user: User, *, actor_id: uuid.UUID, client: ClientInfo) -> None:
    """Efface les données personnelles du compte et le désactive définitivement."""
    _ensure_deletable(db, user)
    now = clock.utcnow()
    former_email = user.email

    avatars.delete(user.avatar_key)
    user.avatar_key = None
    user.email = f"anonyme-{user.id.hex}@{ANONYMOUS_DOMAIN}"
    user.first_name = "Utilisateur"
    user.last_name = "supprimé"
    user.phone = None
    user.password_hash = unusable_password()
    user.email_verified_at = None
    user.status = "deactivated"
    user.deleted_at = user.deleted_at or now
    user.anonymized_at = now
    if user.client_profile:
        profile = user.client_profile
        profile.address = profile.city = profile.region = profile.postal_code = None
    if user.engineer_profile:
        eng = user.engineer_profile
        eng.specialization = eng.qualification = eng.registration_number = None
        eng.professional_address = eng.bio = eng.availability_note = None
        eng.availability = "unavailable"
        eng.intervention_region = None
        eng.verification_status = "suspended"
        eng.verification_reason = None
        eng.submitted_at = None
        eng.verified_at = None
        eng.verified_by = None
    db.execute(
        delete(EngineerVerificationEvent).where(EngineerVerificationEvent.engineer_id == user.id)
    )
    db.execute(
        update(EngineerVerificationEvent)
        .where(EngineerVerificationEvent.actor_id == user.id)
        .values(actor_id=None)
    )
    for application in db.scalars(
        select(RequestApplication).where(RequestApplication.engineer_id == user.id)
    ):
        application.message = "Contenu effacé à la suppression du compte."
        if application.status in ("pending", "selected"):
            application.status = "withdrawn"
    for message in db.scalars(select(MatchingMessage).where(MatchingMessage.author_id == user.id)):
        message.body = "Contenu effacé à la suppression du compte."
    for report in db.scalars(
        select(OpportunityReport).where(OpportunityReport.reporter_id == user.id)
    ):
        report.reason = "Contenu effacé à la suppression du compte."
    db.execute(delete(OpportunityFavorite).where(OpportunityFavorite.engineer_id == user.id))

    sessions.revoke_all(db, user.id, "account_deleted")
    for model in (
        UserSession,
        KnownDevice,
        UserIdentity,
        OAuthLoginTicket,
        PasswordResetToken,
        EmailVerificationToken,
        MfaChallenge,
        MfaRecoveryCode,
        UserMfa,
        Simulation,
        UserPrivacyPreference,
        Notification,
    ):
        db.execute(
            delete(model)
            .where(model.user_id == user.id)
            .execution_options(synchronize_session=False)
        )
    db.execute(
        delete(LoginAttempt)
        .where(or_(LoginAttempt.user_id == user.id, LoginAttempt.email == former_email))
        .execution_options(synchronize_session=False)
    )
    # Le journal garde la trace des actions, sans l'adresse IP ni le navigateur de la personne.
    db.execute(
        update(AuditLog)
        .where(AuditLog.actor_id == user.id)
        .values(ip_address=None, user_agent=None)
        .execution_options(synchronize_session=False)
    )
    audit.record(
        db,
        "user.anonymized",
        actor_id=actor_id,
        target_type="user",
        target_id=user.id,
        # Pas d'adresse IP pour l'auto-suppression : elle serait rattachée au compte effacé.
        client=client if actor_id != user.id else None,
        details={"self_service": actor_id == user.id},
    )


def delete_own_account(
    db: Session, user: User, password: str, confirmation: str, client: ClientInfo
) -> tuple[str, str]:
    """Suppression par l'utilisateur. Renvoie l'adresse et le prénom d'avant, pour l'email."""
    rate_limit.hit(db, f"reauth:user:{user.id}", limit=5, window=timedelta(minutes=15))
    if confirmation.strip().upper() != DELETE_CONFIRMATION:
        raise bad_request(
            "confirmation_required", f"Saisissez « {DELETE_CONFIRMATION} » pour confirmer."
        )
    if not has_usable_password(user.password_hash):
        raise bad_request(
            "password_required",
            "Définissez d'abord un mot de passe (lien « Mot de passe oublié » de la page de "
            "connexion), puis recommencez.",
        )
    if not verify_password(user.password_hash, password):
        raise validation_failed("password", "Mot de passe incorrect.")
    email, first_name = user.email, user.first_name
    anonymize(db, user, actor_id=user.id, client=client)
    db.commit()
    return email, first_name
