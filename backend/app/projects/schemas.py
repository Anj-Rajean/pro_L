"""Schémas des projets, de la planification et du suivi."""

from __future__ import annotations

import uuid
from datetime import date, datetime
from decimal import Decimal
from typing import Any, Literal

from pydantic import Field, field_validator, model_validator

from app.construction.schemas import PersonOut
from app.core.schemas import InputModel, OutputModel
from app.core.types import Num
from app.core.validation import clean_text


def _req(v: str, max_length: int) -> str:
    v = clean_text(v, max_length=max_length)
    if not v:
        raise ValueError("Ce champ est obligatoire.")
    return v


def _opt(v: str | None, max_length: int, *, multiline: bool = True) -> str | None:
    if v is None:
        return None
    return clean_text(v, max_length=max_length, multiline=multiline) or None


class ProjectUpdateIn(InputModel):
    planning_action: Literal["keep", "shift"] | None = None
    name: str = Field(max_length=200)
    start_date: date | None = None
    planned_end_date: date | None = None

    @field_validator("name")
    @classmethod
    def _name(cls, v: str) -> str:
        return _req(v, 120)

    @model_validator(mode="after")
    def _dates(self) -> ProjectUpdateIn:
        if (
            self.planning_action != "shift"
            and self.start_date
            and self.planned_end_date
            and self.planned_end_date < self.start_date
        ):
            raise ValueError("La fin prévue précède le début.")
        return self


ProjectTransition = Literal["demarrer", "suspendre", "reprendre", "terminer", "rouvrir"]


class TransitionIn(InputModel):
    action: ProjectTransition
    note: str | None = Field(default=None, max_length=800)

    @field_validator("note")
    @classmethod
    def _note(cls, v: str | None) -> str | None:
        return _opt(v, 500)


class ReceptionIn(InputModel):
    accepted: Literal[True]
    version: int | None = Field(default=None, ge=1)
    note: str | None = Field(default=None, max_length=1500)

    @field_validator("note")
    @classmethod
    def _note(cls, v: str | None) -> str | None:
        return _opt(v, 1000)


class StageIn(InputModel):
    duplicate_of: uuid.UUID | None = None
    name: str = Field(max_length=200)
    position: int | None = Field(default=None, ge=1, le=100)

    @field_validator("name")
    @classmethod
    def _name(cls, v: str) -> str:
        return _req(v, 120)


TaskPriority = Literal["faible", "normale", "elevee", "urgente"]


class TaskIn(InputModel):
    responsible_name: str | None = Field(default=None, max_length=120)
    depends_on: list[uuid.UUID] | None = Field(default=None, max_length=50)
    remaining_days: int | None = Field(default=None, gt=0, le=1000)
    finish_by: date | None = Field(default=None, ge=date(2000, 1, 1), le=date(2100, 12, 31))

    @field_validator("responsible_name")
    @classmethod
    def _responsible(cls, value: str | None) -> str | None:
        return _opt(value, 120, multiline=False)

    position: int | None = Field(default=None, ge=1, le=500)
    work_kind: Literal["work", "prior_study", "reception"] | None = None
    quote_line_id: uuid.UUID | None = None
    target_quantity: Decimal | None = Field(
        default=None, gt=0, le=Decimal("1e10"), decimal_places=3
    )
    unit: str | None = Field(default=None, max_length=20)
    archive_reason: str | None = Field(default=None, min_length=3, max_length=500)
    stage_id: uuid.UUID
    parent_id: uuid.UUID | None = None
    name: str = Field(max_length=300)
    description: str | None = Field(default=None, max_length=6000)
    start_date: date | None = None
    end_date: date | None = None
    duration_days: Decimal | None = Field(default=None, ge=0, le=1000, decimal_places=2)
    planned_workers: int | None = Field(default=None, ge=1, le=500)
    priority: TaskPriority = "normale"

    @field_validator("name")
    @classmethod
    def _name(cls, v: str) -> str:
        return _req(v, 160)

    @field_validator("description")
    @classmethod
    def _description(cls, v: str | None) -> str | None:
        return _opt(v, 4000)

    @field_validator("unit")
    @classmethod
    def _unit(cls, v: str | None) -> str | None:
        return _opt(v, 20)

    @model_validator(mode="after")
    def _dates(self) -> TaskIn:
        if (self.remaining_days is not None or self.finish_by) and (
            (self.remaining_days is not None and self.finish_by)
            or self.end_date
            or self.duration_days is not None
        ):
            raise ValueError("Choisissez la durée, la fin prévue ou le reste à faire.")
        if (self.target_quantity is not None) != bool(self.unit and self.unit.strip()):
            raise ValueError("Indiquez une quantité positive et son unité.")
        if self.start_date and self.end_date and self.end_date < self.start_date:
            raise ValueError("La date de fin précède la date de début.")
        return self


class TaskDatesIn(InputModel):
    start_date: date = Field(ge=date(2000, 1, 1), le=date(2100, 12, 31))
    duration_days: Decimal = Field(ge=0, le=1000, decimal_places=2)


class TaskDatesOut(OutputModel):
    start_date: date
    end_date: date


