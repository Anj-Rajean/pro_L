"""Seed idempotent : permissions, rôles système, matrice et politique de sécurité.

Usage : python -m app.seed
"""

from __future__ import annotations

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.policy.models import SecurityPolicy
from app.rbac.catalog import PERMISSIONS, SYSTEM_ROLES
from app.rbac.models import Permission, Role


def seed(db: Session) -> None:
    existing = {p.code: p for p in db.scalars(select(Permission))}
    for definition in PERMISSIONS:
        permission = existing.get(definition.code)
        if permission is None:
            permission = Permission(code=definition.code)
            db.add(permission)
            existing[definition.code] = permission
        permission.category = definition.category
        permission.description = definition.description
    db.flush()

    for role_def in SYSTEM_ROLES:
        role = db.scalar(select(Role).where(Role.code == role_def.code))
        if role is None:
            # Création initiale : on applique la matrice par défaut.
            role = Role(
                code=role_def.code,
                name=role_def.name,
                kind=role_def.kind,
                description=role_def.description,
                is_system=True,
                mfa_required=role_def.mfa_required,
            )
            role.permissions = [existing[c] for c in role_def.permissions]
            db.add(role)
        else:
            # Rôle existant : on ne réécrit pas les choix de l'administrateur (matrice, MFA).
            role.is_system = True
            role.kind = role_def.kind

    if db.get(SecurityPolicy, 1) is None:
        db.add(SecurityPolicy(id=1))
    db.commit()


def main() -> None:
    from app.db.session import get_sessionmaker

    with get_sessionmaker()() as db:
        seed(db)
    print("Seed terminé : permissions, rôles système et politique de sécurité à jour.")


if __name__ == "__main__":
    main()
