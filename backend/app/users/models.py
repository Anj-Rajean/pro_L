"""Utilisateurs et profils métier."""

from __future__ import annotations

import uuid
from datetime import datetime

from sqlalchemy import (
    Boolean,
    CheckConstraint,
    ForeignKey,
    Index,
    Integer,
    String,
    Text,
    func,
    text,
)
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.db.base import Base, Timestamps, UUIDPrimaryKey
from app.rbac.models import Role

USER_STATUSES = ("pending_verification", "active", "suspended", "deactivated")
AVAILABILITIES = ("available", "busy", "unavailable")


class User(UUIDPrimaryKey, Timestamps, Base):
    __tablename__ = "utilisateurs"
    __table_args__ = (
        CheckConstraint(
            "statut IN ('pending_verification', 'active', 'suspended', 'deactivated')",
            name="status_valid",
        ),
        CheckConstraint(
            "courriel = lower(courriel) AND courriel = btrim(courriel)", name="email_normalized"
        ),
        CheckConstraint("char_length(prenom) BETWEEN 1 AND 80", name="first_name_length"),
        CheckConstraint("char_length(nom) BETWEEN 1 AND 80", name="last_name_length"),
        CheckConstraint(
            r"telephone IS NULL OR telephone ~ '^\+[1-9][0-9]{6,14}$'", name="phone_e164"
        ),
        CheckConstraint(
            "(statut = 'deactivated') = (date_suppression IS NOT NULL)", name="deleted_consistent"
        ),
        CheckConstraint(
            "date_anonymisation IS NULL OR statut = 'deactivated'", name="anonymized_deactivated"
        ),
        Index("ix_users_role_status", "id_role", "statut"),
        Index("ix_users_created_at", "date_creation"),
    )

    email: Mapped[str] = mapped_column("courriel", String(254), unique=True, nullable=False)
    email_verified_at: Mapped[datetime | None] = mapped_column("date_verification_courriel")
    password_hash: Mapped[str] = mapped_column(
        "empreinte_mot_de_passe", String(255), nullable=False
    )
    first_name: Mapped[str] = mapped_column("prenom", String(80), nullable=False)
    last_name: Mapped[str] = mapped_column("nom", String(80), nullable=False)
    phone: Mapped[str | None] = mapped_column("telephone", String(16))
    avatar_key: Mapped[str | None] = mapped_column("cle_avatar", String(80))
    role_id: Mapped[uuid.UUID] = mapped_column(
        "id_role", ForeignKey("roles.id", ondelete="RESTRICT"), nullable=False
    )
    status: Mapped[str] = mapped_column(
        "statut", String(24), nullable=False, server_default="pending_verification"
    )
    terms_accepted_at: Mapped[datetime | None] = mapped_column("date_acceptation_conditions")
    last_login_at: Mapped[datetime | None] = mapped_column("date_derniere_connexion")
    password_changed_at: Mapped[datetime] = mapped_column(
        "date_modification_mot_de_passe", server_default=func.now()
    )
    deleted_at: Mapped[datetime | None] = mapped_column("date_suppression")
    # Données personnelles effacées (suppression du compte) : irréversible.
    anonymized_at: Mapped[datetime | None] = mapped_column("date_anonymisation")

    role: Mapped[Role] = relationship(lazy="joined")
    client_profile: Mapped[ClientProfile | None] = relationship(
        back_populates="user", uselist=False, cascade="all, delete-orphan", lazy="selectin"
    )
    engineer_profile: Mapped[EngineerProfile | None] = relationship(
        back_populates="user",
        uselist=False,
        cascade="all, delete-orphan",
        lazy="selectin",
        foreign_keys="EngineerProfile.user_id",
    )
    notification_preferences: Mapped[NotificationPreference | None] = relationship(
        back_populates="user", uselist=False, cascade="all, delete-orphan", lazy="selectin"
    )

    @property
    def full_name(self) -> str:
        return f"{self.first_name} {self.last_name}"

    @property
    def is_active(self) -> bool:
        return self.status == "active"

    @property
    def effective_permission_codes(self) -> set[str]:
        from app.rbac.catalog import ACCOUNT_PERMISSIONS

        codes = self.role.permission_codes
        if self.role.kind == "ENGINEER" and (
            self.engineer_profile is None or self.engineer_profile.verification_status != "verified"
        ):
            return codes & ACCOUNT_PERMISSIONS
        return codes


