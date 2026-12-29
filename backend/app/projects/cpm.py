"""Méthode du chemin critique (CPM) sur le réseau des tâches d'un projet.

Chaque tâche a deux nœuds (début, fin). Une tâche découpée n'est qu'un regroupement : sa durée
propre est ignorée, elle commence avec ses sous-tâches et finit avec la dernière. Une dépendance
vers un regroupement attend donc toutes ses sous-tâches, et celle d'un regroupement s'impose à
toutes les siennes.

Le CPM ordonne le temps sous contrainte de précédence ; il n'optimise pas les effectifs.
"""

from __future__ import annotations

import math
from collections import defaultdict
from collections.abc import Hashable, Iterable, Mapping
from dataclasses import dataclass
from datetime import date, timedelta
from decimal import Decimal

ZERO = Decimal(0)


class CycleError(ValueError):
    """Le réseau contient une dépendance circulaire."""


@dataclass(frozen=True)
class Activity[K: Hashable]:
    id: K
    duration: Decimal = ZERO
    parent: K | None = None
    depends_on: tuple[K, ...] = ()
    # Rang du premier jour où la tâche peut commencer.
    not_before: Decimal = ZERO
    # Tâche déjà commencée : `duration` est alors le rang de sa fin, rien ne la repousse.
    pinned: bool = False


@dataclass(frozen=True)
class Slot:
    """Dates au plus tôt et au plus tard, en jours ouvrés depuis le début du projet."""

    early_start: Decimal
    early_finish: Decimal
    late_start: Decimal
    late_finish: Decimal
    # Retard possible sans décaler la tâche suivante.
    free_float: Decimal = ZERO

    @property
    def total_float(self) -> Decimal:
        return self.late_start - self.early_start

    @property
    def critical(self) -> bool:
        return self.total_float == 0


def compute[K: Hashable](
    activities: Iterable[Activity[K]],
) -> tuple[Decimal, dict[K, Slot]]:
    """Durée du projet et créneau de chaque tâche élémentaire, dans un ordre d'exécution valide."""
    by_id = {a.id: a for a in activities}
    groups = {a.parent for a in by_id.values() if a.parent is not None}
    successors: dict[tuple[K, int], list[tuple[tuple[K, int], Decimal]]] = defaultdict(list)
    incoming: dict[tuple[K, int], int] = {(i, side): 0 for i in by_id for side in (0, 1)}

    def link(source: tuple[K, int], target: tuple[K, int], weight: Decimal = ZERO) -> None:
        successors[source].append((target, weight))
        incoming[target] += 1

    for a in by_id.values():
        link((a.id, 0), (a.id, 1), ZERO if a.id in groups else a.duration)
        if a.parent is not None:
            link((a.id, 1), (a.parent, 1))
        if a.pinned:
            continue
        if a.parent is not None:
            link((a.parent, 0), (a.id, 0))
        for dep in a.depends_on:
            link((dep, 1), (a.id, 0))

    earliest = dict.fromkeys(incoming, ZERO)
    earliest.update({(a.id, 0): a.not_before for a in by_id.values()})
    ready = [node for node, count in incoming.items() if count == 0]
    order: list[tuple[K, int]] = []
    for node in ready:  # la liste grandit pendant le parcours (tri topologique)
        order.append(node)
        for target, weight in successors[node]:
            earliest[target] = max(earliest[target], earliest[node] + weight)
            incoming[target] -= 1
            if incoming[target] == 0:
                ready.append(target)
    if len(order) != len(incoming):
        raise CycleError

    total = max(earliest.values(), default=ZERO)
    latest = dict.fromkeys(incoming, total)
    for node in reversed(order):
        for target, weight in successors[node]:
            latest[node] = min(latest[node], latest[target] - weight)

    def slot(key: K) -> Slot:
        duration = by_id[key].duration
        end, finish = earliest[key, 0] + duration, latest[key, 1]
        following = min((earliest[target] for target, _ in successors[key, 1]), default=total)
        return Slot(end - duration, end, finish - duration, finish, following - end)

    slots = {key: slot(key) for key, side in order if side == 0 and key not in groups}
    return total, dict(sorted(slots.items(), key=lambda kv: (kv[1].early_start, kv[1].late_start)))


def has_cycle[K: Hashable](
    parents: Mapping[K, K | None], dependencies: Mapping[K, Iterable[K]]
) -> bool:
    try:
        compute(
            Activity(k, parent=parent, depends_on=tuple(dependencies.get(k, ())))
            for k, parent in parents.items()
        )
    except CycleError:
        return True
    return False


# --- Calendrier ouvré -------------------------------------------------------------------


def _easter(year: int) -> date:
    """Dimanche de Pâques (algorithme grégorien anonyme)."""
    a, b, c = year % 19, year // 100, year % 100
    d, e = divmod(b, 4)
    g = (8 * b + 13) // 25
    h = (19 * a + b - d - g + 15) % 30
    i, k = divmod(c, 4)
    m = (32 + 2 * e + 2 * i - h - k) % 7
    n = (a + 11 * h + 22 * m) // 451
    month, day = divmod(h + m - 7 * n + 114, 31)
    return date(year, month, day + 1)


def holidays(year: int) -> set[date]:
    """Jours fériés malgaches à date calculable (fêtes lunaires fixées par décret : exclues)."""
    easter = _easter(year)
    fixed = ((1, 1), (3, 29), (5, 1), (6, 26), (8, 15), (11, 1), (12, 25))
    return {date(year, m, d) for m, d in fixed} | {
        easter + timedelta(days=offset) for offset in (1, 39, 50)
    }


def is_working_day(day: date) -> bool:
    return day.weekday() < 5 and day not in holidays(day.year)


def working_days(start: date, end: date) -> int:
    """Jours ouvrés de `start` à `end`, bornes comprises."""
    return sum(is_working_day(start + timedelta(days=i)) for i in range((end - start).days + 1))


class WorkCalendar:
    """Convertit un rang de jour ouvré en date (0 = premier jour ouvré à partir de `start`)."""

    def __init__(self, start: date) -> None:
        self._next = start
        self._days: list[date] = []

    def day(self, index: int) -> date:
        while len(self._days) <= index:
            if is_working_day(self._next):
                self._days.append(self._next)
            self._next += timedelta(days=1)
        return self._days[index]

    def rank_after(self, day: date) -> int:
        """Nombre de jours ouvrés jusqu'à `day` inclus : rang du premier jour ouvré suivant."""
        index = 0
        while self.day(index) <= day:
            index += 1
        return index

    def span(self, start: Decimal, finish: Decimal) -> tuple[date, date]:
        """Premier et dernier jours occupés ; un jalon (durée nulle) tient sur un seul jour."""
        if start == finish:
            # Un jalon atteint en fin de journée est daté de ce jour, pas du lendemain.
            index = max(0, math.ceil(finish) - 1)
            return self.day(index), self.day(index)
        return self.day(math.floor(start)), self.day(math.ceil(finish) - 1)
