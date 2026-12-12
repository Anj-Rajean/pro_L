"""Chaque route reçoit une requête, appelle le service puis renvoie le résultat."""

from typing import Annotated

from fastapi import APIRouter, Depends

from app.core.config import DATA_FILE
from app.db.file import TodoFile

from . import service
from .models import Todo
from .schemas import TodoInput

router = APIRouter(prefix="/todos", tags=["Tâches"])
database = TodoFile(DATA_FILE)


def get_db() -> TodoFile:
    return database


# Les tests remplacent cette dépendance par un fichier temporaire.
Database = Annotated[TodoFile, Depends(get_db)]


@router.get("")
def index(db: Database) -> list[Todo]:
    return service.list_todos(db)


@router.post("", status_code=201)
def create(data: TodoInput, db: Database) -> Todo:
    return service.create(db, data)


@router.put("/{task_id}")
def update(task_id: str, data: TodoInput, db: Database) -> Todo:
    return service.update(db, task_id, data)


@router.delete("/{task_id}", status_code=204)
def delete(task_id: str, db: Database) -> None:
    service.delete(db, task_id)
