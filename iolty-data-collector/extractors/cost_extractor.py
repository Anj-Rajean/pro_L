"""Extraction des données ML01 (coût global) d'un document.

Rien n'est inventé : un champ non trouvé reste vide. Chaque valeur garde sa page et son extrait.
"""
from __future__ import annotations

import re
from typing import Any

from processing.normalization import NUMBER, detect_currency, norm_text, parse_number, to_mga

AMOUNT = rf"((?:{NUMBER})(?:\s+\d{{3}})*(?:,\d+)?)"
TOTAL_PATTERNS = {
    "cost_ttc": [r"total (?:general )?t\.?t\.?c\.?", r"montant (?:total )?t\.?t\.?c\.?",
                 r"net a payer", r"cout total (?:du projet|des travaux)? ?(?:ttc)?"],
    "cost_ht": [r"total (?:general )?(?:hors (?:tva|taxes?)|h\.?t\.?)", r"montant (?:total )?h\.?t\.?",
                r"total general(?! ttc)"],
    "tax_amount": [r"^(?:montant (?:de la )?)?t\.?v\.?a\.? ?(?:\(?\d{1,2}(?:[.,]\d+)? ?%\)?)?"],
}
SURFACE_PATTERNS = {
    "surface_m2": [r"surface (?:totale )?(?:batie|construite|de plancher|hors (?:d')?oeuvre(?: brute| nette)?)",
                   r"shob|shon", r"surface totale"],
    "habitable_area_m2": [r"surface habitable"],
    "footprint_area_m2": [r"emprise au sol", r"surface au sol"],
    "land_area_m2": [r"surface du terrain", r"superficie du terrain", r"terrain d'une (?:surface|superficie) de"],
}
BUILDING_TYPES = [
    ("maison individuelle", r"maison individuelle|maison d'habitation|habitation individuelle"),
    ("villa", r"\bvilla\b"),
    ("immeuble d'habitation", r"immeuble (?:d'habitation|d'appartements|residentiel)|appartements"),
    ("logement social", r"logements? sociaux|logement social"),
    ("batiment administratif", r"batiment administratif|a usage de bureaux?|immeuble de bureaux"),
    # « École Supérieure Polytechnique » figure en en-tête de chaque page : pas « école » seul.
    ("batiment scolaire", r"batiment scolaire|salles? de classe|lycee|college|ecole (?:primaire|secondaire)|"
                          r"usage (?:scolaire|d'ecole)|bloc pedagogique"),
    ("batiment hospitalier", r"hopital|centre de sante|\bchu\b"),
]
STRUCTURE = [("beton arme", r"(?:ossature|structure) (?:en )?beton arme|poteaux[- ]poutres"),
             ("bois", r"(?:ossature|structure|maison) (?:en )?bois"),
             ("metallique", r"(?:charpente|ossature|structure) metallique"),
             ("maconnerie porteuse", r"(?:murs? porteurs?|maconnerie porteuse)")]
FOUNDATION = [("semelles isolees", r"semelles? isolees?"), ("semelles filantes", r"semelles? filantes?"),
              ("radier", r"\bradier\b"), ("pieux", r"\bpieux\b")]
WALLS = [("brique", r"\bbriques?\b"), ("parpaing", r"\bparpaings?\b|agglos?\b|agglomeres?"),
         ("bois", r"\bplanches?\b|bardage"), ("moellon", r"\bmoellons?\b")]
ROOF = [("toiture terrasse", r"toiture[- ]terrasse|terrasse inaccessible|dalle de couverture"),
        ("toiture inclinee", r"toiture (?:a|en) (?:deux|quatre|2|4) (?:pans|versants)|charpente")]
ROOF_MAT = [("tole", r"\btoles?\b"), ("tuile", r"\btuiles?\b"), ("beton", r"dalle (?:de couverture|terrasse)")]
COST_KIND = [("cout_constate", r"decompte (?:general )?definitif|cout reel|depenses? reelles?|cout constate"),
             ("devis_contractuel", r"\bmarche\b.*\bnotifie|contrat de travaux|devis (?:signe|accepte)"),
             ("estimation", r"devis (?:quantitatif )?estimatif|estimation|\bdqe\b")]


def _lines(pages: list[str]):
    for no, page in enumerate(pages, start=1):
        for line in page.splitlines():
            yield no, line


def _amount_after(label_re: str, pages: list[str]) -> tuple[float, int, str] | None:
    """Dernier montant écrit sur la même ligne qu'un libellé de total (le plus grand en cas de doublon)."""
    found: list[tuple[float, int, str]] = []
    for no, line in _lines(pages):
        ln = norm_text(line)
        m = re.search(label_re, ln)
        if not m or len(ln) > 160:
            continue
        rest = ln[m.end():]
        nums = re.findall(r"\d[\d\s.,]*\d|\d", rest)
        nums = [n for n in nums if not re.fullmatch(r"\d{1,2}", n.strip())]  # ex. « TVA 20 % »
        if not nums:
            continue
        value = parse_number(re.sub(r"\s+", " ", nums[-1].strip()))
        if value and value >= 1000:
            found.append((value, no, line.strip()))
    if not found:
        return None
    return max(found, key=lambda f: f[0])


