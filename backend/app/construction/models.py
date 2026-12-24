"""Demandes de construction, historique des statuts et études techniques."""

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
    UniqueConstraint,
    text,
)
from sqlalchemy.dialects.postgresql import JSONB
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
    __tablename__ = "demandes_construction"
    house_model: Mapped[str | None] = mapped_column("modele_maison", String(24))
    __table_args__ = (
        *characteristics_checks(),
        CheckConstraint(
            "mode_mise_en_relation IN ('direct', 'open', 'assisted')", name="matching_mode_valid"
        ),
        CheckConstraint(
            "statut_publication IN ('private', 'review', 'published', 'paused', "
            "'closed', 'rejected')",
            name="publication_status_valid",
        ),
        CheckConstraint(f"statut IN {_STATUSES_SQL}", name="status_valid"),
        CheckConstraint(
            "superficie_terrain IS NULL OR superficie_terrain BETWEEN 20 AND 1000000", name="land"
        ),
        CheckConstraint("budget IS NULL OR budget > 0", name="budget_positive"),
        # RG05 : toute demande prise en charge a un ingénieur responsable.
        CheckConstraint(
            "statut IN ('soumise', 'annulee') OR id_ingenieur IS NOT NULL", name="engineer_required"
        ),
        CheckConstraint("statut <> 'soumise' OR id_ingenieur IS NULL", name="submitted_unassigned"),
        Index("ix_requests_client", "id_client", "date_creation"),
        Index("ix_requests_engineer", "id_ingenieur", "statut"),
        Index("ix_requests_status", "statut", "date_creation"),
    )

    matching_mode: Mapped[str] = mapped_column(
        "mode_mise_en_relation", String(16), nullable=False, server_default="direct"
    )
    publication_status: Mapped[str] = mapped_column(
        "statut_publication", String(16), nullable=False, server_default="private"
    )

    number: Mapped[int] = mapped_column(
        "numero", Integer, Identity(start=1), unique=True, nullable=False
    )
    client_id: Mapped[uuid.UUID] = mapped_column(
        "id_client", ForeignKey("utilisateurs.id", ondelete="RESTRICT"), nullable=False
    )
    simulation_id: Mapped[uuid.UUID | None] = mapped_column(
        "id_simulation", ForeignKey("simulations.id", ondelete="SET NULL")
    )
    title: Mapped[str] = mapped_column("titre", String(120), nullable=False)
    description: Mapped[str] = mapped_column(Text, nullable=False)
    address: Mapped[str] = mapped_column("adresse", String(255), nullable=False)
    city: Mapped[str] = mapped_column("ville", String(100), nullable=False)
    land_area: Mapped[Decimal | None] = mapped_column("superficie_terrain", Numeric(12, 2))
    budget: Mapped[Decimal | None] = mapped_column(Numeric(15, 2))
    desired_start: Mapped[date | None] = mapped_column("debut_souhaite")
    status: Mapped[str] = mapped_column(
        "statut", String(16), nullable=False, server_default="soumise"
    )
    engineer_id: Mapped[uuid.UUID | None] = mapped_column(
        "id_ingenieur", ForeignKey("utilisateurs.id", ondelete="RESTRICT")
    )
    assigned_at: Mapped[datetime | None] = mapped_column("date_affectation")
    cancel_reason: Mapped[str | None] = mapped_column("motif_annulation", String(500))
    visit_planned_at: Mapped[datetime | None] = mapped_column("date_visite_prevue")
    visit_completed_at: Mapped[datetime | None] = mapped_column("date_visite_effectuee")

    client: Mapped[User] = relationship(foreign_keys=[client_id], lazy="joined")
    engineer: Mapped[User | None] = relationship(foreign_keys=[engineer_id], lazy="joined")

    @property
    def reference(self) -> str:
        return f"DEM-{self.number:05d}"


class RequestEvent(UUIDPrimaryKey, CreatedAt, Base):
    """Historique des changements de statut d'une demande (traçabilité)."""

    __tablename__ = "evenements_demandes"

    request_id: Mapped[uuid.UUID] = mapped_column(
        "id_demande",
        ForeignKey("demandes_construction.id", ondelete="CASCADE"),
        index=True,
        nullable=False,
    )
    actor_id: Mapped[uuid.UUID | None] = mapped_column(
        "id_acteur", ForeignKey("utilisateurs.id", ondelete="SET NULL")
    )
    from_status: Mapped[str | None] = mapped_column("statut_initial", String(16))
    to_status: Mapped[str] = mapped_column("statut_final", String(16), nullable=False)
    note: Mapped[str | None] = mapped_column(String(500))


