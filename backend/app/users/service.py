"""Gestion du profil par l'utilisateur lui-même."""

from __future__ import annotations

import uuid
from datetime import timedelta

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.audit import service as audit
from app.auth import rate_limit, sessions
from app.auth.models import LoginAttempt, UserIdentity, UserSession
from app.auth.service import _consume_email_token, _issue_email_token, reauthenticate
from app.core import clock
from app.core.errors import conflict, forbidden, not_found, validation_failed
from app.core.request_meta import ClientInfo
from app.core.security import has_usable_password
from app.mfa import service as mfa
from app.notifications.service import Notifier
from app.users import avatars
from app.users import repository as users
from app.users.models import EngineerProfile, EngineerVerificationEvent, User
from app.users.presenters import avatar_url
from app.users.schemas import (
    NotificationPreferencesIn,
    NotificationPreferencesOut,
    ProfileOut,
    ProfileUpdateIn,
    RoleSummary,
)


def profile(db: Session, user: User) -> ProfileOut:
    return ProfileOut(
        id=user.id,
        email=user.email,
        email_verified=user.email_verified_at is not None,
        first_name=user.first_name,
        last_name=user.last_name,
        phone=user.phone,
        avatar_url=avatar_url(user),
        status=user.status,
        role=RoleSummary.model_validate(user.role),
        created_at=user.created_at,
        last_login_at=user.last_login_at,
        mfa_enabled=mfa.is_enabled(db, user),
        has_password=has_usable_password(user.password_hash),
        google_linked=db.scalar(
            select(UserIdentity.id).where(
                UserIdentity.user_id == user.id, UserIdentity.provider == "google"
            )
        )
        is not None,
        client_profile=user.client_profile if user.role.kind == "CLIENT" else None,
        engineer_profile=user.engineer_profile if user.role.kind == "ENGINEER" else None,
        permissions=sorted(user.effective_permission_codes),
    )


def update_profile(  # noqa: PLR0912 - champs client et ingénieur validés séparément
    db: Session, user: User, body: ProfileUpdateIn, client: ClientInfo
) -> ProfileOut:
    # Même verrou que les prises en charge : disponibilité et capacité cohérentes.
    db.scalar(select(User).where(User.id == user.id).with_for_update(of=User))
    data = body.model_dump(exclude_unset=True)
    changed: list[str] = []
    for field in ("first_name", "last_name"):
        if field in data:
            if data[field] is None:
                raise validation_failed(field, "Ce champ est obligatoire.")
            setattr(user, field, data[field])
            changed.append(field)
    if "phone" in data:
        user.phone = data["phone"]
        changed.append("phone")

    users.ensure_profiles(user)
    if body.client_profile is not None:
        if user.role.kind != "CLIENT" or user.client_profile is None:
            raise forbidden("profile_kind_mismatch", "Ce profil ne correspond pas à votre rôle.")
        for key, value in body.client_profile.model_dump(exclude_unset=True).items():
            setattr(user.client_profile, key, value)
            changed.append(f"client_profile.{key}")
    if body.engineer_profile is not None:
        if user.role.kind != "ENGINEER" or user.engineer_profile is None:
            raise forbidden("profile_kind_mismatch", "Ce profil ne correspond pas à votre rôle.")
        was_verified = user.engineer_profile.verification_status == "verified"
        for key, value in body.engineer_profile.model_dump(exclude_unset=True).items():
            if key in ("years_experience", "availability") and value is None:
                raise validation_failed(f"engineer_profile.{key}", "Ce champ est obligatoire.")
            _review_professional_change(user.engineer_profile, key, value)
            setattr(user.engineer_profile, key, value)
            changed.append(f"engineer_profile.{key}")
        if was_verified and user.engineer_profile.verification_status == "pending":
            user.engineer_profile.submitted_at = clock.utcnow()
            db.add(
                EngineerVerificationEvent(
                    engineer_id=user.id,
                    actor_id=user.id,
                    status="pending",
                    reason="Qualification ou numéro professionnel modifié",
                    created_at=clock.utcnow(),
                )
            )
    if changed:
        audit.record(
            db,
            "user.profile_updated",
            actor_id=user.id,
            target_type="user",
            target_id=user.id,
            client=client,
            details={"fields": changed},
        )
    db.commit()
    db.refresh(user)
    return profile(db, user)


