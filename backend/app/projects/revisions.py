"""Révisions de planning et de ressources réservées à l’équipe interne."""

from __future__ import annotations

import uuid
from decimal import Decimal

from sqlalchemy.orm import Session

from app.audit import service as audit
from app.auth.deps import AuthContext
from app.projects.models import LaborAssignment, Material, Project, Task

TASK_FIELDS = {
    "name": "Nom",
    "description": "Description",
    "responsible_name": "Responsable",
    "start_date": "Début prévu",
    "end_date": "Fin prévue",
    "duration_days": "Durée (j)",
    "target_quantity": "Quantité prévue",
    "unit": "Unité",
    "planned_workers": "Effectif",
    "priority": "Priorité",
}
MATERIAL_FIELDS = {
    "name": "Matériau",
    "unit": "Unité",
    "planned_quantity": "Prévu",
    "used_quantity": "Consommé",
    "unit_price": "Prix (Ar)",
    "note": "Note",
    "task_id": "Tâche",
}
LABOR_FIELDS = {
    "worker": "Ouvrier",
    "qualification": "Qualification",
    "planned": "Prévu",
    "actual": "Réalisé",
    "unit": "Unité",
    "rate": "Tarif (Ar)",
    "receipt": "Justificatif",
}
type Snapshot = dict[str, str | None]


def snapshot(row: Task | Material | LaborAssignment) -> Snapshot:
    fields = (
        TASK_FIELDS
        if isinstance(row, Task)
        else MATERIAL_FIELDS
        if isinstance(row, Material)
        else LABOR_FIELDS
    )
    result: Snapshot = {}
    for key, label in fields.items():
        value = getattr(row, key)
        if isinstance(value, Decimal):
            value = format(value.normalize(), "f")
        result[label] = str(value) if value is not None else None
    return result


def record(
    db: Session,
    auth: AuthContext,
    project: Project,
    task_id: uuid.UUID | None,
    title: str,
    before: Snapshot,
    after: Snapshot,
) -> None:
    changes = [
        f"{key} · {before.get(key) or '—'} → {after.get(key) or '—'}"
        for key in dict.fromkeys([*before, *after])
        if before.get(key) != after.get(key)
    ]
    if changes:
        audit.record(
            db,
            "project.forecast_changed",
            actor_id=auth.user.id,
            target_type="project",
            target_id=project.id,
            details={
                "task_id": task_id,
                "title": title,
                "before": before,
                "after": after,
                "changes": " · ".join(changes),
            },
        )