def _first_match(options, text: str) -> str | None:
    best, best_n = None, 0
    for label, pat in options:
        n = len(re.findall(pat, text))
        if n > best_n:
            best, best_n = label, n
    return best


def _surface(patterns: list[str], pages: list[str]) -> tuple[float, int, str] | None:
    for no, line in _lines(pages):
        ln = norm_text(line)
        for pat in patterns:
            m = re.search(pat + r"[^0-9\n]{0,40}?(" + NUMBER + r")\s*(?:m2|m²|m\s*2)", ln)
            if m:
                v = parse_number(m.group(1))
                if v and 5 <= v <= 100000:
                    return v, no, line.strip()
    return None


def num_floors(title: str, text_norm: str) -> tuple[int | None, str]:
    for src, txt in (("titre", norm_text(title or "")), ("texte", text_norm)):
        levels = [int(x) for x in re.findall(r"\br ?\+ ?(\d{1,2})\b", txt)]
        if levels:
            # Le niveau le plus cité ; dans le titre, la première mention.
            n = levels[0] if src == "titre" else max(set(levels), key=levels.count)
            return n + 1, f"R+{n} ({src})"
        if src == "titre" and re.search(r"plain[- ]pied|rez[- ]de[- ]chaussee seul", txt):
            return 1, "plain-pied (titre)"
    return None, ""


def extract(pages: list[str], title: str, doc_country: str | None, doc_year: int | None
            ) -> tuple[dict[str, Any], dict[str, Any]]:
    """Renvoie (champs ML01, trace {champ: (page, extrait)})."""
    text_n = norm_text("\n".join(pages))
    rec: dict[str, Any] = {}
    trace: dict[str, Any] = {}
    for field, pats in TOTAL_PATTERNS.items():
        for pat in pats:
            hit = _amount_after(pat, pages)
            if hit:
                rec[field], trace[field] = hit[0], (hit[1], hit[2])
                break
    # Montant total TTC = HT + TVA quand seuls HT et TVA sont écrits.
    if "cost_ttc" not in rec and "cost_ht" in rec and "tax_amount" in rec:
        rec["cost_ttc"] = rec["cost_ht"] + rec["tax_amount"]
        trace["cost_ttc"] = ("calcul", "HT + TVA")
    # Une « TVA » plus grande que le HT est une mauvaise lecture : on l'écarte.
    if rec.get("tax_amount") and rec.get("cost_ht") and rec["tax_amount"] >= rec["cost_ht"]:
        rec.pop("tax_amount")
        trace.pop("tax_amount", None)
    page_ref = trace.get("cost_ttc") or trace.get("cost_ht")
    if page_ref and page_ref[0] != "calcul":
        ctx = "\n".join(pages[max(0, page_ref[0] - 3):page_ref[0]])
        rec["currency"] = detect_currency(ctx) or detect_currency("\n".join(pages))
    for field, pats in SURFACE_PATTERNS.items():
        hit = _surface(pats, pages)
        if hit:
            rec[field], trace[field] = hit[0], (hit[1], hit[2])
    floors, how = num_floors(title, text_n)
    if floors:
        rec["num_floors"], trace["num_floors"] = floors, ("", how)
    rec["building_type"] = _first_match(BUILDING_TYPES, norm_text(title or "")) or \
        _first_match(BUILDING_TYPES, text_n)
    rec["structure_type"] = _first_match(STRUCTURE, text_n)
    rec["foundation_type"] = _first_match(FOUNDATION, text_n)
    rec["wall_material"] = _first_match(WALLS, text_n)
    rec["roof_type"] = _first_match(ROOF, text_n)
    rec["roof_material"] = _first_match(ROOF_MAT, text_n)
    rec["cost_kind"] = _first_match(COST_KIND, text_n)
    rec["country"] = doc_country
    rec["document_year"] = doc_year
    m = re.search(r"(?:prix|bordereau)[^.\n]{0,40}(?:annee|de l'annee|en|du mois de [a-z]+) (20\d\d|19\d\d)", text_n)
    if m:
        rec["price_year"] = int(m.group(1))
    if rec.get("cost_ttc") or rec.get("cost_ht"):
        rec["cost_scope"] = "total_devis" if trace.get("cost_ttc", ("",))[0] != "calcul" else "ht_plus_tva"
        base = rec.get("cost_ttc") or rec.get("cost_ht")
        rec["cost_mga"], rec["conversion"] = to_mga(base, rec.get("currency"))
        surface = rec.get("surface_m2")
        if rec.get("cost_mga") and surface:
            rec["cost_per_m2"] = round(rec["cost_mga"] / surface, 2)
    return {k: v for k, v in rec.items() if v not in (None, "")}, trace
