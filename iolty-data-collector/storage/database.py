"""Base SQLite : documents, recherches, enregistrements extraits, erreurs.

Les statuts stockés permettent la reprise : chaque étape ne traite que ce qui n'est pas fait.
"""
from __future__ import annotations

import json
import sqlite3
from datetime import UTC, datetime
from pathlib import Path
from typing import Any, Iterable

from pydantic import BaseModel, Field

SCHEMA = """
CREATE TABLE IF NOT EXISTS documents (
    id INTEGER PRIMARY KEY,
    source TEXT NOT NULL,
    source_id TEXT,
    url TEXT NOT NULL UNIQUE,
    title TEXT,
    author TEXT,
    year INTEGER,
    country TEXT,
    language TEXT,
    description TEXT,
    query TEXT,
    category TEXT,
    meta_score INTEGER,
    doc_score INTEGER,
    download_url TEXT,
    license TEXT,
    download_status TEXT NOT NULL DEFAULT 'en_attente',
    file_path TEXT,
    sha256 TEXT,
    size_bytes INTEGER,
    pages INTEGER,
    text_layer TEXT,
    analysis_status TEXT NOT NULL DEFAULT 'en_attente',
    duplicate_of INTEGER,
    error TEXT,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_doc_sha ON documents(sha256);
CREATE TABLE IF NOT EXISTS searches (
    source TEXT NOT NULL,
    query TEXT NOT NULL,
    cursor TEXT,
    results INTEGER NOT NULL DEFAULT 0,
    done INTEGER NOT NULL DEFAULT 0,
    updated_at TEXT NOT NULL,
    PRIMARY KEY (source, query)
);
CREATE TABLE IF NOT EXISTS records (
    id INTEGER PRIMARY KEY,
    document_id INTEGER NOT NULL REFERENCES documents(id),
    model TEXT NOT NULL,
    record_key TEXT NOT NULL,
    project_key TEXT NOT NULL,
    payload TEXT NOT NULL,
    confidence REAL NOT NULL,
    verification_status TEXT NOT NULL DEFAULT 'a_verifier',
    checks TEXT,
    source_page INTEGER,
    source_excerpt TEXT,
    created_at TEXT NOT NULL,
    UNIQUE (document_id, model, record_key)
);
CREATE TABLE IF NOT EXISTS errors (
    id INTEGER PRIMARY KEY,
    document_id INTEGER,
    stage TEXT NOT NULL,
    message TEXT NOT NULL,
    at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS runs (
    id INTEGER PRIMARY KEY,
    command TEXT NOT NULL,
    params TEXT,
    started_at TEXT NOT NULL,
    finished_at TEXT,
    status TEXT NOT NULL DEFAULT 'en_cours'
);
"""

DOWNLOAD_STATUSES = (
    "en_attente",        # lien de téléchargement officiel à essayer
    "telecharge",
    "indisponible",      # pas de téléchargement officiel : métadonnées et lien conservés
    "manuel",            # source à téléchargement manuel (Scribd)
    "echec",
    "doublon",
)


def now() -> str:
    return datetime.now(UTC).isoformat(timespec="seconds")


class DocumentIn(BaseModel):
    """Métadonnées d'un résultat de recherche."""

    source: str
    url: str
    source_id: str | None = None
    title: str | None = None
    author: str | None = None
    year: int | None = Field(default=None, ge=1900, le=2100)
    country: str | None = None
    language: str | None = None
    description: str | None = None
    query: str | None = None
    category: str | None = None
    meta_score: int | None = None
    download_url: str | None = None
    license: str | None = None
    download_status: str = "en_attente"


