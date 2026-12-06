"""Primitives cryptographiques : mots de passe, jetons opaques, JWT, chiffrement AEAD."""

from __future__ import annotations

import hashlib
import hmac
import os
import secrets
import uuid
from dataclasses import dataclass
from datetime import datetime
from typing import Any

import jwt
from argon2 import PasswordHasher
from argon2.exceptions import InvalidHashError, VerificationError, VerifyMismatchError
from cryptography.hazmat.primitives.ciphers.aead import AESGCM

from app.core import clock
from app.core.config import get_settings

# Argon2id, paramètres RFC 9106 (profil « faible mémoire » : t=3, m=64 Mio, p=4).
_hasher = PasswordHasher()
# Hash de référence : vérifié quand le compte n'existe pas, pour égaliser le temps de réponse.
_DUMMY_HASH = _hasher.hash(secrets.token_urlsafe(16))


# Préfixe d'un « hash » qui ne correspond à aucun mot de passe (compte créé via Google, compte
# anonymisé). Il n'est jamais un hash Argon2 valide.
UNUSABLE_PASSWORD_PREFIX = "!"  # noqa: S105  # nosec B105


def hash_password(password: str) -> str:
    return _hasher.hash(password)


def unusable_password() -> str:
    return f"{UNUSABLE_PASSWORD_PREFIX}{secrets.token_hex(16)}"


def has_usable_password(password_hash: str | None) -> bool:
    return bool(password_hash) and not str(password_hash).startswith(UNUSABLE_PASSWORD_PREFIX)


def verify_password(password_hash: str | None, password: str) -> bool:
    """Vérifie un mot de passe en temps constant, y compris si le compte n'existe pas."""
    usable = has_usable_password(password_hash)
    try:
        return _hasher.verify(password_hash if usable else _DUMMY_HASH, password) and usable  # type: ignore[arg-type]
    except (VerifyMismatchError, VerificationError, InvalidHashError):
        return False


def password_needs_rehash(password_hash: str) -> bool:
    return _hasher.check_needs_rehash(password_hash)


def generate_token(nbytes: int = 32) -> str:
    """Jeton opaque aléatoire (≥ 256 bits d'entropie par défaut)."""
    return secrets.token_urlsafe(nbytes)


def hash_token(token: str) -> str:
    """Empreinte SHA-256 d'un jeton à forte entropie (stockée à la place du jeton)."""
    return hashlib.sha256(token.encode()).hexdigest()


def constant_time_equals(a: str, b: str) -> bool:
    return hmac.compare_digest(a.encode(), b.encode())


# --- JWT d'accès -----------------------------------------------------------------------------


@dataclass(frozen=True)
class AccessClaims:
    user_id: uuid.UUID
    session_id: uuid.UUID
    expires_at: datetime


class InvalidTokenError(Exception):
    pass


def create_access_token(user_id: uuid.UUID, session_id: uuid.UUID) -> tuple[str, datetime]:
    settings = get_settings()
    now = clock.utcnow()
    expires_at = now + settings.access_ttl
    payload: dict[str, Any] = {
        "sub": str(user_id),
        "sid": str(session_id),
        "typ": "access",
        "iss": settings.jwt_issuer,
        "iat": int(now.timestamp()),
        "nbf": int(now.timestamp()),
        "exp": int(expires_at.timestamp()),
        "jti": uuid.uuid4().hex,
    }
    token = jwt.encode(
        payload, settings.jwt_secret.get_secret_value(), algorithm=settings.jwt_algorithm
    )
    return token, expires_at


def decode_access_token(token: str) -> AccessClaims:
    settings = get_settings()
    try:
        payload = jwt.decode(
            token,
            settings.jwt_secret.get_secret_value(),
            algorithms=[settings.jwt_algorithm],
            issuer=settings.jwt_issuer,
            options={"require": ["sub", "sid", "typ", "exp", "iat", "iss"]},
            leeway=0,
        )
        if payload.get("typ") != "access":
            raise InvalidTokenError("type de jeton invalide")
        return AccessClaims(
            user_id=uuid.UUID(payload["sub"]),
            session_id=uuid.UUID(payload["sid"]),
            expires_at=datetime.fromtimestamp(payload["exp"], tz=clock.utcnow().tzinfo),
        )
    except (jwt.PyJWTError, ValueError, KeyError) as exc:
        raise InvalidTokenError(str(exc)) from exc


# --- Chiffrement des secrets MFA -------------------------------------------------------------


def encrypt_secret(plaintext: str, associated_data: bytes) -> bytes:
    """AES-256-GCM ; les données associées lient le secret à son propriétaire."""
    nonce = os.urandom(12)
    ciphertext = AESGCM(get_settings().mfa_key_bytes).encrypt(
        nonce, plaintext.encode(), associated_data
    )
    return nonce + ciphertext


def decrypt_secret(blob: bytes, associated_data: bytes) -> str:
    nonce, ciphertext = blob[:12], blob[12:]
    return AESGCM(get_settings().mfa_key_bytes).decrypt(nonce, ciphertext, associated_data).decode()
