"""Dépendances FastAPI : contexte d'authentification et contrôle des permissions."""

from __future__ import annotations

from collections.abc import Callable
from dataclasses import dataclass
from typing import Annotated

from fastapi import BackgroundTasks, Depends, Request
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
from sqlalchemy.orm import Session

from app.auth import sessions
from app.auth.models import UserSession
from app.core.config import get_settings
from app.core.errors import forbidden, unauthorized
from app.core.request_meta import ClientInfo, client_info
from app.core.security import InvalidTokenError, decode_access_token
from app.db.session import get_db
from app.legal import service as legal
from app.notifications.service import Notifier
from app.users.models import User

_bearer = HTTPBearer(auto_error=False, description="Jeton d'accès JWT (15 minutes)")

DbSession = Annotated[Session, Depends(get_db)]


def get_client(request: Request) -> ClientInfo:
    return client_info(request)


def get_notifier(background: BackgroundTasks) -> Notifier:
    return Notifier(background)


Client = Annotated[ClientInfo, Depends(get_client)]
NotifierDep = Annotated[Notifier, Depends(get_notifier)]


@dataclass(frozen=True)
class AuthContext:
    user: User
    session: UserSession

    @property
    def permissions(self) -> set[str]:
        return self.user.effective_permission_codes

    def can(self, permission: str) -> bool:
        return permission in self.permissions


# Toujours possibles sans avoir accepté les nouvelles conditions (RG18) : sécurité et session,
# compte et exercice des droits, gestion des documents juridiques elle-même.
_WITHOUT_TERMS = ("/auth/", "/users/me", "/notifications", "/admin/legal/")
_READ_METHODS = ("GET", "HEAD", "OPTIONS")


def _require_current_terms(request: Request, db: Session, user: User) -> None:
    """Sans acceptation, l'application reste consultable mais n'enregistre plus rien."""
    path = request.url.path.removeprefix(get_settings().api_prefix)
    if request.method in _READ_METHODS or path.startswith(_WITHOUT_TERMS):
        return
    if legal.pending(db, user):
        raise forbidden(
            "terms_acceptance_required",
            "Acceptez les nouvelles conditions d'utilisation pour effectuer cette action.",
        )


def get_auth(
    request: Request,
    db: DbSession,
    credentials: Annotated[HTTPAuthorizationCredentials | None, Depends(_bearer)],
) -> AuthContext:
    if credentials is None or credentials.scheme.lower() != "bearer":
        raise unauthorized()
    try:
        claims = decode_access_token(credentials.credentials)
    except InvalidTokenError:
        raise unauthorized("invalid_token", "Session expirée. Reconnectez-vous.") from None
    session = db.get(UserSession, claims.session_id)
    if (
        session is None
        or session.user_id != claims.user_id
        or not sessions.is_session_usable(session)
    ):
        raise unauthorized("session_expired", "Session expirée. Reconnectez-vous.")
    user = db.get(User, claims.user_id)
    if user is None or not user.is_active:
        raise unauthorized("session_expired", "Session expirée. Reconnectez-vous.")
    sessions.touch(db, session)
    _require_current_terms(request, db, user)
    return AuthContext(user=user, session=session)


Auth = Annotated[AuthContext, Depends(get_auth)]


def require_permission(*codes: str) -> Callable[[AuthContext], AuthContext]:
    """Exige toutes les permissions indiquées (vérification serveur systématique)."""

    def dependency(auth: Auth) -> AuthContext:
        missing = [code for code in codes if not auth.can(code)]
        if missing:
            raise forbidden("permission_denied", "Vous n'avez pas les droits nécessaires.")
        return auth

    dependency.__name__ = f"require_{'_'.join(c.replace('.', '_') for c in codes)}"
    return dependency
