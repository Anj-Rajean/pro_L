"""Activation, vérification, codes de récupération et challenges MFA."""

from __future__ import annotations

import hashlib
import hmac
import secrets
from dataclasses import dataclass
from datetime import timedelta

from sqlalchemy import delete, func, select, update
from sqlalchemy.orm import Session

from app.core import clock
from app.core.config import get_settings
from app.core.errors import AppError, bad_request, unauthorized
from app.core.request_meta import ClientInfo
from app.core.security import decrypt_secret, encrypt_secret, generate_token, hash_token
from app.mfa import totp
from app.mfa.models import MfaChallenge, MfaRecoveryCode, UserMfa
from app.users.models import User

RECOVERY_CODE_COUNT = 10
RECOVERY_ALPHABET = "ABCDEFGHJKMNPQRSTUVWXYZ23456789"  # sans caractères ambigus
CHALLENGE_MAX_ATTEMPTS = 5
PENDING_SETUP_TTL = timedelta(minutes=15)


def _aad(user: User) -> bytes:
    return b"iolty-mfa:" + user.id.bytes


def _recovery_hash(user: User, normalized_code: str) -> str:
    key = hmac.new(get_settings().mfa_key_bytes, b"recovery-codes", hashlib.sha256).digest()
    return hmac.new(key, user.id.bytes + normalized_code.encode(), hashlib.sha256).hexdigest()


def normalize_recovery_code(code: str) -> str:
    return "".join(ch for ch in code.upper() if ch.isalnum())


def _new_recovery_code() -> str:
    raw = "".join(secrets.choice(RECOVERY_ALPHABET) for _ in range(10))
    return f"{raw[:5]}-{raw[5:]}"


def get_mfa(db: Session, user: User, *, lock: bool = False) -> UserMfa | None:
    return db.get(UserMfa, user.id, with_for_update=lock)


def is_enabled(db: Session, user: User) -> bool:
    mfa = get_mfa(db, user)
    return bool(mfa and mfa.enabled_at)


def remaining_recovery_codes(db: Session, user: User) -> int:
    return int(
        db.scalar(
            select(func.count())
            .select_from(MfaRecoveryCode)
            .where(MfaRecoveryCode.user_id == user.id, MfaRecoveryCode.used_at.is_(None))
        )
        or 0
    )


@dataclass(frozen=True)
class SetupData:
    secret: str
    otpauth_uri: str


def start_setup(db: Session, user: User) -> SetupData:
    mfa = get_mfa(db, user, lock=True)
    if mfa and mfa.enabled_at:
        raise bad_request("mfa_already_enabled", "La double authentification est déjà active.")
    secret = totp.new_secret()
    if mfa is None:
        mfa = UserMfa(user_id=user.id)
        db.add(mfa)
    mfa.pending_secret_encrypted = encrypt_secret(secret, _aad(user))
    mfa.pending_created_at = clock.utcnow()
    db.flush()
    return SetupData(secret=secret, otpauth_uri=totp.provisioning_uri(secret, user.email))


def confirm_setup(db: Session, user: User, code: str) -> list[str]:
    """Active la MFA si le code correspond au secret en attente ; renvoie les codes de secours."""
    mfa = get_mfa(db, user, lock=True)
    now = clock.utcnow()
    if (
        mfa is None
        or mfa.pending_secret_encrypted is None
        or mfa.pending_created_at is None
        or mfa.pending_created_at + PENDING_SETUP_TTL < now
    ):
        raise bad_request("mfa_setup_expired", "La configuration a expiré. Recommencez.")
    secret = decrypt_secret(mfa.pending_secret_encrypted, _aad(user))
    step = totp.matching_step(secret, code, now)
    if step is None:
        raise AppError(
            400,
            "invalid_mfa_code",
            "Code incorrect.",
            [{"field": "code", "message": "Code incorrect."}],
        )
    mfa.secret_encrypted = mfa.pending_secret_encrypted
    mfa.pending_secret_encrypted = None
    mfa.pending_created_at = None
    mfa.enabled_at = now
    mfa.last_used_step = step
    return regenerate_recovery_codes(db, user)


