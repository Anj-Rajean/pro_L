"""Une tâche enregistrée possède un identifiant stable, même après renommage."""

from pydantic import Field

from .schemas import TodoInput


class Todo(TodoInput):
    id: str = Field(pattern=r"^[a-zA-Z0-9_-]+$")
