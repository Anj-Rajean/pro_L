"""Catalogue des tâches T01–T12 (§25) et rattachement des articles de métré."""

from __future__ import annotations

from dataclasses import dataclass

import pandas as pd


@dataclass(frozen=True)
class TaskCategory:
    code: str
    name: str
    unit: str
    required: tuple[str, ...]
    optional: tuple[str, ...]
    models: tuple[str, ...]


_BASE = ("work_quantity", "work_unit")
TASK_CATALOG: dict[str, TaskCategory] = {
    c.code: c
    for c in (
        TaskCategory("T01", "Terrassement", "m³", _BASE, ("work_volume",), ("ML05",)),
        TaskCategory("T02", "Excavation", "m³", _BASE, ("work_volume",), ("ML05",)),
        TaskCategory("T03", "Bétonnage", "m³", (*_BASE, "material_type"), ("work_volume",), ("ML05", "ML06")),
        TaskCategory("T04", "Maçonnerie", "m²", (*_BASE, "thickness"), ("work_area", "material_type"), ("ML05", "ML06")),
        TaskCategory("T05", "Ferraillage", "kg", _BASE, (), ("ML05", "ML06")),
        TaskCategory("T06", "Coffrage", "m²", _BASE, ("work_area",), ("ML05", "ML06")),
        TaskCategory("T07", "Carrelage", "m²", _BASE, ("work_area", "material_type"), ("ML05", "ML06")),
        TaskCategory("T08", "Peinture", "m²", _BASE, ("work_area", "material_type"), ("ML05", "ML06")),
        TaskCategory("T09", "Enduit", "m²", (*_BASE, "thickness"), ("work_area",), ("ML05", "ML06")),
        TaskCategory("T10", "Installation électrique", "point", _BASE, (), ("ML05",)),
        TaskCategory("T11", "Plomberie", "m", _BASE, (), ("ML05",)),
        TaskCategory("T12", "Pose de toiture", "m²", _BASE, ("work_area",), ("ML05", "ML06")),
    )
}

# (sous-catégorie, début du libellé) → (tâche, étape, coefficient, type de matériau, épaisseur en m)
ITEM_RULES: dict[tuple[str, str], tuple[str, str, str, str, float | None]] = {
    ("Earthwork", "Backfilling"): ("T01", "E02", "APSR-E0036", "terre", None),
    ("Earthwork", "Excavation"): ("T02", "E02", "APSR-E0027", "terre", None),
    ("Concrete", "PCC"): ("T03", "E02", "APSR-E0117", "béton 1:4:8", None),
    ("Concrete", "RCC M25 for footings"): ("T03", "E02", "APSR-E0136", "béton armé M25", None),
    ("Concrete", "RCC M25 for slabs"): ("T03", "E03", "APSR-E0207", "béton armé M25", None),
    ("Reinforcement", "TMT steel"): ("T05", "E03", "APSR-E0241", "acier Fe 500", None),
    ("Masonry", "Brickwork"): ("T04", "E03", "APSR-E0289-230", "brique", 0.23),
    ("Masonry", "AAC block"): ("T04", "E03", "APSR-E0289-200", "bloc AAC", 0.20),
    ("Roofing", "RCC roof slab"): ("T12", "E03", "APSR-E0872", "dalle étanchée", None),
    ("Roofing", "Tôle"): ("T12", "E03", "APSR-E0872-TOLE", "tôle", None),
    ("Formwork", "Coffrage"): ("T06", "E03", "APSR-E0226", "coffrage bois", None),
    ("Plastering", "Internal cement plaster"): ("T09", "E04", "APSR-E0904", "mortier 1:6", 0.012),
    ("Plastering", "External cement plaster"): ("T09", "E04", "APSR-E0904-20", "mortier 1:6", 0.020),
    ("Sockets and Switches", "Modular switch"): ("T10", "E04", "DAR-EM-POINT", "point électrique", None),
    ("Lighting", "LED panel light"): ("T10", "E04", "DAR-EM-POINT", "point lumineux", None),
    ("Water Supply", "CPVC pipe"): ("T11", "E04", "APSR-E1464", "CPVC", None),
    ("Drainage", "PVC SWR pipe"): ("T11", "E04", "APSR-E1464-SWR", "PVC", None),
    ("Flooring", "Vitrified tile"): ("T07", "E05", "APSR-E0792", "grès cérame", None),
    ("Flooring", "Granite flooring"): ("T07", "E05", "APSR-E0792", "granit", None),
    ("Painting", "Interior emulsion"): ("T08", "E05", "APSR-E1004", "émulsion intérieure", None),
    ("Painting", "Exterior weatherproof"): ("T08", "E05", "APSR-E1004", "peinture extérieure", None),
}

STAGES = {
    "E01": "Étude et conception",
    "E02": "Fondations",
    "E03": "Gros œuvre",
    "E04": "Second œuvre",
    "E05": "Finitions",
    "E06": "Réception",
}


def _rule(sub: str, name: str) -> tuple[str | None, str | None, str | None, str | None, float | None]:
    for (rule_sub, prefix), value in ITEM_RULES.items():
        if sub == rule_sub and name.startswith(prefix):
            return value
    return (None, None, None, None, None)


def map_items(items: pd.DataFrame) -> pd.DataFrame:
    """Ajoute task_code, stage_code, rate_id, material_type et thickness (vides si l'article n'est rattaché à rien)."""
    out = items.copy()
    values = [_rule(s, n) for s, n in zip(out.sub_category, out.item_name, strict=True)]
    for i, col in enumerate(("task_code", "stage_code", "rate_id", "material_type", "thickness")):
        out[col] = pd.Series([v[i] for v in values], index=out.index, dtype="object")
    return out


def unmapped_items(mapped: pd.DataFrame) -> pd.DataFrame:
    """Articles distincts sans catégorie de tâche, avec leur nombre de lignes."""
    rest = mapped[mapped.task_code.isna()]
    return rest.groupby(["sub_category", "item_name", "unit"], as_index=False).size().rename(columns={"size": "lignes"})
