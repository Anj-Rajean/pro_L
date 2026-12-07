"""Moteur et sessions de base de données."""

from __future__ import annotations

import asyncio
from collections.abc import AsyncIterator
from functools import lru_cache
from weakref import WeakKeyDictionary

from anyio import CancelScope
from fastapi.concurrency import run_in_threadpool
from sqlalchemy import Engine, create_engine
from sqlalchemy.orm import Session, sessionmaker

from app.core.config import get_settings

POOL_SIZE = 20


@lru_cache
def get_engine() -> Engine:
    return create_engine(
        get_settings().database_url, pool_pre_ping=True, pool_size=POOL_SIZE, max_overflow=0
    )


@lru_cache
def get_sessionmaker() -> sessionmaker[Session]:
    return sessionmaker(bind=get_engine(), autoflush=False, expire_on_commit=False)


# Une place par connexion : les requêtes en trop attendent ici, sans occuper de fil d'exécution.
# Sinon tous les fils attendraient une connexion tandis que les requêtes qui les détiennent
# attendraient un fil pour les rendre, et l'API se bloquerait (BUG-11).
_slots: WeakKeyDictionary[asyncio.AbstractEventLoop, asyncio.Semaphore] = WeakKeyDictionary()


async def get_db() -> AsyncIterator[Session]:
    """Dépendance FastAPI : une session par requête, commit explicite dans les services."""
    slots = _slots.setdefault(asyncio.get_running_loop(), asyncio.Semaphore(POOL_SIZE))
    async with slots:
        session = get_sessionmaker()()
        try:
            yield session
        finally:
            # close() annule la transaction en cours ; protégé d'une déconnexion du client.
            with CancelScope(shield=True):
                await run_in_threadpool(session.close)