class TechnicalStudy(UUIDPrimaryKey, Timestamps, Base):
    """Étude technique d'une demande (0..1). Validée et faisable avant tout devis (RG06)."""

    __tablename__ = "etudes_techniques"
    __table_args__ = (
        CheckConstraint("statut IN ('brouillon', 'validee')", name="status_valid"),
        CheckConstraint(
            "statut = 'brouillon' OR (realisable IS NOT NULL AND date_validation IS NOT NULL)",
            name="validated_complete",
        ),
    )

    request_id: Mapped[uuid.UUID] = mapped_column(
        "id_demande",
        ForeignKey("demandes_construction.id", ondelete="CASCADE"),
        unique=True,
        nullable=False,
    )
    engineer_id: Mapped[uuid.UUID] = mapped_column(
        "id_ingenieur", ForeignKey("utilisateurs.id", ondelete="RESTRICT"), nullable=False
    )
    visit_date: Mapped[date | None] = mapped_column("date_visite")
    soil_type: Mapped[str | None] = mapped_column("type_sol", String(120))
    site_access: Mapped[str | None] = mapped_column("acces_chantier", String(255))
    observations: Mapped[str | None] = mapped_column(Text)
    constraints: Mapped[str | None] = mapped_column("contraintes", Text)
    recommendations: Mapped[str | None] = mapped_column("recommandations", Text)
    feasible: Mapped[bool | None] = mapped_column("realisable")
    status: Mapped[str] = mapped_column(
        "statut", String(10), nullable=False, server_default="brouillon"
    )
    validated_at: Mapped[datetime | None] = mapped_column("date_validation")


class RequestApplication(UUIDPrimaryKey, Timestamps, Base):
    """Candidature privée, conservée après la décision."""

    __tablename__ = "candidatures_demandes"
    __table_args__ = (
        UniqueConstraint("id_demande", "id_ingenieur"),
        CheckConstraint(
            "statut IN ('pending', 'withdrawn', 'selected', 'confirmed', 'rejected')",
            name="status_valid",
        ),
    )
    request_id: Mapped[uuid.UUID] = mapped_column(
        "id_demande", ForeignKey("demandes_construction.id", ondelete="CASCADE"), index=True
    )
    engineer_id: Mapped[uuid.UUID] = mapped_column(
        "id_ingenieur", ForeignKey("utilisateurs.id", ondelete="RESTRICT")
    )
    message: Mapped[str] = mapped_column(String(2000))
    status: Mapped[str] = mapped_column("statut", String(16), server_default="pending")


class RequestAssignment(UUIDPrimaryKey, Timestamps, Base):
    """Une invitation ne donne aucun accès au dossier confidentiel."""

    __tablename__ = "affectations_demandes"
    __table_args__ = (
        CheckConstraint(
            "statut IN ('pending', 'accepted', 'declined', 'expired', 'cancelled', 'legacy')",
            name="status_valid",
        ),
        Index(
            "uq_request_active_assignment",
            "id_demande",
            unique=True,
            postgresql_where=text("statut IN ('pending', 'accepted', 'legacy')"),
        ),
    )
    request_id: Mapped[uuid.UUID] = mapped_column(
        "id_demande", ForeignKey("demandes_construction.id", ondelete="CASCADE"), index=True
    )
    engineer_id: Mapped[uuid.UUID] = mapped_column(
        "id_ingenieur", ForeignKey("utilisateurs.id", ondelete="RESTRICT")
    )
    proposed_by: Mapped[uuid.UUID | None] = mapped_column(
        "propose_par", ForeignKey("utilisateurs.id", ondelete="SET NULL")
    )
    status: Mapped[str] = mapped_column("statut", String(16), server_default="pending")
    expires_at: Mapped[datetime | None] = mapped_column("date_expiration")
    decided_at: Mapped[datetime | None] = mapped_column("date_decision")


