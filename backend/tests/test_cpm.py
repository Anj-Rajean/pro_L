"""Chemin critique : cas de référence de la mission, hiérarchie, calendrier, charge."""

from __future__ import annotations

import time
from datetime import date
from decimal import Decimal

import pytest

from app.projects.cpm import Activity, CycleError, WorkCalendar, compute, has_cycle, holidays


def act(key: str, days: object, *deps: str, parent: str | None = None) -> Activity[str]:
    return Activity(key, Decimal(str(days)), parent, deps)


REFERENCE = [
    act("A", 3),
    act("B", 5, "A"),
    act("C", 8, "B"),
    act("D", 4, "B"),
    act("E", 3, "C", "D"),
]


def test_reference_case() -> None:
    total, slots = compute(REFERENCE)
    assert total == 19
    assert [k for k, s in slots.items() if s.critical] == ["A", "B", "C", "E"]
    assert {k: s.total_float for k, s in slots.items()} == {"A": 0, "B": 0, "C": 0, "D": 4, "E": 0}
    assert (slots["D"].early_start, slots["D"].late_finish) == (8, 16)


def test_several_critical_paths_milestones_and_fractions() -> None:
    total, slots = compute(
        [act("A", "1.5"), act("B", "1.5"), act("J", 0, "A", "B"), act("C", "0.25", "J")]
    )
    assert total == Decimal("1.75")
    assert all(s.critical for s in slots.values())
    assert slots["J"].early_start == slots["J"].early_finish == Decimal("1.5")


def test_groups_are_not_added_to_their_subtasks() -> None:
    total, slots = compute(
        [act("G", 100), act("a", 2, parent="G"), act("b", 3, "a", parent="G"), act("S", 1, "G")]
    )
    assert total == 6 and "G" not in slots
    assert slots["S"].early_start == 5


def test_group_dependency_applies_to_subtasks() -> None:
    total, slots = compute([act("P", 4), act("G", 0, "P"), act("a", 2, parent="G")])
    assert total == 6 and slots["a"].early_start == 4


def test_cycles() -> None:
    with pytest.raises(CycleError):
        compute([act("A", 1, "B"), act("B", 1, "A")])
    assert has_cycle({"A": None, "a": "A", "B": None, "b": "B"}, {"a": ["B"], "b": ["A"]})
    assert has_cycle({"A": None, "a": "A"}, {"a": ["A"]})
    assert not has_cycle({"A": None, "a": "A", "B": None}, {"a": ["B"]})


def test_empty_project() -> None:
    assert compute([]) == (0, {})


def test_calendar_weekend_and_holidays() -> None:
    # Vendredi 25 juin 2027 ; le samedi 26 juin est aussi férié.
    assert WorkCalendar(date(2027, 6, 25)).span(Decimal(0), Decimal(2)) == (
        date(2027, 6, 25),
        date(2027, 6, 28),
    )
    # Le vendredi 26 juin 2026 est férié : on passe au lundi 29.
    assert WorkCalendar(date(2026, 6, 26)).day(0) == date(2026, 6, 29)
    # Pâques 2027 : 28 mars. Lundi de Pâques et 29 mars coïncident.
    assert {date(2027, 3, 29), date(2027, 5, 6), date(2027, 5, 17)} <= holidays(2027)


def test_calendar_fraction_and_milestone() -> None:
    cal = WorkCalendar(date(2027, 1, 4))  # lundi
    assert cal.span(Decimal("0.5"), Decimal("1.5")) == (date(2027, 1, 4), date(2027, 1, 5))
    assert cal.span(Decimal(5), Decimal(5)) == (date(2027, 1, 8), date(2027, 1, 8))
    assert cal.span(Decimal(0), Decimal(0)) == (date(2027, 1, 4), date(2027, 1, 4))


@pytest.mark.parametrize("size", [100, 500, 1000])
def test_large_networks(size: int) -> None:
    """Chaîne de durée 1 avec sauts : la durée attendue est exactement `size`."""
    activities = [
        Activity(i, Decimal(1), None, tuple(j for j in (i - 1, i - 2, i - 7) if j >= 0))
        for i in range(size)
    ]
    begin = time.perf_counter()
    total, slots = compute(activities)
    assert total == size and all(s.critical for s in slots.values())
    assert time.perf_counter() - begin < 1
