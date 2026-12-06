"""Tâches et étapes déduites des métrés, planifiées par CPM ; matériaux par tâche."""

from __future__ import annotations

import math

import pandas as pd

from features.reference import CONSUMPTION, FORMWORK_M2_PER_M3, HOURS_PER_DAY, RATES
from planning_cpm import Activity, schedule

# Enchaînement type d'une maison (Fin-Début). Le décalage de 3 jours avant le carrelage reprend
# le « FS+3 » (séchage de l'enduit) du classeur israélien de référence.
SEQUENCE: list[tuple[str, list[tuple[str, int]]]] = [
    ("E02-T02", []),
    ("E02-T03", [("E02-T02", 0)]),
    ("E02-T01", [("E02-T03", 0)]),
    ("E03-T06", [("E02-T01", 0)]),
    ("E03-T05", [("E03-T06", 0)]),
    ("E03-T03", [("E03-T05", 0)]),
    ("E03-T04", [("E03-T03", 0)]),
    ("E03-T12", [("E03-T04", 0)]),
    ("E04-T10", [("E03-T04", 0)]),
    ("E04-T11", [("E03-T04", 0)]),
    ("E04-T09", [("E04-T10", 0), ("E04-T11", 0)]),
    ("E05-T07", [("E04-T09", 3)]),
    ("E05-T08", [("E05-T07", 0)]),
]
_PREDS = dict(SEQUENCE)
_RATES = RATES.set_index("rate_id")
_FORMWORK_RATE = "APSR-E0226"
_SLAB_RATE = "APSR-E0207"


def _effective_predecessors(aid: str, present: set[str]) -> list[tuple[str, int]]:
    """Prédécesseurs présents ; une activité absente transmet les siens (en gardant le plus grand décalage)."""
    found: dict[str, int] = {}
    stack = list(_PREDS[aid])
    while stack:
        pred, lag = stack.pop()
        if pred in present:
            found[pred] = max(found.get(pred, lag), lag)
        else:
            # Le décalage appartient à l'activité absente (ex. séchage d'un enduit inexistant) : il ne se transmet pas.
            stack.extend(_PREDS[pred])
    return sorted(found.items())


def _lines(mapped_items: pd.DataFrame) -> pd.DataFrame:
    lines = mapped_items[mapped_items.task_code.notna()].copy()
    slabs = lines[lines.rate_id == _SLAB_RATE].groupby("project_id", as_index=False).quantity.sum()
    if len(slabs):
        formwork = slabs.assign(
            task_code="T06", stage_code="E03", rate_id=_FORMWORK_RATE, material_type="coffrage bois",
            quantity=slabs.quantity * FORMWORK_M2_PER_M3, unit="sqm", provenance="derive",
        )
        lines = pd.concat([lines, formwork], ignore_index=True)
    if "provenance" not in lines:
        lines["provenance"] = "public"
    lines["provenance"] = lines.provenance.fillna("public")
    lines["labour_days"] = lines.quantity * lines.rate_id.map(_RATES.labour_days_per_unit)
    lines["crew"] = lines.rate_id.map(_RATES.crew)
    lines["activity_id"] = lines.stage_code + "-" + lines.task_code
    return lines


def derive_tasks(mapped_items: pd.DataFrame, projects: pd.DataFrame) -> pd.DataFrame:
    """Une ligne par (projet, activité), avec dates CPM. `projects` sert à garder l'ordre et les projets sans tâche."""
    lines = _lines(mapped_items)
    rows = []
    for pid in projects.project_id:
        mine = lines[lines.project_id == pid]
        if mine.empty:
            continue
        grouped = mine.groupby("activity_id")
        acts = []
        present = set(grouped.groups)
        info = {}
        for aid in [a for a, _ in SEQUENCE if a in present]:
            g = grouped.get_group(aid)
            labour_hours = float(g.labour_days.sum()) * HOURS_PER_DAY
            crew = int(g.crew.max())
            duration_hours = labour_hours / crew
            days = max(1, math.ceil(duration_hours / HOURS_PER_DAY - 1e-9))
            preds = _effective_predecessors(aid, present)
            acts.append(Activity(aid, days, preds))
            provenances = set(g.provenance)
            info[aid] = {
                "project_id": pid,
                "stage_code": aid[:3],
                "activity_id": aid,
                "task_code": aid[4:],
                "work_quantity": float(g.quantity.sum()),
                "work_unit": g.unit.iloc[0],
                "material_type": " + ".join(sorted(set(g.material_type))),
                "rate_ids": " + ".join(sorted(set(g.rate_id))),
                "labour_hours": round(labour_hours, 3),
                "workers": crew,
                "duration_hours": round(duration_hours, 3),
                "duration_days": days,
                "predecessor": ";".join(p for p, _ in preds),
                "relation": ";".join("FS" if lag == 0 else f"FS+{lag}" for _, lag in preds),
                "provenance": "derive",
                "source_provenance": " + ".join(sorted(provenances)),
                "_rate_quantities": g.groupby("rate_id").quantity.sum().to_dict(),
            }
        planned = schedule(acts).set_index("id")
        for aid, data in info.items():
            rows.append({**data, **planned.loc[aid].to_dict()})
    return pd.DataFrame(rows)


def derive_stages(tasks: pd.DataFrame) -> pd.DataFrame:
    """Une étape = l'enveloppe de ses tâches (E01 et E06 n'ont aucune tâche dans les sources)."""
    g = tasks.groupby(["project_id", "stage_code"])
    out = g.agg(es=("es", "min"), ef=("ef", "max"), labour_hours=("labour_hours", "sum"), tasks=("activity_id", "count")).reset_index()
    out["duration_days"] = out.ef - out.es
    out["provenance"] = "derive"
    return out


def task_materials(tasks: pd.DataFrame) -> pd.DataFrame:
    """Quantités de matériaux par activité : quantité de chaque coefficient × sa consommation unitaire."""
    rows = []
    for _, t in tasks.iterrows():
        for rate_id, qty in t["_rate_quantities"].items():
            for c in CONSUMPTION[CONSUMPTION.rate_id == rate_id].itertuples():
                rows.append({"project_id": t.project_id, "activity_id": t.activity_id, "material": c.material, "quantity": qty * c.per_unit})
    cols = ["project_id", "activity_id", "material", "quantity"]
    if not rows:
        return pd.DataFrame(columns=[*cols, "provenance"])
    out = pd.DataFrame(rows, columns=cols).groupby(["project_id", "activity_id", "material"], as_index=False).quantity.sum()
    out["provenance"] = "derive"
    return out
