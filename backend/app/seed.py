"""Seed idempotent : permissions, rôles système, matrice et politique de sécurité.

Usage : python -m app.seed
"""

from __future__ import annotations

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.policy.models import SecurityPolicy
from app.rbac.catalog import ACCOUNT_PERMISSIONS, PERMISSIONS, SYSTEM_ROLES
from app.rbac.models import Permission, Role


def seed(db: Session) -> None:
    existing = {p.code: p for p in db.scalars(select(Permission))}
    created: set[str] = set()
    for definition in PERMISSIONS:
        permission = existing.get(definition.code)
        if permission is None:
            permission = Permission(code=definition.code)
            db.add(permission)
            existing[definition.code] = permission
            created.add(definition.code)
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
            # Seules les permissions apparues avec une nouvelle version sont ajoutées par défaut.
            for code in sorted(created & set(role_def.permissions)):
                if existing[code] not in role.permissions:
                    role.permissions.append(existing[code])

    # Les rôles personnalisés reçoivent aussi les nouveaux droits sur son propre compte.
    for role in db.scalars(select(Role).where(Role.is_system.is_(False))):
        for code in sorted(created & ACCOUNT_PERMISSIONS):
            if existing[code] not in role.permissions:
                role.permissions.append(existing[code])

    if db.get(SecurityPolicy, 1) is None:
        db.add(SecurityPolicy(id=1))

    # Référentiels métier : complétés, jamais réécrits.
    from app.estimation.service import seed_references
    from app.legal.service import seed_documents
    from app.quotes.defaults import as_rows
    from app.quotes.models import Service

    seed_references(db)
    seed_documents(db)
    if db.scalar(select(Service.id).limit(1)) is None:
        db.add_all(Service(**row) for row in as_rows())
    db.commit()


def main() -> None:
    from app.db.session import get_sessionmaker

    with get_sessionmaker()() as db:
        seed(db)
    print(
        "Seed terminé : permissions, rôles système, politique de sécurité, "
        "référentiel d'estimation, catalogue des prestations et documents juridiques (brouillons) "
        "à jour."
    )


if __name__ == "__main__":
    main()
