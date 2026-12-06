import pandas as pd
import pytest

from features.catalog import map_items
from features.derive import derive_stages, derive_tasks, task_materials


def mapped(rows):
    df = pd.DataFrame(
        [{"item_id": f"I{n}", "project_id": "P1", "sub_category": s, "item_name": name, "unit": u, "quantity": q} for n, (s, name, u, q) in enumerate(rows)]
    )
    return map_items(df)


PROJECTS = pd.DataFrame([{"project_id": "P1", "surface_m2": 200.0, "num_floors": 2}])


def test_task_labour_from_official_rate():
    t = derive_tasks(mapped([("Plastering", "Internal cement plaster 12mm", "sqm", 100.0)]), PROJECTS).set_index("activity_id")
    row = t.loc["E04-T09"]
    assert row.labour_hours == pytest.approx(151.2)
    assert row.workers == 2
    assert row.duration_hours == pytest.approx(75.6)
    assert row.duration_days == 10


def test_formwork_derived_from_slab_volume():
    t = derive_tasks(mapped([("Concrete", "RCC M25 for slabs/beams", "cum", 10.0)]), PROJECTS).set_index("activity_id")
    assert t.loc["E03-T06"].work_quantity == pytest.approx(86.7)
    assert t.loc["E03-T06"].provenance == "derive"


def test_cpm_skips_missing_tasks():
    t = derive_tasks(
        mapped(
            [
                ("Masonry", "Brickwork in CM 1:6 (230mm)", "sqm", 50.0),
                ("Plastering", "Internal cement plaster 12mm", "sqm", 100.0),
                ("Flooring", "Vitrified tile flooring", "sqm", 80.0),
            ]
        ),
        PROJECTS,
    ).set_index("activity_id")
    assert t.loc["E04-T09"].predecessor == "E03-T04"
    assert t.loc["E05-T07"].predecessor == "E04-T09"
    assert t.loc["E05-T07"].relation == "FS+3"
    assert t.loc["E05-T07"].es == t.loc["E04-T09"].ef + 3


def test_stage_duration_is_envelope():
    t = derive_tasks(
        mapped([("Earthwork", "Excavation for foundation", "cum", 30.0), ("Concrete", "PCC (Plain Cement Concrete) 1:4:8", "cum", 5.0)]),
        PROJECTS,
    )
    s = derive_stages(t).set_index("stage_code")
    e02 = t[t.stage_code == "E02"]
    assert s.loc["E02"].duration_days == e02.ef.max() - e02.es.min()


def test_task_materials_from_consumption():
    t = derive_tasks(mapped([("Concrete", "RCC M25 for slabs/beams", "cum", 10.0)]), PROJECTS)
    m = task_materials(t).set_index(["activity_id", "material"])
    assert m.loc[("E03-T03", "Ciment")].quantity == pytest.approx(4000.0)
    assert m.loc[("E03-T03", "Eau")].quantity == pytest.approx(1860.0)
    assert m.loc[("E03-T06", "Bois")].quantity == pytest.approx(86.7 * 0.0568 / 9)


def test_drying_lag_not_inherited_without_plaster():
    t = derive_tasks(
        mapped([("Masonry", "Brickwork in CM 1:6 (230mm)", "sqm", 50.0), ("Flooring", "Vitrified tile flooring", "sqm", 80.0)]),
        PROJECTS,
    ).set_index("activity_id")
    assert t.loc["E05-T07"].predecessor == "E03-T04"
    assert t.loc["E05-T07"].relation == "FS"


def test_formwork_from_dqe_not_derived_again():
    t = derive_tasks(
        mapped([("Concrete", "RCC M25 for slabs/beams", "cum", 10.0), ("Formwork", "Coffrage bois", "sqm", 50.0)]), PROJECTS
    ).set_index("activity_id")
    assert t.loc["E03-T06"].work_quantity == pytest.approx(50.0)
    assert t.loc["E03-T06"].source_provenance != "derive"


def test_crew_scale_shortens_durations_not_labour():
    rows = [("Plastering", "Internal cement plaster 12mm", "sqm", 100.0)]
    base = derive_tasks(mapped(rows), PROJECTS).set_index("activity_id").loc["E04-T09"]
    scaled = derive_tasks(mapped(rows), PROJECTS, crew_scale=2.0).set_index("activity_id").loc["E04-T09"]
    assert scaled.labour_hours == base.labour_hours
    assert scaled.workers == 2 * base.workers
    assert scaled.duration_hours == pytest.approx(base.duration_hours / 2)


def test_crew_scale_per_project():
    rows = [("Plastering", "Internal cement plaster 12mm", "sqm", 100.0)]
    t = derive_tasks(mapped(rows), PROJECTS, crew_scale={"P1": 3.0}).set_index("activity_id").loc["E04-T09"]
    assert t.workers == 6
