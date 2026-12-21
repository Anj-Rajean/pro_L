"""Variables des modèles du projet : valeurs admises, bornes et libellés.

ml_complet (models/ml_complet) : un seul fichier, trois modèles entraînés sur les mêmes 18
variables (toutes obligatoires, aucune complétion automatique) :
  ML1 prix au m², ML2 durées du gros et du second œuvre, ML3 quantités de matériaux.
ml02_v2_materiaux : coût des matériaux au m² (gros œuvre, second œuvre, total).
relationnel : coûts par poste, durée des 14 étapes et matériaux par étape (voir relational.py).

La saison de démarrage de ml_complet est déduite du mois de démarrage (pluies de novembre à mars),
comme dans les scripts de génération des données.

Les catégories sont vérifiées contre celles enregistrées dans les modèles au chargement : un
écart rend le modèle indisponible plutôt que de produire une prédiction faussée.
"""

from __future__ import annotations

from datetime import date

from app.core import clock
from app.core.validation import MADAGASCAR_REGIONS

XGBOOST_VERSION = "3.4.1"
LIGHTGBM_VERSION = "4.7.0"
PROJECT = "ml_complet"
MATERIAL_COSTS = "ml02_v2"
FILES = {
    PROJECT: ("complet", "modeles_complets.joblib"),
    MATERIAL_COSTS: ("ml02_v2_materiaux", "materiaux_lightgbm.joblib"),
}
NAMES = {
    PROJECT: "Prix, durées et quantités de matériaux du projet (ML1 à ML3)",
    MATERIAL_COSTS: "Coût des matériaux du projet (v2)",
}

# Valeurs catégorielles de ml_complet et leur libellé.
CHOICES: dict[str, dict[str, str]] = {
    "saison_demarrage": {"seche": "Saison sèche", "pluies": "Saison des pluies"},
    "zone_urbaine_rurale": {
        "centre_urbain": "Centre urbain",
        "peripherie": "Périphérie",
        "zone_enclavee": "Zone enclavée",
    },
    "acces_chantier": {
        "camion_direct": "Camion jusqu'au terrain",
        "petit_camion": "Petit camion seulement",
        "portage_manuel": "Portage manuel",
    },
    "nature_sol": {
        "laterite_ferme": "Latérite ferme",
        "pente_moyenne": "Pente moyenne",
        "pente_forte": "Pente forte",
        "remblai_riziere": "Remblai de rizière",
        "rocheux": "Rocheux",
        "sableux_cotier": "Sableux côtier",
    },
    "materiau_mur_principal": {"brique_cuite": "Brique cuite", "parpaing_creux": "Parpaing creux"},
    "type_toiture": {
        "tole_bac_prelaquee": "Tôle bac prélaquée",
        "tole_galva": "Tôle galvanisée",
        "tuile": "Tuile",
        "dalle_beton": "Dalle béton",
    },
    "standing": {
        "economique": "Économique",
        "standard": "Standard",
        "haut_standing": "Haut standing",
    },
    "installation_solaire": {
        "aucune": "Aucune",
        "hybride_3kva": "Hybride 3 kVA",
        "autonomie_lithium_complete": "Autonomie complète (lithium)",
    },
    "autonomie_eau": {
        "reseau_seul": "Réseau seul",
        "cuve_surpresseur": "Cuve et surpresseur",
        "forage_chateau_eau": "Forage et château d'eau",
    },
}
# Terrain en pente : predict.py exige un mur de soutènement.
SLOPES = ("pente_moyenne", "pente_forte")

RAINY_MONTHS = frozenset({11, 12, 1, 2, 3})


def season(month: int) -> str:
    return "pluies" if month in RAINY_MONTHS else "seche"


# Bornes de saisie. Les modèles ont été entraînés jusqu'en 2026 : une année future
# est ramenée à cette référence pour le calcul, sans extrapoler les prix.
MODEL_REFERENCE_YEAR = 2026


def start_month_offset(year: int, month: int, today: date | None = None) -> int:
    """Écart en mois civils depuis la simulation, dans le fuseau de Madagascar."""
    today = today or clock.today()
    return (year - today.year) * 12 + month - today.month


