import pandas as pd
import pytest

from pytorch_v03_data import balanced_splits, documentary_budgets, simulation_budgets


def test_documentary_budget_rejects_invented_surfaces_and_partial_projects():
    rows = pd.DataFrame({
        'project_id': ['valid', 'missing', 'partial', 'nonresidential', 'outlier', 'ad'],
        'building_type': ['Villa R+1', 'Maison', 'Villa (lot finition)', 'École', 'Villa', 'Villa'],
        'building_area': [120, None, 120, 120, 0, 120],
        'floor_count': [2] * 6,
        'total_cost': [180_000_000] * 6,
        'source_type': ['Devis estimatif'] * 5 + ['Annonce'],
        'source_url': ['https://example.com/ref?utm_source=test'] * 6,
    })
    result = documentary_budgets(rows)
    assert result['project_id'].tolist() == ['valid']
    assert result['group_id'].tolist() == ['https://example.com/ref']
    assert result['surface_m2'].tolist() == [120]
    assert result['donnee_synthetique'].tolist() == [False]


def test_simulations_must_have_explicit_flag_and_expected_generator():
    rows = pd.DataFrame({
        'project_id': ['s1', 's2', 's3'],
        'surface_m2': [120] * 3, 'num_floors': [2] * 3, 'cost_mga': [180_000_000] * 3,
        'provenance': ['synthetique_externe:synthetique_extension_formule_v2'] * 2 + ['synthetique'],
        'donnee_synthetique': [True, False, True],
    })
    assert simulation_budgets(rows)['project_id'].tolist() == ['s1']


def test_splits_balance_rows_without_leaking_sources_or_projects():
    rows = pd.DataFrame([
        {'project_id': f'{synthetic}-{i}', 'group_id': f'{synthetic}-{i//2}',
         'donnee_synthetique': synthetic}
        for synthetic, size in [(False, 12), (True, 30)] for i in range(size)
    ])
    parts = balanced_splits(rows)
    assert set(parts) == {'train', 'validation', 'test'}
    assert sum(len(part) for part in parts.values()) == 24
    for part in parts.values():
        assert part['donnee_synthetique'].value_counts().to_dict()[True] == len(part) / 2
    combined = pd.concat([part.assign(split=name) for name, part in parts.items()])
    assert combined['project_id'].is_unique
    assert combined.groupby('group_id')['split'].nunique().max() == 1


def test_splits_refuse_a_missing_independent_partition():
    rows = pd.DataFrame({'project_id': ['a', 'b', 'c'], 'group_id': ['a', 'a', 'c'],
                         'donnee_synthetique': [False, False, True]})
    with pytest.raises(ValueError, match='trois groupes'):
        balanced_splits(rows)


def test_splits_refuse_the_same_project_twice():
    rows = pd.DataFrame({'project_id': ['a', 'a'], 'group_id': ['x', 'y'],
                         'donnee_synthetique': [False, True]})
    with pytest.raises(ValueError, match='projet dupliqué'):
        balanced_splits(rows)
