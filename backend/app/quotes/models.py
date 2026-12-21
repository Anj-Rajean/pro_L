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
    __table_args__ = (CheckConstraint("unit_price >= 0", name="price_positive"),)

    designation: Mapped[str] = mapped_column(String(160), unique=True, nullable=False)
    category: Mapped[str] = mapped_column(String(60), nullable=False)
    unit: Mapped[str] = mapped_column(String(20), nullable=False)
    unit_price: Mapped[Decimal] = mapped_column(Numeric(14, 2), nullable=False)
    active: Mapped[bool] = mapped_column(Boolean, nullable=False, server_default="true")


class QuoteSettings(Base):
    __tablename__ = "quote_settings"
    __table_args__ = (
        CheckConstraint("id = 1", name="singleton"),
        CheckConstraint("default_tax_rate BETWEEN 0 AND 100", name="tax_range"),
    )
    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    default_tax_rate: Mapped[Decimal | None] = mapped_column(Numeric(5, 2))


class Quote(UUIDPrimaryKey, Timestamps, Base):
    __tablename__ = "quotes"
    __table_args__ = (
        UniqueConstraint("request_id", "version", name="uq_quotes_request_version"),
        CheckConstraint(
            "status IN ('brouillon', 'envoye', 'accepte', 'refuse', 'revision_demandee', "
            "'remplace', 'retire')",
            name="status_valid",
        ),
        CheckConstraint("version >= 1", name="version_positive"),
        CheckConstraint("tax_rate BETWEEN 0 AND 100", name="tax_rate_range"),
        CheckConstraint(
            "discount_kind IN ('percent', 'amount') AND deposit_kind IN ('percent', 'amount') "
            "AND discount_value >= 0 AND deposit_value >= 0",
            name="adjustments_valid",
        ),
        CheckConstraint("total >= 0", name="total_positive"),
        CheckConstraint("status = 'brouillon' OR sent_at IS NOT NULL", name="sent_consistent"),
        # RG07 : une seule version acceptée par demande.
        Index(
            "uq_quotes_one_accepted",
            "request_id",
            unique=True,
            postgresql_where=text("status = 'accepte'"),
        ),
    )

    request_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("construction_requests.id", ondelete="CASCADE"), nullable=False, index=True
    )
    version: Mapped[int] = mapped_column(Integer, nullable=False)
    engineer_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("users.id", ondelete="RESTRICT"), nullable=False
    )
    status: Mapped[str] = mapped_column(String(20), nullable=False, server_default="brouillon")
    review_state: Mapped[str] = mapped_column(
        String(20), nullable=False, server_default="brouillon"
    )
    valid_until: Mapped[date | None]
    total: Mapped[Decimal] = mapped_column(Numeric(15, 2), nullable=False, server_default="0")
    notes: Mapped[str | None] = mapped_column(Text)
    tax_rate: Mapped[Decimal | None] = mapped_column(Numeric(5, 2))
    discount_kind: Mapped[str] = mapped_column(String(7), nullable=False, server_default="percent")
    discount_value: Mapped[Decimal] = mapped_column(
        Numeric(15, 2), nullable=False, server_default="0"
    )
    deposit_kind: Mapped[str] = mapped_column(String(7), nullable=False, server_default="percent")
    deposit_value: Mapped[Decimal] = mapped_column(
        Numeric(15, 2), nullable=False, server_default="0"
    )
    financials: Mapped[dict[str, Any] | None] = mapped_column(JSONB)
    details: Mapped[dict[str, Any] | None] = mapped_column(JSONB)
    proposed_start: Mapped[date | None]
    proposed_end: Mapped[date | None]
    client_comment: Mapped[str | None] = mapped_column(String(1000))
    sent_at: Mapped[datetime | None]
    responded_at: Mapped[datetime | None]

    lots: Mapped[list[str]] = mapped_column(JSONB, server_default="[]")
    terms: Mapped[dict[str, str]] = mapped_column(JSONB, server_default="{}")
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

    __tablename__ = "quote_lines"
    __table_args__ = (
        CheckConstraint("quantity > 0", name="quantity_positive"),
        CheckConstraint("unit_price >= 0", name="price_positive"),
        CheckConstraint(
            """discount_value >= 0 AND amount >= 0 AND
        ((discount_kind = 'percent' AND discount_value <= 100 AND
          amount = round(quantity * unit_price * (1 - discount_value / 100), 2))
         OR (discount_kind = 'amount' AND discount_value <= quantity * unit_price AND
          amount = round(quantity * unit_price - discount_value, 2)))""",
            name="amount_computed",
        ),
    )

    quote_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("quotes.id", ondelete="CASCADE"), nullable=False, index=True
    )
    service_id: Mapped[uuid.UUID | None] = mapped_column(
        ForeignKey("services.id", ondelete="SET NULL")
    )
    description: Mapped[str] = mapped_column(String(1000), server_default="")
    discount_kind: Mapped[str] = mapped_column(String(7), server_default="percent")
    discount_value: Mapped[Decimal] = mapped_column(Numeric(15, 2), server_default="0")
    prediction_id: Mapped[uuid.UUID | None] = mapped_column(
        ForeignKey("quote_predictions.id", ondelete="RESTRICT")
    )
    prediction_code: Mapped[str | None] = mapped_column(String(80))
    lot: Mapped[str | None] = mapped_column(String(60))
    position: Mapped[int] = mapped_column(Integer, nullable=False)
    designation: Mapped[str] = mapped_column(String(160), nullable=False)
    unit: Mapped[str] = mapped_column(String(20), nullable=False)
    quantity: Mapped[Decimal] = mapped_column(Numeric(12, 3), nullable=False)
    unit_price: Mapped[Decimal] = mapped_column(Numeric(14, 2), nullable=False)
    amount: Mapped[Decimal] = mapped_column(Numeric(15, 2), nullable=False)

    service: Mapped[Service | None] = relationship(lazy="joined")

    @property
    def category(self) -> str | None:
        """Lot de la prestation ; vide pour une ligne saisie hors catalogue."""
        return self.lot or (self.service.category if self.service else None)


class QuotePrediction(UUIDPrimaryKey, CreatedAt, Base):
    """Chiffrage d'étude interne, indépendant des lignes commerciales."""

    __tablename__ = "quote_predictions"
    study_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("technical_studies.id", ondelete="CASCADE"), index=True
    )
    engineer_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("users.id", ondelete="RESTRICT"))
    parameters: Mapped[dict[str, Any]] = mapped_column(JSONB)
    result: Mapped[dict[str, Any]] = mapped_column(JSONB)


class QuoteAmendment(UUIDPrimaryKey, CreatedAt, Base):
    __tablename__ = "quote_amendments"
    __table_args__ = (
        CheckConstraint("status IN ('envoye', 'accepte', 'refuse')", name="status_valid"),
        Index(
            "uq_amendment_pending",
            "quote_id",
            unique=True,
            postgresql_where=text("status = 'envoye'"),
        ),
    )
    quote_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("quotes.id", ondelete="RESTRICT"), index=True
    )
    engineer_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("users.id", ondelete="RESTRICT"))
    description: Mapped[str] = mapped_column(String(2000))
    amount_ht: Mapped[Decimal] = mapped_column(Numeric(15, 2))
    proposed_end: Mapped[date | None]
    status: Mapped[str] = mapped_column(String(10))
    responded_at: Mapped[datetime | None]