def allowed_start_months(today: date | None = None) -> tuple[tuple[int, int], ...]:
    """Mois de chantier admis : du mois courant à 36 mois après la simulation."""
    today = today or clock.today()
    current = today.year * 12 + today.month - 1
    return tuple((year, month + 1) for year, month in (divmod(current + i, 12) for i in range(37)))


def start_date_message(today: date | None = None) -> str:
    (first_year, first_month), *_, (last_year, last_month) = allowed_start_months(today)
    return (
        "Le chantier doit démarrer dans les 36 mois suivant la simulation : "
        f"de {first_month:02d}/{first_year} à {last_month:02d}/{last_year}."
    )


def catalog_defaults() -> dict[str, object]:
    """Maison de référence avec une date de chantier encore sélectionnable."""
    year, month = allowed_start_months()[0]
    return {**DEFAULTS, "annee": year, "mois_demarrage": month}


BOUNDS: dict[str, tuple[float, float]] = {
    "annee": (2023, 2100),
    "mois_demarrage": (1, 12),
    "distance_route_carrossable_m": (0, 600),
    "distance_depot_materiaux_km": (2, 150),
    "zone_cyclonique": (0, 1),
    "mur_soutenement_m2": (0, 120),
    "surface_habitable_m2": (40, 500),
    "nb_niveaux": (1, 4),
    "hauteur_sous_plafond_m": (2.7, 3.5),
    "nb_chambres": (1, 20),
    "nb_sdb_wc": (1, 6),
}

# Maison de référence des modèles (TANA de complet/predict.py ; mois et distances : exemple de
# relationnel/predict.py) : valeurs proposées dans les formulaires, visibles et modifiables.
DEFAULTS: dict[str, object] = {
    "annee": 2026,
    "mois_demarrage": 5,
    "distance_route_carrossable_m": 0,
    "distance_depot_materiaux_km": 8,
    "region": "Analamanga",
    "zone_urbaine_rurale": "peripherie",
    "zone_cyclonique": 0,
    "acces_chantier": "camion_direct",
    "nature_sol": "laterite_ferme",
    "mur_soutenement_m2": 0,
    "surface_habitable_m2": 150,
    "nb_niveaux": 2,
    "hauteur_sous_plafond_m": 3.0,
    "nb_chambres": 5,
    "nb_sdb_wc": 3,
    "materiau_mur_principal": "brique_cuite",
    "type_toiture": "tole_bac_prelaquee",
    "standing": "standard",
    "installation_solaire": "aucune",
    "autonomie_eau": "cuve_surpresseur",
}

LABELS = {
    "annee": "Année de démarrage",
    "mois_demarrage": "Mois de démarrage",
    "distance_route_carrossable_m": "Distance à la route carrossable (m)",
    "distance_depot_materiaux_km": "Distance au dépôt de matériaux (km)",
    "region": "Région",
    "zone_urbaine_rurale": "Situation du terrain",
    "zone_cyclonique": "Zone cyclonique",
    "acces_chantier": "Accès au chantier",
    "nature_sol": "Nature du sol",
    "mur_soutenement_m2": "Mur de soutènement (m²)",
    "surface_habitable_m2": "Surface habitable (m²)",
    "nb_niveaux": "Nombre de niveaux",
    "hauteur_sous_plafond_m": "Hauteur sous plafond (m)",
    "nb_chambres": "Chambres",
    "nb_sdb_wc": "Salles d'eau et WC",
    "materiau_mur_principal": "Matériau des murs",
    "type_toiture": "Toiture",
    "standing": "Standing",
    "installation_solaire": "Installation solaire",
    "autonomie_eau": "Alimentation en eau",
}

# Variables que la simulation classique ne renseigne pas : la section « Détails du projet ».
DETAIL_FIELDS = (
    "annee",
    "mois_demarrage",
    "zone_urbaine_rurale",
    "zone_cyclonique",
    "acces_chantier",
    "distance_route_carrossable_m",
    "distance_depot_materiaux_km",
    "nature_sol",
    "mur_soutenement_m2",
    "hauteur_sous_plafond_m",
    "nb_chambres",
    "nb_sdb_wc",
    "installation_solaire",
    "autonomie_eau",
)