class Database:
    def __init__(self, path: Path | str):
        self.path = Path(path)
        if str(path) != ":memory:":
            self.path.parent.mkdir(parents=True, exist_ok=True)
        self.conn = sqlite3.connect(str(path))
        self.conn.row_factory = sqlite3.Row
        self.conn.execute("PRAGMA foreign_keys = ON")
        self.conn.executescript(SCHEMA)
        self.conn.commit()

    def close(self) -> None:
        self.conn.close()

    # --- documents -------------------------------------------------------
    def add_document(self, doc: DocumentIn) -> tuple[int, bool]:
        """Insère un document ; renvoie (id, nouveau). Un URL déjà connu n'est pas dupliqué."""
        row = self.conn.execute("SELECT id FROM documents WHERE url = ?", (doc.url,)).fetchone()
        if row:
            return row["id"], False
        data = doc.model_dump()
        data["created_at"] = data["updated_at"] = now()
        cols = ", ".join(data)
        marks = ", ".join(f":{k}" for k in data)
        cur = self.conn.execute(f"INSERT INTO documents ({cols}) VALUES ({marks})", data)
        self.conn.commit()
        return int(cur.lastrowid), True

    def update_document(self, doc_id: int, **fields: Any) -> None:
        fields["updated_at"] = now()
        sets = ", ".join(f"{k} = :{k}" for k in fields)
        self.conn.execute(f"UPDATE documents SET {sets} WHERE id = :id", {**fields, "id": doc_id})
        self.conn.commit()

    def document(self, doc_id: int) -> sqlite3.Row | None:
        return self.conn.execute("SELECT * FROM documents WHERE id = ?", (doc_id,)).fetchone()

    def documents(self, where: str = "1=1", params: Iterable[Any] = (), order: str = "id",
                  limit: int | None = None) -> list[sqlite3.Row]:
        sql = f"SELECT * FROM documents WHERE {where} ORDER BY {order}"
        if limit:
            sql += f" LIMIT {int(limit)}"
        return self.conn.execute(sql, tuple(params)).fetchall()

    def find_by_sha(self, sha: str, exclude_id: int | None = None) -> sqlite3.Row | None:
        return self.conn.execute(
            "SELECT * FROM documents WHERE sha256 = ? AND id != ? AND download_status = 'telecharge'",
            (sha, exclude_id or -1),
        ).fetchone()

    # --- recherches (reprise) ---------------------------------------------
    def search_state(self, source: str, query: str) -> sqlite3.Row | None:
        return self.conn.execute(
            "SELECT * FROM searches WHERE source = ? AND query = ?", (source, query)
        ).fetchone()

    def save_search_state(self, source: str, query: str, cursor: str | None, results: int,
                          done: bool) -> None:
        self.conn.execute(
            "INSERT INTO searches (source, query, cursor, results, done, updated_at) "
            "VALUES (?, ?, ?, ?, ?, ?) ON CONFLICT(source, query) DO UPDATE SET "
            "cursor = excluded.cursor, results = excluded.results, done = excluded.done, "
            "updated_at = excluded.updated_at",
            (source, query, cursor, results, int(done), now()),
        )
        self.conn.commit()

    # --- enregistrements extraits ----------------------------------------
    def replace_records(self, doc_id: int, records: list[dict[str, Any]]) -> None:
        """Remplace les enregistrements automatiques d'un document (ré-extraction).

        Les enregistrements vérifiés ou rejetés à la main sont conservés tels quels.
        """
        self.conn.execute(
            "DELETE FROM records WHERE document_id = ? AND verification_status NOT IN ('verifie', 'rejete')",
            (doc_id,),
        )
        for rec in records:
            self.conn.execute(
                "INSERT OR IGNORE INTO records (document_id, model, record_key, project_key, payload, "
                "confidence, verification_status, source_page, source_excerpt, created_at) "
                "VALUES (?, ?, ?, ?, ?, ?, 'a_verifier', ?, ?, ?)",
                (doc_id, rec["model"], rec["record_key"], rec["project_key"],
                 json.dumps(rec["payload"], ensure_ascii=False), rec["confidence"],
                 rec.get("source_page"), (rec.get("source_excerpt") or "")[:500], now()),
            )
        self.conn.commit()

    def records(self, model: str | None = None, where: str = "1=1",
                params: Iterable[Any] = ()) -> list[sqlite3.Row]:
        sql = "SELECT * FROM records WHERE " + where
        args = list(params)
        if model:
            sql += " AND model = ?"
            args.append(model)
        return self.conn.execute(sql + " ORDER BY id", args).fetchall()

    def set_record_status(self, rec_id: int, status: str, checks: dict | None = None,
                          project_key: str | None = None) -> None:
        fields = {"verification_status": status, "id": rec_id}
        sets = ["verification_status = :verification_status"]
        if checks is not None:
            fields["checks"] = json.dumps(checks, ensure_ascii=False)
            sets.append("checks = :checks")
        if project_key is not None:
            fields["project_key"] = project_key
            sets.append("project_key = :project_key")
        self.conn.execute(f"UPDATE records SET {', '.join(sets)} WHERE id = :id", fields)
        self.conn.commit()

    # --- erreurs et exécutions -------------------------------------------
    def log_error(self, doc_id: int | None, stage: str, message: str) -> None:
        self.conn.execute(
            "INSERT INTO errors (document_id, stage, message, at) VALUES (?, ?, ?, ?)",
            (doc_id, stage, message[:1000], now()),
        )
        self.conn.commit()

    def start_run(self, command: str, params: dict[str, Any]) -> int:
        cur = self.conn.execute(
            "INSERT INTO runs (command, params, started_at) VALUES (?, ?, ?)",
            (command, json.dumps(params, ensure_ascii=False, default=str), now()),
        )
        self.conn.commit()
        return int(cur.lastrowid)

    def finish_run(self, run_id: int, status: str = "termine") -> None:
        self.conn.execute("UPDATE runs SET finished_at = ?, status = ? WHERE id = ?",
                          (now(), status, run_id))
        self.conn.commit()

    def interrupted_runs(self) -> list[sqlite3.Row]:
        return self.conn.execute(
            "SELECT * FROM runs WHERE status = 'en_cours' ORDER BY id").fetchall()

    def count(self, sql: str, params: Iterable[Any] = ()) -> int:
        return int(self.conn.execute(sql, tuple(params)).fetchone()[0])
