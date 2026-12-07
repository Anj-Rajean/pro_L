"""Contrats de l'API des documents juridiques."""

from __future__ import annotations

import uuid
from datetime import datetime
from typing import Annotated, Literal

from pydantic import AwareDatetime, Field, field_validator

from app.core.schemas import InputModel, OutputModel
from app.core.validation import clean_text
from app.legal import markdown

DocumentType = Literal["TERMS_OF_SERVICE", "PRIVACY_POLICY", "LEGAL_NOTICE", "THIRD_PARTY_LICENSES"]
Status = Literal["DRAFT", "SCHEDULED", "PUBLISHED", "ARCHIVED"]
Purpose = Literal["AI_MODEL_IMPROVEMENT"]
VersionNumber = Annotated[str, Field(pattern=r"^\d+(\.\d+){1,2}$", max_length=20)]
CONTENT_MAX = 200_000


class DocumentOut(OutputModel):
    code: str
    title: str
    document_type: DocumentType
    current_version: str | None
    effective_at: datetime | None


class VersionSummaryOut(OutputModel):
    version: str
    language: str
    status: Status
    change_summary: str | None
    requires_acceptance: bool
    effective_at: datetime | None
    published_at: datetime | None


class VersionOut(VersionSummaryOut):
    id: uuid.UUID
    code: str
    title: str
    content: str
    content_hash: str
    is_current: bool


# --- Utilisateur ------------------------------------------------------------------------------


class PendingOut(OutputModel):
    version_id: uuid.UUID
    code: str
    title: str
    version: str
    effective_at: datetime
    change_summary: str | None
    first_acceptance: bool


class LegalStatusOut(OutputModel):
    up_to_date: bool
    pending: list[PendingOut]


class AcceptanceIn(InputModel):
    """Ni utilisateur ni date : ils viennent de la session et du serveur (RG04, RG13)."""

    version_id: uuid.UUID
    source: Literal["LOGIN", "SETTINGS", "TERMS_UPDATE"] = "TERMS_UPDATE"


class AcceptanceOut(OutputModel):
    id: uuid.UUID
    code: str
    title: str
    version: str
    accepted_at: datetime
    acceptance_source: str
    content_hash: str


class PreferenceDecisionOut(OutputModel):
    is_granted: bool
    decided_at: datetime
    notice_version: str | None


class PrivacyPreferenceOut(OutputModel):
    purpose: Purpose
    is_granted: bool
    updated_at: datetime | None
    # Sans politique de confidentialité publiée, un accord ne serait pas éclairé.
    can_grant: bool
    history: list[PreferenceDecisionOut]


class PrivacyPreferenceIn(InputModel):
    purpose: Purpose
    is_granted: bool


# --- Administration ---------------------------------------------------------------------------


class DocumentIn(InputModel):
    code: str = Field(pattern=r"^[a-z][a-z0-9-]{1,48}$")
    title: str = Field(max_length=255)
    document_type: DocumentType

    @field_validator("title")
    @classmethod
    def _title(cls, value: str) -> str:
        value = clean_text(value, max_length=255)
        if not value:
            raise ValueError("Ce champ est obligatoire.")
        return value


def _content(value: str) -> str:
    value = clean_text(value, max_length=CONTENT_MAX, multiline=True).replace("\r\n", "\n")
    if not value:
        raise ValueError("Ce champ est obligatoire.")
    return markdown.check(value)


def _summary(value: str | None) -> str | None:
    if value is None:
        return None
    return markdown.check(clean_text(value, max_length=4000, multiline=True)) or None


class VersionIn(InputModel):
    version: VersionNumber
    content: str = Field(max_length=CONTENT_MAX + 1000)
    change_summary: str | None = Field(default=None, max_length=5000)
    requires_acceptance: bool = False
    effective_at: AwareDatetime | None = None

    _c = field_validator("content")(classmethod(lambda cls, v: _content(v)))
    _s = field_validator("change_summary")(classmethod(lambda cls, v: _summary(v)))


class VersionPatchIn(InputModel):
    version: VersionNumber | None = None
    content: str | None = Field(default=None, max_length=CONTENT_MAX + 1000)
    change_summary: str | None = Field(default=None, max_length=5000)
    requires_acceptance: bool | None = None
    effective_at: AwareDatetime | None = None

    _c = field_validator("content")(classmethod(lambda cls, v: None if v is None else _content(v)))
    _s = field_validator("change_summary")(classmethod(lambda cls, v: _summary(v)))


class PublishIn(InputModel):
    legal_review_confirmed: bool
    """Confirme la validation juridique du texte (RG17)."""
    content_hash: str = Field(min_length=64, max_length=64)
    """Empreinte du texte relu : une modification faite entre-temps bloque la publication."""


class AdminVersionOut(VersionSummaryOut):
    id: uuid.UUID
    is_current: bool
    content_hash: str
    created_at: datetime
    created_by_name: str | None
    acceptances: int


class AdminDocumentOut(OutputModel):
    id: uuid.UUID
    code: str
    title: str
    document_type: DocumentType
    versions: list[AdminVersionOut]


class AdminVersionDetailOut(AdminVersionOut):
    document_id: uuid.UUID
    code: str
    title: str
    content: str


class AdminAcceptanceOut(OutputModel):
    user_id: uuid.UUID
    user_name: str
    email: str
    accepted_at: datetime
    acceptance_source: str


class LegalStatisticsOut(OutputModel):
    code: str
    title: str
    current_version: str | None
    active_users: int
    up_to_date: int
    pending: int
    rate: float
