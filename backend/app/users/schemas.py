"""Schémas du profil et des préférences."""

from __future__ import annotations

import uuid
from datetime import datetime
from typing import Literal

from pydantic import Field, field_validator

from app.core.schemas import InputModel, OutputModel
from app.core.validation import (
    MADAGASCAR_REGIONS,
    PASSWORD_MAX,
    clean_text,
    normalize_email,
    normalize_phone,
    validate_person_name,
)

Availability = Literal["available", "busy", "unavailable"]


def _opt(value: str | None, max_length: int, *, multiline: bool = False) -> str | None:
    if value is None:
        return None
    cleaned = clean_text(value, max_length=max_length, multiline=multiline)
    return cleaned or None


class ClientProfileIn(InputModel):
    address: str | None = Field(default=None, max_length=400)
    city: str | None = Field(default=None, max_length=200)
    region: str | None = Field(default=None, max_length=100)
    postal_code: str | None = Field(default=None, max_length=10)

    @field_validator("address")
    @classmethod
    def _address(cls, v: str | None) -> str | None:
        return _opt(v, 255)

    @field_validator("city")
    @classmethod
    def _city(cls, v: str | None) -> str | None:
        return _opt(v, 100)

    @field_validator("region")
    @classmethod
    def _region(cls, v: str | None) -> str | None:
        v = _opt(v, 60)
        if v is not None and v not in MADAGASCAR_REGIONS:
            raise ValueError("Région inconnue.")
        return v

    @field_validator("postal_code")
    @classmethod
    def _postal(cls, v: str | None) -> str | None:
        v = _opt(v, 3)
        if v is not None and (len(v) != 3 or not v.isdigit()):
            raise ValueError("Le code postal comporte 3 chiffres.")
        return v


class EngineerProfileIn(InputModel):
    intervention_region: str | None = Field(default=None, max_length=60)
    capacity: int = Field(default=5, ge=1, le=100)
    specialization: str | None = Field(default=None, max_length=200)
    qualification: str | None = Field(default=None, max_length=200)
    years_experience: int | None = Field(default=None, ge=0, le=60)
    registration_number: str | None = Field(default=None, max_length=80)
    professional_address: str | None = Field(default=None, max_length=400)
    bio: str | None = Field(default=None, max_length=3000)
    availability: Availability | None = None
    availability_note: str | None = Field(default=None, max_length=800)

    @field_validator("specialization", "qualification")
    @classmethod
    def _short(cls, v: str | None) -> str | None:
        return _opt(v, 120)

    @field_validator("registration_number")
    @classmethod
    def _registration(cls, v: str | None) -> str | None:
        v = _opt(v, 50)
        if v is not None and not all(ch.isalnum() or ch in "-/ ." for ch in v):
            raise ValueError("Lettres, chiffres, tirets, points et barres obliques uniquement.")
        return v

    @field_validator("professional_address")
    @classmethod
    def _address(cls, v: str | None) -> str | None:
        return _opt(v, 255)

    @field_validator("bio")
    @classmethod
    def _bio(cls, v: str | None) -> str | None:
        return _opt(v, 2000, multiline=True)

    @field_validator("availability_note")
    @classmethod
    def _note(cls, v: str | None) -> str | None:
        return _opt(v, 500, multiline=True)


class ProfileUpdateIn(InputModel):
    """Champs modifiables par l'utilisateur lui-même. Email, rôle et statut en sont exclus."""

    first_name: str | None = Field(default=None, max_length=200)
    last_name: str | None = Field(default=None, max_length=200)
    phone: str | None = Field(default=None, max_length=30)
    client_profile: ClientProfileIn | None = None
    engineer_profile: EngineerProfileIn | None = None

    @field_validator("first_name", "last_name")
    @classmethod
    def _names(cls, v: str | None) -> str | None:
        return None if v is None else validate_person_name(v)

    @field_validator("phone")
    @classmethod
    def _phone(cls, v: str | None) -> str | None:
        return normalize_phone(v)


class EmailChangeIn(InputModel):
    new_email: str = Field(max_length=320)
    password: str = Field(min_length=1, max_length=PASSWORD_MAX)

    @field_validator("new_email")
    @classmethod
    def _email(cls, v: str) -> str:
        return normalize_email(v)


class NotificationPreferencesIn(InputModel):
    demand_updates: bool | None = None
    quote_updates: bool | None = None
    project_updates: bool | None = None
    product_news: bool | None = None


# --- Sorties -----------------------------------------------------------------------------------


class ClientProfileOut(OutputModel):
    address: str | None
    city: str | None
    region: str | None
    postal_code: str | None


class EngineerProfileOut(OutputModel):
    verification_status: str
    verification_reason: str | None = None
    submitted_at: datetime | None = None
    intervention_region: str | None
    capacity: int
    specialization: str | None
    qualification: str | None
    years_experience: int
    registration_number: str | None
    professional_address: str | None
    bio: str | None
    availability: Availability
    availability_note: str | None


class RoleSummary(OutputModel):
    id: uuid.UUID
    code: str
    name: str
    kind: Literal["CLIENT", "ENGINEER", "ADMIN"]


class ProfileOut(OutputModel):
    id: uuid.UUID
    email: str
    email_verified: bool
    first_name: str
    last_name: str
    phone: str | None
    avatar_url: str | None
    status: str
    role: RoleSummary
    created_at: datetime
    last_login_at: datetime | None
    mfa_enabled: bool
    has_password: bool
    google_linked: bool
    client_profile: ClientProfileOut | None
    engineer_profile: EngineerProfileOut | None
    permissions: list[str] = Field(default_factory=list)


class NotificationPreferencesOut(OutputModel):
    demand_updates: bool
    quote_updates: bool
    project_updates: bool
    product_news: bool
    security_alerts: Literal[True] = True


class PermissionsOut(OutputModel):
    role: RoleSummary
    permissions: list[str]


class SessionOut(OutputModel):
    id: uuid.UUID
    device: str | None
    browser: str | None
    ip_address: str | None
    created_at: datetime
    last_activity_at: datetime
    expires_at: datetime
    current: bool


class LoginHistoryOut(OutputModel):
    id: uuid.UUID
    created_at: datetime
    success: bool
    reason: str
    ip_address: str | None
    user_agent: str | None

    @field_validator("ip_address", mode="before")
    @classmethod
    def _ip(cls, v: object) -> str | None:
        return None if v is None else str(v)


class DeleteAccountIn(InputModel):
    password: str = Field(min_length=1, max_length=PASSWORD_MAX)
    confirmation: str = Field(min_length=1, max_length=20)
