"""Simulation, référentiel d'estimation, données de référence et prédictions."""

from __future__ import annotations

import uuid
from datetime import datetime
from decimal import Decimal
from typing import Any

from sqlalchemy import CheckConstraint, ForeignKey, Index, Integer, Numeric, String, Text
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.orm import Mapped, mapped_column

from app.db.base import Base, CreatedAt, Timestamps, UUIDPrimaryKey

CONSTRUCTION_TYPES = ("maconnerie_briques", "beton_arme", "bois", "mixte")
ROOF_TYPES = ("tole", "tuiles", "dalle")
FINISH_LEVELS = ("economique", "standard", "haut_standing")

_TYPES_SQL = "('maconnerie_briques', 'beton_arme', 'bois', 'mixte')"
_ROOFS_SQL = "('tole', 'tuiles', 'dalle')"
_FINISH_SQL = "('economique', 'standard', 'haut_standing')"


def characteristics_checks(prefix: str = "") -> tuple[CheckConstraint, ...]:
    """Contraintes communes aux caractéristiques d'une construction (RG : cohérence)."""
    return (
        CheckConstraint("surface BETWEEN 9 AND 2000", name=f"{prefix}surface_range"),
        CheckConstraint("levels BETWEEN 1 AND 5", name=f"{prefix}levels_range"),
        CheckConstraint("rooms BETWEEN 1 AND 40", name=f"{prefix}rooms_range"),
        CheckConstraint(f"construction_type IN {_TYPES_SQL}", name=f"{prefix}type_valid"),
        CheckConstraint(f"roof_type IN {_ROOFS_SQL}", name=f"{prefix}roof_valid"),
        CheckConstraint(f"finish_level IN {_FINISH_SQL}", name=f"{prefix}finish_valid"),
    )


class CharacteristicsColumns:
    """CaracteristiqueConstruction (boky) : surface habitable, niveaux, pièces, types."""

    surface: Mapped[Decimal] = mapped_column(Numeric(8, 2), nullable=False)
    levels: Mapped[int] = mapped_column(Integer, nullable=False)
    rooms: Mapped[int] = mapped_column(Integer, nullable=False)
    construction_type: Mapped[str] = mapped_column(String(24), nullable=False)
    roof_type: Mapped[str] = mapped_column(String(12), nullable=False)
    finish_level: Mapped[str] = mapped_column(String(16), nullable=False)
    region: Mapped[str | None] = mapped_column(String(60))


class CostReference(Base):
    """Référentiel d'estimation modifiable par l'administrateur (coûts au m², ratios…)."""

    __tablename__ = "cost_references"
    __table_args__ = (CheckConstraint("value >= 0", name="value_positive"),)

    code: Mapped[str] = mapped_column(String(60), primary_key=True)
    category: Mapped[str] = mapped_column(String(40), nullable=False)
    label: Mapped[str] = mapped_column(String(160), nullable=False)
    unit: Mapped[str] = mapped_column(String(30), nullable=False)
    value: Mapped[Decimal] = mapped_column(Numeric(14, 4), nullable=False)
    position: Mapped[int] = mapped_column(Integer, nullable=False, server_default="0")
    updated_at: Mapped[datetime | None]
    updated_by_id: Mapped[uuid.UUID | None] = mapped_column(
        ForeignKey("users.id", ondelete="SET NULL")
    )


class Simulation(UUIDPrimaryKey, CreatedAt, CharacteristicsColumns, Base):
    """Simulation enregistrée d'un client (celles des visiteurs ne sont pas conservées)."""

    __tablename__ = "simulations"
    house_model: Mapped[str | None] = mapped_column(String(24))
    __table_args__ = (
        *characteristics_checks(),
        Index("ix_simulations_user_created", "user_id", "created_at"),
    )

    user_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("users.id", ondelete="CASCADE"), nullable=False
    )
    label: Mapped[str | None] = mapped_column(String(120))


