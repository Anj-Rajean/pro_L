"""Projets (RG10, RG11), planification (RG12–RG15), suivi (RG16) et clôture (RG17)."""

from __future__ import annotations

import uuid
from collections import defaultdict
from datetime import date, timedelta
from decimal import ROUND_HALF_UP, Decimal
from pathlib import Path
from typing import Any

from sqlalchemy import delete, exists, false, func, or_, select, update
from sqlalchemy.dialects.postgresql import distinct_on
from sqlalchemy.exc import InvalidRequestError
from sqlalchemy.orm import Session, aliased

from app.audit import service as audit
from app.auth.deps import AuthContext
from app.construction.models import ConstructionRequest
from app.construction.schemas import PersonOut
from app.core import clock
from app.core.errors import AppError, bad_request, conflict, forbidden, not_found
from app.core.request_meta import ClientInfo
from app.estimation import service as estimation
from app.estimation.models import Prediction
from app.notifications import business
from app.notifications.models import Notification
from app.notifications.service import Notifier
from app.projects import cpm, forecast, photos, planning, revisions
from app.projects.models import (
    LaborAssignment,
    Material,
    ProgressUpdate,
    Project,
    Stage,
    Task,
    TaskDependency,
    TaskPhoto,
)
from app.projects.schemas import (
    ActiveDelayOut,
    BlockIn,
    CriticalPathOut,
    CriticalTaskOut,
    DependenciesIn,
    LaborIn,
    LaborOut,
    MaterialIn,
    MaterialOut,
    PhotoOut,
    PredictionOut,
    PredictionReviewIn,
    ProgressIn,
    ProgressUpdateOut,
    ProjectCancelIn,
    ProjectDetailOut,
    ProjectSummaryOut,
    ProjectUpdateIn,
    ScheduleIn,
    StageDelayIn,
    StageIn,
    StageOut,
    TaskDatesIn,
    TaskDatesOut,
    TaskIn,
    TaskOut,
    TransitionIn,
)
from app.quotes.models import Quote, QuoteAmendment, QuoteLine
from app.users.models import User

# « termine » est figé aussi : le client réceptionne exactement ce qui a été déclaré achevé.
LOCKED_STATUSES = ("termine", "receptionne", "cloture", "annule")
MAX_DEPTH = 3
_PATH = "/projets/{id}"
_HUNDRED = Decimal(100)


# --- Création (RG10) --------------------------------------------------------------------


DEFAULT_STAGES = (
    "Études et conception",
    "Fondations",
    "Gros œuvre",
    "Second œuvre",
    "Finitions",
    "Réception et clôture",
)


def initialize_stages(db: Session, project: Project) -> None:
    for position, name in enumerate(DEFAULT_STAGES, 1):
        db.add(
            Stage(
                project_id=project.id,
                name=name,
                position=position,
                work_kind="reception" if position == 6 else "work",
            )
        )
    db.flush()


def create_from_quote(db: Session, req: ConstructionRequest, quote: Quote) -> Project:
    if req.engineer_id is None:  # pragma: no cover — invariant : contrainte RG05
        raise RuntimeError("Demande acceptée sans ingénieur.")
    project = Project(
        request_id=req.id,
        quote_id=quote.id,
        client_id=req.client_id,
        engineer_id=req.engineer_id,
        name=req.title,
        budget=quote.total,
        status="planifie",
        start_date=quote.proposed_start or req.desired_start,
        planned_end_date=quote.proposed_end,
        contract_end_date=quote.proposed_end,
    )
    db.add(project)
    db.flush()
    db.refresh(project)
    initialize_stages(db, project)
    return project


# --- Accès ------------------------------------------------------------------------------


def _can_view(auth: AuthContext, project: Project) -> bool:
    uid = auth.user.id
    return (
        auth.can("projects.read_all")
        or (auth.can("projects.read_own") and project.client_id == uid)
        or (auth.can("projects.read_assigned") and project.engineer_id == uid)
    )


def get_visible(
    db: Session, auth: AuthContext, project_id: uuid.UUID, *, lock: bool = False
) -> Project:
    stmt = select(Project).where(Project.id == project_id)
    if lock:
        stmt = stmt.with_for_update(of=Project)
    project = db.scalar(stmt)
    if project is None or not _can_view(auth, project):
        raise not_found("Projet introuvable.")
    return project


def _require(
    auth: AuthContext, project: Project, permission: str, *, editable: bool = True
) -> None:
    if not auth.can(permission) or project.engineer_id != auth.user.id:
        raise forbidden("not_assigned", "Seul l'ingénieur responsable peut effectuer cette action.")
    if editable and project.status in LOCKED_STATUSES:
        raise conflict(
            "project_locked", "Ce projet est en lecture seule ; il n’est plus modifiable."
        )


def _task(db: Session, auth: AuthContext, task_id: uuid.UUID) -> tuple[Task, Project]:
    task = db.get(Task, task_id)
    if task is None:
        raise not_found("Tâche introuvable.")
    project = get_visible(db, auth, task.project_id, lock=True)
    # La tâche a été lue avant le verrou : la relire évite d'historiser une valeur périmée.
    try:
        db.refresh(task)
    except InvalidRequestError:
        raise not_found("Tâche introuvable.") from None
    return task, project


# --- Calcul de l'avancement (RG16) ------------------------------------------------------


def _q(value: Decimal) -> Decimal:
    return value.quantize(Decimal("0.01"), rounding=ROUND_HALF_UP)


def _status_for(progress: Decimal, current: str) -> str:
    if progress >= _HUNDRED:
        return "terminee"
    if progress > 0:
        return "en_cours"
    return "bloquee" if current == "bloquee" else "a_faire"


def _work_leaves(tasks: list[Task]) -> list[Task]:
    parents = {t.parent_id for t in tasks}
    return [
        t for t in tasks if t.id not in parents and t.work_kind == "work" and not t.archive_reason
    ]


def work_blockers(db: Session, project: Project) -> list[str]:
    """L'admissibilité dépend des contrôles individuels, jamais d'un taux arrondi."""
    leaves = _work_leaves(list(db.scalars(select(Task).where(Task.project_id == project.id))))
    if not leaves:
        return ["Définissez au moins une tâche de travaux."]
    return [
        f"{t.name} — " + ("travaux inachevés" if t.status != "terminee" else "contrôle requis")
        for t in leaves
        if t.status != "terminee" or t.progress != 100 or t.validated_at is None
    ]


def _weighted(tasks: list[Task], *, current: bool = False) -> Decimal:
    # Les groupes ne servent jamais de poids. Arrondir seulement le résultat final.
    weights = [
        (t.progress, days)
        for t in tasks
        if (days := t.duration_days if current else t.baseline_days) is not None and days > 0
    ]
    if not weights:
        return Decimal(0)
    total = sum((w for _, w in weights), Decimal(0))
    value = _q(sum((p * w for p, w in weights), Decimal(0)) / total)
    return min(value, Decimal("99.99")) if any(p < 100 for p, _ in weights) else value


def recompute(db: Session, project: Project) -> None:
    tasks = list(db.scalars(select(Task).where(Task.project_id == project.id)))
    children: dict[uuid.UUID | None, list[Task]] = defaultdict(list)
    for t in tasks:
        children[t.parent_id].append(t)
        # Durées et dates de référence suivent ensemble le planning, puis se figent au démarrage.
        planning = project.actual_start_date is None
        if planning or t.baseline_days is None:
            t.baseline_days = t.duration_days
        if planning or (t.baseline_end is None and t.start_date and t.end_date):
            t.baseline_start = t.start_date
            t.baseline_end = t.end_date

    def resolve(task: Task) -> list[Task]:
        kids = children.get(task.id, [])
        if not kids:
            return [task] if task.work_kind == "work" and not task.archive_reason else []
        leaves = [leaf for child in kids for leaf in resolve(child)]
        task.progress = _weighted(leaves)
        task.status = (
            "terminee"
            if leaves and all(t.status == "terminee" for t in leaves)
            else _status_for(min(task.progress, Decimal("99.99")), task.status)
        )
        return leaves

    for root in children.get(None, []):
        resolve(root)
    by_stage = _stage_leaves(tasks)
    for stage in db.scalars(select(Stage).where(Stage.project_id == project.id)):
        stage.progress = _weighted(by_stage[stage.id], current=True)
    project.progress = _weighted(_work_leaves(tasks))


# --- Lecture ----------------------------------------------------------------------------


def _summaries(db: Session, projects: list[Project], auth: AuthContext) -> list[dict[str, object]]:
    """Résumés, avec les repères du chantier calculés en une fois pour toute la liste."""
    ids = [p.id for p in projects]
    requests = {
        r.id: r
        for r in db.scalars(
            select(ConstructionRequest).where(
                ConstructionRequest.id.in_([p.request_id for p in projects])
            )
        )
    }
    child = aliased(Task)
    current: dict[uuid.UUID, str] = {}
    for stage in db.scalars(
        select(Stage)
        .join(Task)
        .where(
            Stage.project_id.in_(ids),
            Task.work_kind == "work",
            Task.archive_reason.is_(None),
            Task.progress < 100,
            ~exists().where(child.parent_id == Task.id),
        )
        .order_by(Stage.project_id, Stage.position)
        .ext(distinct_on(Stage.project_id))
    ):
        current[stage.project_id] = stage.name
    weighted_projects = set(
        db.scalars(
            select(Task.project_id).where(
                Task.project_id.in_(ids),
                Task.work_kind == "work",
                Task.archive_reason.is_(None),
                Task.baseline_days > 0,
                ~exists().where(child.parent_id == Task.id),
            )
        )
    )
    late = {
        row[0]: row[1]
        for row in db.execute(
            select(Task.project_id, func.count())
            .where(
                Task.project_id.in_(ids),
                Task.end_date < clock.today(),
                Task.archive_reason.is_(None),
                Task.work_kind == "work",
                Task.progress < 100,
                ~exists().where(child.parent_id == Task.id),
            )
            .group_by(Task.project_id)
        )
    }
    covers = {
        row[0]: (row[1], row[2])
        for row in db.execute(
            select(Task.project_id, TaskPhoto.id, TaskPhoto.created_at)
            .join(Task, Task.id == TaskPhoto.task_id)
            .where(Task.project_id.in_(ids))
            .order_by(Task.project_id, TaskPhoto.created_at.desc())
            .ext(distinct_on(Task.project_id))
        )
    }
    entries = {
        row[0]: row[1]
        for row in db.execute(
            select(Task.project_id, func.max(ProgressUpdate.created_at))
            .join(Task, Task.id == ProgressUpdate.task_id)
            .where(Task.project_id.in_(ids))
            .group_by(Task.project_id)
        )
    }
    out: list[dict[str, object]] = []
    for project in projects:
        req = requests[project.request_id]
        cover = covers.get(project.id)
        moments = (project.updated_at, entries.get(project.id), cover[1] if cover else None)
        out.append(
            {
                "id": project.id,
                "reference": project.reference,
                "name": project.name,
                "status": project.status,
                "progress": project.progress,
                "progress_available": project.id in weighted_projects,
                "budget": project.budget,
                "start_date": project.start_date,
                "planned_end_date": project.planned_end_date,
                "baseline_end_date": project.baseline_end_date,
                "contract_end_date": project.contract_end_date,
                "contract_gap_days": (end - project.contract_end_date).days
                if (end := project.actual_end_date or project.planned_end_date)
                and project.contract_end_date
                else None,
                "workforce_capacity": project.workforce_capacity,
                "client": PersonOut.model_validate(project.client),
                "engineer": PersonOut.model_validate(project.engineer),
                "created_at": project.created_at,
                "request_id": project.request_id,
                "quote_id": project.quote_id,
                "city": req.city,
                "surface": req.surface,
                "levels": req.levels,
                "house_model": req.house_model,
                "construction_type": req.construction_type,
                "roof_type": req.roof_type,
                "finish_level": req.finish_level,
                "land_area": req.land_area,
                "current_stage": current.get(project.id),
                "late_tasks": late.get(project.id, 0) if project.status != "annule" else 0,
                "can_edit_dates": project.status == "planifie"
                and project.actual_start_date is None
                and auth.can("projects.manage_assigned")
                and project.engineer_id == auth.user.id,
                "can_cancel": project.status == "planifie"
                and project.actual_start_date is None
                and auth.user.role.kind == "ADMIN"
                and auth.can("projects.cancel"),
                "cover_photo_id": cover[0] if cover else None,
                "last_activity_at": max(m for m in moments if m is not None),
            }
        )
    return out


