"""Optimisation sur simulations uniquement, puis contrôles sur projets non simulés."""

import argparse
import json
from pathlib import Path
from subprocess import run
from tempfile import TemporaryDirectory

import numpy as np
import pandas as pd
import torch
from pytorch_v03_benchmark import (
    SPECS,
    TASK_CATEGORICAL,
    Spec,
    _encode,
    _factor,
    _fit_encoder,
    evaluate,
)
from pytorch_v03_data import (
    DOCUMENTARY_WORKBOOK,
    ROOT,
    SEED,
    SIMULATION_WORKBOOK,
    documentary_budgets,
)
from pytorch_v03_legacy import LEGACY
from torch import nn

BASE = {
    "ML01": Spec(
        ("cost_mga",), ("surface_m2", "num_floors", "start_year"), ("region",)
    ),
    **SPECS,
}
DESCRIPTORS = (
    "finishing_level",
    "structure_type",
    "foundation_type",
    "wall_material",
    "roof_type",
    "terrain_slope",
    "site_accessibility",
)
TASKS = ("ML05", "ML06")


def supplement(rows, extra):
    """Ne reprendre que les simulations absentes de la feuille plafonnée du classeur."""
    new = extra.loc[extra.donnee_synthetique.eq(True) & ~extra.id.isin(rows.id)]
    if new.id.duplicated().any():
        raise ValueError("Identifiants dupliqués dans le complément synthétique.")
    return pd.concat([rows, new.reindex(columns=rows.columns)], ignore_index=True)


def complete_sheet(code, rows, root):
    if code == "ML01":
        projects = pd.read_csv(root / "v02/construction_projects.csv")
        date = pd.to_datetime(projects.project_start_date)
        extra = projects.assign(
            id=projects.project_id,
            cost_mga=projects.cost_mga_direct,
            start_year=date.dt.year,
            start_month=date.dt.month,
            region=projects.state,
        )
        return supplement(rows, extra)
    if code == "ML05":
        tasks = pd.read_csv(root / "v02/construction_tasks.csv")
        extra = tasks.assign(
            id=tasks.project_id + "-" + tasks.activity_id,
            task_type=tasks.task_code,
            provenance="synthetique",
        )
        return supplement(rows, extra)
    return rows


def training_rows(code, rows):
    if (
        rows.project_id.isna().any()
        or rows.id.isna().any()
        or rows.id.duplicated().any()
    ):
        raise ValueError("Identifiant de projet ou de ligne absent ou dupliqué.")
    if not rows.donnee_synthetique.isin([True, False]).all():
        raise ValueError("Provenance inconnue.")
    if rows.groupby("project_id").donnee_synthetique.nunique().gt(1).any():
        raise ValueError("Un même projet est marqué synthétique et documentaire.")
    selection = rows.loc[rows.donnee_synthetique.eq(True)].copy()
    if code == "ML02":
        selection = selection[selection.cible_apprenable.eq(True)].copy()
    cols = list(BASE[code].targets)
    values = selection[cols].to_numpy(dtype=float)
    valid = np.isfinite(values) & (values >= 0 if len(cols) > 1 else values > 0)
    selection[cols] = selection[cols].where(valid)
    return selection.loc[valid.any(axis=1)].sort_values("id").reset_index(drop=True)


def selection_split(rows):
    """Réserve des projets entiers pour choisir les paramètres, jamais le jeu documentaire."""
    ids = sorted(rows.project_id.unique())
    if len(ids) < 2:
        raise ValueError("Au moins deux projets synthétiques sont nécessaires.")
    rng = np.random.default_rng(SEED)
    selected = rng.permutation(ids)[: max(1, round(0.15 * len(ids)))]
    mask = rows.project_id.isin(selected)
    return rows.loc[~mask], rows.loc[mask]


def budget_features(rows):
    """Harmonise les libellés V01 documentés avec les catégories du formulaire historique."""
    rows = rows.copy()
    rows["country"] = "Madagascar"
    levels = rows["finishing_level"].str.strip().str.lower()
    rows["finishing_level"] = levels.replace(
        {
            "moyen standing": "standard",
            "économique": "economique",
            "haut standing": "haut_de_gamme",
        }
    )
    reinforced = rows.structure_type.str.contains(
        r"béton armé|ossature BA", case=False, na=False
    )
    rows.loc[reinforced, "structure_type"] = "beton_arme"
    housing = rows.building_type.str.contains(
        "maison individuelle", case=False, na=False
    )
    rows.loc[housing, "building_type"] = rows.loc[housing, "num_floors"].map(
        lambda n: f"maison individuelle (R+{int(n) - 1})"
    )
    rows.loc[
        rows.building_type.str.contains("villa", case=False, na=False), "building_type"
    ] = "villa"
    if "foundation_type" in rows:
        rows["foundation_type"] = rows.foundation_type.replace(
            {"Semelles isolées": "semelles_isolees"}
        )
    return rows


