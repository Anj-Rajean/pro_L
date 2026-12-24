"""Contrats publics et privés de la mise en relation."""

from datetime import date, datetime
from typing import Literal
from uuid import UUID

from pydantic import Field, field_validator, model_validator

from app.core.schemas import InputModel, OutputModel
from app.core.types import Num
from app.core.validation import clean_text
from app.estimation.schemas import CharacteristicsOut

Mode = Literal["direct", "open", "assisted"]


class ModeIn(InputModel):
    mode: Mode


class ApplicationIn(InputModel):
    message: str = Field(min_length=20, max_length=2000)

    @field_validator("message")
    @classmethod
    def clean_message(cls, value: str) -> str:
        value = clean_text(value, max_length=2000, multiline=True)
        if len(value) < 20:
            raise ValueError("Présentez votre candidature en 20 caractères au minimum.")
        return value


class InviteIn(InputModel):
    engineer_id: UUID


class DecisionIn(InputModel):
    decision: Literal["accept", "decline", "cancel"]


class VerificationIn(InputModel):
    status: Literal["verified", "rejected", "suspended", "pending"]
    reason: str | None = Field(default=None, min_length=3, max_length=500)

    @field_validator("reason")
    @classmethod
    def _clean_reason(cls, value: str | None) -> str | None:
        if value is None:
            return None
        cleaned = clean_text(value, max_length=500, multiline=True)
        if len(cleaned) < 3:
            raise ValueError("Précisez le motif (3 caractères minimum).")
        return cleaned

    @model_validator(mode="after")
    def _reason_required(self) -> "VerificationIn":
        if self.status in ("rejected", "suspended") and not self.reason:
            raise ValueError("Un motif est obligatoire pour un refus ou une suspension.")
        return self


class EngineerReviewOut(OutputModel):
    id: UUID
    email: str
    first_name: str
    last_name: str
    qualification: str | None
    specialization: str | None
    intervention_region: str | None
    years_experience: int
    registration_number: str | None
    verification_status: str
    verification_reason: str | None
    submitted_at: datetime | None


class EngineerVerificationEventOut(OutputModel):
    status: str
    reason: str | None
    created_at: datetime
    actor_id: UUID | None


class ProfessionalIn(InputModel):
    intervention_region: str | None = Field(default=None, max_length=60)
    capacity: int = Field(ge=1, le=100)


class PublicEngineerOut(OutputModel):
    id: UUID
    name: str
    specialization: str | None
    qualification: str | None
    years_experience: int
    region: str | None
    availability: str
    bio: str | None
    verified: bool
    open_requests: int
    capacity: int
    score: float | None = None
    criteria: dict[str, float] = Field(default_factory=dict)
    missing: list[str] = Field(default_factory=list)


class ProjectFeaturesOut(CharacteristicsOut):
    """Caractéristiques visibles par l’ingénieur avant la prise en charge."""

    land_area: Num | None
    desired_start: date | None


class OpportunityOut(ProjectFeaturesOut):
    id: UUID
    reference: str
    title: str
    city: str
    created_at: datetime
    favorite: bool = False
    application_status: str | None = None
    application_id: UUID | None = None


class AssignmentOut(OutputModel):
    features: ProjectFeaturesOut | None
    id: UUID
    request_id: UUID
    engineer_id: UUID
    status: str
    expires_at: datetime | None
    created_at: datetime
    title: str
    city: str


class ApplicationOut(OutputModel):
    id: UUID
    request_id: UUID
    engineer: PublicEngineerOut
    message: str
    status: str
    created_at: datetime


class MatchingSettingsIn(InputModel):
    invitation_hours: int = Field(default=72, ge=1, le=720)
    automatic_publication: bool = True
    proximity: float = Field(default=0.25, ge=0, le=1)
    experience: float = Field(default=0.20, ge=0, le=1)
    availability: float = Field(default=0.20, ge=0, le=1)
    compatibility: float = Field(default=0.15, ge=0, le=1)
    ratings: float = Field(default=0.10, ge=0, le=1)
    workload: float = Field(default=0.10, ge=0, le=1)


class MatchingMessageOut(OutputModel):
    id: UUID
    author_id: UUID
    body: str
    created_at: datetime


class ReportOut(OutputModel):
    id: UUID
    request_id: UUID
    reason: str
    created_at: datetime
    resolved_at: datetime | None
