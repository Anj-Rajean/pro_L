"""Simulation et validation transactionnelle des scénarios de planning."""

from datetime import datetime
from typing import Any
from uuid import UUID

from pydantic import field_validator
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.audit import service as audit
from app.auth.deps import AuthContext
from app.core import clock
from app.core.errors import conflict, not_found
from app.core.request_meta import ClientInfo
from app.core.schemas import OutputModel
from app.optimization import scheduling as rcpsp
from app.projects import service
from app.projects.models import PlanningScenario, Task
from app.projects.schemas import ProjectDetailOut, StageOut, TaskOut


class InitialPlan(OutputModel):
    tasks: list[TaskOut]
    stages: list[StageOut]


class ScenarioOut(OutputModel):
    id: UUID
    created_at: datetime
    author_id: UUID | None
    applied_at: datetime | None
    applied_by_id: UUID | None
    snapshot: InitialPlan
    parameters: rcpsp.Options
    result: rcpsp.Result

    @field_validator("parameters", mode="before")
    @classmethod
    def historical_parameters(cls, value: dict[str, Any]) -> dict[str, Any]:
        # Les anciennes simulations restent lisibles sans exposer de noms d’ouvriers.
        return {k: v for k, v in value.items() if k not in ("skills", "absences")}


def snapshot(db: Session, view: ProjectDetailOut) -> dict[str, Any]:
    state = view.model_dump(
        mode="json",
        include={
            "status",
            "start_date",
            "planned_end_date",
            "baseline_end_date",
            "contract_end_date",
            "workforce_capacity",
            "materials",
            "tasks",
            "stages",
            "labor",
            "materials_planned_cost",
        },
    )
    last = db.scalar(
        select(PlanningScenario.id)
        .where(PlanningScenario.project_id == view.id, PlanningScenario.applied_at.is_not(None))
        .order_by(PlanningScenario.applied_at.desc())
        .limit(1)
    )
    state["last_applied"] = str(last) if last else None
    state["day"] = clock.today().isoformat()
    for key in ("tasks", "labor", "materials"):
        state[key].sort(key=lambda row: row["id"])
    for task in state["tasks"]:
        task["depends_on"].sort()
        # Les anciens instantanés ne contiennent pas cette clé en l’absence de retard.
        if task.get("active_delay") is None:
            task.pop("active_delay", None)
    return state


def history(db: Session, auth: AuthContext, project_id: UUID) -> list[ScenarioOut]:
    project = service.get_visible(db, auth, project_id)
    service._require(auth, project, "tasks.update", editable=False)
    rows = db.scalars(
        select(PlanningScenario)
        .where(PlanningScenario.project_id == project_id)
        .order_by(PlanningScenario.created_at.desc())
    )
    return [ScenarioOut.model_validate(s) for s in rows]


def simulate(db: Session, auth: AuthContext, project_id: UUID, body: rcpsp.Options) -> ScenarioOut:
    project = service.get_visible(db, auth, project_id)
    service._require(auth, project, "tasks.update")
    view = service.detail(db, auth, project_id)
    state = snapshot(db, view)
    body.capacity = body.capacity or view.workforce_capacity
    result = rcpsp.solve(view, body, clock.today())
    scenario = PlanningScenario(
        project_id=project_id,
        author_id=auth.user.id,
        snapshot=state,
        parameters=body.model_dump(mode="json"),
        result=result.model_dump(mode="json"),
    )
    db.add(scenario)
    db.commit()
    return ScenarioOut.model_validate(scenario)


def apply(
    db: Session, auth: AuthContext, project_id: UUID, scenario_id: UUID, client: ClientInfo
) -> ProjectDetailOut:
    project = service.get_visible(db, auth, project_id, lock=True)
    service._require(auth, project, "tasks.update")
    scenario = db.scalar(
        select(PlanningScenario)
        .where(PlanningScenario.id == scenario_id, PlanningScenario.project_id == project_id)
        .with_for_update()
    )
    if scenario is None:
        raise not_found("Scénario introuvable.")
    if scenario.applied_at:
        raise conflict("scenario_applied", "Ce scénario est déjà appliqué.")
    view = service.detail(db, auth, project_id)
    if snapshot(db, view) != scenario.snapshot:
        raise conflict("scenario_stale", "Le chantier ou la date a changé. Relancez la simulation.")
    result = rcpsp.Result.model_validate(scenario.result)
    options = rcpsp.Options.model_validate(scenario.parameters)
    tasks = {t.id: t for t in db.scalars(select(Task).where(Task.project_id == project_id))}
    original = {t.id: t for t in view.tasks}
    for change in result.changes:
        task = tasks[change.id]
        if not task.archive_reason and not rcpsp.frozen(original[task.id], options):
            task.start_date, task.end_date = change.proposed_start, change.proposed_end
    project.baseline_end_date = (
        project.baseline_end_date or project.planned_end_date or result.before.finish
    )
    service.recompute(db, project)
    project.workforce_capacity = options.capacity
    service.set_planned_end(db, auth, project, result.after.finish)
    scenario.applied_at = clock.utcnow()
    scenario.applied_by_id = auth.user.id
    audit.record(
        db,
        "planning.optimized",
        actor_id=auth.user.id,
        client=client,
        target_type="project",
        target_id=project.id,
        details={"scenario_id": str(scenario.id)},
    )
    db.commit()
    return service.detail(db, auth, project_id)
