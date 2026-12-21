"""Inférence NumPy des exports iolty-sim-1, sans dépendance à PyTorch."""

import json
from functools import lru_cache
from io import BytesIO
from typing import Any

import numpy as np
from numpy.typing import NDArray


@lru_cache(maxsize=12)
def decode(code: str, data: bytes) -> dict[str, Any]:
    with np.load(BytesIO(data), allow_pickle=False) as archive:
        meta = json.loads(str(archive["meta"]))
        weights = {k: archive[k] for k in archive.files if k != "meta"}
    if meta["code"] != code or not all(np.isfinite(w).all() for w in weights.values()):
        raise ValueError(code)
    return {**meta, **weights}


def network(model: dict[str, Any], row: dict[str, Any]) -> NDArray[np.float64]:
    area = row["surface_m2"]
    features = {**row, "emprise": area / row["num_floors"]}
    for name in model["numbers"]:
        if name.endswith("_par_racine"):
            features[name] = row[name.removesuffix("_par_racine")] / np.sqrt(area)
    values = np.array([features.get(k) for k in model["numbers"]], dtype=float)
    for i, name in enumerate(model["numbers"]):
        if name not in ("start_year", "start_month", "num_floors"):
            values[i] = np.log1p(max(values[i], 0))
    valid = np.isfinite(values)
    scaled = (np.where(valid, values, model["center"]) - model["center"]) / model["spread"]
    categories = [
        row.get(k, "(manquant)") == token
        for k, tokens in model["tokens"].items()
        for token in tokens
    ]
    x = np.concatenate([np.clip(scaled, -20, 20), ~valid, categories]).astype(np.float32)
    for layer in (0, 2, 4):
        x = model[f"{layer}.weight"] @ x + model[f"{layer}.bias"]
        if layer != 4:
            x = x / (1 + np.exp(-x))
    rates: NDArray[np.float64] = np.expm1(np.clip(x.astype(float), 0, 50)) * model["scale"]
    return rates


def totals(model: dict[str, Any], row: dict[str, Any]) -> dict[str, float]:
    code = model["code"]
    if code in ("ML05", "ML06"):
        key = "|".join(row[k] for k in model["fields"])
        values = model["weights"][model["categories"].index(key)] * row["work_quantity"]
    else:
        values = network(model, row)
        if code in ("ML01", "ML03"):
            values *= row["surface_m2"]
    if not np.isfinite(values).all() or (values < 0).any():
        raise ValueError(code)
    return dict(zip(model["targets"], values.tolist(), strict=True))
