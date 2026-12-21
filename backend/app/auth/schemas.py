"""Schémas d'entrée/sortie de l'authentification."""

from __future__ import annotations

import uuid
from datetime import datetime
from typing import Literal

from pydantic import Field, ValidationInfo, field_validator, model_validator

from app.core.schemas import InputModel, OutputModel
from app.core.validation import (
    MADAGASCAR_REGIONS,
    PASSWORD_MAX,
    clean_text,
    normalize_email,
    normalize_phone,
    validate_password,
    validate_person_name,
)

Token = Field(min_length=20, max_length=200, pattern=r"^[A-Za-z0-9_\-]+$")


def _strong(value: str, info: ValidationInfo) -> str:
    return validate_password(value, email=info.data.get("email"))


def _confirm(source: str):  # type: ignore[no-untyped-def]
    def check(cls: type, value: str, info: ValidationInfo) -> str:
        if source in info.data and value != info.data[source]:
            raise ValueError("Les mots de passe ne correspondent pas.")
        return value

    return classmethod(check)


class EmailField(InputModel):
    email: str = Field(max_length=320)

    @field_validator("email")
    @classmethod
    def _email(cls, value: str) -> str:
        return normalize_email(value)


class EngineerRegistrationIn(InputModel):
    qualification: str = Field(min_length=1, max_length=120)
    specialization: str = Field(min_length=1, max_length=120)
    years_experience: int = Field(ge=0, le=60)
    intervention_region: str
    registration_number: str | None = Field(default=None, max_length=50)

    @field_validator("qualification", "specialization")
    @classmethod
    def _professional_name(cls, value: str) -> str:
        cleaned = clean_text(value, max_length=120)
        if not cleaned:
            raise ValueError("Ce champ est obligatoire.")
        return cleaned

    @field_validator("registration_number")
    @classmethod
    def _registration(cls, value: str | None) -> str | None:
        if value is None:
            return None
        cleaned = clean_text(value, max_length=50)
        if not all(ch.isalnum() or ch in "-/ ." for ch in cleaned):
            raise ValueError("Numéro professionnel invalide.")
        return cleaned or None

    @field_validator("intervention_region")
    @classmethod
    def _region(cls, value: str) -> str:
        if value not in MADAGASCAR_REGIONS:
            raise ValueError("Région inconnue.")
        return value


class RegisterIn(EmailField):
    account_type: Literal["CLIENT", "ENGINEER"] = "CLIENT"
    engineer_profile: EngineerRegistrationIn | None = None
    first_name: str = Field(max_length=200)
    last_name: str = Field(max_length=200)
    phone: str | None = Field(default=None, max_length=30)
    password: str = Field(max_length=PASSWORD_MAX)
    password_confirm: str = Field(max_length=PASSWORD_MAX)
    # Contrôlés par le service : la version acceptée doit être celle en vigueur.
    accept_terms: bool = False
    terms_version_id: uuid.UUID | None = None

    _names = field_validator("first_name", "last_name")(
        classmethod(lambda cls, v: validate_person_name(v))
    )

    @field_validator("phone")
    @classmethod
    def _phone(cls, value: str | None) -> str | None:
        return normalize_phone(value)

    _strong = field_validator("password")(classmethod(lambda cls, v, info: _strong(v, info)))
    _confirm = field_validator("password_confirm")(_confirm("password"))

    @model_validator(mode="after")
    def _engineer_fields(self) -> RegisterIn:
        if self.account_type == "ENGINEER":
            if not self.phone:
                raise ValueError("Le téléphone est obligatoire pour un ingénieur.")
            if self.engineer_profile is None:
                raise ValueError("Le profil professionnel est obligatoire.")
        elif self.engineer_profile is not None:
            raise ValueError("Le profil professionnel est réservé aux ingénieurs.")
        return self


class LoginIn(InputModel):
    # L'email n'est pas validé strictement ici : une adresse mal formée doit produire
    # la même réponse générique qu'un compte inexistant.
    email: str = Field(min_length=1, max_length=320)
    password: str = Field(min_length=1, max_length=PASSWORD_MAX)


class TokenIn(InputModel):
    token: str = Token


class ResetPasswordIn(InputModel):
    token: str = Token
    password: str = Field(max_length=PASSWORD_MAX)
    password_confirm: str = Field(max_length=PASSWORD_MAX)

    _strong = field_validator("password")(classmethod(lambda cls, v, info: _strong(v, info)))
    _confirm = field_validator("password_confirm")(_confirm("password"))


