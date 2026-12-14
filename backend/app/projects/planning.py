"""Proposition de planning (module de prédiction appliqué à la planification, RG15).

Fonctions pures : la proposition est un JSON validé ensuite par l'ingénieur.
"""

from __future__ import annotations

from collections.abc import Mapping
from dataclasses import dataclass
from datetime import date
from decimal import ROUND_HALF_UP, Decimal
from typing import Any

from app.core.errors import bad_request
from app.estimation.defaults import MATERIAL_LABELS
from app.estimation.engine import Characteristics
from app.projects import cpm


@dataclass(frozen=True)
class StageTemplate:
    name: str
    share: float
    tasks: tuple[tuple[str, float], ...]
    parallel: bool = False
    crew: float = 1.0  # effectif relatif à l'effectif moyen


def template(c: Characteristics) -> tuple[StageTemplate, ...]:
    structure: tuple[tuple[str, float], ...] = (
        ("Élévation des murs", 0.55),
        ("Poteaux, chaînages et linteaux", 0.25),
    )
    if c.levels > 1:
        structure = (*structure, ("Dalles et escaliers", 0.20))
    roof = (
        StageTemplate(
            "Toiture-terrasse", 0.12, (("Dalle de toiture", 0.6), ("Étanchéité", 0.4)), crew=1.1
        )
        if c.roof_type == "dalle"
        else StageTemplate(
            "Charpente et couverture", 0.12, (("Charpente", 0.5), ("Couverture", 0.5)), crew=0.8
        )
    )
    return (
        StageTemplate(
            "Installation et terrassement",
            0.06,
            (("Installation de chantier", 0.4), ("Implantation et terrassement", 0.6)),
            crew=0.6,
        ),
        StageTemplate(
            "Fondations",
            0.14,
            (("Fouilles", 0.3), ("Semelles et béton de propreté", 0.4), ("Soubassement", 0.3)),
            crew=1.2,
        ),
        StageTemplate("Gros œuvre", 0.30, structure, crew=1.4),
        roof,
        StageTemplate(
            "Second œuvre",
            0.22,
            (("Électricité", 1.0), ("Plomberie et sanitaires", 1.0), ("Menuiseries", 1.0)),
            parallel=True,
            crew=0.4,
        ),
        StageTemplate(
            "Finitions",
            0.16,
            (("Enduits", 0.35), ("Carrelage", 0.35), ("Peinture", 0.30)),
            crew=0.9,
        ),
    )


def propose(
    c: Characteristics,
    duration_months: Decimal,
    resources: Mapping[str, Any],
    prices: Mapping[str, Decimal],
) -> dict[str, Any]:
    """Étapes, tâches (durée en jours calendaires, effectif) et matériaux prévus."""
    if "ai_result" in resources:
        result = resources["ai_result"]
        detail = result.get("relational")
        if detail is None:
            raise bad_request(
                "planning_model_unavailable",
                "Le modèle de planning ne couvre pas ce projet ou est indisponible.",
            )
        workers = int(resources["workers"])
        return {
            "model_name": result["model_version"],
            "ai_parameters": resources.get("ai_parameters"),
            "warnings": [*result["warnings"], *detail["warnings"]],
            "total_days": sum(s["days"] for s in detail["stages"]),
            "workers": workers,
            "stages": [
                {
                    "name": s["label"],
                    "parallel": False,
                    "tasks": [{"name": s["label"], "days": s["days"], "workers": workers}],
                }
                for s in detail["stages"]
                if s["days"] > 0
            ],
            "materials": [
                {
                    "code": m["code"],
                    "name": m["name"],
                    "unit": m["unit"],
                    "quantity": str(m["quantity"]),
                    "unit_price": str(m["unit_price_mga"]),
                }
                for m in detail["materials"]
            ],
        }
    total_days = max(14, int((duration_months * 30).to_integral_value(ROUND_HALF_UP)))
    workers = int(resources.get("workers", 4))
    stages: list[dict[str, Any]] = []
    for stage in template(c):
        stage_days = max(2, round(total_days * stage.share))
        crew = max(1, round(workers * stage.crew))
        tasks = [
            {
                "name": name,
                "days": stage_days if stage.parallel else max(1, round(stage_days * share)),
                "workers": max(1, round(crew / len(stage.tasks))) if stage.parallel else crew,
            }
            for name, share in stage.tasks
        ]
        stages.append({"name": stage.name, "parallel": stage.parallel, "tasks": tasks})
    materials = []
    for item in resources.get("materials", []):
        code = item["code"]
        materials.append(
            {
                "code": code,
                "name": MATERIAL_LABELS.get(code, code),
                "unit": item["unit"],
                "quantity": str(item["quantity"]),
                "unit_price": str(prices.get(f"price.{code}", Decimal(0))),
            }
        )
    return {"total_days": total_days, "workers": workers, "stages": stages, "materials": materials}


def working_days(calendar_days: int) -> int:
    """Durée en jours ouvrés (5 sur 7) d'une durée en jours calendaires ; au moins un jour."""
    return max(1, round(calendar_days * 5 / 7))


def schedule(proposal: Mapping[str, Any], start: date) -> list[dict[str, Any]]:
    """Dates de chaque tâche : étapes successives ; tâches successives sauf étape parallèle.

    Les dates suivent le calendrier ouvré du chemin critique : les deux concordent. Renvoie, par
    étape, les tâches avec duration_days, start_date, end_date et l'index des tâches (dans
    l'ordre global) dont elles dépendent.
    """
    calendar = cpm.WorkCalendar(start)
    cursor = 0  # rang du jour ouvré où commence la prochaine tâche
    previous_ends: list[int] = []  # indices globaux des tâches terminant l'étape précédente
    index = 0
    result: list[dict[str, Any]] = []
    for stage in proposal["stages"]:
        tasks_out: list[dict[str, Any]] = []
        stage_end = cursor
        last_in_chain: list[int] = previous_ends
        for task in stage["tasks"]:
            duration = working_days(int(task["days"]))
            finish = cursor + duration
            tasks_out.append(
                {
                    **task,
                    "duration_days": duration,
                    "start_date": calendar.day(cursor),
                    "end_date": calendar.day(finish - 1),
                    "depends_on": list(previous_ends if stage["parallel"] else last_in_chain),
                    "index": index,
                }
            )
            stage_end = max(stage_end, finish)
            if not stage["parallel"]:
                cursor = finish
                last_in_chain = [index]
            index += 1
        if stage["parallel"]:
            previous_ends = [t["index"] for t in tasks_out]
            cursor = stage_end
        else:
            previous_ends = last_in_chain
        result.append({"name": stage["name"], "tasks": tasks_out})
    return result
