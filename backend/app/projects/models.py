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

from app.core import clock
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

    __tablename__ = "projets"
    __table_args__ = (
        CheckConstraint(
            "statut IN ('planifie', 'en_cours', 'suspendu', 'termine', "
            "'receptionne', 'cloture', 'annule')",
            name="status_valid",
        ),
        CheckConstraint("avancement BETWEEN 0 AND 100", name="progress_range"),
        CheckConstraint(
            "(statut = 'annule') = (date_annulation IS NOT NULL) AND "
            "(statut <> 'annule' OR (date_debut_reelle IS NULL "
            "AND motif_annulation IS NOT NULL))",
            name="cancelled_consistent",
        ),
        CheckConstraint(
            "statut <> 'cloture' OR date_validation_reception IS NOT NULL",
            name="closure_after_reception",
        ),
        Index("ix_projects_client", "id_client"),
        Index("ix_projects_engineer", "id_ingenieur", "statut"),
    )

    number: Mapped[int] = mapped_column(
        "numero", Integer, Identity(start=1), unique=True, nullable=False
    )
    request_id: Mapped[uuid.UUID] = mapped_column(
        "id_demande",
        ForeignKey("demandes_construction.id", ondelete="RESTRICT"),
        unique=True,
        nullable=False,
    )
    quote_id: Mapped[uuid.UUID] = mapped_column(
        "id_devis", ForeignKey("devis.id", ondelete="RESTRICT"), unique=True, nullable=False
    )
    client_id: Mapped[uuid.UUID] = mapped_column(
        "id_client", ForeignKey("utilisateurs.id", ondelete="RESTRICT"), nullable=False
    )
    engineer_id: Mapped[uuid.UUID] = mapped_column(
        "id_ingenieur", ForeignKey("utilisateurs.id", ondelete="RESTRICT"), nullable=False
    )
    name: Mapped[str] = mapped_column("nom", String(120), nullable=False)
    budget: Mapped[Decimal] = mapped_column(Numeric(15, 2), nullable=False)
    status: Mapped[str] = mapped_column(
        "statut", String(12), nullable=False, server_default="planifie"
    )
    progress: Mapped[Decimal] = mapped_column(
        "avancement", Numeric(5, 2), nullable=False, server_default="0"
    )
    start_date: Mapped[date | None] = mapped_column("date_debut")
    planned_end_date: Mapped[date | None] = mapped_column("date_fin_prevue")
    workforce_capacity: Mapped[int | None] = mapped_column("capacite_main_oeuvre")
    baseline_end_date: Mapped[date | None] = mapped_column("date_fin_reference")
    # Échéance promise au client (devis, puis avenants). Le planning ne la modifie jamais.
    contract_end_date: Mapped[date | None] = mapped_column("date_fin_contractuelle")
    actual_start_date: Mapped[date | None] = mapped_column("date_debut_reelle")
    actual_end_date: Mapped[date | None] = mapped_column("date_fin_reelle")
    handover: Mapped[dict[str, Any]] = mapped_column("reception", JSONB, server_default="{}")
    reception_validated_at: Mapped[datetime | None] = mapped_column("date_validation_reception")
    reception_note: Mapped[str | None] = mapped_column("note_reception", String(1000))
    closed_at: Mapped[datetime | None] = mapped_column("date_cloture")
    cancelled_at: Mapped[datetime | None] = mapped_column("date_annulation")
    cancellation_reason: Mapped[str | None] = mapped_column("motif_annulation", String(1000))

    client: Mapped[User] = relationship(foreign_keys=[client_id], lazy="joined")
    engineer: Mapped[User] = relationship(foreign_keys=[engineer_id], lazy="joined")

    @property
    def reference(self) -> str:
        return f"PRJ-{self.number:05d}"