def set_avatar(db: Session, user: User, data: bytes, client: ClientInfo) -> ProfileOut:
    rate_limit.hit(db, f"avatar:user:{user.id}", limit=20, window=timedelta(hours=1))
    key = avatars.store(data)
    previous = user.avatar_key
    user.avatar_key = key
    audit.record(
        db,
        "user.avatar_updated",
        actor_id=user.id,
        target_type="user",
        target_id=user.id,
        client=client,
    )
    db.commit()
    avatars.delete(previous)
    return profile(db, user)


def remove_avatar(db: Session, user: User, client: ClientInfo) -> ProfileOut:
    previous = user.avatar_key
    user.avatar_key = None
    audit.record(
        db,
        "user.avatar_removed",
        actor_id=user.id,
        target_type="user",
        target_id=user.id,
        client=client,
    )
    db.commit()
    avatars.delete(previous)
    return profile(db, user)


def request_email_change(
    db: Session, user: User, new_email: str, password: str, client: ClientInfo, notifier: Notifier
) -> None:
    reauthenticate(db, user, password)
    if new_email == user.email:
        raise validation_failed("new_email", "C'est déjà votre adresse actuelle.")
    if users.by_email(db, new_email) is not None:
        raise conflict("email_taken", "Cette adresse est déjà utilisée.", "new_email")
    token = _issue_email_token(db, user, new_email, "change")
    audit.record(
        db,
        "user.email_change_requested",
        actor_id=user.id,
        target_type="user",
        target_id=user.id,
        client=client,
    )
    db.commit()
    notifier.email_change_requested(new_email, user.first_name, token)
    notifier.email_change_notice(user.email, user.first_name, new_email)


def confirm_email_change(
    db: Session, raw_token: str, client: ClientInfo, notifier: Notifier
) -> None:
    token = _consume_email_token(db, raw_token, "change")
    user = users.by_id(db, token.user_id, lock=True)
    if user is None or not user.is_active:
        raise not_found("Compte introuvable.")
    if users.by_email(db, token.email) is not None:
        raise conflict("email_taken", "Cette adresse est déjà utilisée.")
    old_email = user.email
    user.email = token.email
    user.email_verified_at = clock.utcnow()
    # Changement d'identifiant de connexion : toutes les sessions sont fermées.
    sessions.revoke_all(db, user.id, "email_changed")
    audit.record(
        db,
        "user.email_changed",
        actor_id=user.id,
        target_type="user",
        target_id=user.id,
        client=client,
    )
    db.commit()
    notifier.email_changed(old_email, user.first_name)


def preferences(user: User) -> NotificationPreferencesOut:
    users.ensure_profiles(user)
    return NotificationPreferencesOut.model_validate(user.notification_preferences)


def update_preferences(
    db: Session, user: User, body: NotificationPreferencesIn
) -> NotificationPreferencesOut:
    users.ensure_profiles(user)
    for key, value in body.model_dump(exclude_unset=True).items():
        if value is None:
            raise validation_failed(key, "Une valeur vrai/faux est attendue.")
        setattr(user.notification_preferences, key, value)
    db.commit()
    return preferences(user)


def list_sessions(db: Session, user: User) -> list[UserSession]:
    now = clock.utcnow()
    rows = db.scalars(
        select(UserSession)
        .where(
            UserSession.user_id == user.id,
            UserSession.revoked_at.is_(None),
            UserSession.expires_at > now,
        )
        .order_by(UserSession.last_activity_at.desc())
    )
    return [s for s in rows if sessions.is_session_usable(s, now)]