def list_projects(db: Session, auth: AuthContext) -> list[ProjectSummaryOut]:
    uid = auth.user.id
    stmt = select(Project)
    if not auth.can("projects.read_all"):
        conditions = []
        if auth.can("projects.read_own"):
            conditions.append(Project.client_id == uid)
        if auth.can("projects.read_assigned"):
            conditions.append(Project.engineer_id == uid)
        if not conditions:
            return []
        stmt = stmt.where(or_(*conditions))
    stmt = stmt.order_by(Project.created_at.desc()).limit(500)
    return [
        ProjectSummaryOut.model_validate(p) for p in _summaries(db, list(db.scalars(stmt)), auth)
    ]


def _material_out(m: Material) -> MaterialOut:
    return MaterialOut(
        id=m.id,
        task_id=m.task_id,
        name=m.name,
        unit=m.unit,
        planned_quantity=m.planned_quantity,
        used_quantity=m.used_quantity,
        unit_price=m.unit_price,
        planned_cost=_q(m.planned_quantity * m.unit_price),
        used_cost=_q(m.used_quantity * m.unit_price),
        note=m.note,
    )


def _actual_dates(
    db: Session, tasks: list[Task]
) -> dict[uuid.UUID, tuple[date | None, date | None]]:
    """Début et fin réels, tirés de l'historique des saisies (RG16) ; regroupements : enveloppe."""
    began, ended = (
        dict(
            db.execute(
                select(ProgressUpdate.task_id, column)
                .where(ProgressUpdate.task_id.in_([t.id for t in tasks]), condition)
                .group_by(ProgressUpdate.task_id)
            ).all()
        )
        for column, condition in (
            (func.min(ProgressUpdate.observed_on), ProgressUpdate.progress > 0),
            (
                func.max(ProgressUpdate.observed_on),
                (ProgressUpdate.progress == 100) & (ProgressUpdate.previous_progress < 100),
            ),
        )
    )
    children: dict[uuid.UUID | None, list[Task]] = defaultdict(list)
    for t in tasks:
        children[t.parent_id].append(t)
    out: dict[uuid.UUID, tuple[date | None, date | None]] = {}

    def resolve(task: Task) -> None:
        kids = children.get(task.id, [])
        for kid in kids:
            resolve(kid)
        starts = [out[k.id][0] for k in kids] if kids else [began.get(task.id)]
        ends = [out[k.id][1] for k in kids] if kids else [ended.get(task.id)]
        out[task.id] = (
            min((d for d in starts if d), default=None),
            max((d for d in ends if d), default=None) if task.progress >= _HUNDRED else None,
        )

    for root in children.get(None, []):
        resolve(root)
    return out


def _holidays(project: Project, tasks: list[Task], today: date) -> list[date]:
    """Jours fériés des années couvertes par le planning, pour les griser sur le Gantt."""
    days = [today, project.start_date, project.planned_end_date]
    days += [d for t in tasks for d in (t.start_date, t.end_date)]
    years = {d.year for d in days if d}
    return sorted(d for year in range(min(years), max(years) + 1) for d in cpm.holidays(year))


def _client_alerts(
    db: Session, tasks: list[Task], delays: dict[uuid.UUID, ActiveDelayOut]
) -> list[str]:
    leaves = _active_leaves(tasks)
    blocked = [t for t in leaves if t.status == "bloquee"]
    reasons = {
        row.task_id: row.observation
        for row in db.execute(
            select(ProgressUpdate.task_id, ProgressUpdate.observation)
            .where(
                ProgressUpdate.task_id.in_([t.id for t in blocked]),
                ProgressUpdate.status == "bloquee",
            )
            .order_by(ProgressUpdate.created_at)
        )
    }
    out = [
        f"Travaux à l’arrêt : « {t.name} »."
        + (f" Motif : {why}" if (why := reasons.get(t.id)) else "")
        for t in blocked
    ]
    out += [
        f"Retard signalé : « {t.name} ». Motif : {delays[t.id].reason}"
        for t in leaves
        if t.id in delays and t.status != "bloquee"
    ]
    return out


def _active_leaves(tasks: list[Task]) -> list[Task]:
    groups = {t.parent_id for t in tasks}
    return [t for t in tasks if not t.archive_reason and t.id not in groups]


def _active_delays(db: Session, project_id: uuid.UUID) -> dict[uuid.UUID, ActiveDelayOut]:
    """Seule la dernière décision par tâche compte, même après un relevé ordinaire."""
    rows = db.scalars(
        select(ProgressUpdate)
        .join(Task)
        .where(Task.project_id == project_id, ProgressUpdate.delay.is_not(None))
        .ext(distinct_on(ProgressUpdate.task_id))
        .order_by(
            ProgressUpdate.task_id, ProgressUpdate.created_at.desc(), ProgressUpdate.id.desc()
        )
    )
    return {
        row.task_id: ActiveDelayOut(
            id=row.id, reason=row.observation or "Retard", available_on=row.available_on
        )
        for row in rows
        if row.delay
    }


def detail(db: Session, auth: AuthContext, project_id: uuid.UUID) -> ProjectDetailOut:
    project = get_visible(db, auth, project_id)
    today = clock.today()
    stages = list(
        db.scalars(select(Stage).where(Stage.project_id == project.id).order_by(Stage.position))
    )
    stage_pos = {s.id: s.position for s in stages}
    tasks = sorted(
        db.scalars(select(Task).where(Task.project_id == project.id)),
        key=lambda t: (stage_pos.get(t.stage_id, 0), t.position),
    )
    deps = _dependencies(db, project)
    parents = {t.parent_id for t in tasks if t.parent_id}
    photo_counts = dict(
        db.execute(
            select(TaskPhoto.task_id, func.count())
            .join(Task, Task.id == TaskPhoto.task_id)
            .where(Task.project_id == project.id)
            .group_by(TaskPhoto.task_id)
        ).all()
    )
    actual = _actual_dates(db, tasks)
    active_delays = _active_delays(db, project_id)
    sequence = forecast.Sequence(tasks, deps)
    began = {key for key, (first, _) in actual.items() if first}
    warnings: list[str] = []
    for t in tasks:
        for dep_id in deps.get(t.id, []):
            dep = sequence.tasks[dep_id]
            if sequence.conflicts(t.id, dep_id, began):
                warnings.append(
                    f"« {t.name} » commence avant la fin de « {dep.name} », dont elle dépend."
                )
    materials = list(
        db.scalars(
            select(Material).where(Material.project_id == project.id).order_by(Material.name)
        )
    )
    internal = project.engineer_id == auth.user.id or auth.can("projects.read_all")
    material_outs = [_material_out(m) for m in materials] if internal else []
    labor = (
        list(
            db.scalars(
                select(LaborAssignment)
                .join(Task)
                .where(Task.project_id == project.id)
                .order_by(LaborAssignment.created_at)
            )
        )
        if internal
        else []
    )
    for t in _work_leaves(tasks):
        if t.baseline_days is None:
            warnings.append(f"« {t.name} » sans durée de référence, hors du taux des travaux.")
        if (
            t.measured_quantity is not None
            and t.target_quantity
            and t.measured_quantity > t.target_quantity
        ):
            warnings.append(
                f"« {t.name} » dépasse de {t.measured_quantity - t.target_quantity} {t.unit}."
            )
    planned_cost = sum((m.planned_cost for m in material_outs), Decimal(0))
    used_cost = sum((m.used_cost for m in material_outs), Decimal(0))
    if used_cost > project.budget:
        warnings.append("Le coût historique des matériaux dépasse le budget du projet.")
    if not internal:
        # Contrôles techniques pour l'ingénieur ; le client voit ce qui arrête son chantier.
        warnings = _client_alerts(db, tasks, active_delays)
    if (
        project.planned_end_date
        and project.status in ("en_cours", "suspendu")
        and project.planned_end_date < today
    ):
        warnings.append("La fin prévisionnelle est dépassée.")
    if (
        project.contract_end_date
        and project.planned_end_date
        and project.status in ("planifie", "en_cours", "suspendu")
        and project.planned_end_date > project.contract_end_date
    ):
        gap = (project.planned_end_date - project.contract_end_date).days
        plural = "s" if gap > 1 else ""
        warnings.append(
            f"La fin prévisionnelle dépasse l’échéance contractuelle de {gap} jour{plural}."
        )
    predictions_stmt = (
        select(Prediction)
        .where(Prediction.project_id == project.id)
        .order_by(Prediction.created_at.desc())
    )
    # Document de travail de l'ingénieur : le client ne voit que le planning qui en résulte.
    if project.engineer_id != auth.user.id and not auth.can("projects.read_all"):
        predictions_stmt = predictions_stmt.where(false())
    predictions = db.scalars(predictions_stmt)
    can_manage = (
        auth.can("projects.manage_assigned")
        and project.engineer_id == auth.user.id
        and project.status not in LOCKED_STATUSES
    )
    from app.projects import handover

    reception = handover.view(db, project, auth)
    return ProjectDetailOut.model_validate(
        {
            **_summaries(db, [project], auth)[0],
            "actual_start_date": project.actual_start_date,
            "actual_end_date": project.actual_end_date,
            "reception_validated_at": project.reception_validated_at,
            "reception_note": project.reception_note,
            "closed_at": project.closed_at,
            "cancelled_at": project.cancelled_at,
            "cancellation_reason": project.cancellation_reason,
            "handover": reception,
            "work_blockers": work_blockers(db, project),
            "labor": [
                LaborOut(
                    id=labor_row.id,
                    task_id=labor_row.task_id,
                    worker=labor_row.worker,
                    qualification=labor_row.qualification,
                    unit=labor_row.unit,
                    planned=labor_row.planned,
                    actual=labor_row.actual,
                    rate=labor_row.rate,
                    receipt=labor_row.receipt,
                    planned_cost=_q(labor_row.rate * labor_row.planned),
                    actual_cost=_q(labor_row.rate * labor_row.actual)
                    if labor_row.actual is not None
                    else None,
                )
                for labor_row in labor
            ],
            "stages": _stage_calendar(stages, tasks),
            "tasks": [
                TaskOut(
                    id=t.id,
                    active_delay=active_delays.get(t.id),
                    stage_id=t.stage_id,
                    work_kind=t.work_kind,
                    archive_reason=t.archive_reason,
                    quote_line_id=t.quote_line_id,
                    responsible_name=t.responsible_name,
                    initial_quantity=t.initial_quantity,
                    initial_unit=t.initial_unit,
                    target_quantity=t.target_quantity,
                    measured_quantity=t.measured_quantity,
                    unit=t.unit,
                    baseline_days=t.baseline_days,
                    baseline_start=t.baseline_start,
                    baseline_end=t.baseline_end,
                    validated_at=t.validated_at,
                    parent_id=t.parent_id,
                    name=t.name,
                    description=t.description,
                    position=t.position,
                    start_date=t.start_date,
                    end_date=t.end_date,
                    duration_days=t.duration_days,
                    planned_workers=t.planned_workers,
                    progress=t.progress,
                    status=t.status,
                    depends_on=deps.get(t.id, []),
                    priority=t.priority,
                    actual_start_date=actual[t.id][0],
                    actual_end_date=actual[t.id][1],
                    has_children=t.id in parents,
                    is_late=bool(
                        project.status != "annule"
                        and not t.archive_reason
                        and t.work_kind == "work"
                        and t.end_date
                        and t.end_date < today
                        and t.progress < _HUNDRED
                    ),
                    photo_count=photo_counts.get(t.id, 0),
                )
                for t in tasks
            ],
            "materials": material_outs,
            "materials_planned_cost": planned_cost,
            "materials_used_cost": used_cost,
            "predictions": [PredictionOut.model_validate(p) for p in predictions],
            "warnings": warnings,
            "holidays": _holidays(project, tasks, today),
            "can_manage": can_manage,
            "can_receive": auth.can("projects.receive")
            and project.client_id == auth.user.id
            and project.status == "termine"
            and bool(reception.get("prepared_at") and reception.get("delivery")),
            "can_close": auth.can("projects.manage_assigned")
            and project.engineer_id == auth.user.id
            and project.status == "receptionne"
            and bool(reception.get("pdf_error")),
            "can_reopen": auth.can("projects.manage_assigned")
            and project.engineer_id == auth.user.id
            and project.status == "termine"
            and not project.handover,
        }
    )


