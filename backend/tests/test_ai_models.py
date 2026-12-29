"""Modèles ML04 à ML07 appelés directement : exemples des scripts d'entraînement, robustesse sur
toutes les valeurs acceptées et cohérence des résultats (sans base de données)."""

from __future__ import annotations

import math
from decimal import Decimal
from pathlib import Path

import numpy as np
import pandas as pd
import pytest
from pydantic import ValidationError

from app.ai import catalog, costs, predictor, quantities, takeoff
from app.ai.schemas import MeasureOut, QuantityAiIn, StageAiIn, TaskAiIn, TaskQuantityOut
from app.core.errors import AppError

pytestmark = pytest.mark.skipif(
    not all(predictor.available(c) for c in catalog.MODEL_DIRS),
    reason="modèles ML04 à ML06 absents du dossier models/",
)


def _raw(code: str, row: dict[str, object]) -> float:
    """Appel direct du modèle, comme dans la section « Exemple d'utilisation » des scripts."""
    a = predictor.load(code)
    cols = a["entrees_numeriques"] + a["entrees_categorielles"]
    return float(a["modele"].predict(pd.DataFrame([row])[cols])[0])


def test_ml04_identique_a_l_exemple_du_script() -> None:
    expected = _raw("ML04", {
        "tasks": 5, "quantity_kg": 6000, "quantity_m": 0, "quantity_m2": 900, "quantity_m3": 60,
        "quantity_point": 0, "surface_m2": 300, "num_floors": 3, "start_year": 2026, "start_month": 3,
        "stage_code": "E03", "country": "Madagascar", "building_type": "maison individuelle (R+2)",
        "region": "Analamanga", "delai_jours": np.nan, "effectif_moyen": np.nan,
    })  # fmt: skip
    body = StageAiIn(
        stage_code="E03", tasks=5, quantity_kg=6000, quantity_m2=900, quantity_m3=60,
        surface_m2=300, num_floors=3, start_year=2026, start_month=3,
    )  # fmt: skip
    assert predictor.predict_stage(body)["duration_days"] == pytest.approx(expected, abs=0.05)


def test_ml04_plus_long_quand_le_batiment_grandit() -> None:
    durations = [
        predictor.predict_stage(
            StageAiIn(
                stage_code="E03", tasks=5, surface_m2=s, num_floors=2,
                quantity_m3=0.35 * s, quantity_m2=4.5 * s, quantity_kg=20 * s,
            )
        )["duration_days"]
        for s in (60, 200, 600)
    ]  # fmt: skip
    assert durations == sorted(durations)
    assert durations[-1] > 2 * durations[0]


def test_ml04_suit_le_delai_du_chantier() -> None:
    base = {"stage_code": "E03", "tasks": 5, "surface_m2": 200, "num_floors": 2, "quantity_m2": 900}

    def days(**dates: str) -> float:
        return float(predictor.predict_stage(StageAiIn(**base, **dates))["duration_days"])

    alone = days()
    short = days(site_start="2026-01-05", site_end="2026-04-30")
    long = days(site_start="2026-01-05", site_end="2027-01-29")
    assert short < long
    # Un délai absurde ne donne pas une durée absurde.
    assert alone / 3 < days(site_start="2026-01-05", site_end="2026-01-06") < alone
    assert alone < days(site_start="2026-01-05", site_end="2035-01-05") < alone * 3


