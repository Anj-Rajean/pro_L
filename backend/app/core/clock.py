"""Horloge centralisée : toutes les dates sont en UTC.

Les tests peuvent décaler le temps avec `shift()` pour vérifier les expirations.
"""

from datetime import UTC, date, datetime, timedelta, timezone

# Madagascar : UTC+3 toute l'année, sans heure d'été.
MADAGASCAR = timezone(timedelta(hours=3))

_offset = timedelta(0)


def utcnow() -> datetime:
    return datetime.now(UTC) + _offset


def today() -> date:
    """Date du jour à Madagascar : la seule qui ait un sens pour les utilisateurs."""
    return utcnow().astimezone(MADAGASCAR).date()


def shift(delta: timedelta) -> None:
    global _offset  # noqa: PLW0603 - état volontairement global, réservé aux tests
    _offset += delta


def reset() -> None:
    global _offset  # noqa: PLW0603
    _offset = timedelta(0)
