"""Ordonnancement non préemptif en jours ouvrés, sans écriture dans le projet."""

from bisect import bisect_left, bisect_right
from collections import Counter, defaultdict
from datetime import date, timedelta
from decimal import Decimal
from math import ceil
from typing import Annotated, Literal
from uuid import UUID

from ortools.sat.python import cp_model
from pydantic import Field, model_validator

from app.core.errors import AppError, conflict
from app.core.schemas import InputModel, OutputModel
from app.optimization.workforce import Allocation, Incident, Shortage, allocation
from app.projects import cpm
from app.projects.schemas import LaborOut, ProjectDetailOut, TaskOut


class Options(InputModel):
    incidents: list[Incident] = Field(default_factory=list, max_length=500)
    shortages: list[Shortage] = Field(default_factory=list, max_length=100)
    objective: Literal["duration", "resources", "cost"] = "duration"
    capacity: int | None = Field(default=None, ge=1, le=10000)
    locked: set[UUID] = Field(default_factory=set, max_length=500)
    delays: dict[UUID, Annotated[int, Field(ge=0, le=365)]] = Field(
        default_factory=dict, max_length=500
    )
    deadline: date | None = None
    daily_cost: int = Field(default=0, ge=0, le=10**9)
    mobilization_cost: int = Field(default=0, ge=0, le=10**9)

    @model_validator(mode="after")
    def cost_basis(self) -> "Options":
        if self.objective == "cost" and not (self.daily_cost or self.mobilization_cost):
            raise ValueError("Renseignez les frais journaliers ou le coût de mobilisation.")
        return self


class Change(OutputModel):
    id: UUID
    name: str
    start: date | None
    end: date | None
    proposed_start: date | None
    proposed_end: date | None
    resume: date | None = None
    workers: int = 0
    critical: bool
    reason: str


class Metrics(OutputModel):
    days: int
    peak: int
    cost: float | None
    late_days: int
    finish: date | None
    incomplete: bool


class Result(OutputModel):
    allocation: list[Allocation] = Field(default_factory=list)
    elapsed_seconds: float = 0
    required_capacity: int = 0
    optimal: bool
    before: Metrics
    after: Metrics
    changes: list[Change]
    assumptions: list[str]


def frozen(t: TaskOut, options: Options) -> bool:
    return bool(
        t.validated_at
        or t.progress >= 100
        or t.status in ("terminee", "bloquee")
        or t.id in options.locked
    )