def test_ecart_habituel_affiche(monkeypatch: pytest.MonkeyPatch) -> None:
    stage = StageAiIn(stage_code="E03", tasks=5, surface_m2=200, num_floors=2, quantity_m2=900)
    task = TaskAiIn(
        task_type="T03", material_type="béton armé M25", stage_code="E03", work_quantity=40
    )
    monkeypatch.setattr(
        predictor,
        "_evaluation",
        lambda: {
            "ML04": {"ecart_pct": 25.5, "valeurs": 37, "par_cle": {}},
            "ML05": {
                "ecart_pct": 55.7,
                "valeurs": 48,
                "par_cle": {"T03": {"ecart_pct": 49.4, "valeurs": 7}},
            },
            "ML06": {
                "ecart_pct": 6.1,
                "valeurs": 78,
                "par_cle": {
                    "T03": {"ecart_pct": 5.7, "valeurs": 50},
                    "T07": {"ecart_pct": 88.3, "valeurs": 2},
                },
            },
        },
    )
    assert "Écart habituel : 26 %." in predictor.predict_stage(stage)["notice"]
    expected = "Écart habituel : 49 % pour les heures, 6 % pour les matériaux."
    assert expected in predictor.predict_task(task)["notice"]
    # Matériaux trop peu vérifiés pour cette tâche : l'écart du modèle entier serait trompeur.
    tiles = TaskAiIn(task_type="T07", material_type="grès cérame", work_quantity=40)
    assert "pour les matériaux" not in predictor.predict_task(tiles)["notice"]
    # Trop peu de valeurs pour la tâche : écart du modèle entier.
    few = {"ecart_pct": 55.7, "valeurs": 48, "par_cle": {"T03": {"ecart_pct": 2, "valeurs": 3}}}
    monkeypatch.setattr(predictor, "_evaluation", lambda: {"ML05": few})
    assert predictor.usual_gap("ML05", "T03") == "56 %"
    monkeypatch.setattr(predictor, "_evaluation", dict)
    assert "Écart habituel" not in predictor.predict_stage(stage)["notice"]


def test_evaluation_absente_ou_illisible(monkeypatch: pytest.MonkeyPatch, tmp_path: Path) -> None:
    monkeypatch.setattr(predictor, "models_dir", lambda: tmp_path)
    predictor._evaluation.cache_clear()
    try:
        assert predictor.usual_gap("ML01") is None
        predictor._evaluation.cache_clear()
        (tmp_path / "evaluation.json").write_text("[", encoding="utf-8")
        assert predictor.usual_gap("ML01") is None
    finally:
        predictor._evaluation.cache_clear()


def test_ml04_plus_court_avec_plus_d_ouvriers() -> None:
    days = [
        predictor.predict_stage(
            StageAiIn(
                stage_code="E03", tasks=5, surface_m2=200, num_floors=2, average_workers=w,
                quantity_m3=70, quantity_m2=900, quantity_kg=4000,
            )
        )["duration_days"]
        for w in (4, 10, 25)
    ]  # fmt: skip
    assert days == sorted(days, reverse=True) and days[0] > days[-1]


@pytest.mark.parametrize(
    "dates",
    [
        {"site_start": "2026-01-05"},
        {"site_start": "2026-01-05", "site_end": "2026-01-05"},
        {"site_start": "2026-01-05", "site_end": "2046-01-05"},
    ],
)
def test_ml04_refuse_un_delai_incoherent(dates: dict[str, str]) -> None:
    with pytest.raises(ValidationError):
        StageAiIn(stage_code="E03", tasks=1, surface_m2=100, num_floors=1, **dates)


def test_ml05_identique_a_l_exemple_du_script() -> None:
    row = {"work_quantity": 40.0, "work_area": np.nan, "work_volume": 40.0, "stage_code": "E03",
           "task_type": "T03", "work_unit": "cum", "material_type": "béton armé M25"}  # fmt: skip
    expected = _raw("ML05", row) * 40
    body = TaskAiIn(
        task_type="T03", material_type="béton armé M25", work_quantity=40, stage_code="E03"
    )
    out = predictor.predict_task(body)
    assert out["labour_hours"] == pytest.approx(expected, abs=0.05)
    assert out["duration_days"] == pytest.approx(expected / 48, abs=0.05)


@pytest.mark.parametrize("task", list(catalog.TASKS))
def test_toutes_les_taches_et_materiaux(task: str) -> None:
    for material in catalog.TASK_MATERIALS[task]:
        for stage in catalog.TASK_STAGES[task]:
            out = predictor.predict_task(
                TaskAiIn(task_type=task, material_type=material, work_quantity=25, stage_code=stage)  # type: ignore[arg-type]
            )
            assert math.isfinite(out["labour_hours"]) and out["labour_hours"] > 0
            if task in catalog.ML06_TASKS:
                assert out["materials"] is not None
                assert all(m["quantity"] > 0 for m in out["materials"])
            else:
                assert out["materials"] is None


