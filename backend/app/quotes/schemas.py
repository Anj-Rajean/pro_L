"""Schémas du catalogue des prestations et des devis."""

from __future__ import annotations

import uuid
from datetime import date, datetime
from decimal import Decimal
from typing import Any, Literal, get_args

from pydantic import Field, field_validator, model_validator

from app.ai.schemas import ProjectAiOut
from app.core.schemas import InputModel, OutputModel
from app.core.types import Num
from app.core.validation import MADAGASCAR_REGIONS, clean_text, normalize_email, normalize_phone
from app.estimation.schemas import CharacteristicsOut

Unit = Literal["m²", "m³", "ml", "kg", "t", "u", "ens", "forfait", "jour", "h", "sac", "l"]


def _text(v: str, max_length: int) -> str:
    v = clean_text(v, max_length=max_length)
    if not v:
        raise ValueError("Ce champ est obligatoire.")
    return v


class ServiceIn(InputModel):
    designation: str = Field(max_length=300)
    category: str = Field(max_length=120)
    unit: Unit
    unit_price: Decimal = Field(ge=0, lt=Decimal("1e12"), max_digits=14, decimal_places=2)
    active: bool = True

    @field_validator("designation")
    @classmethod
    def _designation(cls, v: str) -> str:
        return _text(v, 160)

    @field_validator("category")
    @classmethod
    def _category(cls, v: str) -> str:
        return _text(v, 60)


class ServiceOut(OutputModel):
    id: uuid.UUID
    designation: str
    category: str
    unit: str
    unit_price: Num
    active: bool


MoneyKind = Literal["percent", "amount"]


class QuoteSettingsIn(InputModel):
    default_tax_rate: Decimal | None = Field(default=None, ge=0, le=100, decimal_places=2)


class QuoteSettingsOut(OutputModel):
    default_tax_rate: Num | None


class QuoteDetailsIn(InputModel):
    client_name: str = Field(min_length=1, max_length=160)
    client_email: str = Field(default="", max_length=254)
    client_phone: str = Field(default="", max_length=50)
    client_address: str = Field(default="", max_length=255)
    engineer_name: str = Field(min_length=1, max_length=160)
    engineer_email: str = Field(default="", max_length=254)
    engineer_phone: str = Field(default="", max_length=50)
    site_address: str = Field(min_length=1, max_length=255)
    site_city: str = Field(min_length=1, max_length=100)
    site_region: str = Field(default="", max_length=100)
    description: str = Field(default="", max_length=4000)
    characteristics: CharacteristicsOut | None = None

    @field_validator("client_email", "engineer_email")
    @classmethod
    def _email(cls, value: str) -> str:
        return normalize_email(value) if value.strip() else ""

    @field_validator("client_phone", "engineer_phone")
    @classmethod
    def _phone(cls, value: str) -> str:
        return normalize_phone(value) or ""

    @field_validator("site_region")
    @classmethod
    def _region(cls, value: str) -> str:
        value = clean_text(value, max_length=100)
        if value and value not in MADAGASCAR_REGIONS:
            raise ValueError("Région inconnue.")
        return value

    @field_validator("client_address")
    @classmethod
    def _address(cls, value: str) -> str:
        return clean_text(value, max_length=255)

    @field_validator("description")
    @classmethod
    def _description(cls, value: str) -> str:
        return clean_text(value, max_length=4000, multiline=True)

    @field_validator("client_name", "engineer_name", "site_address", "site_city")
    @classmethod
    def _required(cls, value: str) -> str:
        return _text(value, 255)


class QuoteFinancialsOut(OutputModel):
    subtotal_ht: Num
    discount_amount: Num
    total_ht: Num
    tax_amount: Num
    total_ttc: Num
    deposit_amount: Num
    balance_after_deposit: Num


class QuoteLineIn(InputModel):
    description: str = Field(default="", max_length=1000)
    discount_kind: MoneyKind = "percent"
    discount_value: Decimal = Field(default=Decimal(0), ge=0, lt=Decimal("1e13"), decimal_places=2)
    prediction_id: uuid.UUID | None = None
    prediction_code: str | None = Field(default=None, max_length=80)
    custom_unit: bool = False
    category: str | None = Field(default=None, max_length=60)
    service_id: uuid.UUID | None = None
    designation: str = Field(max_length=300)
    unit: str = Field(min_length=1, max_length=20)
    quantity: Decimal = Field(gt=0, le=Decimal("1e8"), max_digits=12, decimal_places=3)
    unit_price: Decimal = Field(ge=0, lt=Decimal("1e12"), max_digits=14, decimal_places=2)

    @model_validator(mode="after")
    def _validate_source(self) -> QuoteLineIn:
        if not self.custom_unit and self.unit not in get_args(Unit):
            raise ValueError("Indiquez explicitement une unité personnalisée.")
        if (self.prediction_id is None) != (self.prediction_code is None):
            raise ValueError("Référence de prédiction incomplète.")
        return self

    @field_validator("description")
    @classmethod
    def _clean_description(cls, value: str) -> str:
        return clean_text(value, max_length=1000, multiline=True)

    @field_validator("category")
    @classmethod
    def _clean_lot(cls, value: str | None) -> str | None:
        return clean_text(value or "", max_length=60) or None

    @field_validator("unit")
    @classmethod
    def _unit(cls, v: str) -> str:
        return _text(v, 20)

    @field_validator("designation")
    @classmethod
    def _designation(cls, v: str) -> str:
        return _text(v, 160)


