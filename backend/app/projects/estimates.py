"""Estimations ML04–ML06 conservées dans le projet, appliquées sur validation explicite."""

from __future__ import annotations

import hashlib
import uuid
from datetime import datetime
from decimal import ROUND_HALF_UP, Decimal
from functools import lru_cache
from pathlib import Path
from typing import Annotated, Any, Literal

from pydantic import Field, model_validator
from sqlalchemy import CheckConstraint, ForeignKey, String, select
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.orm import Mapped, Session, mapped_column

from app.ai import costs, predictor, v03
from app.ai.schemas import StageAiIn, StageAiOut, TaskAiIn, TaskAiOut
from app.audit import service as audit
from app.auth.deps import AuthContext
from app.construction.models import ConstructionRequest
from app.core import clock
from app.core.errors import AppError, bad_request, conflict, forbidden, not_found
from app.core.request_meta import ClientInfo
from app.core.schemas import InputModel, OutputModel
from app.db.base import Base, Timestamps, UUIDPrimaryKey
from app.estimation.service import reference_values
from app.projects import cpm, service
from app.projects.models import Material, ProgressUpdate, Project, Stage, Task
from app.projects.schemas import ProjectDetailOut


class ProjectEstimate(UUIDPrimaryKey, Timestamps, Base):
    __tablename__ = "estimations_projet"
    __table_args__ = (
        CheckConstraint("type IN ('task', 'stage')", name="kind_valid"),
        CheckConstraint("statut IN ('proposed', 'applied')", name="status_valid"),
    )
    project_id: Mapped[uuid.UUID] = mapped_column(
        "id_projet", ForeignKey("projets.id", ondelete="CASCADE"), index=True
    )
    task_id: Mapped[uuid.UUID | None] = mapped_column(
        "id_tache", ForeignKey("taches.id", ondelete="SET NULL")
    )
    stage_id: Mapped[uuid.UUID | None] = mapped_column(
        "id_etape", ForeignKey("etapes_projet.id", ondelete="SET NULL")
    )
    kind: Mapped[str] = mapped_column("type", String(5))
    target_name: Mapped[str] = mapped_column("nom_cible", String(160))
    parameters: Mapped[dict[str, Any]] = mapped_column("parametres", JSONB)
    result: Mapped[dict[str, Any]] = mapped_column("resultat", JSONB)
    context: Mapped[dict[str, Any]] = mapped_column("contexte", JSONB)
    model_version: Mapped[str] = mapped_column("version_modele", String(255))
    status: Mapped[str] = mapped_column("statut", String(8), default="proposed")
    author_id: Mapped[uuid.UUID | None] = mapped_column(
        "id_auteur", ForeignKey("utilisateurs.id", ondelete="SET NULL")
    )
    applied_by_id: Mapped[uuid.UUID | None] = mapped_column(
        "id_applicateur", ForeignKey("utilisateurs.id", ondelete="SET NULL")
    )
    applied_at: Mapped[datetime | None] = mapped_column("date_application")
    retained: Mapped[dict[str, Any] | None] = mapped_column("valeurs_retenues", JSONB)

    @property
    def comparison(self) -> dict[str, Any] | None:
        return self.context.get("comparison")


class TaskEstimateIn(InputModel):
    kind: Literal["task"]
    target_id: uuid.UUID
    parameters: TaskAiIn


class StageEstimateIn(InputModel):
    kind: Literal["stage"]
    target_id: uuid.UUID
    parameters: StageAiIn


EstimateIn = Annotated[TaskEstimateIn | StageEstimateIn, Field(discriminator="kind")]


class EstimateOut(OutputModel):
    id: uuid.UUID
    kind: str
    task_id: uuid.UUID | None
    stage_id: uuid.UUID | None
    target_name: str
    parameters: dict[str, Any]
    result: dict[str, Any]
    model_version: str
    status: str
    created_at: datetime
    applied_at: datetime | None
    retained: dict[str, Any] | None
    comparison: dict[str, Any] | None


class RetainedMaterial(InputModel):
    code: str = Field(max_length=60)
    quantity: Decimal = Field(ge=0, le=Decimal("1e11"), decimal_places=3)


class ApplyEstimateIn(InputModel):
    duration_days: Decimal | None = Field(default=None, gt=0, le=1000, decimal_places=2)
    planned_workers: int | None = Field(default=None, ge=1, le=500)
    materials: list[RetainedMaterial] = Field(default_factory=list, max_length=100)

    @model_validator(mode="after")
    def _chosen(self) -> ApplyEstimateIn:
        if self.duration_days is None and self.planned_workers is None and not self.materials:
            raise ValueError("Choisissez au moins une prévision à appliquer.")
        if len({m.code for m in self.materials}) != len(self.materials):
            raise ValueError("Matériau sélectionné plusieurs fois.")
        return self


def _read(db: Session, auth: AuthContext, project_id: uuid.UUID, *, lock: bool = False) -> Project:
    project = service.get_visible(db, auth, project_id, lock=lock)
    if project.engineer_id != auth.user.id and not auth.can("projects.read_all"):
        raise forbidden(
            "engineer_required", "Estimations de travail réservées à l’ingénieur responsable."
        )
    return project


