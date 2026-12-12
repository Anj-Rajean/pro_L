"""Règles de la liste, indépendantes du protocole HTTP."""

from uuid import uuid4

from app.db.file import TodoFile

from .models import Todo
from .schemas import TodoInput


class TodoNotFound(Exception):
    pass


def list_todos(db: TodoFile) -> list[Todo]:
    return db.read()


def create(db: TodoFile, data: TodoInput) -> Todo:
    task = Todo(id=str(uuid4()), **data.model_dump())
    # Une seule requête à la fois peut effectuer la séquence lire → modifier → écrire.
    with db.lock:
        items = db.read()
        items.insert(0, task)
        db.write(items)
    return task


def find_index(items: list[Todo], task_id: str) -> int:
    for index, item in enumerate(items):
        if item.id == task_id:
            return index
    raise TodoNotFound


def update(db: TodoFile, task_id: str, data: TodoInput) -> Todo:
    with db.lock:
        items = db.read()
        index = find_index(items, task_id)
        task = Todo(id=task_id, **data.model_dump())
        items[index] = task
        db.write(items)
    return task


def delete(db: TodoFile, task_id: str) -> None:
    with db.lock:
        items = db.read()
        del items[find_index(items, task_id)]
        db.write(items)
