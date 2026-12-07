"""Prépare la base jetable `iolty_parcours` : documents juridiques publiés et comptes de démonstration.

Réservé à la démonstration locale du parcours des CGU. La base principale n'est jamais touchée.
"""

from __future__ import annotations

import os
import re
import sys
from pathlib import Path

from fastapi import BackgroundTasks
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.cli import _random_password
from app.core import clock
from app.core.config import get_settings
from app.core.request_meta import ClientInfo
from app.core.security import hash_password
from app.db import models  # noqa: F401 - enregistre toutes les tables
from app.db.session import get_sessionmaker
from app.legal import service as legal
from app.legal.models import LegalDocument, LegalDocumentVersion
from app.legal.schemas import PublishIn, VersionIn
from app.notifications.service import Notifier
from app.seed import seed
from app.users import repository as users
from app.users.models import User

CLIENT = ClientInfo(ip="127.0.0.1", user_agent=None, device="Script", browser="Script")
ACCOUNTS = (
    ("admin.parcours@iolty.mg", "Lova", "Rakoto", "ADMIN"),
    ("client.parcours@iolty.mg", "Voahangy", "Randria", "CLIENT"),
)
NOTICE = "**Version de démonstration locale, sans valeur juridique.**\n\n"


def publish(db: Session, admin: User, code: str) -> None:
    document = db.scalar(select(LegalDocument).where(LegalDocument.code == code))
    assert document is not None
    draft = db.scalar(
        select(LegalDocumentVersion).where(LegalDocumentVersion.document_id == document.id)
    )
    assert draft is not None
    version_id, digest = draft.id, draft.content_hash
    if "À COMPLÉTER" in draft.content:
        # Les informations manquantes sont signalées, jamais inventées.
        content = re.sub(r"\[À COMPLÉTER[^\]]*\]", "[Information non renseignée]", draft.content)
        content = NOTICE + content.split("\n\n", 1)[1]
        created = legal.create_version(
            db, admin, document.id, VersionIn(version="1.1", content=content), CLIENT
        )
        version_id, digest = created.id, created.content_hash
    body = PublishIn(legal_review_confirmed=True, content_hash=digest)
    # Les tâches de fond ne sont pas exécutées : aucun email à la préparation.
    legal.publish(db, admin, version_id, body, CLIENT, Notifier(BackgroundTasks()))


def main() -> int:
    if get_settings().is_production or not get_settings().database_url.endswith("/iolty_parcours"):
        print("Refusé : réservé à la base locale iolty_parcours.", file=sys.stderr)
        return 2
    with get_sessionmaker()() as db:
        seed(db)
        if users.by_email(db, ACCOUNTS[0][0]) is not None:
            return 0
        lines = []
        for email, first_name, last_name, role in ACCOUNTS:
            password = _random_password()
            user = users.create_user(
                db,
                email=email,
                password_hash=hash_password(password),
                first_name=first_name,
                last_name=last_name,
                role=users.role_by_code(db, role),
                status="active",
            )
            user.email_verified_at = clock.utcnow()
            lines.append(f"{role:7} {email}  {password}")
        db.commit()
        admin = users.by_email(db, ACCOUNTS[0][0])
        assert admin is not None
        for code in ("terms", "privacy", "notice", "licenses"):
            publish(db, admin, code)
    target = Path(os.environ["PARCOURS_ACCOUNTS"])
    target.touch(mode=0o600)
    target.write_text("\n".join(lines) + "\n")
    return 0


if __name__ == "__main__":
    sys.exit(main())
