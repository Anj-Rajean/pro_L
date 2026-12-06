"""Valeurs initiales du référentiel d'estimation.

Ce sont des valeurs de DÉMONSTRATION, d'ordre de grandeur, et non des prix vérifiés du marché
malgache : l'administrateur doit les ajuster (écran « Référentiel d'estimation ») avant tout
usage réel. Le seed ne les réécrit jamais une fois créées.
"""

from __future__ import annotations

from dataclasses import dataclass
from decimal import Decimal


@dataclass(frozen=True)
class RefDef:
    code: str
    category: str
    label: str
    unit: str
    value: Decimal


def _d(value: str) -> Decimal:
    return Decimal(value)


REFERENCES: tuple[RefDef, ...] = (
    # Coût de base par m² selon la structure (finition standard, toiture tôle, 1 niveau)
    RefDef("cost_m2.maconnerie_briques", "cout_m2", "Maçonnerie de briques", "Ar/m²", _d("900000")),
    RefDef("cost_m2.beton_arme", "cout_m2", "Béton armé", "Ar/m²", _d("1250000")),
    RefDef("cost_m2.bois", "cout_m2", "Ossature bois", "Ar/m²", _d("700000")),
    RefDef("cost_m2.mixte", "cout_m2", "Mixte briques et béton", "Ar/m²", _d("1050000")),
    # Coefficients multiplicateurs
    RefDef("roof.tole", "toiture", "Toiture en tôle", "coef.", _d("1.00")),
    RefDef("roof.tuiles", "toiture", "Toiture en tuiles", "coef.", _d("1.08")),
    RefDef("roof.dalle", "toiture", "Toiture-terrasse en dalle", "coef.", _d("1.15")),
    RefDef("finish.economique", "finition", "Finition économique", "coef.", _d("0.80")),
    RefDef("finish.standard", "finition", "Finition standard", "coef.", _d("1.00")),
    RefDef("finish.haut_standing", "finition", "Finition haut standing", "coef.", _d("1.45")),
    RefDef("level_surcharge", "structure", "Majoration par niveau supplémentaire", "%", _d("8")),
    RefDef(
        "room_surcharge",
        "structure",
        "Majoration par pièce au-delà de 1 pièce / 15 m²",
        "%",
        _d("2"),
    ),
    # Durée et main-d'œuvre
    RefDef(
        "duration.base", "duree", "Durée incompressible (installation, fondations)", "mois", _d("2")
    ),
    RefDef(
        "duration.per_100m2",
        "duree",
        "Durée supplémentaire par tranche de 100 m²",
        "mois",
        _d("2.5"),
    ),
    RefDef(
        "duration.per_level",
        "duree",
        "Durée supplémentaire par niveau supplémentaire",
        "mois",
        _d("1.5"),
    ),
    RefDef("labour.share", "main_oeuvre", "Part de la main-d'œuvre dans le coût", "%", _d("35")),
    RefDef(
        "labour.daily_wage",
        "main_oeuvre",
        "Salaire journalier moyen d'un ouvrier",
        "Ar/jour",
        _d("25000"),
    ),
    RefDef("labour.days_per_month", "main_oeuvre", "Jours travaillés par mois", "jours", _d("22")),
    # Ratios de matériaux par m² de surface bâtie
    RefDef("mat.ciment", "materiaux", "Ciment (sacs de 50 kg)", "sac/m²", _d("3.2")),
    RefDef("mat.sable", "materiaux", "Sable", "m³/m²", _d("0.35")),
    RefDef("mat.gravillon", "materiaux", "Gravillons", "m³/m²", _d("0.25")),
    RefDef("mat.acier", "materiaux", "Acier pour béton armé", "kg/m²", _d("18")),
    RefDef("mat.briques", "materiaux", "Briques", "u/m²", _d("110")),
    RefDef("mat.tole", "materiaux", "Tôles de couverture", "feuille/m² de toit", _d("0.55")),
    RefDef("mat.bois", "materiaux", "Bois de charpente", "m³/m² de toit", _d("0.03")),
    # Prix unitaires indicatifs des matériaux (planification et suivi des coûts)
    RefDef("price.ciment", "prix_materiaux", "Prix du sac de ciment", "Ar/sac", _d("38000")),
    RefDef("price.sable", "prix_materiaux", "Prix du sable", "Ar/m³", _d("60000")),
    RefDef("price.gravillon", "prix_materiaux", "Prix des gravillons", "Ar/m³", _d("95000")),
    RefDef("price.acier", "prix_materiaux", "Prix de l'acier", "Ar/kg", _d("6500")),
    RefDef("price.briques", "prix_materiaux", "Prix de la brique", "Ar/u", _d("250")),
    RefDef("price.tole", "prix_materiaux", "Prix de la feuille de tôle", "Ar/feuille", _d("42000")),
    RefDef("price.bois", "prix_materiaux", "Prix du bois de charpente", "Ar/m³", _d("950000")),
)

MATERIAL_LABELS = {
    "ciment": "Ciment (sacs de 50 kg)",
    "sable": "Sable",
    "gravillon": "Gravillons",
    "acier": "Acier pour béton armé",
    "briques": "Briques",
    "tole": "Tôles de couverture",
    "bois": "Bois de charpente",
}

# Unités de sortie des matériaux estimés (sans le « /m² »).
MATERIAL_UNITS = {
    "mat.ciment": "sacs",
    "mat.sable": "m³",
    "mat.gravillon": "m³",
    "mat.acier": "kg",
    "mat.briques": "unités",
    "mat.tole": "feuilles",
    "mat.bois": "m³",
}