class _Schedule:
    """Variables CP-SAT et données du chantier pour une simulation."""

    def __init__(self, project: ProjectDetailOut, options: Options, today: date) -> None:
        self.project = project
        self.options = options
        self.diagnose = False
        self.today = today
        self.tasks = {t.id: t for t in self.project.tasks if not t.archive_reason}
        if not self.tasks:
            raise conflict("no_tasks", "Aucune tâche active à optimiser.")
        if not self.project.start_date:
            raise conflict("start_date_required", "Indiquez la date de début du projet.")
        self.start_date = self.project.start_date
        if len(self.tasks) > 500:
            raise conflict(
                "planning_too_large", "Une simulation accepte au plus 500 tâches actives."
            )
        if (self.options.locked | self.options.delays.keys()) - self.tasks.keys():
            raise conflict("unknown_task", "Une tâche configurée est absente du planning.")
        self.children: dict[UUID, list[UUID]] = defaultdict(list)
        for t in self.tasks.values():
            if t.parent_id:
                if t.parent_id not in self.tasks:
                    raise conflict("missing_parent", "Une tâche parente est archivée.")
                self.children[t.parent_id].append(t.id)
            if set(t.depends_on) - self.tasks.keys():
                raise conflict("missing_dependency", f"Vérifiez les prérequis de « {t.name} ».")
        self.releases: dict[UUID, date] = {}
        self.reasons: dict[UUID, list[str]] = defaultdict(list)
        self.losses: list[tuple[int, int, int]] = []
        self.prepare_incidents()
        self.labor: dict[UUID, list[LaborOut]] = defaultdict(list)
        for row in self.project.labor:
            if row.task_id in self.tasks:
                self.labor[row.task_id].append(row)
        origin = min(
            [self.project.start_date]
            + [d for t in self.tasks.values() for d in (t.start_date, t.actual_start_date) if d]
        )
        self.limit = min(
            date(9998, 12, 31), origin + timedelta(days=min(365 * 20, (date.max - origin).days))
        )
        if (
            self.project.start_date > self.limit
            or self.today > self.limit
            or any(
                d and d > self.limit
                for t in self.tasks.values()
                for d in (t.end_date, t.actual_end_date, t.actual_start_date, t.start_date)
            )
        ):
            raise conflict("dates_out_of_range", "Le planning dépasse vingt ans.")
        self.calendar = cpm.WorkCalendar(origin)
        self.horizon = self.calendar.rank_after(self.limit)
        self.days = [self.calendar.day(i) for i in range(self.horizon)]

        self.floor = self.first(max(self.today, self.project.start_date))
        self.model = cp_model.CpModel()
        self.starts = {i: self.model.new_int_var(0, self.horizon, f"s_{i}") for i in self.tasks}
        self.ends = {i: self.model.new_int_var(0, self.horizon, f"e_{i}") for i in self.tasks}
        self.resumes: dict[UUID, cp_model.IntVar] = {}
        self.loads: dict[UUID, int] = {}
        self.intervals: list[cp_model.IntervalVar] = []
        self.demands: list[int] = []
        self.network: list[cpm.Activity[str]] = []
        self.assumptions: list[str] = []
        if options.capacity and options.capacity != project.workforce_capacity:
            self.assumptions.append(
                f"Confirmez la disponibilité de {options.capacity} ouvriers avant validation."
            )

    def prepare_incidents(self) -> None:
        materials = {m.id: m for m in self.project.materials}
        for incident in self.options.incidents:
            key = incident.task_id
            if key not in self.tasks or self.children[key]:
                raise conflict("unknown_task", "Sélectionnez une tâche active sans sous-tâche.")
            task = self.tasks[key]
            if task.progress >= 100 or task.status == "terminee":
                raise conflict("task_finished", f"« {task.name} » est déjà terminée.")
            material = materials.get(incident.material_id) if incident.material_id else None
            if incident.material_id and (not material or material.task_id not in (None, key)):
                raise conflict("invalid_material", "Vérifiez le matériau associé à la tâche.")
            label = material.name if material else "Reprise"
            self.releases[key] = max(self.releases.get(key, date.min), incident.available_on)
            self.reasons[key].append(
                f"{label} à partir du {incident.available_on:%d/%m/%Y} · {incident.reason}"
            )

    def rank(self, day: date) -> int:
        return bisect_right(self.days, day)

    def first(self, day: date) -> int:
        return bisect_left(self.days, day)

    def timing(self, t: TaskOut) -> int:
        i = t.id
        start, end = self.starts[i], self.ends[i]
        fixed = frozen(t, self.options)
        done = t.progress >= 100 or t.status == "terminee"
        duration = 0
        if i in self.releases and self.releases[i] > self.limit:
            raise conflict("dates_out_of_range", "La reprise dépasse l’horizon du planning.")
        if self.children[i]:
            self.model.add_min_equality(start, [self.starts[k] for k in self.children[i]])
            self.model.add_max_equality(end, [self.ends[k] for k in self.children[i]])
        elif not fixed:
            if t.duration_days is None:
                raise conflict("durations_missing", f"Validez la durée de « {t.name} ».")
            duration = ceil(t.duration_days * (100 - t.progress) / 100)
            if t.progress > 0 or t.actual_start_date:
                # La partie réalisée reste en place. Seul le travail restant occupe l'équipe.
                self.model.add(
                    start == self.first(t.actual_start_date or t.start_date or self.today)
                )
                resume = self.model.new_int_var(self.floor, self.horizon, "reprise")
                self.resumes[i] = resume
                self.model.add(end == resume + max(1, duration))
                self.model.add(start <= self.floor)
            else:
                self.model.add(start >= self.floor)
                self.model.add(end == start + max(1, duration))
        if fixed:
            begin = (t.actual_start_date if done else None) or t.start_date
            finish = (t.actual_end_date if done else None) or t.end_date
            if not begin or not finish:
                raise conflict("locked_dates_missing", f"Dates manquantes pour « {t.name} » figée.")
            if (
                not done
                and not self.children[i]
                and (
                    finish < max(self.today, self.start_date)
                    or (t.progress == 0 and begin < max(self.today, self.start_date))
                )
            ):
                raise conflict("planning_infeasible", f"Dates figées dépassées pour « {t.name} ».")
            self.model.add(start == self.first(begin))
            self.model.add(end == self.rank(finish))
            duration = 0 if t.duration_days == 0 else self.rank(finish) - self.first(begin)
            if (
                not done
                and not self.children[i]
                and (duration < ceil(t.duration_days or 0) or duration < 0)
            ):
                raise conflict("planning_infeasible", f"Créneau figé trop court pour « {t.name} ».")
        if i in self.releases:
            earliest = self.first(self.releases[i])
            if fixed and t.start_date and self.first(t.start_date) < earliest:
                raise conflict(
                    "planning_infeasible",
                    f"Reprise incompatible avec les dates figées de « {t.name} ».",
                )
            self.model.add(self.resumes.get(i, start) >= earliest)
        return duration

    def precedence(self, t: TaskOut, duration: int) -> None:
        i = t.id
        predecessors = []
        for dep in t.depends_on:
            delay = self.options.delays.get(dep, 0)
            self.model.add(
                self.starts[i]
                >= self.ends[dep] + delay - int(not self.children[i] and t.duration_days == 0)
            )
            key = str(dep)
            if delay:
                key = f"{dep}/{i}"
                self.network.append(cpm.Activity(key, Decimal(delay), depends_on=(str(dep),)))
            predecessors.append(key)
        earliest = max(self.floor, self.first(self.releases.get(i, date.min)))
        if frozen(t, self.options):
            earliest = self.first(t.actual_start_date or t.start_date or self.today)
        self.network.append(
            cpm.Activity(
                str(i),
                Decimal(duration),
                str(t.parent_id) if t.parent_id else None,
                tuple(predecessors),
                not_before=Decimal(earliest),
            )
        )

    def assign(self, t: TaskOut) -> None:
        i = t.id
        done = t.progress >= 100 or t.status == "terminee"
        start, end = self.starts[i], self.ends[i]
        if done or self.children[i] or t.duration_days == 0:
            return
        if not t.planned_workers:
            raise conflict("workers_missing", f"Confirmez l’effectif prévu pour « {t.name} ».")
        demand = t.planned_workers
        self.loads[i] = demand
        active = self.model.new_int_var(self.floor, self.horizon, "")
        self.model.add_max_equality(active, [self.floor, self.resumes.get(i, start)])
        release = self.model.new_int_var(self.floor, self.horizon, "")
        self.model.add_max_equality(release, [self.floor, end])
        size = self.model.new_int_var(0, self.horizon, "")
        interval = self.model.new_interval_var(active, size, release, str(i))
        self.intervals.append(interval)
        self.demands.append(demand)

    def capacity(self) -> cp_model.IntVar:
        peak = self.model.new_int_var(0, self.options.capacity or sum(self.demands), "peak")
        if self.intervals:
            self.model.add_cumulative(self.intervals, self.demands, peak)
        if self.options.shortages:
            if not self.options.capacity:
                raise conflict("capacity_required", "Indiquez l’effectif du chantier.")
            blocked = []
            for loss in self.options.shortages:
                a, b = max(self.floor, self.first(loss.start)), self.rank(loss.end)
                if a < b:
                    self.losses.append((a, b, loss.unavailable))
                    blocked.append(self.model.new_fixed_size_interval_var(a, b - a, "réduction"))
            self.model.add_cumulative(
                self.intervals + blocked,
                self.demands + [n for _, _, n in self.losses],
                peak if self.diagnose else self.options.capacity,
            )
        return peak

    def objective(self, peak: cp_model.IntVar) -> None:
        finish_var = self.model.new_int_var(0, self.horizon, "finish")
        self.model.add_max_equality(finish_var, list(self.ends.values()))
        if self.options.deadline:
            self.model.add(finish_var <= self.rank(self.options.deadline))
        if self.options.objective == "cost":
            cost = finish_var * self.options.daily_cost + peak * self.options.mobilization_cost
            self.model.minimize(cost * (self.horizon + 1) + finish_var)
        elif self.options.objective == "resources":
            self.model.minimize(peak * (self.horizon + 1) + finish_var)
        else:
            weights = {"faible": 1, "normale": 2, "elevee": 4, "urgente": 8}
            priorities = [(self.ends[i], weights[self.tasks[i].priority]) for i in self.loads]
            bound = self.horizon * sum(w for _, w in priorities) + 1
            self.model.minimize(
                (finish_var * (sum(self.demands) + 1) + peak) * bound
                + sum(v * w for v, w in priorities)
            )

    def changes(self, solver: cp_model.CpSolver, slots: dict[str, cpm.Slot]) -> list[Change]:
        changes = []
        for i, t in self.tasks.items():
            s, e = solver.value(self.starts[i]), solver.value(self.ends[i])
            begin: date | None
            finish: date | None
            resume = self.calendar.day(solver.value(self.resumes[i])) if i in self.resumes else None
            begin, finish = self.calendar.span(Decimal(s), Decimal(e))
            if frozen(t, self.options):
                begin, finish = t.start_date, t.end_date
                reason = "Dates figées."
            elif self.children[i]:
                reason = "Enveloppe des sous-tâches."
            elif resume is not None:
                begin = t.actual_start_date or t.start_date or self.today
                reason = f"Travaux réalisés à {t.progress} %. Reprise le {resume:%d/%m/%Y}."
            else:
                reason = "Créneau compatible avec le calendrier et les effectifs."
                binding = [
                    self.tasks[d].name
                    for d in t.depends_on
                    if solver.value(self.ends[d]) + self.options.delays.get(d, 0) == s
                ]
                if binding:
                    reason = "Après " + ", ".join(binding) + " et les délais techniques."
                elif s > self.floor and i not in self.releases:
                    reason = "Décalage compatible avec les priorités et la capacité disponible."
            changes.append(
                Change(
                    id=i,
                    name=t.name,
                    start=t.start_date,
                    end=t.end_date,
                    proposed_start=begin,
                    proposed_end=finish,
                    resume=resume,
                    critical=str(i) in slots and slots[str(i)].critical,
                    reason=" ".join([reason, *self.reasons[i]]),
                    workers=self.loads.get(i, 0),
                )
            )

        return changes

    def metrics(self, changes: list[Change], proposed: bool) -> Metrics:
        fixed_cost = self.project.materials_planned_cost + sum(
            (r.planned_cost for rows in self.labor.values() for r in rows), Decimal(0)
        )

        events: Counter[int] = Counter()
        last = None
        incomplete = False
        for change in changes:
            a, b = (
                (change.proposed_start, change.proposed_end)
                if proposed
                else (change.start, change.end)
            )
            if not a or not b:
                incomplete = True
                continue
            last = max(last or b, b)
            left, right = (
                max(self.floor, self.first((change.resume if proposed else None) or a)),
                self.rank(b),
            )
            if left < right:
                n = self.loads.get(change.id, 0)
                events[left] += n
                events[right] -= n
        high = current = 0
        for day in sorted(events):
            current += events[day]
            high = max(high, current)
        days = max(0, self.rank(last) - self.first(self.start_date)) if last else 0
        cost = (
            float(fixed_cost)
            + days * self.options.daily_cost
            + high * self.options.mobilization_cost
        )
        target = (
            self.project.contract_end_date
            or self.project.baseline_end_date
            or self.project.planned_end_date
            or self.options.deadline
        )
        return Metrics(
            days=days,
            peak=high,
            cost=cost
            if cost or self.options.daily_cost or self.options.mobilization_cost
            else None,
            late_days=max(0, (last - target).days) if last and target else 0,
            finish=last,
            incomplete=incomplete,
        )

    def run(self) -> Result:
        for task in self.tasks.values():
            self.precedence(task, self.timing(task))
            self.assign(task)
        try:
            _, slots = cpm.compute(self.network)
        except cpm.CycleError:
            raise conflict(
                "circular_dependency", "Dépendance circulaire dans le planning."
            ) from None

        peak = self.capacity()
        self.objective(peak)
        solver = cp_model.CpSolver()
        solver.parameters.max_time_in_seconds = 5
        solver.parameters.num_search_workers = 1
        status = solver.solve(self.model)
        if status == cp_model.MODEL_INVALID:
            raise conflict("planning_invalid", "Le modèle de planning est invalide.")
        if status == cp_model.INFEASIBLE:
            issues = []
            if self.options.deadline:
                issues.append(f"fin impérative au {self.options.deadline:%d/%m/%Y}")
            issues.extend(
                f"{self.tasks[i].name} disponible le {d:%d/%m/%Y}" for i, d in self.releases.items()
            )
            issues.extend(f"{t.name} figée" for t in self.tasks.values() if frozen(t, self.options))
            detail = ", ".join(issues[:5]) or "dépendances, délais techniques et effectifs"
            raise conflict(
                "planning_infeasible", f"Aucune solution. Contraintes à vérifier — {detail}."
            )
        if status not in (cp_model.FEASIBLE, cp_model.OPTIMAL):
            raise conflict("planning_timeout", "Aucune solution trouvée dans le temps imparti.")
        changes = self.changes(solver, slots)
        periods = {
            i: (solver.value(self.resumes.get(i, self.starts[i])), solver.value(self.ends[i]), n)
            for i, n in self.loads.items()
        }
        return Result(
            elapsed_seconds=solver.wall_time,
            required_capacity=solver.value(peak),
            allocation=allocation(
                self.days,
                {
                    i: (max(self.floor, a), b, n)
                    for i, (a, b, n) in periods.items()
                    if b > self.floor
                },
                self.losses,
                self.options.capacity or sum(self.demands),
            ),
            optimal=status == cp_model.OPTIMAL,
            before=self.metrics(changes, False),
            after=self.metrics(changes, True),
            changes=changes,
            assumptions=self.assumptions,
        )


def solve(project: ProjectDetailOut, options: Options, today: date) -> Result:
    if not options.capacity:
        raise conflict("capacity_required", "Indiquez l’effectif disponible pour ce chantier.")
    try:
        return _Schedule(project, options, today).run()
    except AppError as error:
        if error.code != "planning_infeasible":
            raise
        # Relâcher uniquement le plafond pour isoler un manque d’effectif.
        relaxed = options.model_copy(update={"capacity": 10000, "objective": "resources"})
        try:
            diagnostic = _Schedule(project, relaxed, today)
            diagnostic.diagnose = True
            result = diagnostic.run()
        except AppError:
            raise error from None
        needed = result.required_capacity
        if needed > options.capacity:
            raise conflict(
                "planning_infeasible",
                f"Essayez {needed} ouvriers (+{needed - options.capacity}) "
                "pour respecter les contraintes, ou décalez l’échéance.",
            ) from None
        raise
