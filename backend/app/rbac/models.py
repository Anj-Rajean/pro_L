"""Rôles et permissions (RBAC) — cf. boky.docx, module « Gestion des utilisateurs et des accès »."""

from __future__ import annotations

from sqlalchemy import Boolean, CheckConstraint, Column, ForeignKey, String, Table, Text, text
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.db.base import Base, Timestamps, UUIDPrimaryKey

ROLE_KINDS = ("CLIENT", "ENGINEER", "ADMIN")

role_permissions = Table(
    "permissions_roles",
    Base.metadata,
    Column("id_role", ForeignKey("roles.id", ondelete="CASCADE"), primary_key=True),
    Column("id_permission", ForeignKey("permissions.id", ondelete="CASCADE"), primary_key=True),
)


class Permission(UUIDPrimaryKey, Base):
    __tablename__ = "permissions"
    __table_args__ = (CheckConstraint(r"code ~ '^[a-z_]+(\.[a-z_]+){1,2}$'", name="code_format"),)

    code: Mapped[str] = mapped_column(String(64), unique=True, nullable=False)
    category: Mapped[str] = mapped_column("categorie", String(40), nullable=False)
    description: Mapped[str] = mapped_column(String(255), nullable=False)


class Role(UUIDPrimaryKey, Timestamps, Base):
    __tablename__ = "roles"
    __table_args__ = (
        CheckConstraint(r"code ~ '^[A-Z][A-Z0-9_]{1,39}$'", name="code_format"),
        CheckConstraint("type IN ('CLIENT', 'ENGINEER', 'ADMIN')", name="kind_valid"),
    )

    code: Mapped[str] = mapped_column(String(40), unique=True, nullable=False)
    name: Mapped[str] = mapped_column("nom", String(80), unique=True, nullable=False)
    description: Mapped[str] = mapped_column(Text, nullable=False, server_default="")
    # Famille fonctionnelle : détermine le profil métier et l'espace de redirection.
    kind: Mapped[str] = mapped_column("type", String(16), nullable=False)
    is_system: Mapped[bool] = mapped_column(
        "est_systeme", Boolean, nullable=False, server_default=text("false")
    )
    # Politique MFA configurable par rôle.
    mfa_required: Mapped[bool] = mapped_column(
        "mfa_obligatoire", Boolean, nullable=False, server_default=text("false")
    )

    permissions: Mapped[list[Permission]] = relationship(
        secondary=role_permissions, lazy="selectin", order_by=Permission.code
    )

    @property
    def permission_codes(self) -> set[str]:
        return {p.code for p in self.permissions}


__all__ = ["ROLE_KINDS", "Permission", "Role", "role_permissions"]
