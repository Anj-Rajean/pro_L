"""Cas d'utilisation de l'authentification (cf. boky.docx, séquence « Authentification »)."""

from __future__ import annotations

import uuid
from dataclasses import dataclass
from datetime import datetime, timedelta

from sqlalchemy import func, select, update
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.audit import service as audit
from app.auth import rate_limit, sessions
from app.auth.google import FlowState, GoogleIdentity
from app.auth.models import (
    EmailVerificationToken,
    KnownDevice,
    LoginAttempt,
    OAuthLoginTicket,
    PasswordResetToken,
    UserIdentity,
    UserSession,
)
from app.auth.schemas import EngineerRegistrationIn
from app.core import clock
from app.core.config import get_settings
from app.core.errors import AppError, bad_request, forbidden, unauthorized, validation_failed
from app.core.request_meta import ClientInfo
from app.core.security import (
    generate_token,
    hash_password,
    hash_token,
    password_needs_rehash,
    unusable_password,
    verify_password,
)
from app.core.validation import normalize_email, password_problems
from app.legal import service as legal
from app.legal.models import LegalDocumentVersion
from app.mfa import service as mfa
from app.notifications.service import Notifier
from app.policy.service import get_policy
from app.users import repository as users
from app.users.models import EngineerVerificationEvent, User

GENERIC_LOGIN_ERROR = "Adresse email ou mot de passe incorrect."


# --- Résultats -------------------------------------------------------------------------------


@dataclass(frozen=True)
class Authenticated:
    user: User
    tokens: sessions.IssuedTokens
    recovery_codes_remaining: int | None = None


@dataclass(frozen=True)
class ChallengeIssued:
    purpose: str  # "login" (code à saisir) ou "enroll" (MFA obligatoire à configurer)
    token: str
    expires_at: datetime


LoginResult = Authenticated | ChallengeIssued


# --- Outils ----------------------------------------------------------------------------------


def check_password_policy(db: Session, password: str, email: str | None, field: str) -> None:
    problems = password_problems(
        password, email=email, min_length=get_policy(db).password_min_length
    )
    if problems:
        raise validation_failed(field, " ".join(problems))


def _record_attempt(
    db: Session, email: str, user: User | None, client: ClientInfo, success: bool, reason: str
) -> None:
    db.add(
        LoginAttempt(
            email=email[:254],
            user_id=user.id if user else None,
            ip_address=client.ip,
            user_agent=client.user_agent,
            success=success,
            reason=reason,
            # Horodatage applicatif : distinct pour chaque tentative d'une même transaction.
            created_at=clock.utcnow(),
        )
    )


def _issue_email_token(db: Session, user: User, email: str, purpose: str) -> str:
    db.execute(
        update(EmailVerificationToken)
        .where(
            EmailVerificationToken.user_id == user.id,
            EmailVerificationToken.purpose == purpose,
            EmailVerificationToken.used_at.is_(None),
        )
        .values(used_at=clock.utcnow())
        .execution_options(synchronize_session=False)
    )
    raw = generate_token()
    db.add(
        EmailVerificationToken(
            user_id=user.id,
            email=email,
            purpose=purpose,
            token_hash=hash_token(raw),
            expires_at=clock.utcnow() + get_settings().verification_ttl,
        )
    )
    return raw


def _consume_email_token(db: Session, raw: str, purpose: str) -> EmailVerificationToken:
    token = db.scalar(
        select(EmailVerificationToken)
        .where(EmailVerificationToken.token_hash == hash_token(raw))
        .with_for_update()
    )
    if (
        token is None
        or token.purpose != purpose
        or token.used_at is not None
        or token.expires_at <= clock.utcnow()
    ):
        raise bad_request("invalid_token", "Ce lien est invalide ou a expiré.")
    token.used_at = clock.utcnow()
    return token


# --- Inscription -----------------------------------------------------------------------------