class ScheduleIn(InputModel):
    """Déplacement (début seul : la durée est conservée) ou redimensionnement d'une tâche."""

    start_date: date = Field(ge=date(2000, 1, 1), le=date(2100, 12, 31))
    end_date: date | None = None

    @model_validator(mode="after")
    def _dates(self) -> ScheduleIn:
        if self.end_date and self.end_date < self.start_date:
            raise ValueError("La date de fin précède la date de début.")
        if self.end_date and (self.end_date - self.start_date).days > 1300:
            raise ValueError("Une tâche dure 1 000 jours ouvrés au maximum.")
        return self


class BlockIn(InputModel):
    blocked: bool
    reason: str | None = Field(default=None, max_length=1500)

    @field_validator("reason")
    @classmethod
    def _reason(cls, v: str | None) -> str | None:
        return _opt(v, 1000)


class DependenciesIn(InputModel):
    depends_on: list[uuid.UUID] = Field(max_length=50)


class ProgressIn(InputModel):
    observed_on: date | None = None
    delay: bool | None = None
    measured_quantity: Decimal | None = Field(
        default=None, ge=0, le=Decimal("1e10"), decimal_places=3
    )
    validated: bool = False
    verified: bool = False
    source: str | None = Field(default=None, max_length=200)
    progress: Decimal | None = Field(default=None, ge=0, le=100, max_digits=5, decimal_places=2)
    observation: str | None = Field(default=None, max_length=1500)

    @model_validator(mode="after")
    def check_progress(self) -> ProgressIn:
        if (self.measured_quantity is None) == (self.progress is None):
            raise ValueError("Indiquez une mesure ou un pourcentage.")
        if self.delay is not None and not self.observation:
            raise ValueError("Précisez le motif du retard ou sa résolution.")
        if self.verified and (self.measured_quantity is None or not (self.source or "").strip()):
            raise ValueError("Précisez la source de la mesure vérifiée.")
        return self

    @field_validator("observation")
    @classmethod
    def _obs(cls, v: str | None) -> str | None:
        return _opt(v, 1000)


class MaterialIn(InputModel):
    task_id: uuid.UUID | None = None
    name: str = Field(max_length=200)
    unit: str = Field(max_length=40)
    planned_quantity: Decimal = Field(ge=0, le=Decimal("1e10"), max_digits=14, decimal_places=3)
    used_quantity: Decimal = Field(
        default=Decimal(0), ge=0, le=Decimal("1e10"), max_digits=14, decimal_places=3
    )
    unit_price: Decimal = Field(ge=0, le=Decimal("1e12"), max_digits=14, decimal_places=2)
    note: str | None = Field(default=None, max_length=2000)

    @field_validator("name")
    @classmethod
    def _name(cls, v: str) -> str:
        return _req(v, 120)

    @field_validator("unit")
    @classmethod
    def _unit(cls, v: str) -> str:
        return _req(v, 20)

    @field_validator("note")
    @classmethod
    def _note(cls, v: str | None) -> str | None:
        return _opt(v, 1000)


class PredictionReviewIn(InputModel):
    decision: Literal["valider", "rejeter"]
    apply: bool = True
    note: str | None = Field(default=None, max_length=1500)

    @field_validator("note")
    @classmethod
    def _note(cls, v: str | None) -> str | None:
        return _opt(v, 1000)


class LaborIn(InputModel):
    id: uuid.UUID | None = None
    worker: str = Field(min_length=1, max_length=100)
    qualification: str = Field(min_length=1, max_length=100)
    unit: Literal["jour", "heure"]
    planned: Decimal = Field(ge=0, le=100000, decimal_places=2)
    actual: Decimal | None = Field(default=None, ge=0, le=100000, decimal_places=2)
    rate: Decimal = Field(ge=0, le=Decimal("1e11"), decimal_places=2)
    receipt: str | None = Field(default=None, max_length=120)

    @field_validator("worker", "qualification")
    @classmethod
    def clean_name(cls, v: str) -> str:
        return _req(v, 100)


class LaborOut(OutputModel):
    id: uuid.UUID
    task_id: uuid.UUID
    worker: str
    qualification: str
    unit: str
    planned: Num
    actual: Num | None
    rate: Num
    receipt: str | None
    planned_cost: Num
    actual_cost: Num | None


class ProgressUpdateOut(OutputModel):
    observed_on: date
    available_on: date | None = None
    delay: bool | None = None
    measured_quantity: Num | None
    validated: bool
    verified: bool
    source: str | None
    id: uuid.UUID
    previous_progress: Num
    progress: Num
    previous_status: str | None
    status: str | None
    observation: str | None
    author_name: str | None
    created_at: datetime


class PhotoOut(OutputModel):
    id: uuid.UUID
    task_id: uuid.UUID
    caption: str | None
    created_at: datetime


class StageDelayIn(InputModel):
    task_ids: set[uuid.UUID] = Field(min_length=1, max_length=500)
    reason: str = Field(max_length=1000)
    available_on: date | None = None
    resolved: bool = False

    @field_validator("reason")
    @classmethod
    def _reason(cls, value: str) -> str:
        text = _opt(value, 1000)
        if not text:
            raise ValueError("Précisez le motif.")
        return text


