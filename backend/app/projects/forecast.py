"""Calendrier local des tâches. Les autres branches du chantier restent indépendantes."""

from __future__ import annotations

import uuid
from collections import defaultdict
from datetime import date
from decimal import Decimal
from graphlib import CycleError, TopologicalSorter

from app.core import clock
from app.core.errors import bad_request, conflict
from app.projects import cpm
from app.projects.models import Task
from app.projects.schemas import TaskIn


def revise_end(body: TaskIn, task: Task | None) -> TaskIn:
    """Une fin choisie ou un reste à faire donne une nouvelle durée totale prévisionnelle."""
    if body.remaining_days is None and not body.finish_by:
        return body
    start = body.start_date if "start_date" in body.model_fields_set else task and task.start_date
    if not start or not 2000 <= start.year <= 2100:
        raise bad_request("start_date_required", "Indiquez le début prévu.", "start_date")
    calendar = cpm.WorkCalendar(start)
    first = calendar.day(0)
    end: date | None
    if body.remaining_days is not None:
        if not task or not 0 < task.progress < 100:
            raise conflict("task_not_running", "Le reste à faire concerne une tâche en cours.")
        remaining = cpm.WorkCalendar(max(first, clock.today()))
        end = remaining.span(Decimal(0), Decimal(body.remaining_days))[1]
    else:
        end = body.finish_by
    if not end or end < first or not cpm.is_working_day(end):
        raise bad_request(
            "invalid_dates", "Choisissez un jour ouvré à partir du début prévu.", "finish_by"
        )
    duration = calendar.rank_after(end)
    if duration > 1000:
        raise bad_request("invalid_duration", "La durée dépasse 1 000 jours ouvrés.")
    return body.model_copy(
        update={"start_date": first, "duration_days": Decimal(duration), "end_date": end}
    )


def _network(
    tasks: list[Task], edges: dict[uuid.UUID, list[uuid.UUID]]
) -> dict[uuid.UUID, set[uuid.UUID]]:
    """Une dépendance entre lots s’applique à toutes leurs tâches élémentaires."""
    children: dict[uuid.UUID, list[uuid.UUID]] = defaultdict(list)
    for task in tasks:
        if task.parent_id:
            children[task.parent_id].append(task.id)

    def leaves(key: uuid.UUID) -> set[uuid.UUID]:
        if key not in children:
            return {key}
        return {leaf for child in children[key] for leaf in leaves(child)}

    parts = {t.id: leaves(t.id) for t in tasks}
    graph: dict[uuid.UUID, set[uuid.UUID]] = {t.id: set() for t in tasks if t.id not in children}
    for key, parents in edges.items():
        for pred in parents:
            for leaf in parts[key]:
                graph[leaf].update(parts[pred])
    return graph


def align(
    tasks: list[Task],
    edges: dict[uuid.UUID, list[uuid.UUID]],
    target: Task,
    project_start: date | None,
    *,
    manual: bool,
    started: set[uuid.UUID],
) -> None:
    """Reporte les successeurs incompatibles sans avancer les dates choisies ni déplacer le réel."""
    graph = _network(tasks, edges)
    by_id = {t.id: t for t in tasks}
    affected = {target.id}
    for _ in range(3):
        affected.update(t.id for t in tasks if t.parent_id in affected)
    try:
        order = list(TopologicalSorter(graph).static_order())
    except CycleError:
        raise conflict("circular_dependency", "Dépendance circulaire dans le planning.") from None
    for key in order:
        parents = graph[key]
        if key not in affected and not parents.intersection(affected):
            continue
        affected.add(key)
        t = by_id[key]
        if t.archive_reason:
            continue
        ends = [by_id[p].end_date for p in parents]
        earliest = max((d for d in ends if d), default=None)
        if earliest and t.start_date and t.start_date < earliest:
            if key == target.id and manual:
                raise conflict(
                    "dependency_dates",
                    f"Début possible à partir du {earliest:%d/%m/%Y}.",
                    "start_date",
                )
            if t.status == "bloquee":
                raise conflict(
                    "task_blocked", f"« {t.name} » est bloquée. Ses dates ne peuvent pas changer."
                )
            if key in started:
                raise conflict(
                    "successor_started", f"« {t.name} » a déjà commencé. Vérifiez ses dépendances."
                )
        elif t.start_date or key in started or t.status == "bloquee" or not parents:
            continue
        if not earliest or (None in ends and not t.start_date):
            continue
        start = max(earliest, project_start) if project_start else earliest
        _move(t, start)


def _move(t: Task, start: date) -> None:
    calendar = cpm.WorkCalendar(start)
    if t.duration_days is not None:
        t.start_date, t.end_date = calendar.span(Decimal(0), t.duration_days)
    elif t.start_date and t.end_date:
        span = t.end_date - t.start_date
        t.start_date = calendar.day(0)
        t.end_date = t.start_date + span
    else:
        t.start_date = calendar.day(0)
