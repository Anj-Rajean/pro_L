import pandas as pd
import pytest

from features.catalog import map_items
from features.datasets import MATERIAL_TARGETS, MODEL_FOLDERS, VARIABLES, assign_split, build_model_tables
from features.derive import derive_stages, derive_tasks, task_materials
from preprocessing.corrections import correct


@pytest.fixture
def tables(boq):
    projects, items = correct(*boq)[:2]
    mapped = map_items(items[items.residential])
    tasks = derive_tasks(mapped, projects)
    return build_model_tables(projects, tasks, derive_stages(tasks), task_materials(tasks), inr_mga=50.0)


def test_split_proportions_and_determinism():
    ids = [f"P{n:03d}" for n in range(100)]
    split = assign_split(ids)
    assert pd.Series(split).value_counts().to_dict() == {"train": 70, "validation": 15, "test": 15}
    assert assign_split(reversed(ids)) == split


def test_split_consistent_across_models(tables):
    ml01 = tables["ML01"].set_index("id").split
    for name in ("ML02", "ML03", "ML04", "ML05", "ML06"):
        t = tables[name]
        assert (t.split == t.project_id.map(ml01)).all(), name


def test_ml01_cost_conversion(tables):
    t = tables["ML01"]
    assert (t.cost_mga == (t.cost_inr * 50.0).round(0)).all()
    assert {"surface_m2", "num_floors", "provenance", "split"} <= set(t.columns)


def test_ml02_marked_not_learnable_and_without_missing_target(tables):
    t = tables["ML02"]
    assert (~t.cible_apprenable).all()
    assert t.duration_months.notna().all()
    assert "P2" not in set(t.id)


def test_ml03_has_ten_material_targets_nonnegative(tables):
    t = tables["ML03"]
    assert len(MATERIAL_TARGETS) == 10
    assert (t[MATERIAL_TARGETS] >= 0).all().all()


def test_ml05_targets_and_inputs(tables):
    t = tables["ML05"]
    assert {"task_type", "work_quantity", "work_unit", "material_type", "labour_hours", "duration_hours"} <= set(t.columns)
    assert (t.labour_hours > 0).all()


def test_variables_cover_spec_inputs():
    v = VARIABLES.set_index("name")
    assert v.loc["nature_sol"].available == "absente des sources"
    assert v.loc["pente"].available == "absente des sources"
    assert set(MODEL_FOLDERS) == {f"ML0{n}" for n in range(1, 7)}
