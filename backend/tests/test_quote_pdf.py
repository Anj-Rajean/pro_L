"""Export PDF des devis : contenu, visibilité (pas d'IDOR) et formatage des montants."""

from __future__ import annotations

import base64
import re
import zlib
from decimal import Decimal
from typing import Any

from fastapi.testclient import TestClient

from app.quotes.pdf import format_ar, format_number
from tests.factories import API, auth_headers
from tests.test_workflow import LINES, Actors, actors, ok, sent_quote, to_feasible

__all__ = ["actors"]  # fixture réutilisée


def pdf_text(data: bytes) -> str:
    """Texte des flux de contenu du PDF (décompressés), décodé en cp1252 comme Helvetica."""
    chunks = []
    for match in re.finditer(rb"stream\r?\n(.*?)\s*endstream", data, re.S):
        raw = match.group(1).strip()
        if raw.endswith(b"~>"):  # ReportLab : ASCII85 puis Flate
            raw = zlib.decompress(base64.a85decode(raw[:-2]))
        chunks.append(raw.decode("cp1252", errors="replace"))
    return "\n".join(chunks)


def shown_strings(data: bytes) -> str:
    """Concatène les chaînes affichées par les opérateurs Tj (parenthèses PDF)."""
    text = pdf_text(data)
    parts = re.findall(r"\(((?:\\.|[^\\)])*)\)\s*Tj", text)

    def unescape(part: str) -> str:
        # Échappements PDF : octal (\\351 → é en cp1252) puis caractère littéral.
        part = re.sub(
            r"\\([0-7]{1,3})", lambda m: bytes([int(m.group(1), 8)]).decode("cp1252"), part
        )
        return re.sub(r"\\(.)", r"\1", part)

    return " ".join(unescape(p) for p in parts)


def compact(text: str) -> str:
    """ReportLab découpe les lignes mot à mot : on compare sans aucun espace."""
    return re.sub(r"\s+", "", text)


def test_format_number() -> None:
    assert format_number(Decimal("22522571.5")) == "22 522 571,5"
    assert format_number(65000) == "65 000"
    assert format_number(Decimal("250.5"), decimals=3) == "250,5"
    assert format_number(Decimal("-1234.567")) == "-1 234,57"
    assert format_ar(0) == "0 Ar"


def test_pdf_content_and_visibility(client: TestClient, actors: Actors, make_user: Any) -> None:
    did = to_feasible(client, actors)["id"]
    quote = sent_quote(client, actors, did)
    url = f"{API}/quotes/{quote['id']}/pdf"

    for headers in (actors.engineer, actors.client, actors.admin):
        response = client.get(url, headers=headers)
        assert response.status_code == 200, response.text
        assert response.headers["content-type"] == "application/pdf"
        assert response.headers["cache-control"] == "no-store"
        assert (
            response.headers["content-disposition"]
            == f'attachment; filename="{quote["reference"]}.pdf"'
        )
        assert response.content.startswith(b"%PDF-")

    shown = compact(shown_strings(client.get(url, headers=actors.client).content))
    assert quote["reference"] in shown
    assert "Transmisauclient" in shown
    assert compact(str(LINES[0]["designation"])) in shown
    assert "16282500Ar" in shown  # 250,5 × 65 000
    assert "22522571,5Ar" in shown  # total enregistré

    # Aucun accès pour un tiers (404, comme le détail) ni sans authentification.
    for headers in (
        auth_headers(client, make_user("CLIENT")),
        auth_headers(client, make_user("ENGINEER", with_mfa=True, verified=True)),
    ):
        assert client.get(url, headers=headers).status_code == 404
    assert client.get(url).status_code == 401


def test_draft_pdf_hidden_from_client_and_text_escaped(client: TestClient, actors: Actors) -> None:
    did = to_feasible(client, actors)["id"]
    quote = ok(client.post(f"{API}/demands/{did}/quotes", json={}, headers=actors.engineer), 201)
    hostile = '<b>Gras</b> & <font color="red">rouge</font>'
    ok(
        client.put(
            f"{API}/quotes/{quote['id']}",
            json={
                "valid_until": None,
                "notes": hostile,
                "lines": [{**LINES[0], "designation": "Œuvre « spéciale » – 1ʳᵉ"}],
            },
            headers=actors.engineer,
        )
    )
    url = f"{API}/quotes/{quote['id']}/pdf"
    assert client.get(url, headers=actors.client).status_code == 404
    response = client.get(url, headers=actors.engineer)
    assert response.status_code == 200
    shown = compact(shown_strings(response.content))
    assert "Brouillon(nontransmisauclient)" in shown
    # Le balisage saisi est affiché tel quel, jamais interprété.
    assert compact(hostile) in shown
    assert "Œuvre«spéciale»" in shown
