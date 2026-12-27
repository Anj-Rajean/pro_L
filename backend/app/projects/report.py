"""Situation en fin de journée sur le périmètre actuel des travaux."""

from bisect import bisect_right
from collections import defaultdict
from datetime import date, timedelta
from io import BytesIO
from uuid import UUID
from xml.sax.saxutils import escape

from reportlab.lib import colors
from reportlab.lib.styles import getSampleStyleSheet
from reportlab.platypus import Paragraph, SimpleDocTemplate, Spacer, Table, TableStyle
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.auth.deps import AuthContext
from app.core import clock
from app.core.errors import bad_request
from app.core.schemas import OutputModel
from app.projects import cpm, service
from app.projects.models import ProgressUpdate, Task


class Point(OutputModel):
    day: date
    planned: float | None
    actual: float | None
    gap: float | None


class Work(Point):
    id: UUID
    name: str
    end: date | None
    late: bool
    blocked: str | None
    delay: str | None


class Report(OutputModel):
    reference: str
    name: str
    summary: Point
    curve: list[Point]
    tasks: list[Work]


def _point(day: date, planned: float | None, actual: float | None) -> Point:
    expected = round(planned, 2) if planned is not None else None
    done = round(actual, 2) if actual is not None else None
    gap = round(done - expected, 2) if done is not None and expected is not None else None
    return Point(day=day, planned=expected, actual=done, gap=gap)


def _history(
    db: Session, project_id: UUID, day: date
) -> tuple[dict[UUID, list[tuple[date, float]]], dict[UUID, str], dict[UUID, str], set[date]]:
    history: dict[UUID, list[tuple[date, float]]] = defaultdict(list)
    delays: dict[UUID, str] = {}
    blocks: dict[UUID, str] = {}
    dates = {day}
    for entry in db.scalars(
        select(ProgressUpdate)
        .join(Task)
        .where(Task.project_id == project_id)
        .order_by(ProgressUpdate.observed_on, ProgressUpdate.created_at, ProgressUpdate.id)
    ):
        when = entry.observed_on
        if when > day:
            break
        dates.add(when)
        key = entry.task_id
        history[key].append((when, float(entry.progress)))
        if entry.delay:
            delays[key] = entry.observation or "Retard"
        elif entry.delay is False:
            delays.pop(key, None)
        if entry.status == "bloquee":
            blocks[key] = entry.observation or "Blocage"
        else:
            blocks.pop(key, None)

    return history, delays, blocks, dates


