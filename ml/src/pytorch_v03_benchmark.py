"""Entraîne les six modèles V03 et compare les prédictions aux joblib locaux."""

import argparse
from copy import deepcopy
from dataclasses import dataclass
import json
from pathlib import Path
from subprocess import run

import numpy as np
import pandas as pd
import torch
from torch import nn

from pytorch_v03_data import ROOT, SEED, SIMULATION_WORKBOOK
from pytorch_v03_legacy import FACTORS, LEGACY
from pytorch_v03_train import load_budget, train_budget

PARTITIONS = ('train', 'validation', 'test')
MATERIALS = ('ciment_kg', 'sable_m3', 'gravier_m3', 'acier_kg', 'briques_u', 'bois_m3',
             'carrelage_m2', 'peinture_L', 'couverture_m2', 'eau_L')
PROJECT_NUMERIC = ('surface_m2', 'num_floors', 'start_year')
PROJECT_CATEGORICAL = ('country', 'building_type', 'region')
TASK_CATEGORICAL = ('stage_code', 'task_type', 'work_unit', 'material_type')


@dataclass(frozen=True)
class Spec:
    targets: tuple[str, ...]
    numerical: tuple[str, ...]
    categories: tuple[str, ...]


SPECS = {
    'ML02': Spec(('duration_months',), (*PROJECT_NUMERIC, 'start_month'), PROJECT_CATEGORICAL),
    'ML03': Spec(MATERIALS, PROJECT_NUMERIC, PROJECT_CATEGORICAL),
    'ML04': Spec(('duration_days',), (*PROJECT_NUMERIC, 'start_month', 'tasks', 'quantity_kg',
                                     'quantity_m', 'quantity_m2', 'quantity_m3', 'quantity_point'),
                 (*PROJECT_CATEGORICAL, 'stage_code')),
    'ML05': Spec(('labour_hours',), ('work_quantity',), TASK_CATEGORICAL),
    'ML06': Spec(MATERIALS, ('work_quantity',), TASK_CATEGORICAL),
}

ORIGIN = {
    'ML01': 'devis_documentaires', 'ML02': 'planning_documentaire', 'ML03': 'quantites_derivees',
    'ML04': 'durees_calculees', 'ML05': 'heures_barreme', 'ML06': 'consommations_barreme',
}


def partition(code: str, rows: pd.DataFrame) -> dict[str, pd.DataFrame]:
    """Garde les groupes et partitions V02, puis équilibre les lignes d’origine dérivée et simulée."""
    if (rows['id'].duplicated().any() or rows['project_id'].isna().any()
            or rows.groupby('project_id')['split'].nunique(dropna=False).gt(1).any()):
        raise ValueError(f'{code} : projet présent dans plusieurs partitions ou identifiant dupliqué.')
    if not rows['donnee_synthetique'].isin([True, False]).all():
        raise ValueError(f'{code} : provenance manquante.')
    documentary = None
    spec = SPECS[code]
    targets = rows[list(spec.targets)].to_numpy(dtype=float)
    observed = np.isfinite(targets) & (targets >= 0 if len(spec.targets) > 1 else targets > 0)
    if len(spec.targets) > 1:
        rows = rows.copy()
        rows[list(spec.targets)] = rows[list(spec.targets)].where(observed)
    rows = rows.loc[observed.any(axis=1)].copy()
    if code == 'ML02':
        learnable = rows[rows['cible_apprenable'].eq(True)]
        documentary = learnable[learnable['donnee_synthetique'].eq(False)].reset_index(drop=True)
        rows = learnable[learnable['donnee_synthetique'].eq(True)]
    result = {}
    for name in PARTITIONS:
        subset = rows[rows['split'].eq(name)].sort_values('id')
        synthetic = subset[subset['donnee_synthetique'].eq(True)]
        if code != 'ML02':
            derived = subset[subset['donnee_synthetique'].eq(False)]
            if not len(derived) or len(derived) > len(synthetic):
                raise ValueError(f'{code} : partition {name} impossible à équilibrer.')
            synthetic = pd.concat([derived, synthetic.sample(n=len(derived), random_state=SEED)])
        if synthetic.empty:
            raise ValueError(f'{code} : partition {name} vide.')
        result[name] = synthetic.sort_values('id').reset_index(drop=True)
    if documentary is not None and not documentary.empty:
        result['documentaire'] = documentary
    return result