def test_plus_de_travaux_plus_d_heures() -> None:
    task = {"task_type": "T04", "material_type": "brique"}
    h10, h100 = (
        predictor.predict_task(TaskAiIn(**task, work_quantity=q))["labour_hours"] for q in (10, 100)
    )
    assert h100 > h10


def test_version_de_scikit_learn_differente_refusee(monkeypatch: pytest.MonkeyPatch) -> None:
    import sklearn

    predictor._load.cache_clear()
    monkeypatch.setattr(sklearn, "__version__", "0.0.1")
    try:
        with pytest.raises(predictor.ModelUnavailableError, match=r"1\.10\.0"):
            predictor.load("ML04")
    finally:
        predictor._load.cache_clear()


def _cost(**task: object) -> tuple[dict[str, object], dict[str, object]]:
    body = TaskAiIn(**task)  # type: ignore[arg-type]
    result = predictor.predict_task(body)
    refs = {"labour.daily_wage": Decimal(25000)}
    return result, costs.task_cost(result, body, refs)


@pytest.mark.parametrize(
    ("task", "material", "hours", "code", "quantity"),
    [
        ("T13", "bois de charpente", 101.27, "bois_m3", 1.05),
        ("T14", "panneau isoplane", 5.31, "panneau_bois_m2", 1.0),
        ("T15", "plaque de plâtre", 5.6, "plaque_platre_m2", 1.05),
        ("T16", "WC", 24.0, "appareil_sanitaire_u", 1),
        ("T18", "grillage soudé", 1.4, "grillage_m2", 0.9),
        ("T19", "moellons", 23.52, "moellons_m3", 1.0),
    ],
)
def test_nouvelles_taches_fideles_au_bareme(
    task: str, material: str, hours: float, code: str, quantity: float
) -> None:
    """Heures et matériaux par unité de l'article APSR 2021 cité dans ml/src/features."""
    out = predictor.predict_task(TaskAiIn(task_type=task, material_type=material, work_quantity=10))  # type: ignore[arg-type]
    assert out["labour_hours"] == pytest.approx(hours * 10, rel=0.02)
    found = {m["code"]: m["quantity"] for m in out["materials"]}
    assert found[code] == pytest.approx(quantity * 10, rel=0.02)


@pytest.mark.parametrize(
    ("task", "material", "code", "low", "high"),
    [
        ("T03", "béton armé M25", "ciment_kg", 345, 365),
        ("T03", "béton 1:4:8", "ciment_kg", 145, 165),
        ("T04", "brique", "ciment_kg", 5, 9),
        ("T09", "mortier 1:6", "ciment_kg", 4, 6),
    ],
)
def test_materiaux_proches_des_etudes_malgaches(
    task: str, material: str, code: str, low: float, high: float
) -> None:
    """Fourchette lue dans les sous-détails de prix de `reel_materiaux_par_unite.csv`."""
    out = predictor.predict_task(
        TaskAiIn(task_type=task, material_type=material, work_quantity=100)
    )  # type: ignore[arg-type]
    found = {m["code"]: m["quantity"] / 100 for m in out["materials"]}
    assert low <= found[code] <= high
    assert "matériaux viennent d’études de prix malgaches" in out["warnings"][0]


def test_origine_des_heures_et_des_materiaux() -> None:
    assert predictor._basis(False, None).startswith("Les heures viennent d’un barème")
    both = predictor._basis(True, True)
    assert (
        both == "Les heures et les matériaux viennent d’études de prix malgaches, pas de chantiers."
    )
    mixed = predictor._basis(True, False)
    assert "malgaches ; les matériaux viennent d’un barème" in mixed


def test_plomberie_donne_la_longueur_de_tube() -> None:
    out = predictor.predict_task(TaskAiIn(task_type="T11", material_type="PVC", work_quantity=40))
    assert [(m["code"], m["quantity"]) for m in out["materials"]] == [("tuyau_m", 40)]
    assert any("Raccords" in w for w in out["warnings"])


def test_nouvelle_tache_refusee_par_v03_et_appareils_entiers() -> None:
    with pytest.raises(ValidationError, match="V03"):
        TaskAiIn(engine="v03", task_type="T16", material_type="WC", work_quantity=2)
    with pytest.raises(ValidationError, match="entier"):
        TaskAiIn(task_type="T16", material_type="WC", work_quantity=1.5)


