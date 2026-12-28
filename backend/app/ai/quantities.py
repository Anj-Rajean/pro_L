"""Formules de métier de ML07 : quantité d'une tâche à partir des grandeurs du bâtiment.

Le fichier du modèle donne, par « étape-tâche », les termes de la formule (coefficients appris sur
des devis malgaches) et l'écart mesuré. Le projet donne la surface,
les niveaux et donc l'emprise ; les autres grandeurs sont demandées à l'ingénieur."""

from __future__ import annotations

import math
from collections.abc import Mapping
from dataclasses import dataclass
from typing import Any

from app.ai import catalog
from app.ai.takeoff import Measure, number_text
from app.core.errors import bad_request


@dataclass(frozen=True)
class Source:
    measure: Measure
    # Tâches du projet dont la quantité prévue donne déjà cette grandeur (somme).
    tasks: tuple[str, ...] = ()


INPUTS = {
    "excavation": Source(Measure("Volume des fouilles", "m³", 10_000), ("E02-T02",)),
    "foundation_concrete": Source(
        Measure("Volume de béton des fondations", "m³", 10_000), ("E02-T03",)
    ),
    "total_concrete": Source(
        Measure("Volume total de béton", "m³", 20_000, hint="Fondations et gros œuvre."),
        ("E02-T03", "E03-T03"),
    ),
    "wall_area": Source(Measure("Surface des murs", "m²", 50_000), ("E03-T04",)),
    "plaster_area": Source(Measure("Surface des enduits", "m²", 100_000), ("E04-T09",)),
    "doors": Source(Measure("Nombre de portes", "", 1_000, whole=True)),
    "toilets": Source(Measure("Nombre de WC", "", 1_000, whole=True)),
}


def asked(activity: Mapping[str, Any]) -> list[str]:
    """Grandeurs que le projet ne donne pas, dans l'ordre de la formule."""
    names = [n for term in activity["termes"] for n in term["puissances"] if n in INPUTS]
    return list(dict.fromkeys(names))


def fields(model: Mapping[str, Any]) -> dict[str, dict[str, Any]]:
    """Par « étape-tâche » : écart habituel (%) et champs à remplir."""
    return {
        key: {
            "gap_percent": None if a["ecart_pct"] is None else round(a["ecart_pct"]),
            "inputs": [
                {"name": n, **vars(INPUTS[n].measure), "tasks": list(INPUTS[n].tasks)}
                for n in asked(a)
            ],
        }
        for key, a in model["activites"].items()
        if key[-3:] in catalog.TASK_STAGES and key[:3] in catalog.TASK_STAGES[key[-3:]]
    }


def compute(
    activity: Mapping[str, Any],
    surface: float,
    levels: int | None,
    inputs: Mapping[str, float],
) -> tuple[float, str]:
    """Quantité et données utilisées. Une donnée manquante est demandée, jamais supposée."""
    values = {**inputs, "surface": surface}
    if levels:
        values.update(levels=levels, footprint=surface / levels)
    used = {n for t in activity["termes"] for n in t["puissances"]}
    if any(t["niveaux_min"] > 1 for t in activity["termes"]):
        used.add("levels")
    missing = [INPUTS[n].measure.label for n in asked(activity) if n not in values]
    if used & {"levels", "footprint"} and not levels:
        missing.append("Nombre de niveaux")
    if missing:
        raise bad_request(
            "incomplete_measurements", f"Il manque : {', '.join(missing).lower()}.", "inputs"
        )
    total = sum(
        t["coefficient"] * math.prod(values[n] ** p for n, p in t["puissances"].items())
        for t in activity["termes"]
        if t["niveaux_min"] == 1 or values["levels"] >= t["niveaux_min"]
    )
    texts = []
    if used & {"surface", "footprint"}:
        texts.append(f"surface bâtie {number_text(surface)} m²")
    if used & {"levels", "footprint"}:
        texts.append(f"{levels} niveau{'x' if levels and levels > 1 else ''}")
    for name in asked(activity):
        measure = INPUTS[name].measure
        value = f"{number_text(values[name])} {measure.unit}".strip()
        texts.append(f"{measure.label[0].lower()}{measure.label[1:]} {value}")
    return total, "D’après : " + ", ".join(texts)
