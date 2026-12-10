"""Extraction du texte page par page (PyMuPDF) et repérage des sections.

L'OCR n'est tenté que pour les pages sans couche texte exploitable, et seulement si
Tesseract est installé ; sinon la page est signalée « ocr_indisponible ».
"""
from __future__ import annotations

import re
import shutil
from dataclasses import dataclass, field

import pymupdf as fitz

from processing.normalization import norm_text
from settings import settings

SECTIONS: dict[str, str] = {
    "presentation_projet": r"presentation (?:du|generale du) projet",
    "caracteristiques_batiment": r"caracteristiques (?:du|des) (?:batiment|ouvrage|projet)",
    "etude_architecturale": r"etude architecturale|conception architecturale",
    "etude_geotechnique": r"etude geotechnique|reconnaissance (?:du sol|geotechnique)",
    "etude_fondations": r"etude (?:des|de la) fondations?|dimensionnement des fondations",
    "etude_structure": r"etude (?:de la )?structure|calcul (?:de la )?structure|descente de charges?",
    "metre": r"\bavant[- ]metre\b|\bmetre\b",
    "dqe": r"devis quantitatif(?: et)? estimatif|\bd\.?q\.?e\.?\b",
    "sous_detail_prix": r"sous[- ]details? (?:des |de )?prix",
    "quantites_materiaux": r"quantites? de materiaux|besoins? en materiaux|recapitulatif des materiaux",
    "planning": r"planning|diagramme de gantt|ordonnancement",
    "duree_construction": r"duree (?:des travaux|de construction|d'execution)|delai d'execution",
    "etude_financiere": r"etude financiere|evaluation financiere|etude economique",
    "cout_global": r"cout (?:global|total)|montant total|total general",
}


@dataclass
class PdfText:
    pages: list[str]
    text_layer: str                     # natif, ocr, partiel, ocr_indisponible
    ocr_pages: list[int] = field(default_factory=list)
    sections: dict[str, list[int]] = field(default_factory=dict)

    @property
    def text(self) -> str:
        return "\n".join(self.pages)


def layout_text(page) -> str:
    """Texte ligne par ligne selon la position des mots : une ligne de tableau reste une ligne.

    PyMuPDF rend chaque cellule comme un bloc séparé ; on regroupe les mots dont le centre
    vertical est proche, puis on les ordonne de gauche à droite (écart large -> deux espaces).
    """
    words = page.get_text("words")  # x0, y0, x1, y1, mot, bloc, ligne, n
    if not words:
        return ""
    words.sort(key=lambda w: ((w[1] + w[3]) / 2, w[0]))
    lines: list[list] = []
    for w in words:
        yc = (w[1] + w[3]) / 2
        h = max(w[3] - w[1], 1)
        if lines and abs(lines[-1][0] - yc) <= h * 0.45:
            lines[-1][1].append(w)
        else:
            lines.append([yc, [w]])
    out = []
    for _, ws in lines:
        ws.sort(key=lambda w: w[0])
        parts, prev = [], None
        for w in ws:
            if prev is not None:
                gap = w[0] - prev[2]
                parts.append("    " if gap > (prev[3] - prev[1]) * 1.5 else " ")
            parts.append(w[4])
            prev = w
        out.append("".join(parts))
    return "\n".join(out)


def ocr_available() -> bool:
    return shutil.which("tesseract") is not None


def extract_text(path: str) -> PdfText:
    min_chars = settings()["min_text_chars_per_page"]
    pages: list[str] = []
    weak: list[int] = []
    with fitz.open(path) as pdf:
        for i, page in enumerate(pdf):
            txt = layout_text(page)
            if len(txt.strip()) < min_chars:
                weak.append(i)
            pages.append(txt)
        ocr_pages: list[int] = []
        if weak and ocr_available():
            for i in weak:
                try:
                    tp = pdf[i].get_textpage_ocr(language="fra+eng", dpi=200, full=True)
                    pages[i] = pdf[i].get_text("text", textpage=tp)
                    ocr_pages.append(i)
                except Exception:  # langue absente, page illisible
                    continue
    if not weak:
        layer = "natif"
    elif len(weak) == len(pages):
        layer = "ocr" if ocr_pages else "ocr_indisponible"
    else:
        layer = "partiel"
    result = PdfText(pages=pages, text_layer=layer, ocr_pages=ocr_pages)
    result.sections = find_sections(pages)
    return result


def find_sections(pages: list[str]) -> dict[str, list[int]]:
    """Pages (numérotées à partir de 1) où une section apparaît comme titre (ligne courte)."""
    found: dict[str, list[int]] = {}
    for no, page in enumerate(pages, start=1):
        for line in page.splitlines():
            line_n = norm_text(line)
            if not line_n or len(line_n) > 90:
                continue
            for name, pat in SECTIONS.items():
                if re.search(pat, line_n):
                    found.setdefault(name, [])
                    if no not in found[name]:
                        found[name].append(no)
    return found