def revoke_own_session(db: Session, user: User, session_id: uuid.UUID, client: ClientInfo) -> None:
    session = db.get(UserSession, session_id)
    # Contrôle de propriété : une session d'un autre utilisateur est traitée comme inexistante.
    if session is None or session.user_id != user.id or session.revoked_at is not None:
        raise not_found("Session introuvable.")
    sessions.revoke(db, session, "user_revoked")
    audit.record(
        db,
        "session.revoked",
        actor_id=user.id,
        target_type="session",
        target_id=session.id,
        client=client,
    )
    db.commit()


def revoke_other_sessions(
    db: Session, user: User, current_id: uuid.UUID, client: ClientInfo
) -> int:
    count = sessions.revoke_all(db, user.id, "user_revoked_others", except_session_id=current_id)
    audit.record(
        db,
        "session.revoked_others",
        actor_id=user.id,
        target_type="user",
        target_id=user.id,
        client=client,
        details={"sessions": count},
    )
    db.commit()
    return count


def login_history(db: Session, user: User, limit: int = 50) -> list[LoginAttempt]:
    return list(
        db.scalars(
            select(LoginAttempt)
            .where(LoginAttempt.user_id == user.id)
            .order_by(LoginAttempt.created_at.desc(), LoginAttempt.id.desc())
            .limit(limit)
        )
    )


def unlink_google(db: Session, user: User, client: ClientInfo) -> ProfileOut:
    """Dissocie Google. Refusé sans mot de passe : le compte deviendrait inaccessible."""
    if not has_usable_password(user.password_hash):
        raise conflict(
            "password_required",
            "Définissez d'abord un mot de passe (« Mot de passe oublié » sur la page de "
            "connexion) : sans lui, vous ne pourriez plus vous connecter.",
        )
    link = db.scalar(
        select(UserIdentity).where(
            UserIdentity.user_id == user.id, UserIdentity.provider == "google"
        )
    )
    if link is None:
        raise not_found("Aucun compte Google n'est associé.")
    db.delete(link)
    audit.record(
        db,
        "auth.google_unlinked",
        actor_id=user.id,
        target_type="user",
        target_id=user.id,
        client=client,
    )
    db.commit()
    return profile(db, user)


def _review_professional_change(profile: EngineerProfile, key: str, value: object) -> None:
    if (
        profile.verification_status == "verified"
        and key in ("qualification", "registration_number")
        and getattr(profile, key) != value
    ):
        profile.verification_status = "pending"
        profile.verification_reason = None
        profile.verified_at = None
        profile.verified_by = None


def resubmit_engineer(db: Session, user: User, client: ClientInfo) -> ProfileOut:
    target = users.by_id(db, user.id, lock=True)
    if target is None or target.role.kind != "ENGINEER" or target.engineer_profile is None:
        raise not_found("Profil professionnel introuvable.")
    profile_row = target.engineer_profile
    if profile_row.verification_status != "rejected":
        raise conflict("verification_not_rejected", "Seul un dossier refusé peut être renvoyé.")
    if not all(
        (profile_row.qualification, profile_row.specialization, profile_row.intervention_region)
    ):
        raise conflict("incomplete_engineer_profile", "Complétez votre profil professionnel.")
    profile_row.verification_status = "pending"
    profile_row.verification_reason = None
    profile_row.verified_at = None
    profile_row.verified_by = None
    profile_row.submitted_at = clock.utcnow()
    db.add(
        EngineerVerificationEvent(
            engineer_id=user.id,
            actor_id=user.id,
            status="pending",
            created_at=profile_row.submitted_at,
        )
    )
    audit.record(
        db,
        "engineer.resubmitted",
        actor_id=user.id,
        target_type="user",
        target_id=user.id,
        client=client,
    )
    db.commit()
    return profile(db, target)
