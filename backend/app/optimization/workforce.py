"""Contraintes numériques partagées par l'ordonnancement et les simulations d'effectif."""

from datetime import date
from itertools import pairwise
from typing import Self
from uuid import UUID

from pydantic import Field, model_validator

from app.core.schemas import InputModel, OutputModel


class Shortage(InputModel):
    start: date
    end: date
    unavailable: int = Field(ge=1, le=10000)

    @model_validator(mode="after")
    def ordered(self) -> Self:
        if self.end < self.start:
            raise ValueError("La fin de la réduction précède son début.")
        return self


class Incident(InputModel):
    task_id: UUID
    available_on: date
    material_id: UUID | None = None
    reason: str = Field(min_length=1, max_length=1000)


class Allocation(OutputModel):
    start: date
    end: date
    used: int
    available: int
    tasks: list[UUID]


def allocation(
    days: list[date],
    slots: dict[UUID, tuple[int, int, int]],
    losses: list[tuple[int, int, int]],
    capacity: int,
) -> list[Allocation]:
    points = sorted({p for a, b, _ in [*slots.values(), *losses] for p in (a, b)})
    rows = []
    for a, b in pairwise(points):
        active = [i for i, (start, end, _) in slots.items() if start <= a < end]
        if active:
            rows.append(
                Allocation(
                    start=days[a],
                    end=days[b - 1],
                    tasks=active,
                    used=sum(slots[i][2] for i in active),
                    available=capacity - sum(n for left, right, n in losses if left <= a < right),
                )
            )
    return rows
