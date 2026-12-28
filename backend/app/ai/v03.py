"""Adaptation des entrées métier pour les six modèles expérimentaux V03."""

from pathlib import Path
from typing import Any

from app.ai import catalog, v03_runtime
from app.ai import v2_catalog as v2
from app.ai.schemas import ProjectV2In

NOTICE = (
    "V03 expérimentale, entraînée sur des données synthétiques. Résultats à vérifier sur chantier."
)


def path(code: str) -> Path:
    from app.ai import predictor

    return predictor.models_dir() / "v03" / f"{code}.npz"


def predict(code: str, row: dict[str, Any], warnings: list[str] | None = None) -> dict[str, float]:
    from app.ai.predictor import ModelUnavailableError

    try:
        model = v03_runtime.decode(code, path(code).read_bytes())
        result = v03_runtime.totals(model, row)
        expected = {
            "ML01": ["cost_mga"],
            "ML02": ["duration_months"],
            "ML04": ["duration_days"],
            "ML05": ["labour_hours"],
        }.get(code, list(catalog.V03_MATERIALS))
        if list(result) != expected:
            raise ValueError(code)
        if warnings is not None:
            for field, label in [("region", "Région"), ("building_type", "Type de bâtiment")]:
                if field in model["tokens"] and row[field] not in model["tokens"][field]:
                    warnings.append(f"{label} absent du jeu V03 : {row[field]}.")
            if not 2016 <= row["start_year"] <= 2025:
                warnings.append("Année hors de la période d’entraînement V03 (2016–2025).")
        return result
    except Exception as exc:
        raise ModelUnavailableError(f"Modèle V03 {code} indisponible ou illisible.") from exc


def materials(values: dict[str, float]) -> list[dict[str, Any]]:
    return [
        {
            "code": k,
            "label": catalog.MATERIALS[k][0],
            "unit": catalog.MATERIALS[k][1],
            "quantity": round(v) if k == "briques_u" else round(v, 2),
        }
        for k, v in values.items()
    ]


def project(body: ProjectV2In) -> dict[str, Any]:
    warnings = [
        "La surface habitable sert d’approximation de la surface construite. "
        "Structure et fondations inconnues."
    ]
    if body.annee > v2.MODEL_REFERENCE_YEAR:
        warnings.append(
            f"Année {body.annee} : montants V03 exprimés en ariary de {v2.MODEL_REFERENCE_YEAR}, "
            "sans prévision d'inflation."
        )
    wall = body.materiau_mur_principal
    if wall != "brique_cuite":
        wall = "inconnu"
        warnings.append("Le parpaing creux est traité comme un mur de matériau inconnu.")
    row = {
        "surface_m2": body.surface_habitable_m2,
        "num_floors": body.nb_niveaux,
        "start_year": min(body.annee, v2.MODEL_REFERENCE_YEAR),
        "start_month": body.mois_demarrage,
        "region": body.region,
        "country": "Madagascar",
        "building_type": catalog.model_building_type("maison_individuelle", body.nb_niveaux),
        "floor_height": body.hauteur_sous_plafond_m,
        "structure_type": "inconnu",
        "foundation_type": "inconnu",
        "finishing_level": "haut_de_gamme" if body.standing == "haut_standing" else body.standing,
        "wall_material": wall,
        "roof_type": "plate" if body.type_toiture == "dalle_beton" else "inclinee",
        "terrain_slope": "forte" if body.nature_sol == "pente_forte" else "inconnu",
        "site_accessibility": {
            "camion_direct": "facile",
            "petit_camion": "moyenne",
            "portage_manuel": "difficile",
        }[body.acces_chantier],
    }
    return {
        "cost_mga": round(predict("ML01", row)["cost_mga"]),
        "duration_months": round(predict("ML02", row, warnings)["duration_months"], 1),
        "quantities": materials(predict("ML03", row)),
        "warnings": warnings,
        "notice": NOTICE,
    }
