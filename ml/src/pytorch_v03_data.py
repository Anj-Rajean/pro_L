"""Prépare le pilote PyTorch V03 sans transformer des cibles dérivées en observations."""

import argparse
import json
from pathlib import Path
from urllib.parse import parse_qsl, urlencode, urlsplit, urlunsplit

import numpy as np
import pandas as pd

SEED = 2026
ROOT = Path(__file__).resolve().parents[2]
SYNTHETIC_GENERATOR = 'synthetique_externe:synthetique_extension_formule_v2'
DOCUMENTARY_WORKBOOK = 'v01/projets_reels_madagascar_100_sources_iolty.xlsx'
SIMULATION_WORKBOOK = 'v02/IOLTY_ML_datasets.xlsx'
BUDGET_FIELDS = ['surface_m2', 'num_floors', 'cost_mga']
BLOCKERS = {
    'ML02': 'Deux durées prévisionnelles sourcées dans V02 ; pas de test indépendant à trois partitions.',
    'ML03': 'Consommations dérivées de DQE ou métrés partiels ; pas de totaux de maison validés.',
    'ML04': 'Les durées d’étape sont calculées, même pour les projets documentaires.',
    'ML05': 'Les heures par unité viennent de coefficients de rendement, pas de pointages de chantier.',
    'ML06': 'Les consommations par unité viennent de coefficients, pas de relevés de chantier.',
}


def _document_key(url: str) -> str:
    """Ignore les marqueurs de suivi sans confondre des documents sélectionnés par un paramètre."""
    try:
        parts = urlsplit(url.strip())
    except ValueError:
        return ''
    if parts.scheme not in ('http', 'https') or not parts.hostname:
        return ''
    query = sorted((key, value) for key, value in parse_qsl(parts.query) if not key.startswith('utm_'))
    return urlunsplit(('https', parts.hostname.lower().removeprefix('www.'),
                       parts.path.rstrip('/'), urlencode(query), ''))


def _valid_budgets(rows: pd.DataFrame) -> pd.DataFrame:
    rows = rows.copy()
    rows[BUDGET_FIELDS] = rows[BUDGET_FIELDS].apply(pd.to_numeric, errors='coerce')
    values = rows[BUDGET_FIELDS]
    valid = np.isfinite(values).all(axis=1) & (values > 0).all(axis=1)
    valid &= values['num_floors'].mod(1).eq(0)
    return rows.loc[valid & rows['project_id'].notna() & rows['group_id'].ne('')].copy()


def documentary_budgets(rows: pd.DataFrame) -> pd.DataFrame:
    """Garde les devis résidentiels de portée plausible, non les budgets imputés des annonces."""
    dwelling = rows['building_type'].str.contains(r'habitation|\bvilla\b|\bmaison\b', case=False, na=False)
    limited_scope = rows['building_type'].str.contains(
        r'aménagement|réhabilitation|finition maison|hors d.eau|\blot\b|piscine|bureau|accueil',
        case=False, na=False,
    )
    source_type = rows['source_type']
    documented = source_type.str.contains(r'devis|mémoire|contrat', case=False, na=False)
    limited_origin = source_type.str.contains(
        r'ratio|gros œuvre|référentiel|proforma|déduit|réhabilitation|matériaux|annonce', case=False, na=False,
    )
    docs = rows.loc[dwelling & ~limited_scope & documented & ~limited_origin].rename(columns={
        'building_area': 'surface_m2', 'floor_count': 'num_floors', 'total_cost': 'cost_mga',
        'source_type': 'provenance',
    })
    docs = docs.assign(
        group_id=docs['source_url'].fillna('').map(_document_key), donnee_synthetique=False,
    )
    docs = _valid_budgets(docs)
    return docs.drop_duplicates(subset=['group_id', *BUDGET_FIELDS])


def simulation_budgets(rows: pd.DataFrame) -> pd.DataFrame:
    """Retient uniquement les simulations paramétriques déjà étiquetées dans V02."""
    selected = rows[
        rows['donnee_synthetique'].eq(True) & rows['provenance'].eq(SYNTHETIC_GENERATOR)
    ].copy()
    return _valid_budgets(selected.assign(group_id=selected['project_id']))


