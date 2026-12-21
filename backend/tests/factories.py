"""Fabriques et assistants de test (comptes, connexion, codes TOTP)."""

from __future__ import annotations

import re
from dataclasses import dataclass
from typing import Any

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.ai.schemas import V2DetailsIn
from app.ai.v2_catalog import DEFAULTS
from app.core import clock
from app.core.security import decrypt_secret, hash_password
from app.legal.models import LegalDocument, LegalDocumentVersion
from app.mfa import service as mfa
from app.mfa import totp
from app.mfa.models import UserMfa
from app.notifications.email import MemoryEmailSender
from app.users import repository as users
from app.users.models import User

PASSWORD = "Construire2026!"
API = "/api/v1"
AI_PARAMETERS = {
    "details": {k: DEFAULTS[k] for k in V2DetailsIn.model_fields},
    "materiau_mur_principal": "brique_cuite",
    "region": "Analamanga",
}


@dataclass
class Account:
    user: User
    password: str = PASSWORD
    mfa_secret: str | None = None
    recovery_codes: list[str] | None = None

    @property
    def email(self) -> str:
        return self.user.email


_counter = {"n": 0}


@pytest.fixture
def make_user(db: Session):  # type: ignore[no-untyped-def]
    def factory(
        role: str = "CLIENT",
        *,
        status: str = "active",
        email: str | None = None,
        password: str = PASSWORD,
        with_mfa: bool = False,
        verified: bool = False,
        first_name: str = "Rado",
        last_name: str = "Rakoto",
    ) -> Account:
        _counter["n"] += 1
        email = email or f"{role.lower()}{_counter['n']}@exemple.mg"
        user = users.create_user(
            db,
            email=email,
            password_hash=hash_password(password),
            first_name=first_name,
            last_name=last_name,
            role=users.role_by_code(db, role),
            status="active" if status == "deactivated" else status,
        )
        if status in ("active", "suspended"):
            user.email_verified_at = clock.utcnow()
        if status == "deactivated":
            user.status = "deactivated"
            user.deleted_at = clock.utcnow()
        if role == "ENGINEER" and verified and user.engineer_profile is not None:
            user.engineer_profile.verification_status = "verified"
            user.engineer_profile.verified_at = clock.utcnow()
        db.flush()
        account = Account(user=user, password=password)
        if with_mfa:
            setup = mfa.start_setup(db, user)
            account.recovery_codes = mfa.confirm_setup(
                db, user, totp.code_at(setup.secret, clock.utcnow())
            )
            account.mfa_secret = setup.secret
            # Le code d'activation a consommé le pas courant : on remet le compteur à zéro
            # pour que les tests puissent se connecter immédiatement.
            record = db.get(UserMfa, user.id)
            assert record is not None
            record.last_used_step = None
        db.commit()
        return account

    return factory


@pytest.fixture
def published_terms(db: Session) -> LegalDocumentVersion:
    """Publie la version 1.0 des CGU (laissée en brouillon par le seed)."""
    version = db.scalar(
        select(LegalDocumentVersion)
        .join(LegalDocument)
        .where(LegalDocument.code == "terms", LegalDocumentVersion.version == "1.0")
    )
    assert version is not None and version.status == "DRAFT"
    version.status = "PUBLISHED"
    version.effective_at = version.published_at = clock.utcnow()
    db.commit()
    return version


def current_code(account: Account) -> str:
    assert account.mfa_secret
    return totp.code_at(account.mfa_secret, clock.utcnow())


def secret_of(db: Session, user: User) -> str:
    record = db.get(UserMfa, user.id)
    assert record and record.secret_encrypted
    return decrypt_secret(record.secret_encrypted, b"iolty-mfa:" + user.id.bytes)


def login(client: TestClient, account: Account, *, code: str | None = None) -> dict[str, Any]:
    """Connexion complète (avec MFA si nécessaire) ; renvoie la réponse finale."""
    response = client.post(
        f"{API}/auth/login", json={"email": account.email, "password": account.password}
    )
    assert response.status_code == 200, response.text
    body = response.json()
    if body["status"] == "mfa_required":
        response = client.post(
            f"{API}/auth/mfa/verify",
            json={
                "challenge_token": body["challenge_token"],
                "code": code or current_code(account),
            },
        )
        assert response.status_code == 200, response.text
        body = response.json()
    assert body["status"] == "authenticated", body
    return body


def auth_headers(client: TestClient, account: Account) -> dict[str, str]:
    return {"Authorization": f"Bearer {login(client, account)['access_token']}"}


def csrf_headers(client: TestClient) -> dict[str, str]:
    token = client.cookies.get("iolty_csrf")
    assert token, "cookie CSRF absent"
    return {"X-CSRF-Token": token}


def token_from_outbox(outbox: MemoryEmailSender, path: str) -> str:
    for message in reversed(outbox.outbox):
        match = re.search(re.escape(path) + r"#token=([A-Za-z0-9_\-]+)", message.text)
        if match:
            return match.group(1)
    raise AssertionError(f"Aucun lien {path} dans les emails envoyés")


def next_visit(days: int = 1):
    """Premier rendez-vous ouvrable à partir d'un jour futur."""
    from datetime import timedelta

    from app.construction import visits

    day = clock.today() + timedelta(days=days)
    while not visits.slots(day):
        day += timedelta(days=1)
    return visits.slots(day)[0]