REGIONS = MADAGASCAR_REGIONS


def model_region(name: str) -> str:
    """Région de l'application → nom enregistré dans les modèles."""
    return name.replace("'", "_").replace("-", "_").replace(" ", "_")


# ML3 : quantités prédites par m² (multipliées par la surface), libellé et unité.
QUANTITIES: dict[str, tuple[str, str]] = {
    "total_ciment_sacs_50kg": ("Ciment", "sacs de 50 kg"),
    "total_fer_beton_kg": ("Fer à béton", "kg"),
    "total_briques_cuites_pcs": ("Briques cuites", "pièces"),
    "total_parpaings_pcs": ("Parpaings", "pièces"),
    "total_sable_m3": ("Sable", "m³"),
    "total_gravier_m3": ("Gravier", "m³"),
    "total_moellons_m3": ("Moellons", "m³"),
    "total_bois_charpente_m3": ("Bois de charpente", "m³"),
    "total_toiture_m2": ("Couverture", "m²"),
    "total_carrelage_m2": ("Carrelage", "m²"),
    "total_peinture_litres": ("Peinture", "litres"),
    "total_faux_plafond_m2": ("Faux plafond", "m²"),
}
WHOLE_UNITS = ("total_ciment_sacs_50kg", "total_briques_cuites_pcs", "total_parpaings_pcs")
# Bon de commande (predict.py) : barres de 11,8 m (kg par barre, part du poids, usage), camions
# bennes de 6 m³, sacs de colle de 25 kg (0,2 sac par m² de carrelage).
BARS: dict[str, tuple[float, float, str]] = {
    "HA6": (2.62, 0.15, "cadres / étriers"),
    "HA8": (4.66, 0.25, "chaînages"),
    "HA10": (7.28, 0.35, "poteaux / dalles"),
    "HA12": (10.48, 0.25, "poutres / fondations"),
}
TRUCK_M3 = 6.0
GLUE_BAGS_PER_M2 = 0.2

# ml02_v2 (coût des matériaux) : correspondance depuis les variables de ml_complet. Une valeur
# sans équivalent rend le coût des matériaux indisponible (jamais remplacée par une autre).
_SAME = {"camion_direct", "petit_camion", "portage_manuel"}
MATERIAL_MAP: dict[str, tuple[str, dict[str, str]]] = {
    "saison": ("saison_demarrage", {"seche": "seche", "pluies": "pluies"}),
    "acces_chantier": ("acces_chantier", {v: v for v in _SAME}),
    "nature_sol": (
        "nature_sol",
        {
            "laterite_ferme": "laterite_ferme",
            "pente_moyenne": "pente",
            "pente_forte": "pente",
            "remblai_riziere": "remblai_riziere",
            "sableux_cotier": "sableux",
        },
    ),
    "materiau_mur_principal": (
        "materiau_mur_principal",
        {"brique_cuite": "brique_cuite", "parpaing_creux": "parpaing_creux"},
    ),
    "type_toiture": (
        "type_toiture",
        {v: v for v in ("dalle_beton", "tole_bac_prelaquee", "tole_galva", "tuile")},
    ),
    "standing": ("standing", {v: v for v in ("economique", "standard", "haut_standing")}),
}
MATERIAL_TARGETS = {
    "cout_gros_oeuvre_materiaux_m2_ar": "structural",
    "cout_second_oeuvre_materiaux_m2_ar": "finishing",
    "cout_materiaux_m2_ar": "total",
}

# Simulation classique → variables de ml_complet (les écarts sont listés dans « adaptations »).
# Le bois n'a pas d'équivalent : il faut alors préciser le matériau des murs.
WALL_FROM_CLASSIC = {
    "maconnerie_briques": "brique_cuite",
    "beton_arme": "parpaing_creux",
    "mixte": "brique_cuite",
}
ROOF_FROM_CLASSIC = {"tole": "tole_bac_prelaquee", "tuiles": "tuile", "dalle": "dalle_beton"}
