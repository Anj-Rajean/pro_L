"""TOTP (RFC 6238) : génération et vérification avec anti-rejeu."""

from __future__ import annotations

import hmac
from datetime import datetime

import pyotp

INTERVAL = 30
DIGITS = 6
ISSUER = "IOLTY"


def new_secret() -> str:
    # 32 caractères base32 = 160 bits, longueur recommandée par la RFC 4226.
    return pyotp.random_base32(length=32)


def provisioning_uri(secret: str, account: str) -> str:
    return pyotp.TOTP(secret, digits=DIGITS, interval=INTERVAL).provisioning_uri(
        name=account, issuer_name=ISSUER
    )


def code_at(secret: str, when: datetime) -> str:
    return pyotp.TOTP(secret, digits=DIGITS, interval=INTERVAL).at(when)


def matching_step(secret: str, code: str, now: datetime, *, window: int = 1) -> int | None:
    """Renvoie le pas de temps correspondant au code (±window), ou None."""
    if len(code) != DIGITS or not code.isdigit():
        return None
    totp = pyotp.TOTP(secret, digits=DIGITS, interval=INTERVAL)
    current = int(now.timestamp()) // INTERVAL
    for step in range(current - window, current + window + 1):
        if hmac.compare_digest(totp.at(step * INTERVAL), code):
            return step
    return None
