"""Demandes de construction, historique des statuts et études techniques."""

from __future__ import annotations

import uuid
from datetime import date, datetime
from decimal import Decimal

from sqlalchemy import (
    CheckConstraint,
    ForeignKey,
    Identity,
    Index,
    Integer,
    Numeric,
    String,
    Text,
    UniqueConstraint,
    text,
)
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.db.base import Base, CreatedAt, Timestamps, UUIDPrimaryKey
from app.estimation.models import CharacteristicsColumns, characteristics_checks
from app.users.models import User

REQUEST_STATUSES = (
    "soumise",  # déposée par le client
    "affectee",  # un ingénieur responsable est désigné (RG05)
    "etude",  # étude technique en cours
    "faisable",  # étude validée, projet faisable (RG06)
    "non_faisable",  # étude validée, projet non faisable
    "devis",  # au moins un devis transmis au client
    "acceptee",  # un devis accepté : le projet est créé (RG10)
    "annulee",  # annulée par le client ou l'administrateur
)
_STATUSES_SQL = "(" + ", ".join(f"'{s}'" for s in REQUEST_STATUSES) + ")"


class ConstructionRequest(UUIDPrimaryKey, Timestamps, CharacteristicsColumns, Base):
    __tablename__ = "construction_requests"
    house_model: Mapped[str | None] = mapped_column(String(24))
    __table_args__ = (
        *characteristics_checks(),
        CheckConstraint(
            "matching_mode IN ('direct', 'open', 'assisted')", name="matching_mode_valid"
        ),
        CheckConstraint(
            "publication_status IN ('private', 'review', 'published', 'paused', "
            "'closed', 'rejected')",
            name="publication_status_valid",
        ),
        CheckConstraint(f"status IN {_STATUSES_SQL}", name="status_valid"),
        CheckConstraint("land_area IS NULL OR land_area BETWEEN 20 AND 1000000", name="land"),
        CheckConstraint("budget IS NULL OR budget > 0", name="budget_positive"),
        # RG05 : toute demande prise en charge a un ingénieur responsable.
        CheckConstraint(
            "status IN ('soumise', 'annulee') OR engineer_id IS NOT NULL", name="engineer_required"
        ),
        CheckConstraint("status <> 'soumise' OR engineer_id IS NULL", name="submitted_unassigned"),
        Index("ix_requests_client", "client_id", "created_at"),
        Index("ix_requests_engineer", "engineer_id", "status"),
        Index("ix_requests_status", "status", "created_at"),
    )

    matching_mode: Mapped[str] = mapped_column(String(16), nullable=False, server_default="direct")
    publication_status: Mapped[str] = mapped_column(
        String(16), nullable=False, server_default="private"
    )

    number: Mapped[int] = mapped_column(Integer, Identity(start=1), unique=True, nullable=False)
    client_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("users.id", ondelete="RESTRICT"), nullable=False
    )
    simulation_id: Mapped[uuid.UUID | None] = mapped_column(
        ForeignKey("simulations.id", ondelete="SET NULL")
    )
    title: Mapped[str] = mapped_column(String(120), nullable=False)
    description: Mapped[str] = mapped_column(Text, nullable=False)
    address: Mapped[str] = mapped_column(String(255), nullable=False)
    city: Mapped[str] = mapped_column(String(100), nullable=False)
    land_area: Mapped[Decimal | None] = mapped_column(Numeric(12, 2))
    budget: Mapped[Decimal | None] = mapped_column(Numeric(15, 2))
    desired_start: Mapped[date | None]
    status: Mapped[str] = mapped_column(String(16), nullable=False, server_default="soumise")
    engineer_id: Mapped[uuid.UUID | None] = mapped_column(
        ForeignKey("users.id", ondelete="RESTRICT")
    )
    assigned_at: Mapped[datetime | None]
    cancel_reason: Mapped[str | None] = mapped_column(String(500))
    visit_planned_at: Mapped[datetime | None]
    visit_completed_at: Mapped[datetime | None]

    client: Mapped[User] = relationship(foreign_keys=[client_id], lazy="joined")
    engineer: Mapped[User | None] = relationship(foreign_keys=[engineer_id], lazy="joined")

    @property
    def reference(self) -> str:
        return f"DEM-{self.number:05d}"


class RequestEvent(UUIDPrimaryKey, CreatedAt, Base):
    """Historique des changements de statut d'une demande (traçabilité)."""

    __tablename__ = "request_events"

    request_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("construction_requests.id", ondelete="CASCADE"), index=True, nullable=False
    )
    actor_id: Mapped[uuid.UUID | None] = mapped_column(ForeignKey("users.id", ondelete="SET NULL"))
    from_status: Mapped[str | None] = mapped_column(String(16))
    to_status: Mapped[str] = mapped_column(String(16), nullable=False)
    note: Mapped[str | None] = mapped_column(String(500))