def register(
    db: Session,
    *,
    email: str,
    password: str,
    first_name: str,
    last_name: str,
    phone: str | None,
    accept_terms: bool,
    terms_version_id: uuid.UUID | None,
    client: ClientInfo,
    notifier: Notifier,
    account_type: str = "CLIENT",
    engineer_profile: EngineerRegistrationIn | None = None,
) -> None:
    """Inscription publique client ou ingénieur ; réponse identique si l'email existe."""
    rate_limit.hit(db, f"register:ip:{client.ip}", limit=5, window=timedelta(hours=1))
    check_password_policy(db, password, email, "password")
    terms = legal.terms_for_registration(db, accept_terms, terms_version_id)

    existing = users.by_email(db, email)
    if existing is not None:
        if existing.status != "deactivated":
            notifier.registration_attempt_on_existing(existing.email, existing.first_name)
        return

    try:
        user = users.create_user(
            db,
            email=email,
            password_hash=hash_password(password),
            first_name=first_name,
            last_name=last_name,
            phone=phone,
            role=users.role_by_code(db, account_type),
            status="pending_verification",
        )
        if account_type == "ENGINEER" and engineer_profile is not None:
            profile = user.engineer_profile
            if profile is None:
                raise RuntimeError("Profil ingénieur absent après création.")
            for key, value in engineer_profile.model_dump().items():
                setattr(profile, key, value)
            profile.submitted_at = clock.utcnow()
            db.add(
                EngineerVerificationEvent(
                    engineer_id=user.id,
                    actor_id=user.id,
                    status="pending",
                    created_at=profile.submitted_at,
                )
            )
        legal.record_registration(db, user, terms)
        token = _issue_email_token(db, user, email, "verify")
        audit.record(
            db,
            "user.registered",
            actor_id=user.id,
            target_type="user",
            target_id=user.id,
            client=client,
        )
        db.commit()
    except IntegrityError:
        # Inscription concurrente avec la même adresse : même réponse générique.
        db.rollback()
        return
    notifier.verify_email(user.email, user.first_name, token)


def verify_email(db: Session, raw_token: str, client: ClientInfo) -> None:
    token = _consume_email_token(db, raw_token, "verify")
    user = users.by_id(db, token.user_id, lock=True)
    if user is None or user.email != token.email:
        raise bad_request("invalid_token", "Ce lien est invalide ou a expiré.")
    user.email_verified_at = user.email_verified_at or clock.utcnow()
    if user.status == "pending_verification":
        user.status = "active"
    audit.record(
        db,
        "user.email_verified",
        actor_id=user.id,
        target_type="user",
        target_id=user.id,
        client=client,
    )
    db.commit()


def resend_verification(db: Session, email: str, client: ClientInfo, notifier: Notifier) -> None:
    rate_limit.hit(db, f"resend:ip:{client.ip}", limit=10, window=timedelta(hours=1))
    rate_limit.hit(db, f"resend:email:{email}", limit=3, window=timedelta(hours=1))
    user = users.by_email(db, email)
    if user is None or user.status != "pending_verification":
        return
    token = _issue_email_token(db, user, user.email, "verify")
    db.commit()
    notifier.verify_email(user.email, user.first_name, token)


# --- Connexion -------------------------------------------------------------------------------


def _locked(db: Session, email: str) -> bool:
    policy = get_policy(db)
    since = clock.utcnow() - timedelta(minutes=policy.lockout_minutes)
    failures = db.scalar(
        select(func.count())
        .select_from(LoginAttempt)
        .where(
            LoginAttempt.email == email,
            LoginAttempt.success.is_(False),
            LoginAttempt.created_at > since,
        )
    )
    return (failures or 0) >= policy.lockout_threshold


def login(
    db: Session, raw_email: str, password: str, client: ClientInfo, notifier: Notifier
) -> LoginResult:
    rate_limit.hit(db, f"login:ip:{client.ip}", limit=30, window=timedelta(minutes=15))
    try:
        email = normalize_email(raw_email)
    except ValueError:
        verify_password(None, password)
        raise unauthorized("invalid_credentials", GENERIC_LOGIN_ERROR) from None

    if _locked(db, email):
        # Même réponse que le compte existe ou non : pas d'énumération possible.
        _record_attempt(db, email, None, client, False, "locked")
        db.commit()
        raise AppError(
            429,
            "account_locked",
            "Trop de tentatives échouées. Réessayez dans quelques minutes.",
            headers={"Retry-After": str(get_policy(db).lockout_minutes * 60)},
        )

    user = users.by_email(db, email)
    valid = verify_password(user.password_hash if user else None, password)
    if not valid or user is None or user.status == "deactivated":
        _record_attempt(db, email, user, client, False, "bad_credentials")
        db.commit()
        raise unauthorized("invalid_credentials", GENERIC_LOGIN_ERROR)

    # À partir d'ici, le mot de passe est correct : les messages précis ne révèlent rien.
    if user.status == "suspended":
        _record_attempt(db, email, user, client, False, "suspended")
        db.commit()
        raise forbidden("account_suspended", "Ce compte est suspendu. Contactez l'administrateur.")
    if user.status == "pending_verification" and (
        user.role.kind == "ENGINEER" or get_policy(db).require_email_verification
    ):
        _record_attempt(db, email, user, client, False, "email_not_verified")
        db.commit()
        raise forbidden(
            "email_not_verified", "Confirmez votre adresse email avant de vous connecter."
        )

    if password_needs_rehash(user.password_hash):
        user.password_hash = hash_password(password)

    return after_first_factor(db, user, client, notifier, method="password")


