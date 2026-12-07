"""BUG-11 (blocage du pool de connexions) et BUG-12 (requêtes SQL proportionnelles aux devis)."""

from __future__ import annotations

import asyncio
from typing import Annotated

import httpx
import pytest
from fastapi import Depends, FastAPI
from fastapi.testclient import TestClient
from sqlalchemy import Engine, create_engine, event, text
from sqlalchemy.orm import Session, sessionmaker

from app.db import session as db_session
from tests.factories import API
from tests.test_workflow import Actors, actors, ok, sent_quote, to_feasible  # noqa: F401

Db = Annotated[Session, Depends(db_session.get_db)]


def test_bug11_more_requests_than_connections(
    engine: Engine, monkeypatch: pytest.MonkeyPatch
) -> None:
    """120 requêtes pour 4 connexions : toutes aboutissent, aucune connexion n'est perdue."""
    small = create_engine(engine.url, pool_size=4, max_overflow=0, pool_timeout=5)
    monkeypatch.setattr(db_session, "POOL_SIZE", 4)
    monkeypatch.setattr(db_session, "get_sessionmaker", lambda: sessionmaker(small))
    api = FastAPI()

    def auth(db: Db) -> None:
        db.execute(text("SELECT 1"))

    @api.get("/", dependencies=[Depends(auth)])
    def read(db: Db) -> int:
        db.execute(text("SELECT pg_sleep(0.01)"))
        return 1

    async def run() -> list[int]:
        transport = httpx.ASGITransport(api, raise_app_exceptions=False)
        async with httpx.AsyncClient(transport=transport, base_url="http://qa") as http:
            return [
                r.status_code for r in await asyncio.gather(*(http.get("/") for _ in range(120)))
            ]

    assert asyncio.run(run()) == [200] * 120
    assert small.pool.checkedout() == 0  # type: ignore[attr-defined]
    small.dispose()


def test_bug12_quote_list_query_count_is_constant(
    client: TestClient,
    actors: Actors,  # noqa: F811
    engine: Engine,
    db: Session,
) -> None:
    def queries() -> int:
        db.expire_all()
        seen: list[str] = []

        def listener(_c: object, _cur: object, sql: str, *_: object) -> None:
            seen.append(sql)

        event.listen(engine, "before_cursor_execute", listener)
        body = ok(client.get(f"{API}/quotes", headers=actors.engineer))
        event.remove(engine, "before_cursor_execute", listener)
        assert all(len(q["lines"]) == 2 for q in body)
        return len(seen)

    sent_quote(client, actors, to_feasible(client, actors)["id"])
    one = queries()
    for _ in range(3):
        sent_quote(client, actors, to_feasible(client, actors)["id"])
    assert queries() <= one + 1
