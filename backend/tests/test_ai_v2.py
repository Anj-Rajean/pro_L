"""Modèles du projet (ml_complet, ml02_v2) : identiques au script officiel predict.py, toutes les
valeurs admises, effectif moyen, domaine d'entraînement et garde-fous (sans base de données)."""

from __future__ import annotations

import math
from datetime import date
from decimal import Decimal
from typing import Any

import pytest

from app.ai import router as ai_router
from app.ai import v03, v2
from app.ai import v2_catalog as cat
from app.ai.predictor import ModelUnavailableError
from app.ai.schemas import ProjectV2In
from app.core import clock
from app.core.errors import AppError

pytestmark = pytest.mark.skipif(
    not all(v2.available(c) for c in cat.FILES), reason="modèles du projet absents de models/"
)

BASE: dict[str, Any] = {**cat.DEFAULTS, "zone_cyclonique": False}
NOSY_BE = {
    "region": "Diana", "zone_cyclonique": True, "surface_habitable_m2": 180, "nb_niveaux": 1,
    "nb_chambres": 5, "nb_sdb_wc": 4, "nature_sol": "sableux_cotier",
    "materiau_mur_principal": "parpaing_creux", "type_toiture": "tuile", "standing": "haut_standing",
    "installation_solaire": "autonomie_lithium_complete", "autonomie_eau": "forage_chateau_eau",
    "hauteur_sous_plafond_m": 3.5,
}  # fmt: skip

# Sorties du script officiel models/ml_complet/predict.py (exemples TANA et NOSY_BE de son
# __main__), exécuté le 28/12/2026 après recalage de l'acier et des tuiles sur des devis
# malgaches ; prix et durées inchangés : prix/m², budget, gros œuvre, second
# œuvre (jours), ciment (sacs), briques, parpaings, total des barres de fer.
REFERENCE = [
    ({}, (1_638_000, 245_700_000, 106, 106, 668, 26_527, 0, 471)),
    (NOSY_BE, (4_423_000, 796_140_000, 97, 185, 736, 0, 6_110, 489)),
]
REFS = {
    "labour.share": Decimal(35),
    "labour.daily_wage": Decimal(25000),
    "labour.days_per_month": Decimal(22),
}


def predict(**changes: Any) -> dict[str, Any]:
    return v2.predict_project(ProjectV2In(**{**BASE, **changes}), refs=REFS)


def qty(out: dict[str, Any], code: str) -> float:
    return next((q["quantity"] for q in out["quantities"] if q["code"] == code), 0)


@pytest.mark.parametrize(("changes", "expected"), REFERENCE)
def test_identique_au_script_officiel(changes: dict[str, Any], expected: tuple[Any, ...]) -> None:
    out = predict(**changes)
    got = (
        out["cost_m2_mga"],
        out["cost_mga"],
        out["duration_structural_days"],
        out["duration_finishing_days"],
        qty(out, "total_ciment_sacs_50kg"),
        qty(out, "total_briques_cuites_pcs"),
        qty(out, "total_parpaings_pcs"),
        out["purchase_order"]["total_bars"],
    )
    assert got == expected
    assert out["duration_total_days"] == expected[2] + expected[3]
    assert out["model_version"] == "ml_complet_v2_mada"


def test_bon_de_commande_de_l_exemple() -> None:
    order = predict()["purchase_order"]
    assert (order["sand_trucks"], order["gravel_trucks"], order["tile_glue_bags"]) == (12, 9, 25)
    assert [r["bars"] for r in order["rebars"]] == [147, 138, 124, 62]


def test_effectif_moyen_selon_le_referentiel() -> None:
    out = predict()
    # 245 700 000 Ar × 35 % ÷ 25 000 Ar = 3 439 jours de travail ; 212 j × 22/30 = 155,5 j ouvrés.
    assert out["labour"]["worker_days"] == 3439
    assert out["labour"]["workers"] == math.ceil(3439.8 / (212 * 22 / 30))
    assert "35 %" in out["labour"]["basis"]
    assert v2.predict_project(ProjectV2In(**BASE))["labour"] is None


def test_regles_du_script_sur_les_quantites() -> None:
    eco = predict(standing="economique", materiau_mur_principal="parpaing_creux")
    assert qty(eco, "total_faux_plafond_m2") == 0  # pas de faux plafond en économique
    assert qty(eco, "total_briques_cuites_pcs") == 0 and qty(eco, "total_parpaings_pcs") > 0
    assert all(q["quantity"] > 0 for q in eco["quantities"])


# La saison n'est pas saisie : elle est déduite du mois de démarrage.
@pytest.mark.parametrize("field", [f for f in cat.CHOICES if f != "saison_demarrage"])
def test_toutes_les_valeurs_de_chaque_variable(field: str) -> None:
    for value in cat.CHOICES[field]:
        extra = {"mur_soutenement_m2": 30} if value in cat.SLOPES else {}
        out = predict(**{field: value}, **extra)
        assert out["cost_mga"] > 0 and math.isfinite(out["cost_mga"])
        assert 0 < out["duration_total_days"] < 2000
        assert out["labour"]["workers"] >= 2
        assert qty(out, "total_ciment_sacs_50kg") > 0


def test_saison_deduite_du_mois() -> None:
    assert [cat.season(m) for m in range(1, 13)] == ["pluies"] * 3 + ["seche"] * 7 + ["pluies"] * 2
    for month in range(1, 13):
        assert predict(mois_demarrage=month)["cost_mga"] > 0
    # Saison des pluies : gros œuvre plus long (même règle que les données du modèle).
    rainy, dry = predict(mois_demarrage=1), predict(mois_demarrage=5)
    assert rainy["duration_structural_days"] > dry["duration_structural_days"]


