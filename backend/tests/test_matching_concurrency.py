"""Concurrence réelle : deux connexions PostgreSQL confirment simultanément."""

from concurrent.futures import ThreadPoolExecutor
from datetime import timedelta
from threading import Barrier
from uuid import uuid4

from sqlalchemy import delete, select
from sqlalchemy.engine import Engine
from sqlalchemy.orm import Session

from app.auth.deps import AuthContext
from app.auth.models import UserSession
from app.construction.matching import decide
from app.construction.models import ConstructionRequest, RequestAssignment
from app.core import clock
from app.core.errors import AppError
from app.notifications.models import Notification
from app.rbac.models import Role
from app.users.models import EngineerProfile, User
from tests.test_workflow import DEMAND


def test_concurrent_confirmations_respect_engineer_capacity(engine: Engine) -> None:
    """Deux demandes indépendantes ne peuvent pas dépasser une capacité de un."""
    with Session(engine) as db:
        roles = {role.kind: role.id for role in db.scalars(select(Role).where(Role.is_system))}
        client = User(
            email=f"client-{uuid4().hex}@test.mg",
            first_name="Client",
            last_name="Test",
            password_hash="inutilisé",
            status="active",
            role_id=roles["CLIENT"],
        )
        engineer = User(
            email=f"engineer-{uuid4().hex}@test.mg",
            first_name="Ingénieur",
            last_name="Test",
            password_hash="inutilisé",
            status="active",
            role_id=roles["ENGINEER"],
        )
        engineer.engineer_profile = EngineerProfile(capacity=1, verification_status="verified")
        db.add_all([client, engineer])
        db.flush()
        requests = [
            ConstructionRequest(client_id=client.id, **{**DEMAND, "title": f"Maison {i}"})
            for i in range(2)
        ]
        db.add_all(requests)
        db.flush()
        proposals = [
            RequestAssignment(
                request_id=req.id,
                engineer_id=engineer.id,
                proposed_by=client.id,
                status="pending",
                expires_at=clock.utcnow() + timedelta(days=1),
            )
            for req in requests
        ]
        db.add_all(proposals)
        db.commit()
        engineer_id, client_id = engineer.id, client.id
        proposal_ids, request_ids = [row.id for row in proposals], [req.id for req in requests]
    barrier = Barrier(2)

    def confirm(index: int) -> str:
        with Session(engine) as db:
            user = db.get(User, engineer_id)
            assert user is not None
            auth = AuthContext(user=user, session=UserSession())
            barrier.wait(timeout=10)
            try:
                return decide(db, auth, proposal_ids[index], "accept").status
            except AppError as error:
                db.rollback()
                return error.code

    try:
        with ThreadPoolExecutor(max_workers=2) as pool:
            results = list(pool.map(confirm, range(2)))
        assert sorted(results) == ["accepted", "engineer_unavailable"]
        with Session(engine) as db:
            rows = list(
                db.scalars(
                    select(ConstructionRequest).where(ConstructionRequest.id.in_(request_ids))
                )
            )
            assert sum(req.engineer_id == engineer_id for req in rows) == 1
    finally:
        # Ce test possède ses données committées ; il les efface sans toucher aux fixtures voisines.
        with Session(engine) as db:
            db.execute(
                delete(Notification).where(Notification.user_id.in_((client_id, engineer_id)))
            )
            db.execute(delete(ConstructionRequest).where(ConstructionRequest.id.in_(request_ids)))
            db.execute(delete(User).where(User.id.in_((client_id, engineer_id))))
            db.commit()
