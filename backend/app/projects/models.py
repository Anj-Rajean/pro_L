"""Projets, étapes, tâches, dépendances, suivi d'avancement, photos et matériaux."""

from __future__ import annotations

import uuid
from datetime import date, datetime
from decimal import Decimal
from typing import Any

from sqlalchemy import (
    CheckConstraint,
    ForeignKey,
    Identity,
    Index,
    Integer,
    Numeric,
    String,
    Text,
    text,
)
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.db.base import Base, CreatedAt, Timestamps, UUIDPrimaryKey
from app.users.models import User

PROJECT_STATUSES = (
    "planifie",
    "en_cours",
    "suspendu",
    "termine",
    "receptionne",
    "cloture",
    "annule",
)
TASK_STATUSES = ("a_faire", "en_cours", "terminee", "bloquee")
TASK_PRIORITIES = ("faible", "normale", "elevee", "urgente")


class Project(UUIDPrimaryKey, Timestamps, Base):
    """Projet créé à l'acceptation d'un devis (RG10), un client et un ingénieur (RG11)."""

    __tablename__ = "projects"
    __table_args__ = (
        CheckConstraint(
            "status IN ('planifie', 'en_cours', 'suspendu', 'termine', "
            "'receptionne', 'cloture', 'annule')",
            name="status_valid",
        ),
        CheckConstraint("progress BETWEEN 0 AND 100", name="progress_range"),
        CheckConstraint(
            "(status = 'annule') = (cancelled_at IS NOT NULL) AND "
            "(status <> 'annule' OR (actual_start_date IS NULL "
            "AND cancellation_reason IS NOT NULL))",
            name="cancelled_consistent",
        ),
        CheckConstraint(
            "status <> 'cloture' OR reception_validated_at IS NOT NULL",
            name="closure_after_reception",
        ),
        Index("ix_projects_client", "client_id"),
        Index("ix_projects_engineer", "engineer_id", "status"),
    )

    number: Mapped[int] = mapped_column(Integer, Identity(start=1), unique=True, nullable=False)
    request_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("construction_requests.id", ondelete="RESTRICT"), unique=True, nullable=False
    )
    quote_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("quotes.id", ondelete="RESTRICT"), unique=True, nullable=False
    )
    client_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("users.id", ondelete="RESTRICT"), nullable=False
    )
    engineer_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("users.id", ondelete="RESTRICT"), nullable=False
    )
    name: Mapped[str] = mapped_column(String(120), nullable=False)
    budget: Mapped[Decimal] = mapped_column(Numeric(15, 2), nullable=False)
    status: Mapped[str] = mapped_column(String(12), nullable=False, server_default="planifie")
    progress: Mapped[Decimal] = mapped_column(Numeric(5, 2), nullable=False, server_default="0")
    start_date: Mapped[date | None]
    planned_end_date: Mapped[date | None]
    actual_start_date: Mapped[date | None]
    actual_end_date: Mapped[date | None]
    handover: Mapped[dict[str, Any]] = mapped_column(JSONB, server_default="{}")
    reception_validated_at: Mapped[datetime | None]
    reception_note: Mapped[str | None] = mapped_column(String(1000))
    closed_at: Mapped[datetime | None]
    cancelled_at: Mapped[datetime | None]
    cancellation_reason: Mapped[str | None] = mapped_column(String(1000))

    client: Mapped[User] = relationship(foreign_keys=[client_id], lazy="joined")
    engineer: Mapped[User] = relationship(foreign_keys=[engineer_id], lazy="joined")

    @property
    def reference(self) -> str:
        return f"PRJ-{self.number:05d}"


class Stage(UUIDPrimaryKey, Timestamps, Base):
    """Étape d'un projet (RG12)."""

    __tablename__ = "project_stages"
    description: Mapped[str | None] = mapped_column(Text)
    work_kind: Mapped[str] = mapped_column(String(16), server_default="work")
    __table_args__ = (CheckConstraint("progress BETWEEN 0 AND 100", name="progress_range"),)

    project_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("projects.id", ondelete="CASCADE"), nullable=False, index=True
    )
    name: Mapped[str] = mapped_column(String(120), nullable=False)
    position: Mapped[int] = mapped_column(Integer, nullable=False)
    progress: Mapped[Decimal] = mapped_column(Numeric(5, 2), nullable=False, server_default="0")