def after_first_factor(
    db: Session,
    user: User,
    client: ClientInfo,
    notifier: Notifier,
    *,
    method: str,
) -> LoginResult:
    """Exige la MFA si elle est activée ou imposée par le rôle."""
    if get_settings().skip_login_mfa(user.role.kind):
        return complete_login(db, user, client, notifier, method=method)
    if mfa.is_enabled(db, user):
        return _challenge(db, user, "login", client)
    if user.role.mfa_required:
        return _challenge(db, user, "enroll", client)
    return complete_login(db, user, client, notifier, method=method)


def _challenge(db: Session, user: User, purpose: str, client: ClientInfo) -> ChallengeIssued:
    token = mfa.create_challenge(db, user, purpose, client)
    db.commit()
    return ChallengeIssued(purpose, token, clock.utcnow() + get_settings().mfa_challenge_ttl)


def complete_login(
    db: Session,
    user: User,
    client: ClientInfo,
    notifier: Notifier,
    *,
    method: str,
    recovery_codes_remaining: int | None = None,
) -> Authenticated:
    """Dernière étape commune : crée la session et délivre les jetons."""
    tokens = sessions.open_session(db, user, client)
    now = clock.utcnow()
    user.last_login_at = now
    _record_attempt(db, user.email, user, client, True, method)
    audit.record(
        db,
        "auth.login",
        actor_id=user.id,
        target_type="session",
        target_id=tokens.session.id,
        client=client,
        details={"method": method},
    )
    _remember_device(db, user, client, notifier, now)
    db.commit()
    return Authenticated(user, tokens, recovery_codes_remaining)


def _remember_device(
    db: Session, user: User, client: ClientInfo, notifier: Notifier, now: datetime
) -> None:
    fingerprint = client.fingerprint
    device = db.scalar(
        select(KnownDevice).where(
            KnownDevice.user_id == user.id, KnownDevice.fingerprint == fingerprint
        )
    )
    if device is not None:
        device.last_seen_at = now
        return
    first_login = (
        db.scalar(
            select(func.count()).select_from(KnownDevice).where(KnownDevice.user_id == user.id)
        )
        == 0
    )
    db.add(KnownDevice(user_id=user.id, fingerprint=fingerprint, last_seen_at=now))
    if not first_login and get_policy(db).notify_new_device:
        audit.record(
            db,
            "auth.new_device",
            actor_id=user.id,
            target_type="user",
            target_id=user.id,
            client=client,
        )
        notifier.new_device_login(
            user.email, user.first_name, client.device, client.browser, client.ip, now
        )


def verify_mfa_login(
    db: Session, challenge_token: str, code: str, client: ClientInfo, notifier: Notifier
) -> Authenticated:
    challenge, user = mfa.open_challenge(db, challenge_token, "login")
    if not mfa.verify_totp(db, user, code):
        remaining = mfa.fail_challenge(db, challenge)
        _record_attempt(db, user.email, user, client, False, "mfa_failed")
        audit.record(
            db,
            "auth.mfa_failed",
            actor_id=user.id,
            target_type="user",
            target_id=user.id,
            client=client,
        )
        db.commit()
        raise _mfa_error(remaining)
    mfa.consume_challenge(challenge)
    return complete_login(db, user, client, notifier, method="totp")


