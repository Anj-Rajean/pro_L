"""Tâches T13 à T19, ajoutées aux douze tâches d'origine pour ML05, ML06 et ML07.

Les métrés de départ ne contiennent aucune ligne pour ces travaux : ils ne passent donc pas par
`derive.py`. Les coefficients viennent du même barème que T01–T12 (APSR 2021, article cité), et les
quantités observées des devis quantitatifs malgaches déjà utilisés dans `mada.py`.

Travaux sans coefficient trouvé, donc absents : implantation du bâtiment, câbles et gaines par point
électrique, raccords de plomberie, fosse septique.
"""

from __future__ import annotations

import pandas as pd

from features.reference import APSR

# Terrassement E0028 (20,5 j pour 28,34 m³), béton de propreté E0116/E0122 (1,91 j/m³), fouille E0053
# (3,67 j pour 10 m³) et enduit E0901 (1,89 j pour 10 m²) : sous-articles des ouvrages composés.
_EARTH, _CONCRETE, _PIT, _PLASTER = 20.5 / 28.34, 1.91, 3.67 / 10, 1.89 / 10
_MORTAR_M3 = 0.0144  # E0901 : 0,144 m³ de mortier 1:3 pour 10 m²

# (tâche, matériau, unité, étapes, jours par unité, provenance, référence)
RATES = pd.DataFrame(
    [
        ("T13", "bois de charpente", "cum", ("E03",), 2.0 / 0.158, "source_publique",
         "APSR 2021 E0342 — bois de fermes, mis en place : 1 charpentier + 1 belder pour 0,158 m³"),
        ("T14", "bois panneauté", "sqm", ("E04",), 3.1 / 2.16, "source_publique",
         "APSR 2021 E0350 — vantaux panneautés : 1,2 + 0,8 + 1,0 + 0,1 j pour 2,16 m² (bâti exclu)"),
        ("T14", "panneau isoplane", "sqm", ("E04",), 0.664, "source_publique",
         "APSR 2021 E0356 — vantaux plans : 0,273 + 0,364 + 0,027 j/m² (bâti exclu)"),
        ("T14", "aluminium", "sqm", ("E04",), 4.05 / 6.84, "derive",
         "APSR 2021 E1600 (menuiserie aluminium) — 4,05 j pour 40,02 kg, soit la baie de 2,40 × 2,85 m du dessin (vitrage exclu)"),
        ("T15", "plaque de plâtre", "sqm", ("E04",), 0.70, "source_publique",
         "APSR 2021 E0891 — faux plafond sur ossature : 31,104 + 31,104 + 10,368 j pour 103,68 m²"),
        ("T16", "WC", "unit", ("E05", "E04"), 3.0, "source_publique",
         "APSR 2021 E1503 — WC avec réservoir : 1 plombier + 1 maçon + 1 belder"),
        ("T16", "lavabo", "unit", ("E05", "E04"), 1.33, "source_publique",
         "APSR 2021 E1508 — lavabo avec robinets : 0,33 + 0,33 + 0,67 j"),
        ("T16", "évier", "unit", ("E05", "E04"), 1.64, "source_publique",
         "APSR 2021 E1574 — évier inox : 0,22 + 0,60 + 0,82 j"),
        ("T17", "caniveau 15 × 15 cm", "meter", ("E05",),
         (2.15 + 2.07 * _EARTH + 1.395 * _CONCRETE + 18 * _PLASTER) / 30, "derive",
         "APSR 2021 E1132 (assainissement) — pour 30 m : 2,15 j + 2,07 m³ de fouille + 1,395 m³ de béton 1:3:6 + 18 m² d'enduit"),
        ("T17", "caniveau 30 × 23 cm", "meter", ("E05",),
         (2.15 + 4.05 * _EARTH + 1.98 * _CONCRETE + 27 * _PLASTER) / 30, "derive",
         "APSR 2021 E1133 (assainissement) — pour 30 m : 2,15 j + 4,05 m³ de fouille + 1,98 m³ de béton 1:3:6 + 27 m² d'enduit"),
        ("T18", "grillage soudé", "meter", ("E05",),
         (1.82 + 1.99 * _PIT + 1.41 * _CONCRETE) / 30, "derive",
         "APSR 2021 E1143 — pour 30 m : 1,82 j + 1,99 m³ de fouille + 1,41 m³ de béton 1:5:10 (fabrication des poteaux et peinture exclues)"),
        ("T19", "moellons", "cum", ("E02",), 2.94, "source_publique",
         "APSR 2021 E1600 (maçonnerie) — moellons au mortier 1:6 : 1,07 + 1,07 + 0,71 + 0,09 j/m³"),
    ],
    columns=["task_type", "material_type", "work_unit", "stages", "days_per_unit", "provenance", "reference"],
)
RATES["source"] = APSR


CEMENT_1_3, SAND_1_3 = 510.0, 1.07  # E0004, par m³ de mortier 1:3


