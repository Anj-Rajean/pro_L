"""Stockage sécurisé des photos de profil."""

from __future__ import annotations

import io
import re
import secrets
from pathlib import Path

from PIL import Image, ImageOps, UnidentifiedImageError

from app.core.config import get_settings
from app.core.errors import AppError

ALLOWED_FORMATS = {"JPEG", "PNG", "WEBP"}
MAX_PIXELS = 4096 * 4096
OUTPUT_SIZE = 512
KEY_RE = re.compile(r"^[A-Za-z0-9_-]{22,64}\.webp$")


def _directory() -> Path:
    path = Path(get_settings().upload_dir) / "avatars"
    path.mkdir(parents=True, exist_ok=True)
    return path


def _invalid(message: str) -> AppError:
    return AppError(422, "invalid_file", message, [{"field": "file", "message": message}])


def store(data: bytes) -> str:
    """Vérifie le contenu réel de l'image, la ré-encode en WebP carré et renvoie sa clé."""
    if len(data) > get_settings().avatar_max_bytes:
        raise _invalid("Image trop volumineuse (2 Mo maximum).")
    Image.MAX_IMAGE_PIXELS = MAX_PIXELS
    try:
        with Image.open(io.BytesIO(data)) as probe:
            if probe.format not in ALLOWED_FORMATS:
                raise _invalid("Formats acceptés : JPEG, PNG ou WebP.")
            probe.verify()
        with Image.open(io.BytesIO(data)) as source:
            oriented = ImageOps.exif_transpose(source).convert("RGB")
            square = ImageOps.fit(oriented, (OUTPUT_SIZE, OUTPUT_SIZE), Image.Resampling.LANCZOS)
            output = io.BytesIO()
            # Ré-encodage : supprime métadonnées EXIF et tout contenu caché.
            square.save(output, format="WEBP", quality=85, method=4)
    except AppError:
        raise
    # Pillow signale les PNG corrompus (CRC, données tronquées) par SyntaxError.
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
