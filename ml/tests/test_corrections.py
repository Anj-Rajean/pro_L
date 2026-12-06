import math

import pytest

from preprocessing.corrections import CODES, correct


@pytest.fixture
def corrected(boq):
    projects, items = boq
    return correct(projects, items)


def line(items, iid):
    return items.set_index("item_id").loc[iid]


def test_keeps_only_houses(corrected):
    projects, items, _ = corrected
    assert "H1" not in set(projects.project_id)
    assert "I8" not in set(items.item_id)


def test_c01_divides_sqm_quantities_only(corrected):
    _, items, _ = corrected
    tile = line(items, "I1")
    assert tile.quantity == pytest.approx(100.0)
    assert tile.quantity_original == pytest.approx(1076.39)
    assert tile.provenance == "corrige"
    assert tile.amount_inr == pytest.approx(100.0 * 900.0)
    concrete = line(items, "I2")
    assert concrete.quantity == 5.0
    assert concrete.provenance == "public"


def test_c02_surface_in_m2(corrected):
    projects, _, _ = corrected
    p2 = projects.set_index("project_id").loc["P2"]
    assert p2.surface_m2 == pytest.approx(1076.39 * 0.092903)


def test_c03_excludes_more_than_five_levels(corrected):
    projects, items, corrections = corrected
    assert set(projects.project_id) == {"P1", "P2"}
    assert "I7" not in set(items.item_id)
    c03 = next(c for c in corrections if c.code == "C03")
    assert c03.rows == 1


def test_c04_removes_non_residential_and_keeps_original_cost(corrected):
    projects, items, _ = corrected
    assert not line(items, "I4").residential
    p1 = projects.set_index("project_id").loc["P1"]
    assert p1.cost_inr < p1.cost_inr_original
    assert p1.cost_inr_original == pytest.approx(1076.39 * 900 + 40000 + 4305.56 * 1100 + 500000)


def test_unpriced_lines_excluded_from_cost(corrected):
    projects, items, _ = corrected
    paint = line(items, "I5")
    assert not paint.priced
    assert paint.quantity == pytest.approx(200.0)
    p1 = projects.set_index("project_id").loc["P1"]
    assert p1.cost_inr == pytest.approx(100.0 * 900 + 5 * 8000 + 115.0 * 1100)


def test_c06_missing_duration_kept_as_nan(corrected):
    projects, _, _ = corrected
    assert math.isnan(projects.set_index("project_id").loc["P2"].estimated_duration_months)


def test_c07_roof_capped_to_footprint(corrected):
    _, items, _ = corrected
    roof = line(items, "I3")
    assert roof.quantity == pytest.approx(100.0 * 1.15)
    assert roof.provenance == "corrige"


def test_every_correction_has_motive_and_example(corrected):
    _, _, corrections = corrected
    assert {c.code for c in corrections} == set(CODES)
    for c in corrections:
        assert c.code in CODES
        assert c.rule and c.motive and c.before and c.after
