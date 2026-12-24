"""Authentification multifacteur TOTP."""

from __future__ import annotations

import uuid
from datetime import datetime

from sqlalchemy import BigInteger, CheckConstraint, ForeignKey, Integer, LargeBinary, String
from sqlalchemy.dialects.postgresql import INET
from sqlalchemy.orm import Mapped, mapped_column

from app.db.base import Base, CreatedAt, Timestamps, UUIDPrimaryKey


class UserMfa(Timestamps, Base):
    __tablename__ = "mfa_utilisateurs"
    __table_args__ = (
        CheckConstraint(
            "date_activation IS NULL OR secret_chiffre IS NOT NULL", name="enabled_has_secret"
        ),
    )

    user_id: Mapped[uuid.UUID] = mapped_column(
        "id_utilisateur", ForeignKey("utilisateurs.id", ondelete="CASCADE"), primary_key=True
    )
    # Secret actif, chiffré par AES-256-GCM (nonce || texte chiffré || tag).
    secret_encrypted: Mapped[bytes | None] = mapped_column("secret_chiffre", LargeBinary)
    enabled_at: Mapped[datetime | None] = mapped_column("date_activation")
    # Secret en cours d'enrôlement, jamais actif tant qu'un code n'a pas été vérifié.
    pending_secret_encrypted: Mapped[bytes | None] = mapped_column(
        "secret_en_attente_chiffre", LargeBinary
    )
    pending_created_at: Mapped[datetime | None] = mapped_column("date_creation_secret_en_attente")
    # Dernier pas de temps TOTP accepté : empêche le rejeu d'un code.
    last_used_step: Mapped[int | None] = mapped_column("dernier_pas_utilise", BigInteger)


class MfaRecoveryCode(UUIDPrimaryKey, CreatedAt, Base):
    __tablename__ = "codes_recuperation_mfa"

    user_id: Mapped[uuid.UUID] = mapped_column(
        "id_utilisateur",
        ForeignKey("utilisateurs.id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    )
    code_hash: Mapped[str] = mapped_column(
        "empreinte_code", String(64), unique=True, nullable=False
    )
    used_at: Mapped[datetime | None] = mapped_column("date_utilisation")


class MfaChallenge(UUIDPrimaryKey, CreatedAt, Base):
    """Challenge émis après le mot de passe : seul moyen de franchir le second facteur."""

    __tablename__ = "defis_mfa"
    __table_args__ = (
        CheckConstraint("finalite IN ('login', 'enroll')", name="purpose_valid"),
        CheckConstraint("tentatives >= 0", name="attempts_positive"),
    )

    user_id: Mapped[uuid.UUID] = mapped_column(
        "id_utilisateur",
        ForeignKey("utilisateurs.id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    )
    token_hash: Mapped[str] = mapped_column(
        "empreinte_jeton", String(64), unique=True, nullable=False
    )
    purpose: Mapped[str] = mapped_column("finalite", String(10), nullable=False)
    expires_at: Mapped[datetime] = mapped_column("date_expiration", nullable=False)
    attempts: Mapped[int] = mapped_column("tentatives", Integer, nullable=False, server_default="0")
    consumed_at: Mapped[datetime | None] = mapped_column("date_consommation")
    ip_address: Mapped[str | None] = mapped_column("adresse_ip", INET)
    user_agent: Mapped[str | None] = mapped_column("agent_utilisateur", String(512))
