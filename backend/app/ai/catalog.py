"""Valeurs acceptées par les modèles ML01 à ML06 (relevées dans leurs encodeurs)."""

from __future__ import annotations

from app.core.validation import MADAGASCAR_REGIONS

MODEL_DIRS = {
    "ML01": "ml01_budget",
    "ML02": "ml02_project_duration",
    "ML03": "ml03_project_materials",
    "ML04": "ml04_stage_duration",
    "ML05": "ml05_task_duration",
    "ML06": "ml06_task_materials",
}
MODEL_NAMES = {
    "ML01": "Budget du projet",
    "ML02": "Durée du projet",
    "ML03": "Matériaux du projet",
    "ML04": "Durée d'une étape",
    "ML05": "Heures de main-d'œuvre d'une tâche",
    "ML06": "Matériaux d'une tâche",
}
SKLEARN_VERSION = "1.10.0"  # version d'entraînement (models/README.md)
UNKNOWN = "inconnu"

BUILDING_TYPES = {
    "maison_individuelle": "Maison individuelle",
    "villa": "Villa",
    "immeuble_residentiel": "Immeuble résidentiel",
    "logement_de_fonction": "Logement de fonction",
    "administratif": "Bâtiment administratif",
    "ecole": "École",
    "hopital": "Hôpital",
    "commercial": "Commercial",
    "batiment_mixte": "Bâtiment mixte",
    "culturel": "Culturel",
    "industriel": "Industriel",
}
OPTIONAL_CHOICES: dict[str, dict[str, str]] = {
    "finishing_level": {
        "economique": "Économique",
        "standard": "Standard",
        "superieure": "Supérieure",
        "haut_de_gamme": "Haut de gamme",
    },
    "structure_type": {"beton_arme": "Béton armé", "bois": "Bois", "maconnerie": "Maçonnerie"},
    "foundation_type": {
        "semelles_isolees": "Semelles isolées",
        "semelles_beton_arme": "Semelles en béton armé",
        "maconnerie_moellons": "Maçonnerie de moellons",
        "plots_beton": "Plots en béton",
    },
    "wall_material": {
        "brique_cuite": "Brique cuite",
        "brique_pleine": "Brique pleine",
        "parpaing": "Parpaing",
        "bloc_beton_cellulaire": "Bloc de béton cellulaire",
        "mixte_brique_aac": "Mixte brique / béton cellulaire",
        "bois": "Bois",
    },
    "roof_type": {"inclinee": "Inclinée", "plate": "Plate (dalle)"},
    "terrain_slope": {"plat": "Plat", "faible": "Pente faible", "forte": "Pente forte"},
    "site_accessibility": {"facile": "Facile", "moyenne": "Moyenne", "difficile": "Difficile"},
}
FIELD_LABELS = {
    "start_year": "Année de démarrage",
    "start_month": "Mois de démarrage",
    "floor_height": "Hauteur sous plafond (m)",
    "building_type": "Type de bâtiment",
    "region": "Région",
    "finishing_level": "Niveau de finition",
    "structure_type": "Structure",
    "foundation_type": "Fondations",
    "wall_material": "Matériau des murs",
    "roof_type": "Toiture",
    "terrain_slope": "Pente du terrain",
    "site_accessibility": "Accessibilité du chantier",
}
REGIONS = MADAGASCAR_REGIONS
# Régions vues à l'entraînement de ML01 ; les autres sont traitées comme inconnues.
TRAINED_REGIONS = (
    "Amoron'i Mania",
    "Analamanga",
    "Androy",
    "Anosy",
    "Atsimo-Andrefana",
    "Atsinanana",
    "Boeny",
    "Diana",
    "Haute Matsiatra",
    "Vakinankaratra",
)
SURFACE_TRAINED = (30, 2800)

STAGES = {
    "E02": "Fondations / infrastructure",
    "E03": "Gros œuvre",
    "E04": "Second œuvre (enduits, électricité, plomberie)",
    "E05": "Finitions (carrelage, peinture)",
}
TASKS = {
    "T01": "Terrassement (remblai)",
    "T02": "Excavation",
    "T03": "Bétonnage",
    "T04": "Maçonnerie",
    "T05": "Ferraillage",
    "T06": "Coffrage",
    "T07": "Carrelage",
    "T08": "Peinture",
    "T09": "Enduit",
    "T10": "Installation électrique",
    "T11": "Plomberie",
    "T12": "Toiture",
}
TASK_UNIT = {
    "T01": "cum",
    "T02": "cum",
    "T03": "cum",
    "T04": "sqm",
    "T05": "kg",
    "T06": "sqm",
    "T07": "sqm",
    "T08": "sqm",
    "T09": "sqm",
    "T10": "nos",
    "T11": "meter",
    "T12": "sqm",
}
UNIT_LABEL = {"cum": "m³", "sqm": "m²", "kg": "kg", "meter": "m", "nos": "points"}
TASK_STAGES = {
    "T01": ("E02",),
    "T02": ("E02",),
    "T03": ("E02", "E03"),
    "T04": ("E03",),
    "T05": ("E03",),
    "T06": ("E03",),
    "T07": ("E05",),
    "T08": ("E05",),
    "T09": ("E04",),
    "T10": ("E04",),
    "T11": ("E04",),
    "T12": ("E03",),
}
TASK_MATERIALS = {
    "T01": ("terre",),
    "T02": ("terre",),
    "T03": ("béton 1:4:8", "béton armé M25", "béton 1:4:8 + béton armé M25"),
    "T04": ("brique", "bloc AAC", "bloc AAC + brique"),
    "T05": ("acier Fe 500",),
    "T06": ("coffrage bois",),
    "T07": ("grès cérame", "granit", "granit + grès cérame"),
    "T08": (
        "peinture extérieure",
        "émulsion intérieure",
        "peinture extérieure + émulsion intérieure",
    ),
    "T09": ("mortier 1:6",),
    "T10": ("point électrique", "point lumineux", "point lumineux + point électrique"),
    "T11": ("PVC", "CPVC", "CPVC + PVC"),
    "T12": ("tôle", "dalle étanchée"),
}
# ML06 n'a été entraîné que sur les tâches qui consomment des matériaux.
ML06_TASKS = ("T03", "T04", "T05", "T06", "T07", "T08", "T09", "T12")
MATERIALS = {
    "ciment_kg": ("Ciment", "kg"),
    "sable_m3": ("Sable", "m³"),
    "gravier_m3": ("Gravier", "m³"),
    "acier_kg": ("Acier", "kg"),
    "briques_u": ("Briques", "unités"),
    "bois_m3": ("Bois", "m³"),
    "carrelage_m2": ("Carrelage", "m²"),
    "peinture_L": ("Peinture", "L"),
    "couverture_m2": ("Couverture", "m²"),
    "eau_L": ("Eau", "L"),
}


def model_building_type(code: str, floors: int) -> str:
    """Libellé vu à l'entraînement : une maison s'écrit « maison individuelle (R+n) »."""
    if code == "maison_individuelle":
        return f"maison individuelle (R+{floors - 1})"
    return code
