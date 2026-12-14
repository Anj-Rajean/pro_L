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
    __table_args__ = (
        *characteristics_checks(),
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