def checks(code, rows, root):
    """Les résultats calculés, même associés à un projet réel, restent des contrôles techniques."""
    docs = rows.loc[rows.donnee_synthetique.eq(False)].copy()
    if code == "ML01":
        initial = pd.read_excel(
            root / DOCUMENTARY_WORKBOOK, sheet_name="1_Devis_Purs_BTP_75"
        )
        v01 = budget_features(documentary_budgets(initial))
        v02 = docs.loc[docs.provenance.eq("mada_these")]
        return {"devis_v01": v01, "devis_memoires_v02": v02}
    if code == "ML02":
        return {
            "plannings_previsionnels": docs[
                docs.cible_apprenable.eq(True) & docs.duration_months.gt(0)
            ]
        }
    mada = docs.project_id.str.startswith("MG-")
    return {"derive_madagascar": docs[mada], "derive_inde": docs[~mada]}


def _features(code, rows, family):
    spec = BASE[code]
    frame = rows.copy()
    if code in ("ML01", "ML02", "ML03"):
        frame["emprise"] = frame.surface_m2 / frame.num_floors
        spec = Spec(spec.targets, (*spec.numerical, "emprise"), spec.categories)
        if family == "enrichi":
            spec = Spec(
                spec.targets,
                (*spec.numerical, "floor_height"),
                (*spec.categories, *DESCRIPTORS),
            )
    elif code == "ML04" and family == "enrichi":
        frame["racine_surface"] = np.sqrt(frame.surface_m2)
        ratios = []
        for col in spec.numerical:
            if col.startswith("quantity_"):
                ratios.append(f"{col}_par_racine")
                frame[ratios[-1]] = frame[col] / frame.racine_surface
        spec = Spec(spec.targets, (*spec.numerical, *ratios), spec.categories)
    return frame, spec


def _network(n_in, n_out):
    return nn.Sequential(
        nn.Linear(n_in, 64),
        nn.SiLU(),
        nn.Linear(64, 32),
        nn.SiLU(),
        nn.Linear(32, n_out),
    )


def _rates(code, rows):
    return rows[list(BASE[code].targets)].to_numpy(dtype=float) / _factor(code, rows)


def _score(truth, predicted):
    """Moyenne des WAPE par cible ; évite d’additionner des unités différentes."""
    if not np.isfinite(predicted).all():
        raise ValueError("Prédiction de validation non finie.")
    errors = np.nansum(np.abs(truth - predicted), axis=0)
    totals = np.nansum(truth, axis=0)
    if not (totals > 0).any():
        raise ValueError("Aucune cible positive pour sélectionner le modèle.")
    return float(np.mean(errors[totals > 0] / totals[totals > 0]) * 100)


def _fit_network(code, train, family, epochs, validation=None):
    torch.manual_seed(SEED)
    frame, spec = _features(code, train, family)
    enc = _fit_encoder(frame, spec)
    x = _encode(frame, spec, enc)
    rates = _rates(code, train)
    if not np.isfinite(rates).any(axis=0).all():
        raise ValueError(f"{code} : une cible est entièrement absente.")
    scale = torch.tensor(
        pd.DataFrame(rates).where(rates > 0).median().fillna(1.0).to_numpy(),
        dtype=torch.float32,
    )
    y = torch.log1p(torch.tensor(rates, dtype=torch.float32) / scale)
    net = _network(x.shape[1], y.shape[1])
    opt = torch.optim.AdamW(net.parameters(), lr=0.004, weight_decay=0.01)
    loss = nn.SmoothL1Loss(beta=0.08)
    best_epoch, best_score = 0, float("inf")
    if validation is not None:
        vx = _encode(_features(code, validation, family)[0], spec, enc)
        truth = validation[list(spec.targets)].to_numpy(dtype=float)
        factor = _factor(code, validation)
    for epoch in range(1, epochs + 1):
        net.train()
        for batch in torch.randperm(len(x)).split(256):
            obs = torch.isfinite(y[batch])
            opt.zero_grad()
            loss(net(x[batch])[obs], y[batch][obs]).backward()
            opt.step()
        if validation is None:
            continue
        net.eval()
        with torch.no_grad():
            predicted = (net(vx).double().clamp(0, 50).expm1() * scale).numpy() * factor
        score = _score(truth, predicted)
        if score < best_score:
            best_score, best_epoch, best_prediction = score, epoch, predicted
        if epoch - best_epoch >= 12:
            break
    if validation is not None:
        if best_epoch == 0:
            raise ValueError("Validation non finie.")
        return best_epoch, best_prediction
    return {
        "entrees": x.shape[1],
        "encodeur": enc,
        "echelle": scale,
        "poids": net.state_dict(),
    }