# --- Projet -----------------------------------------------------------------------------


def _working_offset(start: date, finish: date) -> int:
    low, high = min(start, finish), max(start, finish)
    if (high - low).days > 365 * 20:
        raise conflict("dates_out_of_range", "Le planning s'étend sur plus de 20 ans.")
    count = sum(cpm.is_working_day(low + timedelta(days=i)) for i in range((high - low).days))
    return count if finish >= start else -count


def _move_working(day: date, amount: int) -> date:
    step = 1 if amount >= 0 else -1
    remaining = abs(amount)
    while remaining:
        day += timedelta(days=step)
        if cpm.is_working_day(day):
            remaining -= 1
    while not cpm.is_working_day(day):
        day += timedelta(days=step)
    return day


def update_project(
    db: Session,
    auth: AuthContext,
    project_id: uuid.UUID,
    body: ProjectUpdateIn,
    client: ClientInfo,
    notifier: Notifier,
) -> ProjectDetailOut:
    project = get_visible(db, auth, project_id, lock=True)
    _require(auth, project, "projects.manage_assigned")
    changed = body.start_date != project.start_date
    if project.status != "planifie" and changed:
        raise conflict(
            "already_started", "La date de début ne change plus une fois les travaux démarrés."
        )
    old_start = project.start_date
    tasks = list(db.scalars(select(Task).where(Task.project_id == project.id))) if changed else []
    dated = [t for t in tasks if t.start_date or t.end_date]
    if dated and body.planning_action is None:
        raise bad_request(
            "planning_choice_required",
            "Choisissez de conserver ou décaler les tâches.",
            "planning_action",
        )
    end = body.planned_end_date
    if changed and body.planning_action == "shift":
        if body.start_date is None:
            raise bad_request(
                "start_date_required", "Indiquez la nouvelle date de début.", "start_date"
            )
        anchor = old_start or min((t.start_date for t in dated if t.start_date), default=None)
        if anchor:
            old_base = _move_working(anchor, 0)
            new_base = _move_working(body.start_date, 0)
            for task in dated:
                if task.start_date:
                    task.start_date = _move_working(
                        new_base, _working_offset(old_base, _move_working(task.start_date, 0))
                    )
                if task.end_date:
                    task.end_date = _move_working(
                        new_base, _working_offset(old_base, _move_working(task.end_date, 0))
                    )
            _fit_groups(tasks)
            recompute(db, project)
            end = max(
                (t.end_date for t in tasks if t.end_date and not t.archive_reason), default=None
            )
            if end is None and project.planned_end_date:
                end = _move_working(new_base, _working_offset(old_base, project.planned_end_date))
    if body.start_date and end and end < body.start_date:
        raise bad_request("invalid_dates", "La fin prévue précède le début.", "planned_end_date")
    project.name = body.name
    project.start_date = body.start_date
    set_planned_end(db, auth, project, end)
    if changed:
        note = (
            f"Début prévu : {old_start or 'non renseigné'} → {body.start_date or 'non renseigné'}. "
        )
        note += (
            "Tâches décalées."
            if body.planning_action == "shift"
            else "Dates des tâches conservées."
        )
        audit.record(
            db,
            "project.dates_updated",
            actor_id=auth.user.id,
            client=client,
            target_type="project",
            target_id=project.id,
            details={"note": note},
        )
        business.notify(
            db,
            notifier,
            project.client,
            "project_updates",
            "Dates du projet modifiées",
            note,
            _PATH.format(id=project.id),
        )
    db.commit()
    return detail(db, auth, project.id)


def cancel_project(
    db: Session,
    auth: AuthContext,
    project_id: uuid.UUID,
    body: ProjectCancelIn,
    client: ClientInfo,
    notifier: Notifier,
) -> ProjectDetailOut:
    if auth.user.role.kind != "ADMIN" or not auth.can("projects.cancel"):
        raise forbidden("admin_required", "Seul l'administrateur peut annuler un projet.")
    project = get_visible(db, auth, project_id, lock=True)
    if project.status == "annule":
        return detail(db, auth, project.id)
    if project.status != "planifie" or project.actual_start_date is not None:
        raise conflict("project_started", "Seul un projet non démarré peut être annulé.")
    project.status = "annule"
    project.cancelled_at = clock.utcnow()
    project.cancellation_reason = body.reason
    audit.record(
        db,
        "project.cancelled",
        actor_id=auth.user.id,
        client=client,
        target_type="project",
        target_id=project.id,
        details={"note": body.reason},
    )
    for user in (project.client, project.engineer):
        business.notify(
            db,
            notifier,
            user,
            "project_updates",
            "Projet annulé",
            f"Le projet {project.reference} a été annulé : {body.reason}",
            _PATH.format(id=project.id),
        )
    db.commit()
    return detail(db, auth, project.id)


_TRANSITIONS = {
    "demarrer": ("planifie", "en_cours"),
    "suspendre": ("en_cours", "suspendu"),
    "reprendre": ("suspendu", "en_cours"),
    "terminer": ("en_cours", "termine"),
    "rouvrir": ("termine", "en_cours"),
}


def transition(
    db: Session,
    auth: AuthContext,
    project_id: uuid.UUID,
    body: TransitionIn,
    client: ClientInfo,
    notifier: Notifier,
) -> ProjectDetailOut:
    project = get_visible(db, auth, project_id, lock=True)
    _require(auth, project, "projects.manage_assigned", editable=False)
    source, target = _TRANSITIONS[body.action]
    if project.status != source:
        raise conflict(
            "invalid_transition", "Cette action n'est pas possible dans l'état actuel du projet."
        )
    if body.action == "demarrer":
        # RG10 : un projet n'existe qu'après acceptation du devis ; il faut ici un planning.
        if project.start_date is None:
            raise bad_request(
                "start_date_required", "Indiquez la date de début des travaux.", "start_date"
            )
        if not db.scalar(
            select(func.count())
            .select_from(Task)
            .where(Task.project_id == project.id, Task.archive_reason.is_(None))
        ):
            raise conflict(
                "no_tasks", "Planifiez au moins une tâche avant de démarrer les travaux."
            )
        recompute(db, project)
        project.actual_start_date = clock.today()
    if body.action == "terminer":
        recompute(db, project)
        blockers = work_blockers(db, project)
        if blockers:
            raise conflict("tasks_unfinished", " · ".join(blockers[:5]))
        if db.scalar(
            select(QuoteAmendment.id).where(
                QuoteAmendment.quote_id == project.quote_id, QuoteAmendment.status == "envoye"
            )
        ):
            raise conflict("amendment_pending", "Un avenant attend encore la décision du client.")
        project.actual_end_date = clock.today()
    if body.action == "rouvrir":
        if project.handover:
            raise conflict(
                "reception_started", "Traitez les réserves dans le dossier de réception."
            )
        project.actual_end_date = None
    project.status = target
    audit.record(
        db,
        f"project.{body.action}",
        actor_id=auth.user.id,
        client=client,
        target_type="project",
        target_id=project.id,
        details={"note": body.note} if body.note else None,
    )
    messages = {
        "demarrer": (
            "Travaux démarrés",
            f"Les travaux du projet {project.reference} ont commencé.",
        ),
        "suspendre": (
            "Travaux suspendus",
            f"Les travaux du projet {project.reference} sont suspendus.",
        ),
        "reprendre": ("Travaux repris", f"Les travaux du projet {project.reference} ont repris."),
        "rouvrir": (
            "Travaux rouverts",
            f"Des travaux restent à faire sur le projet {project.reference} : "
            "la réception vous sera proposée à leur achèvement.",
        ),
        "terminer": (
            "Travaux achevés, préparation de la réception",
            f"Les travaux du projet {project.reference} sont achevés. "
            "Suivez les contrôles et la remise dans IOLTY.",
        ),
    }
    subject, sentence = messages[body.action]
    if body.note:
        sentence = f"{sentence} Note : {body.note}"
    business.notify(
        db,
        notifier,
        project.client,
        "project_updates",
        subject,
        sentence,
        _PATH.format(id=project.id),
    )
    db.commit()
    return detail(db, auth, project.id)


# --- Étapes et tâches (RG12, RG13) ------------------------------------------------------


def _stage_leaves(tasks: list[Task]) -> dict[uuid.UUID, list[Task]]:
    grouped: dict[uuid.UUID, list[Task]] = defaultdict(list)
    parents = {t.parent_id for t in tasks}
    for t in tasks:
        if not t.archive_reason and t.id not in parents:
            grouped[t.stage_id].append(t)
    return grouped


def _stage_calendar(stages: list[Stage], tasks: list[Task]) -> list[StageOut]:
    """Les dates connues restent visibles même si des tâches restent à planifier."""
    grouped = _stage_leaves(tasks)
    result = []
    for stage in stages:
        members = grouped[stage.id]
        row = StageOut.model_validate(stage)
        row.progress = _weighted(members, current=True)
        row.start_date = min((t.start_date for t in members if t.start_date), default=None)
        row.end_date = max((t.end_date for t in members if t.end_date), default=None)
        row.baseline_end = max((t.baseline_end for t in members if t.baseline_end), default=None)
        row.duration_days = None
        if row.start_date and row.end_date and all(t.start_date and t.end_date for t in members):
            row.duration_days = Decimal(cpm.WorkCalendar(row.start_date).rank_after(row.end_date))
            if row.baseline_end and all(t.baseline_end for t in members):
                first, last = sorted((row.end_date, row.baseline_end))
                calendar = cpm.WorkCalendar(first)
                gap = calendar.rank_after(last) - calendar.rank_after(first)
                row.variance_days = gap if row.end_date >= row.baseline_end else -gap
        result.append(row)
    return result


def add_stage(
    db: Session, auth: AuthContext, project_id: uuid.UUID, body: StageIn
) -> ProjectDetailOut:
    project = get_visible(db, auth, project_id, lock=True)
    _require(auth, project, "tasks.create")
    count = (
        db.scalar(select(func.count()).select_from(Stage).where(Stage.project_id == project.id))
        or 0
    )
    if count >= 50:
        raise conflict("too_many_stages", "50 étapes au maximum.")
    stage = _insert_stage(db, project, body.name, body.position or count + 1)
    if body.duplicate_of:
        origin = _stage(db, project, body.duplicate_of)
        stage.work_kind = origin.work_kind
        stage.description = origin.description
        rows = list(
            db.scalars(
                select(Task).where(Task.stage_id == origin.id, Task.archive_reason.is_(None))
            )
        )
        if (
            len(rows)
            + (
                db.scalar(
                    select(func.count()).select_from(Task).where(Task.project_id == project.id)
                )
                or 0
            )
            > 500
        ):
            raise conflict("too_many_tasks", "500 tâches au maximum par projet.")
        refs = {t.id: uuid.uuid4() for t in rows}
        for t in rows:
            db.add(
                Task(
                    id=refs[t.id],
                    project_id=project.id,
                    stage_id=stage.id,
                    parent_id=refs.get(t.parent_id) if t.parent_id else None,
                    name=t.name,
                    description=t.description,
                    position=t.position,
                    priority=t.priority,
                    work_kind=t.work_kind,
                    duration_days=t.duration_days,
                    planned_workers=t.planned_workers,
                    quote_line_id=t.quote_line_id,
                    target_quantity=t.target_quantity,
                    initial_quantity=t.target_quantity,
                    initial_unit=t.unit,
                    unit=t.unit,
                )
            )
        db.flush()
        for link in db.scalars(
            select(TaskDependency).where(
                TaskDependency.task_id.in_(refs.keys()),
                TaskDependency.depends_on_id.in_(refs.keys()),
            )
        ):
            db.add(
                TaskDependency(task_id=refs[link.task_id], depends_on_id=refs[link.depends_on_id])
            )
        recompute(db, project)
    db.commit()
    return detail(db, auth, project.id)


