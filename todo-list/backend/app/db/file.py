"""Stockage JSON local. Le verrou protège les requêtes d'un même processus."""

import json
from pathlib import Path
from tempfile import NamedTemporaryFile
from threading import Lock

from pydantic import TypeAdapter, ValidationError

from app.todos.models import Todo

rows = TypeAdapter(list[Todo])


class StorageError(Exception):
    """Le fichier est illisible ou ne peut pas être écrit."""


class TodoFile:
    def __init__(self, path: Path):
        self.path = path
        self.lock = Lock()

    def read(self) -> list[Todo]:
        try:
            content = self.path.read_text(encoding="utf-8")
            items = rows.validate_json(content)
            # Un id absent ou dupliqué rendrait les modifications ambiguës.
            if len({t.id for t in items}) != len(items):
                raise StorageError
            return items
        except FileNotFoundError:
            return []
        except (OSError, UnicodeError, ValidationError) as exc:
            raise StorageError from exc

    def write(self, items: list[Todo]) -> None:
        # Remplacer le fichier seulement une fois le nouveau JSON entièrement écrit.
        temp = None
        try:
            self.path.parent.mkdir(parents=True, exist_ok=True)
            with NamedTemporaryFile(
                "w", dir=self.path.parent, encoding="utf-8", delete=False
            ) as stream:
                temp = Path(stream.name)
                json.dump(rows.dump_python(items), stream, ensure_ascii=False, indent=2)
                stream.write("\n")
            temp.replace(self.path)
        except OSError as exc:
            if temp:
                temp.unlink(missing_ok=True)
            raise StorageError from exc
