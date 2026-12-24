"""Contraintes PostgreSQL, migrations Alembic et transactions concurrentes."""

from __future__ import annotations

import threading
import uuid
from pathlib import Path

import pytest
from sqlalchemy import create_engine, inspect, text
from sqlalchemy.engine import Engine, make_url
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.core.request_meta import ClientInfo
from tests.conftest import TEST_DATABASE_URL


def _role_id(db: Session, code: str) -> uuid.UUID:
    return db.scalar(text("SELECT id FROM roles WHERE code = :c"), {"c": code})


def _insert_user(db: Session, **overrides: object) -> None:
    values = {
        "id": uuid.uuid4(),
        "email": f"{uuid.uuid4().hex[:8]}@exemple.mg",
        "password_hash": "h",
        "first_name": "A",
        "last_name": "B",
        "role_id": _role_id(db, "CLIENT"),
        "status": "active",
        "phone": None,
        "deleted_at": None,
    }
    values.update(overrides)
    db.execute(
        text(
            "INSERT INTO utilisateurs (id, courriel, empreinte_mot_de_passe, prenom, nom, id_role, statut, telephone, date_suppression) "
            "VALUES (:id, :email, :password_hash, :first_name, :last_name, :role_id, :status, :phone, :deleted_at)"
        ),
        values,
    )


@pytest.mark.parametrize(
    "overrides",
    [
        {"email": "MAJUSCULE@exemple.mg"},
        {"email": " espace@exemple.mg"},
        {"status": "superadmin"},
        {"phone": "0341234567"},
        {"first_name": ""},
        {"status": "deactivated"},  # deleted_at obligatoire
    ],
)
def test_user_check_constraints(db: Session, overrides: dict[str, object]) -> None:
    with pytest.raises(IntegrityError), db.begin_nested():
        _insert_user(db, **overrides)


def test_email_unique(db: Session) -> None:
    _insert_user(db, email="unique@exemple.mg")
    with pytest.raises(IntegrityError), db.begin_nested():
        _insert_user(db, email="unique@exemple.mg")


def test_role_cannot_be_deleted_while_used(db: Session) -> None:
    _insert_user(db)
    with pytest.raises(IntegrityError), db.begin_nested():
        db.execute(text("DELETE FROM roles WHERE code = 'CLIENT'"))


def test_one_open_invitation_per_email(db: Session) -> None:
    role = _role_id(db, "ENGINEER")
    sql = text(
        "INSERT INTO invitations_utilisateurs (id, courriel, prenom, nom, id_role, empreinte_jeton, date_expiration) "
        "VALUES (:id, 'inv@exemple.mg', 'A', 'B', :role, :hash, now() + interval '1 day')"
    )
    db.execute(sql, {"id": uuid.uuid4(), "role": role, "hash": uuid.uuid4().hex})
    with pytest.raises(IntegrityError), db.begin_nested():
        db.execute(sql, {"id": uuid.uuid4(), "role": role, "hash": uuid.uuid4().hex})


def test_engineer_profile_constraints(db: Session) -> None:
    user_id = uuid.uuid4()
    _insert_user(db, id=user_id)
    with pytest.raises(IntegrityError):
        with db.begin_nested():
            db.execute(
                text(
                    "INSERT INTO profils_ingenieurs (id_utilisateur, annees_experience, disponibilite) VALUES (:u, 99, 'available')"
                ),
                {"u": user_id},
            )
    with pytest.raises(IntegrityError):
        with db.begin_nested():
            db.execute(
                text(
                    "INSERT INTO profils_ingenieurs (id_utilisateur, annees_experience, disponibilite) VALUES (:u, 3, 'vacances')"
                ),
                {"u": user_id},
            )


def test_security_policy_singleton(db: Session) -> None:
    with pytest.raises(IntegrityError), db.begin_nested():
        db.execute(text("INSERT INTO politique_securite (id) VALUES (2)"))