def _task_keys(rows):
    return (
        rows[list(TASK_CATEGORICAL)]
        .fillna("(manquant)")
        .astype(str)
        .agg("|".join, axis=1)
    )


def _fit_task(code, train, family):
    """Régression linéaire par combinaison d’ouvrage : solutions exactes L1 et L2 en PyTorch."""
    keys = _task_keys(train)
    rates = torch.tensor(_rates(code, train), dtype=torch.float64)
    weights = []
    categories = sorted(keys.unique().tolist())
    for name in categories:
        values = rates[torch.tensor(keys.eq(name).to_numpy())]
        weights.append(
            values.nanmedian(dim=0).values
            if family == "mediane"
            else values.nanmean(dim=0)
        )
    matrix = torch.stack(weights)
    if not torch.isfinite(matrix).all():
        raise ValueError("Consommation inconnue pour un ouvrage.")
    return {"categories": categories, "poids": matrix}


def _predict(model, rows):
    code = model["module"]
    if code in TASKS:
        indices = pd.Index(model["categories"]).get_indexer(_task_keys(rows))
        if (indices < 0).any():
            raise ValueError("Combinaison de tâche inconnue en entraînement.")
        rates = model["poids"][torch.tensor(indices)].numpy()
    else:
        frame, spec = _features(code, rows, model["famille"])
        encoded = _encode(frame, spec, model["encodeur"])
        net = _network(model["entrees"], len(spec.targets))
        net.load_state_dict(model["poids"])
        net.eval()
        with torch.inference_mode():
            rates = (
                net(encoded).double().clamp(0, 50).expm1() * model["echelle"]
            ).numpy()
    return pd.DataFrame(
        rates * _factor(code, rows), columns=BASE[code].targets, index=rows.index
    )


def predict(path, rows):
    model = torch.load(path, map_location="cpu", weights_only=True)
    if model.get("format") != "iolty-sim-1":
        raise ValueError("Format du modèle synthétique incompatible.")
    return _predict(model, rows)


def optimize(code, rows, path, epochs=100):
    if path.exists():
        raise FileExistsError(path)
    if (
        not rows.donnee_synthetique.eq(True).all()
        or rows.donnee_synthetique.isna().any()
    ):
        raise ValueError("Entraînement exclusivement synthétique requis.")
    train, val = selection_split(rows)
    families = ("mediane", "moyenne") if code in TASKS else ("simple", "enrichi")
    truth = val[list(BASE[code].targets)].to_numpy(dtype=float)
    candidates = {}
    for family in families:
        if code in TASKS:
            state = _fit_task(code, train, family)
            estimate = _predict({"module": code, **state}, val).to_numpy()
            steps = None
        else:
            steps, estimate = _fit_network(code, train, family, epochs, val)
        by_origin = {}
        for origin in sorted(val.provenance.unique()):
            mask = val.provenance.eq(origin).to_numpy()
            by_origin[origin] = {
                "n": int(mask.sum()),
                "wape_moyenne_pct": _score(truth[mask], estimate[mask]),
            }
        candidates[family] = {
            "wape_moyenne_pct": _score(truth, estimate),
            "epoque": steps,
            "par_source": by_origin,
        }
    family = min(candidates, key=lambda f: candidates[f]["wape_moyenne_pct"])
    info = {
        "n_final": len(rows),
        "n_validation_synthetique": len(val),
        "famille": family,
        "candidats": candidates,
    }
    state = (
        _fit_task(code, rows, family)
        if code in TASKS
        else _fit_network(code, rows, family, candidates[family]["epoque"])
    )
    model = {"format": "iolty-sim-1", "module": code, "graine": SEED, **info, **state}
    with path.open("xb") as output:
        torch.save(model, output)
    pd.testing.assert_frame_equal(
        _predict(model, val), predict(path, val), check_exact=True
    )
    return info


