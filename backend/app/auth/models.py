"""Sessions, jetons à usage unique, tentatives de connexion et limitation de débit."""

from __future__ import annotations

import uuid
from datetime import datetime

from sqlalchemy import Boolean, CheckConstraint, ForeignKey, Index, String, text
from sqlalchemy.dialects.postgresql import INET
from sqlalchemy.orm import Mapped, mapped_column

from app.db.base import Base, CreatedAt, UUIDPrimaryKey


class UserSession(UUIDPrimaryKey, CreatedAt, Base):
    __tablename__ = "sessions_utilisateurs"
    __table_args__ = (
        CheckConstraint("date_expiration > date_creation", name="expires_after_creation"),
        Index("ix_user_sessions_user_active", "id_utilisateur", "date_revocation"),
    )

    user_id: Mapped[uuid.UUID] = mapped_column(
        "id_utilisateur", ForeignKey("utilisateurs.id", ondelete="CASCADE"), nullable=False
    )
    user_agent: Mapped[str | None] = mapped_column("agent_utilisateur", String(512))
    device: Mapped[str | None] = mapped_column("appareil", String(120))
    browser: Mapped[str | None] = mapped_column("navigateur", String(120))
    ip_address: Mapped[str | None] = mapped_column("adresse_ip", INET)
    last_activity_at: Mapped[datetime] = mapped_column("date_derniere_activite", nullable=False)
    expires_at: Mapped[datetime] = mapped_column("date_expiration", nullable=False)
    revoked_at: Mapped[datetime | None] = mapped_column("date_revocation")
    revoked_reason: Mapped[str | None] = mapped_column("motif_revocation", String(40))


