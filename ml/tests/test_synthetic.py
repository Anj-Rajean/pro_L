import numpy as np
import pytest

from features.catalog import map_items
from features.derive import derive_tasks
from features.mada import mada_items, mada_projects
from features.synthetic import (
    ANKERANA_WORKING_DAYS,
    calibrate_crew_scale,
    donor_pool,
    generate,
    unit_prices,
)
from preprocessing.corrections import correct


@pytest.fixture
def donors(boq):
    projects, items = correct(*boq)[:2]
    return donor_pool(projects, items)


def test_generation_is_deterministic_and_labelled(donors):
    p1, i1 = generate(40, donors, seed=7)
    p2, i2 = generate(40, donors, seed=7)
    assert p1.equals(p2) and i1.equals(i2)
    assert list(p1.project_id[:2]) == ["SY-00001", "SY-00002"]
    assert (p1.provenance == "synthetique").all() and p1.donnee_synthetique.all()
    assert (i1.provenance == "synthetique").all()
    assert p1.num_floors.between(1, 5).all()
    assert (p1.surface_m2 > 0).all()


def test_synthetic_items_all_map_to_tasks(donors):
    _, items = generate(30, donors, seed=1)
    assert map_items(items).task_code.notna().all()


def test_cost_grows_with_surface(donors):
    p, _ = generate(300, donors, seed=3)
    assert np.corrcoef(p.surface_m2, p.cost_mga_direct)[0, 1] > 0.5


def test_unit_prices_follow_inflation():
    early, late = unit_prices(2016), unit_prices(2025)
    assert (late > early).all()


def test_crew_scale_reproduces_ankerana_schedule():
    projects, items = mada_projects(), map_items(mada_items())
    k = calibrate_crew_scale(items, projects)
    t = derive_tasks(items, projects[projects.project_id == "MG-ANR"], crew_scale=k)
    assert t.ef.max() == pytest.approx(ANKERANA_WORKING_DAYS, rel=0.05)


def test_cost_level_anchored_on_real_mada_projects(donors):
    from features.mada import MADA_PROJECTS, cpi_factor
    from features.synthetic import PRICE_YEAR

    p, _ = generate(400, donors, seed=11)
    year = p.project_start_date.str[:4].astype(int)
    syn = (p.cost_mga_direct / p.surface_m2 * [cpi_factor(y, PRICE_YEAR) for y in year]).median()
    real = MADA_PROJECTS.dropna(subset=["year"])
    ref = (real.cost_ttc_mga / real.surface_m2 * [cpi_factor(y, PRICE_YEAR) for y in real.year]).median()
    assert syn == pytest.approx(ref, rel=0.05)


def test_crew_grows_with_surface():
    from features.synthetic import crew_scales

    projects = mada_projects()
    scales = crew_scales(projects, anchor_scale=10.0)
    anr = projects.set_index("project_id").surface_m2
    assert scales["MG-ANR"] == pytest.approx(10.0)
    assert scales["MG-AMB"] == pytest.approx(10.0 * (anr["MG-AMB"] / anr["MG-ANR"]) ** 0.5)
