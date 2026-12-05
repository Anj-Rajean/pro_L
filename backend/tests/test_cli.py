"""Commandes d'exploitation : création d'administrateur (sans mot de passe par défaut) et purge."""

from __future__ import annotations

from collections.abc import Iterator
from contextlib import contextmanager
from datetime import timedelta

import pytest
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app import cli
from app.audit.models import AuditLog
from app.auth.models import LoginAttempt, RateLimitEvent
from app.core import clock
from app.core.security import verify_password
from app.users import repository as users

STRONG = "Toiture-Solide-2026"


@pytest.fixture
def cli_db(db: Session, monkeypatch: pytest.MonkeyPatch) -> Session:
    """La commande utilise la session de test (annulée en fin de test)."""

    @contextmanager
    def session() -> Iterator[Session]:
        yield db

    monkeypatch.setattr(cli, "get_sessionmaker", lambda: session)
    return db


def typed(monkeypatch: pytest.MonkeyPatch, *answers: str) -> None:
    replies = iter(answers)
    monkeypatch.setattr(cli.getpass, "getpass", lambda prompt="": next(replies))


def test_create_admin(cli_db: Session, monkeypatch: pytest.MonkeyPatch, capsys) -> None:
    typed(monkeypatch, STRONG, STRONG)
    code = cli.main(
        [
            "create-admin",
            "--email",
            " Hery@IOLTY.mg ",
            "--first-name",
            "Hery",
            "--last-name",
            "Rakoto",
        ]
    )
    assert code == 0
    user = users.by_email(cli_db, "hery@iolty.mg")
    assert user is not None and user.role.code == "ADMIN" and user.status == "active"
    assert user.email_verified_at is not None
    assert verify_password(user.password_hash, STRONG)
    out = capsys.readouterr().out
    # Le mot de passe n'est jamais affiché ni journalisé.
    assert "hery@iolty.mg" in out and STRONG not in out
    log = cli_db.scalar(select(AuditLog).where(AuditLog.action == "admin.created_by_cli"))
    assert log is not None and STRONG not in str(log.details)


@pytest.mark.parametrize(
    ("answers", "message"),
    [
        (("court",), "Mot de passe refusé"),
        ((STRONG, "Autre-Chose-2026"), "ne correspondent pas"),
    ],
)
def test_create_admin_rejects_bad_passwords(cli_db, monkeypatch, capsys, answers, message) -> None:
    typed(monkeypatch, *answers)
    assert cli.create_admin("refus@iolty.mg", "Ny", "Aina") == 2
    assert message in capsys.readouterr().err
    assert users.by_email(cli_db, "refus@iolty.mg") is None


def test_create_admin_rejects_invalid_identity_and_duplicates(
    cli_db, make_user, monkeypatch, capsys
) -> None:
    assert cli.create_admin("pas-un-email", "Ny", "Aina") == 2
    assert cli.create_admin("ok@iolty.mg", "<script>", "Aina") == 2
    existing = make_user(email="pris@iolty.mg")
    typed(monkeypatch)  # aucune saisie ne doit être demandée
    assert cli.create_admin(existing.email, "Ny", "Aina") == 1
    assert "existe déjà" in capsys.readouterr().err


def test_purge_applies_retention(cli_db: Session, capsys) -> None:
    old = clock.utcnow() - timedelta(days=91)
    cli_db.add_all(
        [
            LoginAttempt(
                email="ancien@iolty.mg", success=False, reason="bad_password", created_at=old
            ),
            LoginAttempt(
                email="recent@iolty.mg", success=True, reason="success", created_at=clock.utcnow()
            ),
            RateLimitEvent(key="login:ancien", created_at=old),
            AuditLog(
                action="test.ancien", details={}, created_at=clock.utcnow() - timedelta(days=366)
            ),
            AuditLog(
                action="test.recent", details={}, created_at=clock.utcnow() - timedelta(days=300)
            ),
        ]
    )
    cli_db.flush()
    assert cli.main(["purge"]) == 0
    remaining = {e for (e,) in cli_db.execute(select(LoginAttempt.email))}
    assert "ancien@iolty.mg" not in remaining and "recent@iolty.mg" in remaining
    count = cli_db.scalar(
        select(func.count()).select_from(RateLimitEvent).where(RateLimitEvent.key == "login:ancien")
    )
    assert count == 0
    # Journal d'audit conservé un an.
    actions = {
        a for (a,) in cli_db.execute(select(AuditLog.action).where(AuditLog.action.like("test.%")))
    }
    assert actions == {"test.recent"}
    assert capsys.readouterr().out.startswith("Purge :")


def test_demo_accounts_random_and_idempotent(cli_db: Session, capsys) -> None:
    assert cli.main(["demo"]) == 0
    first = capsys.readouterr().out
    client = users.by_email(cli_db, "client.demo@iolty.mg")
    engineer = users.by_email(cli_db, "ingenieur.demo@iolty.mg")
    assert client is not None and client.role.code == "CLIENT" and client.status == "active"
    assert engineer is not None and engineer.role.code == "ENGINEER"
    assert engineer.engineer_profile is not None
    # Mot de passe aléatoire, affiché une seule fois, conforme à la politique.
    password = first.split("client.demo@iolty.mg", 1)[1].split()[0]
    assert verify_password(client.password_hash, password)
    # Relancer ne recrée ni ne réinitialise rien.
    assert cli.main(["demo"]) == 0
    assert "existe déjà" in capsys.readouterr().out
    assert verify_password(client.password_hash, password)


def test_demo_accounts_refused_in_production(cli_db: Session, monkeypatch, capsys) -> None:
    from app.core.config import get_settings

    monkeypatch.setattr(get_settings(), "environment", "production")
    assert cli.main(["demo"]) == 2
    assert "production" in capsys.readouterr().err
    assert users.by_email(cli_db, "client.demo@iolty.mg") is None
