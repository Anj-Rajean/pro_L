"""Moteur d'estimation : calcul par règles (référentiel) et modèle de régression appris.

Module pur, sans base de données ni HTTP, pour être testé unitairement.
"""

from __future__ import annotations

import math
from collections.abc import Mapping, Sequence
from dataclasses import dataclass, field
from decimal import ROUND_HALF_UP, Decimal
from typing import Any

from app.estimation.defaults import MATERIAL_UNITS
from app.estimation.models import CONSTRUCTION_TYPES, FINISH_LEVELS, ROOF_TYPES


@dataclass(frozen=True)
class Characteristics:
    surface: Decimal  # surface habitable totale (tous niveaux)
    levels: int
    rooms: int
    construction_type: str
    roof_type: str
    finish_level: str


@dataclass
class Estimate:
    cost: Decimal
    duration_months: Decimal
    resources: dict[str, Any] = field(default_factory=dict)
    warnings: list[str] = field(default_factory=list)


def coherence_warnings(c: Characteristics) -> list[str]:
    """verifierCoherence() (boky) : alertes non bloquantes sur des combinaisons douteuses."""
    warnings: list[str] = []
    per_room = c.surface / c.rooms
    if per_room < 6:
        warnings.append("Moins de 6 m² par pièce : vérifiez la surface ou le nombre de pièces.")
    if per_room > 80:
        warnings.append("Plus de 80 m² par pièce : vérifiez la surface ou le nombre de pièces.")
    if c.surface / c.levels < 9:
        warnings.append("Moins de 9 m² par niveau : la répartition sur les niveaux est irréaliste.")
    if c.construction_type == "bois" and c.levels > 2:
        warnings.append("Au-delà de 2 niveaux, une ossature bois exige une étude spécifique.")
    if c.roof_type == "dalle" and c.construction_type == "bois":
        warnings.append("Une toiture-terrasse en dalle est inhabituelle sur une ossature bois.")
    return warnings


def _money(value: Decimal) -> Decimal:
    return value.quantize(Decimal("1"), rounding=ROUND_HALF_UP)


def _qty(value: Decimal) -> Decimal:
    return value.quantize(Decimal("0.01"), rounding=ROUND_HALF_UP)


def estimate_rules(c: Characteristics, refs: Mapping[str, Decimal]) -> Estimate:
    """Estimation déterministe à partir du référentiel (méthode « règles »)."""
    base = refs[f"cost_m2.{c.construction_type}"]
    coef = refs[f"roof.{c.roof_type}"] * refs[f"finish.{c.finish_level}"]
    level_factor = 1 + refs["level_surcharge"] / 100 * (c.levels - 1)
    expected_rooms = max(Decimal(1), c.surface / 15)
    extra_rooms = max(Decimal(0), Decimal(c.rooms) - expected_rooms)
    room_factor = 1 + refs["room_surcharge"] / 100 * extra_rooms
    cost = _money(c.surface * base * coef * level_factor * room_factor)

    duration = (
        refs["duration.base"]
        + refs["duration.per_100m2"] * c.surface / 100
        + refs["duration.per_level"] * (c.levels - 1)
    )
    if c.finish_level == "haut_standing":
        duration *= Decimal("1.15")
    duration = duration.quantize(Decimal("0.1"), rounding=ROUND_HALF_UP)
    return Estimate(
        cost=cost,
        duration_months=duration,
        resources=estimate_resources(c, refs, cost, duration),
        warnings=coherence_warnings(c),
    )


def estimate_resources(
    c: Characteristics, refs: Mapping[str, Decimal], cost: Decimal, duration: Decimal
) -> dict[str, Any]:
    """Effectif moyen et quantités de matériaux (ressourcesEstimees, en JSON)."""
    labour_cost = cost * refs["labour.share"] / 100
    worker_days = labour_cost / refs["labour.daily_wage"]
    working_days = max(Decimal(1), duration * refs["labour.days_per_month"])
    workers = max(2, math.ceil(worker_days / working_days))

    footprint = c.surface / c.levels  # emprise au sol = surface de toiture approximative
    materials: list[dict[str, Any]] = []

    def add(code: str, quantity: Decimal) -> None:
        materials.append(
            {
                "code": code.removeprefix("mat."),
                "unit": MATERIAL_UNITS[code],
                "quantity": str(_qty(quantity)),
            }
        )

    add("mat.ciment", refs["mat.ciment"] * c.surface)
    add("mat.sable", refs["mat.sable"] * c.surface)
    add("mat.gravillon", refs["mat.gravillon"] * c.surface)
    steel = refs["mat.acier"] * c.surface
    if c.construction_type == "beton_arme":
        steel *= Decimal("1.6")
    elif c.construction_type == "bois":
        steel *= Decimal("0.4")
    add("mat.acier", steel)
    if c.construction_type in ("maconnerie_briques", "mixte"):
        add("mat.briques", refs["mat.briques"] * c.surface)
    if c.roof_type in ("tole", "tuiles"):
        add("mat.bois", refs["mat.bois"] * footprint)
    if c.roof_type == "tole":
        add("mat.tole", refs["mat.tole"] * footprint)
    if c.construction_type == "bois":
        add("mat.bois", refs["mat.bois"] * c.surface * 4)
    return {"workers": workers, "worker_days": int(worker_days), "materials": materials}


# --- Régression ridge (modèle « appris ») -------------------------------------------------

