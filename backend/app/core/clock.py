"""Horloge centralisée : toutes les dates sont en UTC.

Les tests peuvent décaler le temps avec `shift()` pour vérifier les expirations.
"""

from datetime import UTC, datetime, timedelta

_offset = timedelta(0)


def utcnow() -> datetime:
    return datetime.now(UTC) + _offset


def shift(delta: timedelta) -> None:
    global _offset  # noqa: PLW0603 - état volontairement global, réservé aux tests
    _offset += delta


def reset() -> None:
    global _offset  # noqa: PLW0603
    _offset = timedelta(0)
