"""Bornes des demandes à la création comme à la modification."""

from datetime import date

import pytest
from pydantic import ValidationError

from app.construction.schemas import RequestCreateIn, RequestUpdateIn
from app.core import clock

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
    "desired_start": clock.today().isoformat(),
    "budget": "10000000000",
}


@pytest.mark.parametrize("schema", [RequestCreateIn, RequestUpdateIn])
def test_demand_limits(schema: type[RequestCreateIn | RequestUpdateIn]) -> None:
    schema.model_validate(REQUEST)
    schema.model_validate(
        {**REQUEST, "land_area": None, "budget": "5000000", "desired_start": None}
    )
    assert schema.model_validate({**REQUEST, "budget": None}).budget is None
    assert schema.model_validate({k: v for k, v in REQUEST.items() if k != "budget"}).budget is None
    for field, value in (
        ("land_area", "50"),
        ("land_area", "1000000.01"),
        ("land_area", "100.001"),
        ("desired_start", "2101-01-01"),
        ("budget", "10000000000000"),
        ("budget", "1.001"),
        ("budget", "4999999.99"),
        ("budget", "10000000000.01"),
        ("budget", "150000000.001"),
        ("surface", "100.001"),
    ):
        with pytest.raises(ValidationError) as exc:
            schema.model_validate({**REQUEST, field: value})
        assert exc.value.errors()[0]["loc"] == (field,)


def test_new_land_area_limit() -> None:
    RequestCreateIn.model_validate({**REQUEST, "land_area": "5000"})
    with pytest.raises(ValidationError) as exc:
        RequestCreateIn.model_validate({**REQUEST, "land_area": "5000.01"})
    assert exc.value.errors()[0]["loc"] == ("land_area",)


@pytest.mark.parametrize("schema", [RequestCreateIn, RequestUpdateIn])
def test_start_month_limit(
    schema: type[RequestCreateIn | RequestUpdateIn], monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setattr(clock, "today", lambda: date(2028, 2, 29))
    schema.model_validate({**REQUEST, "desired_start": "2031-02-28"})
    with pytest.raises(ValidationError, match="36 mois"):
        schema.model_validate({**REQUEST, "desired_start": "2031-03-01"})


@pytest.mark.parametrize("schema", [RequestCreateIn, RequestUpdateIn])
@pytest.mark.parametrize(("levels", "minimum"), [(1, 1), (2, 1), (3, 2), (4, 3)])
def test_minimum_rooms(
    schema: type[RequestCreateIn | RequestUpdateIn], levels: int, minimum: int
) -> None:
    minimum += 2  # Le contrat de la demande inclut les deux pièces communes.
    data = {**REQUEST, "levels": levels, "land_area": None}
    schema.model_validate({**data, "rooms": minimum})
    with pytest.raises(ValidationError) as exc:
        schema.model_validate({**data, "rooms": minimum - 1})
    assert exc.value.errors()[0]["loc"] == ("rooms",)


@pytest.mark.parametrize("schema", [RequestCreateIn, RequestUpdateIn])
def test_bedrooms_and_surface(schema: type[RequestCreateIn | RequestUpdateIn]) -> None:
    from unittest.mock import Mock

    from app.construction.service import _validate_layout
    from app.core.errors import AppError

    data = {**REQUEST, "levels": 2, "rooms": 8, "surface": "75"}
    _validate_layout(Mock(), schema.model_validate(data), None)
    with pytest.raises(AppError):
        _validate_layout(Mock(), schema.model_validate({**data, "surface": "74.99"}), None)
    for change in ({"surface": "39.99"}, {"surface": "200", "rooms": 13, "land_area": None}):
        with pytest.raises(ValidationError):
            schema.model_validate({**data, **change})


@pytest.mark.parametrize("schema", [RequestCreateIn, RequestUpdateIn])
def test_land_covers_one_floor(schema: type[RequestCreateIn | RequestUpdateIn]) -> None:
    data = {**REQUEST, "levels": 2, "surface": "140"}
    for area in ("70", "70.01"):
        schema.model_validate({**data, "land_area": area})
    with pytest.raises(ValidationError, match="par niveau"):
        schema.model_validate({**data, "land_area": "69.99"})
