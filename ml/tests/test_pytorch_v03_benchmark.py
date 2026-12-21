import numpy as np
import pandas as pd
import pytest

pytest.importorskip('torch')

from pytorch_v03_benchmark import evaluate, load_model, partition, train_model
from pytorch_v03_legacy import legacy_inputs, to_totals


def duration_rows():
    return pd.DataFrame([
        {'id': f'{split}-{synth}-{i}', 'project_id': f'{split}-{synth}-{i}', 'split': split,
         'donnee_synthetique': synth, 'cible_apprenable': synth or i == 0,
         'duration_months': 4 + i, 'surface_m2': 100 + i * 10, 'num_floors': 1}
        for split in ('train', 'validation', 'test') for synth, n in ((False, 3), (True, 6))
        for i in range(n)
    ])


def test_ml02_keeps_documented_planning_out_of_training():
    parts = partition('ML02', duration_rows())
    assert parts['train']['donnee_synthetique'].all()
    assert set(parts['documentaire']['id']) == {'train-False-0', 'validation-False-0', 'test-False-0'}


def test_existing_partitions_balance_with_no_project_overlap():
    rows = duration_rows().rename(columns={'duration_months': 'duration_days'})
    parts = partition('ML04', rows)
    for part in parts.values():
        assert part['donnee_synthetique'].value_counts().to_dict() == {True: 3, False: 3}
    rows.loc[0, 'project_id'] = rows.iloc[-1]['project_id']
    with pytest.raises(ValueError, match='projet'):
        partition('ML04', rows)


def test_comparison_masks_unmeasured_material_but_keeps_observed_zero():
    actual = pd.DataFrame({'ciment_kg': [10, np.nan, 0]})
    predictions = pd.DataFrame({'ciment_kg': [6, 800, 1]})
    score = evaluate(actual, predictions)['ciment_kg']
    assert score == {'n': 2, 'n_positives': 1, 'mae': 2.5, 'mape_pct': 40.0, 'wape_pct': 50.0}


def test_legacy_converts_quantity_once_and_completes_project_features():
    rows = pd.DataFrame({'surface_m2': [100.0], 'num_floors': [2], 'country': ['Madagascar']})
    artifact = {'entrees_numeriques': ['surface_m2', 'start_year', 'nb_valeurs_completees', 'log_surface', 'emprise_m2'],
                'entrees_categorielles': ['country'],
                'completion': {'moyenne': {'start_year': {'global': 2020, 'Madagascar': 2025}}}}
    encoded = legacy_inputs('ML01', rows, artifact)
    assert encoded['emprise_m2'].iloc[0] == 50
    assert encoded['start_year'].iloc[0] == 2025
    assert encoded['nb_valeurs_completees'].iloc[0] == 1
    assert encoded['log_surface'].iloc[0] == np.log(100)
    assert to_totals('ML01', rows, np.array([1234.])).tolist() == [123400.]
    assert to_totals('ML04', rows, np.array([3.])).tolist() == [3.]


def test_checkpoint_roundtrip_with_masked_targets(tmp_path):
    rows = duration_rows().rename(columns={'duration_months': 'ciment_kg'})
    from pytorch_v03_benchmark import SPECS
    for target in SPECS['ML03'].targets[1:]:
        rows[target] = rows['ciment_kg']
    rows.loc[0, 'ciment_kg'] = np.nan
    path = tmp_path / 'model.pt'
    parts = partition('ML03', rows)
    model = train_model('ML03', parts, path, epochs=3)
    values = model.predict(parts['test'])
    assert np.isfinite(values).all().all()
    pd.testing.assert_frame_equal(values, load_model(path).predict(parts['test']))