class Stage(UUIDPrimaryKey, Timestamps, Base):
    """Étape d'un projet (RG12)."""

    __tablename__ = "etapes_projet"
    start_override: Mapped[date | None] = mapped_column("debut_souhaite")
    duration_days: Mapped[Decimal | None] = mapped_column("duree_cible_jours", Numeric(6, 2))
    description: Mapped[str | None] = mapped_column(Text)
    work_kind: Mapped[str] = mapped_column("type_travaux", String(16), server_default="work")
    __table_args__ = (CheckConstraint("avancement BETWEEN 0 AND 100", name="progress_range"),)

    project_id: Mapped[uuid.UUID] = mapped_column(
        "id_projet", ForeignKey("projets.id", ondelete="CASCADE"), nullable=False, index=True
    )
    name: Mapped[str] = mapped_column("nom", String(120), nullable=False)
    position: Mapped[int] = mapped_column(Integer, nullable=False)
    progress: Mapped[Decimal] = mapped_column(
        "avancement", Numeric(5, 2), nullable=False, server_default="0"
    )


class Task(UUIDPrimaryKey, Timestamps, Base):
    """Tâche d'une étape ; une sous-tâche a un parent dans la même étape (RG12, RG13)."""

    __tablename__ = "taches"
    work_kind: Mapped[str] = mapped_column("type_travaux", String(16), server_default="work")
    archive_reason: Mapped[str | None] = mapped_column("motif_archivage", String(500))
    quote_line_id: Mapped[uuid.UUID | None] = mapped_column(
        "id_ligne_devis", ForeignKey("lignes_devis.id", ondelete="RESTRICT")
    )
    responsible_name: Mapped[str | None] = mapped_column("responsable_chantier", String(120))
    initial_quantity: Mapped[Decimal | None] = mapped_column("quantite_initiale", Numeric(14, 3))
    initial_unit: Mapped[str | None] = mapped_column("unite_initiale", String(20))
    baseline_days: Mapped[Decimal | None] = mapped_column("duree_reference_jours", Numeric(6, 2))
    baseline_start: Mapped[date | None] = mapped_column("debut_reference")
    baseline_end: Mapped[date | None] = mapped_column("fin_reference")
    target_quantity: Mapped[Decimal | None] = mapped_column("quantite_cible", Numeric(14, 3))
    unit: Mapped[str | None] = mapped_column("unite", String(20))
    measured_quantity: Mapped[Decimal | None] = mapped_column("quantite_mesuree", Numeric(14, 3))
    validated_at: Mapped[datetime | None] = mapped_column("date_validation")
    __table_args__ = (
        CheckConstraint("avancement BETWEEN 0 AND 100", name="progress_range"),
        CheckConstraint(
            "statut IN ('a_faire', 'en_cours', 'terminee', 'bloquee')", name="status_valid"
        ),
        CheckConstraint(
            "date_debut IS NULL OR date_fin IS NULL OR date_fin >= date_debut", name="dates_order"
        ),
        CheckConstraint("id_parent IS NULL OR id_parent <> id", name="not_own_parent"),
        CheckConstraint(
            "effectif_prevu IS NULL OR effectif_prevu BETWEEN 1 AND 500", name="workers_range"
        ),
        CheckConstraint(
            "duree_jours IS NULL OR duree_jours BETWEEN 0 AND 1000", name="duration_range"
        ),
        CheckConstraint(
            "priorite IN ('faible', 'normale', 'elevee', 'urgente')", name="priority_valid"
        ),
        Index("ix_tasks_stage", "id_etape", "position"),
    )

    project_id: Mapped[uuid.UUID] = mapped_column(
        "id_projet", ForeignKey("projets.id", ondelete="CASCADE"), nullable=False, index=True
    )
    stage_id: Mapped[uuid.UUID] = mapped_column(
        "id_etape", ForeignKey("etapes_projet.id", ondelete="CASCADE"), nullable=False
    )
    parent_id: Mapped[uuid.UUID | None] = mapped_column(
        "id_parent", ForeignKey("taches.id", ondelete="CASCADE"), index=True
    )
    name: Mapped[str] = mapped_column("nom", String(160), nullable=False)
    description: Mapped[str | None] = mapped_column(Text)
    position: Mapped[int] = mapped_column(Integer, nullable=False)
    start_date: Mapped[date | None] = mapped_column("date_debut")
    end_date: Mapped[date | None] = mapped_column("date_fin")
    # Durée en jours ouvrés validée par l'ingénieur ; seule base du chemin critique.
    duration_days: Mapped[Decimal | None] = mapped_column("duree_jours", Numeric(6, 2))
    planned_workers: Mapped[int | None] = mapped_column("effectif_prevu", Integer)
    progress: Mapped[Decimal] = mapped_column(
        "avancement", Numeric(5, 2), nullable=False, server_default="0"
    )
    status: Mapped[str] = mapped_column(
        "statut", String(10), nullable=False, server_default="a_faire"
    )
    priority: Mapped[str] = mapped_column(
        "priorite", String(8), nullable=False, server_default="normale"
    )


