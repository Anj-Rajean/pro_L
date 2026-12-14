"""Créneaux de visite : heure de Madagascar, lundi–samedi, hors jours fériés."""

from datetime import date, datetime, time, timedelta

from app.core import clock
from app.core.errors import bad_request
from app.projects.cpm import holidays

LENGTH = timedelta(hours=2)
PERIODS = ((8, 12), (14, 17))


def working_day(day: date) -> bool:
    return day.weekday() < 6 and day not in holidays(day.year)


def slots(day: date) -> list[datetime]:
    if not working_day(day):
        return []
    result = []
    for start, end in PERIODS:
        cursor = datetime.combine(day, time(start), clock.MADAGASCAR)
        limit = datetime.combine(day, time(end), clock.MADAGASCAR)
        while cursor + LENGTH <= limit:
            result.append(cursor)
            cursor += timedelta(minutes=30)
    return result


def validate_start(planned: datetime) -> None:
    local = planned.astimezone(clock.MADAGASCAR)
    if local not in slots(local.date()):
        raise bad_request(
            "outside_working_hours",
            "Visites de 2 heures, du lundi au samedi, de 8 h à 12 h et de 14 h à 17 h, "
            "hors jours fériés. Choisissez un créneau de l'agenda.",
            "planned_at",
        )
