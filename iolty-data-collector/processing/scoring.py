"""Score de pertinence sur 100, pays et catégorie d'un document.

Le même barème s'applique aux métadonnées (titre, résumé) et au texte complet :
le score « métadonnées » et le score « document » sont stockés séparément.
"""
from __future__ import annotations

import re

from processing.normalization import norm_text
from settings import countries

CRITERIA: list[tuple[str, int, list[str]]] = [
    ("madagascar", 25, []),  # pays détecté via countries.yaml
    ("residentiel", 20, [r"maison individuelle", r"\bvilla\b", r"\blogements?\b", r"\bhabitations?\b",
                         r"\br ?\+ ?[1-5]\b", r"residentiel", r"immeuble d'habitation", r"\bduplex\b",
                         r"appartements?"]),
    ("dqe", 20, [r"devis quantitatif", r"quantitatif et estimatif", r"\bdqe\b", r"bordereau des prix",
                 r"\bmetre\b", r"avant[- ]metre"]),
    ("couts", 15, [r"\bmontant\b", r"prix unitaire", r"\bp\.?u\.?\b", r"cout (?:global|total|des travaux)",
                   r"\bttc\b", r"\bht\b", r"\bariary\b", r"\bfcfa\b"]),
    ("quantites_materiaux", 10, [r"\bciment\b", r"\bsable\b", r"\bgravillons?\b", r"\bgravier\b",
                                 r"\bacier\b", r"\barmatures?\b", r"\bbriques?\b", r"\bparpaings?\b"]),
    ("planning", 5, [r"\bplanning\b", r"diagramme de gantt", r"\bgantt\b", r"delai d'execution",
                     r"duree des travaux", r"\bpert\b"]),
    ("technique", 5, [r"beton arme", r"\bfondations?\b", r"\bsemelles?\b", r"\bpoteaux?\b",
                      r"\bpoutres?\b", r"\bdalles?\b", r"descente de charges?"]),
]


TOPIC = re.compile(
    r"genie civil|\bbtp\b|batiments?\b|construction (?:d'une?|d'un|de|des) (?:maison|villa|immeuble|logement|batiment|"
    r"ecole|bureau|hopital|centre|bloc|salle)|maisons? individuelles?|\bvilla\b|immeubles?\b|logements?\b|"
    r"beton arme|devis (?:quantitatif|estimatif)|\bmetre\b|sous[- ]detail|fondations?|charpente|maconnerie|"
    r"\br ?\+ ?[1-9]\b|habitat\b|building|construction cost|housing|reinforced concrete|bill of quantities")


def is_construction_topic(text: str) -> bool:
    """Le titre ou le résumé parle-t-il de construction de bâtiments ?"""
    return bool(TOPIC.search(norm_text(text)))


def _country_terms() -> dict[str, list[str]]:
    c = countries()
    terms = {c["madagascar"]["name"]: c["madagascar"]["terms"]}
    for item in c["africa"]:
        terms[item["name"]] = item["terms"]
    return terms


def _count(pattern: str, text: str) -> int:
    return len(re.findall(pattern, text))


def detect_country(text: str) -> str | None:
    """Pays le plus cité (au moins 2 mentions dans un texte long, 1 dans des métadonnées)."""
    t = norm_text(text)
    best, best_n = None, 0
    for name, terms in _country_terms().items():
        n = sum(_count(r"\b" + re.escape(norm_text(term)) + r"\b", t) for term in terms)
        if n > best_n:
            best, best_n = name, n
    if best is None:
        return None
    if len(t) > 5000 and best_n < 2:
        return None
    return best


def score(text: str, country: str | None = None) -> tuple[int, dict[str, bool]]:
    """Renvoie (score sur 100, critères satisfaits)."""
    t = norm_text(text)
    long_text = len(t) > 5000
    hits: dict[str, bool] = {}
    total = 0
    for name, points, patterns in CRITERIA:
        if name == "madagascar":
            ok = (country or detect_country(text)) == "Madagascar"
        else:
            n = sum(_count(p, t) for p in patterns)
            # Dans un texte long, une seule mention fortuite ne suffit pas.
            ok = n >= (3 if long_text else 1)
        hits[name] = ok
        total += points if ok else 0
    return total, hits


def category(country: str | None, text: str, hits: dict[str, bool]) -> str:
    """Catégorie d'objectif (§5) : memoires_mada, devis_mada, projets_residentiels, africa ou autre."""
    t = norm_text(text)
    head = t[:4000]  # page de garde : un article qui cite un mémoire n'en est pas un
    is_memoire = bool(re.search(r"\bmemoire\b|\bthese\b|diplome d'ingenieur|\blicence\b|\bmaster\b", head))
    if country == "Madagascar":
        if is_memoire:
            return "memoires_mada"
        if hits.get("dqe"):
            return "devis_mada"
        return "projets_residentiels" if hits.get("residentiel") else "autre"
    if country is not None:
        return "africa"
    return "projets_residentiels" if hits.get("residentiel") and hits.get("dqe") else "autre"