def list_estimates(db: Session, auth: AuthContext, project_id: uuid.UUID) -> list[EstimateOut]:
    _read(db, auth, project_id)
    return [
        EstimateOut.model_validate(e)
        for e in db.scalars(
            select(ProjectEstimate)
            .where(ProjectEstimate.project_id == project_id)
            .order_by(ProjectEstimate.created_at.desc())
            .limit(100)
        )
    ]


def _snapshot(db: Session, project: Project, task: Task) -> dict[str, Any]:
    # Relu en base : sinon une même durée s'écrit « 3 » ou « 3.00 » et l'estimation paraît périmée.
    db.refresh(task)
    materials = list(
        db.scalars(
            select(Material)
            .where(Material.task_id == task.id)
            .order_by(Material.id)
            .execution_options(populate_existing=True)
        )
    )
    dependencies = service._dependencies(db, project)
    return {
        "project_start": str(project.start_date),
        "task": {
            k: str(getattr(task, k))
            for k in (
                "name",
                "stage_id",
                "parent_id",
                "start_date",
                "end_date",
                "duration_days",
                "planned_workers",
                "progress",
                "status",
                "updated_at",
            )
        },
        "dependencies": sorted(str(v) for v in dependencies.get(task.id, [])),
        "materials": [
            {
                k: str(getattr(m, k))
                for k in (
                    "id",
                    "name",
                    "unit",
                    "planned_quantity",
                    "used_quantity",
                    "unit_price",
                    "updated_at",
                )
            }
            for m in materials
        ],
        "children": sorted(
            str(i) for i in db.scalars(select(Task.id).where(Task.parent_id == task.id))
        ),
    }


def _stage_snapshot(db: Session, stage: Stage, predicted: float) -> dict[str, Any]:
    tasks = list(db.scalars(select(Task).where(Task.stage_id == stage.id)))
    parents = {t.parent_id for t in tasks if t.parent_id}
    leaves = [t for t in tasks if t.id not in parents and not t.archive_reason]
    if not leaves or any(t.start_date is None or t.end_date is None for t in leaves):
        return {}
    start = min(t.start_date for t in leaves if t.start_date)
    end = max(t.end_date for t in leaves if t.end_date)
    if (end - start).days > 365 * 20:
        return {}
    days = cpm.working_days(start, end)
    return {
        "comparison": {
            "start_date": str(start),
            "end_date": str(end),
            "working_days": days,
            "difference_days": round(predicted - days, 2),
        }
    }


@lru_cache(maxsize=16)
def _fingerprint(path: str, size: int, modified: int) -> str:
    with Path(path).open("rb") as stream:
        return hashlib.file_digest(stream, "sha256").hexdigest()[:16]


def _versions(codes: list[str], engine: str) -> str:
    versions = []
    for code in codes:
        path = v03.path(code) if engine == "v03" else predictor.model_path(code)
        if path.is_file():
            st = path.stat()
            versions.append(f"{code}:{_fingerprint(str(path), st.st_size, st.st_mtime_ns)}")
        else:
            versions.append(code)
    if not versions:
        return "calcul"
    return ("V03:" if engine == "v03" else "") + ";".join(versions)


def create_estimate(
    db: Session,
    auth: AuthContext,
    project_id: uuid.UUID,
    body: TaskEstimateIn | StageEstimateIn,
    client: ClientInfo,
) -> EstimateOut:
    project = _read(db, auth, project_id, lock=True)
    service._require(auth, project, "tasks.create")
    target = db.get(Task, body.target_id) if body.kind == "task" else db.get(Stage, body.target_id)
    if target is None or target.project_id != project.id:
        raise not_found("Tâche ou étape introuvable dans ce projet.")
    if isinstance(target, Task) and target.archive_reason:
        raise conflict("task_archived", "Cette tâche est archivée.")
    try:
        if isinstance(body, TaskEstimateIn):
            # Prix de la région du dossier, quelle que soit la saisie.
            request = db.get(ConstructionRequest, project.request_id)
            body.parameters.region = (request.region if request else None) or body.parameters.region
            predicted = predictor.predict_task(body.parameters)
            cost = costs.task_cost(predicted, body.parameters, reference_values(db))
            result = TaskAiOut.model_validate({**predicted, "cost": cost}).model_dump(mode="json")
            # Avec un rendement saisi, ML05 ne sert pas : l'historique ne doit pas le citer.
            codes = [] if body.parameters.daily_output else ["ML05"]
            codes += ["ML06"] if result["materials"] is not None else []
        else:
            result = StageAiOut.model_validate(predictor.predict_stage(body.parameters)).model_dump(
                mode="json"
            )
            codes = ["ML04"]
    except predictor.ModelUnavailableError as exc:
        raise AppError(
            503,
            "model_unavailable",
            "Le modèle est indisponible. Aucune prévision n’a été modifiée.",
        ) from exc
    estimate = ProjectEstimate(
        project_id=project.id,
        kind=body.kind,
        target_name=target.name,
        task_id=target.id if isinstance(target, Task) else None,
        stage_id=target.stage_id if isinstance(target, Task) else target.id,
        parameters=body.parameters.model_dump(mode="json"),
        result=result,
        context=_snapshot(db, project, target)
        if isinstance(target, Task)
        else _stage_snapshot(db, target, float(result["duration_days"])),
        model_version=_versions(codes, body.parameters.engine),
        author_id=auth.user.id,
    )
    db.add(estimate)
    audit.record(
        db,
        "project.estimate_created",
        actor_id=auth.user.id,
        client=client,
        target_type="project",
        target_id=project.id,
        details={"note": f"Estimation : {target.name}"},
    )
    db.commit()
    db.refresh(estimate)
    return EstimateOut.model_validate(estimate)


