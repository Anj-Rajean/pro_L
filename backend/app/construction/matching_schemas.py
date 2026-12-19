"""Contrats publics et privés de la mise en relation."""

from datetime import datetime
from typing import Literal
from uuid import UUID

from pydantic import Field, field_validator

from app.core.schemas import InputModel, OutputModel
from app.core.validation import clean_text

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


class OpportunityOut(OutputModel):
    id: UUID
    reference: str
    title: str
    city: str
    region: str | None
    construction_type: str
    surface: float
    levels: int
    created_at: datetime
    favorite: bool = False
    application_status: str | None = None
    application_id: UUID | None = None


class AssignmentOut(OutputModel):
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
