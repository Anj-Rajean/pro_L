import numpy as np
import pandas as pd
import pytest

pytest.importorskip("torch")

import pytorch_synthetic as trainer


def test_all_partitions_in_final_fit_but_no_documentary_or_zero_duration():
    rows = pd.DataFrame(
        {
            "project_id": ["A", "B", "C", "D", "E"],
            "id": list("ABCDE"),
            "split": ["train", "test", "validation", "train", "train"],
            "donnee_synthetique": [True, True, True, False, True],
            "duration_months": [4.0, 6.0, 3.0, 7.0, 0.0],
            "cible_apprenable": [True] * 5,
        }
    )
    synthetic = trainer.training_rows("ML02", rows)
    assert set(synthetic.project_id) == {"A", "B", "C"}
    fit, validation = trainer.selection_split(synthetic)
    assert set(fit.project_id).isdisjoint(validation.project_id)
    assert set(fit.project_id) | set(validation.project_id) == {"A", "B", "C"}
    rows.loc[3, "project_id"] = "A"
    with pytest.raises(ValueError, match="projet"):
        trainer.training_rows("ML02", rows)


def test_supplements_never_include_real_rows_or_duplicate_ids():
    rows = pd.DataFrame({"id": ["p1"], "donnee_synthetique": [True], "cost_mga": [30]})
    extra = pd.DataFrame(
        {
            "id": ["p1", "p2", "p3"],
            "donnee_synthetique": [True, True, False],
            "cost_mga": [30, 40, 99],
        }
    )
    merged = trainer.supplement(rows, extra)
    assert merged.id.tolist() == ["p1", "p2"]
    assert merged.cost_mga.tolist() == [30, 40]


def test_budget_preserves_known_v01_categories():
    docs = pd.DataFrame(
        {
            "building_type": ["Bâtiment R+1 à usage d'habitation"],
            "structure_type": ["Béton armé C25/30 + briques pleines"],
            "finishing_level": ["Moyen Standing"],
            "num_floors": [2],
        }
    )
    encoded = trainer.budget_features(docs)
    assert encoded.structure_type.tolist() == ["beton_arme"]
    assert encoded.finishing_level.tolist() == ["standard"]
    assert encoded.building_type.notna().all()


def test_task_refit_uses_all_quantities_and_reloads(tmp_path):
    rows = pd.DataFrame(
        {
            "project_id": list("ABCDEF"),
            "id": list("abcdef"),
            "donnee_synthetique": True,
            "stage_code": "E04",
            "task_type": "T09",
            "work_unit": "sqm",
            "material_type": "mortier",
            "work_quantity": [2, 4, 1, 2, 4, 1],
            "labour_hours": [3, 6, 1.5, 3, 6, 1.5],
            "provenance": "synthetique",
            "split": ["train", "validation", "test"] * 2,
        }
    )
    path = tmp_path / "task.pt"
    info = trainer.optimize("ML05", rows, path, epochs=2)
    assert info["n_final"] == 6
    actual = trainer.predict(path, rows.assign(work_quantity=10))
    np.testing.assert_allclose(actual.labour_hours, 15.0, rtol=1e-5)
    with pytest.raises(FileExistsError):
        trainer.optimize("ML05", rows, path, epochs=2)


def test_refuse_non_synthetic_input_to_optimizer(tmp_path):
    with pytest.raises(ValueError, match="synthétique"):
        trainer.optimize(
            "ML01",
            pd.DataFrame({"donnee_synthetique": [False]}),
            tmp_path / "x.pt",
            epochs=1,
        )


def test_network_round_trip_with_two_simulation_families(tmp_path):
    rows = pd.DataFrame(
        {
            "project_id": [str(i) for i in range(80)],
            "donnee_synthetique": True,
            "surface_m2": np.arange(80) + 100,
            "num_floors": 2,
            "cost_mga": np.arange(80) * 1e6 + 50e6,
            "provenance": ["a", "b"] * 40,
        }
    )
    path = tmp_path / "budget.pt"
    info = trainer.optimize("ML01", rows, path, epochs=3)
    assert info["n_final"] == 80
    assert info["n_validation_synthetique"] == 12
    for result in info["candidats"].values():
        assert set(result["par_source"]) == {"a", "b"}
    assert np.isfinite(trainer.predict(path, rows)).all().all()


def test_provenance_checks_separate_derived_and_documentary():
    rows = pd.DataFrame(
        {
            "project_id": ["MG-P1", "PRJ2", "SY-A"],
            "donnee_synthetique": [False, False, True],
            "cible_apprenable": [True, False, True],
            "duration_months": [7, 12, 18],
        }
    )
    groups = trainer.checks("ML02", rows, None)
    assert groups["plannings_previsionnels"].project_id.tolist() == ["MG-P1"]
    groups = trainer.checks("ML06", rows, None)
    assert groups["derive_madagascar"].project_id.tolist() == ["MG-P1"]
    assert groups["derive_inde"].project_id.tolist() == ["PRJ2"]


def test_non_finite_estimate_is_not_counted_as_perfect_validation():
    with pytest.raises(ValueError, match="non finie"):
        trainer._score(np.array([[2.0], [3.0]]), np.array([[2.0], [np.nan]]))
