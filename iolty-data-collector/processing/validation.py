"""Contrôles de cohérence. Aucun contrôle ne supprime de donnée : il fixe un statut et une raison.

Statuts : valide_auto (contrôles automatiques passés), a_verifier, verifie / rejete (décision
humaine via `python main.py review`, jamais modifiée par ce module).
"""
from __future__ import annotations

import json
import math
from datetime import date
from statistics import median
from typing import Any

from settings import settings
from storage.database import Database

MANUAL = ("verifie", "rejete")
REL = 0.005           # écart relatif toléré entre HT, TVA et TTC (0,5 %)
LOT_TOL = 0.02        # écart toléré entre somme des lots et total HT (2 %)
MIN_CONFIDENCE = 0.6


def _close(a: float, b: float, tol: float) -> bool:
    return abs(a - b) <= tol * max(abs(a), abs(b))


def check_ml01(p: dict[str, Any], lots_sum: float | None) -> dict[str, Any]:
    checks: dict[str, Any] = {}
    ht, ttc, tax = p.get("cost_ht"), p.get("cost_ttc"), p.get("tax_amount")
    if ht and ttc:
        rates = settings()["vat_rates"]
        ok = any(_close(ttc, ht * (1 + r), REL) for r in rates) or _close(ttc, ht, REL)
        if tax:
            ok = ok or _close(ht + tax, ttc, REL)
        checks["ht_ttc"] = "ok" if ok else f"TTC/HT = {ttc / ht:.3f}, taux attendu {rates}"
    if ht and tax and not ttc:
        checks["tva"] = "ok" if tax < ht else "TVA supérieure au HT"
    if lots_sum and ht:
        checks["somme_lots"] = "ok" if _close(lots_sum, ht, LOT_TOL) else \
            f"somme des sous-totaux {lots_sum:,.0f} ≠ total HT {ht:,.0f}"
    s = p.get("surface_m2")
    if s is not None:
        checks["surface"] = "ok" if 10 <= s <= 20000 else f"surface {s} m² hors plage 10–20 000"
        for other in ("habitable_area_m2", "footprint_area_m2"):
            if p.get(other) and p[other] > s * 1.05:
                checks[other] = f"{other} {p[other]} > surface totale {s}"
    if p.get("habitable_area_m2") and p.get("footprint_area_m2") and p.get("num_floors"):
        if p["habitable_area_m2"] > p["footprint_area_m2"] * p["num_floors"] * 1.05:
            checks["surfaces_niveaux"] = "surface habitable > emprise × niveaux"
    n = p.get("num_floors")
    if s is not None and n and n > 1 and not p.get("footprint_area_m2"):
        # Dans beaucoup de mémoires, la « surface bâtie » d'un R+n est l'emprise d'un niveau.
        checks["surface_type"] = "R+n : préciser si la surface est l'emprise ou la surface totale"
    if n is not None:
        checks["niveaux"] = "ok" if 1 <= n <= 20 else f"{n} niveaux hors plage"
    for y in ("document_year", "price_year", "start_year"):
        if p.get(y) is not None:
            checks[y] = "ok" if 1980 <= p[y] <= date.today().year else f"{y} {p[y]} incohérente"
    if p.get("price_year") and p.get("document_year") and p["price_year"] > p["document_year"] + 1:
        checks["dates"] = "année des prix postérieure au document"
    missing = [k for k in ("cost_ttc", "cost_mga", "surface_m2", "num_floors", "currency") if not p.get(k)]
    if missing:
        checks["manquants"] = ", ".join(missing)
    return checks


def flag_outliers(db: Database) -> int:
    """Coût au m² aberrant (écart robuste > 3,5 sur le logarithme) : signalé, jamais supprimé."""
    rows = [r for r in db.records("ML01") if r["verification_status"] != "rejete"]
    vals = []
    for r in rows:
        p = json.loads(r["payload"])
        if p.get("cost_per_m2") and p["cost_per_m2"] > 0:
            vals.append((r, math.log(p["cost_per_m2"])))
    if len(vals) < 5:
        return 0
    med = median(v for _, v in vals)
    mad = median(abs(v - med) for _, v in vals) or 1e-9
    flagged = 0
    for r, v in vals:
        z = 0.6745 * (v - med) / mad
        if abs(z) > 3.5:
            checks = json.loads(r["checks"] or "{}")
            checks["aberrant"] = f"coût au m² atypique (score robuste {z:.1f})"
            status = r["verification_status"] if r["verification_status"] in MANUAL else "a_verifier"
            db.set_record_status(r["id"], status, checks)
            flagged += 1
    return flagged


def validate(db: Database) -> dict[str, int]:
    stats = {"valide_auto": 0, "a_verifier": 0, "manuel": 0, "aberrants": 0}
    lots = {}
    for r in db.records("LOTS"):
        lots[r["document_id"]] = json.loads(r["payload"])
    for r in db.records():
        if r["verification_status"] in MANUAL:
            stats["manuel"] += 1
            continue
        p = json.loads(r["payload"])
        model = r["model"]
        if model == "ML01":
            lot = lots.get(r["document_id"])
            checks = check_ml01(p, lot["sum"] if lot and len(lot["lots"]) >= 2 else None)
        elif model == "DQE":
            checks = {"quantite_x_pu": "ok"}  # contrôlé à l'extraction (écart ≤ 2 %)
            if not p.get("task_code"):
                checks["tache"] = "libellé non rattaché à une tâche IOLTY"
        elif model == "ML02":
            checks = {"duree": "ok" if 7 <= p["duration_days"] <= 3650 else "durée hors plage"}
            # Sans surface ni niveaux, la durée n'a pas d'entrées pour ML02 : à compléter à la main.
            missing = [k for k in ("surface_m2", "num_floors") if not p.get(k)]
            if missing:
                checks["manquants"] = ", ".join(missing)
        elif model == "LOTS":
            checks = {"info": "ok"}
        else:
            # Planning et matériaux : lecture de lignes libres, rattachement à confirmer.
            checks = {"lecture": "rattachement automatique à confirmer"}
        failed = [k for k, v in checks.items() if v != "ok"]
        ok = not failed and r["confidence"] >= MIN_CONFIDENCE
        status = "valide_auto" if ok else "a_verifier"
        db.set_record_status(r["id"], status, checks)
        stats[status] += 1
    stats["aberrants"] = flag_outliers(db)
    return stats


def review(db: Database, rec_id: int, decision: str, note: str | None = None) -> None:
    if decision not in MANUAL:
        raise ValueError("décision : verifie ou rejete")
    row = db.conn.execute("SELECT * FROM records WHERE id = ?", (rec_id,)).fetchone()
    if not row:
        raise ValueError(f"enregistrement {rec_id} introuvable")
    checks = json.loads(row["checks"] or "{}")
    if note:
        checks["revue"] = note
    db.set_record_status(rec_id, decision, checks)
