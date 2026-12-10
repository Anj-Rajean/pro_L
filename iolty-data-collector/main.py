"""IOLTY DATA COLLECTOR — interface en ligne de commande."""
from __future__ import annotations

import argparse
import logging
import sys
from pathlib import Path

import requests
from rich.console import Console
from rich.live import Live
from rich.table import Table

from collectors import core, openalex, scribd, university
from collectors.base import PoliteClient, RobotsDisallowed
from collectors.files import InvalidPdf, store_pdf
from collectors.local import import_folder
from extractors.document import analyse
from processing import deduplication, export, reporting, validation
from processing.scoring import category, detect_country, is_construction_topic, score
from settings import DB_PATH, queries, settings, setup_logging, sources
from storage.database import Database

console = Console()
log = logging.getLogger("iolty")


# --- tableau de bord ---------------------------------------------------------
def dashboard(db: Database) -> Table:
    s = reporting.stats(db)
    t = Table(title="IOLTY DATA COLLECTOR", show_header=False, title_justify="left")
    t.add_column(style="bold")
    t.add_column(justify="right")
    for k, v in s.items():
        if not isinstance(v, dict):
            t.add_row(k, str(v))
    t.add_row("", "")
    for m, v in s["modeles"].items():
        t.add_row(f"{m} - {reporting.MODEL_LABELS[m]}", f"{v['utilisables']} utilisables / {v['total']}")
    return t


# --- étapes ------------------------------------------------------------------
def do_search(db: Database, country: str, limit: int, live: Live | None = None) -> int:
    """Recherche sur les sources automatiques autorisées. Reprend là où elle s'était arrêtée."""
    client = PoliteClient()
    src = sources()
    new_total = 0
    engines = []
    if src["openalex"]["enabled"]:
        per_page = max(10, min(50, limit))
        engines.append(("openalex", lambda q, cur: openalex.search(client, q, cur, per_page)))
    if src["core"]["enabled"]:
        engines.append(("core", lambda q, cur: core.search(client, q, int(cur or 0), max(10, min(50, limit)))))
    for name, engine in engines:
        for q in queries(country):
            if new_total >= limit:
                return new_total
            state = db.search_state(name, q)
            if state and state["done"]:
                continue
            seen = state["results"] if state else 0
            try:
                for docs, nxt in engine(q, state["cursor"] if state else None):
                    relevant = 0
                    for d in docs:
                        meta = f"{d.title or ''}\n{d.description or ''}"
                        if not is_construction_topic(meta):
                            continue  # hors sujet (économie, agronomie…) : non enregistré
                        relevant += 1
                        d.country = detect_country(meta)
                        d.meta_score, hits = score(meta, d.country)
                        d.category = category(d.country, meta, hits)
                        _, new = db.add_document(d)
                        new_total += int(new)
                    seen += len(docs)
                    # Les résultats éloignés du sujet arrivent en fin de liste : on s'arrête
                    # quand une page ne contient plus rien de pertinent.
                    done = nxt is None or relevant == 0 or new_total >= limit
                    db.save_search_state(name, q, nxt, seen, done)
                    if live:
                        live.update(dashboard(db))
                    if done:
                        break
            except core.MissingKey as exc:
                console.print(f"[yellow]{exc}[/]")
                break
            except requests.RequestException as exc:
                db.log_error(None, "recherche", f"{name} « {q} » : {exc}")
                console.print(f"[red]{name} : {exc}[/]")
    for key in ("universites_malgaches_oai", "depots_africains_oai"):
        if not src[key]["enabled"]:
            continue
        for endpoint in src[key].get("endpoints") or []:
            state = db.search_state("oai", endpoint)
            if state and state["done"]:
                continue
            try:
                for docs, nxt in university.harvest(client, endpoint, state["cursor"] if state else None):
                    for d in docs:
                        meta = f"{d.title or ''}\n{d.description or ''}"
                        if not is_construction_topic(meta):
                            continue
                        d.country = detect_country(meta)
                        d.meta_score, hits = score(meta, d.country)
                        d.category = category(d.country, meta, hits)
                        new_total += int(db.add_document(d)[1])
                    db.save_search_state("oai", endpoint, nxt, 0, nxt is None)
                    if new_total >= limit:
                        return new_total
            except (requests.RequestException, RobotsDisallowed) as exc:
                db.log_error(None, "recherche", f"OAI {endpoint} : {exc}")
    return new_total


