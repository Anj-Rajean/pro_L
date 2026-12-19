"""Accord concurrent et annulation d'une initialisation partielle (PostgreSQL réel)."""

from concurrent.futures import ThreadPoolExecutor
from datetime import timedelta
from threading import Barrier
from uuid import uuid4

import pytest
from fastapi import BackgroundTasks
from sqlalchemy import delete, select
from sqlalchemy.engine import Engine
from sqlalchemy.orm import Session

from app.audit.models import AuditLog
from app.auth.deps import AuthContext
from app.auth.models import UserSession
from app.construction.models import ConstructionRequest, TechnicalStudy
from app.core import clock
from app.core.request_meta import ClientInfo
from app.notifications.models import Notification
from app.notifications.service import Notifier
from app.projects import service as projects
from app.projects.models import Project, Stage
from app.quotes.models import Quote, QuoteLine
from app.quotes.schemas import QuoteResponseIn
from app.quotes.service import respond
from app.rbac.models import Role
from app.users.models import User
from tests.test_workflow import DEMAND


@pytest.fixture
def offer(engine: Engine):
    with Session(engine) as db:
        roles = {role.kind: role.id for role in db.scalars(select(Role).where(Role.is_system))}
        client, engineer = [
            User(
                email=f"{uuid4().hex}@test.mg",
                first_name=kind,
                last_name="Test",
                password_hash="inutilisé",
                status="active",
                role_id=roles[kind],
            )
            for kind in ("CLIENT", "ENGINEER")
        ]
        db.add_all([client, engineer])
        db.flush()
        req = ConstructionRequest(
            **DEMAND, client_id=client.id, engineer_id=engineer.id, status="devis"
        )
        db.add(req)
        db.flush()
        db.add(
            TechnicalStudy(
                request_id=req.id,
                engineer_id=engineer.id,
                status="validee",
                feasible=True,
                validated_at=clock.utcnow(),
            )
        )
        quote = Quote(
            request_id=req.id,
            engineer_id=engineer.id,
            version=1,
            status="envoye",
            sent_at=clock.utcnow(),
            valid_until=clock.today() + timedelta(days=30),
            total=100,
            tax_rate=0,
            lines=[
                QuoteLine(
                    position=1,
                    designation="Forfait",
                    unit="u",
                    quantity=1,
                    unit_price=100,
                    amount=100,
                )
            ],
        )
        db.add(quote)
        db.flush()
        cid, eid, rid, qid = client.id, engineer.id, req.id, quote.id
        db.commit()

    def accept(barrier: Barrier | None = None):
        with Session(engine, expire_on_commit=False, autoflush=False) as db:
            user = db.get(User, cid)
            auth = AuthContext(user=user, session=UserSession())
            if barrier:
                barrier.wait(timeout=10)
            return respond(
                db,
                auth,
                qid,
                QuoteResponseIn(decision="accepter"),
                ClientInfo(None, None, "", ""),
                Notifier(BackgroundTasks()),
            ).project_id

    try:
        yield accept, qid
    finally:
        with Session(engine) as db:
            db.execute(delete(Notification).where(Notification.user_id.in_((cid, eid))))
            db.execute(delete(AuditLog).where(AuditLog.target_id == qid))
            db.execute(delete(Project).where(Project.request_id == rid))
            db.execute(delete(ConstructionRequest).where(ConstructionRequest.id == rid))
            db.execute(delete(User).where(User.id.in_((cid, eid))))
            db.commit()


def test_concurrent_agreement(offer, engine: Engine):
    accept, qid = offer
    barrier = Barrier(2)
    with ThreadPoolExecutor(max_workers=2) as pool:
        first, second = pool.map(accept, [barrier, barrier])
    assert first == second and first
    with Session(engine) as db:
        assert db.scalars(select(Project.id).where(Project.quote_id == qid)).one() == first
        assert len(db.scalars(select(Stage).where(Stage.project_id == first)).all()) == 6
        assert (
            db.scalars(select(AuditLog.action).where(AuditLog.target_id == qid)).one()
            == "quote.accepter"
        )


def test_incomplete_project_rolls_back(offer, engine: Engine, monkeypatch: pytest.MonkeyPatch):
    accept, qid = offer

    def interrupted(db: Session, project: Project) -> None:
        db.add(Stage(project_id=project.id, name="Première étape", position=1))
        db.flush()
        raise RuntimeError("Initialisation interrompue")

    with monkeypatch.context() as mp:
        mp.setattr(projects, "initialize_stages", interrupted)
        with pytest.raises(RuntimeError, match="Initialisation interrompue"):
            accept()
    with Session(engine) as db:
        assert db.get(Quote, qid).status == "envoye"
        assert db.scalar(select(Project.id).where(Project.quote_id == qid)) is None
    pid = accept()
    with Session(engine) as db:
        assert len(db.scalars(select(Stage).where(Stage.project_id == pid)).all()) == 6
