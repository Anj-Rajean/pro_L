"""Quantités de matériaux.

- ML03 : quantités globales, lues dans les pages « quantités / récapitulatif des matériaux ».
- ML06 : quantités par unité d'ouvrage, lues dans les sous-détails de prix, rattachées à la
  dernière tâche identifiée au-dessus (rattachement fragile : toujours « à vérifier »).
Les dosages (« 350 kg/m3 ») ne sont pas des quantités et sont ignorés.
"""
from __future__ import annotations

import re

from extractors.task_extractor import task_for
from processing.normalization import NUMBER, norm_text, parse_number, to_base_quantity

MATERIALS = [
    ("ciment", r"\bciment\b"),
    ("sable", r"\bsable\b"),
    ("gravier", r"\bgravillons?\b|\bgravier\b|\bconcasse\b"),
    ("acier", r"\bacier\b|\barmatures?\b|\bfer (?:rond|ha|tor)\b"),
    ("brique", r"\bbriques?\b"),
    ("parpaing", r"\bparpaings?\b|\bagglos?\b"),
    ("bois", r"\bbois\b|\bmadriers?\b|\bplanches?\b"),
    ("carrelage", r"\bcarreaux\b|\bcarrelage\b"),
    ("peinture", r"\bpeinture\b"),
    ("eau", r"\beau\b"),
    ("couverture", r"\btoles?\b|\btuiles?\b"),
]
EXPECTED_UNITS = {"ciment": {"kg"}, "sable": {"m3"}, "gravier": {"m3"}, "acier": {"kg"},
                  "brique": {"u"}, "parpaing": {"u"}, "bois": {"m3"}, "carrelage": {"m2"},
                  "peinture": {"l", "kg"}, "eau": {"l"}, "couverture": {"m2", "u"}}
QTY = re.compile(rf"({NUMBER})\s*(kg|tonnes?|t|sacs?|m3|m³|m2|m²|litres?|l|u|unites?|briques?)\b")
DOSAGE = re.compile(r"kg ?/ ?m3|kg/m³|dose|dosage|/m2|/ml|par m")


def _material(line_n: str) -> str | None:
    for name, pat in MATERIALS:
        if re.search(pat, line_n):
            return name
    return None


def _quantity(line_n: str, material: str) -> tuple[float, str, str] | None:
    if DOSAGE.search(line_n):
        return None
    m = None
    for m in QTY.finditer(line_n):
        pass  # la dernière quantité de la ligne est la plus souvent la quantité totale
    if not m:
        return None
    unit = m.group(2)
    unit = {"briques": "u", "brique": "u", "unites": "u", "unite": "u"}.get(unit, unit)
    q = parse_number(m.group(1))
    if q is None or q <= 0:
        return None
    qty, base_unit, conv = to_base_quantity(q, unit, material)
    if base_unit not in EXPECTED_UNITS[material]:
        return None
    return qty, base_unit, conv


def global_materials(pages: list[str], material_pages: list[int]) -> list[dict]:
    out: dict[str, dict] = {}
    for no in material_pages:
        if not 1 <= no <= len(pages):
            continue
        for raw in pages[no - 1].splitlines():
            line = norm_text(raw)
            if len(line) > 140:
                continue
            mat = _material(line)
            if not mat:
                continue
            q = _quantity(line, mat)
            if q and mat not in out:  # première occurrence : évite de cumuler des doublons
                out[mat] = {"material": mat, "quantity": q[0], "unit": q[1], "conversion": q[2],
                            "page": no, "excerpt": raw.strip()}
    return list(out.values())


def per_task_materials(pages: list[str], detail_pages: list[int]) -> list[dict]:
    out = []
    for no in detail_pages:
        if not 1 <= no <= len(pages):
            continue
        current = None
        for raw in pages[no - 1].splitlines():
            line = norm_text(raw)
            if not line or len(line) > 140:
                continue
            mat = _material(line)
            q = _quantity(line, mat) if mat else None
            if q is None:
                task = task_for(line, None) if len(line) < 90 else None
                if task:
                    current = task
                continue
            if current:
                out.append({"task_code": current[0], "task_name": current[1], "material": mat,
                            "quantity": q[0], "unit": q[1], "conversion": q[2], "page": no,
                            "excerpt": raw.strip(), "basis": "sous_detail_prix"})
    return out
