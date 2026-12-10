"""Enregistrement d'un PDF : contrôle d'intégrité, empreinte SHA-256, détection des doublons."""
from __future__ import annotations

import hashlib
import re
from pathlib import Path

import pymupdf as fitz

from settings import DATA, countries, settings
from storage.database import Database


class InvalidPdf(Exception):
    pass


def check_pdf(content: bytes) -> int:
    """Vérifie qu'un contenu est un PDF lisible ; renvoie le nombre de pages."""
    if not content.startswith(b"%PDF"):
        raise InvalidPdf("le fichier n'est pas un PDF (signature %PDF absente)")
    max_mb = settings()["max_pdf_mb"]
    if len(content) > max_mb * 1024 * 1024:
        raise InvalidPdf(f"fichier de plus de {max_mb} Mo")
    try:
        with fitz.open(stream=content, filetype="pdf") as pdf:
            if pdf.needs_pass:
                raise InvalidPdf("PDF protégé par mot de passe")
            if pdf.page_count == 0:
                raise InvalidPdf("PDF sans page")
            return pdf.page_count
    except InvalidPdf:
        raise
    except Exception as exc:  # PDF corrompu
        raise InvalidPdf(f"PDF illisible : {exc}") from exc


def _country_from_pdf(content: bytes) -> str | None:
    from processing.scoring import detect_country

    with fitz.open(stream=content, filetype="pdf") as pdf:
        text = " ".join(pdf[i].get_text() for i in range(min(pdf.page_count, 15)))
    return detect_country(text)


def folder_for(country: str | None) -> str:
    c = countries()
    if country == c["madagascar"]["name"]:
        return "madagascar"
    if country in {a["name"] for a in c["africa"]}:
        return "africa"
    return "autres"


def store_pdf(db: Database, doc_id: int, content: bytes, country: str | None) -> str:
    """Enregistre le PDF d'un document. Renvoie le statut final (telecharge ou doublon)."""
    pages = check_pdf(content)
    sha = hashlib.sha256(content).hexdigest()
    dup = db.find_by_sha(sha, exclude_id=doc_id)
    if dup:
        db.update_document(doc_id, download_status="doublon", sha256=sha, duplicate_of=dup["id"],
                           size_bytes=len(content), pages=pages, file_path=dup["file_path"])
        return "doublon"
    doc = db.document(doc_id)
    if country is None:
        country = _country_from_pdf(content) or doc["country"]
        if country:
            db.update_document(doc_id, country=country)
    slug = re.sub(r"[^a-z0-9]+", "-", (doc["title"] or "document").lower())[:50].strip("-")
    target = DATA / "documents" / folder_for(country) / f"{doc_id:05d}_{slug}_{sha[:10]}.pdf"
    target.parent.mkdir(parents=True, exist_ok=True)
    target.write_bytes(content)
    db.update_document(doc_id, download_status="telecharge", sha256=sha, size_bytes=len(content),
                       pages=pages, file_path=str(target.relative_to(DATA.parent)), error=None)
    return "telecharge"


def resolve(path_str: str) -> Path:
    p = Path(path_str)
    return p if p.is_absolute() else DATA.parent / p