def balanced_splits(rows: pd.DataFrame, seed: int = SEED) -> dict[str, pd.DataFrame]:
    """Partitionne les sources, puis sous-échantillonne uniquement les simulations."""
    if rows['project_id'].duplicated().any():
        raise ValueError('Identifiant de projet dupliqué dans ML01.')
    origins = [rows[rows['donnee_synthetique'].eq(value)] for value in (False, True)]
    if set(origins[0]['group_id']) & set(origins[1]['group_id']):
        raise ValueError('Source commune aux deux provenances.')
    parts = []
    rng = np.random.default_rng(seed)
    for origin in origins:
        groups = rng.permutation(sorted(origin['group_id'].unique()))
        if len(groups) < 3:
            raise ValueError('Il faut au moins trois groupes distincts par provenance.')
        n_train = min(len(groups) - 2, max(1, round(len(groups) * 0.70)))
        n_val = min(len(groups) - n_train - 1, max(1, round(len(groups) * 0.15)))
        parts.append([origin[origin['group_id'].isin(keys)] for keys in (
            groups[:n_train], groups[n_train:n_train + n_val], groups[n_train + n_val:],
        )])
    result = {}
    for name, documentary, simulations in zip(('train', 'validation', 'test'), *parts, strict=True):
        if len(simulations) < len(documentary):
            raise ValueError(f'Pas assez de simulations pour équilibrer la partition {name}.')
        subset = simulations.sort_values('project_id').sample(n=len(documentary), random_state=seed)
        result[name] = pd.concat([documentary, subset]).sort_values('project_id').reset_index(drop=True)
    return result


def prepare(data: Path, output: Path, seed: int = SEED) -> dict:
    """Écrit les CSV du budget et les motifs de blocage, sans modifier les fichiers sources."""
    v01 = pd.read_excel(data / DOCUMENTARY_WORKBOOK, sheet_name='1_Devis_Purs_BTP_75')
    documentary = documentary_budgets(v01)
    with pd.ExcelFile(data / SIMULATION_WORKBOOK) as workbook:
        simulations = simulation_budgets(pd.read_excel(workbook, sheet_name='ML01'))
        audit = {}
        for module, reason in BLOCKERS.items():
            rows = pd.read_excel(workbook, sheet_name=module)
            audit[module] = {
                'statut': 'non_entraine', 'motif': reason,
                'lignes_v02_marquees_non_synthetiques': int(rows['donnee_synthetique'].eq(False).sum()),
            }
    fields = ['project_id', 'group_id', 'donnee_synthetique', 'provenance', *BUDGET_FIELDS]
    splits = balanced_splits(pd.concat([documentary[fields], simulations[fields]], ignore_index=True), seed)
    output.mkdir(parents=True, exist_ok=False)
    summary = {}
    for name, rows in splits.items():
        rows.to_csv(output / f'{name}.csv', index=False)
        summary[name] = {'devis_documentaires': len(rows) // 2, 'simulations': len(rows) // 2}
    audit['ML01'] = {
        'statut': 'pret_pour_entrainement_experimental', 'partitions': summary, 'graine': seed,
        'cible': 'Montant estimatif de construction, pas un coût final mesuré',
        'source_documentaire': DOCUMENTARY_WORKBOOK, 'source_simulations': SIMULATION_WORKBOOK,
        'simulations_candidats': len(simulations),
    }
    (output / 'audit.json').write_text(json.dumps(audit, ensure_ascii=False, indent=2) + '\n', encoding='utf-8')
    return audit


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--data', type=Path, default=ROOT / 'MLdata')
    parser.add_argument('--output', type=Path, required=True, help='Nouveau dossier des jeux V03')
    args = parser.parse_args()
    audit = prepare(args.data, args.output)
    for code, info in sorted(audit.items()):
        print(f"{code} : {info.get('partitions', info.get('motif'))}")


if __name__ == '__main__':
    main()