def do_download(db: Database, limit: int, min_score: int = 0, live: Live | None = None,
                retry_failed: bool = False) -> dict:
    """Télécharge les documents dont le lien officiel est en accès libre, par score décroissant."""
    client = PoliteClient()
    out = {"telecharge": 0, "doublon": 0, "echec": 0}
    statuses = "('en_attente', 'echec')" if retry_failed else "('en_attente')"
    todo = db.documents(f"download_status IN {statuses} AND download_url IS NOT NULL "
                        "AND COALESCE(meta_score, 0) >= ?", (min_score,),
                        order="COALESCE(meta_score, 0) DESC, id", limit=limit)
    for doc in todo:
        try:
            resp = client.get(doc["download_url"], stream=True)
            if resp.status_code != 200:
                raise InvalidPdf(f"HTTP {resp.status_code}")
            max_bytes = settings()["max_pdf_mb"] * 1024 * 1024
            content = b""
            for chunk in resp.iter_content(65536):
                content += chunk
                if len(content) > max_bytes:
                    raise InvalidPdf("fichier trop volumineux")
            status = store_pdf(db, doc["id"], content, doc["country"])
            out[status] += 1
        except RobotsDisallowed:
            db.update_document(doc["id"], download_status="indisponible",
                               error="téléchargement interdit aux robots par le site (robots.txt)")
            out["echec"] += 1
        except (InvalidPdf, requests.RequestException) as exc:
            db.update_document(doc["id"], download_status="echec", error=str(exc)[:300])
            db.log_error(doc["id"], "telechargement", str(exc))
            out["echec"] += 1
        if live:
            live.update(dashboard(db))
    return out


def do_extract(db: Database, all_docs: bool, live: Live | None = None) -> dict:
    where = "download_status = 'telecharge'"
    if not all_docs:
        where += " AND analysis_status != 'analyse'"
    out = {"analyses": 0, "erreurs": 0}
    for doc in db.documents(where):
        try:
            analyse(db, doc["id"])
            out["analyses"] += 1
        except Exception as exc:  # un document illisible ne bloque pas les autres
            db.update_document(doc["id"], analysis_status="erreur", error=str(exc)[:300])
            db.log_error(doc["id"], "extraction", f"{type(exc).__name__}: {exc}")
            out["erreurs"] += 1
        if live:
            live.update(dashboard(db))
    return out


def do_validate(db: Database) -> dict:
    merged = deduplication.merge_projects(db)
    res = validation.validate(db)
    res["projets_fusionnes"] = merged
    return res


def do_export(db: Database, model: str) -> dict:
    models = list(export.MODELS) if model == "all" else [model.upper()]
    res = {m: export.export_model(db, m) for m in models}
    if "ML01" in models:
        res["ML01_consolide"] = export.consolidate_ml01(db)
    return res