class ActiveDelayOut(OutputModel):
    available_on: date | None = None
    id: uuid.UUID
    reason: str


class TaskOut(OutputModel):
    active_delay: ActiveDelayOut | None = None
    responsible_name: str | None = None
    initial_quantity: Num | None = None
    initial_unit: str | None = None
    work_kind: str
    archive_reason: str | None
    quote_line_id: uuid.UUID | None
    target_quantity: Num | None
    unit: str | None
    measured_quantity: Num | None
    baseline_days: Num | None
    baseline_start: date | None
    baseline_end: date | None
    validated_at: datetime | None
    id: uuid.UUID
    stage_id: uuid.UUID
    parent_id: uuid.UUID | None
    name: str
    description: str | None
    position: int
    start_date: date | None
    end_date: date | None
    duration_days: Num | None
    planned_workers: int | None
    progress: Num
    status: str
    depends_on: list[uuid.UUID]
    priority: str
    actual_start_date: date | None
    actual_end_date: date | None
    has_children: bool
    is_late: bool
    photo_count: int


class StageOut(OutputModel):
    baseline_end: date | None = None
    variance_days: int | None = None
    start_date: date | None = None
    end_date: date | None = None
    duration_days: Num | None
    description: str | None
    work_kind: str
    id: uuid.UUID
    name: str
    position: int
    progress: Num


class MaterialOut(OutputModel):
    id: uuid.UUID
    task_id: uuid.UUID | None
    name: str
    unit: str
    planned_quantity: Num
    used_quantity: Num
    unit_price: Num
    planned_cost: Num
    used_cost: Num
    note: str | None


class PredictionOut(OutputModel):
    id: uuid.UUID
    method: str
    model_version: int | None
    cost: Num
    duration_months: Num
    resources: dict[str, Any]
    status: str
    review_note: str | None
    reviewed_at: datetime | None
    created_at: datetime


class ProjectSummaryOut(OutputModel):
    workforce_capacity: int | None = None
    baseline_end_date: date | None = None
    contract_end_date: date | None = None
    # Jours calendaires entre la fin réelle ou prévue et l'échéance contractuelle.
    contract_gap_days: int | None = None
    progress_available: bool = False
    can_edit_dates: bool = False
    can_cancel: bool = False
    id: uuid.UUID
    reference: str
    name: str
    status: str
    progress: Num
    budget: Num
    start_date: date | None
    planned_end_date: date | None
    client: PersonOut
    engineer: PersonOut
    created_at: datetime
    request_id: uuid.UUID
    quote_id: uuid.UUID
    city: str
    surface: Num
    levels: int
    house_model: str | None = None
    construction_type: str
    roof_type: str
    finish_level: str
    land_area: Num | None
    # Première étape inachevée du planning ; vide si rien n'est planifié ou si tout est fini.
    current_stage: str | None
    late_tasks: int
    cover_photo_id: uuid.UUID | None
    last_activity_at: datetime


class ProjectEventOut(OutputModel):
    """Événement du projet communicable au client (aucune donnée technique ou de sécurité)."""

    id: str
    task_id: uuid.UUID | None = None
    photo_ids: list[uuid.UUID] = Field(default_factory=list)
    incident: bool = False
    kind: Literal["projet", "planning", "avancement", "photo", "reception"]
    title: str
    detail: str | None
    author_name: str | None
    created_at: datetime


class ProjectDetailOut(ProjectSummaryOut):
    holidays: list[date]
    handover: dict[str, Any]
    work_blockers: list[str]
    labor: list[LaborOut]
    cancelled_at: datetime | None = None
    cancellation_reason: str | None = None
    actual_start_date: date | None
    actual_end_date: date | None
    reception_validated_at: datetime | None
    reception_note: str | None
    closed_at: datetime | None
    stages: list[StageOut]
    tasks: list[TaskOut]
    materials: list[MaterialOut]
    materials_planned_cost: Num
    materials_used_cost: Num
    predictions: list[PredictionOut]
    warnings: list[str]
    can_manage: bool
    can_receive: bool
    can_close: bool
    can_reopen: bool


class CriticalTaskOut(OutputModel):
    id: uuid.UUID
    name: str
    duration_days: Num
    early_start: Num
    early_finish: Num
    late_start: Num
    late_finish: Num
    total_float: Num
    free_float: Num
    critical: bool
    start_date: date | None
    end_date: date | None


class CriticalPathOut(OutputModel):
    """Vide tant qu'une tâche élémentaire n'a pas de durée validée (`missing`)."""

    missing: list[str]
    total_days: Num | None
    start_date: date | None
    end_date: date | None
    tasks: list[CriticalTaskOut]


class PlanningPredictionIn(InputModel):
    ai_parameters: dict[str, Any]


class ProjectCancelIn(InputModel):
    reason: str = Field(min_length=1, max_length=1000)

    @field_validator("reason")
    @classmethod
    def _reason(cls, value: str) -> str:
        return _req(value, 1000)