def verify_recovery_login(
    db: Session, challenge_token: str, recovery_code: str, client: ClientInfo, notifier: Notifier
) -> Authenticated:
    challenge, user = mfa.open_challenge(db, challenge_token, "login")
    if not mfa.use_recovery_code(db, user, recovery_code):
        remaining = mfa.fail_challenge(db, challenge)
        _record_attempt(db, user.email, user, client, False, "recovery_failed")
        db.commit()
        raise _mfa_error(remaining, field="recovery_code", message="Code de récupération invalide.")
    mfa.consume_challenge(challenge)
    left = mfa.remaining_recovery_codes(db, user)
    audit.record(
        db,
        "auth.recovery_code_used",
        actor_id=user.id,
        target_type="user",
        target_id=user.id,
        client=client,
        details={"remaining": left},
    )
    notifier.recovery_code_used(user.email, user.first_name, left)
    return complete_login(
        db, user, client, notifier, method="recovery_code", recovery_codes_remaining=left
    )


def _mfa_error(remaining: int, field: str = "code", message: str = "Code incorrect.") -> AppError:
    if remaining <= 0:
        return unauthorized("mfa_challenge_invalid", "Trop d'essais. Reconnectez-vous.")
    return AppError(400, "invalid_mfa_code", message, [{"field": field, "message": message}])


# --- Enrôlement MFA obligatoire pendant la connexion -----------------------------------------


def enrollment_setup(db: Session, challenge_token: str) -> mfa.SetupData:
    _, user = mfa.open_challenge(db, challenge_token, "enroll")
    data = mfa.start_setup(db, user)
    db.commit()
    return data


def enrollment_confirm(
    db: Session, challenge_token: str, code: str, client: ClientInfo, notifier: Notifier
) -> tuple[Authenticated, list[str]]:
    challenge, user = mfa.open_challenge(db, challenge_token, "enroll")
    try:
        codes = mfa.confirm_setup(db, user, code)
    except AppError:
        db.rollback()
        challenge, user = mfa.open_challenge(db, challenge_token, "enroll")
        mfa.fail_challenge(db, challenge)
        raise
    mfa.consume_challenge(challenge)
    audit.record(
        db, "mfa.enabled", actor_id=user.id, target_type="user", target_id=user.id, client=client
    )
    notifier.mfa_enabled(user.email, user.first_name)
    return complete_login(db, user, client, notifier, method="totp_enrollment"), codes


# --- Déconnexion -----------------------------------------------------------------------------


def logout(db: Session, session: UserSession | None, client: ClientInfo) -> None:
    if session is None:
        return
    sessions.revoke(db, session, "logout")
    audit.record(
        db,
        "auth.logout",
        actor_id=session.user_id,
        target_type="session",
        target_id=session.id,
        client=client,
    )
    db.commit()


def logout_all(db: Session, user: User, client: ClientInfo) -> int:
    count = sessions.revoke_all(db, user.id, "logout_all")
    audit.record(
        db,
        "auth.logout_all",
        actor_id=user.id,
        target_type="user",
        target_id=user.id,
        client=client,
        details={"sessions": count},
    )
    db.commit()
    return count


# --- Mot de passe ----------------------------------------------------------------------------


def forgot_password(db: Session, email: str, client: ClientInfo, notifier: Notifier) -> None:
    rate_limit.hit(db, f"forgot:ip:{client.ip}", limit=10, window=timedelta(hours=1))
    rate_limit.hit(db, f"forgot:email:{email}", limit=3, window=timedelta(hours=1))
    user = users.by_email(db, email)
    if user is None or user.status in ("suspended", "deactivated"):
        return
    db.execute(
        update(PasswordResetToken)
        .where(PasswordResetToken.user_id == user.id, PasswordResetToken.used_at.is_(None))
        .values(used_at=clock.utcnow())
        .execution_options(synchronize_session=False)
    )
    raw = generate_token()
    db.add(
        PasswordResetToken(
            user_id=user.id,
            token_hash=hash_token(raw),
            expires_at=clock.utcnow() + get_settings().reset_ttl,
            requested_ip=client.ip,
        )
    )
    audit.record(
        db,
        "auth.password_reset_requested",
        actor_id=user.id,
        target_type="user",
        target_id=user.id,
        client=client,
    )
    db.commit()
    notifier.password_reset(user.email, user.first_name, raw)