def apply_estimate(  # noqa: PLR0912 - validation atomique des choix de l’ingénieur
    db: Session,
    auth: AuthContext,
    project_id: uuid.UUID,
    estimate_id: uuid.UUID,
    body: ApplyEstimateIn,
    client: ClientInfo,
) -> ProjectDetailOut:
    project = _read(db, auth, project_id, lock=True)
    service._require(auth, project, "tasks.update")
    if not auth.can("predictions.validate"):
        raise forbidden("permission_denied", "La validation des prédictions est requise.")
    estimate = db.scalar(
        select(ProjectEstimate)
        .where(ProjectEstimate.id == estimate_id, ProjectEstimate.project_id == project.id)
        .with_for_update()
    )
    if estimate is None:
        raise not_found("Estimation introuvable.")
    if estimate.kind != "task" or estimate.task_id is None:
        raise conflict(
            "comparison_only",
            "La durée d’étape est une comparaison ; aucune tâche n’est répartie automatiquement.",
        )
    if estimate.status != "proposed":
        raise conflict("already_applied", "Cette estimation a déjà été appliquée.")
    task = db.get(Task, estimate.task_id)
    if task is None:
        raise not_found("La tâche n’existe plus.")
    if task.archive_reason:
        raise conflict("task_archived", "Cette tâche est archivée.")
    if (
        task.progress > 0
        or task.status in ("en_cours", "terminee")
        or db.scalar(
            select(ProgressUpdate.id)
            .where(ProgressUpdate.task_id == task.id, ProgressUpdate.progress > 0)
            .limit(1)
        )
    ):
        raise conflict(
            "task_started", "Les prévisions d’une tâche commencée ne sont pas remplacées."
        )
    if db.scalar(select(Task.id).where(Task.parent_id == task.id).limit(1)):
        raise conflict("has_subtasks", "Estimez les sous-tâches séparément.")
    if _snapshot(db, project, task) != estimate.context:
        raise conflict(
            "estimate_stale",
            "Le dossier a changé. Générez une nouvelle estimation avant de l’appliquer.",
        )
    proposed = {m["code"]: m for m in estimate.result.get("materials") or []}
    current = list(db.scalars(select(Material).where(Material.task_id == task.id)))
    updates: list[tuple[RetainedMaterial, dict[str, Any], Material | None]] = []
    for selected in body.materials:
        model = proposed.get(selected.code)
        if model is None:
            raise bad_request("unknown_material", "Ce matériau ne figure pas dans l’estimation.")
        matches = [
            m
            for m in current
            if m.name.strip().casefold() == str(model["label"]).strip().casefold()
            and m.unit == model["unit"]
        ]
        if len(matches) > 1:
            raise conflict(
                "ambiguous_material",
                "Plusieurs lignes correspondent. Regroupez les matériaux avant l’application.",
            )
        updates.append((selected, model, matches[0] if matches else None))
    if body.duration_days is not None:
        task.duration_days = body.duration_days.quantize(Decimal("0.01"), rounding=ROUND_HALF_UP)
    if body.planned_workers is not None:
        task.planned_workers = body.planned_workers
    for selected, model, existing in updates:
        if existing is not None:
            existing.planned_quantity = selected.quantity
        else:
            db.add(
                Material(
                    project_id=project.id,
                    task_id=task.id,
                    name=model["label"],
                    unit=model["unit"],
                    planned_quantity=selected.quantity,
                    used_quantity=Decimal(0),
                    unit_price=Decimal(0),
                    note="Prévision IA validée ; prix à renseigner.",
                )
            )
    service.recompute(db, project)
    estimate.status = "applied"
    estimate.applied_by_id = auth.user.id
    estimate.applied_at = clock.utcnow()
    estimate.retained = body.model_dump(mode="json")
    audit.record(
        db,
        "project.estimate_applied",
        actor_id=auth.user.id,
        client=client,
        target_type="project",
        target_id=project.id,
        details={
            "note": f"Prévisions validées : {task.name}. "
            "Dates conservées ; recalcul du planning disponible."
        },
    )
    db.commit()
    return service.detail(db, auth, project.id)
