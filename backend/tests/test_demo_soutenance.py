"""Reproduit l'exemple de 120 m² du chapitre 6 avec les tarifs de démonstration."""

from decimal import Decimal

from app.estimation import engine
from app.estimation.defaults import REFERENCES


def test_demo_120_m2() -> None:
    house = engine.Characteristics(
        surface=Decimal(120),
        levels=1,
        rooms=5,
        construction_type="maconnerie_briques",
        roof_type="tole",
        finish_level="standard",
    )
    estimate = engine.estimate_rules(house, {ref.code: ref.value for ref in REFERENCES})
    assert estimate.cost == 108_000_000
    assert estimate.duration_months == 5
    assert estimate.resources["workers"] == 14
    cement = next(item for item in estimate.resources["materials"] if item["code"] == "ciment")
    assert cement["unit"] == "sacs" and Decimal(cement["quantity"]) == 384

    # Briques, tôle et finition standard sont les trois modalités de référence.
    assert engine.features(house) == [120, 1, 5, 0, 0, 0, 0, 0, 0, 0]
