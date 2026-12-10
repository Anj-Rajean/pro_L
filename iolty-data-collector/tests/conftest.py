import sys
import warnings
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))
warnings.filterwarnings("ignore", category=FutureWarning)

import fitz  # noqa: E402

from storage.database import Database  # noqa: E402


@pytest.fixture
def tmp_data(tmp_path, monkeypatch):
    """Redirige le dossier data/ vers un dossier temporaire (les vraies données ne sont pas touchées)."""
    import collectors.files
    import extractors.document
    import processing.export

    data = tmp_path / "data"
    for mod in (collectors.files, extractors.document, processing.export):
        monkeypatch.setattr(mod, "DATA", data)
    monkeypatch.setattr(collectors.files, "DATA", data)
    return data


@pytest.fixture
def db():
    d = Database(":memory:")
    yield d
    d.close()


def make_pdf(path: Path, pages: list[str]) -> bytes:
    """PDF de test minimal (contenu écrit par le test, pas une donnée collectée)."""
    pdf = fitz.open()
    for text in pages:
        page = pdf.new_page()
        y = 50
        for line in text.splitlines():
            page.insert_text((40, y), line, fontsize=8)
            y += 11
    content = pdf.tobytes()
    pdf.close()
    if path:
        path.write_bytes(content)
    return content
