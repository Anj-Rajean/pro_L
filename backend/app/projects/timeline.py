"""Historique d'un projet : uniquement des événements que le client peut connaître."""

from __future__ import annotations

import uuid
from datetime import date

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.audit.models import AuditLog
from app.auth.deps import AuthContext
from app.core import clock
from app.estimation.models import Prediction
from app.projects.models import ProgressUpdate, Task, TaskPhoto
from app.projects.schemas import ProjectEventOut
from app.projects.service import get_visible
from app.users.models import User

_TRANSITIONS = {
    "project.estimate_applied": "Prévisions IA appliquées",
    "project.cancelled": "Projet annulé",
    "project.dates_updated": "Dates du projet modifiées",
    "project.end_changed": "Fin prévisionnelle modifiée",
    "project.contract_end_changed": "Échéance contractuelle modifiée",
    "planning.recalculated": "Planning recalculé",
    "planning.optimized": "Planning optimisé appliqué",
    "project.demarrer": "Travaux démarrés",
    "project.suspendre": "Travaux suspendus",
    "project.reprendre": "Travaux repris",
    "project.terminer": "Travaux achevés",
    "project.rouvrir": "Travaux rouverts",
}


def _progress_title(entry: ProgressUpdate, task: Task) -> str:
    if entry.delay is not None:
        return f"{'Retard signalé' if entry.delay else 'Retard résolu'} · {task.name}"
    if entry.progress >= 100 > entry.previous_progress:
        return f"Tâche terminée : {task.name}"
    if entry.status == "bloquee" and entry.previous_status != "bloquee":
        return f"Tâche bloquée : {task.name}"
    if entry.previous_status == "bloquee" and entry.status != "bloquee":
        return f"Tâche débloquée : {task.name}"
    if entry.progress > 0 and entry.previous_progress == 0:
        return f"Tâche commencée : {task.name}"
    return f"Avancement actualisé : {task.name}"


def project_history(db: Session, auth: AuthContext, project_id: uuid.UUID) -> list[ProjectEventOut]:
    project = get_visible(db, auth, project_id)
    events = [
        ProjectEventOut(
            id="creation",
            kind="projet",
            title="Devis accepté, projet créé",
            detail=None,
            author_name=project.client.full_name,
            created_at=project.created_at,
        )
    ]
    internal = project.engineer_id == auth.user.id or auth.can("projects.read_all")
    actions = [*_TRANSITIONS]
    if internal:
        actions.append("project.forecast_changed")
    for log, user in db.execute(
        select(AuditLog, User)
        .outerjoin(User, User.id == AuditLog.actor_id)
        .where(
            AuditLog.target_type == "project",
            AuditLog.target_id == project.id,
            AuditLog.action.in_(actions),
        )
    ):
        revision = log.action == "project.forecast_changed"
        events.append(
            ProjectEventOut(
                id=str(log.id),
                task_id=log.details.get("task_id") if revision else None,
                kind="planning" if revision else "projet",
                title=log.details["title"] if revision else _TRANSITIONS[log.action],
                detail=log.details.get("changes" if revision else "note"),
                author_name=user.full_name if user else None,
                created_at=log.created_at,
            )
        )
    for prediction, user in db.execute(
        select(Prediction, User)
        .outerjoin(User, User.id == Prediction.reviewed_by_id)
        .where(Prediction.project_id == project.id, Prediction.status == "validee")
    ):
        events.append(
            ProjectEventOut(
                id=str(prediction.id),
                kind="planning",
                title="Planning validé par l'ingénieur",
                detail=None,
                author_name=user.full_name if user else None,
                created_at=prediction.reviewed_at or prediction.updated_at,
            )
        )
    for entry, task, user in db.execute(
        select(ProgressUpdate, Task, User)
        .join(Task, Task.id == ProgressUpdate.task_id)
        .outerjoin(User, User.id == ProgressUpdate.author_id)
        .where(Task.project_id == project.id)
        .order_by(ProgressUpdate.created_at.desc())
    ):
        change = (
            f"{float(entry.previous_progress):g} % → {float(entry.progress):g} %".replace(".", ",")
            if entry.previous_progress != entry.progress
            else None
        )
        events.append(
            ProjectEventOut(
                id=str(entry.id),
                kind="avancement",
                task_id=task.id,
                incident=entry.delay is not None
                or "bloquee" in (entry.previous_status, entry.status),
                title=_progress_title(entry, task),
                detail=" · ".join(
                    t
                    for t in (
                        change,
                        f"Constat du {entry.observed_on:%d/%m/%Y}"
                        if entry.observed_on != entry.created_at.astimezone(clock.MADAGASCAR).date()
                        else None,
                        entry.observation,
                        f"Reprise possible le {entry.available_on:%d/%m/%Y}"
                        if entry.available_on
                        else None,
                    )
                    if t
                )
                or None,
                author_name=user.full_name if user else None,
                created_at=entry.created_at,
            )
        )
    # Une ligne par tâche et par jour : un envoi de dix photos n'occupe pas tout l'historique.
    batches: dict[tuple[uuid.UUID, date], tuple[TaskPhoto, Task, User | None, int]] = {}
    pictures: dict[tuple[uuid.UUID, date], list[uuid.UUID]] = {}
    for photo, task, uploader in db.execute(
        select(TaskPhoto, Task, User)
        .join(Task, Task.id == TaskPhoto.task_id)
        .outerjoin(User, User.id == TaskPhoto.uploaded_by_id)
        .where(Task.project_id == project.id)
        .order_by(TaskPhoto.created_at)
    ):
        key = (task.id, photo.created_at.astimezone(clock.MADAGASCAR).date())
        pictures.setdefault(key, []).append(photo.id)
        count = batches[key][3] if key in batches else 0
        batches[key] = (photo, task, uploader, count + 1)
    for key, (photo, task, sender, count) in batches.items():
        events.append(
            ProjectEventOut(
                id=str(photo.id),
                kind="photo",
                task_id=task.id,
                photo_ids=pictures[key],
                title="Photographie ajoutée" if count == 1 else f"{count} photographies ajoutées",
                detail=task.name,
                author_name=sender.full_name if sender else None,
                created_at=photo.created_at,
            )
        )
    if project.reception_validated_at:
        events.append(
            ProjectEventOut(
                id="reception",
                kind="reception",
                title="Réception validée",
                detail=project.reception_note,
                author_name=project.client.full_name,
                created_at=project.reception_validated_at,
            )
        )
    if project.closed_at:
        events.append(
            ProjectEventOut(
                id="cloture",
                kind="reception",
                title="Projet clôturé",
                detail=None,
                author_name=project.engineer.full_name,
                created_at=project.closed_at,
            )
        )
    return sorted(events, key=lambda e: e.created_at, reverse=True)
