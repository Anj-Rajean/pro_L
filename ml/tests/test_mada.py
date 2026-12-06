import pytest

from features.catalog import map_items
from features.mada import CPI_INFLATION, MADA_ITEMS, MADA_PROJECTS, cpi_factor, mada_items, mada_projects


def test_every_project_cites_its_thesis():
    p = MADA_PROJECTS
    assert (p.provenance == "mada_these").all()
    assert p.source_url.str.startswith("https://").all()
    assert p.reference.str.len().gt(20).all()


def test_surface_matches_cited_cost_per_m2():
    p = MADA_PROJECTS.dropna(subset=["cost_per_m2_cited"])
    assert (p.cost_ttc_mga / p.surface_m2 - p.cost_per_m2_cited).abs().lt(p.cost_per_m2_cited * 0.01).all()


def test_dqe_lines_recompute():
    it = MADA_ITEMS
    assert (it.quantity * it.rate_mga - it.amount_mga).abs().le((it.amount_mga * 0.02).clip(lower=1.0)).all()
    assert set(it.project_id) <= set(MADA_PROJECTS.project_id)


def test_dqe_lines_all_mapped_to_a_task():
    assert map_items(mada_items()).task_code.notna().all()


def test_projects_shaped_like_corrected_sources():
    p = mada_projects()
    assert {"project_id", "surface_m2", "num_floors", "city", "state", "project_start_date", "estimated_duration_months",
            "cost_inr", "cost_mga_direct", "provenance", "donnee_synthetique"} <= set(p.columns)
    assert not p.donnee_synthetique.any()


def test_cpi_factor_compounds_world_bank_series():
    expected = 1.0
    for year in range(2017, 2026):
        expected *= 1 + CPI_INFLATION[year] / 100
    assert cpi_factor(2016, 2025) == pytest.approx(expected)
    assert cpi_factor(2025, 2016) == pytest.approx(1 / expected)
