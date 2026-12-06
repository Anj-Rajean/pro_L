"""Photos de chantier : contenu vérifié, ré-encodé en WebP, métadonnées supprimées."""

from __future__ import annotations

import io
import re
import secrets
from pathlib import Path

from PIL import Image, ImageOps, UnidentifiedImageError

from app.core.config import get_settings
from app.core.errors import AppError

ALLOWED_FORMATS = {"JPEG", "PNG", "WEBP"}
MAX_BYTES = 8 * 1024 * 1024
MAX_PIXELS = 8192 * 8192
MAX_SIDE = 1600
KEY_RE = re.compile(r"^[A-Za-z0-9_-]{22,64}\.webp$")


def _directory() -> Path:
    path = Path(get_settings().upload_dir) / "chantiers"
    path.mkdir(parents=True, exist_ok=True)
    return path


def _invalid(message: str) -> AppError:
    return AppError(422, "invalid_file", message, [{"field": "file", "message": message}])


def store(data: bytes) -> str:
    if len(data) > MAX_BYTES:
        raise _invalid("Photo trop volumineuse (8 Mo maximum).")
    Image.MAX_IMAGE_PIXELS = MAX_PIXELS
    try:
        with Image.open(io.BytesIO(data)) as probe:
            if probe.format not in ALLOWED_FORMATS:
                raise _invalid("Formats acceptés : JPEG, PNG ou WebP.")
            probe.verify()
        with Image.open(io.BytesIO(data)) as source:
            image = ImageOps.exif_transpose(source).convert("RGB")
            image.thumbnail((MAX_SIDE, MAX_SIDE), Image.Resampling.LANCZOS)
            output = io.BytesIO()
            image.save(output, format="WEBP", quality=82, method=4)
    except AppError:
        raise
    except (UnidentifiedImageError, OSError, ValueError, SyntaxError, Image.DecompressionBombError):
        raise _invalid("Le fichier n'est pas une image valide.") from None
    key = f"{secrets.token_urlsafe(24)}.webp"
    (_directory() / key).write_bytes(output.getvalue())
    return key


def path_for(key: str) -> Path | None:
    if not KEY_RE.match(key):
        return None
    path = _directory() / key
    return path if path.is_file() else None


def delete(key: str | None) -> None:
    if key and KEY_RE.match(key):
        (_directory() / key).unlink(missing_ok=True)
