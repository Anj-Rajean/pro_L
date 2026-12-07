"""Markdown restreint des documents juridiques : titres, paragraphes, listes, gras et liens.

Aucun HTML n'est accepté. Ni l'interface (éléments React) ni le PDF n'interprètent de balise.
"""

from __future__ import annotations

import re
from collections.abc import Iterator
from dataclasses import dataclass
from typing import Literal

PLACEHOLDER = "À COMPLÉTER"
_HTML = re.compile(r"<\s*[/!?a-zA-Z]")
_LINK = re.compile(r"\[([^\]]*)\]\(([^)\s]*)\)")
_SAFE_URL = re.compile(r"^(https://|mailto:|tel:|/(?!/))[^\s\"'<>\\]*$")


@dataclass(frozen=True)
class Block:
    kind: Literal["h1", "h2", "h3", "p", "li"]
    text: str


def check(content: str) -> str:
    """Refuse le HTML et les liens dangereux (`javascript:`, `data:`, domaine sans protocole)."""
    if _HTML.search(content):
        raise ValueError("Les balises HTML ne sont pas autorisées : utilisez le format Markdown.")
    for match in _LINK.finditer(content):
        if not _SAFE_URL.match(match.group(2)):
            raise ValueError(
                "Lien non autorisé : seuls https://, mailto:, tel: et les chemins internes le sont."
            )
    return content


def blocks(content: str) -> Iterator[Block]:
    paragraph: list[str] = []

    def flush() -> Iterator[Block]:
        if paragraph:
            yield Block("p", " ".join(paragraph))
            paragraph.clear()

    for raw in content.splitlines():
        line = raw.strip()
        heading = re.match(r"^(#{1,3})\s+(.+)$", line)
        item = re.match(r"^[-*]\s+(.+)$", line)
        if heading:
            yield from flush()
            level = len(heading.group(1))
            yield Block("h1" if level == 1 else "h2" if level == 2 else "h3", heading.group(2))
        elif item:
            yield from flush()
            yield Block("li", item.group(1))
        elif line:
            paragraph.append(line)
        else:
            yield from flush()
    yield from flush()


def to_reportlab(text: str) -> str:
    """Texte échappé, puis seuls le gras et les liens contrôlés deviennent des balises."""
    import html

    escaped = html.escape(text, quote=True)
    escaped = re.sub(r"\*\*(.+?)\*\*", r"<b>\1</b>", escaped)
    return _LINK.sub(
        lambda m: f'<link href="{m.group(2)}" color="#0a7c6e">{m.group(1)}</link>', escaped
    )
