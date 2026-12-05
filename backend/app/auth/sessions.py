"""Sessions utilisateur et jetons de renouvellement (rotation, réutilisation, révocation)."""

from __future__ import annotations

import uuid
from dataclasses import dataclass
from datetime import datetime, timedelta

from sqlalchemy import select, update
from sqlalchemy.orm import Session

from app.audit import service as audit
from app.auth.models import RefreshToken, UserSession
from app.core import clock
from app.core.config import get_settings
from app.core.errors import unauthorized
from app.core.request_meta import ClientInfo
from app.core.security import create_access_token, generate_token, hash_token
from app.users.models import User

ACTIVITY_RESOLUTION = timedelta(minutes=1)


@dataclass(frozen=True)
class IssuedTokens:
    session: UserSession
    access_token: str
    access_expires_at: datetime
    refresh_token: str


def _new_refresh(db: Session, session: UserSession) -> str:
    raw = generate_token()
    db.add(RefreshToken(session_id=session.id, token_hash=hash_token(raw)))
    return raw


def open_session(db: Session, user: User, client: ClientInfo) -> IssuedTokens:
    now = clock.utcnow()
    session = UserSession(
        user_id=user.id,
        user_agent=client.user_agent,
        device=client.device,
        browser=client.browser,
        ip_address=client.ip,
        created_at=now,
        last_activity_at=now,
        expires_at=now + get_settings().refresh_ttl,
    )
    db.add(session)
    db.flush()
    refresh = _new_refresh(db, session)
    access, access_exp = create_access_token(user.id, session.id)
    return IssuedTokens(session, access, access_exp, refresh)


def is_session_usable(session: UserSession, now: datetime | None = None) -> bool:
    now = now or clock.utcnow()
    return (
        session.revoked_at is None
        and session.expires_at > now
        and session.last_activity_at + get_settings().idle_ttl > now
    )


def rotate(db: Session, raw_refresh: str, client: ClientInfo) -> tuple[User, IssuedTokens]:
    """Échange un jeton de renouvellement contre une nouvelle paire ; détecte la réutilisation."""
    token = db.scalar(
        select(RefreshToken)
        .where(RefreshToken.token_hash == hash_token(raw_refresh))
        .with_for_update()
    )
    if token is None:
        raise unauthorized("invalid_refresh", "Session expirée. Reconnectez-vous.")
    session = db.get(UserSession, token.session_id, with_for_update=True)
    if session is None:  # pragma: no cover - contrainte de clé étrangère
        raise unauthorized("invalid_refresh", "Session expirée. Reconnectez-vous.")
    now = clock.utcnow()

    if token.used_at is not None:
        # Un jeton déjà échangé est présenté à nouveau : la session est considérée compromise.
        if session.revoked_at is None:
            revoke(db, session, "refresh_reuse")
            audit.record(
                db,
                "auth.refresh_reuse_detected",
                actor_id=session.user_id,
                target_type="session",
                target_id=session.id,
                client=client,
            )
        db.commit()
        raise unauthorized("session_revoked", "Session révoquée par sécurité. Reconnectez-vous.")

    if not is_session_usable(session, now):
        if session.revoked_at is None:
            revoke(db, session, "expired")
            db.commit()
        raise unauthorized("session_expired", "Session expirée. Reconnectez-vous.")

    user = db.get(User, session.user_id)
    if user is None or not user.is_active:
        revoke(db, session, "account_inactive")
        db.commit()
        raise unauthorized("session_expired", "Session expirée. Reconnectez-vous.")

    token.used_at = now
    session.last_activity_at = now
    if client.ip:
        session.ip_address = client.ip
    refresh = _new_refresh(db, session)
    access, access_exp = create_access_token(user.id, session.id)
    db.commit()
    return user, IssuedTokens(session, access, access_exp, refresh)


def find_by_refresh(db: Session, raw_refresh: str) -> UserSession | None:
    token = db.scalar(
        select(RefreshToken).where(RefreshToken.token_hash == hash_token(raw_refresh))
    )
    return db.get(UserSession, token.session_id) if token else None


def revoke(db: Session, session: UserSession, reason: str) -> None:
    if session.revoked_at is None:
        session.revoked_at = clock.utcnow()
        session.revoked_reason = reason


def revoke_all(
    db: Session, user_id: uuid.UUID, reason: str, *, except_session_id: uuid.UUID | None = None
) -> int:
    stmt = (
        update(UserSession)
        .where(UserSession.user_id == user_id, UserSession.revoked_at.is_(None))
        .values(revoked_at=clock.utcnow(), revoked_reason=reason)
    )
    if except_session_id is not None:
        stmt = stmt.where(UserSession.id != except_session_id)
    result = db.execute(stmt.execution_options(synchronize_session=False))
    return int(result.rowcount or 0)  # type: ignore[attr-defined]


def touch(db: Session, session: UserSession) -> None:
    now = clock.utcnow()
    if now - session.last_activity_at > ACTIVITY_RESOLUTION:
        session.last_activity_at = now
        db.commit()
