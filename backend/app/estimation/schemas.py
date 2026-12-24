"""Schémas de la simulation, du référentiel et du modèle de prédiction."""

from __future__ import annotations

import uuid
from datetime import datetime
from decimal import Decimal
from typing import Any, Literal

from pydantic import Field, ValidationInfo, field_validator

from app.core.schemas import InputModel, OutputModel
from app.core.types import Num
from app.core.validation import MADAGASCAR_REGIONS, clean_text

ConstructionType = Literal["maconnerie_briques", "beton_arme", "bois", "mixte"]
RoofType = Literal["tole", "tuiles", "dalle"]
FinishLevel = Literal["economique", "standard", "haut_standing"]


def minimum_room_count(levels: int) -> int:
    """Le rez-de-chaussée peut être réservé aux espaces communs."""
    return max(1, levels - 1)


def check_layout(surface: float, levels: int, bedrooms: int, bathrooms: int) -> None:
    # Hypothèses du simulateur : RDC disponible pour le séjour, un sanitaire
    # pour deux niveaux, 15 m² réservés aux espaces communs. Pas une norme.
    if bedrooms < minimum_room_count(levels):
        raise ValueError(
            f"Pour {levels} niveaux, prévoyez au moins {minimum_room_count(levels)} chambres."
        )
    if bathrooms < (levels + 1) // 2:
        raise ValueError(
            f"Pour {levels} niveaux, prévoyez au moins {(levels + 1) // 2} salles d’eau."
        )
    if bedrooms > 5 * levels:
        raise ValueError(
            f"Le simulateur accepte au maximum {5 * levels} chambres pour cette maison."
        )
    if bathrooms > 4 * levels:
        raise ValueError("Le simulateur accepte au maximum 4 salles d’eau de plain-pied.")
    minimum = max(20 * levels, 15 + 9 * bedrooms + 3 * bathrooms)
    if surface < minimum:
        raise ValueError(f"Cette configuration demande au moins {minimum} m² habitables.")


class CharacteristicsIn(InputModel):
    """CaracteristiqueConstruction : bornes identiques aux contraintes de la base."""

    surface: Decimal = Field(ge=9, le=2000, max_digits=8, decimal_places=2)
    levels: int = Field(ge=1, le=5)
    rooms: int = Field(ge=1, le=40)
    construction_type: ConstructionType
    roof_type: RoofType
    finish_level: FinishLevel = "standard"
    region: str | None = Field(default=None, max_length=100)

    @field_validator("rooms")
    @classmethod
    def _room_density(cls, rooms: int, info: ValidationInfo) -> int:
        surface = info.data.get("surface")
        if surface is not None and 4 * rooms > surface:
            raise ValueError("Prévoyez au moins 4 m² par pièce ou vérifiez la surface totale.")
        return rooms

    @field_validator("region")
    @classmethod
    def _region(cls, v: str | None) -> str | None:
        if v is None:
            return None
        v = clean_text(v, max_length=60) or None
        if v is not None and v not in MADAGASCAR_REGIONS:
            raise ValueError("Région inconnue.")
        return v


HouseModel = Literal["Compacte", "Fihavanana", "Imerina", "Sava", "Nosy"]


class HouseCharacteristicsIn(CharacteristicsIn):
    """Le style est une information de présentation, indépendante des prédictions."""

    house_model: HouseModel | None = None

    @field_validator("house_model")
    @classmethod
    def _check_levels(cls, value: HouseModel | None, info: ValidationInfo) -> HouseModel | None:
        if value == "Compacte" and info.data.get("levels", 1) != 1:
            raise ValueError("La maison compacte est limitée au RDC.")
        return value


class SimulationIn(HouseCharacteristicsIn):
    ai_parameters: dict[str, Any] | None = None

    label: str | None = Field(default=None, max_length=200)

    @field_validator("label")
    @classmethod
    def _label(cls, v: str | None) -> str | None:
        return (clean_text(v, max_length=120) or None) if v is not None else None


class MaterialEstimate(OutputModel):
    label: str | None = None

    code: str
    unit: str
    quantity: Num


class ResourcesOut(OutputModel):
    workers: int
    worker_days: int
    materials: list[MaterialEstimate]


class EstimateOut(OutputModel):
    model_name: str | None = None

    method: Literal["regles", "modele"]
    model_version: int | None
    cost: Num
    cost_per_m2: Num
    duration_months: Num
    resources: ResourcesOut
    warnings: list[str]
    disclaimer: str


class CharacteristicsOut(OutputModel):
    house_model: HouseModel | None = None
    surface: Num
    levels: int
    rooms: int
    construction_type: str
    roof_type: str
    finish_level: str
    region: str | None


class LinkedDemandOut(OutputModel):
    id: uuid.UUID
    reference: str


class SimulationOut(CharacteristicsOut):
    ai_parameters: dict[str, Any] | None = None

    id: uuid.UUID
    label: str | None
    created_at: datetime
    # Date de la dernière estimation : postérieure à la création après une modification.
    estimated_at: datetime
    demands: list[LinkedDemandOut]
    estimate: EstimateOut


class ReferenceOut(OutputModel):
    code: str
    category: str
    label: str
    unit: str
    value: Num
    updated_at: datetime | None


class ReferenceUpdate(InputModel):
    code: str = Field(max_length=60)
    value: Decimal = Field(ge=0, le=Decimal("1e12"), max_digits=18, decimal_places=4)


class ReferencesUpdateIn(InputModel):
    items: list[ReferenceUpdate] = Field(min_length=1, max_length=100)


class ReferenceProjectIn(CharacteristicsIn):
    cost: Decimal = Field(gt=0, le=Decimal("1e13"), max_digits=15, decimal_places=2)
    duration_months: Decimal = Field(gt=0, le=60, max_digits=5, decimal_places=2)
    year: int = Field(ge=2000, le=2100)
    note: str | None = Field(default=None, max_length=400)

    @field_validator("note")
    @classmethod
    def _note(cls, v: str | None) -> str | None:
        return (clean_text(v, max_length=255) or None) if v is not None else None


class ReferenceProjectOut(CharacteristicsOut):
    id: uuid.UUID
    cost: Num
    duration_months: Num
    year: int
    source: str
    note: str | None
    created_at: datetime


class ImportResultOut(OutputModel):
    imported: int
    errors: list[str]


class PredictionModelOut(OutputModel):
    id: uuid.UUID
    version: int
    algorithm: str
    sample_count: int
    metrics: dict[str, Any]
    active: bool
    created_at: datetime


class TrainIn(InputModel):
    alpha: float = Field(default=1.0, ge=0.001, le=1000)
    activate_if_better: bool = True