def _insert_stage(db: Session, project: Project, name: str, position: int) -> Stage:
    count = (
        db.scalar(select(func.count()).select_from(Stage).where(Stage.project_id == project.id))
        or 0
    )
    position = min(position, count + 1)
    db.execute(
        update(Stage)
        .where(Stage.project_id == project.id, Stage.position >= position)
        .values(position=Stage.position + 1)
    )
    stage = Stage(project_id=project.id, name=name, position=position)
    db.add(stage)
    db.flush()
    return stage


def _stage(db: Session, project: Project, stage_id: uuid.UUID) -> Stage:
    stage = db.get(Stage, stage_id)
    if stage is None or stage.project_id != project.id:
        raise bad_request("invalid_stage", "Étape introuvable dans ce projet.", "stage_id")
    return stage


def update_stage(
    db: Session, auth: AuthContext, project_id: uuid.UUID, stage_id: uuid.UUID, body: StageIn
) -> ProjectDetailOut:
    project = get_visible(db, auth, project_id, lock=True)
    _require(auth, project, "tasks.create")
    stage = _stage(db, project, stage_id)
    stage.name = body.name
    if body.position and body.position != stage.position:
        stages = list(
            db.scalars(select(Stage).where(Stage.project_id == project.id).order_by(Stage.position))
        )
        stages.remove(stage)
        stages.insert(min(body.position, len(stages) + 1) - 1, stage)
        for index, s in enumerate(stages, start=1):
            s.position = -index  # positions temporaires négatives : évite tout conflit transitoire
        db.flush()
        for s in stages:
            s.position = -s.position
    db.commit()
    return detail(db, auth, project.id)


def delete_stage(
    db: Session, auth: AuthContext, project_id: uuid.UUID, stage_id: uuid.UUID
) -> ProjectDetailOut:
    project = get_visible(db, auth, project_id, lock=True)
    _require(auth, project, "tasks.create")
    stage = _stage(db, project, stage_id)
    ids = list(db.scalars(select(Task.id).where(Task.stage_id == stage.id)))
    if _has_history(db, ids):
        raise conflict("stage_started", "Cette étape contient des tâches commencées.")
    _check_deletion(db, ids)
    position = stage.position
    db.delete(stage)
    db.flush()
    db.execute(
        update(Stage)
        .where(Stage.project_id == project.id, Stage.position > position)
        .values(position=Stage.position - 1)
    )
    recompute(db, project)
    db.commit()
    return detail(db, auth, project.id)


def _has_history(db: Session, task_ids: list[uuid.UUID]) -> bool:
    """RG16 : une saisie d'avancement ne disparaît jamais, même si la tâche est revenue à 0 %."""
    return bool(
        db.scalar(select(ProgressUpdate.id).where(ProgressUpdate.task_id.in_(task_ids)).limit(1))
    )


def _check_deletion(db: Session, ids: list[uuid.UUID]) -> None:
    if ids and (
        db.scalar(
            select(TaskDependency.task_id)
            .where(or_(TaskDependency.task_id.in_(ids), TaskDependency.depends_on_id.in_(ids)))
            .limit(1)
        )
        or db.scalar(select(Material.id).where(Material.task_id.in_(ids)).limit(1))
        or db.scalar(select(LaborAssignment.id).where(LaborAssignment.task_id.in_(ids)).limit(1))
        or db.scalar(select(TaskPhoto.id).where(TaskPhoto.task_id.in_(ids)).limit(1))
        or db.scalar(
            select(Task.id)
            .where(Task.id.in_(ids), or_(Task.progress > 0, Task.archive_reason.is_not(None)))
            .limit(1)
        )
    ):
        raise conflict(
            "task_linked",
            "Réaffectez les liens et ressources ou archivez pour conserver les preuves.",
        )


def _levels(db: Session, task: Task) -> list[list[uuid.UUID]]:
    """Identifiants du sous-arbre de la tâche, niveau par niveau (elle-même en premier)."""
    levels = [[task.id]]
    while below := list(db.scalars(select(Task.id).where(Task.parent_id.in_(levels[-1])))):
        levels.append(below)
    return levels


def _depth(db: Session, task: Task) -> int:
    depth = 1
    current = task
    while current.parent_id is not None:
        parent = db.get(Task, current.parent_id)
        if parent is None:
            break
        current = parent
        depth += 1
    return depth


def _validate_parent(
    db: Session, project: Project, stage: Stage, parent_id: uuid.UUID | None, task: Task | None
) -> Task | None:
    if parent_id is None:
        return None
    parent = db.get(Task, parent_id)
    if parent is None or parent.project_id != project.id:
        raise bad_request(
            "invalid_parent", "Tâche parente introuvable dans ce projet.", "parent_id"
        )
    if parent.archive_reason:
        raise conflict("task_archived", "La tâche parente est archivée.")
    if parent.stage_id != stage.id:
        raise bad_request(
            "invalid_parent",
            "Une sous-tâche appartient à l'étape de sa tâche parente.",
            "parent_id",
        )
    if task is not None:
        cursor: Task | None = parent
        while cursor is not None:
            if cursor.id == task.id:
                raise bad_request(
                    "invalid_parent",
                    "Une tâche ne peut pas être sa propre sous-tâche.",
                    "parent_id",
                )
            cursor = db.get(Task, cursor.parent_id) if cursor.parent_id else None
    if _depth(db, parent) + (len(_levels(db, task)) if task else 1) > MAX_DEPTH:
        raise bad_request(
            "too_deep", f"{MAX_DEPTH} niveaux de sous-tâches au maximum.", "parent_id"
        )
    if (task is None or task.parent_id != parent.id) and _has_history(db, [parent.id]):
        # L'avancement d'une tâche découpée est recalculé : la saisie déjà faite serait perdue.
        raise conflict(
            "task_started",
            "Cette tâche a déjà un avancement saisi : elle ne peut plus être découpée.",
            "parent_id",
        )
    return parent


def _check_line(db: Session, project: Project, body: TaskIn) -> None:
    if body.quote_line_id and not db.scalar(
        select(QuoteLine.id).where(
            QuoteLine.id == body.quote_line_id, QuoteLine.quote_id == project.quote_id
        )
    ):
        raise bad_request("invalid_line", "Prestation absente du devis accepté.", "quote_line_id")


def _order_task(db: Session, task: Task, position: int) -> None:
    siblings = list(
        db.scalars(
            select(Task)
            .where(
                Task.stage_id == task.stage_id, Task.parent_id == task.parent_id, Task.id != task.id
            )
            .order_by(Task.position, Task.id)
        )
    )
    siblings.insert(position - 1, task)
    for index, sibling in enumerate(siblings, 1):
        sibling.position = index


def _scope_change(
    db: Session, project: Project, task: Task, auth: AuthContext, action: str
) -> None:
    audit.record(
        db,
        "project.scope_changed",
        actor_id=auth.user.id,
        target_type="project",
        target_id=project.id,
        details={
            "action": action,
            "task_id": task.id,
            "name": task.name,
            "stage_id": task.stage_id,
            "parent_id": task.parent_id,
            "work_kind": task.work_kind,
            "archive_reason": task.archive_reason,
            "duration": str(task.duration_days) if task.duration_days is not None else None,
        },
    )


def _working_dates(start: date, duration: Decimal) -> TaskDatesOut:
    if not date(2000, 1, 1) <= start <= date(2100, 12, 31):
        raise bad_request("invalid_date", "Début attendu entre 2000 et 2100.", "start_date")
    first, last = cpm.WorkCalendar(start).span(Decimal(0), duration)
    return TaskDatesOut(start_date=first, end_date=last)


def preview_task_dates(
    db: Session, auth: AuthContext, project_id: uuid.UUID, body: TaskDatesIn
) -> TaskDatesOut:
    project = get_visible(db, auth, project_id)
    _require(auth, project, "projects.read_assigned")
    return _working_dates(body.start_date, body.duration_days)


def _resolve_dates(body: TaskIn, task: Task | None = None) -> TaskIn:
    """Conserve les fins explicites des autres clients et les plannings non modifiés."""
    fields = body.model_fields_set
    if not fields.intersection({"start_date", "duration_days", "end_date"}):
        return body
    start, duration = body.start_date, body.duration_days
    if task is not None:
        if "start_date" not in fields:
            start = task.start_date
        if "duration_days" not in fields:
            duration = task.duration_days
        if "end_date" not in fields and (start, duration) == (task.start_date, task.duration_days):
            return body
    if "end_date" in fields and body.end_date is not None:
        if not 2000 <= body.end_date.year <= 2100:
            raise bad_request("invalid_date", "Fin attendue entre 2000 et 2100.", "end_date")
        if start is not None:
            if body.end_date < start:
                raise bad_request("invalid_dates", "La fin précède le début.", "end_date")
            # Une plage manuelle peut inclure de la marge, mais doit contenir le travail.
            if duration is not None and _working_dates(start, duration).end_date > body.end_date:
                raise bad_request(
                    "invalid_duration",
                    "La durée dépasse les jours ouvrés disponibles entre ces dates.",
                    "duration_days",
                )
        return body
    if start is None or duration is None:
        return body.model_copy(update={"end_date": None})
    dates = _working_dates(start, duration)
    return body.model_copy(update={"start_date": dates.start_date, "end_date": dates.end_date})


def add_task(
    db: Session, auth: AuthContext, project_id: uuid.UUID, body: TaskIn
) -> ProjectDetailOut:
    project = get_visible(db, auth, project_id, lock=True)
    _require(auth, project, "tasks.create")
    stage = _stage(db, project, body.stage_id)
    _validate_parent(db, project, stage, body.parent_id, None)
    count = (
        db.scalar(select(func.count()).select_from(Task).where(Task.project_id == project.id)) or 0
    )
    if count >= 500:
        raise conflict("too_many_tasks", "500 tâches au maximum par projet.")
    position = (
        db.scalar(
            select(func.max(Task.position)).where(
                Task.stage_id == stage.id, Task.parent_id == body.parent_id
            )
        )
        or 0
    ) + 1
    _check_line(db, project, body)
    manual = body.start_date is not None
    if not manual and project.start_date and (body.duration_days is not None or body.finish_by):
        body = body.model_copy(update={"start_date": project.start_date})
    body = _resolve_dates(forecast.revise_end(body, None))
    _check_start(project, body.start_date)
    task = Task(
        initial_quantity=body.target_quantity,
        initial_unit=body.unit,
        project_id=project.id,
        position=position,
        work_kind=body.work_kind or stage.work_kind,
        **body.model_dump(
            exclude={
                "position",
                "work_kind",
                "archive_reason",
                "depends_on",
                "remaining_days",
                "finish_by",
            }
        ),
    )
    db.add(task)
    db.flush()
    if body.position:
        _order_task(db, task, body.position)
    _align_dates(db, auth, project, task, manual=manual, links=body.depends_on)
    _scope_change(db, project, task, auth, "add")
    recompute(db, project)
    db.commit()
    return detail(db, auth, project.id)


def _archive_task(
    db: Session, auth: AuthContext, project: Project, task: Task, reason: str
) -> None:
    if not reason.strip() or db.scalar(select(Task.id).where(Task.parent_id == task.id).limit(1)):
        raise conflict(
            "invalid_archive", "Archivez seulement des tâches sans enfant, avec un motif."
        )
    if db.scalar(
        select(TaskDependency.task_id)
        .where(or_(TaskDependency.task_id == task.id, TaskDependency.depends_on_id == task.id))
        .limit(1)
    ):
        raise conflict("task_linked", "Réaffectez les dépendances avant l’archivage.")
    task.archive_reason = reason
    db.flush()
    _drop_dates(db, auth, project)