class Task(UUIDPrimaryKey, Timestamps, Base):
    """Tâche d'une étape ; une sous-tâche a un parent dans la même étape (RG12, RG13)."""

    __tablename__ = "tasks"
    work_kind: Mapped[str] = mapped_column(String(16), server_default="work")
    archive_reason: Mapped[str | None] = mapped_column(String(500))
    quote_line_id: Mapped[uuid.UUID | None] = mapped_column(
        ForeignKey("quote_lines.id", ondelete="RESTRICT")
    )
    baseline_days: Mapped[Decimal | None] = mapped_column(Numeric(6, 2))
    baseline_start: Mapped[date | None]
    baseline_end: Mapped[date | None]
    target_quantity: Mapped[Decimal | None] = mapped_column(Numeric(14, 3))
    unit: Mapped[str | None] = mapped_column(String(20))
    measured_quantity: Mapped[Decimal | None] = mapped_column(Numeric(14, 3))
    validated_at: Mapped[datetime | None]
    __table_args__ = (
        CheckConstraint("progress BETWEEN 0 AND 100", name="progress_range"),
        CheckConstraint(
            "status IN ('a_faire', 'en_cours', 'terminee', 'bloquee')", name="status_valid"
        ),
        CheckConstraint(
            "start_date IS NULL OR end_date IS NULL OR end_date >= start_date", name="dates_order"
        ),
        CheckConstraint("parent_id IS NULL OR parent_id <> id", name="not_own_parent"),
        CheckConstraint(
            "planned_workers IS NULL OR planned_workers BETWEEN 1 AND 500", name="workers_range"
        ),
        CheckConstraint(
            "duration_days IS NULL OR duration_days BETWEEN 0 AND 1000", name="duration_range"
        ),
        CheckConstraint(
            "priority IN ('faible', 'normale', 'elevee', 'urgente')", name="priority_valid"
        ),
        Index("ix_tasks_stage", "stage_id", "position"),
    )

    project_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("projects.id", ondelete="CASCADE"), nullable=False, index=True
    )
    stage_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("project_stages.id", ondelete="CASCADE"), nullable=False
    )
    parent_id: Mapped[uuid.UUID | None] = mapped_column(
        ForeignKey("tasks.id", ondelete="CASCADE"), index=True
    )
    name: Mapped[str] = mapped_column(String(160), nullable=False)
    description: Mapped[str | None] = mapped_column(Text)
    position: Mapped[int] = mapped_column(Integer, nullable=False)
    start_date: Mapped[date | None]
    end_date: Mapped[date | None]
    # Durée en jours ouvrés validée par l'ingénieur ; seule base du chemin critique.
    duration_days: Mapped[Decimal | None] = mapped_column(Numeric(6, 2))
    planned_workers: Mapped[int | None] = mapped_column(Integer)
    progress: Mapped[Decimal] = mapped_column(Numeric(5, 2), nullable=False, server_default="0")
    status: Mapped[str] = mapped_column(String(10), nullable=False, server_default="a_faire")
    priority: Mapped[str] = mapped_column(String(8), nullable=False, server_default="normale")


class TaskDependency(Base):
    """« La tâche task_id dépend de depends_on_id » — sans dépendance circulaire (RG13)."""

    __tablename__ = "task_dependencies"
    __table_args__ = (CheckConstraint("task_id <> depends_on_id", name="not_self"),)

    task_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("tasks.id", ondelete="CASCADE"), primary_key=True
    )
    depends_on_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("tasks.id", ondelete="CASCADE"), primary_key=True, index=True
    )


