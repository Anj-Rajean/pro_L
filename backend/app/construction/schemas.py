"""Schémas des demandes de construction et des études techniques."""

from __future__ import annotations

import uuid
from datetime import date, datetime
from decimal import Decimal
from typing import Literal

from pydantic import AwareDatetime, Field, ValidationInfo, field_validator

from app.core import clock
from app.core.schemas import InputModel, OutputModel
from app.core.types import Num
from app.core.validation import clean_text
from app.estimation.schemas import CharacteristicsOut, HouseCharacteristicsIn, check_layout


def _required(v: str, max_length: int, *, multiline: bool = False) -> str:
    v = clean_text(v, max_length=max_length, multiline=multiline)
    if not v:
        raise ValueError("Ce champ est obligatoire.")
    return v


def _optional(v: str | None, max_length: int, *, multiline: bool = False) -> str | None:
    if v is None:
        return None
    return clean_text(v, max_length=max_length, multiline=multiline) or None


MAX_LAND_AREA = 5_000


class RequestFields(HouseCharacteristicsIn):
    title: str = Field(max_length=200)
    description: str = Field(max_length=6000)
    address: str = Field(max_length=400)
    city: str = Field(max_length=200)
    land_area: Decimal | None = Field(
        default=None, ge=20, le=1_000_000, max_digits=12, decimal_places=2
    )
    budget: Decimal | None = Field(
        default=None, ge=5_000_000, le=10_000_000_000, max_digits=15, decimal_places=2
    )
    desired_start: date | None = None

    @field_validator("rooms")
    @classmethod
    def _room_layout(cls, rooms: int, info: ValidationInfo) -> int:
        levels = info.data.get("levels")
        surface = info.data.get("surface")
        if levels and surface is not None:
            if surface < 40:
                raise ValueError("Prévoyez au moins 40 m² habitables au total.")
            # La simulation ajoute deux pièces communes au nombre de chambres.
            # Le service vérifie ensuite les salles d’eau de la simulation choisie.
            check_layout(float(surface), levels, rooms - 2, (levels + 1) // 2)
        return rooms

    @field_validator("land_area")
    @classmethod
    def _land_area(cls, v: Decimal | None, info: ValidationInfo) -> Decimal | None:
        surface = info.data.get("surface")
        levels = info.data.get("levels")
        if v is not None and surface is not None and levels is not None and surface > v * levels:
            raise ValueError(
                "La surface du terrain doit être supérieure ou égale à la surface "
                "habitable par niveau."
            )
        return v

    @field_validator("desired_start")
    @classmethod
    def _desired_start(cls, v: date | None) -> date | None:
        today = clock.today()
        if v is not None and (v.year, v.month) > (today.year + 3, today.month):
            raise ValueError("Le démarrage souhaité dépasse la limite de 3 ans (36 mois).")
        return v

    @field_validator("title")
    @classmethod
    def _title(cls, v: str) -> str:
        v = _required(v, 120)
        if len(v) < 3:
            raise ValueError("3 caractères au minimum.")
        return v

    @field_validator("description")
    @classmethod
    def _description(cls, v: str) -> str:
        v = _required(v, 4000, multiline=True)
        if len(v) < 20:
            raise ValueError("Décrivez votre projet en 20 caractères au minimum.")
        return v

    @field_validator("address")
    @classmethod
    def _address(cls, v: str) -> str:
        return _required(v, 255)

    @field_validator("city")
    @classmethod
    def _city(cls, v: str) -> str:
        return _required(v, 100)


class RequestCreateIn(RequestFields):
    land_area: Decimal | None = Field(
        default=None, ge=20, le=MAX_LAND_AREA, max_digits=12, decimal_places=2
    )
    matching_mode: Literal["direct", "open", "assisted"] = "direct"
    selected_engineer_id: uuid.UUID | None = None
    simulation_id: uuid.UUID | None = None


class RequestUpdateIn(RequestFields):
    pass


class CancelIn(InputModel):
    reason: str = Field(max_length=800)

    @field_validator("reason")
    @classmethod
    def _reason(cls, v: str) -> str:
        return _required(v, 500, multiline=True)


class AssignIn(InputModel):
    engineer_id: uuid.UUID


class PersonOut(OutputModel):
    id: uuid.UUID
    first_name: str
    last_name: str
    email: str
    phone: str | None


class EngineerChoiceOut(PersonOut):
    specialization: str | None
    availability: str | None
    open_requests: int


class RequestEventOut(OutputModel):
    id: uuid.UUID
    from_status: str | None
    to_status: str
    note: str | None
    created_at: datetime
    actor_name: str | None


class StudyIn(InputModel):
    visit_date: date | None = None
    soil_type: str | None = Field(default=None, max_length=200)
    site_access: str | None = Field(default=None, max_length=400)
    observations: str | None = Field(default=None, max_length=10000)
    constraints: str | None = Field(default=None, max_length=10000)
    recommendations: str | None = Field(default=None, max_length=10000)

    @field_validator("soil_type")
    @classmethod
    def _soil(cls, v: str | None) -> str | None:
        return _optional(v, 120)

    @field_validator("site_access")
    @classmethod
    def _access(cls, v: str | None) -> str | None:
        return _optional(v, 255)

    @field_validator("observations", "constraints", "recommendations")
    @classmethod
    def _long(cls, v: str | None) -> str | None:
        return _optional(v, 8000, multiline=True)


class VisitIn(InputModel):
    """Rendez-vous sur le terrain ; `null` annule la visite prévue."""

    planned_at: AwareDatetime | None


class StudyValidateIn(InputModel):
    feasible: bool


class StudyOut(OutputModel):
    id: uuid.UUID
    visit_date: date | None
    soil_type: str | None
    site_access: str | None
    observations: str | None
    constraints: str | None
    recommendations: str | None
    feasible: bool | None
    status: str
    validated_at: datetime | None
    updated_at: datetime


class RequestSummaryOut(CharacteristicsOut):
    matching_mode: str = "direct"
    publication_status: str = "private"
    id: uuid.UUID
    reference: str
    title: str
    city: str
    status: str
    budget: Num | None
    created_at: datetime
    updated_at: datetime
    visit_planned_at: datetime | None
    client: PersonOut
    engineer: PersonOut | None


class QuoteBriefOut(OutputModel):
    id: uuid.UUID
    version: int
    status: str
    total: Num
    sent_at: datetime | None
    is_expired: bool


class RequestDetailOut(RequestSummaryOut):
    description: str
    address: str
    land_area: Num | None
    desired_start: date | None
    simulation_id: uuid.UUID | None
    assigned_at: datetime | None
    cancel_reason: str | None
    events: list[RequestEventOut]
    study: StudyOut | None
    quotes: list[QuoteBriefOut]
    project_id: uuid.UUID | None
    visit_completed_at: datetime | None
    study_available: bool
    can_edit: bool
    can_cancel: bool


class PersonDetailsOut(PersonOut):
    address: str | None = None
    city: str | None = None
    region: str | None = None
    specialization: str | None = None
    qualification: str | None = None
    years_experience: int | None = None
    availability: str | None = None


class VisitBookingOut(OutputModel):
    request_id: uuid.UUID
    reference: str
    title: str
    address: str
    city: str
    project_id: uuid.UUID | None
    client: PersonOut
    engineer: PersonOut
    planned_at: datetime
    end_at: datetime
    completed_at: datetime | None
    editable: bool


class VisitSlotOut(OutputModel):
    starts_at: datetime
    ends_at: datetime
    available: bool
    reason: str | None = None


class VisitDayOut(OutputModel):
    date: date
    working: bool
    slots: list[VisitSlotOut]
    bookings: list[VisitBookingOut]


class VisitAgendaOut(OutputModel):
    engineer: PersonOut
    server_now: datetime
    days: list[VisitDayOut]
