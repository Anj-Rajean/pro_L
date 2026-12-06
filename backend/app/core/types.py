"""Types numériques partagés : décimaux en base, nombres JSON dans l'API."""

from __future__ import annotations

from decimal import Decimal
from typing import Annotated

from pydantic import PlainSerializer

# Les montants (Ariary, au plus 15 chiffres) restent exacts dans un double IEEE 754.
Num = Annotated[Decimal, PlainSerializer(float, return_type=float, when_used="json")]