def _revise_quantity(task: Task, body: TaskIn) -> None:
    if (
        task.measured_quantity is not None
        and "target_quantity" in body.model_fields_set
        and (
            body.target_quantity is None
            or body.target_quantity < task.measured_quantity
            or task.unit != body.unit
        )
    ):
        raise conflict(
            "target_locked",
            "Conservez l’unité et une quantité au moins égale au relevé.",
            "target_quantity",
        )
    if task.initial_quantity is None and body.target_quantity is not None:
        task.initial_quantity = task.target_quantity or body.target_quantity
        task.initial_unit = task.unit or body.unit


def _started_ids(db: Session, tasks: list[Task]) -> set[uuid.UUID]:
    """Un retour à 0 % ne supprime pas le premier constat de travaux."""
    recorded = db.scalars(
        select(ProgressUpdate.task_id)
        .where(ProgressUpdate.task_id.in_([t.id for t in tasks]), ProgressUpdate.progress > 0)
        .distinct()
    )
    return {t.id for t in tasks if t.progress > 0}.union(recorded)


def _check_start(project: Project, start: date | None) -> None:
    if start and project.start_date and start < project.start_date:
        raise bad_request("invalid_dates", "Le début précède celui du projet.", "start_date")


def _check_calendar(
    db: Session, project: Project, task: Task, start: date | None, end: date | None
) -> None:
    if db.scalar(select(Task.id).where(Task.parent_id == task.id).limit(1)):
        raise conflict(
            "has_subtasks", "Les dates d'une tâche découpée viennent de ses sous-tâches."
        )
    if task.progress >= _HUNDRED or task.validated_at:
        raise conflict("task_finished", "Une tâche terminée ne se déplace plus.")
    if task.status == "bloquee":
        raise conflict("task_blocked", "Levez le blocage avant de modifier les dates.")
    if task.id in _started_ids(db, [task]):
        if task.start_date and start != task.start_date:
            raise conflict("task_started", "Cette tâche a déjà commencé. Modifiez sa fin prévue.")
        if end != task.end_date and (not end or end < clock.today()):
            raise bad_request("invalid_dates", "La fin prévue doit être aujourd’hui ou plus tard.")
    if start != task.start_date:
        _check_start(project, start)


def update_task(
    db: Session, auth: AuthContext, task_id: uuid.UUID, body: TaskIn
) -> ProjectDetailOut:
    task, project = _task(db, auth, task_id)
    _require(auth, project, "tasks.update")
    stage = _stage(db, project, body.stage_id)
    _validate_parent(db, project, stage, body.parent_id, task)
    if stage.id != task.stage_id:
        has_children = db.scalar(
            select(func.count()).select_from(Task).where(Task.parent_id == task.id)
        )
        if has_children:
            raise conflict("has_subtasks", "Déplacez d'abord les sous-tâches, ou supprimez-les.")
    _check_line(db, project, body)
    if task.archive_reason:
        raise conflict("task_archived", "Cette tâche est archivée.")
    before = revisions.snapshot(task)
    moved = False
    if body.archive_reason:
        _archive_task(db, auth, project, task, body.archive_reason)
    else:
        body = _resolve_dates(forecast.revise_end(body, task), task)
        dates = body.model_dump(
            include={"start_date", "end_date", "duration_days"}, exclude_unset=True
        )
        if any(value != getattr(task, key) for key, value in dates.items()):
            _check_calendar(
                db,
                project,
                task,
                dates.get("start_date", task.start_date),
                dates.get("end_date", task.end_date),
            )
        moved = task.stage_id != stage.id or task.parent_id != body.parent_id
        _revise_quantity(task, body)
        if (
            task.name != body.name
            or moved
            or (body.work_kind and task.work_kind != body.work_kind)
            or ("description" in body.model_fields_set and task.description != body.description)
        ):
            task.validated_at = None
        for key, value in body.model_dump(
            exclude_unset=True,
            exclude={"position", "archive_reason", "depends_on", "remaining_days", "finish_by"},
        ).items():
            if key != "work_kind" or value is not None:
                setattr(task, key, value)
        if moved or body.position:
            _order_task(db, task, body.position or 501)
    _scope_change(db, project, task, auth, "archive" if task.archive_reason else "update")
    db.flush()
    if body.parent_id is not None and _is_circular(db, project):
        db.rollback()
        raise conflict(
            "circular_dependency",
            "Ce déplacement créerait une dépendance circulaire.",
            "parent_id",
        )
    if not body.archive_reason and (
        moved
        or body.depends_on is not None
        or {"start_date", "duration_days", "end_date"} & body.model_fields_set
    ):
        _align_dates(
            db, auth, project, task, manual=body.start_date is not None, links=body.depends_on
        )
    revisions.record(
        db,
        auth,
        project,
        task.id,
        f"Tâche modifiée · {task.name}",
        before,
        revisions.snapshot(task),
    )
    recompute(db, project)
    db.commit()
    return detail(db, auth, project.id)


def delete_task(db: Session, auth: AuthContext, task_id: uuid.UUID) -> ProjectDetailOut:
    task, project = _task(db, auth, task_id)
    _require(auth, project, "tasks.create")
    ids = [i for level in _levels(db, task) for i in level]
    if _has_history(db, ids):
        raise conflict("task_started", "Une tâche commencée ne peut pas être supprimée.")
    _check_deletion(db, ids)
    _scope_change(db, project, task, auth, "delete")
    db.delete(task)
    db.flush()
    _drop_dates(db, auth, project)
    recompute(db, project)
    db.commit()
    return detail(db, auth, project.id)


def _dependencies(db: Session, project: Project) -> dict[uuid.UUID, list[uuid.UUID]]:
    deps: dict[uuid.UUID, list[uuid.UUID]] = defaultdict(list)
    for d in db.scalars(
        select(TaskDependency)
        .join(Task, Task.id == TaskDependency.task_id)
        .where(Task.project_id == project.id)
    ):
        deps[d.task_id].append(d.depends_on_id)
    return deps


def _is_circular(db: Session, project: Project) -> bool:
    parents = {
        row.id: row.parent_id
        for row in db.execute(select(Task.id, Task.parent_id).where(Task.project_id == project.id))
    }
    return cpm.has_cycle(parents, _dependencies(db, project))


def set_dependencies(
    db: Session, auth: AuthContext, task_id: uuid.UUID, body: DependenciesIn
) -> ProjectDetailOut:
    task, project = _task(db, auth, task_id)
    _require(auth, project, "tasks.update")
    _align_dates(db, auth, project, task, manual=False, links=body.depends_on)
    recompute(db, project)
    db.commit()
    return detail(db, auth, project.id)


def _validate_relatives(task: Task, tasks: dict[uuid.UUID, Task], wanted: set[uuid.UUID]) -> None:
    # Pas de dépendance entre une tâche et ses ancêtres ou descendants.
    for dep_id in wanted:
        cursor = tasks[dep_id]
        while cursor.parent_id is not None:
            if cursor.parent_id == task.id:
                raise bad_request(
                    "invalid_dependency",
                    "Une tâche ne peut pas dépendre de ses sous-tâches.",
                    "depends_on",
                )
            cursor = tasks[cursor.parent_id]
        cursor = task
        while cursor.parent_id is not None:
            if cursor.parent_id == dep_id:
                raise bad_request(
                    "invalid_dependency",
                    "Une sous-tâche ne peut pas dépendre de sa tâche parente.",
                    "depends_on",
                )
            cursor = tasks[cursor.parent_id]


def _replace_dependencies(
    db: Session, auth: AuthContext, project: Project, task: Task, ids: list[uuid.UUID]
) -> None:
    wanted = set(ids)
    if task.id in wanted:
        raise bad_request(
            "self_dependency", "Une tâche ne peut pas dépendre d'elle-même.", "depends_on"
        )
    tasks = {t.id: t for t in db.scalars(select(Task).where(Task.project_id == project.id))}
    if wanted - tasks.keys():
        raise bad_request(
            "invalid_dependency", "Les dépendances doivent appartenir au même projet.", "depends_on"
        )
    _validate_relatives(task, tasks, wanted)
    # RG13 : refuser toute dépendance circulaire, y compris à travers les regroupements.
    # Retirer des dépendances reste toujours possible.
    edges = _dependencies(db, project)
    previous = set(edges[task.id])
    added = wanted - previous
    if task.archive_reason or any(tasks[i].archive_reason for i in added):
        raise conflict("task_archived", "Une tâche archivée ne peut plus être liée.")
    if task.progress >= 100 and wanted != previous:
        raise conflict("task_finished", "Les dépendances des travaux terminés sont figées.")
    if added and task.id in _started_ids(db, [task]):
        actual = _actual_dates(db, list(tasks.values()))
        began = actual[task.id][0]
        for dep_id in added:
            ended = actual[dep_id][1]
            if tasks[dep_id].status != "terminee" or not ended or not began or ended > began:
                raise conflict(
                    "dependencies_pending",
                    "Seuls les préalables achevés au début réel peuvent être ajoutés.",
                )
    revisions.record(
        db,
        auth,
        project,
        task.id,
        f"Dépendances · {task.name}",
        {"Préalables": ", ".join(sorted(tasks[i].name for i in previous))},
        {"Préalables": ", ".join(sorted(tasks[i].name for i in wanted))},
    )
    edges[task.id] = list(wanted)
    if added and cpm.has_cycle({t.id: t.parent_id for t in tasks.values()}, edges):
        names = ", ".join(f"« {tasks[i].name} »" for i in added)
        raise conflict(
            "circular_dependency",
            f"Dépendance circulaire entre « {task.name} » et {names}.",
            "depends_on",
        )
    db.execute(delete(TaskDependency).where(TaskDependency.task_id == task.id))
    for dep_id in sorted(wanted):
        db.add(TaskDependency(task_id=task.id, depends_on_id=dep_id))
    db.flush()


def _align_dates(
    db: Session,
    auth: AuthContext,
    project: Project,
    task: Task,
    *,
    manual: bool,
    links: list[uuid.UUID] | None = None,
) -> None:
    db.flush()
    try:
        if links is not None:
            _replace_dependencies(db, auth, project, task, links)
        tasks = list(db.scalars(select(Task).where(Task.project_id == project.id)))
        before = {t.id: revisions.snapshot(t) for t in tasks}
        forecast.align(
            tasks,
            _dependencies(db, project),
            task,
            project.start_date,
            manual=manual,
            started=_started_ids(db, tasks),
        )
    except AppError:
        db.rollback()
        raise
    _fit_groups(tasks)
    for t in tasks:
        revisions.record(
            db,
            auth,
            project,
            t.id,
            f"Calendrier ajusté · {t.name}",
            before[t.id],
            revisions.snapshot(t),
        )
    _sync_end(db, auth, project, tasks)


def _day(value: date | None) -> str:
    return f"{value:%d/%m/%Y}" if value else "non renseignée"


def set_planned_end(db: Session, auth: AuthContext, project: Project, end: date | None) -> None:
    """Toute nouvelle fin prévisionnelle est journalisée et annoncée au client."""
    previous = project.planned_end_date
    if end == previous:
        return
    project.planned_end_date = end
    audit.record(
        db,
        "project.end_changed",
        actor_id=auth.user.id,
        target_type="project",
        target_id=project.id,
        details={"note": f"{_day(previous)} → {_day(end)}"},
    )
    if end is None or not project.client.is_active:
        return
    title, path = "Fin prévisionnelle modifiée", _PATH.format(id=project.id)
    sentence = f"La fin prévisionnelle du projet {project.reference} est désormais le {_day(end)}."
    # Une annonce encore non lue est mise à jour : une série d'ajustements n'en crée qu'une.
    unread = db.scalar(
        select(Notification)
        .where(
            Notification.user_id == project.client_id,
            Notification.title == title,
            Notification.path == path,
            Notification.read_at.is_(None),
        )
        .order_by(Notification.created_at.desc())
        .limit(1)
    )
    if unread:
        unread.body, unread.created_at = sentence, clock.utcnow()
    else:
        business.in_app(db, project.client, "project_updates", title, sentence, path)