def test_cout_detaille_et_prix_manquants_signales() -> None:
    result, cost = _cost(task_type="T04", material_type="brique", work_quantity=50)
    assert cost["labour_mga"] == pytest.approx(result["labour_hours"] * 25000 / 8, abs=1)
    assert cost["total_mga"] == cost["labour_mga"] + cost["materials_mga"]
    lines = {line["code"]: line for line in cost["lines"]}
    assert lines["ciment_kg"]["unit_price_mga"] >= 41_000 / 50  # prix du sac de 50 kg
    assert cost["unpriced"] == []
    # Le prix de la brique artisanale ne vaut pas pour un bloc AAC.
    _, block = _cost(task_type="T04", material_type="bloc AAC", work_quantity=50)
    assert "briques_u" not in {line["code"] for line in block["lines"]}
    _, wc = _cost(task_type="T16", material_type="WC", work_quantity=2)
    assert wc["unpriced"] == ["Appareils sanitaires"] and wc["materials_mga"] == 0


def test_cout_suit_la_region() -> None:
    base = {"task_type": "T03", "material_type": "béton armé M25", "work_quantity": 10}
    _, tana = _cost(**base, region="Analamanga")
    _, diana = _cost(**base, region="Diana")
    assert diana["materials_mga"] == pytest.approx(tana["materials_mga"] * 1.45, rel=0.001)
    assert diana["labour_mga"] == tana["labour_mga"]


# Grandeurs d'une maison de 150 m² à deux niveaux que le projet ne donne pas toujours.
HOUSE = {
    "excavation": 40, "foundation_concrete": 15, "total_concrete": 45, "wall_area": 300,
    "plaster_area": 650, "doors": 8, "toilets": 2,
}  # fmt: skip


def _estimated(key: str, surface: float = 150, levels: int | None = 2) -> dict[str, object]:
    names = quantities.asked(predictor.load("ML07")["activites"][key])
    return predictor.predict_quantity(
        QuantityAiIn(
            task_type=key[4:],  # type: ignore[arg-type]
            stage_code=key[:3],  # type: ignore[arg-type]
            surface_m2=surface,
            num_floors=levels,
            inputs={n: HOUSE[n] for n in names},
        )
    )


def test_ml07_couvre_toutes_ses_taches() -> None:
    fields = quantities.fields(predictor.load("ML07"))
    assert {k[4:] for k in fields} == set(catalog.ML07_TASKS)
    assert [f["name"] for f in fields["E03-T05"]["inputs"]] == ["total_concrete"]
    assert fields["E03-T05"]["inputs"][0]["tasks"] == ["E02-T03", "E03-T03"]
    # Surface et niveaux viennent du projet : ils ne sont jamais demandés.
    assert fields["E03-T04"]["inputs"] == [] and fields["E03-T04"]["gap_percent"] == 15
    assert fields["E04-T11"]["gap_percent"] is None
    for field in fields.values():
        TaskQuantityOut.model_validate(field)
    known = {n for a in predictor.load("ML07")["activites"].values() for n in quantities.asked(a)}
    assert known <= set(quantities.INPUTS)


@pytest.mark.parametrize(
    ("key", "quantity"),
    [
        # Formules de ml_amelioration/entrainement/boucle_retenus.py, refaites à la main.
        ("E02-T01", 0.5389 * 40),
        ("E02-T02", 1.8644 * 15),
        ("E02-T03", 0.12073 * math.sqrt(75 * 150)),
        ("E03-T03", 0.10825 * 150 * math.sqrt(2)),
        ("E03-T04", 2.2197 * math.sqrt(150 * 4 * math.sqrt(75) * 2)),
        ("E03-T05", 52.29 * 45),
        ("E03-T06", 3.749 * math.sqrt(45 * 150)),
        ("E03-T12", 0.9718 * 75),
        ("E04-T09", 2 * 300 + 150),
        ("E04-T10", 3 * 8),
        ("E05-T07", 0.728 * 150),
        ("E05-T08", 650),
        ("E05-T16", 3 * 2),
    ],
)
def test_formules_ml07(key: str, quantity: float) -> None:
    out = _estimated(key)
    assert out["quantity"] == pytest.approx(quantity, rel=0.001)
    assert out["method"] == "devis"
    assert 0 < out["low"] <= out["quantity"] <= out["high"]  # type: ignore[operator]
    assert out["projects"] >= 8  # type: ignore[operator]
    assert "écart habituel de" in out["warnings"][0]  # type: ignore[index]