def _numbers(rows: pd.DataFrame, spec: Spec) -> np.ndarray:
    matrix = rows.reindex(columns=list(spec.numerical)).to_numpy(dtype=float, copy=True)
    log_columns = [i for i, name in enumerate(spec.numerical) if name not in ('start_year', 'start_month', 'num_floors')]
    matrix[:, log_columns] = np.log1p(np.maximum(matrix[:, log_columns], 0.0))
    return matrix


def _category(rows: pd.DataFrame, name: str) -> pd.Series:
    return rows.reindex(columns=[name])[name].astype('string').fillna('(manquant)')


def _fit_encoder(rows: pd.DataFrame, spec: Spec) -> dict:
    stats = pd.DataFrame(_numbers(rows, spec)).describe()
    tokens = {col: sorted(_category(rows, col).unique().tolist()) for col in spec.categories}
    return {'center': stats.loc['50%'].fillna(0.0).tolist(),
            'spread': stats.loc['std'].fillna(1.0).clip(lower=1e-4).tolist(), 'tokens': tokens}


def _encode(rows: pd.DataFrame, spec: Spec, encoder: dict) -> torch.Tensor:
    numbers = _numbers(rows, spec)
    valid = np.isfinite(numbers)
    scaled = (np.where(valid, numbers, encoder['center']) - encoder['center']) / encoder['spread']
    chunks = [np.clip(scaled, -20, 20), ~valid]
    for col, tokens in encoder['tokens'].items():
        chunks.append(_category(rows, col).to_numpy()[:, None] == np.asarray(tokens))
    return torch.tensor(np.concatenate(chunks, axis=1), dtype=torch.float32)


def _factor(code: str, rows: pd.DataFrame) -> np.ndarray:
    if code not in FACTORS:
        return np.ones((len(rows), 1))
    factor = rows[FACTORS[code]].to_numpy(dtype=float)
    if not np.isfinite(factor).all() or (factor <= 0).any():
        raise ValueError(f'{code} : facteur de conversion absent ou non positif.')
    return factor[:, None]


def _network(inputs: int, outputs: int) -> nn.Module:
    return nn.Sequential(nn.Linear(inputs, 64), nn.SiLU(), nn.Linear(64, 32), nn.SiLU(), nn.Linear(32, outputs))


class Predictor:
    def __init__(self, code: str, encoder: dict, scale: torch.Tensor, network: nn.Module):
        self.code, self.encoder, self.scale, self.network = code, encoder, scale, network.eval()

    @torch.inference_mode()
    def predict(self, rows: pd.DataFrame) -> pd.DataFrame:
        spec = SPECS[self.code]
        encoded = _encode(rows, spec, self.encoder)
        rates = torch.expm1(self.network(encoded).double().clamp(0, 50)) * self.scale
        return pd.DataFrame(rates.numpy() * _factor(self.code, rows), columns=spec.targets, index=rows.index)