def _sync_end(db: Session, auth: AuthContext, project: Project, tasks: list[Task]) -> None:
    """Un planning entièrement daté donne la fin ; incomplet, il ne peut que la repousser."""
    active = _active_leaves(tasks)
    last = max((t.end_date for t in active if t.end_date), default=None)
    if last and (
        not project.planned_end_date
        or last > project.planned_end_date
        or all(t.end_date for t in active)
    ):
        set_planned_end(db, auth, project, last)


def _drop_dates(db: Session, auth: AuthContext, project: Project) -> None:
    """Après un retrait, les regroupements et la fin prévue ne comptent plus la tâche."""
    tasks = list(db.scalars(select(Task).where(Task.project_id == project.id)))
    _fit_groups(tasks)
    _sync_end(db, auth, project, tasks)


def _pinned(started: set[uuid.UUID], t: Task) -> bool:
    return t.id in started or t.status == "bloquee"


def _activities(
    project: Project,
    tasks: list[Task],
    deps: dict[uuid.UUID, list[uuid.UUID]],
    started: set[uuid.UUID],
    calendar: cpm.WorkCalendar | None,
    *,
    running: bool,
) -> list[cpm.Activity[uuid.UUID]]:
    """Réseau commun au chemin critique et au recalcul : le réel est fixe, le reste vient après."""
    today = clock.today()
    horizon = (project.start_date or today) + timedelta(days=365 * 20)
    if today > horizon or any(
        t.end_date and t.end_date > horizon for t in tasks if _pinned(started, t)
    ):
        raise conflict("dates_out_of_range", "Le planning s'étend sur plus de 20 ans.")
    groups = {t.parent_id for t in tasks}
    known = {t.id for t in tasks}
    floor = Decimal(0)
    if running and calendar:
        floor = Decimal(calendar.rank_after(today - timedelta(days=1)))

    def activity(t: Task) -> cpm.Activity[uuid.UUID]:
        links = tuple(d for d in deps[t.id] if d in known)
        if t.id in groups:
            return cpm.Activity(t.id, parent=t.parent_id, depends_on=links)
        if calendar and _pinned(started, t):
            end = t.end_date or today
            end = min(end, today) if t.progress >= _HUNDRED else max(end, today)
            return cpm.Activity(t.id, Decimal(calendar.rank_after(end)), t.parent_id, pinned=True)
        return cpm.Activity(
            t.id, t.duration_days or Decimal(0), t.parent_id, links, not_before=floor
        )

    return [activity(t) for t in tasks]


def _active_tasks(db: Session, project: Project) -> list[Task]:
    """Tâches du périmètre, sans les archives ni les regroupements vidés par l'archivage."""
    tasks = list(
        db.scalars(
            select(Task).where(Task.project_id == project.id).order_by(Task.position, Task.id)
        )
    )
    by_id = {t.id: t for t in tasks}
    groups = {t.parent_id for t in tasks}
    kept: set[uuid.UUID] = set()
    for t in tasks:
        if t.id in groups or t.archive_reason:
            continue
        cursor: Task | None = t
        while cursor and cursor.id not in kept:
            kept.add(cursor.id)
            cursor = by_id[cursor.parent_id] if cursor.parent_id else None
    return [t for t in tasks if t.id in kept]


def critical_path(db: Session, auth: AuthContext, project_id: uuid.UUID) -> CriticalPathOut:
    """Chemin critique du travail restant, sans rien écrire dans le planning.

    Avant le démarrage, seules comptent les durées validées. Ensuite, les tâches commencées gardent
    leurs dates et rien d'inachevé n'est placé dans le passé.
    """
    project = get_visible(db, auth, project_id)
    rows = _active_tasks(db, project)
    tasks = {t.id: t for t in rows}
    groups = {t.parent_id for t in rows}
    calendar = cpm.WorkCalendar(project.start_date) if project.start_date else None
    started = _started_ids(db, rows)

    def pinned(t: Task) -> bool:
        return calendar is not None and _pinned(started, t)

    missing = [
        t.name for t in rows if t.id not in groups and not pinned(t) and t.duration_days is None
    ]
    if missing or not tasks:
        return CriticalPathOut(
            missing=missing, total_days=None, start_date=None, end_date=None, tasks=[]
        )
    running = project.actual_start_date is not None
    network = _activities(
        project, rows, _dependencies(db, project), started, calendar, running=running
    )
    try:
        total, slots = cpm.compute(network)
    except cpm.CycleError:  # données antérieures au contrôle des regroupements
        raise conflict(
            "circular_dependency", "Le planning contient une dépendance circulaire à corriger."
        ) from None
    out = []
    for task_id, slot in slots.items():
        t = tasks[task_id]
        duration = slot.early_finish - slot.early_start
        if calendar and pinned(t):
            # Le réseau ne connaît que la fin d'une tâche commencée : son début vient du planning.
            first = t.start_date or clock.today()
            before = Decimal(calendar.rank_after(first - timedelta(days=1)))
            duration = max(Decimal(0), slot.early_finish - before)
        early_start = slot.early_finish - duration
        start, end = calendar.span(early_start, slot.early_finish) if calendar else (None, None)
        out.append(
            CriticalTaskOut(
                id=task_id,
                name=t.name,
                duration_days=duration,
                early_start=early_start,
                early_finish=slot.early_finish,
                late_start=slot.late_finish - duration,
                late_finish=slot.late_finish,
                total_float=slot.total_float,
                free_float=slot.free_float,
                # Une tâche achevée ne peut plus retarder le chantier.
                critical=slot.critical and t.progress < _HUNDRED,
                start_date=start,
                end_date=end,
            )
        )
    return CriticalPathOut(
        missing=[],
        total_days=total,
        start_date=min((t.start_date for t in out if t.start_date), default=None),
        end_date=max((t.end_date for t in out if t.end_date), default=None),
        tasks=out,
    )


# --- Dates du planning ------------------------------------------------------------------


def schedule_task(
    db: Session, auth: AuthContext, task_id: uuid.UUID, body: ScheduleIn
) -> ProjectDetailOut:
    """Déplace ou redimensionne une tâche. Le début tombe toujours un jour ouvré."""
    task, project = _task(db, auth, task_id)
    _require(auth, project, "tasks.update")
    if task.archive_reason:
        raise conflict("task_archived", "Cette tâche est archivée.")
    before = revisions.snapshot(task)
    # Reculer depuis un lundi doit aboutir au vendredi, pas revenir au lundi.
    step = -1 if task.start_date and body.start_date < task.start_date else 1
    start = body.start_date
    while not cpm.is_working_day(start):
        start += timedelta(days=step)
    if body.end_date and body.end_date < start:
        raise bad_request("invalid_dates", "La fin précède le premier jour ouvré.", "end_date")
    end = task.end_date
    days = task.duration_days
    calendar = cpm.WorkCalendar(start)
    if body.end_date is not None:
        duration = max(1, calendar.rank_after(body.end_date))
        if duration > 1000:
            raise bad_request(
                "invalid_duration", "Une tâche dure 1 000 jours ouvrés au maximum.", "end_date"
            )
        days = Decimal(duration)
        end = calendar.day(duration - 1)
    elif task.duration_days is not None:
        end = calendar.span(Decimal(0), task.duration_days)[1]
    elif task.start_date and task.end_date:
        end = start + (task.end_date - task.start_date)
    _check_calendar(db, project, task, start, end)
    task.duration_days, task.end_date = days, end
    task.start_date = start
    _align_dates(db, auth, project, task, manual=True)
    revisions.record(
        db,
        auth,
        project,
        task.id,
        f"Calendrier modifié · {task.name}",
        before,
        revisions.snapshot(task),
    )
    recompute(db, project)
    db.commit()
    return detail(db, auth, project.id)


def recalculate(
    db: Session, auth: AuthContext, project_id: uuid.UUID, client: ClientInfo
) -> ProjectDetailOut:
    """Replace au plus tôt les tâches non commencées, selon durées et dépendances.

    Une tâche commencée garde ses dates. Pendant les travaux, rien n'est replacé dans le passé.
    """
    project = get_visible(db, auth, project_id, lock=True)
    _require(auth, project, "tasks.update")
    if project.start_date is None:
        raise bad_request(
            "start_date_required", "Indiquez d'abord la date de début des travaux.", "start_date"
        )
    tasks = _active_tasks(db, project)
    if not tasks:
        raise conflict("no_tasks", "Le planning ne contient aucune tâche.")
    groups = {t.parent_id for t in tasks if t.parent_id}

    started = _started_ids(db, tasks)

    def fixed(t: Task) -> bool:
        return _pinned(started, t)

    missing = [
        t.name for t in tasks if t.id not in groups and not fixed(t) and t.duration_days is None
    ]
    if missing:
        more = f" et {len(missing) - 5} autres" if len(missing) > 5 else ""
        raise conflict(
            "durations_missing", f"Durées à renseigner : {', '.join(missing[:5])}{more}."
        )
    calendar = cpm.WorkCalendar(project.start_date)
    deps = _dependencies(db, project)
    network = _activities(
        project, tasks, deps, started, calendar, running=project.status != "planifie"
    )
    try:
        _, slots = cpm.compute(network)
    except cpm.CycleError:
        raise conflict(
            "circular_dependency", "Le planning contient une dépendance circulaire à corriger."
        ) from None
    moved = 0
    by_id = {t.id: t for t in tasks}
    for task_id, slot in slots.items():
        task = by_id[task_id]
        if fixed(task):
            continue
        dates = calendar.span(slot.early_start, slot.early_finish)
        moved += dates != (task.start_date, task.end_date)
        before = revisions.snapshot(task)
        task.start_date, task.end_date = dates
        revisions.record(
            db, auth, project, task.id, f"Recalcul · {task.name}", before, revisions.snapshot(task)
        )
    _fit_groups(tasks)
    recompute(db, project)
    set_planned_end(
        db,
        auth,
        project,
        max((t.end_date for t in tasks if t.end_date), default=project.planned_end_date),
    )
    audit.record(
        db,
        "planning.recalculated",
        actor_id=auth.user.id,
        client=client,
        target_type="project",
        target_id=project.id,
        details={"moved": moved},
    )
    db.commit()
    return detail(db, auth, project.id)


def _fit_groups(tasks: list[Task]) -> None:
    """Dates d'une tâche découpée : du premier début à la dernière fin de ses sous-tâches."""
    children: dict[uuid.UUID | None, list[Task]] = defaultdict(list)
    for t in tasks:
        children[t.parent_id].append(t)

    def fit(task: Task) -> None:
        kids = children.get(task.id, [])
        if not kids:
            return
        for kid in kids:
            fit(kid)
        kids = [k for k in kids if not k.archive_reason]
        task.start_date = min((k.start_date for k in kids if k.start_date), default=None)
        task.end_date = max((k.end_date for k in kids if k.end_date), default=None)

    for root in children.get(None, []):
        fit(root)


# --- Suivi d'avancement (RG16) ----------------------------------------------------------


def _progress_value(task: Task, body: ProgressIn) -> Decimal:
    if task.status == "bloquee":
        raise conflict("task_blocked", "Levez le blocage avant de saisir l’avancement.")
    progress = body.progress
    if body.measured_quantity is not None:
        if task.measured_quantity is not None and body.measured_quantity < task.measured_quantity:
            raise conflict(
                "measurement_recorded",
                "Le cumul ne peut pas être inférieur au dernier relevé.",
                "measured_quantity",
            )
        if not task.target_quantity or not task.unit:
            raise bad_request(
                "target_required", "Indiquez la quantité cible et son unité.", "measured_quantity"
            )
        progress = min(_HUNDRED, _q(body.measured_quantity * 100 / task.target_quantity))
        if body.measured_quantity < task.target_quantity:
            progress = min(progress, Decimal("99.99"))
    if progress is None:
        raise bad_request("missing_progress", "Indiquez un avancement ou une quantité.")
    if body.validated and progress != 100:
        raise bad_request(
            "unfinished", "Seuls les travaux achevés peuvent être validés.", "validated"
        )
    return progress


