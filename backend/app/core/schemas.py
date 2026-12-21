"""Bases communes des schémas Pydantic."""

from __future__ import annotations

from decimal import Decimal
from typing import get_args

from pydantic import BaseModel, ConfigDict, Field, ValidationError, model_validator
from pydantic_core import InitErrorDetails


class InputModel(BaseModel):
    """Entrée stricte : tout champ inconnu est refusé (protection contre l'affectation de masse)."""

    model_config = ConfigDict(extra="forbid")

    @model_validator(mode="before")
    @classmethod
    def _no_boolean_numbers(cls, data: object) -> object:
        # Conserver les décimaux textuels, mais jamais assimiler true/false à 1/0.
        if not isinstance(data, dict):
            return data
        errors: list[InitErrorDetails] = []
        for key, value in data.items():
            if not isinstance(value, bool) or key not in cls.model_fields:
                continue
            annotation = cls.model_fields[key].annotation
            types = get_args(annotation) or (annotation,)
            if bool not in types and any(t in (int, float, Decimal) for t in types):
                errors.append(
                    {
                        "type": "value_error",
                        "loc": (key,),
                        "input": value,
                        "ctx": {"error": ValueError("Saisissez un nombre, pas un booléen.")},
                    }
                )
        if errors:
            raise ValidationError.from_exception_data(cls.__name__, errors)
        return data


class OutputModel(BaseModel):
    model_config = ConfigDict(from_attributes=True)


class Message(BaseModel):
    message: str


class Page[T](BaseModel):
    items: list[T]
    total: int
    page: int
    page_size: int


class PageParams(InputModel):
    page: int = Field(default=1, ge=1, le=10_000)
    page_size: int = Field(default=20, ge=1, le=100)

    @property
    def offset(self) -> int:
        return (self.page - 1) * self.page_size
