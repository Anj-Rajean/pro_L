"""Recherche CORE (agrégateur de dépôts en accès libre). Nécessite une clé gratuite.

La clé est lue dans la variable d'environnement CORE_API_KEY ; sans clé la source est ignorée.
"""
from __future__ import annotations

import os
from typing import Iterator

from collectors.base import PoliteClient
from storage.database import DocumentIn

API = "https://api.core.ac.uk/v3/search/works"


class MissingKey(Exception):
    pass


def to_document(work: dict, query: str) -> DocumentIn:
    url = (work.get("links") or [{}])[0].get("url") if work.get("links") else None
    url = url or f"https://core.ac.uk/works/{work['id']}"
    pdf = work.get("downloadUrl") or None
    lang = (work.get("language") or {}).get("code") if isinstance(work.get("language"), dict) else None
    return DocumentIn(
        source="core",
        source_id=str(work["id"]),
        url=url,
        title=work.get("title"),
        author="; ".join(a.get("name", "") for a in work.get("authors") or []) or None,
        year=work.get("yearPublished") if 1900 <= (work.get("yearPublished") or 0) <= 2100 else None,
        language=lang,
        description=(work.get("abstract") or "")[:4000] or None,
        query=query,
        download_url=pdf,
        license="open_access_core" if pdf else None,
        download_status="en_attente" if pdf else "indisponible",
    )


def search(client: PoliteClient, query: str, offset: int = 0,
           limit: int = 50) -> Iterator[tuple[list[DocumentIn], str | None]]:
    key = os.environ.get("CORE_API_KEY")
    if not key:
        raise MissingKey("CORE_API_KEY absente : source CORE ignorée")
    headers = {"Authorization": f"Bearer {key}"}
    while True:
        resp = client.get(API, params={"q": query, "limit": limit, "offset": offset},
                          headers=headers, check_robots=False)
        resp.raise_for_status()
        data = resp.json()
        docs = [to_document(w, query) for w in data.get("results", [])]
        offset += len(docs)
        more = docs and offset < int(data.get("totalHits", 0))
        yield docs, str(offset) if more else None
        if not more:
            return