class MatchingSettings(Base):
    """Configuration unique, administrée et auditée."""

    __tablename__ = "parametres_mise_en_relation"
    __table_args__ = (
        CheckConstraint("id = 1", name="singleton"),
        CheckConstraint("duree_invitation_heures BETWEEN 1 AND 720", name="invitation_hours_valid"),
        CheckConstraint(
            "proximite BETWEEN 0 AND 1 AND experience BETWEEN 0 AND 1 AND "
            "disponibilite BETWEEN 0 AND 1 AND compatibilite BETWEEN 0 AND 1 AND "
            "evaluations BETWEEN 0 AND 1 AND charge_travail BETWEEN 0 AND 1 AND "
            "abs(proximite + experience + disponibilite + compatibilite + "
            "evaluations + charge_travail - 1) "
            "< 0.000001",
            name="weights_valid",
        ),
    )
    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    invitation_hours: Mapped[int] = mapped_column(
        "duree_invitation_heures", Integer, server_default="72"
    )
    automatic_publication: Mapped[bool] = mapped_column(
        "publication_automatique", server_default="true"
    )
    proximity: Mapped[float] = mapped_column("proximite", server_default="0.25")
    experience: Mapped[float] = mapped_column(server_default="0.20")
    availability: Mapped[float] = mapped_column("disponibilite", server_default="0.20")
    compatibility: Mapped[float] = mapped_column("compatibilite", server_default="0.15")
    ratings: Mapped[float] = mapped_column("evaluations", server_default="0.10")
    workload: Mapped[float] = mapped_column("charge_travail", server_default="0.10")


class OpportunityFavorite(CreatedAt, Base):
    __tablename__ = "opportunites_favorites"
    request_id: Mapped[uuid.UUID] = mapped_column(
        "id_demande", ForeignKey("demandes_construction.id", ondelete="CASCADE"), primary_key=True
    )
    engineer_id: Mapped[uuid.UUID] = mapped_column(
        "id_ingenieur", ForeignKey("utilisateurs.id", ondelete="CASCADE"), primary_key=True
    )


class MatchingMessage(UUIDPrimaryKey, CreatedAt, Base):
    """Échanges privés avant prise en charge, séparés du dossier technique."""

    __tablename__ = "messages_mise_en_relation"
    request_id: Mapped[uuid.UUID] = mapped_column(
        "id_demande", ForeignKey("demandes_construction.id", ondelete="CASCADE"), index=True
    )
    engineer_id: Mapped[uuid.UUID] = mapped_column(
        "id_ingenieur", ForeignKey("utilisateurs.id", ondelete="RESTRICT")
    )
    author_id: Mapped[uuid.UUID] = mapped_column(
        "id_auteur", ForeignKey("utilisateurs.id", ondelete="RESTRICT")
    )
    body: Mapped[str] = mapped_column("corps", String(2000))


class OpportunityReport(UUIDPrimaryKey, CreatedAt, Base):
    __tablename__ = "signalements_opportunites"
    __table_args__ = (UniqueConstraint("id_demande", "id_auteur_signalement"),)
    request_id: Mapped[uuid.UUID] = mapped_column(
        "id_demande", ForeignKey("demandes_construction.id", ondelete="CASCADE")
    )
    reporter_id: Mapped[uuid.UUID] = mapped_column(
        "id_auteur_signalement", ForeignKey("utilisateurs.id", ondelete="RESTRICT")
    )
    reason: Mapped[str] = mapped_column("motif", String(2000))
    resolved_at: Mapped[datetime | None] = mapped_column("date_resolution")


class AssignmentScenario(UUIDPrimaryKey, CreatedAt, Base):
    __tablename__ = "scenarios_affectation"
    author_id: Mapped[uuid.UUID | None] = mapped_column(
        "id_auteur", ForeignKey("utilisateurs.id", ondelete="SET NULL")
    )
    applied_by_id: Mapped[uuid.UUID | None] = mapped_column(
        "id_applicateur", ForeignKey("utilisateurs.id", ondelete="SET NULL")
    )
    applied_at: Mapped[datetime | None] = mapped_column("date_application")
    snapshot: Mapped[dict[str, Any]] = mapped_column("instantane", JSONB)
    result: Mapped[dict[str, Any]] = mapped_column("resultat", JSONB)