class TechnicalStudy(UUIDPrimaryKey, Timestamps, Base):
    """Étude technique d'une demande (0..1). Validée et faisable avant tout devis (RG06)."""

    __tablename__ = "technical_studies"
    __table_args__ = (
        CheckConstraint("status IN ('brouillon', 'validee')", name="status_valid"),
        CheckConstraint(
            "status = 'brouillon' OR (feasible IS NOT NULL AND validated_at IS NOT NULL)",
            name="validated_complete",
        ),
    )

    request_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("construction_requests.id", ondelete="CASCADE"), unique=True, nullable=False
    )
    engineer_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("users.id", ondelete="RESTRICT"), nullable=False
    )
    visit_date: Mapped[date | None]
    soil_type: Mapped[str | None] = mapped_column(String(120))
    site_access: Mapped[str | None] = mapped_column(String(255))
    observations: Mapped[str | None] = mapped_column(Text)
    constraints: Mapped[str | None] = mapped_column(Text)
    recommendations: Mapped[str | None] = mapped_column(Text)
    feasible: Mapped[bool | None]
    status: Mapped[str] = mapped_column(String(10), nullable=False, server_default="brouillon")
    validated_at: Mapped[datetime | None]


class RequestApplication(UUIDPrimaryKey, Timestamps, Base):
    """Candidature privée, conservée après la décision."""

    __tablename__ = "request_applications"
    __table_args__ = (
        UniqueConstraint("request_id", "engineer_id"),
        CheckConstraint(
            "status IN ('pending', 'withdrawn', 'selected', 'confirmed', 'rejected')",
            name="status_valid",
        ),
    )
    request_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("construction_requests.id", ondelete="CASCADE"), index=True
    )
    engineer_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("users.id", ondelete="RESTRICT"))
    message: Mapped[str] = mapped_column(String(2000))
    status: Mapped[str] = mapped_column(String(16), server_default="pending")


class RequestAssignment(UUIDPrimaryKey, Timestamps, Base):
    """Une invitation ne donne aucun accès au dossier confidentiel."""

    __tablename__ = "request_assignments"
    __table_args__ = (
        CheckConstraint(
            "status IN ('pending', 'accepted', 'declined', 'expired', 'cancelled', 'legacy')",
            name="status_valid",
        ),
        Index(
            "uq_request_active_assignment",
            "request_id",
            unique=True,
            postgresql_where=text("status IN ('pending', 'accepted', 'legacy')"),
        ),
    )
    request_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("construction_requests.id", ondelete="CASCADE"), index=True
    )
    engineer_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("users.id", ondelete="RESTRICT"))
    proposed_by: Mapped[uuid.UUID | None] = mapped_column(
        ForeignKey("users.id", ondelete="SET NULL")
    )
    status: Mapped[str] = mapped_column(String(16), server_default="pending")
    expires_at: Mapped[datetime | None]
    decided_at: Mapped[datetime | None]


class MatchingSettings(Base):
    """Configuration unique, administrée et auditée."""

    __tablename__ = "matching_settings"
    __table_args__ = (
        CheckConstraint("id = 1", name="singleton"),
        CheckConstraint("invitation_hours BETWEEN 1 AND 720", name="invitation_hours_valid"),
        CheckConstraint(
            "proximity BETWEEN 0 AND 1 AND experience BETWEEN 0 AND 1 AND "
            "availability BETWEEN 0 AND 1 AND compatibility BETWEEN 0 AND 1 AND "
            "ratings BETWEEN 0 AND 1 AND workload BETWEEN 0 AND 1 AND "
            "abs(proximity + experience + availability + compatibility + ratings + workload - 1) "
            "< 0.000001",
            name="weights_valid",
        ),
    )
    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    invitation_hours: Mapped[int] = mapped_column(Integer, server_default="72")
    automatic_publication: Mapped[bool] = mapped_column(server_default="true")
    proximity: Mapped[float] = mapped_column(server_default="0.25")
    experience: Mapped[float] = mapped_column(server_default="0.20")
    availability: Mapped[float] = mapped_column(server_default="0.20")
    compatibility: Mapped[float] = mapped_column(server_default="0.15")
    ratings: Mapped[float] = mapped_column(server_default="0.10")
    workload: Mapped[float] = mapped_column(server_default="0.10")


class OpportunityFavorite(CreatedAt, Base):
    __tablename__ = "opportunity_favorites"
    request_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("construction_requests.id", ondelete="CASCADE"), primary_key=True
    )
    engineer_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("users.id", ondelete="CASCADE"), primary_key=True
    )


class MatchingMessage(UUIDPrimaryKey, CreatedAt, Base):
    """Échanges privés avant prise en charge, séparés du dossier technique."""

    __tablename__ = "matching_messages"
    request_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("construction_requests.id", ondelete="CASCADE"), index=True
    )
    engineer_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("users.id", ondelete="RESTRICT"))
    author_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("users.id", ondelete="RESTRICT"))
    body: Mapped[str] = mapped_column(String(2000))


class OpportunityReport(UUIDPrimaryKey, CreatedAt, Base):
    __tablename__ = "opportunity_reports"
    __table_args__ = (UniqueConstraint("request_id", "reporter_id"),)
    request_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("construction_requests.id", ondelete="CASCADE")
    )
    reporter_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("users.id", ondelete="RESTRICT"))
    reason: Mapped[str] = mapped_column(String(2000))
    resolved_at: Mapped[datetime | None]
