"""Catalogue des prestations, devis versionnés et lignes de devis."""

from __future__ import annotations

import uuid
from datetime import date, datetime
from decimal import Decimal
from typing import Any

from sqlalchemy import (
    Boolean,
    CheckConstraint,
    ForeignKey,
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

from app.core import clock
from app.db.base import Base, CreatedAt, Timestamps, UUIDPrimaryKey

QUOTE_STATUSES = (
    "brouillon",
    "envoye",
    "accepte",
    "refuse",
    "revision_demandee",
    "remplace",
    "retire",
)


class Service(UUIDPrimaryKey, Timestamps, Base):
    """Prestation du catalogue (désignation, unité, prix indicatif)."""

    __tablename__ = "services"
    __table_args__ = (CheckConstraint("prix_unitaire >= 0", name="price_positive"),)

    designation: Mapped[str] = mapped_column(String(160), unique=True, nullable=False)
    category: Mapped[str] = mapped_column("categorie", String(60), nullable=False)
    unit: Mapped[str] = mapped_column("unite", String(20), nullable=False)
    unit_price: Mapped[Decimal] = mapped_column("prix_unitaire", Numeric(14, 2), nullable=False)
    active: Mapped[bool] = mapped_column("actif", Boolean, nullable=False, server_default="true")


class QuoteSettings(Base):
    __tablename__ = "parametres_devis"
    __table_args__ = (
        CheckConstraint("id = 1", name="singleton"),
        CheckConstraint("taux_taxe_par_defaut BETWEEN 0 AND 100", name="tax_range"),
    )
    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    default_tax_rate: Mapped[Decimal | None] = mapped_column("taux_taxe_par_defaut", Numeric(5, 2))


class Quote(UUIDPrimaryKey, Timestamps, Base):
    __tablename__ = "devis"
    __table_args__ = (
        UniqueConstraint("id_demande", "version", name="uq_quotes_request_version"),
        CheckConstraint(
            "statut IN ('brouillon', 'envoye', 'accepte', 'refuse', 'revision_demandee', "
            "'remplace', 'retire')",
            name="status_valid",
        ),
        CheckConstraint("version >= 1", name="version_positive"),
        CheckConstraint("taux_taxe BETWEEN 0 AND 100", name="tax_rate_range"),
        CheckConstraint(
            "type_remise IN ('percent', 'amount') AND type_acompte IN ('percent', 'amount') "
            "AND valeur_remise >= 0 AND valeur_acompte >= 0",
            name="adjustments_valid",
        ),
        CheckConstraint("total >= 0", name="total_positive"),
        CheckConstraint("statut = 'brouillon' OR date_envoi IS NOT NULL", name="sent_consistent"),
        # RG07 : une seule version acceptée par demande.
        Index(
            "uq_quotes_one_accepted",
            "id_demande",
            unique=True,
            postgresql_where=text("statut = 'accepte'"),
        ),
    )

    request_id: Mapped[uuid.UUID] = mapped_column(
        "id_demande",
        ForeignKey("demandes_construction.id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    )
    version: Mapped[int] = mapped_column(Integer, nullable=False)
    engineer_id: Mapped[uuid.UUID] = mapped_column(
        "id_ingenieur", ForeignKey("utilisateurs.id", ondelete="RESTRICT"), nullable=False
    )
    status: Mapped[str] = mapped_column(
        "statut", String(20), nullable=False, server_default="brouillon"
    )
    review_state: Mapped[str] = mapped_column(
        "etat_examen", String(20), nullable=False, server_default="brouillon"
    )
    valid_until: Mapped[date | None] = mapped_column("valide_jusqu_au")
    total: Mapped[Decimal] = mapped_column(Numeric(15, 2), nullable=False, server_default="0")
    notes: Mapped[str | None] = mapped_column(Text)
    tax_rate: Mapped[Decimal | None] = mapped_column("taux_taxe", Numeric(5, 2))
    discount_kind: Mapped[str] = mapped_column(
        "type_remise", String(7), nullable=False, server_default="percent"
    )
    discount_value: Mapped[Decimal] = mapped_column(
        "valeur_remise", Numeric(15, 2), nullable=False, server_default="0"
    )
    deposit_kind: Mapped[str] = mapped_column(
        "type_acompte", String(7), nullable=False, server_default="percent"
    )
    deposit_value: Mapped[Decimal] = mapped_column(
        "valeur_acompte", Numeric(15, 2), nullable=False, server_default="0"
    )
    financials: Mapped[dict[str, Any] | None] = mapped_column("donnees_financieres", JSONB)
    details: Mapped[dict[str, Any] | None] = mapped_column(JSONB)
    proposed_start: Mapped[date | None] = mapped_column("debut_propose")
    proposed_end: Mapped[date | None] = mapped_column("fin_proposee")
    client_comment: Mapped[str | None] = mapped_column("commentaire_client", String(1000))
    sent_at: Mapped[datetime | None] = mapped_column("date_envoi")
    responded_at: Mapped[datetime | None] = mapped_column("date_reponse")

    lots: Mapped[list[str]] = mapped_column(JSONB, server_default="[]")
    terms: Mapped[dict[str, str]] = mapped_column("conditions", JSONB, server_default="{}")
    amendments: Mapped[list[QuoteAmendment]] = relationship(
        order_by="QuoteAmendment.created_at", lazy="selectin"
    )
    lines: Mapped[list[QuoteLine]] = relationship(
        order_by="QuoteLine.position", cascade="all, delete-orphan", lazy="selectin"
    )

    @property
    def is_expired(self) -> bool:
        """Transmis, sans réponse, et date de validité dépassée."""
        return (
            self.status == "envoye"
            and self.valid_until is not None
            and self.valid_until < clock.today()
        )


class QuoteLine(UUIDPrimaryKey, Base):
    """Ligne de devis : montant net HT après remise, arrondi au centime."""

    __tablename__ = "lignes_devis"
    __table_args__ = (
        CheckConstraint("quantite > 0", name="quantity_positive"),
        CheckConstraint("prix_unitaire >= 0", name="price_positive"),
        CheckConstraint(
            """valeur_remise >= 0 AND montant >= 0 AND
        ((type_remise = 'percent' AND valeur_remise <= 100 AND
          montant = round(quantite * prix_unitaire * (1 - valeur_remise / 100), 2))
         OR (type_remise = 'amount' AND valeur_remise <= quantite * prix_unitaire AND
          montant = round(quantite * prix_unitaire - valeur_remise, 2)))""",
            name="amount_computed",
        ),
    )

    quote_id: Mapped[uuid.UUID] = mapped_column(
        "id_devis", ForeignKey("devis.id", ondelete="CASCADE"), nullable=False, index=True
    )
    service_id: Mapped[uuid.UUID | None] = mapped_column(
        "id_service", ForeignKey("services.id", ondelete="SET NULL")
    )
    description: Mapped[str] = mapped_column(String(1000), server_default="")
    discount_kind: Mapped[str] = mapped_column("type_remise", String(7), server_default="percent")
    discount_value: Mapped[Decimal] = mapped_column(
        "valeur_remise", Numeric(15, 2), server_default="0"
    )
    prediction_id: Mapped[uuid.UUID | None] = mapped_column(
        "id_prediction", ForeignKey("predictions_devis.id", ondelete="RESTRICT")
    )
    prediction_code: Mapped[str | None] = mapped_column("code_prediction", String(80))
    lot: Mapped[str | None] = mapped_column(String(60))
    position: Mapped[int] = mapped_column(Integer, nullable=False)
    designation: Mapped[str] = mapped_column(String(160), nullable=False)
    unit: Mapped[str] = mapped_column("unite", String(20), nullable=False)
    quantity: Mapped[Decimal] = mapped_column("quantite", Numeric(12, 3), nullable=False)
    unit_price: Mapped[Decimal] = mapped_column("prix_unitaire", Numeric(14, 2), nullable=False)
    amount: Mapped[Decimal] = mapped_column("montant", Numeric(15, 2), nullable=False)

    service: Mapped[Service | None] = relationship(lazy="joined")

    @property
    def category(self) -> str | None:
        """Lot de la prestation ; vide pour une ligne saisie hors catalogue."""
        return self.lot or (self.service.category if self.service else None)


class QuotePrediction(UUIDPrimaryKey, CreatedAt, Base):
    """Chiffrage d'étude interne, indépendant des lignes commerciales."""

    __tablename__ = "predictions_devis"
    study_id: Mapped[uuid.UUID] = mapped_column(
        "id_etude", ForeignKey("etudes_techniques.id", ondelete="CASCADE"), index=True
    )
    engineer_id: Mapped[uuid.UUID] = mapped_column(
        "id_ingenieur", ForeignKey("utilisateurs.id", ondelete="RESTRICT")
    )
    parameters: Mapped[dict[str, Any]] = mapped_column("parametres", JSONB)
    result: Mapped[dict[str, Any]] = mapped_column("resultat", JSONB)


class QuoteAmendment(UUIDPrimaryKey, CreatedAt, Base):
    __tablename__ = "avenants_devis"
    __table_args__ = (
        CheckConstraint("statut IN ('envoye', 'accepte', 'refuse')", name="status_valid"),
        Index(
            "uq_amendment_pending",
            "id_devis",
            unique=True,
            postgresql_where=text("statut = 'envoye'"),
        ),
    )
    quote_id: Mapped[uuid.UUID] = mapped_column(
        "id_devis", ForeignKey("devis.id", ondelete="RESTRICT"), index=True
    )
    engineer_id: Mapped[uuid.UUID] = mapped_column(
        "id_ingenieur", ForeignKey("utilisateurs.id", ondelete="RESTRICT")
    )
    description: Mapped[str] = mapped_column(String(2000))
    amount_ht: Mapped[Decimal] = mapped_column("montant_ht", Numeric(15, 2))
    proposed_end: Mapped[date | None] = mapped_column("fin_proposee")
    status: Mapped[str] = mapped_column("statut", String(10))
    responded_at: Mapped[datetime | None] = mapped_column("date_reponse")