def train_model(code: str, splits: dict[str, pd.DataFrame], path: Path, *, epochs: int) -> Predictor:
    if path.exists():
        raise FileExistsError(path)
    if epochs < 1:
        raise ValueError('Il faut au moins une époque.')
    train, val = splits['train'], splits['validation']
    torch.manual_seed(SEED)
    spec = SPECS[code]
    encoder = _fit_encoder(train, spec)
    x_train, x_val = (_encode(rows, spec, encoder) for rows in (train, val))
    train_values, val_values = (rows[list(spec.targets)].to_numpy(dtype=float) / _factor(code, rows) for rows in (train, val))
    if not np.isfinite(train_values).any(axis=0).all():
        raise ValueError(f'{code} : au moins une cible n’a aucune observation d’entraînement.')
    scale = torch.tensor(pd.DataFrame(train_values).where(train_values > 0).median().fillna(1.0).to_numpy(), dtype=torch.float32)
    y_train, y_val = (torch.log1p(torch.tensor(values, dtype=torch.float32) / scale)
                      for values in (train_values, val_values))
    net = _network(x_train.shape[1], len(spec.targets))
    optimizer = torch.optim.AdamW(net.parameters(), lr=0.003, weight_decay=0.01)
    best, best_epoch, state = float('inf'), 0, None
    loss = nn.SmoothL1Loss()
    val_mask = torch.isfinite(y_val)
    for epoch in range(1, epochs + 1):
        net.train()
        for indices in torch.randperm(len(x_train)).split(128):
            target = y_train[indices]
            mask = torch.isfinite(target)
            optimizer.zero_grad()
            loss(net(x_train[indices])[mask], target[mask]).backward()
            optimizer.step()
        net.eval()
        with torch.no_grad():
            value = float(loss(net(x_val)[val_mask], y_val[val_mask]))
        if value < best:
            best, best_epoch, state = value, epoch, deepcopy(net.state_dict())
        if epoch - best_epoch >= 25:
            break
    if state is None:
        raise ValueError(f'{code} : perte de validation non finie.')
    net.load_state_dict(state)
    payload = {'version': 1, 'module': code, 'entrees': x_train.shape[1], 'encodeur': encoder,
               'echelle': scale, 'poids': state, 'epoque': best_epoch, 'graine': SEED}
    with path.open('xb') as output:
        torch.save(payload, output)
    return Predictor(code, encoder, scale, net)


def load_model(path: Path) -> Predictor:
    payload = torch.load(path, map_location='cpu', weights_only=True)
    code = payload['module']
    if payload['version'] != 1 or code not in SPECS:
        raise ValueError('Checkpoint V03 incompatible.')
    net = _network(payload['entrees'], len(SPECS[code].targets))
    net.load_state_dict(payload['poids'])
    return Predictor(code, payload['encodeur'], payload['echelle'], net)


def evaluate(actual: pd.DataFrame, estimate: pd.DataFrame) -> dict:
    """MAE et WAPE incluent les zéros observés ; la MAPE ne porte que sur les cibles positives."""
    report = {}
    if not actual.index.equals(estimate.index):
        raise ValueError('Les lignes prédites et observées ne correspondent pas.')
    for target in actual:
        values, predictions = actual[target].to_numpy(dtype=float), estimate[target].to_numpy(dtype=float)
        if not np.isfinite(predictions).all():
            raise ValueError(f'Prédictions non finies : {target}.')
        measured = np.isfinite(values)
        y, p = values[measured], predictions[measured]
        error = np.abs(y - p)
        positive = y > 0
        report[target] = {
            'n': len(y), 'n_positives': int(positive.sum()),
            'mae': float(error.mean()) if len(y) else None,
            'mape_pct': float(np.mean(error[positive] / y[positive]) * 100) if positive.any() else None,
            'wape_pct': float(error.sum() / y.sum() * 100) if y.sum() > 0 else None,
        }
    return report


def _budget_data(dataset: Path, simulations: pd.DataFrame) -> dict[str, pd.DataFrame]:
    # Pour le benchmark ancien, garde les colonnes disponibles pour les simulations réellement tirées.
    extra = simulations.drop(columns=['split', 'provenance', 'donnee_synthetique', 'surface_m2', 'num_floors', 'cost_mga'])
    parts = {}
    for name in PARTITIONS:
        rows = pd.read_csv(dataset / f'{name}.csv')
        frame = rows.merge(extra, on='project_id', how='left', validate='one_to_one')
        frame['country'] = frame['country'].fillna('Madagascar')
        parts[name] = frame
    return parts


