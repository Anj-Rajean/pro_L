"""Limitation de débit persistée en PostgreSQL (fenêtre glissante)."""

from __future__ import annotations

import math
from datetime import timedelta

from sqlalchemy import delete, func, select
from sqlalchemy.orm import Session

from app.auth.models import RateLimitEvent
from app.core import clock
from app.core.config import get_settings
from app.core.errors import too_many


def hit(db: Session, key: str, *, limit: int, window: timedelta) -> None:
    """Enregistre un événement et lève 429 si la limite est dépassée sur la fenêtre."""
    if not get_settings().rate_limit_enabled:
        return
    now = clock.utcnow()
    since = now - window
    count = db.scalar(
        select(func.count())
        .select_from(RateLimitEvent)
        .where(RateLimitEvent.key == key, RateLimitEvent.created_at > since)
    )
    if (count or 0) >= limit:
        oldest = db.scalar(
            select(func.min(RateLimitEvent.created_at)).where(
                RateLimitEvent.key == key, RateLimitEvent.created_at > since
            )
        )
        retry = math.ceil(((oldest or now) + window - now).total_seconds()) if oldest else 60
        raise too_many(max(retry, 1))
    db.add(RateLimitEvent(key=key[:300], created_at=now))
    # Validé immédiatement : l'événement doit survivre à un échec ultérieur de la requête.
    db.commit()


def purge_older_than(db: Session, age: timedelta) -> int:
    result = db.execute(
        delete(RateLimitEvent).where(RateLimitEvent.created_at < clock.utcnow() - age)
    )
    return int(result.rowcount or 0)  # type: ignore[attr-defined]
