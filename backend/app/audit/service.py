"""Écriture et lecture du journal d'audit, sans jamais y consigner de secret."""

from __future__ import annotations

import uuid
from typing import Any

from sqlalchemy.orm import Session

from app.audit.models import AuditLog
from app.core import clock
from app.core.request_meta import ClientInfo

_FORBIDDEN_KEYS = ("password", "secret", "token", "code", "hash", "otp")


def _sanitize(details: dict[str, Any]) -> dict[str, Any]:
    clean: dict[str, Any] = {}
    for key, value in details.items():
        if any(word in key.lower() for word in _FORBIDDEN_KEYS):
            continue
        if isinstance(value, dict):
            clean[key] = _sanitize(value)
        elif isinstance(value, uuid.UUID):
            clean[key] = str(value)
        else:
            clean[key] = value
    return clean


def record(
    db: Session,
    action: str,
    *,
    actor_id: uuid.UUID | None,
    target_type: str | None = None,
    target_id: uuid.UUID | None = None,
    client: ClientInfo | None = None,
    details: dict[str, Any] | None = None,
) -> AuditLog:
    entry = AuditLog(
        actor_id=actor_id,
        action=action,
        target_type=target_type,
        target_id=target_id,
        ip_address=client.ip if client else None,
        user_agent=client.user_agent if client else None,
        details=_sanitize(details or {}),
        created_at=clock.utcnow(),
    )
    db.add(entry)
    return entry
