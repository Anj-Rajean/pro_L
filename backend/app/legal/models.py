"""Documents juridiques versionnés, acceptations et choix de confidentialité."""

from __future__ import annotations

import uuid
from datetime import datetime

from sqlalchemy import (
    CheckConstraint,
    ForeignKey,
    Index,
    String,
    Text,
    UniqueConstraint,
    func,
    text,
)
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.db.base import Base, CreatedAt, Timestamps, UUIDPrimaryKey

DOCUMENT_TYPES = ("TERMS_OF_SERVICE", "PRIVACY_POLICY", "LEGAL_NOTICE", "THIRD_PARTY_LICENSES")
VERSION_STATUSES = ("DRAFT", "SCHEDULED", "PUBLISHED", "ARCHIVED")
ACCEPTANCE_SOURCES = ("REGISTRATION", "LOGIN", "SETTINGS", "TERMS_UPDATE")
PURPOSES = ("AI_MODEL_IMPROVEMENT",)


def _in(column: str, values: tuple[str, ...]) -> str:
    return f"{column} IN ({', '.join(repr(v) for v in values)})"


class LegalDocument(UUIDPrimaryKey, Timestamps, Base):
    __tablename__ = "legal_documents"
    __table_args__ = (CheckConstraint(_in("document_type", DOCUMENT_TYPES), name="type_valid"),)

    code: Mapped[str] = mapped_column(String(50), unique=True, nullable=False)
    title: Mapped[str] = mapped_column(String(255), nullable=False)
    document_type: Mapped[str] = mapped_column(String(50), nullable=False)


class LegalDocumentVersion(UUIDPrimaryKey, CreatedAt, Base):
    """Version d'un document. Figée dès sa publication (déclencheur PostgreSQL)."""

    __tablename__ = "legal_document_versions"
    __table_args__ = (
        UniqueConstraint(
            "document_id", "version", "language", name="uq_legal_document_versions_version"
        ),
        CheckConstraint(_in("status", VERSION_STATUSES), name="status_valid"),
        CheckConstraint(
            "status NOT IN ('SCHEDULED', 'PUBLISHED')"
            " OR (effective_at IS NOT NULL AND published_at IS NOT NULL)",
            name="published_dates",
        ),
        # Une seule version en vigueur, même si deux administrateurs publient en même temps.
        Index(
            "uq_legal_document_versions_published",
            "document_id",
            "language",
            unique=True,
            postgresql_where=text("status = 'PUBLISHED'"),
        ),
    )

    document_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("legal_documents.id", ondelete="RESTRICT"), nullable=False
    )
    version: Mapped[str] = mapped_column(String(20), nullable=False)
    language: Mapped[str] = mapped_column(String(10), nullable=False, server_default="fr")
    content: Mapped[str] = mapped_column(Text, nullable=False)
    change_summary: Mapped[str | None] = mapped_column(Text)
    content_hash: Mapped[str] = mapped_column(String(64), nullable=False)
    status: Mapped[str] = mapped_column(String(20), nullable=False, server_default="DRAFT")
    requires_acceptance: Mapped[bool] = mapped_column(nullable=False, server_default="false")
    effective_at: Mapped[datetime | None]
    published_at: Mapped[datetime | None]
    created_by: Mapped[uuid.UUID | None] = mapped_column(
        ForeignKey("users.id", ondelete="SET NULL")
    )

    document: Mapped[LegalDocument] = relationship(lazy="joined")


class UserLegalAcceptance(UUIDPrimaryKey, Base):
    """Preuve d'acceptation : ni modifiable ni supprimable (déclencheur PostgreSQL)."""

    __tablename__ = "user_legal_acceptances"
    __table_args__ = (
        UniqueConstraint("user_id", "document_version_id", name="uq_user_legal_acceptances_once"),
        CheckConstraint(_in("acceptance_source", ACCEPTANCE_SOURCES), name="source_valid"),
    )

    user_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("users.id", ondelete="RESTRICT"), nullable=False
    )
    document_version_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("legal_document_versions.id", ondelete="RESTRICT"), nullable=False, index=True
    )
    accepted_at: Mapped[datetime] = mapped_column(nullable=False)
    acceptance_source: Mapped[str] = mapped_column(String(30), nullable=False)
    content_hash: Mapped[str] = mapped_column(String(64), nullable=False)

    version: Mapped[LegalDocumentVersion] = relationship(lazy="joined")


class UserPrivacyPreference(UUIDPrimaryKey, Base):
    """Choix actuel ; l'absence de ligne vaut refus."""

    __tablename__ = "user_privacy_preferences"
    __table_args__ = (
        UniqueConstraint("user_id", "purpose", name="uq_user_privacy_preferences_purpose"),
    )

    user_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("users.id", ondelete="CASCADE"), nullable=False
    )
    purpose: Mapped[str] = mapped_column(String(100), nullable=False)
    is_granted: Mapped[bool] = mapped_column(nullable=False)
    notice_version_id: Mapped[uuid.UUID | None] = mapped_column(
        ForeignKey("legal_document_versions.id", ondelete="RESTRICT")
    )
    updated_at: Mapped[datetime] = mapped_column(server_default=func.now(), nullable=False)


class UserPrivacyPreferenceHistory(UUIDPrimaryKey, Base):
    __tablename__ = "user_privacy_preference_history"

    user_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("users.id", ondelete="RESTRICT"), nullable=False, index=True
    )
    purpose: Mapped[str] = mapped_column(String(100), nullable=False)
    is_granted: Mapped[bool] = mapped_column(nullable=False)
    notice_version_id: Mapped[uuid.UUID | None] = mapped_column(
        ForeignKey("legal_document_versions.id", ondelete="RESTRICT")
    )
    decided_at: Mapped[datetime] = mapped_column(nullable=False)
