"""Journalisation applicative avec masquage des données sensibles."""

from __future__ import annotations

import logging
import re

_SENSITIVE = re.compile(
    r"(?i)(password|mot_de_passe|token|secret|code|authorization|cookie)(\"?\s*[:=]\s*\"?)([^\s\",}]+)"
)


class RedactingFilter(logging.Filter):
    def filter(self, record: logging.LogRecord) -> bool:
        message = record.getMessage()
        redacted = _SENSITIVE.sub(r"\1\2[MASQUÉ]", message)
        if redacted != message:
            record.msg = redacted
            record.args = None
        return True


def configure_logging() -> None:
    handler = logging.StreamHandler()
    handler.setFormatter(logging.Formatter("%(asctime)s %(levelname)s %(name)s %(message)s"))
    handler.addFilter(RedactingFilter())
    root = logging.getLogger("iolty")
    root.handlers = [handler]
    root.setLevel(logging.INFO)
    root.propagate = False
