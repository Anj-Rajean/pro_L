"""Contrat des données entre le navigateur et l'API."""

from pydantic import BaseModel, ConfigDict, Field


class TodoInput(BaseModel):
    # Refuser les champs inconnus empêche notamment le client de choisir un id.
    model_config = ConfigDict(str_strip_whitespace=True, extra="forbid", strict=True)
    title: str = Field(min_length=1, max_length=120)
    done: bool = False