def regenerate_recovery_codes(db: Session, user: User) -> list[str]:
    db.execute(delete(MfaRecoveryCode).where(MfaRecoveryCode.user_id == user.id))
    codes = [_new_recovery_code() for _ in range(RECOVERY_CODE_COUNT)]
    for code in codes:
        db.add(
            MfaRecoveryCode(
                user_id=user.id, code_hash=_recovery_hash(user, normalize_recovery_code(code))
            )
        )
    db.flush()
    return codes


def verify_totp(db: Session, user: User, code: str) -> bool:
    """Vérifie un code TOTP ; un code déjà accepté (même pas de temps ou antérieur) est refusé."""
    mfa = get_mfa(db, user, lock=True)
    if mfa is None or mfa.enabled_at is None or mfa.secret_encrypted is None:
        return False
    secret = decrypt_secret(mfa.secret_encrypted, _aad(user))
    step = totp.matching_step(secret, code.strip(), clock.utcnow())
    if step is None:
        return False
    if mfa.last_used_step is not None and step <= mfa.last_used_step:
        return False
    mfa.last_used_step = step
    return True


def use_recovery_code(db: Session, user: User, code: str) -> bool:
    normalized = normalize_recovery_code(code)
    if len(normalized) != 10:
        return False
    result = db.execute(
        update(MfaRecoveryCode)
        .where(
            MfaRecoveryCode.user_id == user.id,
            MfaRecoveryCode.code_hash == _recovery_hash(user, normalized),
            MfaRecoveryCode.used_at.is_(None),
        )
        .values(used_at=clock.utcnow())
        .execution_options(synchronize_session=False)
    )
    return bool(result.rowcount)  # type: ignore[attr-defined]


def disable(db: Session, user: User) -> None:
    db.execute(delete(MfaRecoveryCode).where(MfaRecoveryCode.user_id == user.id))
    db.execute(delete(UserMfa).where(UserMfa.user_id == user.id))


# --- Challenges ------------------------------------------------------------------------------


def create_challenge(db: Session, user: User, purpose: str, client: ClientInfo) -> str:
    # Un seul challenge ouvert par utilisateur : les précédents sont consommés.
    db.execute(
        update(MfaChallenge)
        .where(MfaChallenge.user_id == user.id, MfaChallenge.consumed_at.is_(None))
        .values(consumed_at=clock.utcnow())
        .execution_options(synchronize_session=False)
    )
    raw = generate_token()
    db.add(
        MfaChallenge(
            user_id=user.id,
            token_hash=hash_token(raw),
            purpose=purpose,
            expires_at=clock.utcnow() + get_settings().mfa_challenge_ttl,
            ip_address=client.ip,
            user_agent=client.user_agent,
        )
    )
    return raw


def open_challenge(db: Session, raw: str, purpose: str) -> tuple[MfaChallenge, User]:
    """Charge un challenge valide (verrouillé) ou lève 401."""
    challenge = db.scalar(
        select(MfaChallenge).where(MfaChallenge.token_hash == hash_token(raw)).with_for_update()
    )
    now = clock.utcnow()
    if (
        challenge is None
        or challenge.purpose != purpose
        or challenge.consumed_at is not None
        or challenge.expires_at <= now
        or challenge.attempts >= CHALLENGE_MAX_ATTEMPTS
    ):
        raise unauthorized("mfa_challenge_invalid", "Vérification expirée. Reconnectez-vous.")
    user = db.get(User, challenge.user_id)
    if user is None or not user.is_active:
        challenge.consumed_at = now
        db.commit()
        raise unauthorized("mfa_challenge_invalid", "Vérification expirée. Reconnectez-vous.")
    return challenge, user


def fail_challenge(db: Session, challenge: MfaChallenge) -> int:
    """Compte un échec ; renvoie le nombre d'essais restants (0 = challenge épuisé)."""
    challenge.attempts += 1
    if challenge.attempts >= CHALLENGE_MAX_ATTEMPTS:
        challenge.consumed_at = clock.utcnow()
    db.commit()
    return CHALLENGE_MAX_ATTEMPTS - challenge.attempts


def consume_challenge(challenge: MfaChallenge) -> None:
    challenge.consumed_at = clock.utcnow()