class ClientProfile(Base):
    __tablename__ = "profils_clients"
    __table_args__ = (
        CheckConstraint(r"code_postal IS NULL OR code_postal ~ '^[0-9]{3}$'", name="postal_code"),
    )

    user_id: Mapped[uuid.UUID] = mapped_column(
        "id_utilisateur", ForeignKey("utilisateurs.id", ondelete="CASCADE"), primary_key=True
    )
    address: Mapped[str | None] = mapped_column("adresse", String(255))
    city: Mapped[str | None] = mapped_column("ville", String(100))
    region: Mapped[str | None] = mapped_column(String(60))
    postal_code: Mapped[str | None] = mapped_column("code_postal", String(3))

    user: Mapped[User] = relationship(back_populates="client_profile")


class EngineerProfile(Base):
    __tablename__ = "profils_ingenieurs"
    __table_args__ = (
        CheckConstraint("annees_experience BETWEEN 0 AND 60", name="years_experience_range"),
        CheckConstraint(
            "statut_verification IN ('pending', 'verified', 'rejected', 'suspended')",
            name="verification_valid",
        ),
        CheckConstraint("capacite BETWEEN 1 AND 100", name="capacity_valid"),
        CheckConstraint(
            "disponibilite IN ('available', 'busy', 'unavailable')", name="availability_valid"
        ),
    )

    user_id: Mapped[uuid.UUID] = mapped_column(
        "id_utilisateur", ForeignKey("utilisateurs.id", ondelete="CASCADE"), primary_key=True
    )
    specialization: Mapped[str | None] = mapped_column("specialisation", String(120))
    qualification: Mapped[str | None] = mapped_column(String(120))
    years_experience: Mapped[int] = mapped_column(
        "annees_experience", Integer, nullable=False, server_default="0"
    )
    registration_number: Mapped[str | None] = mapped_column("numero_inscription", String(50))
    professional_address: Mapped[str | None] = mapped_column("adresse_professionnelle", String(255))
    bio: Mapped[str | None] = mapped_column("biographie", Text)
    availability: Mapped[str] = mapped_column(
        "disponibilite", String(16), nullable=False, server_default="available"
    )
    verification_status: Mapped[str] = mapped_column(
        "statut_verification", String(16), nullable=False, server_default="pending"
    )
    verification_reason: Mapped[str | None] = mapped_column("motif_verification", Text)
    submitted_at: Mapped[datetime | None] = mapped_column("date_soumission")
    verified_at: Mapped[datetime | None] = mapped_column("date_verification")
    verified_by: Mapped[uuid.UUID | None] = mapped_column(
        "verifie_par", ForeignKey("utilisateurs.id", ondelete="SET NULL")
    )
    intervention_region: Mapped[str | None] = mapped_column("region_intervention", String(60))
    capacity: Mapped[int] = mapped_column("capacite", Integer, nullable=False, server_default="5")
    availability_note: Mapped[str | None] = mapped_column("note_disponibilite", String(500))
    user: Mapped[User] = relationship(back_populates="engineer_profile", foreign_keys=[user_id])


class EngineerVerificationEvent(UUIDPrimaryKey, Base):
    __tablename__ = "evenements_verification_ingenieurs"

    engineer_id: Mapped[uuid.UUID] = mapped_column(
        "id_ingenieur", ForeignKey("utilisateurs.id", ondelete="CASCADE"), nullable=False
    )
    actor_id: Mapped[uuid.UUID | None] = mapped_column(
        "id_acteur", ForeignKey("utilisateurs.id", ondelete="SET NULL")
    )
    status: Mapped[str] = mapped_column("statut", String(16), nullable=False)
    reason: Mapped[str | None] = mapped_column("motif", Text)
    created_at: Mapped[datetime] = mapped_column("date_creation", nullable=False)


class NotificationPreference(Base):
    """Préférences des notifications non critiques.

    Les notifications de sécurité ne sont pas représentées ici : elles sont toujours envoyées.
    """

    __tablename__ = "preferences_notifications"

    user_id: Mapped[uuid.UUID] = mapped_column(
        "id_utilisateur", ForeignKey("utilisateurs.id", ondelete="CASCADE"), primary_key=True
    )
    demand_updates: Mapped[bool] = mapped_column(
        "mises_a_jour_demandes", Boolean, nullable=False, server_default=text("true")
    )
    quote_updates: Mapped[bool] = mapped_column(
        "mises_a_jour_devis", Boolean, nullable=False, server_default=text("true")
    )
    project_updates: Mapped[bool] = mapped_column(
        "mises_a_jour_projets", Boolean, nullable=False, server_default=text("true")
    )
    product_news: Mapped[bool] = mapped_column(
        "actualites_produit", Boolean, nullable=False, server_default=text("false")
    )

    user: Mapped[User] = relationship(back_populates="notification_preferences")
