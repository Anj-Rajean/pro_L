"""Règles de validation partagées (miroir de frontend/src/lib/validation.ts)."""

from __future__ import annotations

import re
import unicodedata

import phonenumbers
from email_validator import EmailNotValidError, validate_email

NAME_MAX = 80
PASSWORD_MAX = 128
DEFAULT_PASSWORD_MIN = 12

# Mots de passe trop courants refusés quelle que soit leur composition.
COMMON_PASSWORDS = frozenset(
    {
        "password1234",
        "motdepasse123",
        "azertyuiop12",
        "qwertyuiop12",
        "123456789012",
        "iolty1234567",
        "admin1234567",
        "bienvenue123",
        "welcome12345",
        "password123!",
        "motdepasse12",
        "azerty123456",
        "soleil123456",
        "madagascar12",
        "antananarivo",
    }
)

MADAGASCAR_REGIONS = (
    "Alaotra-Mangoro",
    "Amoron'i Mania",
    "Analamanga",
    "Analanjirofo",
    "Androy",
    "Anosy",
    "Atsimo-Andrefana",
    "Atsimo-Atsinanana",
    "Atsinanana",
    "Betsiboka",
    "Boeny",
    "Bongolava",
    "Diana",
    "Fitovinany",
    "Haute Matsiatra",
    "Ihorombe",
    "Itasy",
    "Melaky",
    "Menabe",
    "Sava",
    "Sofia",
    "Vakinankaratra",
    "Vatovavy",
)

_NAME_RE = re.compile(r"^[^\W\d_](?:[^\W\d_]|[ '\-’])*$")
_CONTROL_RE = re.compile(r"[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]")


def normalize_email(value: str) -> str:
    value = value.strip()
    if len(value) > 254:
        raise ValueError("Adresse email trop longue.")
    try:
        result = validate_email(value, check_deliverability=False)
    except EmailNotValidError as exc:
        raise ValueError("Adresse email invalide.") from exc
    return result.normalized.lower()


def clean_text(value: str, *, max_length: int, multiline: bool = False) -> str:
    """Normalise (NFC), retire les caractères de contrôle et les espaces superflus."""
    value = unicodedata.normalize("NFC", value)
    if any(unicodedata.category(c) == "Cf" for c in value):
        raise ValueError("Retirez les caractères de formatage invisibles.")
    if _CONTROL_RE.search(value):
        raise ValueError("Caractères de contrôle interdits.")
    if not multiline and ("\n" in value or "\r" in value):
        raise ValueError("Les retours à la ligne ne sont pas autorisés.")
    value = value.strip() if multiline else " ".join(value.split())
    if len(value) > max_length:
        raise ValueError(f"{max_length} caractères maximum.")
    return value


def validate_person_name(value: str) -> str:
    value = clean_text(value, max_length=NAME_MAX)
    if not value:
        raise ValueError("Ce champ est obligatoire.")
    if not _NAME_RE.match(value):
        raise ValueError("Seuls les lettres, espaces, apostrophes et tirets sont autorisés.")
    return value


def normalize_phone(value: str | None) -> str | None:
    if value is None or not value.strip():
        return None
    try:
        number = phonenumbers.parse(value, "MG")
    except phonenumbers.NumberParseException as exc:
        raise ValueError("Numéro de téléphone invalide.") from exc
    if not phonenumbers.is_valid_number(number):
        raise ValueError("Numéro de téléphone invalide.")
    return phonenumbers.format_number(number, phonenumbers.PhoneNumberFormat.E164)


def password_problems(
    password: str, *, email: str | None = None, min_length: int = DEFAULT_PASSWORD_MIN
) -> list[str]:
    problems: list[str] = []
    if len(password) < min_length:
        problems.append(f"Au moins {min_length} caractères.")
    if len(password) > PASSWORD_MAX:
        problems.append(f"{PASSWORD_MAX} caractères maximum.")
    if not re.search(r"[a-z]", password):
        problems.append("Au moins une lettre minuscule.")
    if not re.search(r"[A-Z]", password):
        problems.append("Au moins une lettre majuscule.")
    if not re.search(r"\d", password):
        problems.append("Au moins un chiffre.")
    lowered = password.lower()
    if lowered in COMMON_PASSWORDS:
        problems.append("Ce mot de passe est trop courant.")
    if email:
        local = email.split("@", 1)[0].lower()
        if len(local) >= 4 and local in lowered:
            problems.append("Le mot de passe ne doit pas contenir votre adresse email.")
    return problems


def validate_password(
    password: str, *, email: str | None = None, min_length: int = DEFAULT_PASSWORD_MIN
) -> str:
    problems = password_problems(password, email=email, min_length=min_length)
    if problems:
        raise ValueError(" ".join(problems))
    return password
