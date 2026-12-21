"""Prédictions des six modèles historiques versionnés ; à lancer avec scikit-learn 1.10.0."""

import argparse
from pathlib import Path

import numpy as np
import pandas as pd

ROOT = Path(__file__).resolve().parents[2]
LEGACY = {
    'ML01': 'ml01_budget', 'ML02': 'ml02_project_duration', 'ML03': 'ml03_project_materials',
    'ML04': 'ml04_stage_duration', 'ML05': 'ml05_task_duration', 'ML06': 'ml06_task_materials',
}
FACTORS = {'ML01': 'surface_m2', 'ML03': 'surface_m2', 'ML05': 'work_quantity', 'ML06': 'work_quantity'}


def to_totals(code: str, rows: pd.DataFrame, estimate: np.ndarray) -> np.ndarray:
    """Les pipelines TransformedTargetRegressor ont déjà inversé leur log1p."""
    result = np.maximum(estimate, 0.0)
    if code not in FACTORS:
        return result
    factor = rows[FACTORS[code]].to_numpy(dtype=float)
    return result * (factor[:, None] if result.ndim == 2 else factor)


def legacy_inputs(code: str, rows: pd.DataFrame, artifact: dict) -> pd.DataFrame:
    numerical, categories = artifact['entrees_numeriques'], artifact['entrees_categorielles']
    frame = rows.reindex(columns=numerical + categories).copy()
    for col in numerical:
        frame[col] = pd.to_numeric(frame[col], errors='coerce').astype(float)
    for col in categories:
        frame[col] = frame[col].astype(object).where(frame[col].notna(), np.nan)
    if code in ('ML01', 'ML02'):
        for col, values in {'log_surface': np.log(rows['surface_m2']),
                            'emprise_m2': rows['surface_m2'] / rows['num_floors']}.items():
            if col in frame:
                frame[col] = values
        missing_count = np.zeros(len(rows), dtype=int)
        country = rows.get('country', pd.Series('Madagascar', index=rows.index)).fillna('Madagascar')
        if 'country' in frame:
            frame['country'] = country
        for replacements in artifact.get('completion', {}).values():
            for col, by_country in replacements.items():
                if col not in frame:
                    continue
                unknown = frame[col].isna() | frame[col].isin(['inconnu', 'unknown', ''])
                missing_count += unknown.to_numpy(dtype=int)
                frame[col] = frame[col].where(~unknown, country.map(by_country).fillna(by_country['global']))
        if 'nb_valeurs_completees' in frame:
            frame['nb_valeurs_completees'] = missing_count.astype(float)
    return frame


def predict(code: str, rows: pd.DataFrame) -> pd.DataFrame:
    import joblib
    import sklearn

    if sklearn.__version__ != '1.10.0':
        raise RuntimeError(f'Références historiques : scikit-learn 1.10.0 requis, pas {sklearn.__version__}.')
    name = LEGACY[code]
    # Les chemins sont fixes et ne chargent que les poids de confiance du dépôt, jamais les entrées utilisateur.
    artifact = joblib.load(ROOT / 'models' / 'ml_complet' / name / f'{name}.joblib')
    if artifact['code'] != code:
        raise ValueError(f'Référence historique incompatible avec {code}.')
    frame = legacy_inputs(code, rows, artifact)
    models = artifact['modeles'] if 'modeles' in artifact else {artifact['cible']: artifact['modele']}
    estimate = np.column_stack([model.predict(frame) for model in models.values()])
    return pd.DataFrame(to_totals(code, rows, estimate), columns=list(models), index=rows.index)


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('code', choices=LEGACY)
    parser.add_argument('input', type=Path)
    parser.add_argument('output', type=Path)
    args = parser.parse_args()
    result = predict(args.code, pd.read_csv(args.input))
    with args.output.open('x', encoding='utf-8') as output:
        result.to_csv(output, index=False)


if __name__ == '__main__':
    main()