def _drain(concrete: float, plaster: float) -> dict[str, float]:
    """Béton 1:3:6 (E0122), mortier 1:3 (E0004) et planches d'un caniveau, par mètre."""
    mortar = plaster * _MORTAR_M3
    return {
        "ciment_kg": (concrete * 220 + mortar * CEMENT_1_3) / 30,
        "sable_m3": (concrete * 0.47 + mortar * SAND_1_3) / 30,
        "gravier_m3": concrete * 0.89 / 30,
        "bois_m3": 0.0315 / 30,
    }


# Matériaux absents des dix cibles d'origine de ML06.
NEW_TARGETS = ("moellons_m3", "panneau_bois_m2", "aluminium_kg", "plaque_platre_m2", "appareil_sanitaire_u", "tuyau_m", "grillage_m2")

# Consommation par unité de travaux. T11 (déjà connue de ML05) reçoit la longueur de tube.
CONSUMPTION: dict[tuple[str, str], dict[str, float]] = {
    ("T11", "PVC"): {"tuyau_m": 1.0},
    ("T11", "CPVC"): {"tuyau_m": 1.0},
    ("T11", "CPVC + PVC"): {"tuyau_m": 1.0},
    ("T13", "bois de charpente"): {"bois_m3": 16.6 / 15.8},
    ("T14", "bois panneauté"): {"bois_m3": 0.044 / 2.16},
    ("T14", "panneau isoplane"): {"panneau_bois_m2": 1.0},
    ("T14", "aluminium"): {"aluminium_kg": 42.02 / 6.84},
    ("T15", "plaque de plâtre"): {"plaque_platre_m2": 1.05},
    ("T16", "WC"): {"appareil_sanitaire_u": 1.0},
    ("T16", "lavabo"): {"appareil_sanitaire_u": 1.0},
    ("T16", "évier"): {"appareil_sanitaire_u": 1.0},
    ("T17", "caniveau 15 × 15 cm"): _drain(1.395, 18),
    ("T17", "caniveau 30 × 23 cm"): _drain(1.98, 27),
    ("T18", "grillage soudé"): {
        "ciment_kg": 1.41 * 130 / 30,
        "sable_m3": 1.41 * 0.47 / 30,
        "gravier_m3": 1.41 * 0.89 / 30,
        "grillage_m2": 27 / 30,
    },
    ("T19", "moellons"): {"moellons_m3": 1.0, "ciment_kg": 0.33 * 250, "sable_m3": 0.33 * 1.07},
}

# Ouvertures (nombre, largeur, hauteur en m) et appareils sanitaires (WC, lavabos, receveurs ou
# cabines, éviers) lus dans les devis quantitatifs. Les mémoires qui ne donnent qu'une partie des
# lignes (MG-AMB, MG-AMT, MG-IVA ; portes de MG-ANK) sont écartés : leur total serait faux.
OPENINGS: dict[str, tuple[tuple[int, float, float], ...]] = {
    "MG-ANR": (
        (8, 0.9, 2.1), (11, 0.8, 2.1), (2, 1.5, 2.1), (1, 1.0, 2.1), (2, 0.9, 2.1), (2, 1.5, 2.1), (3, 1.0, 2.1),
        (1, 1.5, 2.1), (16, 2.0, 1.1), (2, 2.0, 2.12), (6, 2.0, 1.61), (1, 2.0, 2.61), (1, 1.0, 1.1), (7, 2.0, 0.6),
        (3, 2.0, 2.1), (2, 1.5, 1.61), (3, 1.5, 1.1), (3, 1.0, 1.61), (3, 0.75, 1.1),
    ),
    "MG-RBJ": (
        (39, 3.5, 1.9), (61, 1.9, 2.0), (18, 1.42, 2.1), (36, 0.8, 2.1), (13, 0.7, 2.1), (12, 0.5, 2.1),
        (2, 3.6, 2.1), (2, 1.2, 2.1),
    ),
    "MG-FID": ((40, 0.9, 2.1), (36, 3.0, 2.1), (16, 1.5, 1.5), (16, 0.9, 1.5)),
}  # fmt: skip
FIXTURES: dict[str, tuple[int, ...]] = {
    "MG-ANR": (9, 2, 5, 3),
    "MG-RBJ": (17, 16, 6),
    "MG-FID": (16, 16, 8, 16),
    "MG-ANK": (3, 3, 1, 3),
}


def observed_quantities() -> pd.DataFrame:
    """Quantités malgaches des tâches T14 et T16, au format de `construction_tasks.csv`."""
    rows = [
        (pid, "E04-T14", round(sum(n * w * h for n, w, h in values), 2), "sqm") for pid, values in OPENINGS.items()
    ] + [(pid, "E05-T16", float(sum(values)), "unit") for pid, values in FIXTURES.items()]
    return pd.DataFrame(rows, columns=["project_id", "activity_id", "work_quantity", "work_unit"])
