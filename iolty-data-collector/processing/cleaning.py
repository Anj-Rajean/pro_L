"""Mise à plat des enregistrements et repérage des données manquantes."""
from __future__ import annotations

import json

import pandas as pd

from storage.database import Database

ML01_COLUMNS = [
    "project_id", "country", "city", "region", "building_type", "surface_m2", "habitable_area_m2",
    "footprint_area_m2", "num_floors", "floor_height", "land_area_m2", "finishing_level",
    "structure_type", "foundation_type", "wall_material", "roof_type", "roof_material", "soil_type",
    "terrain_slope", "site_accessibility", "start_year", "start_month", "price_year", "price_index",
    "document_year", "cost_ht", "tax_amount", "cost_ttc", "cost_mga", "cost_per_m2", "cost_scope",
    "cost_kind", "currency", "conversion", "source_url", "source_document", "source_page",
    "source_excerpt", "provenance", "donnee_synthetique", "extraction_confidence",
    "verification_status", "checks", "iolty_project_id",
]


def records_frame(db: Database, model: str) -> pd.DataFrame:
    """Une ligne par enregistrement, avec la provenance documentaire complète."""
    rows = []
    docs = {d["id"]: d for d in db.documents()}
    for r in db.records(model):
        p = json.loads(r["payload"])
        p.pop("trace", None)
        d = docs[r["document_id"]]
        rows.append({
            "record_id": r["id"], "project_id": r["project_key"], **p,
            "source_url": d["url"], "source_document": d["file_path"], "document_title": d["title"],
            "source_page": r["source_page"], "source_excerpt": r["source_excerpt"],
            "provenance": f"documentaire:{d['source']}", "donnee_synthetique": False,
            "extraction_confidence": r["confidence"], "verification_status": r["verification_status"],
            "checks": r["checks"],
        })
    df = pd.DataFrame(rows)
    if df.empty:
        return df
    if model == "ML01":
        for c in ML01_COLUMNS:
            if c not in df:
                df[c] = pd.NA
        df = df[["record_id", "document_title", *ML01_COLUMNS]]
    return df


def missing_report(df: pd.DataFrame) -> pd.DataFrame:
    if df.empty:
        return pd.DataFrame(columns=["variable", "renseignees", "manquantes", "taux_manquant"])
    n = len(df)
    out = [{"variable": c, "renseignees": int(df[c].notna().sum()),
            "manquantes": int(df[c].isna().sum()),
            "taux_manquant": round(float(df[c].isna().mean()), 3)} for c in df.columns]
    return pd.DataFrame(out).assign(lignes=n)
