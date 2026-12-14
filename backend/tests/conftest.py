"""Infrastructure de test : PostgreSQL réel (base dédiée), transaction annulée après chaque test."""

from __future__ import annotations

import base64
import os
import secrets
from collections.abc import Iterator
from pathlib import Path

import pytest


def _read_env_file() -> dict[str, str]:
    path = Path(__file__).resolve().parents[1] / ".env"
    values: dict[str, str] = {}
    if path.exists():
        for line in path.read_text().splitlines():
            if "=" in line and not line.lstrip().startswith("#"):
                key, _, value = line.partition("=")
                values[key.strip()] = value.strip()
    return values


_file_env = _read_env_file()
TEST_DATABASE_URL = os.environ.get("TEST_DATABASE_URL") or _file_env.get("TEST_DATABASE_URL")
if not TEST_DATABASE_URL:
    raise RuntimeError("TEST_DATABASE_URL est requis (PostgreSQL dédié aux tests, jamais SQLite).")
if TEST_DATABASE_URL.rsplit("/", 1)[-1] == _file_env.get("DATABASE_URL", "").rsplit("/", 1)[-1]:
    raise RuntimeError(
        "TEST_DATABASE_URL doit désigner une base distincte de la base de développement."
    )

os.environ.update(
    {
        "ENVIRONMENT": "test",
        "DATABASE_URL": TEST_DATABASE_URL,
        "JWT_SECRET": secrets.token_urlsafe(48),
        "MFA_ENCRYPTION_KEY": base64.urlsafe_b64encode(os.urandom(32)).decode(),
        "EMAIL_BACKEND": "memory",
        "COOKIE_SECURE": "false",
        "CORS_ORIGINS": "[]",
        "TRUSTED_PROXIES": "[]",
        "FRONTEND_URL": "http://localhost:5173",
        "RATE_LIMIT_ENABLED": "true",
    }
)

from fastapi.testclient import TestClient  # noqa: E402
from sqlalchemy import create_engine, text  # noqa: E402
from sqlalchemy.engine import Engine  # noqa: E402
from sqlalchemy.orm import Session  # noqa: E402

from app.core import clock  # noqa: E402
from app.db.session import get_db  # noqa: E402
from app.main import create_app  # noqa: E402
from app.notifications.email import MemoryEmailSender, get_email_sender  # noqa: E402
from app.seed import seed  # noqa: E402


def migrate(engine: Engine) -> None:
    from alembic.config import Config

    from alembic import command

    with engine.begin() as connection:
        connection.execute(text("DROP SCHEMA public CASCADE; CREATE SCHEMA public;"))
    cfg = Config(str(Path(__file__).resolve().parents[1] / "alembic.ini"))
    cfg.set_main_option("script_location", str(Path(__file__).resolve().parents[1] / "alembic"))
    with engine.begin() as connection:
        cfg.attributes["connection"] = connection
        command.upgrade(cfg, "head")


@pytest.fixture(scope="session")
def engine() -> Iterator[Engine]:
    engine = create_engine(TEST_DATABASE_URL)
    migrate(engine)
    with Session(engine) as db:
        seed(db)
        # Explicit test setting; development starts without an assumed tax rate.
        from decimal import Decimal

        from app.quotes.models import QuoteSettings

        db.get(QuoteSettings, 1).default_tax_rate = Decimal("0")
        db.commit()
    yield engine
    engine.dispose()


@pytest.fixture
def db(engine: Engine) -> Iterator[Session]:
    connection = engine.connect()
    transaction = connection.begin()
    session = Session(
        bind=connection,
        join_transaction_mode="create_savepoint",
        expire_on_commit=False,
        autoflush=False,
    )
    try:
        yield session
    finally:
        session.close()
        transaction.rollback()
        connection.close()


@pytest.fixture
def app(db: Session, tmp_path: Path, monkeypatch: pytest.MonkeyPatch):  # type: ignore[no-untyped-def]
    from app.core.config import get_settings

    monkeypatch.setattr(get_settings(), "upload_dir", str(tmp_path))
    application = create_app()
    application.dependency_overrides[get_db] = lambda: db
    return application


@pytest.fixture
def client(app) -> Iterator[TestClient]:  # type: ignore[no-untyped-def]
    with TestClient(app, base_url="http://testserver") as test_client:
        yield test_client


@pytest.fixture
def outbox() -> Iterator[MemoryEmailSender]:
    sender = get_email_sender()
    assert isinstance(sender, MemoryEmailSender)
    sender.outbox.clear()
    yield sender
    sender.outbox.clear()


@pytest.fixture(autouse=True)
def _reset_clock() -> Iterator[None]:
    clock.reset()
    yield
    clock.reset()


pytest_plugins = ["tests.factories"]
