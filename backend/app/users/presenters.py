"""Conversion des entités en réponses API (jamais de secret exposé)."""

from __future__ import annotations

from sqlalchemy.orm import Session

from app.auth.schemas import SessionUser
from app.core.config import get_settings
from app.mfa import service as mfa
from app.users.models import User


def avatar_url(user: User) -> str | None:
    if not user.avatar_key:
        return None
    return f"{get_settings().api_prefix}/media/avatars/{user.avatar_key}"


def session_user(db: Session, user: User) -> SessionUser:
    return SessionUser(
        id=user.id,
        email=user.email,
        first_name=user.first_name,
        last_name=user.last_name,
        role_code=user.role.code,
        role_name=user.role.name,
        role_kind=user.role.kind,
        permissions=sorted(user.effective_permission_codes),
        avatar_url=avatar_url(user),
        mfa_enabled=mfa.is_enabled(db, user),
    )
