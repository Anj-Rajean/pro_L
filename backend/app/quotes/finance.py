"""Calculs contractuels du devis : remise HT, TVA, acompte TTC. Aucun paiement enregistré."""

from decimal import ROUND_HALF_UP, Decimal

from app.core.errors import bad_request

CENT = Decimal("0.01")


def money(value: Decimal) -> Decimal:
    return value.quantize(CENT, rounding=ROUND_HALF_UP)


def adjustment(base: Decimal, kind: str, value: Decimal, field: str) -> Decimal:
    if value < 0 or (kind == "percent" and value > 100) or (kind == "amount" and value > base):
        raise bad_request(
            "invalid_adjustment", "Le montant dépasse la base ou le taux dépasse 100 %.", field
        )
    return money(base * value / 100 if kind == "percent" else value)


def calculate(
    subtotal: Decimal,
    tax_rate: Decimal | None,
    discount_kind: str,
    discount_value: Decimal,
    deposit_kind: str,
    deposit_value: Decimal,
) -> dict[str, Decimal]:
    discount = adjustment(subtotal, discount_kind, discount_value, "discount_value")
    ht = money(subtotal - discount)
    tax = money(ht * (tax_rate or Decimal(0)) / 100)
    ttc = money(ht + tax)
    if ttc >= Decimal("1e13"):
        raise bad_request("total_too_large", "Le montant total est trop élevé.", "lines")
    deposit = adjustment(ttc, deposit_kind, deposit_value, "deposit_value")
    return {
        "subtotal_ht": money(subtotal),
        "discount_amount": discount,
        "total_ht": ht,
        "tax_amount": tax,
        "total_ttc": ttc,
        "deposit_amount": deposit,
        "balance_after_deposit": money(ttc - deposit),
    }


def line_total(quantity: Decimal, unit_price: Decimal, kind: str, value: Decimal) -> Decimal:
    """Appliquer la remise sur le brut exact, puis arrondir une seule fois."""
    gross = quantity * unit_price
    if kind == "percent" and value <= 100:
        return money(gross * (1 - value / 100))
    if kind == "amount" and value <= gross:
        return money(gross - value)
    raise bad_request("invalid_adjustment", "La remise dépasse le montant de la ligne.", "lines")
