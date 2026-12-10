"""Entrées et sorties des prédictions ML01 à ML06."""

from __future__ import annotations

from typing import Literal, cast

from pydantic import Field, field_validator, model_validator

from app.ai import catalog
from app.core.schemas import InputModel, OutputModel
from app.estimation.schemas import CharacteristicsIn

BuildingType = Literal[
    "maison_individuelle",
    "villa",
    "immeuble_residentiel",
    "logement_de_fonction",
    "administratif",
    "ecole",
    "hopital",
    "commercial",
    "batiment_mixte",
    "culturel",
    "industriel",
]
FinishingLevel = Literal["economique", "standard", "superieure", "haut_de_gamme"]
StructureType = Literal["beton_arme", "bois", "maconnerie"]
FoundationType = Literal[
    "semelles_isolees", "semelles_beton_arme", "maconnerie_moellons", "plots_beton"
]
WallMaterial = Literal[
    "brique_cuite", "brique_pleine", "parpaing", "bloc_beton_cellulaire", "mixte_brique_aac", "bois"
]
StageCode = Literal["E02", "E03", "E04", "E05"]
TaskType = Literal[
    "T01", "T02", "T03", "T04", "T05", "T06", "T07", "T08", "T09", "T10", "T11", "T12"
]


def _region(v: str | None) -> None:
    if v is not None and v not in catalog.REGIONS:
        raise ValueError("Région inconnue.")


class ProjectAiIn(InputModel):
    """Bloc « Projet » commun à ML01, ML02 et ML03. Les champs facultatifs vides sont complétés
    par le code (moyenne ou valeur la plus fréquente des données d'entraînement) et signalés."""

    surface_m2: float = Field(ge=20, le=3000)
    num_floors: int = Field(ge=1, le=5)
    building_type: BuildingType = "maison_individuelle"
    region: str | None = None
    start_year: int | None = Field(default=None, ge=2000, le=2035)
    start_month: int | None = Field(default=None, ge=1, le=12)
    finishing_level: FinishingLevel | None = None
    structure_type: StructureType | None = None
    foundation_type: FoundationType | None = None
    wall_material: WallMaterial | None = None
    roof_type: Literal["inclinee", "plate"] | None = None
    terrain_slope: Literal["plat", "faible", "forte"] | None = None
    site_accessibility: Literal["facile", "moyenne", "difficile"] | None = None
    floor_height: float | None = Field(default=None, ge=2.5, le=3.5)
    wall_thickness_m: float = Field(default=0.22, ge=0.1, le=0.5)

    @field_validator("region")
    @classmethod
    def _check_region(cls, v: str | None) -> str | None:
        _region(v)
        return v


class AiSimulationIn(CharacteristicsIn):
    """Saisie de la simulation classique, plus des précisions facultatives propres aux modèles."""

    start_month: int | None = Field(default=None, ge=1, le=12)
    floor_height: float | None = Field(default=None, ge=2.5, le=3.5)
    foundation_type: FoundationType | None = None
    terrain_slope: Literal["plat", "faible", "forte"] | None = None
    site_accessibility: Literal["facile", "moyenne", "difficile"] | None = None


class StageAiIn(InputModel):
    """ML04 : les quantités sont la somme des tâches de l'étape."""

    stage_code: StageCode
    tasks: int = Field(ge=1, le=5)
    quantity_m3: float = Field(default=0, ge=0, le=1e6)
    quantity_m2: float = Field(default=0, ge=0, le=1e6)
    quantity_kg: float = Field(default=0, ge=0, le=1e7)
    quantity_m: float = Field(default=0, ge=0, le=1e6)
    quantity_point: float = Field(default=0, ge=0, le=1e5)
    surface_m2: float = Field(ge=20, le=3000)
    num_floors: int = Field(ge=1, le=5)
    building_type: BuildingType = "maison_individuelle"
    region: str = "Analamanga"
    start_year: int | None = Field(default=None, ge=2000, le=2035)
    start_month: int | None = Field(default=None, ge=1, le=12)

    @field_validator("region")
    @classmethod
    def _check_region(cls, v: str) -> str:
        _region(v)
        return v


class TaskAiIn(InputModel):
    """ML05 et ML06 : une tâche, son matériau et sa quantité de travaux."""

    task_type: TaskType
    material_type: str = Field(max_length=60)
    work_quantity: float = Field(gt=0, le=1e7)
    stage_code: StageCode | None = None
    workers: int = Field(default=6, ge=1, le=200)
    hours_per_day: float = Field(default=8, gt=0, le=12)

    @model_validator(mode="after")
    def _coherent(self) -> TaskAiIn:
        if self.material_type not in catalog.TASK_MATERIALS[self.task_type]:
            raise ValueError("Matériau non prévu pour cette tâche.")
        if self.stage_code is None:
            self.stage_code = cast(StageCode, catalog.TASK_STAGES[self.task_type][0])
        elif self.stage_code not in catalog.TASK_STAGES[self.task_type]:
            raise ValueError("Étape non prévue pour cette tâche.")
        return self


class Completed(OutputModel):
    field: str
    value: str


class MaterialOut(OutputModel):
    code: str
    label: str
    unit: str
    quantity: float


class ProjectAiOut(OutputModel):
    adaptations: list[str] = Field(default_factory=list)
    cost_mga: float
    cost_m2_mga: float
    duration_months: float
    materials: list[MaterialOut]
    completed: list[Completed]
    warnings: list[str]
    notice: str


class StageAiOut(OutputModel):
    duration_days: float
    warnings: list[str]
    notice: str


class TaskAiOut(OutputModel):
    unit: str
    labour_hours: float
    duration_days: float
    materials: list[MaterialOut] | None
    warnings: list[str]
    notice: str


class ModelInfo(OutputModel):
    code: str
    name: str
    available: bool


class AiCatalogOut(OutputModel):
    models: list[ModelInfo]
    building_types: dict[str, str]
    regions: list[str]
    trained_regions: list[str]
    optional_choices: dict[str, dict[str, str]]
    stages: dict[str, str]
    tasks: dict[str, str]
    task_units: dict[str, str]
    task_stages: dict[str, list[str]]
    task_materials: dict[str, list[str]]
    ml06_tasks: list[str]
    notice: str
