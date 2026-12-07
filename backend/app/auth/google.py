"""Connexion Google : OpenID Connect, flux « authorization code » avec PKCE et nonce.

- L'état (`state`), le `nonce` et le vérificateur PKCE vivent dans un cookie HttpOnly signé, de
  courte durée, limité aux routes `/auth/google`.
- Le jeton d'identité est vérifié (signature par les clés publiques de Google, émetteur, audience,
  expiration, nonce). Aucun jeton Google n'est conservé : seul l'identifiant stable (`sub`) l'est.
- Ce module ne parle qu'à Google ; les règles de compte sont dans `app.auth.service`.
"""

from __future__ import annotations

import base64
import hashlib
import json
import urllib.parse
import urllib.request
import uuid
from dataclasses import dataclass
from datetime import timedelta
from functools import lru_cache
from typing import Any

import jwt

from app.core import clock
from app.core.config import get_settings
from app.core.security import constant_time_equals, generate_token

AUTHORIZATION_ENDPOINT = "https://accounts.google.com/o/oauth2/v2/auth"
# URL publique de Google, pas un secret.
TOKEN_ENDPOINT = "https://oauth2.googleapis.com/token"  # noqa: S105  # nosec B105
JWKS_URI = "https://www.googleapis.com/oauth2/v3/certs"
ISSUERS = ("https://accounts.google.com", "accounts.google.com")
STATE_TTL = timedelta(minutes=10)
HTTP_TIMEOUT_SECONDS = 10


class GoogleError(Exception):
    """Échec de l'échange avec Google ou jeton invalide (message non affiché tel quel)."""


@dataclass(frozen=True)
class GoogleIdentity:
    subject: str
    email: str
    email_verified: bool
    given_name: str | None
    family_name: str | None


@dataclass(frozen=True)
class FlowState:
    state: str
    nonce: str
    verifier: str
    accept_terms: bool
    terms_version_id: uuid.UUID | None = None


# --- État du flux (cookie signé) --------------------------------------------------------------


def new_flow(accept_terms: bool, terms_version_id: uuid.UUID | None = None) -> FlowState:
    return FlowState(
        state=generate_token(24),
        nonce=generate_token(24),
        verifier=generate_token(48),
        accept_terms=accept_terms,
        terms_version_id=terms_version_id,
    )


def seal(flow: FlowState) -> str:
    settings = get_settings()
    now = clock.utcnow()
    payload = {
        "typ": "google_flow",
        "iss": settings.jwt_issuer,
        "st": flow.state,
        "nn": flow.nonce,
        "cv": flow.verifier,
        "tos": flow.accept_terms,
        "tv": str(flow.terms_version_id) if flow.terms_version_id else None,
        "iat": int(now.timestamp()),
        "exp": int((now + STATE_TTL).timestamp()),
    }
    return jwt.encode(
        payload, settings.jwt_secret.get_secret_value(), algorithm=settings.jwt_algorithm
    )


def unseal(cookie: str | None, state: str | None) -> FlowState:
    """Relit le cookie et vérifie que `state` est celui émis pour ce navigateur."""
    if not cookie or not state:
        raise GoogleError("état absent")
    settings = get_settings()
    try:
        payload = jwt.decode(
            cookie,
            settings.jwt_secret.get_secret_value(),
            algorithms=[settings.jwt_algorithm],
            issuer=settings.jwt_issuer,
            options={"require": ["exp", "iat", "iss"]},
        )
    except jwt.PyJWTError as exc:
        raise GoogleError("état invalide") from exc
    if payload.get("typ") != "google_flow" or not constant_time_equals(
        str(payload.get("st", "")), state
    ):
        raise GoogleError("état différent")
    return FlowState(
        state=payload["st"],
        nonce=payload["nn"],
        verifier=payload["cv"],
        accept_terms=bool(payload.get("tos")),
        terms_version_id=uuid.UUID(payload["tv"]) if payload.get("tv") else None,
    )


def _challenge(verifier: str) -> str:
    digest = hashlib.sha256(verifier.encode()).digest()
    return base64.urlsafe_b64encode(digest).rstrip(b"=").decode()


def authorization_url(flow: FlowState) -> str:
    settings = get_settings()
    params = {
        "client_id": settings.google_client_id or "",
        "redirect_uri": settings.google_redirect_uri,
        "response_type": "code",
        "scope": "openid email profile",
        "state": flow.state,
        "nonce": flow.nonce,
        "code_challenge": _challenge(flow.verifier),
        "code_challenge_method": "S256",
        "prompt": "select_account",
    }
    return f"{AUTHORIZATION_ENDPOINT}?{urllib.parse.urlencode(params)}"


# --- Échange du code et vérification du jeton d'identité --------------------------------------


def _post_form(url: str, data: dict[str, str]) -> dict[str, Any]:
    request = urllib.request.Request(  # noqa: S310 (URL https fixe)
        url,
        data=urllib.parse.urlencode(data).encode(),
        headers={"Content-Type": "application/x-www-form-urlencoded", "Accept": "application/json"},
        method="POST",
    )
    try:
        with urllib.request.urlopen(request, timeout=HTTP_TIMEOUT_SECONDS) as response:  # noqa: S310  # nosec B310
            body: dict[str, Any] = json.loads(response.read())
    except (OSError, ValueError) as exc:
        raise GoogleError("échange du code impossible") from exc
    return body


@lru_cache
def _jwks_client() -> jwt.PyJWKClient:
    return jwt.PyJWKClient(JWKS_URI, cache_keys=True, lifespan=3600, timeout=HTTP_TIMEOUT_SECONDS)


def verify_id_token(id_token: str, nonce: str) -> GoogleIdentity:
    settings = get_settings()
    try:
        key = _jwks_client().get_signing_key_from_jwt(id_token)
        claims = jwt.decode(
            id_token,
            key.key,
            algorithms=["RS256"],
            audience=settings.google_client_id,
            issuer=list(ISSUERS),
            leeway=60,
            options={"require": ["exp", "iat", "iss", "aud", "sub"]},
        )
    except jwt.PyJWTError as exc:
        raise GoogleError("jeton d'identité invalide") from exc
    if not constant_time_equals(str(claims.get("nonce", "")), nonce):
        raise GoogleError("nonce différent")
    email = claims.get("email")
    if not isinstance(email, str) or not email:
        raise GoogleError("adresse absente")
    return GoogleIdentity(
        subject=str(claims["sub"]),
        email=email,
        email_verified=claims.get("email_verified") is True,
        given_name=claims.get("given_name"),
        family_name=claims.get("family_name"),
    )


def exchange_code(code: str, flow: FlowState) -> GoogleIdentity:
    settings = get_settings()
    secret = settings.google_client_secret
    tokens = _post_form(
        TOKEN_ENDPOINT,
        {
            "code": code,
            "client_id": settings.google_client_id or "",
            "client_secret": secret.get_secret_value() if secret else "",
            "redirect_uri": settings.google_redirect_uri,
            "grant_type": "authorization_code",
            "code_verifier": flow.verifier,
        },
    )
    id_token = tokens.get("id_token")
    if not isinstance(id_token, str):
        raise GoogleError("jeton d'identité absent")
    return verify_id_token(id_token, flow.nonce)