def test_toutes_les_regions_de_l_application() -> None:
    for region in cat.REGIONS:
        assert predict(region=region)["cost_mga"] > 0


def test_cout_des_materiaux_jamais_invente() -> None:
    assert predict()["material_costs"]["total_mga"] > 0
    out = predict(nature_sol="rocheux")
    assert out["material_costs"] is None
    assert any("Rocheux" in w for w in out["warnings"])


def test_plus_grand_coute_plus_et_consomme_plus() -> None:
    small, big = predict(surface_habitable_m2=80), predict(surface_habitable_m2=300)
    assert big["cost_mga"] > small["cost_mga"]
    assert qty(big, "total_ciment_sacs_50kg") > qty(small, "total_ciment_sacs_50kg")


def test_annee_future_conserve_la_base_des_prix_et_la_duree_en_mois() -> None:
    reference, future = predict(annee=2026), predict(annee=2027)
    assert future["cost_mga"] == reference["cost_mga"]
    assert future["material_costs"] == reference["material_costs"]
    assert future["relational"]["total_mga"] == reference["relational"]["total_mga"]
    assert future["duration_months"] == reference["duration_months"]
    assert any("ariary de 2026" in warning for warning in future["warnings"])


def test_fenetre_de_demarrage_traverse_le_changement_d_annee() -> None:
    months = cat.allowed_start_months(date(2026, 12, 21))
    assert len(months) == 37
    assert months[0] == (2026, 12)
    assert months[24] == (2028, 12)
    assert months[36] == (2029, 12)
    assert cat.start_month_offset(2029, 1, date(2026, 12, 21)) == 25
    assert "12/2026 à 12/2029" in cat.start_date_message(date(2026, 12, 21))


def test_api_valide_le_seuil_de_24_et_la_limite_de_36_mois(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    monkeypatch.setattr(clock, "today", lambda: date(2026, 12, 21))
    assert ai_router._check_start_date(2028, 12) == 24
    assert ai_router._check_start_date(2029, 1) == 25
    assert ai_router._check_start_date(2029, 12) == 36
    with pytest.raises(AppError) as invalid:
        ai_router._check_start_date(2030, 1)
    assert invalid.value.code == "invalid_start_date"
    assert ai_router._with_horizon_warning({"warnings": []}, 24)["warnings"] == []
    assert "indicatifs" in ai_router._with_horizon_warning({"warnings": []}, 25)["warnings"][0]


def test_comparaison_v03_utilise_aussi_l_annee_de_reference(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    years: list[int] = []

    def fake_predict(
        code: str, row: dict[str, Any], warnings: list[str] | None = None
    ) -> dict[str, float]:
        years.append(row["start_year"])
        return {"ML01": {"cost_mga": 1.0}, "ML02": {"duration_months": 1.0}, "ML03": {}}[code]

    monkeypatch.setattr(v03, "predict", fake_predict)
    result = v03.project(ProjectV2In(**{**BASE, "annee": 2027}))
    assert years == [2026, 2026, 2026]
    assert any("ariary de 2026" in warning for warning in result["warnings"])


@pytest.mark.parametrize(
    "change",
    [
        {"annee": 2101},
        {"surface_habitable_m2": 30},
        {"nb_niveaux": 5},
        {"hauteur_sous_plafond_m": 2.5},
        {"nature_sol": "argile"},
        {"region": "Paris"},
        {"zone_cyclonique": None},
        {"nature_sol": "pente_forte", "mur_soutenement_m2": 0},
    ],
)
def test_hors_domaine_ou_inconnu_refuse(change: dict[str, Any]) -> None:
    with pytest.raises(ValueError):
        ProjectV2In(**{**BASE, **change})


def test_variable_manquante_refusee() -> None:
    incomplete = {k: v for k, v in BASE.items() if k != "nature_sol"}
    with pytest.raises(ValueError, match="nature_sol"):
        ProjectV2In(**incomplete)


def test_version_de_xgboost_differente_refusee(monkeypatch: pytest.MonkeyPatch) -> None:
    import xgboost

    v2._load.cache_clear()
    monkeypatch.setattr(xgboost, "__version__", "0.0.1")
    try:
        with pytest.raises(ModelUnavailableError, match=r"3\.4\.1"):
            v2.load(cat.PROJECT)
    finally:
        v2._load.cache_clear()


def test_categories_differentes_du_modele_refusees(monkeypatch: pytest.MonkeyPatch) -> None:
    v2._load.cache_clear()
    monkeypatch.setitem(cat.CHOICES, "standing", {"luxe": "Luxe"})
    try:
        with pytest.raises(ModelUnavailableError, match="standing"):
            v2.load(cat.PROJECT)
    finally:
        v2._load.cache_clear()


@pytest.mark.parametrize(
    ("change", "message"),
    [
        ({"nb_chambres": 1}, "3 chambres"),
        ({"nb_sdb_wc": 1}, "2 salles d’eau"),
        ({"surface_habitable_m2": 79}, "80 m²"),
        ({"nb_chambres": 7}, "84 m²"),
        ({"nb_niveaux": 1, "nb_chambres": 6}, "maximum 5 chambres"),
        ({"nb_niveaux": 1, "nb_sdb_wc": 5}, "maximum 4 salles"),
        ({"nb_niveaux": 2, "nb_chambres": 11, "surface_habitable_m2": 150}, "maximum 10 chambres"),
    ],
)
def test_project_layout(change: dict[str, int], message: str) -> None:
    house = {**BASE, "nb_niveaux": 4, "nb_chambres": 3, "nb_sdb_wc": 2, "surface_habitable_m2": 80}
    ProjectV2In(**house)
    with pytest.raises(ValueError, match=message):
        ProjectV2In(**{**house, **change})
