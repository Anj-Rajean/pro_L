"""Statistiques (calculées sur la base, jamais estimées) et fichiers de rapport."""
from __future__ import annotations

import json
from datetime import UTC, datetime
from pathlib import Path

import pandas as pd

from processing.cleaning import missing_report, records_frame
from processing.deduplication import near_duplicate_titles
from settings import REPORTS, settings
from storage.database import Database

MODEL_LABELS = {
    "ML01": "Coût", "ML02": "Durée", "ML03": "Matériaux", "ML04": "Étapes", "ML05": "Tâches",
    "ML06": "Matériaux/tâches",
}


def stats(db: Database) -> dict[str, int | dict]:
    c = db.count
    s: dict[str, int | dict] = {
        "Documents identifiés": c("SELECT COUNT(*) FROM documents"),
        "Documents téléchargés": c("SELECT COUNT(*) FROM documents WHERE download_status = 'telecharge'"),
        "Documents analysés": c("SELECT COUNT(*) FROM documents WHERE analysis_status = 'analyse'"),
        "Documents inaccessibles": c("SELECT COUNT(*) FROM documents WHERE download_status IN "
                                     "('indisponible', 'echec', 'manuel')"),
        "Doublons détectés": c("SELECT COUNT(*) FROM documents WHERE download_status = 'doublon'"),
        "Projets uniques": c("SELECT COUNT(DISTINCT project_key) FROM records WHERE model = 'ML01' "
                             "AND verification_status != 'rejete'"),
        "Données vérifiées (revue humaine)": c("SELECT COUNT(*) FROM records WHERE verification_status = "
                                               "'verifie' AND model LIKE 'ML0%'"),
        "Données validées automatiquement": c("SELECT COUNT(*) FROM records WHERE verification_status = "
                                              "'valide_auto' AND model LIKE 'ML0%'"),
        "Données à vérifier": c("SELECT COUNT(*) FROM records WHERE verification_status = 'a_verifier' "
                                "AND model LIKE 'ML0%'"),
    }
    per_model = {}
    for m in MODEL_LABELS:
        per_model[m] = {
            "total": c("SELECT COUNT(*) FROM records WHERE model = ? AND verification_status != 'rejete'", (m,)),
            "utilisables": c("SELECT COUNT(*) FROM records WHERE model = ? AND verification_status IN "
                             "('verifie', 'valide_auto')", (m,)),
        }
    s["modeles"] = per_model
    cats = {row[0] or "non_classe": row[1] for row in db.conn.execute(
        "SELECT category, COUNT(*) FROM documents WHERE download_status = 'telecharge' GROUP BY category")}
    s["categories"] = cats
    return s


def objectives(db: Database, target: int | None = None) -> list[dict]:
    goals = dict(settings()["objectives"])
    total_default = sum(goals.values())
    factor = (target / total_default) if target else 1.0
    cats = stats(db)["categories"]
    out = []
    for cat, goal in goals.items():
        g = round(goal * factor)
        got = int(cats.get(cat, 0))
        out.append({"categorie": cat, "objectif": g, "atteint": got, "reste": max(0, g - got)})
    return out


def _doc_frame(db: Database) -> pd.DataFrame:
    rows = [dict(r) for r in db.documents()]
    return pd.DataFrame(rows)


def write_reports(db: Database, target: int | None = None, out: Path | None = None) -> dict[str, str]:
    out = out or REPORTS
    out.mkdir(parents=True, exist_ok=True)
    docs = _doc_frame(db)
    files = {}

    def save(df: pd.DataFrame, name: str):
        path = out / name
        df.to_csv(path, index=False)
        files[name] = str(path)

    cols = ["id", "source", "title", "author", "year", "country", "category", "meta_score", "doc_score",
            "url", "download_url", "license", "download_status", "file_path", "sha256", "pages",
            "text_layer", "analysis_status", "duplicate_of", "error"]
    docs = docs.reindex(columns=cols) if not docs.empty else pd.DataFrame(columns=cols)
    save(docs, "documents_manifest.csv")
    save(docs[docs["download_status"] == "telecharge"], "download_success.csv")
    save(docs[docs["download_status"].isin(["echec", "indisponible", "manuel"])], "download_failed.csv")
    src = docs.groupby("source").agg(
        documents=("id", "count"),
        telecharges=("download_status", lambda s: int((s == "telecharge").sum())),
        indisponibles=("download_status", lambda s: int(s.isin(["indisponible", "manuel"]).sum())),
        echecs=("download_status", lambda s: int((s == "echec").sum())),
    ).reset_index() if not docs.empty else pd.DataFrame(columns=["source"])
    searches = pd.DataFrame([dict(r) for r in db.conn.execute("SELECT * FROM searches")])
    save(src, "sources.csv")
    errors = pd.DataFrame([dict(r) for r in db.conn.execute("SELECT * FROM errors ORDER BY id")],
                          columns=["id", "document_id", "stage", "message", "at"])
    save(errors[errors["stage"].isin(["extraction", "import"])], "extraction_errors.csv")

    st = stats(db)
    xlsx = out / "dataset_quality_report.xlsx"
    with pd.ExcelWriter(xlsx) as xw:
        summary = [{"indicateur": k, "valeur": v} for k, v in st.items() if not isinstance(v, dict)]
        summary += [{"indicateur": f"{m} - {MODEL_LABELS[m]} (utilisables / total)",
                     "valeur": f"{v['utilisables']} / {v['total']}"} for m, v in st["modeles"].items()]
        pd.DataFrame(summary).to_excel(xw, sheet_name="Résumé", index=False)
        pd.DataFrame(objectives(db, target)).to_excel(xw, sheet_name="Objectifs", index=False)
        docs.to_excel(xw, sheet_name="Documents", index=False)
        ml01 = records_frame(db, "ML01")
        ml01.to_excel(xw, sheet_name="ML01", index=False)
        missing_report(ml01).to_excel(xw, sheet_name="ML01 manquants", index=False)
        checks = []
        for r in db.records():
            for k, v in json.loads(r["checks"] or "{}").items():
                if v != "ok":
                    checks.append({"record_id": r["id"], "document_id": r["document_id"],
                                   "modele": r["model"], "controle": k, "resultat": v})
        pd.DataFrame(checks, columns=["record_id", "document_id", "modele", "controle", "resultat"]) \
            .to_excel(xw, sheet_name="Contrôles", index=False)
        pd.DataFrame(near_duplicate_titles(db), columns=["document_a", "document_b", "similarite"]) \
            .to_excel(xw, sheet_name="Titres proches", index=False)
        src.to_excel(xw, sheet_name="Sources", index=False)
        if not searches.empty:
            searches.to_excel(xw, sheet_name="Recherches", index=False)
        errors.to_excel(xw, sheet_name="Erreurs", index=False)
    files["dataset_quality_report.xlsx"] = str(xlsx)

    report = {"genere_le": datetime.now(UTC).isoformat(timespec="seconds"), "statistiques": st,
              "objectifs": objectives(db, target), "erreurs": len(errors),
              "note": "Chiffres calculés sur la base SQLite. Les objectifs ne sont pas des résultats."}
    path = out / "collection_report.json"
    path.write_text(json.dumps(report, ensure_ascii=False, indent=2), encoding="utf-8")
    files["collection_report.json"] = str(path)
    return files