def stage_delay(
    db: Session, auth: AuthContext, project_id: uuid.UUID, stage_id: uuid.UUID, body: StageDelayIn
) -> ProjectDetailOut:
    """Un signalement commun, sans modification des dates, des statuts ou des pourcentages."""
    project = get_visible(db, auth, project_id, lock=True)
    _require(auth, project, "tasks.update")
    _stage(db, project, stage_id)
    if project.status not in ("planifie", "en_cours"):
        raise conflict("project_locked", "Le projet doit être planifié ou en cours.")
    if body.available_on and (body.resolved or body.available_on < clock.today()):
        raise bad_request("invalid_resume", "Vérifiez la date de reprise.", "available_on")
    tasks = list(
        db.scalars(select(Task).where(Task.stage_id == stage_id, Task.project_id == project_id))
    )
    parents = {t.parent_id for t in tasks}
    active = _active_delays(db, project_id)
    selected = [t for t in tasks if t.id in body.task_ids]
    if len(selected) != len(body.task_ids):
        raise not_found("Tâche introuvable dans cette étape.")
    for task in selected:
        if (
            task.id in parents
            or task.archive_reason
            or task.validated_at
            or task.progress >= 100
            or task.status in ("bloquee", "terminee")
            or task.duration_days == 0
            or (task.id in active) != body.resolved
        ):
            raise conflict("delay_conflict", "Les travaux ont changé. Actualisez l’étape.")
    for task in selected:
        db.add(
            ProgressUpdate(
                task_id=task.id,
                author_id=auth.user.id,
                previous_progress=task.progress,
                progress=task.progress,
                previous_status=task.status,
                status=task.status,
                delay=not body.resolved,
                observation=body.reason,
                available_on=body.available_on,
                created_at=clock.utcnow(),
            )
        )
    db.commit()
    return detail(db, auth, project_id)


def _delay_change(db: Session, task: Task, body: ProgressIn, progress: Decimal) -> bool | None:
    delay = body.delay
    if delay is not None or progress == 100:
        active = bool(
            db.scalar(
                select(ProgressUpdate.delay)
                .where(ProgressUpdate.task_id == task.id, ProgressUpdate.delay.is_not(None))
                .order_by(ProgressUpdate.created_at.desc(), ProgressUpdate.id.desc())
                .limit(1)
            )
        )
        if delay is not None and (delay == active or (delay and progress == 100)):
            raise conflict("delay_conflict", "Vérifiez l’état du retard et actualisez la tâche.")
        if active and progress == 100:
            delay = False
    return delay


def _observed_on(db: Session, project: Project, task: Task, day: date | None) -> date:
    """Un constat peut être saisi après coup, sans précéder les travaux ni le dernier relevé."""
    today = clock.today()
    if day is None or day == today:
        return today
    if day > today:
        raise bad_request(
            "future_observation", "La date du constat ne peut pas être future.", "observed_on"
        )
    last = db.scalar(
        select(func.max(ProgressUpdate.observed_on)).where(ProgressUpdate.task_id == task.id)
    )
    first = max((d for d in (project.actual_start_date, last) if d), default=None)
    if first and day < first:
        raise bad_request(
            "observation_too_old",
            f"Le constat ne peut pas précéder le {_day(first)} (début ou dernier relevé).",
            "observed_on",
        )
    return day


