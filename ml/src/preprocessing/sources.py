"""Lecture des sources brutes, directement dans les archives de `MLdata/` (rien n'est extrait sur disque)."""

from __future__ import annotations

import io
import zipfile
from pathlib import Path

import openpyxl
import pandas as pd

BOQ_ARCHIVE = "archive(3).zip"
PLANNING_ARCHIVE = "Fully integrated construction planning.zip"
PLASTER_WORKBOOK = "Scheduling - truck cranes.xlsx"
PLASTER_SHEET = "תתי מלאכות - טיח"

# Traduction des sous-tâches d'enduit du classeur israélien (feuille « תתי מלאכות - טיח »).
PLASTER_SUBTASKS = {
    "בניית פיגומים": "Montage des échafaudages",
    "הכנת הרקע של שטחי הפנים המיועדים לטיח כולל תיקונים": "Préparation du support, réparations comprises",
    "טיח שיכבה ראשונה": "Enduit, première couche",
    "טיח שיכבה שנייה": "Enduit, deuxième couche",
    "מריחת שליכט": "Enduit de finition (shlicht)",
    "פירוק פיגומים": "Démontage des échafaudages",
}


def _member(archive: zipfile.ZipFile, suffix: str) -> str:
    names = [n for n in archive.namelist() if n.endswith(suffix)]
    if len(names) != 1:
        raise FileNotFoundError(f"{suffix} introuvable (ou ambigu) dans {archive.filename}")
    return names[0]


def load_boq(mldata: Path) -> tuple[pd.DataFrame, pd.DataFrame]:
    """Projets et lignes de métré indiens (`boq_projects.csv`, `boq_line_items.csv`)."""
    with zipfile.ZipFile(mldata / BOQ_ARCHIVE) as archive:
        projects = pd.read_csv(archive.open(_member(archive, "boq_projects.csv")))
        items = pd.read_csv(archive.open(_member(archive, "boq_line_items.csv")))
    return projects, items


def load_plaster_rates(mldata: Path) -> pd.DataFrame:
    """Rendements des sous-tâches d'enduit : effectif et m² par heure de travail de l'équipe."""
    with zipfile.ZipFile(mldata / PLANNING_ARCHIVE) as archive:
        data = archive.read(_member(archive, PLASTER_WORKBOOK))
    sheet = openpyxl.load_workbook(io.BytesIO(data), read_only=True, data_only=True)[PLASTER_SHEET]
    rows = []
    for row in sheet.iter_rows(values_only=True):
        name = row[1].strip() if isinstance(row[1], str) else None
        if name in PLASTER_SUBTASKS and isinstance(row[3], (int, float)):
            rows.append({"subtask": PLASTER_SUBTASKS[name], "crew": int(row[2]), "rate_m2_per_hour": float(row[3])})
    if len(rows) != len(PLASTER_SUBTASKS):
        raise ValueError(f"{len(rows)} sous-tâches d'enduit lues sur {len(PLASTER_SUBTASKS)} attendues")
    return pd.DataFrame(rows)