FEATURE_NAMES: tuple[str, ...] = (
    "surface",
    "levels",
    "rooms",
    *(f"type.{t}" for t in CONSTRUCTION_TYPES[1:]),
    *(f"roof.{r}" for r in ROOF_TYPES[1:]),
    *(f"finish.{f}" for f in FINISH_LEVELS if f != "standard"),
)


def features(c: Characteristics) -> list[float]:
    """Encodage : variables numériques + indicatrices (une modalité de référence omise)."""
    row = [float(c.surface), float(c.levels), float(c.rooms)]
    row += [1.0 if c.construction_type == t else 0.0 for t in CONSTRUCTION_TYPES[1:]]
    row += [1.0 if c.roof_type == r else 0.0 for r in ROOF_TYPES[1:]]
    row += [1.0 if c.finish_level == f else 0.0 for f in FINISH_LEVELS if f != "standard"]
    return row


@dataclass(frozen=True)
class RidgeModel:
    """y = intercept + Σ coef_j · (x_j − mean_j) / std_j"""

    means: tuple[float, ...]
    stds: tuple[float, ...]
    coefs: tuple[float, ...]
    intercept: float

    def predict(self, x: Sequence[float]) -> float:
        return self.intercept + sum(
            c * (v - m) / s for c, v, m, s in zip(self.coefs, x, self.means, self.stds, strict=True)
        )

    def to_json(self) -> dict[str, Any]:
        return {
            "means": list(self.means),
            "stds": list(self.stds),
            "coefs": list(self.coefs),
            "intercept": self.intercept,
        }

    @classmethod
    def from_json(cls, data: Mapping[str, Any]) -> RidgeModel:
        return cls(
            tuple(float(v) for v in data["means"]),
            tuple(float(v) for v in data["stds"]),
            tuple(float(v) for v in data["coefs"]),
            float(data["intercept"]),
        )


def _solve(a: list[list[float]], b: list[float]) -> list[float]:
    """Élimination de Gauss avec pivot partiel (système symétrique défini positif)."""
    n = len(b)
    m = [[*row, rhs] for row, rhs in zip(a, b, strict=True)]
    for col in range(n):
        pivot = max(range(col, n), key=lambda r: abs(m[r][col]))
        m[col], m[pivot] = m[pivot], m[col]
        if abs(m[col][col]) < 1e-12:
            raise ValueError("Système singulier.")
        for r in range(n):
            if r != col:
                factor = m[r][col] / m[col][col]
                for k in range(col, n + 1):
                    m[r][k] -= factor * m[col][k]
    return [m[i][n] / m[i][i] for i in range(n)]


def fit_ridge(x: Sequence[Sequence[float]], y: Sequence[float], alpha: float = 1.0) -> RidgeModel:
    """Régression ridge sur variables centrées-réduites (constantes : écart-type 1)."""
    n, p = len(x), len(x[0])
    means = [sum(row[j] for row in x) / n for j in range(p)]
    stds = []
    for j in range(p):
        var = sum((row[j] - means[j]) ** 2 for row in x) / n
        stds.append(math.sqrt(var) if var > 1e-12 else 1.0)
    z = [[(row[j] - means[j]) / stds[j] for j in range(p)] for row in x]
    y_mean = sum(y) / n
    yc = [v - y_mean for v in y]
    xtx = [
        [sum(r[i] * r[j] for r in z) + (alpha if i == j else 0.0) for j in range(p)]
        for i in range(p)
    ]
    xty = [sum(r[i] * t for r, t in zip(z, yc, strict=True)) for i in range(p)]
    coefs = _solve(xtx, xty)
    return RidgeModel(tuple(means), tuple(stds), tuple(coefs), y_mean)


def regression_metrics(actual: Sequence[float], predicted: Sequence[float]) -> dict[str, float]:
    n = len(actual)
    mae = sum(abs(a - p) for a, p in zip(actual, predicted, strict=True)) / n
    mape = sum(abs(a - p) / abs(a) for a, p in zip(actual, predicted, strict=True)) / n * 100
    mean = sum(actual) / n
    ss_tot = sum((a - mean) ** 2 for a in actual)
    ss_res = sum((a - p) ** 2 for a, p in zip(actual, predicted, strict=True))
    r2 = 1 - ss_res / ss_tot if ss_tot > 0 else 0.0
    return {"mae": round(mae, 4), "mape": round(mape, 2), "r2": round(r2, 4)}


def better_than_rules(metrics: Mapping[str, Any]) -> bool:
    """RG22 : améliorer la MAPE du coût sans dégrader celle de la durée."""
    try:
        baseline = metrics["baseline_rules"]
        cost, duration = metrics["cost"]["mape"], metrics["duration"]["mape"]
        rule_cost, rule_duration = baseline["cost"]["mape"], baseline["duration"]["mape"]
    except (KeyError, TypeError):
        # Une version historique sans les deux comparaisons ne peut pas être recommandée.
        return False
    values = (cost, duration, rule_cost, rule_duration)
    if not all(type(v) in (int, float) and math.isfinite(v) and v >= 0 for v in values):
        return False
    return bool(cost < rule_cost and duration <= rule_duration)


def cross_validate(
    x: Sequence[Sequence[float]], y: Sequence[float], folds: int = 5, alpha: float = 1.0
) -> list[float]:
    """Prédictions hors échantillon (validation croisée en k blocs, ordre déterministe)."""
    n = len(x)
    predicted = [0.0] * n
    for k in range(folds):
        test = [i for i in range(n) if i % folds == k]
        train = [i for i in range(n) if i % folds != k]
        model = fit_ridge([x[i] for i in train], [y[i] for i in train], alpha)
        for i in test:
            predicted[i] = model.predict(x[i])
    return predicted