def test_alembic_upgrade_downgrade_roundtrip() -> None:
    """Applique la migration sur une base vierge, la redescend, la remonte, et compare au modèle."""
    from alembic.autogenerate import compare_metadata
    from alembic.config import Config
    from alembic.migration import MigrationContext

    from alembic import command
    from app.db.models import Base

    admin = create_engine(TEST_DATABASE_URL, isolation_level="AUTOCOMMIT")
    name = f"iolty_migr_{uuid.uuid4().hex[:8]}"
    with admin.connect() as conn:
        conn.execute(text(f'CREATE DATABASE "{name}"'))
    url = make_url(TEST_DATABASE_URL).set(database=name).render_as_string(hide_password=False)
    engine = create_engine(url)
    try:
        root = Path(__file__).resolve().parents[1]
        cfg = Config(str(root / "alembic.ini"))
        cfg.set_main_option("script_location", str(root / "alembic"))
        cfg.attributes["database_url"] = url
        command.upgrade(cfg, "e101abcd0008")
        document_id = uuid.uuid4()
        with engine.begin() as conn:
            conn.execute(
                text(
                    "INSERT INTO legal_documents (id, code, title, document_type) "
                    "VALUES (:id, 'TEST_FR', 'Essai', 'LEGAL_NOTICE')"
                ),
                {"id": document_id},
            )
        command.upgrade(cfg, "head")
        tables = inspect(engine).get_table_names()
        assert "utilisateurs" in tables and "users" not in tables
        with engine.connect() as conn:
            assert (
                conn.scalar(
                    text("SELECT titre FROM documents_juridiques WHERE id = :id"),
                    {"id": document_id},
                )
                == "Essai"
            )
        command.downgrade(cfg, "e101abcd0008")
        with engine.connect() as conn:
            assert (
                conn.scalar(
                    text("SELECT title FROM legal_documents WHERE id = :id"),
                    {"id": document_id},
                )
                == "Essai"
            )
        command.downgrade(cfg, "base")
        assert set(inspect(engine).get_table_names()) <= {"alembic_version"}
        command.upgrade(cfg, "head")
        with engine.connect() as conn:
            diff = compare_metadata(MigrationContext.configure(conn), Base.metadata)
        assert diff == []
    finally:
        engine.dispose()
        with admin.connect() as conn:
            conn.execute(text(f'DROP DATABASE IF EXISTS "{name}" WITH (FORCE)'))
        admin.dispose()


# --- Concurrence : transactions réelles, nettoyées à la fin -----------------------------------


@pytest.fixture
def committed(engine: Engine):  # type: ignore[no-untyped-def]
    created: list[str] = []
    yield created
    with engine.begin() as conn:
        for email in created:
            conn.execute(text("DELETE FROM utilisateurs WHERE courriel = :e"), {"e": email})
        conn.execute(text("DELETE FROM evenements_limitation_debit"))


def test_concurrent_refresh_only_one_wins(engine: Engine, committed: list[str]) -> None:
    """Deux renouvellements simultanés du même jeton : un seul réussit, l'autre révoque la session."""
    from app.auth import sessions
    from app.core.errors import AppError
    from app.core.security import hash_password
    from app.users import repository as users

    email = f"concurrent-{uuid.uuid4().hex[:6]}@exemple.mg"
    committed.append(email)
    client = ClientInfo(ip="127.0.0.1", user_agent="pytest", device="test", browser="test")
    with Session(engine, expire_on_commit=False) as db:
        user = users.create_user(
            db,
            email=email,
            password_hash=hash_password("x"),
            first_name="A",
            last_name="B",
            role=users.role_by_code(db, "CLIENT"),
            status="active",
        )
        issued = sessions.open_session(db, user, client)
        db.commit()

    results: list[str] = []
    barrier = threading.Barrier(2)

    def worker() -> None:
        with Session(engine, expire_on_commit=False) as db:
            barrier.wait()
            try:
                sessions.rotate(db, issued.refresh_token, client)
                results.append("ok")
            except AppError as exc:
                results.append(exc.code)

    threads = [threading.Thread(target=worker) for _ in range(2)]
    for t in threads:
        t.start()
    for t in threads:
        t.join()
    assert sorted(results) == ["ok", "session_revoked"]


def test_concurrent_registration_same_email(engine: Engine, committed: list[str]) -> None:
    from fastapi import BackgroundTasks

    from app.auth import service
    from app.notifications.service import Notifier

    email = f"double-{uuid.uuid4().hex[:6]}@exemple.mg"
    committed.append(email)
    barrier = threading.Barrier(3)
    errors: list[BaseException] = []

    def worker(i: int) -> None:
        with Session(engine, expire_on_commit=False) as db:
            barrier.wait()
            try:
                service.register(
                    db,
                    email=email,
                    password="Maison-Solide-2026",
                    first_name="A",
                    last_name="B",
                    phone=None,
                    accept_terms=True,
                    terms_version_id=None,
                    client=ClientInfo(ip=f"10.9.9.{i}", user_agent=None, device="t", browser="t"),
                    notifier=Notifier(BackgroundTasks()),
                )
            except BaseException as exc:
                errors.append(exc)

    threads = [threading.Thread(target=worker, args=(i,)) for i in range(3)]
    for t in threads:
        t.start()
    for t in threads:
        t.join()
    assert errors == []
    with engine.connect() as conn:
        assert (
            conn.execute(
                text("SELECT count(*) FROM utilisateurs WHERE courriel = :e"), {"e": email}
            ).scalar()
            == 1
        )
