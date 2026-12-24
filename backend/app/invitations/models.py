"""Invitations sécurisées (création de comptes ingénieur ou administrateur)."""

from __future__ import annotations

import uuid
from datetime import datetime

from sqlalchemy import CheckConstraint, ForeignKey, Index, String, text
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.db.base import Base, CreatedAt, UUIDPrimaryKey
from app.rbac.models import Role


class UserInvitation(UUIDPrimaryKey, CreatedAt, Base):
    __tablename__ = "invitations_utilisateurs"
    __table_args__ = (
        CheckConstraint("courriel = lower(courriel)", name="email_normalized"),
        CheckConstraint(
            "NOT (date_acceptation IS NOT NULL AND date_revocation IS NOT NULL)", name="final"
        ),
        # Une seule invitation ouverte par adresse.
        Index(
            "uq_user_invitations_open_email",
            "courriel",
            unique=True,
            postgresql_where=text("date_acceptation IS NULL AND date_revocation IS NULL"),
        ),
    )

    email: Mapped[str] = mapped_column("courriel", String(254), nullable=False)
    first_name: Mapped[str] = mapped_column("prenom", String(80), nullable=False)
    last_name: Mapped[str] = mapped_column("nom", String(80), nullable=False)
    role_id: Mapped[uuid.UUID] = mapped_column(
        "id_role", ForeignKey("roles.id", ondelete="RESTRICT"), nullable=False
    )
    token_hash: Mapped[str] = mapped_column(
        "empreinte_jeton", String(64), unique=True, nullable=False
    )
    invited_by_id: Mapped[uuid.UUID | None] = mapped_column(
        "id_auteur_invitation", ForeignKey("utilisateurs.id", ondelete="SET NULL")
    )
    expires_at: Mapped[datetime] = mapped_column("date_expiration", nullable=False)
    accepted_at: Mapped[datetime | None] = mapped_column("date_acceptation")
    revoked_at: Mapped[datetime | None] = mapped_column("date_revocation")
    accepted_user_id: Mapped[uuid.UUID | None] = mapped_column(
        "id_utilisateur_accepteur", ForeignKey("utilisateurs.id", ondelete="SET NULL")
    )

    role: Mapped[Role] = relationship(lazy="joined")
