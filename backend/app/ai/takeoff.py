"""Métré d'une tâche à partir des mesures du plan : de la géométrie, sans modèle.

Chaque tâche a une formule, somme de produits de mesures. Un terme est compté si toutes ses mesures
sont renseignées ; une mesure isolée est refusée plutôt qu'ignorée."""

from __future__ import annotations

import math
from collections.abc import Mapping
from dataclasses import dataclass
from typing import Any

from app.ai import catalog
from app.core.errors import bad_request


@dataclass(frozen=True)
class Measure:
    label: str
    unit: str
    maximum: float
    whole: bool = False
    default: float | None = None
    # Donnée du projet qui préremplit le champ : « surface » (totale) ou « footprint » (par niveau).
    known: str | None = None
    hint: str | None = None


@dataclass(frozen=True)
class Term:
    names: tuple[str, ...]
    sign: int = 1
    # Pente du toit : facultative, elle multiplie la surface au sol au lieu de s'y ajouter.
    slope: str | None = None


MEASURES = {
    "fill_area": Measure("Surface à remblayer", "m²", 10_000),
    "fill_thickness": Measure("Épaisseur du remblai", "m", 10),
    "trench_length": Measure("Longueur des fouilles", "m", 10_000),
    "trench_width": Measure("Largeur des fouilles", "m", 100),
    "trench_depth": Measure("Profondeur", "m", 20),
    "footing_length": Measure("Longueur des semelles", "m", 10_000),
    "footing_width": Measure("Largeur des semelles", "m", 100),
    "footing_height": Measure("Hauteur des semelles", "m", 10),
    "slab_area": Measure("Surface des dalles", "m²", 10_000, known="surface"),
    "slab_thickness": Measure("Épaisseur des dalles", "m", 2),
    "beam_length": Measure("Longueur des poteaux et poutres", "m", 10_000),
    "beam_width": Measure("Largeur de leur section", "m", 5),
    "beam_height": Measure("Hauteur de leur section", "m", 5),
    "formed_width": Measure(
        "Contour coffré", "m", 20, hint="Poutre de 20 × 30 cm : 0,8 m (fond et deux côtés)."
    ),
    "wall_length": Measure("Longueur des murs", "m", 10_000),
    "wall_height": Measure("Hauteur des murs", "m", 50),
    "wall_sides": Measure("Faces à couvrir", "", 2, whole=True, default=2),
    "openings": Measure("Portes et fenêtres à déduire", "m²", 10_000),
    "concrete": Measure("Volume de béton", "m³", 10_000),
    "steel_ratio": Measure("Acier par m³ de béton", "kg", 500),
    "floor_area": Measure("Surface des sols", "m²", 10_000, known="surface"),
    "ceiling_area": Measure("Surface des plafonds", "m²", 10_000),
    "sockets": Measure("Prises et interrupteurs", "", 10_000, whole=True),
    "lights": Measure("Points lumineux", "", 10_000, whole=True),
    "roof_area": Measure(
        "Surface couverte au sol", "m²", 10_000, known="footprint", hint="Débords compris."
    ),
    "roof_slope": Measure("Pente du toit", "%", 200),
    "opening_count": Measure("Nombre de portes et fenêtres", "", 1_000, whole=True),
    "opening_width": Measure("Largeur moyenne", "m", 10),
    "opening_height": Measure("Hauteur moyenne", "m", 10),
}

_WALLS = (
    Term(("wall_length", "wall_height", "wall_sides")),
    Term(("openings", "wall_sides"), sign=-1),
)
# Une clé « étape-tâche » l'emporte sur la tâche seule. T11 et T16 se comptent directement.
FORMULAS: dict[str, tuple[Term, ...]] = {
    "T01": (Term(("fill_area", "fill_thickness")),),
    "T02": (Term(("trench_length", "trench_width", "trench_depth")),),
    "E02-T03": (Term(("footing_length", "footing_width", "footing_height")),),
    "E03-T03": (
        Term(("slab_area", "slab_thickness")),
        Term(("beam_length", "beam_width", "beam_height")),
    ),
    "T04": (Term(("wall_length", "wall_height")), Term(("openings",), sign=-1)),
    "T05": (Term(("concrete", "steel_ratio")),),
    "T06": (Term(("slab_area",)), Term(("beam_length", "formed_width"))),
    "T07": (Term(("floor_area",)), Term(("wall_length", "wall_height"))),
    "T08": (*_WALLS, Term(("ceiling_area",))),
    "T09": (*_WALLS, Term(("ceiling_area",))),
    "T10": (Term(("sockets",)), Term(("lights",))),
    "T12": (Term(("roof_area",), slope="roof_slope"),),
    "T14": (Term(("opening_count", "opening_width", "opening_height")),),
}


def formula(task: str, stage: str | None) -> tuple[Term, ...] | None:
    stages = [stage] if stage else catalog.TASK_STAGES[task]
    return next((FORMULAS[k] for k in (f"{stages[0]}-{task}", task) if k in FORMULAS), None)


def names(terms: tuple[Term, ...]) -> list[str]:
    """Mesures demandées, sans doublon et dans l'ordre de la formule."""
    found: dict[str, None] = {}
    for term in terms:
        found.update(dict.fromkeys(term.names))
        if term.slope:
            found[term.slope] = None
    return list(found)


def fields() -> dict[str, list[dict[str, Any]]]:
    """Champs du formulaire, par tâche ou par « étape-tâche »."""
    return {
        key: [{"name": n, **vars(MEASURES[n])} for n in names(terms)]
        for key, terms in FORMULAS.items()
    }


def number_text(value: float) -> str:
    return f"{value:.3f}".rstrip("0").rstrip(".").replace(".", ",")


def _text(name: str, value: float) -> str:
    unit = MEASURES[name].unit
    if name == "wall_sides":
        unit = "face" if value == 1 else "faces"
    return f"{number_text(value)} {unit}".strip()


def compute(terms: tuple[Term, ...], values: Mapping[str, float]) -> tuple[float, str]:
    """Quantité et formule lisible. Les valeurs sont déjà bornées par le schéma d'entrée."""
    total, text = 0.0, ""
    used: set[str] = set()
    for term in terms:
        if any(n not in values for n in term.names):
            continue
        if term.sign < 0 and not text:
            continue
        product = math.prod(values[n] for n in term.names)
        part = " × ".join(_text(n, values[n]) for n in term.names)
        used.update(term.names)
        if term.slope and term.slope in values:
            slope = values[term.slope]
            product *= math.hypot(1, slope / 100)
            part += f", pente {number_text(slope)} %"
            used.add(term.slope)
        total += term.sign * product
        text += (" − " if term.sign < 0 else " + " if text else "") + part
    # Les faces ont une valeur par défaut : seules, elles ne sont pas une saisie incomplète.
    left = [n for n in names(terms) if n in values and n not in used and n != "wall_sides"]
    if left or not text:
        related = [t for t in terms if t.sign > 0 and (not left or set(left) & set(t.names))]
        term = related[0] if related else terms[0]
        missing = [MEASURES[n].label for n in term.names if n not in values]
        raise bad_request(
            "incomplete_measurements",
            f"Mesures incomplètes. Il manque : {', '.join(missing).lower()}.",
            "measurements",
        )
    if total <= 0:
        raise bad_request(
            "invalid_measurements",
            "Les portes et fenêtres dépassent la surface des murs.",
            "measurements",
        )
    return total, text
