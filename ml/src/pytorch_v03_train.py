"""Entraîne et recharge le prototype expérimental ML01 (budget de construction)."""

import argparse
from copy import deepcopy
import json
from pathlib import Path

import numpy as np
import pandas as pd
import torch
from torch import nn

PARTITIONS = ('train', 'validation', 'test')
SCHEMA_VERSION = 1


def _network() -> nn.Module:
    return nn.Sequential(nn.Linear(2, 4), nn.Tanh(), nn.Linear(4, 1))


def _features(rows: pd.DataFrame) -> torch.Tensor:
    values = rows[['surface_m2', 'num_floors']].to_numpy(dtype=np.float64, copy=True)
    if not np.isfinite(values).all() or (values <= 0).any() or (values[:, 1] % 1 != 0).any():
        raise ValueError('Surface positive et nombre entier de niveaux requis.')
    values[:, 0] = np.log(values[:, 0])
    return torch.tensor(values, dtype=torch.float32)


def _log_rates(rows: pd.DataFrame) -> torch.Tensor:
    rates = (rows['cost_mga'] / rows['surface_m2']).to_numpy(dtype=np.float64, copy=True)
    if not np.isfinite(rates).all() or (rates <= 0).any():
        raise ValueError('Cible ML01 non finie ou non positive.')
    return torch.tensor(np.log(rates), dtype=torch.float32).unsqueeze(1)


class BudgetPredictor:
    """Prétraitement et sortie totale en ariary, sans dépendance aux fichiers de données."""

    def __init__(self, network: nn.Module, normalization: dict[str, torch.Tensor]):
        self.network = network.eval()
        self.normalization = normalization

    @torch.inference_mode()
    def predict(self, rows: pd.DataFrame) -> np.ndarray:
        params = self.normalization
        x = (_features(rows) - params['x_mean']) / params['x_std']
        log_rate = self.network(x) * params['y_std'] + params['y_mean']
        budget = np.exp(log_rate[:, 0].double().numpy()) * rows['surface_m2'].to_numpy(dtype=np.float64, copy=True)
        if not np.isfinite(budget).all() or (budget <= 0).any():
            raise ValueError('Prédiction hors du domaine numérique de ML01.')
        return budget


def _check_partitions(splits: dict[str, pd.DataFrame]) -> None:
    seen_projects: set[str] = set()
    seen_sources: set[str] = set()
    if set(splits) != set(PARTITIONS):
        raise ValueError('Les trois partitions train, validation et test sont requises.')
    for name in PARTITIONS:
        rows = splits[name]
        origins = rows['donnee_synthetique']
        simul = origins.eq(True).sum()
        docs = origins.eq(False).sum()
        if not simul or simul != docs or simul + docs != len(rows):
            raise ValueError(f'Partition {name} non équilibrée ou provenance inconnue.')
        if rows[['project_id', 'group_id']].isna().any().any():
            raise ValueError(f'Projet ou source manquante dans {name}.')
        projects = set(rows['project_id'])
        sources = set(rows['group_id'])
        if len(projects) != len(rows) or seen_projects & projects or seen_sources & sources:
            raise ValueError('Projet dupliqué ou source présente dans plusieurs partitions.')
        seen_projects.update(projects)
        seen_sources.update(sources)


def _metrics(actual: np.ndarray, predictions: np.ndarray, surface: np.ndarray) -> dict[str, float]:
    error = np.abs(actual - predictions)
    return {
        'mae_budget_mga': float(error.mean()),
        'mae_prix_m2_mga': float((error / surface).mean()),
        'mape_budget_pct': float((error / actual).mean() * 100),
    }


