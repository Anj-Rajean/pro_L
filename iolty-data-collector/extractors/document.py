"""Analyse complète d'un document téléchargé : texte, sections, score, enregistrements ML01–ML06."""
from __future__ import annotations

import json
import re
from typing import Any

from collectors.files import resolve
from extractors import cost_extractor, duration_extractor, material_extractor
from extractors.pdf_extractor import extract_text
from extractors.table_extractor import merge, parse_tables, parse_text_lines
from extractors.task_extractor import task_for
from processing.normalization import norm_text, parse_number
from processing.scoring import category, detect_country, score
from settings import DATA
from storage.database import Database

MAX_TABLE_PAGES = 40


def _doc_year(pages: list[str]) -> int | None:
    head = norm_text(" ".join(pages[:4]))
    m = re.search(r"(?:promotion|annee universitaire|soutenu le)[^0-9]{0,30}((?:19|20)\d\d)", head)
    return int(m.group(1)) if m else None


def project_key(doc: Any) -> str:
    """Identifiant de projet : un document = un projet (les lignes d'un devis n'en sont pas).
    Les documents décrivant le même projet sont réunis ensuite (processing.deduplication)."""
    return f"DOC-{doc['id']:05d}"


def analyse(db: Database, doc_id: int) -> dict[str, int]:
    doc = db.document(doc_id)
    path = str(resolve(doc["file_path"]))
    pdf = extract_text(path)
    pages = pdf.pages
    text = pdf.text
    country = detect_country(text) or doc["country"]
    doc_score, hits = score(text, country)
    cat = category(country, f"{doc['title'] or ''}\n{text[:20000]}", hits)
    year = doc["year"] or _doc_year(pages)

    raw_dir = DATA / "raw"
    raw_dir.mkdir(parents=True, exist_ok=True)
    (raw_dir / f"{doc_id:05d}.txt").write_text("\n\f".join(pages), encoding="utf-8")

    ml01, trace = cost_extractor.extract(pages, doc["title"] or "", country, year)
    pkey = project_key(doc)
    records: list[dict[str, Any]] = []

    def add(model: str, key: str, payload: dict, confidence: float, page=None, excerpt=None):
        records.append({"model": model, "record_key": key, "project_key": pkey, "payload": payload,
                        "confidence": round(confidence, 2), "source_page": page,
                        "source_excerpt": excerpt})

    # ML01 : seulement si un coût global est lu.
    if ml01.get("cost_ttc") or ml01.get("cost_ht"):
        found = sum(1 for k in ("cost_ttc", "surface_m2", "num_floors", "building_type", "currency")
                    if ml01.get(k))
        page, excerpt = trace.get("cost_ttc") or trace.get("cost_ht")
        add("ML01", "projet", {**ml01, "trace": {k: list(v) for k, v in trace.items()}},
            found / 5, page if isinstance(page, int) else None, excerpt)

    # ML02 : durée globale écrite.
    dur = duration_extractor.global_duration(pages)
    if dur:
        add("ML02", "projet", {"duration_days": dur.days, "duration_value": dur.value,
                               "duration_unit": dur.unit, "surface_m2": ml01.get("surface_m2"),
                               "num_floors": ml01.get("num_floors"), "country": country,
                               "building_type": ml01.get("building_type")},
            0.6, dur.page, dur.excerpt)

    # Lignes de devis -> tâches (quantités d'ouvrage, base de ML05/ML06).
    dqe_pages = sorted(set(pdf.sections.get("dqe", []) + pdf.sections.get("metre", [])))
    table_pages = sorted({p for d in dqe_pages for p in (d, d + 1, d + 2)})[:MAX_TABLE_PAGES]
    lines = merge(parse_text_lines(pages), parse_tables(path, table_pages))
    lot_sums = _lot_sums(pages)
    for i, ln in enumerate(lines):
        task = task_for(ln.label, ln.unit)
        add("DQE", f"l{i:04d}", {"code": ln.code, "label": ln.label, "unit": ln.unit,
                                 "quantity": ln.quantity, "unit_price": ln.unit_price,
                                 "amount": ln.amount, "task_code": task[0] if task else None,
                                 "task_name": task[1] if task else None,
                                 "currency": ml01.get("currency")},
            0.8 if task else 0.5, ln.page, ln.excerpt)
    if lot_sums:
        add("LOTS", "sous_totaux", {"lots": lot_sums, "sum": sum(v for v, _ in lot_sums)}, 0.6,
            lot_sums[0][1], None)

    # Planning : ML04 (étapes), ML05 (tâches).
    plan_pages = sorted(set(pdf.sections.get("planning", []) + pdf.sections.get("duree_construction", [])))
    plan_pages = sorted({p for d in plan_pages for p in (d, d + 1)})
    tasks, stages = duration_extractor.planning_durations(pages, plan_pages)
    for i, t in enumerate(tasks):
        add("ML05", f"t{i:03d}", {k: v for k, v in t.items() if k not in ("page", "excerpt")}, 0.5,
            t["page"], t["excerpt"])
    for i, s in enumerate(stages):
        add("ML04", f"e{i:03d}", {k: v for k, v in s.items() if k not in ("page", "excerpt")}, 0.5,
            s["page"], s["excerpt"])

    # Matériaux : ML03 (global), ML06 (par tâche, sous-détails).
    mat_pages = pdf.sections.get("quantites_materiaux", [])
    mat_pages = sorted({p for d in mat_pages for p in (d, d + 1)})
    for m in material_extractor.global_materials(pages, mat_pages):
        add("ML03", m["material"], {k: v for k, v in m.items() if k not in ("page", "excerpt")}, 0.5,
            m["page"], m["excerpt"])
    sd_pages = pdf.sections.get("sous_detail_prix", [])
    sd_pages = sorted({p for d in sd_pages for p in (d, d + 1, d + 2)})
    for i, m in enumerate(material_extractor.per_task_materials(pages, sd_pages)):
        add("ML06", f"m{i:04d}", {k: v for k, v in m.items() if k not in ("page", "excerpt")}, 0.4,
            m["page"], m["excerpt"])

    db.replace_records(doc_id, records)
    extracted = DATA / "extracted"
    extracted.mkdir(parents=True, exist_ok=True)
    (extracted / f"{doc_id:05d}.json").write_text(json.dumps({
        "document_id": doc_id, "title": doc["title"], "country": country, "category": cat,
        "doc_score": doc_score, "criteria": hits, "text_layer": pdf.text_layer,
        "sections": pdf.sections, "records": records,
    }, ensure_ascii=False, indent=1, default=str), encoding="utf-8")
    db.update_document(doc_id, country=country, doc_score=doc_score, category=cat, year=year,
                       text_layer=pdf.text_layer, analysis_status="analyse", error=None)
    counts: dict[str, int] = {}
    for r in records:
        counts[r["model"]] = counts.get(r["model"], 0) + 1
    return counts


def _lot_sums(pages: list[str]) -> list[tuple[float, int]]:
    """Montants des lignes « SOUS-TOTAL n … montant » (contrôle de la somme des lots)."""
    out = []
    for no, page in enumerate(pages, start=1):
        for raw in page.splitlines():
            m = re.match(r"^\s*sous[- ]total\s*(?:[ivx\d]+)?\s+([\d\s.,]+)$", norm_text(raw))
            if m:
                v = parse_number(re.sub(r"\s+", " ", m.group(1).strip()))
                if v and v >= 1000:
                    out.append((v, no))
    return out