def test_enduit_sans_plafond_sur_un_seul_niveau() -> None:
    assert _estimated("E04-T09", levels=1)["quantity"] == 600


def test_ml07_demande_les_donnees_manquantes() -> None:
    with pytest.raises(AppError, match="Il manque : volume des fouilles") as error:
        predictor.predict_quantity(QuantityAiIn(task_type="T01", surface_m2=150, num_floors=2))
    assert error.value.code == "incomplete_measurements"
    with pytest.raises(AppError, match="nombre de niveaux"):
        _estimated("E03-T12", levels=None)
    for inputs, message in [
        ({"doors": 1.5}, "nombre entier"),
        ({"doors": -1}, "valeur positive"),
        ({"slab_area": 10}, "Mesure non prévue"),
    ]:
        with pytest.raises(ValidationError, match=message):
            QuantityAiIn(task_type="T10", surface_m2=150, inputs=inputs)
    with pytest.raises(ValidationError, match="pas les deux"):
        QuantityAiIn(task_type="T10", measurements={"sockets": 4}, inputs={"doors": 2})


def test_ml07_sans_formule_dit_que_l_ecart_n_est_pas_mesure() -> None:
    out = _estimated("E04-T11", levels=None)
    assert out["quantity"] == pytest.approx(0.25 * 150, rel=0.01)
    assert "écart non mesuré" in out["warnings"][0]  # type: ignore[index]


def test_quantite_selon_l_etape_et_taches_non_couvertes() -> None:
    assert _estimated("E02-T03")["quantity"] < _estimated("E03-T03")["quantity"]  # type: ignore[operator]
    assert any("hors des projets" in w for w in _estimated("E03-T03", 2900)["warnings"])  # type: ignore[attr-defined]
    with pytest.raises(ValidationError, match="quantité de référence"):
        QuantityAiIn(task_type="T13", surface_m2=200)


def test_ml05_recale_annonce_son_origine() -> None:
    steel, wall = (
        predictor.predict_task(TaskAiIn(task_type=t, material_type=m, work_quantity=100))
        for t, m in (("T05", "acier Fe 500"), ("T04", "brique"))
    )
    assert "études de prix malgaches" in steel["warnings"][0]
    assert wall["warnings"][0].startswith("Les heures viennent d’un barème de référence")


def _measured(task: str, stage: str | None = None, **values: float) -> dict[str, object]:
    return predictor.predict_quantity(
        QuantityAiIn(task_type=task, stage_code=stage, measurements=values)  # type: ignore[arg-type]
    )


@pytest.mark.parametrize(
    ("task", "stage", "values", "quantity"),
    [
        ("T01", None, {"fill_area": 80, "fill_thickness": 0.3}, 24),
        ("T02", None, {"trench_length": 40, "trench_width": 0.6, "trench_depth": 0.8}, 19.2),
        ("T03", "E02", {"footing_length": 40, "footing_width": 0.6, "footing_height": 0.25}, 6),
        ("T03", "E03", {"slab_area": 100, "slab_thickness": 0.15}, 15),
        (
            "T03",
            "E03",
            {
                "slab_area": 100,
                "slab_thickness": 0.15,
                "beam_length": 50,
                "beam_width": 0.2,
                "beam_height": 0.3,
            },
            18,
        ),
        ("T04", None, {"wall_length": 20, "wall_height": 2.8, "openings": 6}, 50),
        ("T05", None, {"concrete": 12, "steel_ratio": 90}, 1080),
        ("T06", None, {"beam_length": 50, "formed_width": 0.8}, 40),
        ("T07", None, {"floor_area": 90, "wall_length": 12, "wall_height": 2}, 114),
        (
            "T08",
            None,
            {
                "wall_length": 20,
                "wall_height": 2.8,
                "wall_sides": 2,
                "openings": 6,
                "ceiling_area": 30,
            },
            130,
        ),
        ("T09", None, {"wall_length": 20, "wall_height": 2.8, "wall_sides": 2, "openings": 6}, 100),
        ("T10", None, {"sockets": 14, "lights": 9}, 23),
        ("T12", None, {"roof_area": 100}, 100),
        ("T12", None, {"roof_area": 100, "roof_slope": 75}, 125),
        ("T14", None, {"opening_count": 5, "opening_width": 1.2, "opening_height": 2}, 12),
    ],
)
def test_metre_du_plan(
    task: str, stage: str | None, values: dict[str, float], quantity: float
) -> None:
    out = _measured(task, stage, **values)
    assert out["quantity"] == pytest.approx(quantity)
    assert out["method"] == "metre" and out["low"] is None and out["high"] is None


