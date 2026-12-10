"""Rattachement des libellés aux tâches T01–T12 et aux étapes E01–E06 d'IOLTY (catalogue §25)."""
from __future__ import annotations

import re

from processing.normalization import norm_text

# (code, nom, unité IOLTY, motif sur le libellé normalisé, unités acceptées)
TASKS = [
    ("T01", "Terrassement", "m3", r"remblai|terrassement|decapage", {"m3"}),
    ("T02", "Excavation", "m3", r"fouilles?|excavation", {"m3"}),
    ("T03", "Bétonnage", "m3", r"\bbeton\b|\bb\.?a\.?\b|gros beton|beton de proprete", {"m3"}),
    ("T04", "Maçonnerie", "m2", r"maconnerie|briques?|parpaings?|agglos?\b|agglomeres?|moellons?", {"m2", "m3"}),
    ("T05", "Ferraillage", "kg", r"armatures?|aciers?|ferraillage|\bha\b|\bfe ?e?\d{3}", {"kg"}),
    ("T06", "Coffrage", "m2", r"coffrage", {"m2"}),
    ("T07", "Carrelage", "m2", r"carrelage|carreaux|faience|ceram", {"m2"}),
    ("T08", "Peinture", "m2", r"peinture", {"m2"}),
    ("T09", "Enduit", "m2", r"enduit(?! de peintre)|crepissage|ravalement", {"m2"}),
    ("T10", "Installation électrique", "point", r"point lumineux|prises? de courant|interrupteur|electri",
     {"u", "point", "ens"}),
    ("T11", "Plomberie", "m", r"tuyau|canalisation|tube pvc|plomberie|conduite", {"m"}),
    ("T12", "Pose de toiture", "m2", r"couverture|toiture|toles?\b|tuiles?|etancheite", {"m2"}),
]
STAGES = [
    ("E01", "Étude et conception", r"etudes?|conception|plans?\b|permis"),
    ("E02", "Fondations", r"fondations?|infrastructure|terrassements?|fouilles?|implantation"),
    ("E03", "Gros œuvre", r"gros[- ]oeuvre|superstructure|elevation|maconnerie|charpente|couverture"),
    ("E04", "Second œuvre", r"second[- ]oeuvre|plomberie|electricite|menuiserie|assainissement"),
    ("E05", "Finitions", r"finitions?|peinture|carrelage|revetement|enduits?"),
    ("E06", "Réception", r"reception|repli de chantier|nettoyage"),
]
NOT_A_TASK = re.compile(r"plinthe|porte|fenetre|lavabo|evier|wc\b|miroir|baignoire|douche|fosse|regard|"
                        r"bac a graisse|puisard|tableau|paratonnerre|garde[- ]corps")


def task_for(label: str, unit: str | None) -> tuple[str, str] | None:
    """(code, nom) de la tâche d'un libellé de devis, si l'unité est compatible ; sinon None."""
    t = norm_text(label)
    if NOT_A_TASK.search(t):
        return None
    for code, name, _unit, pat, units in TASKS:
        if re.search(pat, t) and (unit is None or unit in units):
            return code, name
    return None


def stage_for(label: str) -> tuple[str, str] | None:
    t = norm_text(label)
    for code, name, pat in STAGES:
        if re.search(pat, t):
            return code, name
    return None