# --- commandes ---------------------------------------------------------------
def main(argv: list[str] | None = None) -> int:
    setup_logging()
    p = argparse.ArgumentParser(prog="main.py", description="IOLTY DATA COLLECTOR")
    p.add_argument("--db", default=str(DB_PATH), help="base SQLite")
    sub = p.add_subparsers(dest="cmd", required=True)

    s = sub.add_parser("login", help="connexion manuelle (Scribd)")
    s.add_argument("--source", choices=["scribd"], required=True)
    s = sub.add_parser("browse", help="ouvre Scribd pour une recherche et des téléchargements manuels")
    s.add_argument("--source", choices=["scribd"], required=True)
    s = sub.add_parser("check-session", help="vérifie la session Scribd enregistrée")
    s.add_argument("--source", choices=["scribd"], required=True)
    s = sub.add_parser("check-sources", help="vérifie l'accès aux sources configurées")
    s = sub.add_parser("import", help="importe des PDF présents sur le disque")
    s.add_argument("--dir", required=True)
    s.add_argument("--source", default="archive_locale")
    s.add_argument("--limit", type=int)
    s = sub.add_parser("search")
    s.add_argument("--country", default="Madagascar")
    s.add_argument("--limit", type=int, default=1000)
    s = sub.add_parser("download")
    s.add_argument("--limit", type=int, default=1000)
    s.add_argument("--min-score", type=int, default=0)
    s.add_argument("--retry-failed", action="store_true", help="réessaie les téléchargements en échec")
    s = sub.add_parser("extract")
    s.add_argument("--all", action="store_true", help="ré-analyse aussi les documents déjà analysés")
    sub.add_parser("validate")
    s = sub.add_parser("review", help="décision humaine sur un enregistrement")
    s.add_argument("record_id", type=int)
    s.add_argument("decision", choices=["verifie", "rejete"])
    s.add_argument("--note")
    s = sub.add_parser("export")
    g = s.add_mutually_exclusive_group(required=True)
    g.add_argument("--model", choices=[f"ML0{i}" for i in range(1, 7)])
    g.add_argument("--all", action="store_true")
    sub.add_parser("resume", help="reprend les étapes interrompues")
    s = sub.add_parser("stats")
    s.add_argument("--target", type=int)
    s = sub.add_parser("report")
    s.add_argument("--target", type=int)
    s = sub.add_parser("run", help="processus complet")
    s.add_argument("--country", default="Madagascar")
    s.add_argument("--limit", type=int, default=20)
    s.add_argument("--models", default="all")
    s.add_argument("--resume", action="store_true")
    s.add_argument("--min-score", type=int, default=0)

    a = p.parse_args(argv)
    max_target = settings()["max_target"]
    for attr in ("limit", "target"):
        if getattr(a, attr, None) and getattr(a, attr) > max_target:
            p.error(f"--{attr} est limité à {max_target} documents")

    if a.cmd in ("login", "browse"):
        wait = lambda: input("Quand vous avez terminé dans le navigateur, appuyez sur Entrée ici… ")  # noqa: E731
        if a.cmd == "login":
            ok = scribd.login(wait)
            console.print("[green]Session Scribd active[/]" if ok else
                          "[yellow]Aucune session détectée : relancez la connexion si nécessaire[/]")
        else:
            scribd.browse(wait)
            console.print(f"Fichiers téléchargés dans {scribd.INBOX}. Importez-les avec : "
                          f"python main.py import --source scribd --dir {scribd.INBOX}")
        return 0
    if a.cmd == "check-session":
        ok = scribd.check_session()
        console.print({None: "Aucun profil : lancez python main.py login --source scribd",
                       True: "Session Scribd active", False: "Session expirée : reconnectez-vous"}[ok])
        return 0 if ok else 1

    db = Database(a.db)
    run_id = db.start_run(a.cmd, vars(a))
    status = "termine"
    try:
        if a.cmd == "check-sources":
            client = PoliteClient()
            ua = sources()["universite_antananarivo"]["base_url"]
            ok, msg = university.check_access(client, ua)
            console.print(f"Université d'Antananarivo : {msg}")
            for name, info in sources().items():
                console.print(f"- {name} : {'active' if info.get('enabled') else 'désactivée'}"
                              + (f" — {info['note']}" if info.get("note") else ""))
        elif a.cmd == "import":
            res = import_folder(db, Path(a.dir), a.source, a.limit)
            console.print(res)
        elif a.cmd == "search":
            console.print(f"{do_search(db, a.country, a.limit)} nouveaux documents")
        elif a.cmd == "download":
            console.print(do_download(db, a.limit, a.min_score, retry_failed=a.retry_failed))
        elif a.cmd == "extract":
            console.print(do_extract(db, a.all))
        elif a.cmd == "validate":
            console.print(do_validate(db))
        elif a.cmd == "review":
            validation.review(db, a.record_id, a.decision, a.note)
            console.print(f"Enregistrement {a.record_id} : {a.decision}")
        elif a.cmd == "export":
            console.print(do_export(db, "all" if a.all else a.model))
        elif a.cmd == "stats":
            console.print(dashboard(db))
            t = Table(title="Objectifs (ce ne sont pas des résultats)")
            for c in ("categorie", "objectif", "atteint", "reste"):
                t.add_column(c)
            for o in reporting.objectives(db, a.target):
                t.add_row(*(str(o[k]) for k in ("categorie", "objectif", "atteint", "reste")))
            console.print(t)
        elif a.cmd == "report":
            for name, path in reporting.write_reports(db, a.target).items():
                console.print(f"{name} : {path}")
        elif a.cmd in ("run", "resume"):
            interrupted = [r for r in db.interrupted_runs() if r["id"] != run_id]
            if a.cmd == "resume":
                console.print(f"{len(interrupted)} exécution(s) interrompue(s) ; reprise des étapes "
                              "en attente (recherches non terminées, téléchargements, analyses).")
                country, limit, models, min_score = "Madagascar", settings()["max_target"], "all", 0
            else:
                country, limit, models, min_score = a.country, a.limit, a.models, a.min_score
            with Live(dashboard(db), console=console, refresh_per_second=2) as live:
                do_search(db, country, limit, live)
                do_download(db, limit, min_score, live)
                do_extract(db, False, live)
                do_validate(db)
                live.update(dashboard(db))
            console.print(do_export(db, models))
            reporting.write_reports(db)
            for r in interrupted:
                db.finish_run(r["id"], "repris")
    except KeyboardInterrupt:
        status = "interrompu"
        console.print("[yellow]Interrompu : relancez « python main.py resume »[/]")
    except Exception:
        status = "erreur"
        raise
    finally:
        if status != "interrompu":
            db.finish_run(run_id, status)
        db.close()
    return 0


if __name__ == "__main__":
    sys.exit(main())