class ProgressUpdate(UUIDPrimaryKey, CreatedAt, Base):
    """Suivi : chaque modification d'avancement est conservée (RG16)."""

    __tablename__ = "progress_updates"
    measured_quantity: Mapped[Decimal | None] = mapped_column(Numeric(14, 3))
    validated: Mapped[bool] = mapped_column(server_default="false")
    verified: Mapped[bool] = mapped_column(server_default="false")
    source: Mapped[str | None] = mapped_column(String(200))
    __table_args__ = (
        CheckConstraint("progress BETWEEN 0 AND 100", name="progress_range"),
        Index("ix_progress_updates_task", "task_id", "created_at"),
    )

    task_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("tasks.id", ondelete="CASCADE"), nullable=False
    )
    author_id: Mapped[uuid.UUID | None] = mapped_column(ForeignKey("users.id", ondelete="SET NULL"))
    previous_progress: Mapped[Decimal] = mapped_column(Numeric(5, 2), nullable=False)
    progress: Mapped[Decimal] = mapped_column(Numeric(5, 2), nullable=False)
    # Vides pour les saisies antérieures à l'ajout de ces colonnes.
    previous_status: Mapped[str | None] = mapped_column(String(10))
    status: Mapped[str | None] = mapped_column(String(10))
    observation: Mapped[str | None] = mapped_column(String(1000))


class TaskPhoto(UUIDPrimaryKey, CreatedAt, Base):
    __tablename__ = "task_photos"

    task_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("tasks.id", ondelete="CASCADE"), nullable=False, index=True
    )
    file_key: Mapped[str] = mapped_column(String(80), unique=True, nullable=False)
    caption: Mapped[str | None] = mapped_column(String(255))
    uploaded_by_id: Mapped[uuid.UUID | None] = mapped_column(
        ForeignKey("users.id", ondelete="SET NULL")
    )


class Material(UUIDPrimaryKey, Timestamps, Base):
    """Matériau associé au projet ou à une tâche, quantités prévue et utilisée (RG14)."""

    __tablename__ = "materials"
    __table_args__ = (
        CheckConstraint("planned_quantity >= 0", name="planned_positive"),
        CheckConstraint("used_quantity >= 0", name="used_positive"),
        CheckConstraint("unit_price >= 0", name="price_positive"),
    )

    project_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("projects.id", ondelete="CASCADE"), nullable=False, index=True
    )
    task_id: Mapped[uuid.UUID | None] = mapped_column(
        ForeignKey("tasks.id", ondelete="SET NULL"), index=True
    )
    name: Mapped[str] = mapped_column(String(120), nullable=False)
    unit: Mapped[str] = mapped_column(String(20), nullable=False)
    planned_quantity: Mapped[Decimal] = mapped_column(Numeric(14, 3), nullable=False)
    used_quantity: Mapped[Decimal] = mapped_column(
        Numeric(14, 3), nullable=False, server_default="0"
    )
    unit_price: Mapped[Decimal] = mapped_column(Numeric(14, 2), nullable=False)
    note: Mapped[str | None] = mapped_column(Text)


class LaborAssignment(UUIDPrimaryKey, Timestamps, Base):
    """Temps cumulés par ouvrier et tâche. Une pièce ne crée pas une seconde charge."""

    __tablename__ = "labor_assignments"
    task_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("tasks.id", ondelete="RESTRICT"), index=True
    )
    worker: Mapped[str] = mapped_column(String(100))
    qualification: Mapped[str] = mapped_column(String(100))
    unit: Mapped[str] = mapped_column(String(8))
    planned: Mapped[Decimal] = mapped_column(Numeric(10, 2))
    actual: Mapped[Decimal | None] = mapped_column(Numeric(10, 2))
    rate: Mapped[Decimal] = mapped_column(Numeric(14, 2))
    receipt: Mapped[str | None] = mapped_column(String(120))


class HandoverEvent(Base):
    """Journal immuable, numéroté sous verrou du projet. Pièces conservées par version."""

    __tablename__ = "handover_events"
    __table_args__ = (
        Index(
            "uq_handover_final",
            "project_id",
            "version",
            unique=True,
            postgresql_where=text("action = 'final'"),
        ),
    )
    project_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("projects.id", ondelete="CASCADE"), primary_key=True
    )
    revision: Mapped[int] = mapped_column(primary_key=True)
    version: Mapped[int]
    actor_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("users.id", ondelete="RESTRICT"))
    created_at: Mapped[datetime]
    action: Mapped[str] = mapped_column(String(24))
    details: Mapped[dict[str, Any]] = mapped_column(JSONB)
    pdf: Mapped[bytes | None] = mapped_column(deferred=True)
    annex: Mapped[bytes | None] = mapped_column(deferred=True)
