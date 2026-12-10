import pandas as pd
import pytest

from features.catalog import map_items
from features.datasets import MATERIAL_TARGETS, MODEL_FOLDERS, VARIABLES, assign_split, build_model_tables, cap_rows
from features.mada import mada_items, mada_projects
from features.synthetic import attach_durations, donor_pool, generate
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



@pytest.fixture
def mixed(boq):
    """Sources indiennes de la fixture + mémoires malgaches + 30 projets synthétiques."""
    projects, items = correct(*boq)[:2]
    syn_p, syn_i = generate(30, donor_pool(projects, items), seed=5)
    all_p = pd.concat([projects.assign(donnee_synthetique=False, country="Inde"), mada_projects(), syn_p], ignore_index=True)
    all_i = pd.concat([items[items.residential], mada_items(), syn_i], ignore_index=True)
    tasks = derive_tasks(map_items(all_i), all_p)
    all_p = attach_durations(all_p, tasks)
    return build_model_tables(all_p, tasks, derive_stages(tasks), task_materials(tasks), inr_mga=50.0)


def test_every_table_flags_synthetic_rows(mixed):
    for name, t in mixed.items():
        syn = t.project_id.str.startswith("SY-")
        assert (t.donnee_synthetique == syn).all(), name
        assert (t.loc[syn, "provenance"] == "synthetique").all(), name
        assert not (t.loc[~syn, "provenance"] == "synthetique").any() or name == "ML04", name


def test_mada_cost_taken_in_ariary(mixed):
    ml01 = mixed["ML01"].set_index("id")
    assert ml01.loc["MG-ANR", "cost_mga"] == pytest.approx(763_630_817, abs=1)
    assert ml01.loc["MG-ANR", "provenance"] == "mada_these"


def test_real_and_synthetic_split_separately(mixed):
    ml01 = mixed["ML01"]
    real = ml01[~ml01.donnee_synthetique]
    assert set(real.split) == {"train", "validation", "test"}


def test_cap_rows_keeps_all_real_rows(mixed):
    capped = cap_rows(mixed, 40)
    for name, t in capped.items():
        real = (~mixed[name].donnee_synthetique).sum()
        assert len(t) == max(real, min(40, len(mixed[name]))), name  # le plafond n'invente pas de lignes
        assert (~t.donnee_synthetique).sum() == real, name


def test_synthetiques_redondantes_retirees_reelles_gardees():
    import pandas as pd

    from features.datasets import drop_redundant_synthetic

    t = pd.DataFrame({
        "id": ["R1", "R2", "S1", "S2", "S3"], "project_id": ["R1", "R2", "S1", "S2", "S3"],
        "x": [1.0, 1.0, 1.0, 2.0, 2.0], "y": [5, 5, 5, 6, 6],
        "provenance": ["corrige", "corrige", "synthetique", "synthetique", "synthetique"],
        "donnee_synthetique": [False, False, True, True, True], "split": ["train"] * 5,
    })
    out, removed = drop_redundant_synthetic({"M": t})
    assert removed == {"M": 2}  # S1 copie une ligne réelle, S3 copie S2
    assert sorted(out["M"].id) == ["R1", "R2", "S2"]  # deux lignes réelles identiques sont gardées


def test_colonnes_etendues_ml01_sans_valeur_inventee():
    import pandas as pd

    from features.ml01_columns import COLUMNS, extend_ml01

    t = pd.DataFrame({
        "id": ["PRJ0001", "MG-FID", "SY-00001"], "project_id": ["PRJ0001", "MG-FID", "SY-00001"],
        "provenance": ["corrige", "mada_these", "synthetique"], "donnee_synthetique": [False, False, True],
    })
    out = extend_ml01(t, pd.DataFrame())
    assert list(out.columns) == COLUMNS
    inde, fid, syn = out.iloc[0], out.iloc[1], out.iloc[2]
    assert inde.structure_type == "inconnu" and pd.isna(inde.price_index) and pd.isna(inde.floor_height)
    assert fid.structure_type == "beton_arme" and fid.price_year == 2017 and 0 < fid.price_index < 1
    assert syn.price_index == 1.0 and pd.isna(syn.floor_height)