def compare(code, path, groups, legacy_python):
    """Passe les mêmes entrées aux deux versions, sans fournir les cibles aux prédicteurs."""
    frame = pd.concat(
        [rows.assign(groupe=name) for name, rows in groups.items()], ignore_index=True
    )
    if frame.empty or not frame.donnee_synthetique.eq(False).all():
        raise ValueError("Jeu de contrôle vide ou contenant des simulations.")
    targets = list(BASE[code].targets)
    inputs = frame.drop(columns=[*targets, "source_url", "group_id"], errors="ignore")
    prediction = predict(path, inputs)
    with TemporaryDirectory() as temp:
        test, result = Path(temp) / "test.csv", Path(temp) / "predictions.csv"
        inputs.to_csv(test, index=False)
        run(
            [
                str(legacy_python.absolute()),
                "-I",
                str(Path(__file__).with_name("pytorch_v03_legacy.py")),
                code,
                str(test),
                str(result),
            ],
            check=True,
        )
        old = pd.read_csv(result)
    if len(frame) != len(old) or set(old.columns) != set(targets):
        raise ValueError("Sorties historiques incompatibles.")
    details = pd.concat(
        [
            frame[["project_id", "groupe"]],
            frame[targets].add_prefix("cible_"),
            old.add_prefix("ancien_"),
            prediction.add_prefix("pytorch_"),
        ],
        axis=1,
    )
    details.to_csv(path.parent / "comparaison.csv", index=False)
    report = {}
    for name, subset in frame.groupby("groupe"):
        actual = subset[targets]
        report[name] = {
            "n": len(actual),
            "projets": subset.project_id.nunique(),
            "ancien": evaluate(actual, old.loc[subset.index]),
            "pytorch": evaluate(actual, prediction.loc[subset.index]),
        }
    return report


def benchmark(root, output, legacy_python, epochs):
    output.mkdir(parents=True, exist_ok=False)
    torch.set_num_threads(1)
    report = {}
    with pd.ExcelFile(root / SIMULATION_WORKBOOK) as book:
        for code, name in LEGACY.items():
            source = pd.read_excel(book, sheet_name=code)
            rows = complete_sheet(code, source, root)
            synthetic = training_rows(code, rows)
            folder = output / code.lower()
            folder.mkdir()
            path = folder / f"{name}.pt"
            print(
                f"{code} : sélection puis ajustement final sur {len(synthetic)} lignes synthétiques.",
                flush=True,
            )
            info = optimize(code, synthetic, path, epochs)
            groups = checks(code, rows, root)
            train_ids = set(synthetic.project_id)
            if any(train_ids.intersection(g.project_id) for g in groups.values()):
                raise ValueError("Identifiant partagé entre apprentissage et contrôle.")
            info["ajouts_csv"] = len(rows) - len(source)
            info["simulations_ecartees"] = int(
                rows.donnee_synthetique.eq(True).sum()
            ) - len(synthetic)
            info["projets_synthetiques"] = len(train_ids)
            info["sources"] = {
                k: int(v) for k, v in synthetic.provenance.value_counts().items()
            }
            info["controles"] = compare(code, path, groups, legacy_python)
            report[code] = info
            (folder / "resultats.json").write_text(
                json.dumps(info, ensure_ascii=False, indent=2, allow_nan=False) + "\n",
                encoding="utf-8",
            )
            print(
                f"{code} : {info['famille']}, poids rechargés et contrôles effectués.",
                flush=True,
            )
    (output / "evaluation.json").write_text(
        json.dumps(report, ensure_ascii=False, indent=2, allow_nan=False) + "\n",
        encoding="utf-8",
    )
    return report


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--data", type=Path, default=ROOT / "MLdata")
    parser.add_argument(
        "--legacy-python", type=Path, default=ROOT / "backend/.venv/bin/python"
    )
    parser.add_argument("--output", type=Path, required=True)
    parser.add_argument("--epochs", type=int, default=100)
    args = parser.parse_args()
    if args.epochs < 1:
        parser.error("Le nombre d’époques doit être positif.")
    benchmark(args.data, args.output, args.legacy_python, args.epochs)
