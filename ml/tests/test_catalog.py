import pandas as pd
import pytest

from features.catalog import TASK_CATALOG, map_items, unmapped_items
from features.reference import (
    CONSUMPTION,
    FORMWORK_M2_PER_M3,
    INR_TO_MGA,
    MATERIALS,
    PROVENANCES,
    RATES,
    plaster_comparison,
)


def items(*rows: tuple[str, str, str]) -> pd.DataFrame:
    return pd.DataFrame(
        [{"item_id": f"I{n}", "project_id": "P1", "sub_category": s, "item_name": name, "unit": u, "quantity": 1.0} for n, (s, name, u) in enumerate(rows)]
    )


def test_catalog_matches_spec_codes():
    assert list(TASK_CATALOG) == [f"T{n:02d}" for n in range(1, 13)]
    assert TASK_CATALOG["T09"].unit == "m²"
    assert TASK_CATALOG["T10"].unit == "point"
    assert TASK_CATALOG["T11"].unit == "m"


def test_known_items_mapped():
    mapped = map_items(
        items(
            ("Plastering", "Internal cement plaster 12mm", "sqm"),
            ("Earthwork", "Excavation for foundation", "cum"),
            ("Concrete", "RCC M25 for slabs/beams", "cum"),
            ("Concrete", "RCC M25 for footings/columns", "cum"),
        )
    ).set_index("item_name")
    assert tuple(mapped.loc["Internal cement plaster 12mm", ["task_code", "stage_code"]]) == ("T09", "E04")
    assert tuple(mapped.loc["Excavation for foundation", ["task_code", "stage_code"]]) == ("T02", "E02")
    assert mapped.loc["RCC M25 for slabs/beams"].stage_code == "E03"
    assert mapped.loc["RCC M25 for footings/columns"].stage_code == "E02"
    assert mapped.loc["Internal cement plaster 12mm"].rate_id == "APSR-E0904"


def test_unmapped_items_reported():
    mapped = map_items(items(("Doors and Windows", "Flush doors with frame", "nos"), ("Nouveau", "Article inconnu", "nos")))
    report = unmapped_items(mapped)
    assert set(report.item_name) == {"Flush doors with frame", "Article inconnu"}
    assert mapped.task_code.isna().all()


def test_plaster_rate_from_official_schedule():
    rate = RATES.set_index("rate_id").loc["APSR-E0904"]
    assert rate.task_code == "T09"
    assert rate.labour_days_per_unit == pytest.approx(1.89 / 10)
    assert rate.provenance == "source_publique"


def test_israeli_plaster_kept_for_comparison():
    rates = pd.DataFrame(
        {"subtask": list("abcdef"), "crew": [4, 2, 2, 2, 2, 4], "rate_m2_per_hour": [20, 40, 10, 10, 20, 40]}
    )
    row = plaster_comparison(rates)
    assert row["labour_days_per_unit"] == pytest.approx(0.85 / 8)
    assert row["used"] is False


def test_every_rate_and_consumption_is_sourced():
    for table in (RATES, CONSUMPTION):
        assert set(table.provenance) <= PROVENANCES
        assert table.reference.str.len().gt(0).all()
        assert table.source.str.startswith("http").all()


def test_ten_materials_of_spec():
    assert list(MATERIALS.material) == [
        "Ciment", "Sable", "Gravier", "Acier", "Briques", "Bois", "Carrelage", "Peinture", "Couverture", "Eau"
    ]
    assert set(CONSUMPTION.material) <= set(MATERIALS.material)


def test_constants_from_sources():
    assert FORMWORK_M2_PER_M3 == pytest.approx(8.67)
    assert INR_TO_MGA == pytest.approx(4607.06 / 93.0431)
    concrete = CONSUMPTION[(CONSUMPTION.rate_id == "APSR-E0207") & (CONSUMPTION.material == "Ciment")]
    assert concrete.per_unit.item() == pytest.approx(400.0)


def test_approximations_labelled_derived():
    rates = RATES.set_index("rate_id")
    drainage = map_items(items(("Drainage", "PVC SWR pipe 110mm with fittings", "meter"))).rate_id.item()
    assert rates.loc[drainage].provenance == "derive"
    m25 = CONSUMPTION[(CONSUMPTION.rate_id == "APSR-E0207") & (CONSUMPTION.material == "Ciment")]
    assert m25.provenance.item() == "derive"


def test_sheet_roofing_and_dqe_formwork_rules():
    m = map_items(items(("Roofing", "Tôle", "sqm"), ("Formwork", "Coffrage bois", "sqm"))).set_index("sub_category")
    assert m.loc["Roofing"].task_code == "T12"
    assert m.loc["Formwork"].task_code == "T06"
    assert RATES.set_index("rate_id").loc[m.loc["Roofing"].rate_id].provenance == "derive"
