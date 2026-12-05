"""Cookies du jeton de renouvellement et protection CSRF (double soumission)."""

from __future__ import annotations

from datetime import datetime

from fastapi import Request, Response

from app.core import clock
from app.core.config import get_settings
from app.core.errors import forbidden
from app.core.security import constant_time_equals, generate_token

REFRESH_COOKIE = "iolty_refresh"
CSRF_COOKIE = "iolty_csrf"
CSRF_HEADER = "x-csrf-token"


def _refresh_path() -> str:
    return f"{get_settings().api_prefix}/auth"


def set_auth_cookies(response: Response, refresh_token: str, session_expires_at: datetime) -> None:
    settings = get_settings()
    # Le cookie ne survit pas à l'expiration absolue de la session.
    max_age = max(int((session_expires_at - clock.utcnow()).total_seconds()), 0)
    response.set_cookie(
        REFRESH_COOKIE,
        refresh_token,
        max_age=max_age,
        path=_refresh_path(),
        domain=settings.cookie_domain,
        secure=settings.cookie_secure,
        httponly=True,
        samesite="strict",
    )
    # Cookie lisible par le frontend, recopié dans l'en-tête X-CSRF-Token.
    response.set_cookie(
        CSRF_COOKIE,
        generate_token(24),
        max_age=max_age,
        path="/",
        domain=settings.cookie_domain,
        secure=settings.cookie_secure,
        httponly=False,
        samesite="strict",
    )


def clear_auth_cookies(response: Response) -> None:
    settings = get_settings()
    response.delete_cookie(REFRESH_COOKIE, path=_refresh_path(), domain=settings.cookie_domain)
    response.delete_cookie(CSRF_COOKIE, path="/", domain=settings.cookie_domain)


def refresh_cookie(request: Request) -> str | None:
    value = request.cookies.get(REFRESH_COOKIE)
    if value and 20 <= len(value) <= 200:
        return value
    return None


def require_csrf(request: Request) -> None:
    """Toute route authentifiée par cookie exige l'en-tête CSRF égal au cookie CSRF."""
    cookie = request.cookies.get(CSRF_COOKIE)
    header = request.headers.get(CSRF_HEADER)
    if not cookie or not header or not constant_time_equals(cookie, header):
        raise forbidden("csrf_failed", "Requête refusée (protection CSRF).")
