"""Régressions des filtres de coordonnées et de remise."""

import pytest
from pydantic import ValidationError

from app.projects.handover import Delivery
from app.quotes.schemas import QuoteDetailsIn

DETAILS = {
    "client_name": "Rabe",
    "engineer_name": "Rakoto",
    "site_address": "Lot 3",
    "site_city": "Tana",
}
DELIVERY = {
    "revision": 1,
    "action": "deliver",
    "at": "2026-01-06T12:30:00Z",
    "recipient": "Rabe",
    "place": "Lot 3",
    "visited": True,
    "documents": True,
    "equipment": "Portail",
    "no_keys_reason": "Accès par code",
}


@pytest.mark.parametrize("field", ["client_phone", "engineer_phone", "site_region"])
def test_invalid_contact(field: str) -> None:
    with pytest.raises(ValidationError) as exc:
        QuoteDetailsIn.model_validate({**DETAILS, field: "123"})
    assert exc.value.errors()[0]["loc"] == (field,)


def test_optional_contacts() -> None:
    details = QuoteDetailsIn.model_validate(
        {
            **DETAILS,
            "client_phone": "034 12 345 67",
            "engineer_phone": "  ",
            "site_region": " Analamanga ",
        }
    )
    assert details.client_phone == "+261341234567"
    assert details.engineer_phone == ""
    assert details.site_region == "Analamanga"
    assert QuoteDetailsIn.model_validate(DETAILS).site_region == ""


@pytest.mark.parametrize(
    ("field", "value"),
    [("no_keys_reason", "0"), ("no_keys_reason", "..."), ("recipient", "\u200b"), ("note", "‍")],
)
def test_invalid_delivery_text(field: str, value: str) -> None:
    assert Delivery.model_validate(DELIVERY).no_keys_reason == "Accès par code"
    with pytest.raises(ValidationError):
        Delivery.model_validate({**DELIVERY, field: value})
