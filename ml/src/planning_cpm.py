"""Méthode du chemin critique, dépendances Fin-Début avec décalage (§5.8 D)."""

from __future__ import annotations

from collections import deque
from dataclasses import dataclass, field

import pandas as pd


class CycleError(ValueError):
    """Les dépendances forment un cycle (RG15)."""


@dataclass
class Activity:
    id: str
    duration_days: float
    predecessors: list[tuple[str, int]] = field(default_factory=list)


def schedule(activities: list[Activity]) -> pd.DataFrame:
    """Dates au plus tôt et au plus tard, marge totale, criticité. Ordre de sortie = ordre d'entrée."""
    by_id = {a.id: a for a in activities}
    successors: dict[str, list[tuple[str, int]]] = {a.id: [] for a in activities}
    indegree = {a.id: 0 for a in activities}
    for a in activities:
        for pred, lag in a.predecessors:
            if pred not in by_id:
                raise ValueError(f"Prédécesseur inconnu : {pred} (pour {a.id})")
            successors[pred].append((a.id, lag))
            indegree[a.id] += 1

    queue = deque(a.id for a in activities if indegree[a.id] == 0)
    order: list[str] = []
    while queue:
        current = queue.popleft()
        order.append(current)
        for succ, _ in successors[current]:
            indegree[succ] -= 1
            if indegree[succ] == 0:
                queue.append(succ)
    if len(order) != len(activities):
        raise CycleError("Dépendance circulaire entre : " + ", ".join(sorted(set(by_id) - set(order))))

    es: dict[str, float] = {}
    ef: dict[str, float] = {}
    for aid in order:
        a = by_id[aid]
        es[aid] = max((ef[p] + lag for p, lag in a.predecessors), default=0)
        ef[aid] = es[aid] + a.duration_days
    end = max(ef.values(), default=0)
    lf: dict[str, float] = {}
    ls: dict[str, float] = {}
    for aid in reversed(order):
        lf[aid] = min((ls[s] - lag for s, lag in successors[aid]), default=end)
        ls[aid] = lf[aid] - by_id[aid].duration_days

    rows = []
    for a in activities:
        slack = ls[a.id] - es[a.id]
        rows.append({"id": a.id, "es": es[a.id], "ef": ef[a.id], "ls": ls[a.id], "lf": lf[a.id], "total_float": slack, "critical": slack == 0})
    return pd.DataFrame(rows)