class RefreshToken(UUIDPrimaryKey, CreatedAt, Base):
    """Famille de jetons de renouvellement d'une session (rotation + détection de réutilisation)."""

    __tablename__ = "jetons_renouvellement"

    session_id: Mapped[uuid.UUID] = mapped_column(
        "id_session",
        ForeignKey("sessions_utilisateurs.id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    )
    token_hash: Mapped[str] = mapped_column(
        "empreinte_jeton", String(64), unique=True, nullable=False
    )
    used_at: Mapped[datetime | None] = mapped_column("date_utilisation")


class PasswordResetToken(UUIDPrimaryKey, CreatedAt, Base):
    __tablename__ = "jetons_reinitialisation_mot_de_passe"

    user_id: Mapped[uuid.UUID] = mapped_column(
        "id_utilisateur",
        ForeignKey("utilisateurs.id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    )
    token_hash: Mapped[str] = mapped_column(
        "empreinte_jeton", String(64), unique=True, nullable=False
    )
    expires_at: Mapped[datetime] = mapped_column("date_expiration", nullable=False)
    used_at: Mapped[datetime | None] = mapped_column("date_utilisation")
    requested_ip: Mapped[str | None] = mapped_column("adresse_ip_demande", INET)


class EmailVerificationToken(UUIDPrimaryKey, CreatedAt, Base):
    """Vérification d'adresse : inscription (`verify`) ou changement d'adresse (`change`)."""

    __tablename__ = "jetons_verification_courriel"
    __table_args__ = (CheckConstraint("finalite IN ('verify', 'change')", name="purpose_valid"),)

    user_id: Mapped[uuid.UUID] = mapped_column(
        "id_utilisateur",
        ForeignKey("utilisateurs.id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    )
    email: Mapped[str] = mapped_column("courriel", String(254), nullable=False)
    purpose: Mapped[str] = mapped_column("finalite", String(10), nullable=False)
    token_hash: Mapped[str] = mapped_column(
        "empreinte_jeton", String(64), unique=True, nullable=False
    )
    expires_at: Mapped[datetime] = mapped_column("date_expiration", nullable=False)
    used_at: Mapped[datetime | None] = mapped_column("date_utilisation")


class LoginAttempt(UUIDPrimaryKey, CreatedAt, Base):
    __tablename__ = "tentatives_connexion"
    __table_args__ = (
        Index("ix_login_attempts_email_created", "courriel", "date_creation"),
        Index("ix_login_attempts_ip_created", "adresse_ip", "date_creation"),
        Index("ix_login_attempts_user_created", "id_utilisateur", "date_creation"),
    )

    email: Mapped[str] = mapped_column("courriel", String(254), nullable=False)
    user_id: Mapped[uuid.UUID | None] = mapped_column(
        "id_utilisateur", ForeignKey("utilisateurs.id", ondelete="SET NULL")
    )
    ip_address: Mapped[str | None] = mapped_column("adresse_ip", INET)
    user_agent: Mapped[str | None] = mapped_column("agent_utilisateur", String(512))
    success: Mapped[bool] = mapped_column("succes", Boolean, nullable=False)
    reason: Mapped[str] = mapped_column("motif", String(40), nullable=False)


class RateLimitEvent(UUIDPrimaryKey, CreatedAt, Base):
    __tablename__ = "evenements_limitation_debit"
    __table_args__ = (Index("ix_rate_limit_events_key_created", "cle", "date_creation"),)

    key: Mapped[str] = mapped_column("cle", String(300), nullable=False)


class KnownDevice(UUIDPrimaryKey, CreatedAt, Base):
    """Appareils déjà vus pour un utilisateur, pour signaler les connexions inhabituelles."""

    __tablename__ = "appareils_connus"
    __table_args__ = (
        Index("uq_known_devices_user_fp", "id_utilisateur", "empreinte", unique=True),
    )

    user_id: Mapped[uuid.UUID] = mapped_column(
        "id_utilisateur", ForeignKey("utilisateurs.id", ondelete="CASCADE"), nullable=False
    )
    fingerprint: Mapped[str] = mapped_column("empreinte", String(64), nullable=False)
    last_seen_at: Mapped[datetime] = mapped_column("date_derniere_presence", nullable=False)
    trusted: Mapped[bool] = mapped_column(
        "de_confiance", Boolean, nullable=False, server_default=text("true")
    )


class UserIdentity(UUIDPrimaryKey, CreatedAt, Base):
    """Compte externe lié (connexion Google). Aucun jeton du fournisseur n'est conservé."""

    __tablename__ = "identites_utilisateurs"
    __table_args__ = (
        CheckConstraint("fournisseur IN ('google')", name="provider_valid"),
        Index("uq_user_identities_provider_subject", "fournisseur", "sujet", unique=True),
        Index("uq_user_identities_user_provider", "id_utilisateur", "fournisseur", unique=True),
    )

    user_id: Mapped[uuid.UUID] = mapped_column(
        "id_utilisateur", ForeignKey("utilisateurs.id", ondelete="CASCADE"), nullable=False
    )
    provider: Mapped[str] = mapped_column("fournisseur", String(20), nullable=False)
    subject: Mapped[str] = mapped_column("sujet", String(255), nullable=False)
    last_used_at: Mapped[datetime | None] = mapped_column("date_derniere_utilisation")


class OAuthLoginTicket(UUIDPrimaryKey, CreatedAt, Base):
    """Ticket à usage unique (quelques minutes) remis au frontend après le retour de Google.

    Le frontend l'échange contre une session ou un défi MFA, comme après un mot de passe.
    """

    __tablename__ = "tickets_connexion_oauth"

    user_id: Mapped[uuid.UUID] = mapped_column(
        "id_utilisateur",
        ForeignKey("utilisateurs.id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    )
    token_hash: Mapped[str] = mapped_column(
        "empreinte_jeton", String(64), unique=True, nullable=False
    )
    expires_at: Mapped[datetime] = mapped_column("date_expiration", nullable=False)
    used_at: Mapped[datetime | None] = mapped_column("date_utilisation")
