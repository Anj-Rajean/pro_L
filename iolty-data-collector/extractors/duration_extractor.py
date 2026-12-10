"""Durées : durée globale (ML02), durée des étapes (ML04) et des tâches (ML05).

Seules les durées écrites dans le document sont retenues. Une quantité d'ouvrage n'est
associée à une durée que si elle figure sur la même ligne du planning.
"""
from __future__ import annotations

import re
from dataclasses import dataclass

from extractors.task_extractor import stage_for, task_for
from processing.normalization import NUMBER, norm_text, norm_unit, parse_number

TO_DAYS = {"jour": 1.0, "semaine": 7.0, "mois": 30.4375}
GLOBAL = re.compile(
    r"(?:delai (?:global |total )?d'execution|duree (?:totale |globale )?(?:des travaux|de (?:la )?construction|"
    r"d'execution|du chantier|de realisation)|les travaux (?:dureront|s'etaleront sur))"
    r"[^.\n]{0,80}?(\d+(?:[.,]\d+)?)\s*(jours?|semaines?|mois)\b")
EXCLUDE = re.compile(r"amortissement|recuperation|garantie|vie|preavis|prescription|retour sur")
PLAN_LINE = re.compile(rf"^(?P<label>.*?[a-z]{{3}}.*?)\s+(?:(?P<qty>{NUMBER})\s*(?P<unit>m2|m3|kg|ml|u)\s+)?"
                       rf"(?P<dur>\d{{1,3}})\s*(?P<du>j|jours?|sem(?:aines?)?|mois)\b")


@dataclass
class Duration:
    days: float
    value: float
    unit: str
    page: int
    excerpt: str


def global_duration(pages: list[str]) -> Duration | None:
    for no, page in enumerate(pages, start=1):
        text = norm_text(page)
        for m in GLOBAL.finditer(text):
            if EXCLUDE.search(text[max(0, m.start() - 60):m.end()]):
                continue
            value = float(m.group(1).replace(",", "."))
            unit = norm_unit(m.group(2)) or ""
            if unit not in TO_DAYS or value <= 0:
                continue
            days = value * TO_DAYS[unit]
            if 7 <= days <= 3650:
                return Duration(round(days, 1), value, unit, no, text[m.start():m.end()])
    return None


def planning_durations(pages: list[str], planning_pages: list[int]) -> tuple[list[dict], list[dict]]:
    """Lit les lignes « libellé … durée » des pages de planning. Renvoie (tâches, étapes)."""
    tasks, stages = [], []
    for no in planning_pages:
        if not 1 <= no <= len(pages):
            continue
        for raw in pages[no - 1].splitlines():
            line = norm_text(raw)
            if len(line) > 140 or EXCLUDE.search(line):
                continue
            m = PLAN_LINE.match(line)
            if not m:
                continue
            unit = norm_unit({"j": "jour", "sem": "semaine"}.get(m.group("du"), m.group("du"))) or ""
            if unit.startswith("sem"):
                unit = "semaine"
            if unit not in TO_DAYS:
                continue
            days = int(m.group("dur")) * TO_DAYS[unit]
            if not 0 < days <= 730:
                continue
            label = m.group("label").strip(" .:-")
            base = {"label": label, "duration_days": round(days, 1), "duration_value": int(m.group("dur")),
                    "duration_unit": unit, "page": no, "excerpt": raw.strip()}
            task = task_for(label, None)
            if task:
                rec = {**base, "task_code": task[0], "task_name": task[1]}
                if m.group("qty"):
                    rec["work_quantity"] = parse_number(m.group("qty"))
                    rec["work_unit"] = norm_unit(m.group("unit"))
                tasks.append(rec)
                continue
            stage = stage_for(label)
            if stage:
                stages.append({**base, "stage_code": stage[0], "stage_name": stage[1]})
    return tasks, stages
