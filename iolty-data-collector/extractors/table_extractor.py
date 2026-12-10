"""Lecture des lignes de devis (DQE) dans le texte et dans les tableaux PyMuPDF.

Une ligne n'est retenue que si quantité × prix unitaire ≈ montant (écart ≤ 2 %) :
c'est ce contrôle qui choisit le bon découpage des nombres écrits avec des espaces
(« 1166,94 101 200,00 118 094 328 »).
"""
from __future__ import annotations

import re
from dataclasses import dataclass

import pymupdf as fitz

from processing.normalization import norm_unit

UNITS = r"m²|m2|m³|m3|ml|m|kg|t|u|U|ens|Ens|fft|Fft|ff|pce|pt|l|nb|unité|unite"
TOKEN = re.compile(r"^\d{1,3}(?:,\d+)?$|^\d+(?:[.,]\d+)?$")
LINE = re.compile(
    rf"^\s*(?P<code>[A-Z]?\d{{1,2}}(?:[-.]\d{{1,2}}){{0,3}})?\s*(?P<label>[A-Za-zÀ-ÿ'’(][^\n]*?)\s+"
    rf"(?P<unit>{UNITS})\.?\s+(?P<nums>[\d\s.,]+?)\s*$"
)
TOLERANCE = 0.02


@dataclass
class DqeLine:
    code: str | None
    label: str
    unit: str
    quantity: float
    unit_price: float
    amount: float
    page: int
    excerpt: str


def _num(tokens: list[str]) -> float | None:
    """Assemble des jetons en un nombre français (« 101 200,00 ») ; None si invalide."""
    if not tokens:
        return None
    if len(tokens) == 1:
        t = tokens[0]
        if not re.fullmatch(r"\d+(?:[.,]\d+)?", t):
            return None
        return float(t.replace(",", "."))
    head, *rest = tokens
    if not re.fullmatch(r"\d{1,3}", head):
        return None
    for i, t in enumerate(rest):
        last = i == len(rest) - 1
        if not (re.fullmatch(r"\d{3}", t) or (last and re.fullmatch(r"\d{3},\d+", t))):
            return None
    return float("".join(tokens).replace(",", "."))


def split_numbers(nums: str) -> tuple[float, float, float] | None:
    """Trouve (quantité, PU, montant) cohérents parmi les découpages possibles des jetons."""
    tokens = nums.replace(" ", " ").replace(" ", " ").split()
    if not 3 <= len(tokens) <= 12:
        return None
    best = None
    n = len(tokens)
    for i in range(1, n - 1):
        for j in range(i + 1, n):
            q, p, a = _num(tokens[:i]), _num(tokens[i:j]), _num(tokens[j:])
            if None in (q, p, a) or a <= 0 or q <= 0 or p <= 0:
                continue
            err = abs(q * p - a) / a
            if err <= TOLERANCE and (best is None or err < best[0]):
                best = (err, q, p, a)
    return best[1:] if best else None


def parse_text_lines(pages: list[str]) -> list[DqeLine]:
    out: list[DqeLine] = []
    for no, page in enumerate(pages, start=1):
        for raw in page.splitlines():
            m = LINE.match(raw)
            if not m:
                continue
            nums = split_numbers(m.group("nums"))
            if not nums:
                continue
            label = re.sub(r"\s+", " ", m.group("label")).strip()
            if len(label) < 3 or re.search(r"total|tva|montant", label, re.I):
                continue
            q, p, a = nums
            out.append(DqeLine(m.group("code"), label, norm_unit(m.group("unit")) or "", q, p, a, no,
                               raw.strip()))
    return out


def parse_tables(path: str, pages: list[int]) -> list[DqeLine]:
    """Lit les tableaux des pages indiquées (numérotées à partir de 1)."""
    out: list[DqeLine] = []
    with fitz.open(path) as pdf:
        for no in pages:
            if not 1 <= no <= pdf.page_count:
                continue
            try:
                tables = pdf[no - 1].find_tables()
            except Exception:
                continue
            for table in tables:
                for row in table.extract():
                    cells = [re.sub(r"\s+", " ", c or "").strip() for c in row]
                    line = _row_to_line(cells, no)
                    if line:
                        out.append(line)
    return out


def _row_to_line(cells: list[str], page: int) -> DqeLine | None:
    unit_idx = next((i for i, c in enumerate(cells) if re.fullmatch(UNITS, c)), None)
    if unit_idx is None or unit_idx == 0:
        return None
    nums = " ".join(c for c in cells[unit_idx + 1:] if c)
    split = split_numbers(nums)
    if not split:
        return None
    label = next((c for c in reversed(cells[:unit_idx]) if re.search(r"[A-Za-zÀ-ÿ]{3}", c)), None)
    if not label or re.search(r"total|tva|montant", label, re.I):
        return None
    code = cells[0] if re.fullmatch(r"[A-Z]?\d{1,2}(?:[-.]\d{1,2}){0,3}", cells[0]) else None
    q, p, a = split
    return DqeLine(code, label, norm_unit(cells[unit_idx]) or "", q, p, a, page, " | ".join(cells))


def merge(text_lines: list[DqeLine], table_lines: list[DqeLine]) -> list[DqeLine]:
    """Fusionne sans doublon (même page, même montant, même quantité)."""
    seen = {(d.page, round(d.amount), round(d.quantity, 2)) for d in text_lines}
    return text_lines + [d for d in table_lines
                         if (d.page, round(d.amount), round(d.quantity, 2)) not in seen]
