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
    assert {"surface_m2", "num_floors", "cost_mga", "provenance", "split"} <= set(t.columns)
    assert not {"cost_inr", "cost_inr_original"} & set(t.columns)


def test_ml02_marked_not_learnable_and_without_missing_target(tables):
    t = tables["ML02"]
    assert (~t.cible_apprenable).all()
    assert t.duration_months.notna().all()
    assert "P2" not in set(t.id)


def test_ml03_has_ten_material_targets_nonnegative(tables):
    t = tables["ML03"]
    assert len(MATERIAL_TARGETS) == 10
    values = t[MATERIAL_TARGETS].stack().dropna()  # les cibles absentes du métré sont vides, jamais 0
    assert (values >= 0).all()


def test_ml05_targets_and_inputs(tables):
    t = tables["ML05"]
    assert {"task_type", "work_quantity", "work_unit", "material_type", "labour_hours"} <= set(t.columns)
    assert not {"duration_hours", "team_size_hypothese"} & set(t.columns)
    assert (t.labour_hours > 0).all()


def test_variables_cover_spec_inputs():
    v = VARIABLES.set_index("name")
    assert v.loc["nature_sol"].available == "absente des sources"
    assert v.loc["pente"].available == "absente des sources"
    assert set(MODEL_FOLDERS) == {f"ML0{n}" for n in range(1, 7)}


def test_ml03_no_input_derived_from_target(tables):
    assert "roof_area_m2" not in tables["ML03"].columns


def test_missing_lines_give_missing_targets_not_zero(boq):
    projects, items = boq
    projects = pd.concat([projects, projects[projects.project_id == "P2"].assign(project_id="P9")], ignore_index=True)
    projects, items = correct(projects, items)[:2]
    mapped = map_items(items[items.residential])
    tasks = derive_tasks(mapped, projects)
    out = build_model_tables(projects, tasks, derive_stages(tasks), task_materials(tasks), inr_mga=50.0)
    assert "P9" not in set(out["ML01"].id)
    ml03 = out["ML03"].set_index("id")
    assert "P9" not in ml03.index
    assert pd.isna(ml03.loc["P2", "couverture_m2"])
    assert ml03.loc["P2", "ciment_kg"] > 0


def test_variables_list_each_model_explicitly():
    v = VARIABLES.set_index("name")
    assert "ML02" in v.loc["surface_m2"].models.split(", ")
    assert "ML03" in v.loc["region"].models.split(", ")
