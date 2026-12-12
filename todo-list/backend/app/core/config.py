"""Le chemin part du fichier Python, quel que soit le dossier du terminal."""

import os
from pathlib import Path

ROOT = Path(__file__).resolve().parents[3]
DATA_FILE = Path(os.getenv("TODO_FILE", ROOT / "data" / "todos.json"))
WEB_DIR = ROOT / "frontend" / "dist"
