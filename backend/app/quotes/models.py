"""Catalogue des prestations, devis versionnés et lignes de devis."""

from __future__ import annotations

import uuid
from datetime import date, datetime
from decimal import Decimal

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
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.core import clock
from app.db.base import Base, Timestamps, UUIDPrimaryKey

QUOTE_STATUSES = ("brouillon", "envoye", "accepte", "refuse", "revision_demandee", "remplace")


class Service(UUIDPrimaryKey, Timestamps, Base):
    """Prestation du catalogue (désignation, unité, prix indicatif)."""

    __tablename__ = "services"
    __table_args__ = (CheckConstraint("unit_price >= 0", name="price_positive"),)

    designation: Mapped[str] = mapped_column(String(160), unique=True, nullable=False)
    category: Mapped[str] = mapped_column(String(60), nullable=False)
    unit: Mapped[str] = mapped_column(String(20), nullable=False)
    unit_price: Mapped[Decimal] = mapped_column(Numeric(14, 2), nullable=False)
    active: Mapped[bool] = mapped_column(Boolean, nullable=False, server_default="true")


class Quote(UUIDPrimaryKey, Timestamps, Base):
    __tablename__ = "quotes"
    __table_args__ = (
        UniqueConstraint("request_id", "version", name="uq_quotes_request_version"),
        CheckConstraint(
            "status IN ('brouillon', 'envoye', 'accepte', 'refuse', 'revision_demandee', "
            "'remplace')",
            name="status_valid",
        ),
        CheckConstraint("version >= 1", name="version_positive"),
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
    valid_until: Mapped[date | None]
    total: Mapped[Decimal] = mapped_column(Numeric(15, 2), nullable=False, server_default="0")
    notes: Mapped[str | None] = mapped_column(Text)
    client_comment: Mapped[str | None] = mapped_column(String(1000))
    sent_at: Mapped[datetime | None]
    responded_at: Mapped[datetime | None]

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
    """Ligne de devis : montant = quantité × prix unitaire (RG08)."""

    __tablename__ = "quote_lines"
    __table_args__ = (
        CheckConstraint("quantity > 0", name="quantity_positive"),
        CheckConstraint("unit_price >= 0", name="price_positive"),
        CheckConstraint("amount = round(quantity * unit_price, 2)", name="amount_computed"),
    )

    quote_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("quotes.id", ondelete="CASCADE"), nullable=False, index=True
    )
    service_id: Mapped[uuid.UUID | None] = mapped_column(
        ForeignKey("services.id", ondelete="SET NULL")
    )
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
        return self.service.category if self.service else None
