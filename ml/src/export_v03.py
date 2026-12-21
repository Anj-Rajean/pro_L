"""Exporte les poids et l'ordre des variables, sans données de chantier ni pickle."""

import json
from pathlib import Path

import numpy as np
import pandas as pd
import torch
from pytorch_synthetic import BASE, LEGACY, TASKS, _features

ROOT = Path(__file__).resolve().parents[2] / "models"


def export(source: Path, dest: Path):
    dest.mkdir(parents=True, exist_ok=False)
    for code, name in LEGACY.items():
        model = torch.load(
            source / code.lower() / f"{name}.pt", map_location="cpu", weights_only=True
        )
        if model["format"] != "iolty-sim-1" or model["module"] != code:
            raise ValueError(code)
        spec = BASE[code]
        if code in TASKS:
            arrays = {"weights": model["poids"].numpy()}
            meta = {"categories": model["categories"], "fields": spec.categories}
        else:
            _, spec = _features(
                code, pd.DataFrame(columns=spec.numerical), model["famille"]
            )
            arrays = {k: v.numpy() for k, v in model["poids"].items()}
            arrays["scale"] = model["echelle"].numpy()
            meta = {**model["encodeur"], "numbers": spec.numerical}
        if not all(np.isfinite(a).all() for a in arrays.values()):
            raise ValueError(code)
        meta.update(code=code, targets=spec.targets)
        np.savez_compressed(
            dest / f"{code}.npz", meta=json.dumps(meta, allow_nan=False), **arrays
        )


if __name__ == "__main__":
    export(ROOT / "v3_models/runs/synthetique_integral", ROOT / "ml_complet/v03")
