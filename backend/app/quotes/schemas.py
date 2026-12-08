"""Schémas du catalogue des prestations et des devis."""

from __future__ import annotations

import uuid
from datetime import date, datetime
from decimal import Decimal
from typing import Literal

from pydantic import Field, field_validator, model_validator

from app.core.schemas import InputModel, OutputModel
from app.core.types import Num
from app.core.validation import clean_text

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
    unit_price: Decimal = Field(ge=0, le=Decimal("1e12"), max_digits=14, decimal_places=2)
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


class QuoteLineIn(InputModel):
    service_id: uuid.UUID | None = None
    designation: str = Field(max_length=300)
    unit: Unit
    quantity: Decimal = Field(gt=0, le=Decimal("1e8"), max_digits=12, decimal_places=3)
    unit_price: Decimal = Field(ge=0, le=Decimal("1e12"), max_digits=14, decimal_places=2)

    @field_validator("designation")
    @classmethod
    def _designation(cls, v: str) -> str:
        return _text(v, 160)


class QuoteCreateIn(InputModel):
    copy_previous: bool = True


class QuoteUpdateIn(InputModel):
    valid_until: date | None = None
    notes: str | None = Field(default=None, max_length=6000)
    lines: list[QuoteLineIn] = Field(max_length=200)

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


class QuoteLineOut(OutputModel):
    id: uuid.UUID
    service_id: uuid.UUID | None
    position: int
    category: str | None
    designation: str
    unit: str
    quantity: Num
    unit_price: Num
    amount: Num


class QuoteOut(OutputModel):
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