class QuoteCreateIn(InputModel):
    copy_previous: bool = True
    revision: bool = False


class QuoteTerms(InputModel):
    payment: str = Field(default="", max_length=2000)
    schedule: str = Field(default="", max_length=2000)
    conditions: str = Field(default="", max_length=2000)
    special: str = Field(default="", max_length=2000)
    exclusions: str = Field(default="", max_length=2000)

    @field_validator("*")
    @classmethod
    def _clean_terms(cls, value: str) -> str:
        return clean_text(value, max_length=2000, multiline=True)


class QuoteUpdateIn(InputModel):
    lots: list[str] = Field(default_factory=list, max_length=200)
    terms: QuoteTerms = Field(default_factory=QuoteTerms)
    details: QuoteDetailsIn | None = None
    tax_rate: Decimal | None = Field(default=None, ge=0, le=100, decimal_places=2)
    discount_kind: MoneyKind = "percent"
    discount_value: Decimal = Field(default=Decimal(0), ge=0, lt=Decimal("1e13"), decimal_places=2)
    deposit_kind: MoneyKind = "percent"
    deposit_value: Decimal = Field(default=Decimal(0), ge=0, lt=Decimal("1e13"), decimal_places=2)
    proposed_start: date | None = None
    proposed_end: date | None = None
    valid_until: date | None = None
    notes: str | None = Field(default=None, max_length=6000)
    lines: list[QuoteLineIn] = Field(max_length=200)

    @field_validator("lots")
    @classmethod
    def _lots(cls, values: list[str]) -> list[str]:
        clean = [_text(v, 60) for v in values]
        if len(set(clean)) != len(clean):
            raise ValueError("Chaque lot doit avoir un nom distinct.")
        return clean

    @field_validator("notes")
    @classmethod
    def _notes(cls, v: str | None) -> str | None:
        return (clean_text(v, max_length=4000, multiline=True) or None) if v is not None else None


Decision = Literal["accepter", "refuser", "reviser"]


class QuoteResponseIn(InputModel):
    decision: Decision
    comment: str | None = Field(default=None, max_length=1500)

    @field_validator("comment")
    @classmethod
    def _comment(cls, v: str | None) -> str | None:
        return (clean_text(v, max_length=1000, multiline=True) or None) if v is not None else None

    @model_validator(mode="after")
    def _comment_required(self) -> QuoteResponseIn:
        if self.decision == "reviser" and not self.comment:
            raise ValueError("Précisez les modifications souhaitées.")
        return self


class PredictionIn(InputModel):
    ai_parameters: dict[str, Any] | None = None


class PredictionOut(OutputModel):
    id: uuid.UUID
    created_at: datetime
    parameters: dict[str, Any]
    result: ProjectAiOut


class AmendmentIn(InputModel):
    description: str = Field(min_length=1, max_length=2000)
    amount_ht: Decimal = Field(gt=Decimal("-1e13"), lt=Decimal("1e13"), decimal_places=2)
    proposed_end: date | None = None

    @field_validator("description")
    @classmethod
    def _description(cls, value: str) -> str:
        return _text(value, 2000)


class AmendmentDecisionIn(InputModel):
    amendment_id: uuid.UUID
    decision: Literal["accepter", "refuser"]


class AmendmentOut(OutputModel):
    id: uuid.UUID
    description: str
    amount_ht: Num
    proposed_end: date | None
    status: str
    created_at: datetime
    responded_at: datetime | None


class QuoteLineOut(OutputModel):
    description: str
    discount_kind: MoneyKind
    discount_value: Num
    prediction_id: uuid.UUID | None
    prediction_code: str | None
    id: uuid.UUID
    service_id: uuid.UUID | None
    position: int
    category: str | None
    designation: str
    unit: str
    quantity: Num
    unit_price: Num
    amount: Num


class QuoteReviewIn(InputModel):
    state: Literal["brouillon", "verification", "pret"]


class QuoteOut(OutputModel):
    review_state: str = "brouillon"
    lots: list[str]
    terms: QuoteTerms
    can_revise: bool
    can_withdraw: bool
    can_amend: bool
    can_answer_amendment: bool
    amendments: list[AmendmentOut]
    revised_total_ht: Num | None
    revised_total_ttc: Num
    details: QuoteDetailsIn | None = None
    tax_rate: Num | None = None
    discount_kind: str = "percent"
    discount_value: Num = Decimal(0)
    deposit_kind: str = "percent"
    deposit_value: Num = Decimal(0)
    financials: QuoteFinancialsOut | None = None
    proposed_start: date | None = None
    proposed_end: date | None = None
    id: uuid.UUID
    reference: str
    request_id: uuid.UUID
    request_reference: str
    request_title: str
    version: int
    status: str
    valid_until: date | None
    total: Num
    notes: str | None
    client_comment: str | None
    sent_at: datetime | None
    responded_at: datetime | None
    created_at: datetime
    lines: list[QuoteLineOut]
    engineer_name: str
    client_name: str
    is_expired: bool
    can_edit: bool
    can_respond: bool
    project_id: uuid.UUID | None
