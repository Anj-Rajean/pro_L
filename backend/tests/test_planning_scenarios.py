"""Planning A → (B, C) → D en jours ouvrés : retard et disponibilité d'une équipe."""

from dataclasses import replace
from decimal import Decimal

from app.projects.cpm import Activity, compute

START = Activity("A", Decimal(2))
WALLS = Activity("B", Decimal(5), depends_on=("A",))
PAVING = Activity("C", Decimal(3), depends_on=("A",))
FINISH = Activity("D", Decimal(2), depends_on=("B", "C"))


def test_delay_exceeding_float_changes_critical_path() -> None:
    duration, slots = compute([START, WALLS, PAVING, FINISH])
    assert duration == 9
    assert [task for task, slot in slots.items() if slot.critical] == ["A", "B", "D"]
    assert slots["C"].early_finish == 5
    assert slots["C"].late_finish == 7
    assert slots["C"].total_float == 2

    # Trois jours de travail supplémentaires sur C, dont deux absorbés par la marge.
    delayed = replace(PAVING, duration=PAVING.duration + 3)
    duration, slots = compute([START, WALLS, delayed, FINISH])
    assert duration == 10
    assert [task for task, slot in slots.items() if slot.critical] == ["A", "C", "D"]
    assert slots["D"].early_start == 8


def test_shared_team_requires_an_explicit_dependency() -> None:
    # Le CPM ne connaît pas les équipes. L'ingénieur impose B avant C.
    sequential = replace(PAVING, depends_on=("A", "B"))
    duration, slots = compute([START, WALLS, sequential, FINISH])
    assert duration == 12
    assert slots["B"].early_finish == slots["C"].early_start == 7
    assert all(slot.critical for slot in slots.values())
