"""Bornes des demandes à la création comme à la modification."""

import pytest
from pydantic import ValidationError

from app.construction.schemas import RequestCreateIn, RequestUpdateIn

REQUEST = {
    "title": "Maison familiale",
    "description": "Une maison familiale sur un terrain plat.",
    "address": "Lot 12",
    "city": "Antsirabe",
    "surface": "100.02",
    "levels": 2,
    "rooms": 5,
    "construction_type": "maconnerie_briques",
    "roof_type": "tole",
    "land_area": "50.01",
    "desired_start": "2100-12-31",
    "budget": "9999999999999.99",
}


@pytest.mark.parametrize("schema", [RequestCreateIn, RequestUpdateIn])
def test_demand_limits(schema: type[RequestCreateIn | RequestUpdateIn]) -> None:
    schema.model_validate(REQUEST)
    schema.model_validate({**REQUEST, "land_area": None, "budget": "0.01", "desired_start": None})
    for field, value in (
        ("land_area", "50"),
        ("land_area", "1000000.01"),
        ("land_area", "100.001"),
        ("desired_start", "2101-01-01"),
        ("budget", "10000000000000"),
        ("budget", "1.001"),
        ("surface", "100.001"),
    ):
        with pytest.raises(ValidationError) as exc:
            schema.model_validate({**REQUEST, field: value})
        assert exc.value.errors()[0]["loc"] == (field,)
