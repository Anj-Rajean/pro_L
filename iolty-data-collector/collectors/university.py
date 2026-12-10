"""Dépôts universitaires : moissonnage OAI-PMH (protocole fait pour la collecte automatique)
et vérification d'accès à la bibliothèque numérique de l'Université d'Antananarivo.

Les points OAI se déclarent dans config/sources.yaml ; seuls les dépôts vérifiés y figurent.
"""
from __future__ import annotations

import re
import xml.etree.ElementTree as ET
from typing import Iterator

import requests

from collectors.base import PoliteClient
from processing.normalization import norm_text
from storage.database import DocumentIn

NS = {"oai": "http://www.openarchives.org/OAI/2.0/",
      "dc": "http://purl.org/dc/elements/1.1/",
      "oai_dc": "http://www.openarchives.org/OAI/2.0/oai_dc/"}

TOPIC = re.compile(r"genie civil|batiment|btp|construction|maison|logement|beton arme|"
                   r"devis|metre|fondation|habitation|villa")


def check_access(client: PoliteClient, base_url: str) -> tuple[bool, str]:
    try:
        resp = client.get(base_url, check_robots=False)
        return resp.status_code < 400, f"HTTP {resp.status_code}"
    except requests.RequestException as exc:
        return False, f"inaccessible : {type(exc).__name__}"


def _record_to_doc(rec: ET.Element, endpoint: str) -> DocumentIn | None:
    md = rec.find("oai:metadata/oai_dc:dc", NS)
    if md is None:
        return None
    get = lambda tag: [e.text.strip() for e in md.findall(f"dc:{tag}", NS) if e.text]  # noqa: E731
    title = " ".join(get("title")) or None
    text = norm_text(" ".join([title or "", *get("subject"), *get("description")]))
    if not TOPIC.search(text):
        return None
    ids = get("identifier")
    url = next((i for i in ids if i.startswith("http")), None)
    if not url:
        return None
    pdf = next((i for i in ids if i.lower().endswith(".pdf")), None)
    years = [int(m) for d in get("date") for m in re.findall(r"\b(19\d\d|20\d\d)\b", d)]
    return DocumentIn(
        source="oai:" + endpoint,
        url=url,
        title=title,
        author="; ".join(get("creator")) or None,
        year=min(years) if years else None,
        language=(get("language") or [None])[0],
        description=" ".join(get("description"))[:4000] or None,
        query="oai_dc",
        download_url=pdf,
        license=(get("rights") or [None])[0],
        download_status="en_attente" if pdf else "indisponible",
    )


def harvest(client: PoliteClient, endpoint: str,
            token: str | None = None) -> Iterator[tuple[list[DocumentIn], str | None]]:
    params = {"verb": "ListRecords", "resumptionToken": token} if token else \
        {"verb": "ListRecords", "metadataPrefix": "oai_dc"}
    while True:
        resp = client.get(endpoint, params=params)
        resp.raise_for_status()
        root = ET.fromstring(resp.content)
        docs = [d for r in root.iterfind(".//oai:record", NS) if (d := _record_to_doc(r, endpoint))]
        tok = root.find(".//oai:resumptionToken", NS)
        nxt = tok.text.strip() if tok is not None and tok.text else None
        yield docs, nxt
        if not nxt:
            return
        params = {"verb": "ListRecords", "resumptionToken": nxt}
