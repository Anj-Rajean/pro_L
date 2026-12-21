"""Entrées et sorties des prédictions : projet (ml_complet, ml02_v2), étapes et tâches (ML04-06)."""

from __future__ import annotations

from typing import Literal, cast

from pydantic import Field, ValidationInfo, field_validator, model_validator

from app.ai import catalog
from app.ai import v2_catalog as v2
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
StageCode = Literal["E02", "E03", "E04", "E05"]
TaskType = Literal[
    "T01", "T02", "T03", "T04", "T05", "T06", "T07", "T08", "T09", "T10", "T11", "T12"
]


def _region(v: str | None) -> None:
    if v is not None and v not in catalog.REGIONS:
        raise ValueError("Région inconnue.")


def _choice(field: str, v: str) -> str:
    if v not in v2.CHOICES[field]:
        raise ValueError(f"Valeur inconnue du modèle : {', '.join(v2.CHOICES[field])}.")
    return v


class V2DetailsIn(InputModel):
    """Variables des modèles que la simulation classique ne renseigne pas. Toutes obligatoires :
    le formulaire les propose préremplies (maison de référence du modèle), jamais complétées ici.
    La saison de ml_complet est déduite du mois de démarrage."""

    annee: int = Field(ge=2023, le=2100)
    mois_demarrage: int = Field(ge=1, le=12)
    zone_urbaine_rurale: str
    zone_cyclonique: bool
    acces_chantier: str
    distance_route_carrossable_m: float = Field(ge=0, le=600)
    distance_depot_materiaux_km: float = Field(ge=2, le=150)
    nature_sol: str
    mur_soutenement_m2: float = Field(ge=0, le=120)
    hauteur_sous_plafond_m: float = Field(ge=2.7, le=3.5)
    nb_chambres: int = Field(ge=1, le=20)
    nb_sdb_wc: int = Field(ge=1, le=6)
    installation_solaire: str
    autonomie_eau: str

    @field_validator(
        "zone_urbaine_rurale",
        "acces_chantier",
        "nature_sol",
        "installation_solaire",
        "autonomie_eau",
    )
    @classmethod
    def _choices(cls, v: str, info: ValidationInfo) -> str:
        return _choice(str(info.field_name), v)

    @field_validator("mur_soutenement_m2")
    @classmethod
    def _slope_needs_wall(cls, v: float, info: ValidationInfo) -> float:
        # Même règle que predict.py : un terrain en pente demande un mur de soutènement.
        if info.data.get("nature_sol") in v2.SLOPES and v <= 0:
            raise ValueError("Un terrain en pente demande un mur de soutènement (plus de 0 m²).")
        return v


def _check_layout(surface: float, levels: int, bedrooms: int, bathrooms: int) -> None:
    # Hypothèses du simulateur : RDC disponible pour le séjour, un sanitaire
    # pour deux niveaux, 15 m² réservés aux espaces communs. Pas une norme.
    if bedrooms < max(1, levels - 1):
        raise ValueError(f"Pour {levels} niveaux, prévoyez au moins {levels - 1} chambres.")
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


class ProjectV2In(V2DetailsIn):
    """Les 18 variables de ml_complet (page « Estimation par IA »)."""

    region: str
    nb_niveaux: int = Field(ge=1, le=4)
    surface_habitable_m2: float = Field(ge=40, le=500)
    materiau_mur_principal: str
    type_toiture: str
    standing: str

    @field_validator("surface_habitable_m2")
    @classmethod
    def _density(cls, surface: float, info: ValidationInfo) -> float:
        data = info.data
        if {"nb_niveaux", "nb_chambres", "nb_sdb_wc"} <= data.keys():
            _check_layout(surface, data["nb_niveaux"], data["nb_chambres"], data["nb_sdb_wc"])
        return surface

    @field_validator("materiau_mur_principal", "type_toiture", "standing")
    @classmethod
    def _more_choices(cls, v: str, info: ValidationInfo) -> str:
        return _choice(str(info.field_name), v)

    @field_validator("region")
    @classmethod
    def _check_region(cls, v: str) -> str:
        _region(v)
        return v


class AiSimulationIn(CharacteristicsIn):
    """Saisie de la simulation et ses « Détails du projet » pour ml_complet. Matériau des murs et
    toiture précisent, s'ils sont donnés, ce que le type de construction et la toiture supposent."""

    details: V2DetailsIn
    materiau_mur_principal: str | None = None
    type_toiture: str | None = None

    @field_validator("details")
    @classmethod
    def _density(cls, details: V2DetailsIn, info: ValidationInfo) -> V2DetailsIn:
        surface = float(info.data.get("surface", 0))
        levels = info.data.get("levels", 0)
        # Les projets hors domaine sont signalés par from_characteristics.
        if 40 <= surface <= 500 and 1 <= levels <= 4:
            _check_layout(surface, levels, details.nb_chambres, details.nb_sdb_wc)
        return details

    @field_validator("materiau_mur_principal", "type_toiture")
    @classmethod
    def _overrides(cls, v: str | None, info: ValidationInfo) -> str | None:
        return None if v is None else _choice(str(info.field_name), v)