def build(db: Session, auth: AuthContext, project_id: UUID, day: date | None) -> Report:
    project = service.get_visible(db, auth, project_id)
    day = day or clock.today()
    if day > clock.today():
        raise bad_request("future_report", "Choisissez une date passée ou aujourd’hui.", "day")
    tasks = service._work_leaves(
        list(
            db.scalars(
                select(Task).where(Task.project_id == project_id).order_by(Task.position, Task.id)
            )
        )
    )
    history, delays, blocks, dates = _history(db, project_id, day)
    calendars: dict[UUID, list[date]] = {}
    weights: dict[UUID, float] = {}
    for t in tasks:
        weights[t.id] = float(t.baseline_days or 0)
        start, end = t.baseline_start, t.baseline_end
        if start and end:
            calendars[t.id] = [
                d
                for i in range((end - start).days + 1)
                if cpm.is_working_day(d := start + timedelta(days=i))
            ]
            if start <= day:
                dates.add(start - timedelta(days=1))
    first = min(dates)
    span = (day - first).days
    samples = sorted({first + timedelta(days=i * span // 120) for i in range(121)})
    rows = []
    total = sum(weights.values())
    curve = []
    for current in samples:
        planned = actual = 0.0
        complete = True
        unfinished = False
        for t in tasks:
            records = history[t.id]
            idx = bisect_right(records, current, key=lambda x: x[0])
            done = records[idx - 1][1] if idx else 0.0
            days = calendars.get(t.id, [])
            expected = 100 * bisect_right(days, current) / len(days) if days else None
            weight = weights[t.id]
            if weight:
                unfinished |= done < 100
                actual += done * weight
                if expected is None:
                    complete = False
                else:
                    planned += expected * weight
            if current == day:
                rows.append(
                    Work(
                        **_point(day, expected, done).model_dump(),
                        id=t.id,
                        name=t.name,
                        end=t.baseline_end,
                        late=bool(t.baseline_end and t.baseline_end < day and done < 100),
                        blocked=blocks.get(t.id),
                        delay=delays.get(t.id),
                    )
                )
        curve.append(
            _point(
                current,
                planned / total if total and complete else None,
                min(99.99 if unfinished else 100, actual / total) if total else None,
            )
        )
    return Report(
        reference=project.reference, name=project.name, summary=curve[-1], curve=curve, tasks=rows
    )


def pdf(report: Report) -> bytes:
    output = BytesIO()
    doc = SimpleDocTemplate(
        output,
        title="Rapport d’avancement",
        leftMargin=36,
        rightMargin=36,
        topMargin=40,
        bottomMargin=40,
    )
    styles = getSampleStyleSheet()

    def pct(value: float | None) -> str:
        return "—" if value is None else f"{value:.2f} %".replace(".", ",")

    def gap(point: Point) -> str:
        return "—" if point.gap is None else f"{point.gap:+.2f} pts".replace(".", ",")

    p = report.summary
    data = [[Paragraph("Travaux", styles["Normal"]), "Fin réf.", "Prévu", "Réalisé", "Écart"]]
    for task in report.tasks:
        title = escape(task.name)
        if task.late:
            title += " · fin de référence dépassée"
        for label, reason in (("Blocage", task.blocked), ("Retard", task.delay)):
            if reason:
                title += f"<br/><b>{label}</b> · {escape(reason)}"
        data.append(
            [
                Paragraph(title, styles["Normal"]),
                task.end.strftime("%d/%m/%Y") if task.end else "—",
                pct(task.planned),
                pct(task.actual),
                gap(task),
            ]
        )
    table = Table(data, colWidths=[226, 76, 70, 70, 80], repeatRows=1, splitInRow=1)
    table.setStyle(
        TableStyle(
            [
                ("BACKGROUND", (0, 0), (-1, 0), colors.HexColor("#BDE7DF")),
                ("ROWBACKGROUNDS", (0, 1), (-1, -1), [colors.white, colors.HexColor("#F1F6FA")]),
                ("VALIGN", (0, 0), (-1, -1), "TOP"),
                ("ALIGN", (1, 0), (-1, -1), "RIGHT"),
                ("FONTSIZE", (0, 0), (-1, -1), 9),
                ("TOPPADDING", (0, 0), (-1, -1), 8),
                ("BOTTOMPADDING", (0, 0), (-1, -1), 8),
            ]
        )
    )
    doc.build(
        [
            Paragraph("IOLTY · Rapport d’avancement", styles["Title"]),
            Paragraph(f"{escape(report.reference)} · {escape(report.name)}", styles["Heading2"]),
            Paragraph(f"Situation au {p.day:%d/%m/%Y} · Madagascar", styles["Normal"]),
            Paragraph(
                f"Prévu {pct(p.planned)}    /    Réalisé {pct(p.actual)}    /    Écart {gap(p)}",
                styles["Heading2"],
            ),
            Paragraph(
                "Périmètre actuel des travaux. Prévision en fin de journée ouvrée "
                "selon le planning de référence. Pondération par durée de référence. "
                "Le tiret indique une donnée indisponible.",
                styles["Normal"],
            ),
            Spacer(1, 16),
            table if report.tasks else Paragraph("Aucun travail à suivre.", styles["Normal"]),
        ]
    )
    return output.getvalue()