def train_budget(
    splits: dict[str, pd.DataFrame], target_path: Path, *, epochs: int = 200, seed: int = 2026,
) -> tuple[BudgetPredictor, dict]:
    """Ajuste sur train, sélectionne sur validation, évalue test et sauvegarde les poids."""
    if target_path.exists():
        raise FileExistsError(f'Le modèle existe déjà : {target_path}')
    if epochs < 1:
        raise ValueError('Il faut au moins une époque.')
    _check_partitions(splits)
    torch.manual_seed(seed)
    train, validation, test = (splits[name] for name in PARTITIONS)
    x, y = _features(train), _log_rates(train)
    norm = {
        'x_mean': x.mean(dim=0), 'x_std': x.std(dim=0, unbiased=False).clamp_min(1e-6),
        'y_mean': y.mean(), 'y_std': y.std(unbiased=False).clamp_min(1e-6),
    }
    x_train, x_val = ((t - norm['x_mean']) / norm['x_std'] for t in (x, _features(validation)))
    y_train, y_val = ((t - norm['y_mean']) / norm['y_std'] for t in (y, _log_rates(validation)))
    network = _network()
    optimizer = torch.optim.AdamW(network.parameters(), lr=0.02, weight_decay=0.05)
    loss_fn = nn.SmoothL1Loss()
    best_loss, best_state, best_epoch = float('inf'), None, 0
    for epoch in range(1, epochs + 1):
        network.train()
        optimizer.zero_grad()
        loss_fn(network(x_train), y_train).backward()
        optimizer.step()
        network.eval()
        with torch.no_grad():
            val_loss = float(loss_fn(network(x_val), y_val))
        if val_loss < best_loss:
            best_loss, best_state, best_epoch = val_loss, deepcopy(network.state_dict()), epoch
        if epoch - best_epoch >= 25:
            break
    if best_state is None:
        raise ValueError('Aucun poids valide trouvé pendant l’entraînement.')
    network.load_state_dict(best_state)
    model = BudgetPredictor(network, norm)

    documentary_train = train[train['donnee_synthetique'].eq(False)]
    median_rate = float((documentary_train['cost_mga'] / documentary_train['surface_m2']).median())
    _log_rates(test)  # Refuse une cible de test nulle, manquante ou négative sans l’utiliser pour ajuster le réseau.
    report: dict = {
        'modele': 'ML01', 'framework': f'PyTorch {torch.__version__}', 'graine': seed,
        'meilleure_epoque': best_epoch, 'perte_validation': best_loss,
        'reference_prix_m2_mga': median_rate, 'test': {},
        'effectifs': {name: {'devis_documentaires': len(splits[name]) // 2,
                             'simulations': len(splits[name]) // 2} for name in PARTITIONS},
    }
    for origin, synthetic in [('devis_documentaires', False), ('simulations', True)]:
        rows = test[test['donnee_synthetique'].eq(synthetic)]
        actual, surface = rows['cost_mga'].to_numpy(), rows['surface_m2'].to_numpy()
        report['test'][origin] = {
            'n': len(rows), 'pytorch': _metrics(actual, model.predict(rows), surface),
            'reference_mediane': _metrics(actual, surface * median_rate, surface),
        }
    with target_path.open('xb') as output:
        torch.save({'version': SCHEMA_VERSION, 'module': 'ML01', 'normalisation': norm,
                    'poids': best_state, 'evaluation': report}, output)
    return model, report


def load_budget(path: Path) -> BudgetPredictor:
    """Recharge un checkpoint de tenseurs, sans désérialiser de classe arbitraire."""
    payload = torch.load(path, map_location='cpu', weights_only=True)
    if payload['version'] != SCHEMA_VERSION or payload['module'] != 'ML01':
        raise ValueError('Checkpoint ML01 incompatible.')
    network = _network()
    network.load_state_dict(payload['poids'])
    return BudgetPredictor(network, payload['normalisation'])


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--dataset', required=True, type=Path)
    parser.add_argument('--output', required=True, type=Path, help='Nouveau dossier pour les poids et les métriques')
    parser.add_argument('--epochs', default=200, type=int)
    args = parser.parse_args()
    splits = {name: pd.read_csv(args.dataset / f'{name}.csv') for name in PARTITIONS}
    args.output.mkdir(parents=True, exist_ok=False)
    path = args.output / 'ml01_budget.pt'
    model, report = train_budget(splits, path, epochs=args.epochs)
    np.testing.assert_array_equal(model.predict(splits['test']), load_budget(path).predict(splits['test']))
    (args.output / 'metriques.json').write_text(json.dumps(report, ensure_ascii=False, indent=2) + '\n', encoding='utf-8')
    print(f'Modèle sauvegardé et rechargé : {path}')
    print(json.dumps(report, ensure_ascii=False, indent=2))


if __name__ == '__main__':
    main()
