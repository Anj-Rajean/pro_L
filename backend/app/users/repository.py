"""Accès aux utilisateurs."""

from __future__ import annotations

import uuid

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.rbac.models import Role
from app.users.models import ClientProfile, EngineerProfile, NotificationPreference, User


def by_email(db: Session, email: str, *, lock: bool = False) -> User | None:
    stmt = select(User).where(User.email == email)
    if lock:
        stmt = stmt.with_for_update(of=User)
    return db.scalar(stmt)


def by_id(db: Session, user_id: uuid.UUID, *, lock: bool = False) -> User | None:
    if lock:
        return db.scalar(select(User).where(User.id == user_id).with_for_update(of=User))
    return db.get(User, user_id)


def role_by_code(db: Session, code: str) -> Role:
    role = db.scalar(select(Role).where(Role.code == code))
    if role is None:  # pragma: no cover - le seed garantit les rôles système
        raise RuntimeError(f"Rôle {code} absent : exécutez `make seed`.")
    return role


def ensure_profiles(user: User) -> None:
    """Crée le profil métier correspondant au rôle et les préférences par défaut."""
    if user.notification_preferences is None:
        user.notification_preferences = NotificationPreference(
            demand_updates=True, quote_updates=True, project_updates=True, product_news=False
        )
    if user.role.kind == "CLIENT" and user.client_profile is None:
        user.client_profile = ClientProfile()
    if user.role.kind == "ENGINEER" and user.engineer_profile is None:
        user.engineer_profile = EngineerProfile(years_experience=0, availability="available")


def create_user(
    db: Session,
    *,
    email: str,
    password_hash: str,
    first_name: str,
    last_name: str,
    role: Role,
    status: str,
    phone: str | None = None,
) -> User:
    user = User(
        email=email,
        password_hash=password_hash,
        first_name=first_name,
        last_name=last_name,
        phone=phone,
        role=role,
        role_id=role.id,
        status=status,
    )
    db.add(user)
    ensure_profiles(user)
    db.flush()
    return user
