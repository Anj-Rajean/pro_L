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
    __tablename__ = "users"
    __table_args__ = (
        CheckConstraint(
            "status IN ('pending_verification', 'active', 'suspended', 'deactivated')",
            name="status_valid",
        ),
        CheckConstraint("email = lower(email) AND email = btrim(email)", name="email_normalized"),
        CheckConstraint("char_length(first_name) BETWEEN 1 AND 80", name="first_name_length"),
        CheckConstraint("char_length(last_name) BETWEEN 1 AND 80", name="last_name_length"),
        CheckConstraint(r"phone IS NULL OR phone ~ '^\+[1-9][0-9]{6,14}$'", name="phone_e164"),
        CheckConstraint(
            "(status = 'deactivated') = (deleted_at IS NOT NULL)", name="deleted_consistent"
        ),
        CheckConstraint(
            "anonymized_at IS NULL OR status = 'deactivated'", name="anonymized_deactivated"
        ),
        Index("ix_users_role_status", "role_id", "status"),
        Index("ix_users_created_at", "created_at"),
    )

    email: Mapped[str] = mapped_column(String(254), unique=True, nullable=False)
    email_verified_at: Mapped[datetime | None]
    password_hash: Mapped[str] = mapped_column(String(255), nullable=False)
    first_name: Mapped[str] = mapped_column(String(80), nullable=False)
    last_name: Mapped[str] = mapped_column(String(80), nullable=False)
    phone: Mapped[str | None] = mapped_column(String(16))
    avatar_key: Mapped[str | None] = mapped_column(String(80))
    role_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("roles.id", ondelete="RESTRICT"), nullable=False
    )
    status: Mapped[str] = mapped_column(
        String(24), nullable=False, server_default="pending_verification"
    )
    terms_accepted_at: Mapped[datetime | None]
    last_login_at: Mapped[datetime | None]
    password_changed_at: Mapped[datetime] = mapped_column(server_default=func.now())
    deleted_at: Mapped[datetime | None]
    # Données personnelles effacées (suppression du compte) : irréversible.
    anonymized_at: Mapped[datetime | None]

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
    __tablename__ = "client_profiles"
    __table_args__ = (
        CheckConstraint(r"postal_code IS NULL OR postal_code ~ '^[0-9]{3}$'", name="postal_code"),
    )

    user_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("users.id", ondelete="CASCADE"), primary_key=True
    )
    address: Mapped[str | None] = mapped_column(String(255))
    city: Mapped[str | None] = mapped_column(String(100))
    region: Mapped[str | None] = mapped_column(String(60))
    postal_code: Mapped[str | None] = mapped_column(String(3))

    user: Mapped[User] = relationship(back_populates="client_profile")


class EngineerProfile(Base):
    __tablename__ = "engineer_profiles"
    __table_args__ = (
        CheckConstraint("years_experience BETWEEN 0 AND 60", name="years_experience_range"),
        CheckConstraint(
            "verification_status IN ('pending', 'verified', 'rejected', 'suspended')",
            name="verification_valid",
        ),
        CheckConstraint("capacity BETWEEN 1 AND 100", name="capacity_valid"),
        CheckConstraint(
            "availability IN ('available', 'busy', 'unavailable')", name="availability_valid"
        ),
    )

    user_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("users.id", ondelete="CASCADE"), primary_key=True
    )
    specialization: Mapped[str | None] = mapped_column(String(120))
    qualification: Mapped[str | None] = mapped_column(String(120))
    years_experience: Mapped[int] = mapped_column(Integer, nullable=False, server_default="0")
    registration_number: Mapped[str | None] = mapped_column(String(50))
    professional_address: Mapped[str | None] = mapped_column(String(255))
    bio: Mapped[str | None] = mapped_column(Text)
    availability: Mapped[str] = mapped_column(
        String(16), nullable=False, server_default="available"
    )
    verification_status: Mapped[str] = mapped_column(
        String(16), nullable=False, server_default="pending"
    )
    verification_reason: Mapped[str | None] = mapped_column(Text)
    submitted_at: Mapped[datetime | None]
    verified_at: Mapped[datetime | None]
    verified_by: Mapped[uuid.UUID | None] = mapped_column(
        ForeignKey("users.id", ondelete="SET NULL")
    )
    intervention_region: Mapped[str | None] = mapped_column(String(60))
    capacity: Mapped[int] = mapped_column(Integer, nullable=False, server_default="5")
    availability_note: Mapped[str | None] = mapped_column(String(500))
    user: Mapped[User] = relationship(back_populates="engineer_profile", foreign_keys=[user_id])


class EngineerVerificationEvent(UUIDPrimaryKey, Base):
    __tablename__ = "engineer_verification_events"

    engineer_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("users.id", ondelete="CASCADE"), nullable=False
    )
    actor_id: Mapped[uuid.UUID | None] = mapped_column(ForeignKey("users.id", ondelete="SET NULL"))
    status: Mapped[str] = mapped_column(String(16), nullable=False)
    reason: Mapped[str | None] = mapped_column(Text)
    created_at: Mapped[datetime] = mapped_column(nullable=False)


class NotificationPreference(Base):
    """Préférences des notifications non critiques.

    Les notifications de sécurité ne sont pas représentées ici : elles sont toujours envoyées.
    """

    __tablename__ = "notification_preferences"

    user_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("users.id", ondelete="CASCADE"), primary_key=True
    )
    demand_updates: Mapped[bool] = mapped_column(
        Boolean, nullable=False, server_default=text("true")
    )
    quote_updates: Mapped[bool] = mapped_column(
        Boolean, nullable=False, server_default=text("true")
    )
    project_updates: Mapped[bool] = mapped_column(
        Boolean, nullable=False, server_default=text("true")
    )
    product_news: Mapped[bool] = mapped_column(
        Boolean, nullable=False, server_default=text("false")
    )

    user: Mapped[User] = relationship(back_populates="notification_preferences")
