"""Lignes fournies par l'utilisateur dans MLdata/ (fichiers non versionnés).

- ML01 : MLdata/dataset_complet.csv, simulations « synthetique_recalibre_2025 » et « synthetique_extension_formule_v2 »
  calées sur une page commerciale (polymur.mg).
- ML02 : MLdata/dataset_complet(1).csv, simulations « simulation_ML02_v1 » (formule hypothétique, références générales)
  et durées prévisionnelles de mémoires en ligne (provenance « memoire_en_ligne »).
- ML03 : MLdata/dataset_complet(2).csv, simulations « simulation_ML03_v1 » (coefficients hypothétiques ; leur
  couverture_m2 ne compte que la toiture inclinée, alors que celle d'IOLTY compte aussi la dalle étanchée).
Les simulations complètent les jeux comme données synthétiques, jamais comme observations ; leur générateur n'est pas
celui de features/synthetic.py et sa méthode n'est pas documentée ici. Les lignes réelles déjà présentes dans les
sources IOLTY (Inde, mémoires de features/mada.py) sont ignorées.
"""

from __future__ import annotations

from pathlib import Path

import pandas as pd

from features.datasets import assign_split

FILES = {"ML01": "dataset_complet.csv", "ML02": "dataset_complet(1).csv", "ML03": "dataset_complet(2).csv"}
BASE = ["id", "project_id", "country", "surface_m2", "num_floors", "building_type", "city", "region",
        "start_year", "start_month", "provenance"]
TARGET = {"ML01": "cost_mga", "ML02": "duration_months", "ML03": "ciment_kg"}


def _read(mldata: Path, model: str) -> pd.DataFrame:
    path = mldata / FILES[model]
    return pd.read_csv(path) if path.exists() else pd.DataFrame(columns=[*BASE, TARGET[model], "donnee_synthetique"])


def external_synthetic(mldata: Path, model: str) -> pd.DataFrame:
    """Lignes synthétiques externes (toutes colonnes) ; vide si le fichier est absent."""
    df = _read(mldata, model)
    df = df[df.donnee_synthetique.astype(str).str.lower() == "true"]
    df = df[df[TARGET[model]].notna() & df.surface_m2.notna() & df.num_floors.notna()].copy()
    df["provenance"] = "synthetique_externe:" + df.provenance.astype(str)
    df["donnee_synthetique"] = True
    # Découpage par projet propre à IOLTY (70 / 15 / 15), comme les autres lignes synthétiques.
    df["split"] = df.project_id.map(assign_split(df.project_id))
    return df.reset_index(drop=True)


def external_synthetic_ml01(mldata: Path) -> pd.DataFrame:
    return external_synthetic(mldata, "ML01")


def online_theses_ml02(mldata: Path) -> pd.DataFrame:
    """Durées réelles de mémoires en ligne (provenance « memoire_en_ligne ») : gardées à part (split a_verifier)
    tant que leur surface manque, entrée obligatoire de ML02."""
    df = _read(mldata, "ML02")
    if "provenance" not in df:
        return df
    df = df[df.provenance == "memoire_en_ligne"].copy()
    df["donnee_synthetique"] = False
    df["split"] = df.surface_m2.notna().map({True: "", False: "a_verifier"})
    return df.reset_index(drop=True)
