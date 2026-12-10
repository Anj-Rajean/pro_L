"""Export des jeux ML01–ML06 et version consolidée de ML01 avec les données IOLTY existantes.

- Découpage par projet (aucun projet dans deux partitions), déterministe (hachage + graine) :
  un projet garde sa partition quand de nouveaux documents arrivent.
- Une part des projets malgaches indépendants est réservée au test.
- Les fichiers IOLTY d'origine sont lus, jamais modifiés.
"""
from __future__ import annotations

import hashlib
from pathlib import Path

import pandas as pd

from processing.cleaning import records_frame
from processing.deduplication import match_existing
from settings import DATA, ROOT, settings
from storage.database import Database

MODELS = {
    "ML01": "ML01", "ML02": "ML02", "ML03": "ML03", "ML04": "ML04", "ML05": "ML05", "ML06": "ML06",
}
USABLE = ("valide_auto", "verifie")


def split_of(project_id: str, country: str | None) -> str:
    cfg = settings()["split"]
    h = hashlib.sha256(f"{cfg['seed']}:{project_id}".encode()).hexdigest()
    u = int(h[:12], 16) / 16 ** 12
    if country == "Madagascar":
        share = cfg["madagascar_test_share"]
        if u < share:
            return "test"
        u = (u - share) / (1 - share)
    if u < cfg["train"]:
        return "train"
    if u < cfg["train"] + cfg["validation"]:
        return "validation"
    return "test"


def _project_country(db: Database) -> dict[str, str | None]:
    out = {}
    for r in db.conn.execute("SELECT r.project_key, d.country FROM records r JOIN documents d "
                             "ON d.id = r.document_id"):
        out.setdefault(r["project_key"], r["country"])
    return out


def export_model(db: Database, model: str, out_root: Path | None = None) -> dict[str, int]:
    out = (out_root or DATA / "datasets") / model
    out.mkdir(parents=True, exist_ok=True)
    df = records_frame(db, model)
    counts = {}
    if df.empty:
        for name in ("dataset_complet", "train", "validation", "test", "a_verifier"):
            pd.DataFrame().to_csv(out / f"{name}.csv", index=False)
            counts[name] = 0
        return counts
    countries = _project_country(db)
    df = df[df["verification_status"] != "rejete"].copy()
    df["split"] = [split_of(p, countries.get(p)) if s in USABLE else ""
                   for p, s in zip(df["project_id"], df["verification_status"])]
    df.to_csv(out / "dataset_complet.csv", index=False)
    counts["dataset_complet"] = len(df)
    usable = df[df["verification_status"].isin(USABLE)]
    for part in ("train", "validation", "test"):
        sub = usable[usable["split"] == part]
        sub.to_csv(out / f"{part}.csv", index=False)
        counts[part] = len(sub)
    todo = df[~df["verification_status"].isin(USABLE)]
    todo.to_csv(out / "a_verifier.csv", index=False)
    counts["a_verifier"] = len(todo)
    # Contrôle de fuite : un projet dans une seule partition.
    leaks = usable.groupby("project_id")["split"].nunique()
    assert (leaks <= 1).all(), "un projet est présent dans plusieurs partitions"
    return counts


def load_existing_ml01() -> pd.DataFrame:
    folder = (ROOT / settings()["existing_iolty_ml01"]).resolve()
    parts = []
    for name in ("train", "validation", "test"):
        path = folder / f"{name}.csv"
        if path.exists():
            parts.append(pd.read_csv(path))
    return pd.concat(parts, ignore_index=True) if parts else pd.DataFrame()


def consolidate_ml01(db: Database, out_root: Path | None = None) -> dict[str, int]:
    """Ajoute les observations documentaires aux données ML01 d'IOLTY, dans des fichiers séparés."""
    out = (out_root or DATA / "datasets") / "ML01" / "consolide"
    out.mkdir(parents=True, exist_ok=True)
    existing = load_existing_ml01()
    match_existing(db, existing)
    new = records_frame(db, "ML01")
    counts: dict[str, int] = {}
    if not existing.empty:
        synth = existing["donnee_synthetique"].astype(str).str.lower() == "true"
        existing[~synth].to_csv(out / "iolty_reel_existant.csv", index=False)
        existing[synth].to_csv(out / "synthetique.csv", index=False)
        counts["iolty_reel_existant"] = int((~synth).sum())
        counts["synthetique"] = int(synth.sum())
    if new.empty:
        return counts
    new = new[new["verification_status"] != "rejete"]
    already = new["iolty_project_id"].notna()
    new[already].to_csv(out / "deja_dans_iolty.csv", index=False)
    counts["deja_dans_iolty"] = int(already.sum())
    new = new[~already]
    countries = _project_country(db)
    rows = pd.DataFrame({
        "id": new["project_id"], "project_id": new["project_id"], "country": new["country"],
        "surface_m2": new["surface_m2"], "num_floors": new["num_floors"],
        "building_type": new["building_type"], "city": new["city"], "region": new["region"],
        "start_year": new["start_year"], "start_month": new["start_month"], "cost_mga": new["cost_mga"],
        "provenance": "documentaire", "donnee_synthetique": False,
        "verification_status": new["verification_status"], "source_url": new["source_url"],
        "source_page": new["source_page"],
    })
    complete = rows["cost_mga"].notna() & rows["surface_m2"].notna() & rows["num_floors"].notna()
    rows["split"] = [split_of(p, countries.get(p)) for p in rows["project_id"]]
    verified = rows[(rows["verification_status"] == "verifie") & complete]
    estimates = rows[(rows["verification_status"] == "valide_auto") & complete]
    todo = rows[~rows.index.isin(verified.index.union(estimates.index))]
    verified.to_csv(out / "reel_verifie.csv", index=False)
    estimates.to_csv(out / "devis_estimations.csv", index=False)
    todo.to_csv(out / "a_verifier.csv", index=False)
    counts.update(reel_verifie=len(verified), devis_estimations=len(estimates), a_verifier=len(todo))
    if not existing.empty:
        added = pd.concat([verified, estimates], ignore_index=True)
        for part in ("train", "validation", "test"):
            merged = pd.concat([existing[existing["split"] == part], added[added["split"] == part]],
                               ignore_index=True)
            merged.to_csv(out / f"consolide_{part}.csv", index=False)
            counts[f"consolide_{part}"] = len(merged)
    return counts