class StageAiIn(InputModel):
    """ML04 : les quantités sont la somme des tâches de l'étape."""

    engine: Literal["legacy", "v03"] = "legacy"
    stage_code: StageCode
    tasks: int = Field(ge=1, le=5)
    quantity_m3: float = Field(default=0, ge=0, le=1e6)
    quantity_m2: float = Field(default=0, ge=0, le=1e6)
    quantity_kg: float = Field(default=0, ge=0, le=1e7)
    quantity_m: float = Field(default=0, ge=0, le=1e6)
    quantity_point: int = Field(default=0, ge=0, le=1e5)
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

    engine: Literal["legacy", "v03"] = "legacy"
    task_type: TaskType
    material_type: str = Field(max_length=60)
    work_quantity: float = Field(ge=0.01, le=1e7)
    stage_code: StageCode | None = None
    workers: int = Field(default=6, ge=1, le=200)
    hours_per_day: float = Field(default=8, ge=1, le=12, multiple_of=0.5)

    @field_validator("work_quantity")
    @classmethod
    def _quantity(cls, value: float, info: ValidationInfo) -> float:
        unit = catalog.TASK_UNIT.get(info.data.get("task_type", ""))
        if unit == "nos" and not value.is_integer():
            raise ValueError("Indiquez un nombre entier de points électriques.")
        return value

    @model_validator(mode="after")
    def _coherent(self) -> TaskAiIn:
        if self.material_type not in catalog.TASK_MATERIALS[self.task_type]:
            raise ValueError("Matériau non prévu pour cette tâche.")
        if self.stage_code is None:
            self.stage_code = cast(StageCode, catalog.TASK_STAGES[self.task_type][0])
        elif self.stage_code not in catalog.TASK_STAGES[self.task_type]:
            raise ValueError("Étape non prévue pour cette tâche.")
        if (
            self.engine == "v03"
            and self.stage_code == "E03"
            and self.task_type == "T03"
            and self.material_type != "béton armé M25"
        ):
            raise ValueError("V03 : seul le béton armé M25 est disponible pour T03 en E03.")
        return self


class MaterialOut(OutputModel):
    code: str
    label: str
    unit: str
    quantity: float


class MaterialCostsOut(OutputModel):
    """ml02_v2 : coût des matériaux (Ar), au m² et pour toute la surface."""

    structural_m2_mga: float
    finishing_m2_mga: float
    total_m2_mga: float
    structural_mga: float
    finishing_mga: float
    total_mga: float


class RebarOut(OutputModel):
    diameter: str
    usage: str
    weight_kg: float
    bars: int


class PurchaseOrderOut(OutputModel):
    """Bon de commande tiré des quantités (règles de predict.py)."""

    rebars: list[RebarOut]
    total_bars: int
    sand_trucks: int
    gravel_trucks: int
    tile_glue_bags: int


class LabourOut(OutputModel):
    """Effectif moyen : règle main-d'œuvre du référentiel appliquée au coût et à la durée."""

    workers: int
    worker_days: int
    basis: str


class CostItemOut(OutputModel):
    code: str
    label: str
    amount_mga: float


class StageDurationOut(OutputModel):
    code: str
    label: str
    days: int


class StageMaterialOut(OutputModel):
    stage_code: str
    stage_label: str
    code: str
    name: str
    unit: str
    quantity: float
    unit_price_mga: float
    cost_mga: float


class RelationalOut(OutputModel):
    """Modèle relationnel : coûts par poste, 14 étapes (E01 à part), matériaux par étape."""

    costs: list[CostItemOut]
    total_mga: float
    cost_m2_mga: float
    admin_days: int
    works_days: int
    calendar_days: int
    calendar_months: float
    stages: list[StageDurationOut]
    materials: list[StageMaterialOut]
    materials_cost_mga: float
    warnings: list[str]
    model_version: str


class ProjectComparisonOut(OutputModel):
    cost_mga: float
    duration_months: float
    quantities: list[MaterialOut]
    warnings: list[str]
    notice: str


class ProjectAiOut(OutputModel):
    v03: ProjectComparisonOut | None = None
    cost_mga: float
    cost_m2_mga: float
    duration_structural_days: int
    duration_finishing_days: int
    duration_total_days: int
    duration_months: float
    quantities: list[MaterialOut]
    purchase_order: PurchaseOrderOut
    labour: LabourOut | None = None
    material_costs: MaterialCostsOut | None
    relational: RelationalOut | None = None
    adaptations: list[str] = Field(default_factory=list)
    warnings: list[str]
    model_version: str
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
    v2_choices: dict[str, dict[str, str]]
    v2_bounds: dict[str, list[float]]
    v2_defaults: dict[str, object]
    v2_labels: dict[str, str]
    v2_detail_fields: list[str]
    stages: dict[str, str]
    tasks: dict[str, str]
    task_units: dict[str, str]
    task_stages: dict[str, list[str]]
    task_materials: dict[str, list[str]]
    ml06_tasks: list[str]
    notice: str