def test_metre_formule_lisible_et_sans_modele(monkeypatch: pytest.MonkeyPatch) -> None:
    def unused(_: str) -> None:
        raise AssertionError("Le métré ne doit charger aucun modèle.")

    monkeypatch.setattr(predictor, "load", unused)
    out = _measured("T09", wall_length=20, wall_height=2.8, wall_sides=2, openings=6)
    assert out["formula"] == "20 m × 2,8 m × 2 faces − 6 m² × 2 faces"
    assert _measured("T12", roof_area=100, roof_slope=30)["formula"] == "100 m², pente 30 %"


@pytest.mark.parametrize(
    ("task", "values", "message"),
    [
        ("T04", {"wall_length": 20}, "Il manque : hauteur des murs."),
        ("T04", {"openings": 6}, "Il manque : longueur des murs, hauteur des murs."),
        ("T04", {"wall_length": 2, "wall_height": 2, "openings": 6}, "dépassent"),
        ("T08", {"wall_sides": 2}, "Mesures incomplètes"),
        ("T08", {"wall_length": 20, "ceiling_area": 30}, "Il manque : hauteur des murs"),
        ("T12", {"roof_slope": 30}, "Il manque : surface couverte au sol"),
        ("T01", {"fill_area": 0.01, "fill_thickness": 0.01}, "trop petite"),
    ],
)
def test_metre_incomplet_ou_impossible(task: str, values: dict[str, float], message: str) -> None:
    with pytest.raises(AppError, match=message):
        _measured(task, **values)


@pytest.mark.parametrize(
    ("task", "values", "message"),
    [
        ("T04", {"slab_area": 20}, "Mesure non prévue"),
        ("T11", {"wall_length": 20}, "Mesure non prévue"),
        ("T04", {"wall_length": -1, "wall_height": 2}, "valeur positive"),
        ("T04", {"wall_length": math.nan, "wall_height": 2}, "valeur positive"),
        ("T10", {"sockets": 1.5}, "nombre entier"),
    ],
)
def test_mesures_refusees(task: str, values: dict[str, float], message: str) -> None:
    with pytest.raises(ValidationError, match=message):
        QuantityAiIn(task_type=task, measurements=values)  # type: ignore[arg-type]
    with pytest.raises(ValidationError, match="surface bâtie ou les mesures"):
        QuantityAiIn(task_type=task)  # type: ignore[arg-type]


def test_champs_de_mesure_valides_pour_chaque_tache() -> None:
    for key, measures in takeoff.fields().items():
        assert key[-3:] in catalog.ML07_TASKS and measures
        MeasureOut.model_validate(measures[0])


@pytest.mark.parametrize("engine", ["legacy", "v03"])
def test_rendement_saisi_remplace_ml05(engine: str, monkeypatch: pytest.MonkeyPatch) -> None:
    task = {
        "engine": engine,
        "task_type": "T03",
        "material_type": "béton armé M25",
        "work_quantity": 30,
        "workers": 5,
    }
    model = predictor.predict_task(TaskAiIn(**task))
    if engine == "legacy":
        load = predictor.load
        monkeypatch.setattr(
            predictor, "load", lambda code: pytest.fail("ML05") if code == "ML05" else load(code)
        )
    out = predictor.predict_task(TaskAiIn(**task, daily_output=7.5))
    assert (out["duration_days"], out["labour_hours"]) == (4, 160)
    assert out["materials"] == model["materials"]
    assert "7,5 m³ par jour avec 5 ouvriers" in out["warnings"][0]
    with pytest.raises(AppError, match="rendement"):
        predictor.predict_task(TaskAiIn(**task, daily_output=0.01))
