"""Recherche OpenAlex (API publique). Le téléchargement n'est proposé que pour les PDF en accès libre.

Sans clé, OpenAlex accorde un petit budget quotidien partagé : la clé facultative est lue
dans la variable d'environnement OPENALEX_API_KEY (jamais dans le code).
"""
from __future__ import annotations

import os
from typing import Iterator

from collectors.base import PoliteClient
from storage.database import DocumentIn

SELECT = ("id,title,publication_year,language,authorships,abstract_inverted_index,"
          "best_oa_location,open_access,primary_location,type")


def _abstract(inv: dict | None) -> str | None:
    if not inv:
        return None
    words: dict[int, str] = {}
    for word, positions in inv.items():
        for p in positions:
            words[p] = word
    return " ".join(words[i] for i in sorted(words))[:4000]


def to_document(work: dict, query: str) -> DocumentIn:
    oa = work.get("best_oa_location") or {}
    primary = work.get("primary_location") or {}
    url = oa.get("landing_page_url") or primary.get("landing_page_url") or work["id"]
    authors = [a.get("author", {}).get("display_name") for a in work.get("authorships") or []]
    pdf = oa.get("pdf_url") if (work.get("open_access") or {}).get("is_oa") else None
    return DocumentIn(
        source="openalex",
        source_id=work["id"],
        url=url,
        title=work.get("title"),
        author="; ".join(a for a in authors if a) or None,
        year=work.get("publication_year"),
        language=work.get("language"),
        description=_abstract(work.get("abstract_inverted_index")),
        query=query,
        download_url=pdf,
        license=oa.get("license") or (work.get("open_access") or {}).get("oa_status"),
        download_status="en_attente" if pdf else "indisponible",
    )


def search(client: PoliteClient, query: str, cursor: str | None = "*",
           per_page: int = 50) -> Iterator[tuple[list[DocumentIn], str | None]]:
    """Itère sur les pages de résultats ; renvoie (documents, curseur suivant)."""
    params = {"search": query, "per-page": per_page, "select": SELECT, "cursor": cursor or "*"}
    key = os.environ.get("OPENALEX_API_KEY")
    if key:
        params["api_key"] = key
    while True:
        resp = client.get("https://api.openalex.org/works", params=params, check_robots=False)
        resp.raise_for_status()
        data = resp.json()
        docs = [to_document(w, query) for w in data.get("results", [])]
        nxt = data.get("meta", {}).get("next_cursor")
        yield docs, nxt
        if not nxt or not docs:
            return
        params["cursor"] = nxt