class ChangePasswordIn(InputModel):
    current_password: str = Field(min_length=1, max_length=PASSWORD_MAX)
    new_password: str = Field(max_length=PASSWORD_MAX)
    new_password_confirm: str = Field(max_length=PASSWORD_MAX)

    @field_validator("new_password")
    @classmethod
    def _new(cls, value: str, info: ValidationInfo) -> str:
        validate_password(value)
        if value == info.data.get("current_password"):
            raise ValueError("Le nouveau mot de passe doit être différent de l'actuel.")
        return value

    _confirm = field_validator("new_password_confirm")(_confirm("new_password"))


class MfaCodeIn(InputModel):
    code: str = Field(pattern=r"^\d{6}$")


class MfaChallengeIn(MfaCodeIn):
    challenge_token: str = Token


class RecoveryChallengeIn(InputModel):
    challenge_token: str = Token
    recovery_code: str = Field(min_length=10, max_length=14, pattern=r"^[A-Za-z0-9\- ]+$")


class PasswordIn(InputModel):
    password: str = Field(min_length=1, max_length=PASSWORD_MAX)


class PasswordAndCodeIn(PasswordIn):
    code: str = Field(min_length=6, max_length=14, pattern=r"^[A-Za-z0-9\- ]+$")


class EnrollmentIn(InputModel):
    challenge_token: str = Token


class EnrollmentConfirmIn(MfaCodeIn):
    challenge_token: str = Token


# --- Sorties -----------------------------------------------------------------------------------


class SessionUser(OutputModel):
    id: uuid.UUID
    email: str
    first_name: str
    last_name: str
    role_code: str
    role_name: str
    role_kind: Literal["CLIENT", "ENGINEER", "ADMIN"]
    permissions: list[str]
    avatar_url: str | None
    mfa_enabled: bool


class AuthenticatedOut(OutputModel):
    status: Literal["authenticated"] = "authenticated"
    access_token: str
    token_type: Literal["bearer"] = "bearer"  # noqa: S105 - type de jeton, pas un secret
    expires_at: datetime
    user: SessionUser
    recovery_codes_remaining: int | None = None


class MfaRequiredOut(OutputModel):
    status: Literal["mfa_required"] = "mfa_required"
    challenge_token: str
    expires_at: datetime
    methods: list[Literal["totp", "recovery_code"]] = Field(
        default_factory=lambda: ["totp", "recovery_code"]  # type: ignore[arg-type]
    )


class MfaEnrollmentRequiredOut(OutputModel):
    status: Literal["mfa_enrollment_required"] = "mfa_enrollment_required"
    challenge_token: str
    expires_at: datetime


LoginOut = AuthenticatedOut | MfaRequiredOut | MfaEnrollmentRequiredOut


class MfaStatusOut(OutputModel):
    enabled: bool
    enabled_at: datetime | None
    required_by_role: bool
    recovery_codes_remaining: int


class MfaSetupOut(OutputModel):
    secret: str
    otpauth_uri: str


class RecoveryCodesOut(OutputModel):
    recovery_codes: list[str]


class EnrollmentConfirmOut(AuthenticatedOut):
    recovery_codes: list[str]


class InvitationPreviewOut(OutputModel):
    email: str
    first_name: str
    last_name: str
    role_name: str
    expires_at: datetime


class AcceptInvitationIn(InputModel):
    token: str = Token
    first_name: str = Field(max_length=200)
    last_name: str = Field(max_length=200)
    phone: str | None = Field(default=None, max_length=30)
    password: str = Field(max_length=PASSWORD_MAX)
    password_confirm: str = Field(max_length=PASSWORD_MAX)
    # Contrôlés par le service : la version acceptée doit être celle en vigueur.
    accept_terms: bool = False
    terms_version_id: uuid.UUID | None = None

    _names = field_validator("first_name", "last_name")(
        classmethod(lambda cls, v: validate_person_name(v))
    )

    @field_validator("phone")
    @classmethod
    def _phone(cls, value: str | None) -> str | None:
        return normalize_phone(value)

    _strong = field_validator("password")(classmethod(lambda cls, v, info: _strong(v, info)))
    _confirm = field_validator("password_confirm")(_confirm("password"))


class ProvidersOut(OutputModel):
    google: bool
