import numpy as np
import pandas as pd
import pytest

pytest.importorskip('torch')

from pytorch_v03_train import load_budget, train_budget


def example_splits():
    def rows(start, count):
        ids = np.arange(start, start + count)
        surface = 70 + ids * 2
        return pd.DataFrame({
            'project_id': [f'p{i}' for i in ids], 'group_id': [f'doc{i}' for i in ids],
            'surface_m2': surface, 'num_floors': 1 + ids % 3,
            'cost_mga': surface * (1_000_000 + ids * 10_000),
            'donnee_synthetique': ids % 2 == 0,
        })
    return {'train': rows(0, 16), 'validation': rows(16, 4), 'test': rows(20, 4)}


def test_saved_budget_has_same_positive_predictions_after_reload(tmp_path):
    splits = example_splits()
    path = tmp_path / 'budget.pt'
    model, report = train_budget(splits, path, epochs=12)
    inputs = splits['test']
    expected = model.predict(inputs)
    assert np.all(expected > 0)
    assert np.isfinite(expected).all()
    assert np.unique(expected).size > 1
    np.testing.assert_array_equal(load_budget(path).predict(inputs), expected)
    for name in ('devis_documentaires', 'simulations'):
        assert report['test'][name]['n'] == 2
        assert report['test'][name]['reference_mediane']['mae_budget_mga'] >= 0
    with pytest.raises(FileExistsError):
        train_budget(splits, path, epochs=12)


def test_budget_training_refuses_a_shared_source(tmp_path):
    splits = example_splits()
    splits['test'].loc[0, 'group_id'] = 'doc0'
    with pytest.raises(ValueError, match='source.*partitions'):
        train_budget(splits, tmp_path / 'budget.pt', epochs=1)
    assert not (tmp_path / 'budget.pt').exists()