class TaskDependency(Base):
    """« La tâche task_id dépend de depends_on_id » — sans dépendance circulaire (RG13)."""

    __tablename__ = "dependances_taches"
    __table_args__ = (CheckConstraint("id_tache <> id_tache_precedente", name="not_self"),)

    task_id: Mapped[uuid.UUID] = mapped_column(
        "id_tache", ForeignKey("taches.id", ondelete="CASCADE"), primary_key=True
    )
    depends_on_id: Mapped[uuid.UUID] = mapped_column(
        "id_tache_precedente",
        ForeignKey("taches.id", ondelete="CASCADE"),
        primary_key=True,
        index=True,
    )


class ProgressUpdate(UUIDPrimaryKey, CreatedAt, Base):
    """Suivi : chaque modification d'avancement est conservée (RG16)."""

    __tablename__ = "mises_a_jour_avancement"
    available_on: Mapped[date | None] = mapped_column("reprise_possible")
    # Jour du constat sur le chantier ; `created_at` garde l'heure de la saisie.
    observed_on: Mapped[date] = mapped_column("date_constat", default=clock.today)
    delay: Mapped[bool | None] = mapped_column("retard_signale")
    measured_quantity: Mapped[Decimal | None] = mapped_column("quantite_mesuree", Numeric(14, 3))
    validated: Mapped[bool] = mapped_column("valide", server_default="false")
    verified: Mapped[bool] = mapped_column("verifie", server_default="false")
    source: Mapped[str | None] = mapped_column(String(200))
    __table_args__ = (
        CheckConstraint("avancement BETWEEN 0 AND 100", name="progress_range"),
        Index("ix_progress_updates_task", "id_tache", "date_creation"),
    )

    task_id: Mapped[uuid.UUID] = mapped_column(
        "id_tache", ForeignKey("taches.id", ondelete="CASCADE"), nullable=False
    )
    author_id: Mapped[uuid.UUID | None] = mapped_column(
        "id_auteur", ForeignKey("utilisateurs.id", ondelete="SET NULL")
    )
    previous_progress: Mapped[Decimal] = mapped_column(
        "avancement_precedent", Numeric(5, 2), nullable=False
    )
    progress: Mapped[Decimal] = mapped_column("avancement", Numeric(5, 2), nullable=False)
    # Vides pour les saisies antérieures à l'ajout de ces colonnes.
    previous_status: Mapped[str | None] = mapped_column("statut_precedent", String(10))
    status: Mapped[str | None] = mapped_column("statut", String(10))
    observation: Mapped[str | None] = mapped_column(String(1000))


class TaskPhoto(UUIDPrimaryKey, CreatedAt, Base):
    __tablename__ = "photos_taches"

    task_id: Mapped[uuid.UUID] = mapped_column(
        "id_tache", ForeignKey("taches.id", ondelete="CASCADE"), nullable=False, index=True
    )
    file_key: Mapped[str] = mapped_column("cle_fichier", String(80), unique=True, nullable=False)
    caption: Mapped[str | None] = mapped_column("legende", String(255))
    uploaded_by_id: Mapped[uuid.UUID | None] = mapped_column(
        "id_auteur_depot", ForeignKey("utilisateurs.id", ondelete="SET NULL")
    )