class ReferenceProject(UUIDPrimaryKey, CreatedAt, CharacteristicsColumns, Base):
    """Chantier réel servant de donnée d'apprentissage (saisi, importé ou issu d'un projet clos)."""

    __tablename__ = "reference_projects"
    __table_args__ = (
        *characteristics_checks(),
        CheckConstraint("cost > 0", name="cost_positive"),
        CheckConstraint("duration_months > 0 AND duration_months <= 60", name="duration_range"),
        CheckConstraint("year BETWEEN 2000 AND 2100", name="year_range"),
        CheckConstraint("source IN ('saisie', 'import', 'projet')", name="source_valid"),
    )

    cost: Mapped[Decimal] = mapped_column(Numeric(15, 2), nullable=False)
    duration_months: Mapped[Decimal] = mapped_column(Numeric(5, 2), nullable=False)
    year: Mapped[int] = mapped_column(Integer, nullable=False)
    source: Mapped[str] = mapped_column(String(10), nullable=False)
    note: Mapped[str | None] = mapped_column(String(255))
    project_id: Mapped[uuid.UUID | None] = mapped_column(
        ForeignKey("projects.id", ondelete="SET NULL"), unique=True
    )
    created_by_id: Mapped[uuid.UUID | None] = mapped_column(
        ForeignKey("users.id", ondelete="SET NULL")
    )


class PredictionModel(UUIDPrimaryKey, CreatedAt, Base):
    """Modèle de régression entraîné (coefficients et métriques de validation)."""

    __tablename__ = "prediction_models"

    version: Mapped[int] = mapped_column(Integer, unique=True, nullable=False)
    algorithm: Mapped[str] = mapped_column(String(40), nullable=False)
    sample_count: Mapped[int] = mapped_column(Integer, nullable=False)
    parameters: Mapped[dict[str, Any]] = mapped_column(JSONB, nullable=False)
    metrics: Mapped[dict[str, Any]] = mapped_column(JSONB, nullable=False)
    active: Mapped[bool] = mapped_column(nullable=False, server_default="false")
    trained_by_id: Mapped[uuid.UUID | None] = mapped_column(
        ForeignKey("users.id", ondelete="SET NULL")
    )


class Prediction(UUIDPrimaryKey, Timestamps, Base):
    """Résultat d'estimation : d'une simulation, ou proposition de planning d'un projet (RG15)."""

    __tablename__ = "predictions"
    __table_args__ = (
        CheckConstraint("kind IN ('simulation', 'planning')", name="kind_valid"),
        CheckConstraint("method IN ('regles', 'modele')", name="method_valid"),
        CheckConstraint(
            "status IN ('proposee', 'validee', 'rejetee', 'informative')", name="status_valid"
        ),
        CheckConstraint(
            "(kind = 'simulation') = (simulation_id IS NOT NULL)", name="simulation_link"
        ),
        CheckConstraint("(kind = 'planning') = (project_id IS NOT NULL)", name="project_link"),
        Index("ix_predictions_project", "project_id", "created_at"),
    )

    kind: Mapped[str] = mapped_column(String(12), nullable=False)
    simulation_id: Mapped[uuid.UUID | None] = mapped_column(
        ForeignKey("simulations.id", ondelete="CASCADE"), index=True
    )
    project_id: Mapped[uuid.UUID | None] = mapped_column(
        ForeignKey("projects.id", ondelete="CASCADE")
    )
    method: Mapped[str] = mapped_column(String(10), nullable=False)
    model_version: Mapped[int | None] = mapped_column(Integer)
    cost: Mapped[Decimal] = mapped_column(Numeric(15, 2), nullable=False)
    duration_months: Mapped[Decimal] = mapped_column(Numeric(5, 2), nullable=False)
    resources: Mapped[dict[str, Any]] = mapped_column(JSONB, nullable=False)
    status: Mapped[str] = mapped_column(String(12), nullable=False)
    reviewed_by_id: Mapped[uuid.UUID | None] = mapped_column(
        ForeignKey("users.id", ondelete="SET NULL")
    )
    reviewed_at: Mapped[datetime | None]
    review_note: Mapped[str | None] = mapped_column(Text)
