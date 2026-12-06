"""Petites tables au format des CSV `boq_projects` et `boq_line_items`, construites en mémoire."""

import pandas as pd
import pytest

HOUSE = "Residential - Independent House"


def project(pid: str, sqft: float = 2152.78, floors: int = 2, duration: float | None = 12.0) -> dict:
    return {
        "project_id": pid,
        "building_type": HOUSE,
        "city": "Pune",
        "state": "Maharashtra",
        "built_up_area_sqft": sqft,
        "num_floors": floors,
        "project_start_date": "2024-03-01",
        "estimated_duration_months": duration,
        "total_civil_cost_inr": 0.0,
        "total_electrical_cost_inr": 0.0,
        "total_plumbing_cost_inr": 0.0,
        "total_project_cost_inr": 0.0,
        "cost_per_sqft_inr": 0.0,
    }


def item(iid: str, pid: str, category: str, sub: str, name: str, unit: str, qty: float, rate: float | None) -> dict:
    amount = None if rate is None else round(qty * rate, 2)
    return {
        "item_id": iid,
        "project_id": pid,
        "category": category,
        "sub_category": sub,
        "item_name": name,
        "unit": unit,
        "quantity": qty,
        "rate_per_unit_inr": rate,
        "amount_inr": amount,
    }


def with_totals(projects: pd.DataFrame, items: pd.DataFrame) -> pd.DataFrame:
    """Recalcule les totaux du projet comme dans la source (somme des lignes par catégorie)."""
    p = projects.copy()
    for cat, col in [
        ("Civil", "total_civil_cost_inr"),
        ("Electrical", "total_electrical_cost_inr"),
        ("Plumbing", "total_plumbing_cost_inr"),
    ]:
        sums = items[items.category == cat].groupby("project_id").amount_inr.sum()
        p[col] = p.project_id.map(sums).fillna(0.0)
    p["total_project_cost_inr"] = p[["total_civil_cost_inr", "total_electrical_cost_inr", "total_plumbing_cost_inr"]].sum(axis=1)
    p["cost_per_sqft_inr"] = p.total_project_cost_inr / p.built_up_area_sqft
    return p


@pytest.fixture
def boq() -> tuple[pd.DataFrame, pd.DataFrame]:
    """Deux maisons valides (P1 : 200 m², 2 niveaux), une maison de 6 niveaux et un hôtel."""
    projects = pd.DataFrame(
        [
            project("P1", sqft=200 / 0.092903, floors=2),
            project("P2", sqft=1076.39, floors=1, duration=None),
            project("P3", sqft=1500.0, floors=6),
            {**project("H1"), "building_type": "Commercial - Hotel"},
        ]
    )
    items = pd.DataFrame(
        [
            item("I1", "P1", "Civil", "Flooring", "Vitrified tile flooring", "sqm", 1076.39, 900.0),
            item("I2", "P1", "Civil", "Concrete", "RCC M25 for slabs/beams", "cum", 5.0, 8000.0),
            item("I3", "P1", "Civil", "Roofing", "RCC roof slab with waterproofing", "sqm", 4305.56, 1100.0),
            item("I4", "P1", "Electrical", "Transformer", "Distribution transformer (as per load calc)", "nos", 1.0, 500000.0),
            item("I5", "P1", "Civil", "Painting", "Interior emulsion paint (2 coats)", "sqm", 2152.78, None),
            item("I6", "P2", "Civil", "Plastering", "Internal cement plaster 12mm", "sqm", 2152.78, 300.0),
            item("I7", "P3", "Civil", "Masonry", "Brickwork in CM 1:6 (230mm)", "sqm", 500.0, 1200.0),
            item("I8", "H1", "Civil", "Masonry", "Brickwork in CM 1:6 (230mm)", "sqm", 500.0, 1200.0),
        ]
    )
    return with_totals(projects, items), items