def reset_password(
    db: Session, raw_token: str, password: str, client: ClientInfo, notifier: Notifier
) -> None:
    rate_limit.hit(db, f"reset:ip:{client.ip}", limit=10, window=timedelta(hours=1))
    token = db.scalar(
        select(PasswordResetToken)
        .where(PasswordResetToken.token_hash == hash_token(raw_token))
        .with_for_update()
    )
    if token is None or token.used_at is not None or token.expires_at <= clock.utcnow():
        raise bad_request("invalid_token", "Ce lien est invalide ou a expiré.")
    user = users.by_id(db, token.user_id, lock=True)
    if user is None or user.status in ("suspended", "deactivated"):
        raise bad_request("invalid_token", "Ce lien est invalide ou a expiré.")
    check_password_policy(db, password, user.email, "password")
    token.used_at = clock.utcnow()
    _set_password(user, password)
    if user.status == "pending_verification":
        # Le lien reçu par email prouve la possession de l'adresse.
        user.status = "active"
        user.email_verified_at = clock.utcnow()
    sessions.revoke_all(db, user.id, "password_reset")
    audit.record(
        db,
        "auth.password_reset",
        actor_id=user.id,
        target_type="user",
        target_id=user.id,
        client=client,
    )
    db.commit()
    notifier.password_changed(user.email, user.first_name)


def change_password(
    db: Session,
    user: User,
    current_session_id: object,
    current_password: str,
    new_password: str,
    client: ClientInfo,
    notifier: Notifier,
) -> None:
    rate_limit.hit(db, f"reauth:user:{user.id}", limit=5, window=timedelta(minutes=15))
    if not verify_password(user.password_hash, current_password):
        raise validation_failed("current_password", "Mot de passe actuel incorrect.")
    check_password_policy(db, new_password, user.email, "new_password")
    _set_password(user, new_password)
    sessions.revoke_all(db, user.id, "password_changed", except_session_id=current_session_id)  # type: ignore[arg-type]
    audit.record(
        db,
        "auth.password_changed",
        actor_id=user.id,
        target_type="user",
        target_id=user.id,
        client=client,
    )
    db.commit()
    notifier.password_changed(user.email, user.first_name)


def _set_password(user: User, password: str) -> None:
    user.password_hash = hash_password(password)
    user.password_changed_at = clock.utcnow()


def reauthenticate(db: Session, user: User, password: str) -> None:
    """Confirme l'identité avant une opération sensible (limité en débit)."""
    rate_limit.hit(db, f"reauth:user:{user.id}", limit=5, window=timedelta(minutes=15))
    if not verify_password(user.password_hash, password):
        raise validation_failed("password", "Mot de passe incorrect.")


# --- Connexion Google ------------------------------------------------------------------------

GOOGLE_TICKET_TTL = timedelta(minutes=2)
NAME_MAX = 80


class GoogleSignInError(Exception):
    """Refus métier, traduit en message sur la page de connexion (code stable)."""

    def __init__(self, code: str) -> None:
        super().__init__(code)
        self.code = code


def _google_name(value: str | None, fallback: str) -> str:
    cleaned = " ".join((value or "").split())[:NAME_MAX]
    return cleaned or fallback


def _create_google_client(
    db: Session,
    email: str,
    identity: GoogleIdentity,
    terms: LegalDocumentVersion | None,
    client: ClientInfo,
) -> User:
    user = users.create_user(
        db,
        email=email,
        password_hash=unusable_password(),
        first_name=_google_name(identity.given_name, "Client"),
        last_name=_google_name(identity.family_name, "IOLTY"),
        role=users.role_by_code(db, "CLIENT"),
        status="active",
    )
    user.email_verified_at = clock.utcnow()
    legal.record_registration(db, user, terms)
    audit.record(
        db,
        "user.registered",
        actor_id=user.id,
        target_type="user",
        target_id=user.id,
        client=client,
        details={"method": "google"},
    )
    return user


