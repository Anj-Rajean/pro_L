"""Commandes d'exploitation.

    python -m app.cli create-admin --email admin@exemple.mg --first-name Prénom --last-name Nom
    python -m app.cli purge
    python -m app.cli demo        # comptes de démonstration (hors production)

Aucun mot de passe n'est accepté en argument ni écrit dans le code : il est saisi au clavier.
"""

from __future__ import annotations

import argparse
import getpass
import secrets
import sys
from datetime import timedelta

from sqlalchemy import delete

from app.audit import service as audit
from app.audit.models import AuditLog
from app.auth.models import LoginAttempt, RateLimitEvent, UserSession
from app.core import clock
from app.core.config import get_settings
from app.core.security import hash_password
from app.core.validation import normalize_email, password_problems, validate_person_name
from app.db.session import get_sessionmaker
from app.mfa.models import MfaChallenge
from app.notifications.models import Notification
from app.policy.service import get_policy
from app.seed import seed
from app.users import repository as users


def create_admin(email: str, first_name: str, last_name: str) -> int:
    try:
        email = normalize_email(email)
        first_name = validate_person_name(first_name)
        last_name = validate_person_name(last_name)
    except ValueError as exc:
        print(f"Erreur : {exc}", file=sys.stderr)
        return 2
    with get_sessionmaker()() as db:
        seed(db)
        if users.by_email(db, email) is not None:
            print("Erreur : un compte existe déjà avec cette adresse.", file=sys.stderr)
            return 1
        min_length = get_policy(db).password_min_length
        password = getpass.getpass("Mot de passe : ")
        problems = password_problems(password, email=email, min_length=min_length)
        if problems:
            print("Mot de passe refusé : " + " ".join(problems), file=sys.stderr)
            return 2
        if getpass.getpass("Confirmation : ") != password:
            print("Erreur : les mots de passe ne correspondent pas.", file=sys.stderr)
            return 2
        user = users.create_user(
            db,
            email=email,
            password_hash=hash_password(password),
            first_name=first_name,
            last_name=last_name,
            role=users.role_by_code(db, "ADMIN"),
            status="active",
        )
        user.email_verified_at = clock.utcnow()
        audit.record(
            db, "admin.created_by_cli", actor_id=None, target_type="user", target_id=user.id
        )
        db.commit()
    print(
        f"Administrateur {email} créé. "
        "La double authentification sera exigée à la première connexion."
    )
    return 0


def purge() -> int:
    """Conservation : tentatives, sessions expirées et notifications 90 j ; audit 1 an."""
    now = clock.utcnow()
    cutoff = now - timedelta(days=90)
    with get_sessionmaker()() as db:
        attempts = db.execute(delete(LoginAttempt).where(LoginAttempt.created_at < cutoff)).rowcount  # type: ignore[attr-defined]
        events = db.execute(
            delete(RateLimitEvent).where(RateLimitEvent.created_at < now - timedelta(days=1))
        ).rowcount  # type: ignore[attr-defined]
        challenges = db.execute(
            delete(MfaChallenge).where(MfaChallenge.expires_at < now - timedelta(days=1))
        ).rowcount  # type: ignore[attr-defined]
        old_sessions = db.execute(
            delete(UserSession).where(UserSession.expires_at < cutoff)
        ).rowcount  # type: ignore[attr-defined]
        notifications = db.execute(
            delete(Notification).where(Notification.created_at < cutoff)
        ).rowcount  # type: ignore[attr-defined]
        audit_entries = db.execute(
            delete(AuditLog).where(AuditLog.created_at < now - timedelta(days=365))
        ).rowcount  # type: ignore[attr-defined]
        db.commit()
    print(
        f"Purge : {attempts} tentatives, {events} événements, "
        f"{challenges} challenges, {old_sessions} sessions, "
        f"{notifications} notifications, {audit_entries} entrées d'audit."
    )
    return 0


DEMO_ACCOUNTS = (
    ("client.demo@iolty.mg", "Voahangy", "Randria", "CLIENT"),
    ("ingenieur.demo@iolty.mg", "Faly", "Andrianina", "ENGINEER"),
)


def _random_password() -> str:
    """Mot de passe aléatoire conforme à la politique (jamais de valeur fixe)."""
    while True:
        candidate = f"{secrets.token_urlsafe(12)}-Aa7"
        if not password_problems(candidate):
            return candidate


def demo() -> int:
    """Crée un client et un ingénieur de démonstration, hors production uniquement.

    Les mots de passe sont aléatoires et affichés une seule fois ; une relance ne modifie rien.
    """
    if get_settings().is_production:
        print(
            "Refusé : les comptes de démonstration sont interdits en production.", file=sys.stderr
        )
        return 2
    with get_sessionmaker()() as db:
        seed(db)
        for email, first_name, last_name, role in DEMO_ACCOUNTS:
            if users.by_email(db, email) is not None:
                print(f"{email} existe déjà (inchangé).")
                continue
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
            user.terms_accepted_at = clock.utcnow()
            audit.record(
                db, "admin.created_by_cli", actor_id=None, target_type="user", target_id=user.id
            )
            print(f"{email} {password}")
        db.commit()
    print("Notez ces mots de passe : ils ne seront plus affichés.")
    return 0


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(prog="python -m app.cli")
    sub = parser.add_subparsers(dest="command", required=True)
    admin = sub.add_parser("create-admin", help="Créer un administrateur")
    admin.add_argument("--email", required=True)
    admin.add_argument("--first-name", required=True)
    admin.add_argument("--last-name", required=True)
    sub.add_parser("purge", help="Purger les données techniques anciennes")
    sub.add_parser("demo", help="Créer les comptes de démonstration (hors production)")
    args = parser.parse_args(argv)
    if args.command == "create-admin":
        return create_admin(args.email, args.first_name, args.last_name)
    if args.command == "demo":
        return demo()
    return purge()


if __name__ == "__main__":
    sys.exit(main())
