"""Import de PDF déjà présents sur le disque (archives locales, fichiers Scribd téléchargés à la main).

Manifeste facultatif (CSV) dans le dossier importé :
- documents.csv (format du script de téléchargement des mémoires) : fichier, titre, annee, source, pdf_url ;
- ou manifest.csv : fichier, url, titre, auteur, annee.
Sans manifeste, le lien du document est le chemin du fichier (file://...).
"""
from __future__ import annotations

import csv
from pathlib import Path

from collectors.files import InvalidPdf, store_pdf
from storage.database import Database, DocumentIn


def _manifest(folder: Path) -> dict[str, dict[str, str]]:
    rows: dict[str, dict[str, str]] = {}
    for name in ("documents.csv", "manifest.csv"):
        path = folder / name
        if path.exists():
            with open(path, encoding="utf-8", newline="") as fh:
                for row in csv.DictReader(fh):
                    if row.get("fichier"):
                        rows[row["fichier"]] = row
    return rows


def _year(value: str | None) -> int | None:
    try:
        y = int(str(value).strip()[:4])
        return y if 1900 <= y <= 2100 else None
    except (TypeError, ValueError):
        return None


def import_folder(db: Database, folder: Path, source: str, limit: int | None = None,
                  recursive: bool = True) -> dict[str, int]:
    folder = folder.resolve()
    stats = {"importes": 0, "doublons": 0, "deja_connus": 0, "invalides": 0}
    manifests: dict[Path, dict[str, dict[str, str]]] = {}
    pattern = "**/*.pdf" if recursive else "*.pdf"
    for pdf in sorted(folder.glob(pattern)):
        if limit is not None and stats["importes"] + stats["doublons"] >= limit:
            break
        if pdf.parent not in manifests:
            # Le manifeste est dans le dossier du PDF ou dans son parent (dossier/pdf/*.pdf).
            manifests[pdf.parent] = {**_manifest(pdf.parent.parent), **_manifest(pdf.parent)}
        meta = manifests[pdf.parent].get(pdf.name, {})
        url = meta.get("url") or meta.get("pdf_url") or meta.get("source") or pdf.as_uri()
        title = meta.get("titre")
        if title and title.startswith("http"):
            title = None  # le script d'origine a parfois mis l'URL dans le titre
        doc = DocumentIn(source=source, url=url, title=title or pdf.stem,
                         author=meta.get("auteur") or None, year=_year(meta.get("annee")),
                         download_url=meta.get("pdf_url") or None, query="import_local",
                         download_status="en_attente")
        doc_id, new = db.add_document(doc)
        if not new and db.document(doc_id)["download_status"] in ("telecharge", "doublon"):
            stats["deja_connus"] += 1
            continue
        try:
            status = store_pdf(db, doc_id, pdf.read_bytes(), None)
        except InvalidPdf as exc:
            db.update_document(doc_id, download_status="echec", error=str(exc))
            db.log_error(doc_id, "import", f"{pdf}: {exc}")
            stats["invalides"] += 1
            continue
        stats["importes" if status == "telecharge" else "doublons"] += 1
    return stats
