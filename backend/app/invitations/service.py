"""Invitations : création par un administrateur, acceptation par l'invité."""

from __future__ import annotations

import uuid
from typing import TYPE_CHECKING

from sqlalchemy import select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.audit import service as audit
from app.core import clock
from app.core.config import get_settings
from app.core.errors import bad_request, conflict, not_found
from app.core.request_meta import ClientInfo
from app.core.security import generate_token, hash_password, hash_token
from app.invitations.models import UserInvitation
from app.legal import service as legal
from app.notifications.service import Notifier
from app.policy.service import get_policy
from app.rbac.models import Role
from app.users import repository as users
from app.users.models import EngineerVerificationEvent, User

if TYPE_CHECKING:
    from app.auth.schemas import AcceptInvitationIn

INVALID = "Cette invitation est invalide, expirée ou déjà utilisée."


def _is_open(invitation: UserInvitation) -> bool:
    return (
        invitation.accepted_at is None
        and invitation.revoked_at is None
        and invitation.expires_at > clock.utcnow()
    )


def open_invitation(db: Session, raw_token: str, *, lock: bool = False) -> UserInvitation:
    if not (20 <= len(raw_token) <= 200):
        raise bad_request("invalid_invitation", INVALID)
    stmt = select(UserInvitation).where(UserInvitation.token_hash == hash_token(raw_token))
    if lock:
        stmt = stmt.with_for_update(of=UserInvitation)
    invitation = db.scalar(stmt)
    if invitation is None or not _is_open(invitation):
        raise bad_request("invalid_invitation", INVALID)
    return invitation


def create(
    db: Session,
    *,
    inviter: User,
    email: str,
    first_name: str,
    last_name: str,
    role: Role,
    client: ClientInfo,
    notifier: Notifier,
) -> UserInvitation:
    if users.by_email(db, email) is not None:
        raise conflict("email_taken", "Un compte existe déjà avec cette adresse.", "email")
    # Une invitation encore ouverte pour cette adresse est remplacée.
    for previous in db.scalars(
        select(UserInvitation).where(
            UserInvitation.email == email,
            UserInvitation.accepted_at.is_(None),
            UserInvitation.revoked_at.is_(None),
        )
    ):
        previous.revoked_at = clock.utcnow()
    db.flush()
    raw = generate_token()
    invitation = UserInvitation(
        email=email,
        first_name=first_name,
        last_name=last_name,
        role_id=role.id,
        role=role,
        token_hash=hash_token(raw),
        invited_by_id=inviter.id,
        expires_at=clock.utcnow() + get_settings().invitation_ttl,
    )
    db.add(invitation)
    db.flush()
    audit.record(
        db,
        "invitation.created",
        actor_id=inviter.id,
        target_type="invitation",
        target_id=invitation.id,
        client=client,
        details={"email": email, "role": role.code},
    )
    db.commit()
    notifier.invitation(email, first_name, role.name, inviter.full_name, raw)
    return invitation


def resend(
    db: Session, invitation_id: uuid.UUID, inviter: User, client: ClientInfo, notifier: Notifier
) -> UserInvitation:
    invitation = db.get(UserInvitation, invitation_id)
    if invitation is None:
        raise not_found("Invitation introuvable.")
    if invitation.accepted_at is not None:
        raise bad_request("invitation_accepted", "Cette invitation a déjà été acceptée.")
    return create(
        db,
        inviter=inviter,
        email=invitation.email,
        first_name=invitation.first_name,
        last_name=invitation.last_name,
        role=invitation.role,
        client=client,
        notifier=notifier,
    )


def revoke(db: Session, invitation_id: uuid.UUID, actor: User, client: ClientInfo) -> None:
    invitation = db.scalar(
        select(UserInvitation)
        .where(UserInvitation.id == invitation_id)
        .with_for_update(of=UserInvitation)
    )
    if invitation is None:
        raise not_found("Invitation introuvable.")
    if invitation.accepted_at is not None:
        raise bad_request("invitation_accepted", "Cette invitation a déjà été acceptée.")
    if invitation.revoked_at is None:
        invitation.revoked_at = clock.utcnow()
        audit.record(
            db,
            "invitation.revoked",
            actor_id=actor.id,
            target_type="invitation",
            target_id=invitation.id,
            client=client,
        )
    db.commit()


def accept(db: Session, body: AcceptInvitationIn, client: ClientInfo) -> User:
    from app.auth.service import check_password_policy

    invitation = open_invitation(db, body.token, lock=True)
    check_password_policy(db, body.password, invitation.email, "password")
    terms = legal.terms_for_registration(db, body.accept_terms, body.terms_version_id)
    if users.by_email(db, invitation.email) is not None:
        raise conflict("email_taken", "Un compte existe déjà avec cette adresse.")
    now = clock.utcnow()
    try:
        user = users.create_user(
            db,
            email=invitation.email,
            password_hash=hash_password(body.password),
            first_name=body.first_name,
            last_name=body.last_name,
            phone=body.phone,
            role=invitation.role,
            status="active",
        )
    except IntegrityError:
        db.rollback()
        raise conflict("email_taken", "Un compte existe déjà avec cette adresse.") from None
    # Le lien reçu par email prouve la possession de l'adresse.
    user.email_verified_at = now
    if user.role.kind == "ENGINEER" and user.engineer_profile is not None:
        user.engineer_profile.submitted_at = now
        db.add(
            EngineerVerificationEvent(
                engineer_id=user.id, actor_id=user.id, status="pending", created_at=now
            )
        )
    legal.record_registration(db, user, terms)
    invitation.accepted_at = now
    invitation.accepted_user_id = user.id
    get_policy(db)
    audit.record(
        db,
        "invitation.accepted",
        actor_id=user.id,
        target_type="invitation",
        target_id=invitation.id,
        client=client,
        details={"role": invitation.role.code},
    )
    db.commit()
    return user