def _google_account(
    db: Session, identity: GoogleIdentity, email: str, flow: FlowState, client: ClientInfo
) -> tuple[User, UserIdentity, bool]:
    """Compte IOLTY correspondant : (utilisateur, lien Google, lien créé à l'instant)."""
    link = db.scalar(
        select(UserIdentity)
        .where(UserIdentity.provider == "google", UserIdentity.subject == identity.subject)
        .with_for_update()
    )
    if link is not None:
        user = users.by_id(db, link.user_id, lock=True)
        if user is None:  # pragma: no cover - supprimé en cascade avec l'utilisateur
            raise GoogleSignInError("failed")
        return user, link, False

    user = users.by_email(db, email, lock=True)
    linked_now = user is not None
    if user is None:
        if not flow.accept_terms:
            raise GoogleSignInError("terms_required")
        try:
            terms = legal.terms_for_registration(db, True, flow.terms_version_id)
        except AppError:  # version absente ou dépassée : l'inscription la représente
            raise GoogleSignInError("terms_required") from None
        user = _create_google_client(db, email, identity, terms, client)
    elif user.status == "deactivated":
        raise GoogleSignInError("unavailable")
    elif user.status == "suspended":
        # Aucune association n'est créée pour un compte suspendu.
        raise GoogleSignInError("suspended")
    elif db.scalar(
        select(UserIdentity.id).where(
            UserIdentity.user_id == user.id, UserIdentity.provider == "google"
        )
    ):
        # Le compte IOLTY est déjà associé à un autre compte Google.
        raise GoogleSignInError("other_account")
    link = UserIdentity(user_id=user.id, provider="google", subject=identity.subject)
    db.add(link)
    if linked_now:
        audit.record(
            db,
            "auth.google_linked",
            actor_id=user.id,
            target_type="user",
            target_id=user.id,
            client=client,
        )
    return user, link, linked_now


def google_sign_in(
    db: Session,
    identity: GoogleIdentity,
    flow: FlowState,
    client: ClientInfo,
    notifier: Notifier,
) -> str:
    """Retrouve, associe ou crée le compte, puis remet un ticket à usage unique au frontend.

    - Un compte Google déjà associé est retrouvé par son identifiant stable (`sub`).
    - Sinon, une adresse confirmée par Google retrouve le compte IOLTY de même adresse et l'y
      associe (l'utilisateur est prévenu par email).
    - Sinon, un compte CLIENT est créé, à condition que les conditions aient été acceptées.
    La MFA n'est jamais contournée : le ticket mène au même défi qu'un mot de passe.
    """
    if not identity.email_verified:
        raise GoogleSignInError("email_not_verified")
    try:
        email = normalize_email(identity.email)
    except ValueError:
        raise GoogleSignInError("failed") from None
    user, link, linked_now = _google_account(db, identity, email, flow, client)

    if user.status == "deactivated":
        raise GoogleSignInError("unavailable")
    if user.status == "suspended":
        _record_attempt(db, user.email, user, client, False, "suspended")
        db.commit()
        raise GoogleSignInError("suspended")
    if user.status == "pending_verification":
        # Google certifie l'adresse : elle est confirmée.
        user.status = "active"
        user.email_verified_at = user.email_verified_at or clock.utcnow()

    now = clock.utcnow()
    link.last_used_at = now
    raw = generate_token()
    db.add(
        OAuthLoginTicket(
            user_id=user.id, token_hash=hash_token(raw), expires_at=now + GOOGLE_TICKET_TTL
        )
    )
    try:
        db.commit()
    except IntegrityError:
        # Deux retours simultanés pour le même compte Google : on recommence proprement.
        db.rollback()
        raise GoogleSignInError("failed") from None
    if linked_now:
        notifier.google_linked(user.email, user.first_name)
    return raw


def complete_google(
    db: Session, raw_ticket: str, client: ClientInfo, notifier: Notifier
) -> LoginResult:
    rate_limit.hit(db, f"google:ip:{client.ip}", limit=30, window=timedelta(minutes=15))
    ticket = db.scalar(
        select(OAuthLoginTicket)
        .where(OAuthLoginTicket.token_hash == hash_token(raw_ticket))
        .with_for_update()
    )
    if ticket is None or ticket.used_at is not None or ticket.expires_at <= clock.utcnow():
        raise bad_request("invalid_token", "Connexion Google expirée. Recommencez.")
    ticket.used_at = clock.utcnow()
    user = users.by_id(db, ticket.user_id, lock=True)
    if user is None or user.status != "active":
        db.commit()
        raise forbidden("account_unavailable", "Ce compte ne peut pas se connecter.")
    return after_first_factor(db, user, client, notifier, method="google")