class Material(UUIDPrimaryKey, Timestamps, Base):
    """Matériau associé au projet ou à une tâche, quantités prévue et utilisée (RG14)."""

    __tablename__ = "materiaux"
    __table_args__ = (
        CheckConstraint("quantite_prevue >= 0", name="planned_positive"),
        CheckConstraint("quantite_utilisee >= 0", name="used_positive"),
        CheckConstraint("prix_unitaire >= 0", name="price_positive"),
    )

    project_id: Mapped[uuid.UUID] = mapped_column(
        "id_projet", ForeignKey("projets.id", ondelete="CASCADE"), nullable=False, index=True
    )
    task_id: Mapped[uuid.UUID | None] = mapped_column(
        "id_tache", ForeignKey("taches.id", ondelete="SET NULL"), index=True
    )
    name: Mapped[str] = mapped_column("nom", String(120), nullable=False)
    unit: Mapped[str] = mapped_column("unite", String(20), nullable=False)
    planned_quantity: Mapped[Decimal] = mapped_column(
        "quantite_prevue", Numeric(14, 3), nullable=False
    )
    used_quantity: Mapped[Decimal] = mapped_column(
        "quantite_utilisee", Numeric(14, 3), nullable=False, server_default="0"
    )
    unit_price: Mapped[Decimal] = mapped_column("prix_unitaire", Numeric(14, 2), nullable=False)
    note: Mapped[str | None] = mapped_column(Text)


class LaborAssignment(UUIDPrimaryKey, Timestamps, Base):
    """Temps cumulés par ouvrier et tâche. Une pièce ne crée pas une seconde charge."""

    __tablename__ = "affectations_main_oeuvre"
    task_id: Mapped[uuid.UUID] = mapped_column(
        "id_tache", ForeignKey("taches.id", ondelete="RESTRICT"), index=True
    )
    worker: Mapped[str] = mapped_column("ouvrier", String(100))
    qualification: Mapped[str] = mapped_column(String(100))
    unit: Mapped[str] = mapped_column("unite", String(8))
    planned: Mapped[Decimal] = mapped_column("prevu", Numeric(10, 2))
    actual: Mapped[Decimal | None] = mapped_column("reel", Numeric(10, 2))
    rate: Mapped[Decimal] = mapped_column("tarif", Numeric(14, 2))
    receipt: Mapped[str | None] = mapped_column("justificatif", String(120))


class HandoverEvent(Base):
    """Journal immuable, numéroté sous verrou du projet. Pièces conservées par version."""

    __tablename__ = "evenements_reception"
    __table_args__ = (
        Index(
            "uq_handover_final",
            "id_projet",
            "version",
            unique=True,
            postgresql_where=text("action = 'final'"),
        ),
    )
    project_id: Mapped[uuid.UUID] = mapped_column(
        "id_projet", ForeignKey("projets.id", ondelete="CASCADE"), primary_key=True
    )
    revision: Mapped[int] = mapped_column(primary_key=True)
    version: Mapped[int]
    actor_id: Mapped[uuid.UUID] = mapped_column(
        "id_acteur", ForeignKey("utilisateurs.id", ondelete="RESTRICT")
    )
    created_at: Mapped[datetime] = mapped_column("date_creation")
    action: Mapped[str] = mapped_column(String(24))
    details: Mapped[dict[str, Any]] = mapped_column(JSONB)
    pdf: Mapped[bytes | None] = mapped_column(deferred=True)
    annex: Mapped[bytes | None] = mapped_column("annexe", deferred=True)


class PlanningScenario(UUIDPrimaryKey, CreatedAt, Base):
    """Instantané du planning et proposition immuable, hors des prédictions ML."""

    __tablename__ = "scenarios_planification"
    project_id: Mapped[uuid.UUID] = mapped_column(
        "id_projet", ForeignKey("projets.id", ondelete="CASCADE"), index=True
    )
    author_id: Mapped[uuid.UUID | None] = mapped_column(
        "id_auteur", ForeignKey("utilisateurs.id", ondelete="SET NULL")
    )
    applied_by_id: Mapped[uuid.UUID | None] = mapped_column(
        "id_applicateur", ForeignKey("utilisateurs.id", ondelete="SET NULL")
    )
    applied_at: Mapped[datetime | None] = mapped_column("date_application")
    snapshot: Mapped[dict[str, Any]] = mapped_column("instantane", JSONB)
    parameters: Mapped[dict[str, Any]] = mapped_column("parametres", JSONB)
    result: Mapped[dict[str, Any]] = mapped_column("resultat", JSONB)
