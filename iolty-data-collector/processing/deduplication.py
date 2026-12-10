"""Doublons : fichiers identiques (SHA-256, à l'import), titres quasi identiques, et même projet
décrit dans plusieurs documents (même coût et même surface)."""
from __future__ import annotations

import json
from difflib import SequenceMatcher

import pandas as pd

from processing.normalization import norm_text
from storage.database import Database

COST_TOL = 0.005
SURF_TOL = 0.01


def near_duplicate_titles(db: Database, threshold: float = 0.93) -> list[tuple[int, int, float]]:
    """Paires de documents téléchargés dont les titres sont presque identiques (signalées)."""
    docs = [(d["id"], norm_text(d["title"] or ""), d["year"]) for d in
            db.documents("download_status = 'telecharge'")]
    pairs = []
    for i, (a, ta, ya) in enumerate(docs):
        if len(ta) < 20:
            continue
        for b, tb, yb in docs[i + 1:]:
            if len(tb) < 20 or (ya and yb and ya != yb):
                continue
            r = SequenceMatcher(None, ta, tb).ratio()
            if r >= threshold:
                pairs.append((a, b, round(r, 3)))
    return pairs


def _same(p: dict, q: dict) -> bool:
    ca, cb = p.get("cost_ttc") or p.get("cost_ht"), q.get("cost_ttc") or q.get("cost_ht")
    if not ca or not cb or abs(ca - cb) > COST_TOL * max(ca, cb):
        return False
    sa, sb = p.get("surface_m2"), q.get("surface_m2")
    if sa and sb:
        return abs(sa - sb) <= SURF_TOL * max(sa, sb)
    return True


def merge_projects(db: Database) -> int:
    """Réunit sous une même clé les documents qui décrivent le même projet (toutes tables)."""
    rows = [(r, json.loads(r["payload"])) for r in db.records("ML01")]
    merged = 0
    for i, (ra, pa) in enumerate(rows):
        for rb, pb in rows[i + 1:]:
            if ra["document_id"] == rb["document_id"] or not _same(pa, pb):
                continue
            keep = min(ra["project_key"], rb["project_key"])
            drop = max(ra["project_key"], rb["project_key"])
            if keep == drop:
                continue
            db.conn.execute("UPDATE records SET project_key = ? WHERE project_key = ?", (keep, drop))
            merged += 1
    db.conn.commit()
    return merged


def match_existing(db: Database, existing: pd.DataFrame) -> int:
    """Signale les projets déjà présents dans les jeux IOLTY (même coût en Ariary à 0,5 %)."""
    if existing.empty or "cost_mga" not in existing:
        return 0
    real = existing[existing["donnee_synthetique"].astype(str).str.lower() == "false"]
    found = 0
    for r in db.records("ML01"):
        p = json.loads(r["payload"])
        cost = p.get("cost_mga")
        if not cost:
            continue
        hit = real[(real["cost_mga"] - cost).abs() <= COST_TOL * cost]
        if not hit.empty:
            p["iolty_project_id"] = str(hit.iloc[0]["project_id"])
        else:
            p.pop("iolty_project_id", None)
        db.conn.execute("UPDATE records SET payload = ? WHERE id = ?",
                        (json.dumps(p, ensure_ascii=False), r["id"]))
        found += int(not hit.empty)
    db.conn.commit()
    return found
