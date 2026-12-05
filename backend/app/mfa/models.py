"""Authentification multifacteur TOTP."""

from __future__ import annotations

import uuid
from datetime import datetime

from sqlalchemy import BigInteger, CheckConstraint, ForeignKey, Integer, LargeBinary, String
from sqlalchemy.dialects.postgresql import INET
from sqlalchemy.orm import Mapped, mapped_column

from app.db.base import Base, CreatedAt, Timestamps, UUIDPrimaryKey


class UserMfa(Timestamps, Base):
    __tablename__ = "user_mfa"
    __table_args__ = (
        CheckConstraint(
            "enabled_at IS NULL OR secret_encrypted IS NOT NULL", name="enabled_has_secret"
        ),
    )

    user_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("users.id", ondelete="CASCADE"), primary_key=True
    )
    # Secret actif, chiffré par AES-256-GCM (nonce || texte chiffré || tag).
    secret_encrypted: Mapped[bytes | None] = mapped_column(LargeBinary)
    enabled_at: Mapped[datetime | None]
    # Secret en cours d'enrôlement, jamais actif tant qu'un code n'a pas été vérifié.
    pending_secret_encrypted: Mapped[bytes | None] = mapped_column(LargeBinary)
    pending_created_at: Mapped[datetime | None]
    # Dernier pas de temps TOTP accepté : empêche le rejeu d'un code.
    last_used_step: Mapped[int | None] = mapped_column(BigInteger)


class MfaRecoveryCode(UUIDPrimaryKey, CreatedAt, Base):
    __tablename__ = "mfa_recovery_codes"

    user_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("users.id", ondelete="CASCADE"), nullable=False, index=True
    )
    code_hash: Mapped[str] = mapped_column(String(64), unique=True, nullable=False)
    used_at: Mapped[datetime | None]


class MfaChallenge(UUIDPrimaryKey, CreatedAt, Base):
    """Challenge émis après le mot de passe : seul moyen de franchir le second facteur."""

    __tablename__ = "mfa_challenges"
    __table_args__ = (
        CheckConstraint("purpose IN ('login', 'enroll')", name="purpose_valid"),
        CheckConstraint("attempts >= 0", name="attempts_positive"),
    )

    user_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("users.id", ondelete="CASCADE"), nullable=False, index=True
    )
    token_hash: Mapped[str] = mapped_column(String(64), unique=True, nullable=False)
    purpose: Mapped[str] = mapped_column(String(10), nullable=False)
    expires_at: Mapped[datetime] = mapped_column(nullable=False)
    attempts: Mapped[int] = mapped_column(Integer, nullable=False, server_default="0")
    consumed_at: Mapped[datetime | None]
    ip_address: Mapped[str | None] = mapped_column(INET)
    user_agent: Mapped[str | None] = mapped_column(String(512))
