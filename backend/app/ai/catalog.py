"""Valeurs acceptées par les modèles ML04 à ML07 (relevées dans leurs encodeurs). Les modèles v2
du projet ont leur propre catalogue : app.ai.v2_catalog."""

from __future__ import annotations

from app.core.validation import MADAGASCAR_REGIONS

MODEL_DIRS = {
    "ML04": "ml04_stage_duration",
    "ML05": "ml05_task_duration",
    "ML06": "ml06_task_materials",
    "ML07": "ml07_task_quantity",
}
MODEL_NAMES = {
    "ML04": "Durée d'une étape",
    "ML05": "Heures de main-d'œuvre d'une tâche",
    "ML06": "Matériaux d'une tâche",
    "ML07": "Quantité de travaux d'une tâche",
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
REGIONS = MADAGASCAR_REGIONS
# Régions et surfaces des données de projet v1 (avertissements de ML04).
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
    "T13": "Charpente (bois)",
    "T14": "Menuiserie (portes et fenêtres)",
    "T15": "Faux plafond",
    "T16": "Équipements sanitaires",
    "T17": "Caniveaux (VRD)",
    "T18": "Clôture (grillage)",
    "T19": "Soubassement en moellons",
}
# Les modèles V03 n'ont appris que les douze premières tâches et les dix premiers matériaux.
V03_TASKS = tuple(TASKS)[:12]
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
    "T13": "cum",
    "T14": "sqm",
    "T15": "sqm",
    "T16": "unit",
    "T17": "meter",
    "T18": "meter",
    "T19": "cum",
}
UNIT_LABEL = {
    "cum": "m³",
    "sqm": "m²",
    "kg": "kg",
    "meter": "m",
    "nos": "points",
    "unit": "unités",
}
# Unités qui se comptent : la quantité est un nombre entier.
WHOLE_UNITS = ("nos", "unit")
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
    "T13": ("E03",),
    "T14": ("E04",),
    "T15": ("E04",),
    "T16": ("E05", "E04"),
    "T17": ("E05",),
    "T18": ("E05",),
    "T19": ("E02",),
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
    "T13": ("bois de charpente",),
    "T14": ("bois panneauté", "panneau isoplane", "aluminium"),
    "T15": ("plaque de plâtre",),
    "T16": ("WC", "lavabo", "évier"),
    "T17": ("caniveau 15 × 15 cm", "caniveau 30 × 23 cm"),
    "T18": ("grillage soudé",),
    "T19": ("moellons",),
}
# Ce que le barème ne compte pas : signalé avec chaque résultat concerné.
TASK_LIMITS = {
    "T11": "Raccords et pertes de tube non comptés.",
    "T14": "Bâtis, vitrage et quincaillerie non comptés.",
    "T15": "Ossature métallique non comptée.",
    "T16": "Robinetterie et raccordements non comptés.",
    "T18": "Fabrication des poteaux et peinture non comptées.",
}
# ML06 n'a été entraîné que sur les tâches dont les matériaux ont une source : ni le terrassement,
# ni l'électricité (aucune longueur de câble ou de gaine par point n'a été trouvée).
ML06_TASKS = tuple(t for t in TASKS if t not in ("T01", "T02", "T10"))
# ML07 : tâches pour lesquelles assez de devis malgaches donnent la quantité totale.
ML07_TASKS = (*V03_TASKS, "T14", "T16")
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
    "moellons_m3": ("Moellons", "m³"),
    "panneau_bois_m2": ("Panneaux de porte", "m²"),
    "aluminium_kg": ("Profilés aluminium", "kg"),
    "plaque_platre_m2": ("Plaques de plâtre", "m²"),
    "appareil_sanitaire_u": ("Appareils sanitaires", "unités"),
    "tuyau_m": ("Tuyaux", "m"),
    "grillage_m2": ("Grillage", "m²"),
}
V03_MATERIALS = tuple(MATERIALS)[:10]


def model_building_type(code: str, floors: int) -> str:
    """Libellé vu à l'entraînement : une maison s'écrit « maison individuelle (R+n) »."""
    if code == "maison_individuelle":
        return f"maison individuelle (R+{floors - 1})"
    return code