def record_progress(
    db: Session, auth: AuthContext, task_id: uuid.UUID, body: ProgressIn, notifier: Notifier
) -> ProjectDetailOut:
    task, project = _task(db, auth, task_id)
    _require(auth, project, "tasks.update")
    if project.status != "en_cours":
        raise conflict(
            "project_not_running", "L'avancement se saisit pendant les travaux (projet en cours)."
        )
    if db.scalar(select(func.count()).select_from(Task).where(Task.parent_id == task.id)):
        raise conflict(
            "has_subtasks",
            "L'avancement d'une tâche découpée se calcule à partir de ses sous-tâches.",
        )
    if task.archive_reason:
        raise conflict("task_archived", "La tâche est archivée.")
    progress = _progress_value(task, body)
    observed_on = _observed_on(db, project, task, body.observed_on)
    delay = _delay_change(db, task, body, progress)
    if progress > 0:
        # Les dépendances d'une tâche parente s'imposent aussi à ses sous-tâches.
        lineage = [task.id]
        cursor = task
        while cursor.parent_id is not None:
            parent = db.get(Task, cursor.parent_id)
            if parent is None:
                break
            lineage.append(parent.id)
            cursor = parent
        pending = db.scalars(
            select(Task.name)
            .join(TaskDependency, TaskDependency.depends_on_id == Task.id)
            .where(TaskDependency.task_id.in_(lineage), Task.status != "terminee")
            .distinct()
        ).all()
        if pending:
            raise conflict(
                "dependencies_pending", f"Tâches préalables non terminées : {', '.join(pending)}."
            )
    if (
        progress == task.progress
        and not body.observation
        and body.measured_quantity is None
        and not (body.validated and not task.validated_at)
    ):
        raise bad_request("no_change", "L'avancement est inchangé.", "progress")
    if body.measured_quantity is not None:
        task.measured_quantity = body.measured_quantity
    if progress != task.progress or body.measured_quantity is not None:
        task.validated_at = None
    if body.validated:
        task.validated_at = clock.utcnow()
    status = _status_for(progress, "a_faire")
    db.add(
        ProgressUpdate(
            task_id=task.id,
            previous_status=task.status,
            status=status,
            author_id=auth.user.id,
            previous_progress=task.progress,
            progress=progress,
            measured_quantity=body.measured_quantity,
            validated=body.validated,
            verified=body.verified,
            source=body.source,
            observed_on=observed_on,
            delay=delay,
            observation=body.observation,
            created_at=clock.utcnow(),
        )
    )
    previous_project = project.progress
    task.progress = progress
    task.status = status
    db.flush()
    recompute(db, project)
    # Notification aux paliers de 25 % de l'avancement global.
    if int(previous_project // 25) != int(project.progress // 25):
        business.notify(
            db,
            notifier,
            project.client,
            "project_updates",
            "Avancement de votre projet",
            f"Le projet {project.reference} est avancé à {project.progress:.0f} %.",
            _PATH.format(id=project.id),
        )
    db.commit()
    return detail(db, auth, project.id)


def set_blocked(
    db: Session, auth: AuthContext, task_id: uuid.UUID, body: BlockIn
) -> ProjectDetailOut:
    """Signale ou lève un blocage ; l'avancement ne change pas et l'historique garde le motif."""
    task, project = _task(db, auth, task_id)
    _require(auth, project, "tasks.update")
    if project.status != "en_cours":
        raise conflict("project_not_running", "Un blocage se signale pendant les travaux.")
    if db.scalar(select(func.count()).select_from(Task).where(Task.parent_id == task.id)):
        raise conflict("has_subtasks", "Signalez le blocage sur la sous-tâche concernée.")
    if task.progress >= _HUNDRED:
        raise conflict("task_finished", "Cette tâche est terminée.")
    if body.blocked == (task.status == "bloquee"):
        raise bad_request("no_change", "Le statut de la tâche est inchangé.", "blocked")
    if task.archive_reason:
        raise conflict("task_archived", "La tâche est archivée.")
    if body.blocked and not body.reason:
        raise bad_request("reason_required", "Indiquez le motif du blocage.", "reason")
    status = "bloquee" if body.blocked else _status_for(task.progress, "a_faire")
    db.add(
        ProgressUpdate(
            task_id=task.id,
            previous_status=task.status,
            status=status,
            author_id=auth.user.id,
            previous_progress=task.progress,
            progress=task.progress,
            observation=body.reason,
            created_at=clock.utcnow(),
        )
    )
    task.status = status
    db.commit()
    return detail(db, auth, project.id)


def history(db: Session, auth: AuthContext, task_id: uuid.UUID) -> list[ProgressUpdateOut]:
    task = db.get(Task, task_id)
    if task is None:
        raise not_found("Tâche introuvable.")
    project = get_visible(db, auth, task.project_id)
    internal = project.engineer_id == auth.user.id or auth.can("projects.read_all")
    rows = db.execute(
        select(ProgressUpdate, User)
        .outerjoin(User, User.id == ProgressUpdate.author_id)
        .where(ProgressUpdate.task_id == task.id)
        .order_by(ProgressUpdate.created_at.desc(), ProgressUpdate.id)
    ).all()
    return [
        ProgressUpdateOut(
            id=u.id,
            observed_on=u.observed_on,
            previous_progress=u.previous_progress,
            progress=u.progress,
            previous_status=u.previous_status,
            status=u.status,
            measured_quantity=u.measured_quantity,
            validated=u.validated,
            verified=u.verified,
            source=u.source if internal else None,
            delay=u.delay,
            available_on=u.available_on,
            observation=u.observation,
            author_name=a.full_name if a else None,
            created_at=u.created_at,
        )
        for u, a in rows
    ]


# --- Photos -----------------------------------------------------------------------------


def add_photo(
    db: Session, auth: AuthContext, task_id: uuid.UUID, data: bytes, caption: str | None
) -> PhotoOut:
    task, project = _task(db, auth, task_id)
    _require(auth, project, "tasks.update")
    if (
        db.scalar(select(func.count()).select_from(TaskPhoto).where(TaskPhoto.task_id == task.id))
        or 0
    ) >= 30:
        raise conflict("too_many_photos", "30 photos au maximum par tâche.")
    key = photos.store(data)
    photo = TaskPhoto(
        task_id=task.id,
        file_key=key,
        caption=caption,
        uploaded_by_id=auth.user.id,
        created_at=clock.utcnow(),
    )
    db.add(photo)
    db.commit()
    return PhotoOut.model_validate(photo)


def list_photos(db: Session, auth: AuthContext, project_id: uuid.UUID) -> list[PhotoOut]:
    project = get_visible(db, auth, project_id)
    rows = db.scalars(
        select(TaskPhoto)
        .join(Task, Task.id == TaskPhoto.task_id)
        .where(Task.project_id == project.id)
        .order_by(TaskPhoto.created_at.desc())
    )
    return [PhotoOut.model_validate(p) for p in rows]


def photo_file(db: Session, auth: AuthContext, project_id: uuid.UUID, photo_id: uuid.UUID) -> Path:
    project = get_visible(db, auth, project_id)
    photo = db.get(TaskPhoto, photo_id)
    task = db.get(Task, photo.task_id) if photo else None
    if photo is None or task is None or task.project_id != project.id:
        raise not_found("Photo introuvable.")
    path = photos.path_for(photo.file_key)
    if path is None:
        raise not_found("Photo introuvable.")
    return path


def delete_photo(
    db: Session, auth: AuthContext, project_id: uuid.UUID, photo_id: uuid.UUID
) -> None:
    project = get_visible(db, auth, project_id, lock=True)
    _require(auth, project, "tasks.update")
    photo = db.get(TaskPhoto, photo_id)
    task = db.get(Task, photo.task_id) if photo else None
    if photo is None or task is None or task.project_id != project.id:
        raise not_found("Photo introuvable.")
    if _has_history(db, [task.id]):
        raise conflict("photo_recorded", "Cette photo fait partie de l’historique des travaux.")
    key = photo.file_key
    db.delete(photo)
    db.commit()
    photos.delete(key)


# --- Matériaux (RG14) -------------------------------------------------------------------


def _check_material_task(db: Session, project: Project, task_id: uuid.UUID | None) -> None:
    if task_id is not None:
        task = db.get(Task, task_id)
        if task is None or task.project_id != project.id:
            raise bad_request("invalid_task", "Tâche introuvable dans ce projet.", "task_id")


def add_material(
    db: Session, auth: AuthContext, project_id: uuid.UUID, body: MaterialIn
) -> ProjectDetailOut:
    project = get_visible(db, auth, project_id, lock=True)
    _require(auth, project, "projects.manage_assigned")
    _check_material_task(db, project, body.task_id)
    material = Material(project_id=project.id, **body.model_dump())
    db.add(material)
    revisions.record(
        db,
        auth,
        project,
        body.task_id,
        f"Matériau ajouté · {body.name}",
        {},
        revisions.snapshot(material),
    )
    db.commit()
    return detail(db, auth, project.id)


def _material(db: Session, project: Project, material_id: uuid.UUID) -> Material:
    material = db.get(Material, material_id)
    if material is None or material.project_id != project.id:
        raise not_found("Matériau introuvable.")
    return material


def update_material(
    db: Session, auth: AuthContext, project_id: uuid.UUID, material_id: uuid.UUID, body: MaterialIn
) -> ProjectDetailOut:
    project = get_visible(db, auth, project_id, lock=True)
    _require(auth, project, "projects.manage_assigned")
    material = _material(db, project, material_id)
    _check_material_task(db, project, body.task_id)
    if material.used_quantity and (
        body.used_quantity < material.used_quantity
        or material.unit != body.unit
        or material.name != body.name
        or material.task_id != body.task_id
        or material.unit_price != body.unit_price
    ):
        raise conflict(
            "material_recorded",
            "La consommation et son prix sont conservés. Ajoutez une ligne pour un autre tarif.",
        )
    before = revisions.snapshot(material)
    for key, value in body.model_dump().items():
        setattr(material, key, value)
    revisions.record(
        db,
        auth,
        project,
        body.task_id,
        f"Matériau modifié · {body.name}",
        before,
        revisions.snapshot(material),
    )
    db.commit()
    return detail(db, auth, project.id)


def delete_material(
    db: Session, auth: AuthContext, project_id: uuid.UUID, material_id: uuid.UUID
) -> ProjectDetailOut:
    project = get_visible(db, auth, project_id, lock=True)
    _require(auth, project, "projects.manage_assigned")
    material = _material(db, project, material_id)
    if material.used_quantity > 0:
        raise conflict("material_used", "Un matériau déjà consommé ne peut pas être supprimé.")
    revisions.record(
        db,
        auth,
        project,
        material.task_id,
        f"Matériau retiré · {material.name}",
        revisions.snapshot(material),
        {},
    )
    db.delete(material)
    db.commit()
    return detail(db, auth, project.id)


# --- Prédiction de planning (RG15) ------------------------------------------------------


def propose_planning(
    db: Session,
    auth: AuthContext,
    project_id: uuid.UUID,
    client: ClientInfo,
    ai_parameters: dict[str, Any] | None = None,
) -> ProjectDetailOut:
    project = get_visible(db, auth, project_id, lock=True)
    _require(auth, project, "tasks.create")
    req = db.get(ConstructionRequest, project.request_id)
    if req is None:  # pragma: no cover — invariant : clé étrangère obligatoire
        raise RuntimeError("Projet sans demande d'origine.")
    c = estimation.to_characteristics(req)
    method, version, est = estimation.compute(
        db,
        req,
        ai_parameters
        if ai_parameters is not None
        else estimation.simulation_parameters(db, req.simulation_id),
    )
    proposal = planning.propose(
        c, est.duration_months, est.resources, estimation.reference_values(db)
    )
    db.execute(
        update(Prediction)
        .where(Prediction.project_id == project.id, Prediction.status == "proposee")
        .values(status="rejetee", review_note="Remplacée par une nouvelle proposition.")
    )
    db.add(
        Prediction(
            kind="planning",
            project_id=project.id,
            method=method,
            model_version=version,
            cost=est.cost,
            duration_months=est.duration_months,
            resources=proposal,
            status="proposee",
        )
    )
    audit.record(
        db,
        "prediction.proposed",
        actor_id=auth.user.id,
        client=client,
        target_type="project",
        target_id=project.id,
    )
    db.commit()
    return detail(db, auth, project.id)


def review_prediction(
    db: Session,
    auth: AuthContext,
    project_id: uuid.UUID,
    prediction_id: uuid.UUID,
    body: PredictionReviewIn,
    client: ClientInfo,
) -> ProjectDetailOut:
    project = get_visible(db, auth, project_id, lock=True)
    _require(auth, project, "predictions.validate")
    prediction = db.get(Prediction, prediction_id)
    if prediction is None or prediction.project_id != project.id:
        raise not_found("Prédiction introuvable.")
    if prediction.status != "proposee":
        raise conflict("already_reviewed", "Cette prédiction a déjà été examinée.")
    prediction.reviewed_by_id = auth.user.id
    prediction.reviewed_at = clock.utcnow()
    prediction.review_note = body.note
    if body.decision == "rejeter":
        prediction.status = "rejetee"
    else:
        if body.apply:
            if project.start_date is None:
                raise bad_request(
                    "start_date_required",
                    "Indiquez d'abord la date de début du projet.",
                    "start_date",
                )
            if db.scalar(
                select(func.count()).select_from(Task).where(Task.project_id == project.id)
            ):
                raise conflict(
                    "planning_exists",
                    "Le projet a déjà des tâches : validez sans appliquer, ou supprimez-les.",
                )
            _apply(db, auth, project, prediction)
            db.flush()
            recompute(db, project)
        prediction.status = "validee"
    audit.record(
        db,
        f"prediction.{body.decision}",
        actor_id=auth.user.id,
        client=client,
        target_type="project",
        target_id=project.id,
        details={"applied": body.decision == "valider" and body.apply},
    )
    db.commit()
    return detail(db, auth, project.id)


def _apply(db: Session, auth: AuthContext, project: Project, prediction: Prediction) -> None:
    if project.start_date is None:  # pragma: no cover — vérifié par l'appelant
        raise RuntimeError("Projet sans date de démarrage.")
    project.workforce_capacity = prediction.resources.get("workers")
    scheduled = planning.schedule(prediction.resources, project.start_date)
    created: dict[int, Task] = {}
    pending_deps: list[tuple[Task, list[int]]] = []
    # Les codes techniques regroupent des travaux, pas des étapes supplémentaires.
    from app.ai.relational import STAGES

    groups = dict(zip(STAGES, (0, 1, 1, 1, 2, 2, 2, 3, 3, 4, 4, 4, 4, 4), strict=True))
    mapped = {STAGES[code]: DEFAULT_STAGES[group] for code, group in groups.items()}
    mapped.update(
        {
            "Installation et terrassement": "Fondations",
            "Charpente et couverture": "Gros œuvre",
            "Toiture-terrasse": "Gros œuvre",
        }
    )
    stages = list(
        db.scalars(select(Stage).where(Stage.project_id == project.id).order_by(Stage.position))
    )
    by_name = {st.name: st for st in stages}
    positions: dict[uuid.UUID, int] = defaultdict(int)
    for stage_data in scheduled:
        name = mapped.get(stage_data["name"], stage_data["name"])
        stage = by_name.get(name)
        if stage is None:
            stage = Stage(project_id=project.id, name=name, position=len(stages) + 1)
            db.add(stage)
            db.flush()
            stages.append(stage)
            by_name[name] = stage
        for t in stage_data["tasks"]:
            positions[stage.id] += 1
            position = positions[stage.id]
            task = Task(
                project_id=project.id,
                stage_id=stage.id,
                name=t["name"],
                position=position,
                start_date=t["start_date"],
                end_date=t["end_date"],
                duration_days=t["duration_days"],
                planned_workers=t["workers"],
            )
            db.add(task)
            created[t["index"]] = task
            pending_deps.append((task, t["depends_on"]))
    db.flush()
    for task, deps in pending_deps:
        for index in deps:
            db.add(TaskDependency(task_id=task.id, depends_on_id=created[index].id))
    for m in prediction.resources.get("materials", []):
        db.add(
            Material(
                project_id=project.id,
                name=m["name"],
                unit=m["unit"],
                planned_quantity=Decimal(m["quantity"]),
                unit_price=Decimal(m["unit_price"]),
                note="Quantité estimée par le module de prédiction, validée par l'ingénieur.",
            )
        )
    ends = [t.end_date for t in created.values() if t.end_date]
    end = max(ends) if ends else project.planned_end_date
    if end is None:
        end = project.start_date + timedelta(days=int(prediction.resources["total_days"]))
    set_planned_end(db, auth, project, end)


def save_labor(
    db: Session, auth: AuthContext, task_id: uuid.UUID, body: LaborIn
) -> ProjectDetailOut:
    task, project = _task(db, auth, task_id)
    _require(auth, project, "tasks.update")
    if task.archive_reason:
        raise conflict("task_archived", "La tâche est archivée.")
    row = db.get(LaborAssignment, body.id) if body.id else LaborAssignment(task_id=task.id)
    if row is None or row.task_id != task.id:
        raise not_found("Affectation introuvable.")
    before = revisions.snapshot(row) if body.id else {}
    if (row.receipt and row.receipt != body.receipt) or (
        (row.actual or row.receipt)
        and (
            row.worker != body.worker
            or row.unit != body.unit
            or body.rate != row.rate
            or (body.actual or 0) < (row.actual or 0)
        )
    ):
        raise conflict(
            "labor_recorded",
            "Conservez l’ouvrier, le tarif, l’unité, le justificatif et le temps déjà constaté.",
        )
    for assignment, other in db.execute(
        select(LaborAssignment, Task)
        .join(Task)
        .where(Task.project_id == project.id, Task.archive_reason.is_(None))
    ):
        if assignment.id == body.id:
            continue
        if body.receipt and assignment.receipt == body.receipt:
            raise conflict("receipt_used", "Ce justificatif est déjà associé à une dépense.")
        if assignment.worker.casefold() != body.worker.casefold():
            continue
        if task.id == other.id or (
            task.start_date
            and task.end_date
            and other.start_date
            and other.end_date
            and task.start_date <= other.end_date
            and task.end_date >= other.start_date
        ):
            raise conflict(
                "labor_conflict", f"Cet ouvrier est déjà affecté à « {other.name} » sur ce créneau."
            )
    for key, value in body.model_dump(exclude={"id"}).items():
        setattr(row, key, value)
    db.add(row)
    db.flush()
    revisions.record(
        db,
        auth,
        project,
        task.id,
        f"Affectation · {task.name} · {row.worker}",
        before,
        revisions.snapshot(row),
    )
    audit.record(
        db,
        "project.labor_updated",
        actor_id=auth.user.id,
        target_type="project",
        target_id=project.id,
        details={
            "assignment": row.id,
            "task_id": task.id,
            "actual": str(row.actual),
            "rate": str(row.rate),
            "unit": row.unit,
        },
    )
    db.commit()
    return detail(db, auth, project.id)


def delete_labor(
    db: Session, auth: AuthContext, task_id: uuid.UUID, assignment_id: uuid.UUID
) -> ProjectDetailOut:
    task, project = _task(db, auth, task_id)
    _require(auth, project, "tasks.update")
    row = db.get(LaborAssignment, assignment_id)
    if row is None or row.task_id != task_id:
        raise not_found("Affectation introuvable.")
    if task.archive_reason or row.actual or row.receipt:
        raise conflict(
            "labor_recorded",
            "Une affectation archivée, réalisée ou justifiée ne peut être supprimée.",
        )
    revisions.record(
        db,
        auth,
        project,
        task.id,
        f"Affectation retirée · {task.name}",
        revisions.snapshot(row),
        {},
    )
    db.delete(row)
    db.commit()
    return detail(db, auth, project.id)


def observations(db: Session, auth: AuthContext, project_id: uuid.UUID) -> list[dict[str, Any]]:
    """Un seul groupe stable par chantier, exclusivement des relevés terrain vérifiés."""
    project = get_visible(db, auth, project_id)
    _require(auth, project, "projects.manage_assigned", editable=False)
    return [
        {
            "project_id": project.id,
            "task_id": task.id,
            "observed_at": entry.created_at,
            "quantity": float(entry.measured_quantity),
            "unit": task.unit,
            "source": entry.source,
            "partition": "evaluation" if project.id.int % 5 == 0 else "training",
        }
        for entry, task in db.execute(
            select(ProgressUpdate, Task)
            .join(Task)
            .where(
                Task.project_id == project.id,
                Task.work_kind == "work",
                ProgressUpdate.verified.is_(True),
                ProgressUpdate.source.is_not(None),
                ProgressUpdate.measured_quantity.is_not(None),
            )
            .order_by(ProgressUpdate.created_at)
        )
        if entry.measured_quantity is not None
    ]
