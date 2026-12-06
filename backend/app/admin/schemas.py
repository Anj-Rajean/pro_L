"""Schémas de l'administration."""

from __future__ import annotations

import uuid
from datetime import date, datetime
from typing import Any, Literal

from pydantic import Field, field_validator

from app.core.schemas import InputModel, OutputModel
from app.core.validation import (
    PASSWORD_MAX,
    clean_text,
    normalize_email,
    normalize_phone,
    validate_person_name,
)
from app.users.schemas import ClientProfileOut, EngineerProfileOut, RoleSummary

UserStatus = Literal["pending_verification", "active", "suspended", "deactivated"]
RoleKind = Literal["CLIENT", "ENGINEER", "ADMIN"]


class UserListItem(OutputModel):
    id: uuid.UUID
    email: str
    first_name: str
    last_name: str
    status: UserStatus
    role: RoleSummary
    avatar_url: str | None
    mfa_enabled: bool
    created_at: datetime
    last_login_at: datetime | None
    anonymized_at: datetime | None = None


class AdminSessionOut(OutputModel):
    id: uuid.UUID
    device: str | None
    browser: str | None
    ip_address: str | None
    created_at: datetime
    last_activity_at: datetime
    expires_at: datetime


class UserDetailOut(UserListItem):
    phone: str | None
    email_verified: bool
    mfa_enabled_at: datetime | None
    recovery_codes_remaining: int
    client_profile: ClientProfileOut | None
    engineer_profile: EngineerProfileOut | None
    sessions: list[AdminSessionOut]


class AdminUserUpdateIn(InputModel):
    """Champs non sensibles modifiables par un administrateur."""

    first_name: str | None = Field(default=None, max_length=200)
    last_name: str | None = Field(default=None, max_length=200)
    phone: str | None = Field(default=None, max_length=30)

    @field_validator("first_name", "last_name")
    @classmethod
    def _names(cls, v: str | None) -> str | None:
        return None if v is None else validate_person_name(v)

    @field_validator("phone")
    @classmethod
    def _phone(cls, v: str | None) -> str | None:
        return normalize_phone(v)


class ReasonIn(InputModel):
    reason: str = Field(min_length=3, max_length=500)

    @field_validator("reason")
    @classmethod
    def _reason(cls, v: str) -> str:
        v = clean_text(v, max_length=500, multiline=True)
        if len(v) < 3:
            raise ValueError("Précisez le motif (3 caractères minimum).")
        return v


class ReauthReasonIn(ReasonIn):
    password: str = Field(min_length=1, max_length=PASSWORD_MAX)


class RoleChangeIn(InputModel):
    role_id: uuid.UUID
    password: str = Field(min_length=1, max_length=PASSWORD_MAX)


class InvitationIn(InputModel):
    email: str = Field(max_length=320)
    first_name: str = Field(max_length=200)
    last_name: str = Field(max_length=200)
    role_id: uuid.UUID

    @field_validator("email")
    @classmethod
    def _email(cls, v: str) -> str:
        return normalize_email(v)

    @field_validator("first_name", "last_name")
    @classmethod
    def _names(cls, v: str) -> str:
        return validate_person_name(v)


class InvitationOut(OutputModel):
    id: uuid.UUID
    email: str
    first_name: str
    last_name: str
    role: RoleSummary
    status: Literal["pending", "accepted", "revoked", "expired"]
    created_at: datetime
    expires_at: datetime
    accepted_at: datetime | None
    invited_by: str | None


class PermissionOut(OutputModel):
    id: uuid.UUID
    code: str
    category: str
    description: str


class RoleOut(OutputModel):
    id: uuid.UUID
    code: str
    name: str
    description: str
    kind: RoleKind
    is_system: bool
    mfa_required: bool
    user_count: int
    permissions: list[str]


class RoleCreateIn(InputModel):
    code: str = Field(pattern=r"^[A-Z][A-Z0-9_]{1,39}$")
    name: str = Field(min_length=2, max_length=80)
    description: str = Field(default="", max_length=500)
    kind: RoleKind
    mfa_required: bool = False
    permission_codes: list[str] = Field(default_factory=list, max_length=200)

    @field_validator("name")
    @classmethod
    def _name(cls, v: str) -> str:
        v = clean_text(v, max_length=80)
        if len(v) < 2:
            raise ValueError("2 caractères minimum.")
        return v

    @field_validator("description")
    @classmethod
    def _desc(cls, v: str) -> str:
        return clean_text(v, max_length=500, multiline=True)


class RoleUpdateIn(InputModel):
    name: str | None = Field(default=None, min_length=2, max_length=80)
    description: str | None = Field(default=None, max_length=500)
    mfa_required: bool | None = None

    @field_validator("name")
    @classmethod
    def _name(cls, v: str | None) -> str | None:
        return None if v is None else clean_text(v, max_length=80)

    @field_validator("description")
    @classmethod
    def _desc(cls, v: str | None) -> str | None:
        return None if v is None else clean_text(v, max_length=500, multiline=True)


class RolePermissionsIn(InputModel):
    permission_codes: list[str] = Field(max_length=200)


class AuditLogOut(OutputModel):
    id: uuid.UUID
    created_at: datetime
    action: str
    actor_id: uuid.UUID | None
    actor_email: str | None
    target_type: str | None
    target_id: uuid.UUID | None
    ip_address: str | None
    details: dict[str, Any]


class CountBy(OutputModel):
    key: str
    label: str
    count: int


class DailyCount(OutputModel):
    day: date
    count: int


class StatisticsOut(OutputModel):
    total_users: int
    by_role: list[CountBy]
    by_status: list[CountBy]
    mfa_enabled: int
    mfa_rate: float
    active_sessions: int
    registrations_last_30_days: list[DailyCount]
    logins_last_7_days: list[DailyCount]
    failed_logins_last_7_days: int
    pending_invitations: int


class SecurityPolicyOut(OutputModel):
    password_min_length: int
    lockout_threshold: int
    lockout_minutes: int
    require_email_verification: bool
    notify_new_device: bool
    updated_at: datetime


class SecurityPolicyIn(InputModel):
    password_min_length: int | None = Field(default=None, ge=10, le=64)
    lockout_threshold: int | None = Field(default=None, ge=3, le=20)
    lockout_minutes: int | None = Field(default=None, ge=1, le=1440)
    require_email_verification: bool | None = None
    notify_new_device: bool | None = None
