"""Coût indicatif d'une tâche : heures (ML05) et matériaux (ML06) multipliés par des prix datés.

Ce n'est pas un modèle appris. Les prix unitaires sont ceux du modèle relationnel (Antananarivo
2026, indice régional) ; le salaire journalier vient du référentiel modifiable par l'administrateur.
Un matériau sans prix connu est listé à part, jamais compté à zéro en silence."""

from __future__ import annotations

from collections.abc import Mapping
from decimal import Decimal
from typing import Any

from app.ai import relational
from app.ai import v2_catalog as v2
from app.ai.schemas import TaskAiIn
from app.core import clock

DEFAULT_REGION = "Analamanga"
HOURS_PER_DAY = 8  # journée légale à laquelle correspond le salaire du référentiel
# Matériau de ML06 : (matériau du modèle relationnel, unités de ML06 par unité vendue).
PRICES: dict[str, tuple[str, float]] = {
    "ciment_kg": ("MAT_CIM", 50),
    "acier_kg": ("MAT_FER", 1),
    "briques_u": ("MAT_BRI", 1),
    "sable_m3": ("MAT_SAB", 1),
    "gravier_m3": ("MAT_GRA", 1),
    "moellons_m3": ("MAT_MOE", 1),
    "bois_m3": ("MAT_BOI", 1),
    "couverture_m2": ("MAT_TOL", 1),
    "carrelage_m2": ("MAT_CAR", 1),
    "peinture_L": ("MAT_PEI", 1),
}
# Le prix ne vaut que pour ce matériau : ni bloc AAC, ni étanchéité, ni granit.
ONLY_FOR = {"briques_u": "brique", "couverture_m2": "tôle", "carrelage_m2": "grès cérame"}


def task_cost(
    result: Mapping[str, Any], body: TaskAiIn, refs: Mapping[str, Decimal]
) -> dict[str, Any]:
    region, today = body.region or DEFAULT_REGION, clock.today()
    context = {
        "region": v2.model_region(region),
        "start_year": today.year,
        "start_month": today.month,
    }
    lines, unpriced = [], []
    for m in result["materials"] or []:
        code = m["code"]
        if code not in PRICES or ONLY_FOR.get(code, body.material_type) != body.material_type:
            unpriced.append(m["label"])
            continue
        source, pack = PRICES[code]
        price = relational.unit_price(source, context) / pack
        lines.append(
            {
                **{k: m[k] for k in ("code", "label", "unit", "quantity")},
                "unit_price_mga": round(price, 2),
                "cost_mga": round(m["quantity"] * price),
            }
        )
    wage = refs["labour.daily_wage"]
    labour = round(result["labour_hours"] * float(wage) / HOURS_PER_DAY)
    materials = sum(line["cost_mga"] for line in lines)
    wage_text = f"{int(wage):,}".replace(",", " ")
    return {
        "labour_mga": labour,
        "materials_mga": materials,
        "total_mga": labour + materials,
        "lines": lines,
        "unpriced": unpriced,
        "basis": f"Prix indicatifs {today.year} pour {region} ; salaire de référence "
        f"{wage_text} Ar par jour de {HOURS_PER_DAY} h. Hors transport, matériel, frais "
        "généraux et marge.",
    }
