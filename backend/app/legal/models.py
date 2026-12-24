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
    __tablename__ = "documents_juridiques"
    __table_args__ = (CheckConstraint(_in("type_document", DOCUMENT_TYPES), name="type_valid"),)

    code: Mapped[str] = mapped_column(String(50), unique=True, nullable=False)
    title: Mapped[str] = mapped_column("titre", String(255), nullable=False)
    document_type: Mapped[str] = mapped_column("type_document", String(50), nullable=False)


class LegalDocumentVersion(UUIDPrimaryKey, CreatedAt, Base):
    """Version d'un document. Figée dès sa publication (déclencheur PostgreSQL)."""

    __tablename__ = "versions_documents_juridiques"
    __table_args__ = (
        UniqueConstraint(
            "id_document", "version", "langue", name="uq_legal_document_versions_version"
        ),
        CheckConstraint(_in("statut", VERSION_STATUSES), name="status_valid"),
        CheckConstraint(
            "statut NOT IN ('SCHEDULED', 'PUBLISHED')"
            " OR (date_entree_en_vigueur IS NOT NULL AND date_publication IS NOT NULL)",
            name="published_dates",
        ),
        # Une seule version en vigueur, même si deux administrateurs publient en même temps.
        Index(
            "uq_legal_document_versions_published",
            "id_document",
            "langue",
            unique=True,
            postgresql_where=text("statut = 'PUBLISHED'"),
        ),
    )

    document_id: Mapped[uuid.UUID] = mapped_column(
        "id_document", ForeignKey("documents_juridiques.id", ondelete="RESTRICT"), nullable=False
    )
    version: Mapped[str] = mapped_column(String(20), nullable=False)
    language: Mapped[str] = mapped_column("langue", String(10), nullable=False, server_default="fr")
    content: Mapped[str] = mapped_column("contenu", Text, nullable=False)
    change_summary: Mapped[str | None] = mapped_column("resume_modifications", Text)
    content_hash: Mapped[str] = mapped_column("empreinte_contenu", String(64), nullable=False)
    status: Mapped[str] = mapped_column(
        "statut", String(20), nullable=False, server_default="DRAFT"
    )
    requires_acceptance: Mapped[bool] = mapped_column(
        "acceptation_requise", nullable=False, server_default="false"
    )
    effective_at: Mapped[datetime | None] = mapped_column("date_entree_en_vigueur")
    published_at: Mapped[datetime | None] = mapped_column("date_publication")
    created_by: Mapped[uuid.UUID | None] = mapped_column(
        "cree_par", ForeignKey("utilisateurs.id", ondelete="SET NULL")
    )

    document: Mapped[LegalDocument] = relationship(lazy="joined")


class UserLegalAcceptance(UUIDPrimaryKey, Base):
    """Preuve d'acceptation : ni modifiable ni supprimable (déclencheur PostgreSQL)."""

    __tablename__ = "acceptations_juridiques_utilisateurs"
    __table_args__ = (
        UniqueConstraint(
            "id_utilisateur", "id_version_document", name="uq_user_legal_acceptances_once"
        ),
        CheckConstraint(_in("source_acceptation", ACCEPTANCE_SOURCES), name="source_valid"),
    )

    user_id: Mapped[uuid.UUID] = mapped_column(
        "id_utilisateur", ForeignKey("utilisateurs.id", ondelete="RESTRICT"), nullable=False
    )
    document_version_id: Mapped[uuid.UUID] = mapped_column(
        "id_version_document",
        ForeignKey("versions_documents_juridiques.id", ondelete="RESTRICT"),
        nullable=False,
        index=True,
    )
    accepted_at: Mapped[datetime] = mapped_column("date_acceptation", nullable=False)
    acceptance_source: Mapped[str] = mapped_column("source_acceptation", String(30), nullable=False)
    content_hash: Mapped[str] = mapped_column("empreinte_contenu", String(64), nullable=False)

    version: Mapped[LegalDocumentVersion] = relationship(lazy="joined")


class UserPrivacyPreference(UUIDPrimaryKey, Base):
    """Choix actuel ; l'absence de ligne vaut refus."""

    __tablename__ = "preferences_confidentialite"
    __table_args__ = (
        UniqueConstraint("id_utilisateur", "finalite", name="uq_user_privacy_preferences_purpose"),
    )

    user_id: Mapped[uuid.UUID] = mapped_column(
        "id_utilisateur", ForeignKey("utilisateurs.id", ondelete="CASCADE"), nullable=False
    )
    purpose: Mapped[str] = mapped_column("finalite", String(100), nullable=False)
    is_granted: Mapped[bool] = mapped_column("est_accorde", nullable=False)
    notice_version_id: Mapped[uuid.UUID | None] = mapped_column(
        "id_version_notice", ForeignKey("versions_documents_juridiques.id", ondelete="RESTRICT")
    )
    updated_at: Mapped[datetime] = mapped_column(
        "date_modification", server_default=func.now(), nullable=False
    )


class UserPrivacyPreferenceHistory(UUIDPrimaryKey, Base):
    __tablename__ = "historique_preferences_confidentialite"

    user_id: Mapped[uuid.UUID] = mapped_column(
        "id_utilisateur",
        ForeignKey("utilisateurs.id", ondelete="RESTRICT"),
        nullable=False,
        index=True,
    )
    purpose: Mapped[str] = mapped_column("finalite", String(100), nullable=False)
    is_granted: Mapped[bool] = mapped_column("est_accorde", nullable=False)
    notice_version_id: Mapped[uuid.UUID | None] = mapped_column(
        "id_version_notice", ForeignKey("versions_documents_juridiques.id", ondelete="RESTRICT")
    )
    decided_at: Mapped[datetime] = mapped_column("date_decision", nullable=False)
