"""Harmonisation des nombres, des unités et des devises."""
from __future__ import annotations

import re
import unicodedata

from settings import settings

# Nombre français : « 1 618 649 756,00 », « 1.618.649.756 », « 12,5 », « 336.28 ».
NUMBER = r"\d{1,3}(?:[   .]\d{3})+(?:,\d+)?|\d+(?:[.,]\d+)?"
NUMBER_RE = re.compile(NUMBER)


def parse_number(text: str | None) -> float | None:
    """Convertit un nombre écrit à la française en float ; None si illisible."""
    if text is None:
        return None
    s = str(text).strip().replace(" ", " ").replace(" ", " ")
    m = NUMBER_RE.search(s)
    if not m:
        return None
    s = m.group(0)
    if re.fullmatch(r"\d{1,3}(?:[ .]\d{3})+(?:,\d+)?", s):
        s = re.sub(r"[ .]", "", s).replace(",", ".")
    else:
        s = s.replace(" ", "").replace(",", ".")
    try:
        return float(s)
    except ValueError:
        return None


def strip_accents(text: str) -> str:
    return "".join(c for c in unicodedata.normalize("NFD", text) if unicodedata.category(c) != "Mn")


QUOTES = str.maketrans({"’": "'", "‘": "'", "`": "'", "œ": "oe", "Œ": "oe", "æ": "ae"})


def norm_text(text: str) -> str:
    """Minuscules, sans accents, apostrophes droites, espaces simples."""
    return re.sub(r"\s+", " ", strip_accents((text or "").translate(QUOTES)).lower()).strip()


UNIT_ALIASES = {
    "m2": "m2", "m²": "m2", "m^2": "m2",
    "m3": "m3", "m³": "m3", "m^3": "m3",
    "ml": "m", "m": "m", "mètre": "m", "metre": "m", "meter": "m",
    "kg": "kg", "t": "t", "tonne": "t", "tonnes": "t",
    "u": "u", "unité": "u", "unite": "u", "unités": "u", "nombre": "u", "nb": "u", "pce": "u",
    "pièce": "u", "piece": "u", "pt": "point", "point": "point", "points": "point",
    "l": "l", "litre": "l", "litres": "l",
    "sac": "sac", "sacs": "sac",
    "ens": "ens", "ensemble": "ens", "fft": "fft", "forfait": "fft",
    "j": "jour", "jour": "jour", "jours": "jour", "semaine": "semaine", "semaines": "semaine",
    "mois": "mois",
}


def norm_unit(unit: str | None) -> str | None:
    if not unit:
        return None
    u = unit.strip().lower().rstrip(".")
    return UNIT_ALIASES.get(u, u)


def to_base_quantity(qty: float, unit: str | None, material: str | None = None) -> tuple[float, str | None, str]:
    """Ramène une quantité à l'unité de base IOLTY. Renvoie (quantité, unité, conversion appliquée)."""
    u = norm_unit(unit)
    if u == "t":
        return qty * 1000, "kg", "t->kg x1000"
    if u == "sac" and material == "ciment":
        kg = settings()["units"]["cement_bag_kg"]
        return qty * kg, "kg", f"sac->kg x{kg} (hypothese)"
    if u == "m3" and material == "eau":
        return qty * 1000, "l", "m3->l x1000"
    return qty, u, ""


CURRENCY_PATTERNS = [
    ("MGA", r"\b(?:ar|ariary|mga)\b"),
    ("FMG", r"\b(?:fmg|francs? malgaches?)\b"),
    ("XOF", r"\b(?:f ?cfa|fcfa|xof)\b"),
    ("MAD", r"\b(?:dh|dhs|dirhams?|mad)\b"),
    ("TND", r"\b(?:dt|tnd|dinars?)\b"),
    ("EUR", r"(?:€|\beur(?:os?)?\b)"),
]


def detect_currency(text: str) -> str | None:
    t = norm_text(text)
    for code, pat in CURRENCY_PATTERNS:
        if re.search(pat, t):
            return code
    return None


def to_mga(amount: float | None, currency: str | None) -> tuple[float | None, str]:
    """Convertit en Ariary avec les seules parités configurées. Sinon renvoie None (jamais inventé)."""
    if amount is None or currency is None:
        return None, ""
    cur = settings()["currency"]
    if currency == "MGA":
        return amount, ""
    if currency == "FMG":
        return amount / cur["FMG_per_MGA"], "FMG/5 (parite officielle)"
    rate = cur.get("MGA_per_EUR")
    if currency == "EUR" and rate:
        return amount * float(rate["rate"]), f"EUR x{rate['rate']} ({rate['date']}, {rate['source']})"
    if currency in ("XOF", "XAF") and rate:
        eur = amount / cur[f"{currency}_per_EUR"]
        return eur * float(rate["rate"]), f"{currency}->EUR parite fixe, EUR x{rate['rate']}"
    return None, f"pas de taux configure pour {currency}"