def benchmark(dataset: Path, workbook: Path, output: Path, legacy_python: Path, epochs: int) -> dict:
    """Sauvegarde les six modèles sous des chemins neufs et évalue les prédictions ligne à ligne."""
    output.mkdir(parents=True, exist_ok=False)
    torch.set_num_threads(1)
    summary = {}
    with pd.ExcelFile(workbook) as book:
        for code, old_folder in LEGACY.items():
            raw = pd.read_excel(book, sheet_name=code)
            parts = _budget_data(dataset, raw) if code == 'ML01' else partition(code, raw)
            folder = output / code.lower()
            folder.mkdir()
            path = folder / f'{old_folder}.pt'
            report = {}
            if code == 'ML01':
                model, report = train_budget(parts, path, epochs=epochs)
                reloaded = load_budget(path)
                targets = ['cost_mga']
            else:
                model = train_model(code, parts, path, epochs=epochs)
                reloaded = load_model(path)
                targets = list(SPECS[code].targets)
            evaluation = pd.concat([parts['test'], *([parts['documentaire']] if 'documentaire' in parts else [])], ignore_index=True)
            new = pd.DataFrame(model.predict(evaluation), columns=targets, index=evaluation.index)
            saved = pd.DataFrame(reloaded.predict(evaluation), columns=targets, index=evaluation.index)
            pd.testing.assert_frame_equal(new, saved, check_exact=True)
            # N’écrit pas les URL ni les cibles dans les entrées transmises au processus historique.
            evaluation.drop(columns=['group_id', 'source_url', *targets], errors='ignore').to_csv(folder / 'entrees_test.csv', index=False)
            run([str(legacy_python.absolute()), '-I', str(Path(__file__).with_name('pytorch_v03_legacy.py')),
                 code, str(folder / 'entrees_test.csv'), str(folder / 'ancien.csv')], check=True)
            old = pd.read_csv(folder / 'ancien.csv')
            if len(old) != len(evaluation) or set(old.columns) != set(targets):
                raise ValueError(f'{code} : sorties historiques inattendues.')
            comparison = pd.concat([evaluation[['project_id', 'donnee_synthetique']], evaluation[targets].add_prefix('cible_'),
                                    old.add_prefix('ancien_'), new.add_prefix('pytorch_')], axis=1)
            comparison.to_csv(folder / 'comparaison.csv', index=False)
            counts = {name: {'non_synthetiques': int(part['donnee_synthetique'].eq(False).sum()),
                             'synthetiques': int(part['donnee_synthetique'].eq(True).sum())}
                      for name, part in parts.items()}
            stats = {}
            for origin, flag in [('simulations', True), (ORIGIN[code], False)]:
                mask = evaluation['donnee_synthetique'].eq(flag)
                actual = evaluation.loc[mask, targets]
                stats[origin] = {'lignes': len(actual), 'pytorch': evaluate(actual, new.loc[mask]),
                                 'ancien': evaluate(actual, old.loc[mask])}
            summary[code] = {'partitions': counts, 'test': stats, 'checkpoint_octets': path.stat().st_size}
            if report:
                summary[code]['reference_mediane'] = report['test']
            print(f'{code} : sauvegardé et rechargé ; {len(evaluation)} lignes comparées', flush=True)
    (output / 'evaluation.json').write_text(json.dumps(summary, indent=2, ensure_ascii=False, allow_nan=False) + '\n', encoding='utf-8')
    return summary


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--dataset', type=Path, default=ROOT / 'MLdata/V03_datasets/ml01_pilote')
    parser.add_argument('--workbook', type=Path, default=ROOT / 'MLdata' / SIMULATION_WORKBOOK)
    parser.add_argument('--legacy-python', type=Path, default=ROOT / 'backend/.venv/bin/python')
    parser.add_argument('--output', type=Path, required=True)
    parser.add_argument('--epochs', type=int, default=200)
    args = parser.parse_args()
    benchmark(args.dataset, args.workbook, args.output, args.legacy_python, args.epochs)


if __name__ == '__main__':
    main()
