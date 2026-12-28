"""Modèle relationnel (coûts par poste, 14 étapes, matériaux par étape) : identique au script
officiel relationnel/predict.py, domaine et garde-fous (sans base de données)."""

from __future__ import annotations

from typing import Any

import pytest

from app.ai import relational, v2
from app.ai import v2_catalog as cat
from app.ai.schemas import ProjectV2In

pytestmark = pytest.mark.skipif(
    not (relational.available() and all(v2.available(c) for c in cat.FILES)),
    reason="modèles du projet absents de models/",
)

BASE: dict[str, Any] = {**cat.DEFAULTS, "zone_cyclonique": False}
CASES: dict[str, dict[str, Any]] = {
    "TANA": {},
    "ECO": {
        "surface_habitable_m2": 75, "nb_niveaux": 1, "mois_demarrage": 11, "annee": 2025,
        "standing": "economique", "autonomie_eau": "reseau_seul", "distance_depot_materiaux_km": 14,
    },
    "NOSY": {
        "region": "Diana", "surface_habitable_m2": 240, "mois_demarrage": 7,
        "standing": "haut_standing", "nature_sol": "pente_moyenne", "mur_soutenement_m2": 40,
        "acces_chantier": "petit_camion", "distance_route_carrossable_m": 30,
        "distance_depot_materiaux_km": 85, "zone_cyclonique": True,
        "installation_solaire": "autonomie_lithium_complete", "autonomie_eau": "forage_chateau_eau",
    },
    "ROCK": {
        "region": "Atsimo-Andrefana", "surface_habitable_m2": 45, "nb_chambres": 2, "nb_sdb_wc": 1, "nb_niveaux": 1,
        "nature_sol": "rocheux", "acces_chantier": "portage_manuel", "annee": 2023,
        "mois_demarrage": 1, "distance_route_carrossable_m": 300, "distance_depot_materiaux_km": 120,
    },
}  # fmt: skip
# Sorties de relationnel/predict.py (predire_projet), exécuté avec lightgbm 4.7.0 (coût des matériaux :
# le 28/12/2026, après recalage de l'acier, du carrelage et de la toiture) :
# coûts (gros œuvre, électricité, plomberie, finitions, total, au m²), jours E01 à E14,
# (travaux E02-E14, calendaire, mois), coût des matériaux de base.
REFERENCE = {
    "TANA": ((164308000, 31542000, 25613000, 37122000, 258584000, 1724000), (28, 5, 8, 12, 10, 76, 9, 9, 19, 22, 13, 19, 22, 13), (237, 190, 6.3), 73478000),
    "ECO": ((48765000, 8965000, 7525000, 10588000, 75843000, 1011000), (19, 4, 7, 11, 8, 39, 9, 5, 10, 11, 0, 6, 11, 10), (131, 98, 3.3), 29810000),
    "NOSY": ((586322000, 157460000, 114563000, 152885000, 1011229000, 4213000), (33, 7, 11, 16, 14, 114, 14, 20, 41, 43, 20, 39, 45, 18), (402, 322, 10.7), 223762000),
    "ROCK": ((54910000, 10184000, 9500000, 11600000, 86195000, 1915000), (18, 6, 12, 14, 10, 44, 9, 6, 11, 12, 6, 11, 13, 8), (162, 122, 4.0), 22131000),
}  # fmt: skip
# Quelques lignes de matériaux : (étape, matériau, quantité, prix unitaire, coût).
MATERIAL_LINES = {
    "TANA": [
        ("E06", "MAT_CIM", 284.74, 41000, 11674400),
        ("E06", "MAT_BRI", 25145.87, 110, 2766000),
        ("E07", "MAT_TOL", 75.65, 36000, 2723300),
        ("E06", "MAT_FER", 1541.92, 5200, 8018000),
    ],
    "NOSY": [
        ("E06", "MAT_PAR", 7967.08, 5075, 40432900),
        ("E07", "MAT_BOI", 8.19, 1232500, 10093200),
    ],
}


def predict(**changes: Any) -> dict[str, Any]:
    return v2.predict_project(ProjectV2In(**{**BASE, **changes}))


@pytest.mark.parametrize("case", list(CASES))
def test_identique_au_script_officiel(case: str) -> None:
    out = predict(**CASES[case])["relational"]
    costs, days, calendar, materials = REFERENCE[case]
    assert (*(c["amount_mga"] for c in out["costs"]), out["total_mga"], out["cost_m2_mga"]) == costs
    assert tuple(s["days"] for s in out["stages"]) == days
    assert out["admin_days"] == days[0]
    assert (out["works_days"], out["calendar_days"], out["calendar_months"]) == calendar
    assert out["materials_cost_mga"] == materials
    lines = {(m["stage_code"], m["code"]): m for m in out["materials"]}
    for stage, code, qty, price, cost in MATERIAL_LINES.get(case, []):
        line = lines[(stage, code)]
        assert (line["quantity"], line["unit_price_mga"], line["cost_mga"]) == (qty, price, cost)
    assert out["model_version"] == "mada_relationnel_v1_recale"


def test_regles_du_modele() -> None:
    tana = predict()["relational"]
    codes = {m["code"] for m in tana["materials"]}
    # Hautes terres : briques, pas de parpaings ; 11 matériaux sur leurs étapes.
    assert "MAT_BRI" in codes and "MAT_PAR" not in codes
    assert len(tana["materials"]) == 29
    assert [s["code"] for s in tana["stages"]] == list(relational.STAGES)
    assert all(m["quantity"] > 0 and m["cost_mga"] > 0 for m in tana["materials"])
    # Pas de faux plafond (E11) en économique.
    eco = predict(standing="economique")["relational"]
    assert next(s["days"] for s in eco["stages"] if s["code"] == "E11") == 0


def test_mur_different_du_modele_signale() -> None:
    out = predict(materiau_mur_principal="parpaing_creux")["relational"]
    assert out["warnings"] == [
        "Matériaux par étape : ce modèle compte des murs en brique cuite dans cette région."
    ]
    assert predict()["relational"]["warnings"] == []


def test_hors_domaine_sans_bloquer_l_estimation() -> None:
    out = predict(surface_habitable_m2=42, nb_chambres=2, nb_sdb_wc=1)
    assert out["relational"] is None
    assert out["cost_mga"] > 0
    assert any("45 à 500 m²" in w for w in out["warnings"])


def test_toutes_les_regions_et_valeurs() -> None:
    for region in cat.REGIONS:
        assert predict(region=region)["relational"]["total_mga"] > 0
    for field in (
        "standing",
        "nature_sol",
        "acces_chantier",
        "installation_solaire",
        "autonomie_eau",
    ):
        for value in cat.CHOICES[field]:
            extra = {"mur_soutenement_m2": 30} if value in cat.SLOPES else {}
            out = predict(**{field: value}, **extra)["relational"]
            assert out["total_mga"] > 0 and out["calendar_days"] > 0


def test_modele_absent(monkeypatch: pytest.MonkeyPatch, tmp_path: Any) -> None:
    relational._load.cache_clear()
    monkeypatch.setattr(relational, "path", lambda: tmp_path / "absent.joblib")
    try:
        out = predict()
        assert out["relational"] is None
        assert any("indisponibles" in w for w in out["warnings"])
    finally:
        relational._load.cache_clear()
