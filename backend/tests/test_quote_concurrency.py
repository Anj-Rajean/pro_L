"""RG07 et RG10 : deux acceptations concurrentes, un seul devis et un seul projet."""

from collections.abc import Iterator
from concurrent.futures import ThreadPoolExecutor
from threading import Barrier
from uuid import UUID, uuid4

import pytest
from fastapi import BackgroundTasks
from psycopg.errors import UniqueViolation
from sqlalchemy import Engine, delete, select, text, update
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.audit.models import AuditLog
from app.auth.deps import AuthContext
from app.auth.models import UserSession
from app.construction.models import ConstructionRequest, RequestEvent
from app.core import clock
from app.core.errors import AppError
from app.core.request_meta import ClientInfo
from app.notifications.service import Notifier
from app.projects.models import Project
from app.quotes.models import Quote
from app.quotes.schemas import QuoteResponseIn
from app.quotes.service import respond
from app.users import repository as users
from app.users.models import User
from tests.test_workflow import DEMAND

pytestmark = pytest.mark.integration


@pytest.fixture
def sent_versions(engine: Engine) -> Iterator[tuple[UUID, UUID, list[UUID]]]:
    """Les deux transactions doivent voir les mêmes lignes déjà validées en base."""
    with Session(engine, expire_on_commit=False) as db:
        client, engineer = [
            users.create_user(
                db,
                email=f"{uuid4().hex}@exemple.mg",
                password_hash="!",
                first_name="Rado",
                last_name="Rakoto",
                role=users.role_by_code(db, role),
                status="active",
            )
            for role in ("CLIENT", "ENGINEER")
        ]
        request = ConstructionRequest(
            **DEMAND, status="devis", client_id=client.id, engineer_id=engineer.id
        )
        db.add(request)
        db.flush()
        # Cas limite volontaire : le parcours normal remplace la version précédente.
        quotes = [
            Quote(
                request_id=request.id,
                engineer_id=engineer.id,
                version=version,
                total=100_000_000 * version,
                status="envoye",
                sent_at=clock.utcnow(),
            )
            for version in (1, 2)
        ]
        db.add_all(quotes)
        db.commit()

    try:
        yield request.id, client.id, [quote.id for quote in quotes]
    finally:
        # Les commits de ces tests ne sont pas couverts par le rollback habituel.
        with engine.begin() as conn:
            conn.execute(delete(AuditLog).where(AuditLog.actor_id == client.id))
            conn.execute(delete(Project).where(Project.request_id == request.id))
            conn.execute(delete(ConstructionRequest).where(ConstructionRequest.id == request.id))
            conn.execute(delete(User).where(User.id.in_([client.id, engineer.id])))


def test_concurrent_acceptance_creates_one_project(
    engine: Engine, sent_versions: tuple[UUID, UUID, list[UUID]]
) -> None:
    request_id, client_id, quote_ids = sent_versions
    ready = Barrier(2, timeout=10)

    def accept(quote_id: UUID) -> int:
        with Session(engine, expire_on_commit=False, autoflush=False) as db:
            db.execute(text("SET LOCAL lock_timeout = '10s'"))
            client = db.get(User, client_id)
            assert client is not None
            ready.wait()
            try:
                result = respond(
                    db,
                    AuthContext(client, UserSession(user_id=client_id)),
                    quote_id,
                    QuoteResponseIn(decision="accepter"),
                    ClientInfo(ip=None, user_agent="pytest", device="test", browser="test"),
                    Notifier(BackgroundTasks()),
                )
            except AppError as error:
                assert error.code in {"already_answered", "already_accepted"}
                return error.status_code
            assert result.status == "accepte" and result.project_id is not None
            return 200

    with ThreadPoolExecutor(max_workers=2) as workers:
        assert sorted(workers.map(accept, quote_ids)) == [200, 409]

    with Session(engine) as db:
        winner = db.scalars(
            select(Quote).where(Quote.request_id == request_id, Quote.status == "accepte")
        ).one()
        project = db.scalars(select(Project).where(Project.request_id == request_id)).one()
        assert (project.quote_id, project.budget) == (winner.id, winner.total)
        assert db.scalars(
            select(RequestEvent.to_status).where(RequestEvent.request_id == request_id)
        ).all() == ["acceptee"]


def test_partial_index_protects_direct_writes(
    engine: Engine, sent_versions: tuple[UUID, UUID, list[UUID]]
) -> None:
    """La garantie doit tenir même si l'écriture ne passe pas par le service."""
    _, _, (first, second) = sent_versions
    with Session(engine) as db:
        db.execute(update(Quote).where(Quote.id == first).values(status="accepte"))
        with pytest.raises(IntegrityError) as error:
            db.execute(update(Quote).where(Quote.id == second).values(status="accepte"))
        assert isinstance(error.value.orig, UniqueViolation)
        assert error.value.orig.diag.constraint_name == "uq_quotes_one_accepted"
