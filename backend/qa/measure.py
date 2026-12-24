"""Requêtes SQL par page, concurrence réelle et charge, sur la pile QA uniquement.

    python -m qa.measure --base http://127.0.0.1:8010 --report ../docs/qa/reports/mesures.json

Exige une base « _qa » remplie par qa.seed, QA_PASSWORD et une API lancée sur cette même base.
"""

from __future__ import annotations

import argparse
import json
import os
import statistics
import sys
import threading
import time
from collections import Counter
from concurrent.futures import ThreadPoolExecutor
from datetime import timedelta
from pathlib import Path
from typing import Any

import httpx
from fastapi.testclient import TestClient
from sqlalchemy import event, select, text

from app.core import clock
from app.core.config import get_settings
from app.core.security import decrypt_secret
from app.db.session import get_engine, get_sessionmaker
from app.main import app
from app.mfa import totp
from app.mfa.models import UserMfa
from app.users.models import User

API = "/api/v1"


def headers(http: httpx.Client, email: str) -> dict[str, str]:
    with get_sessionmaker()() as db:
        user = db.scalar(select(User).where(User.email == email))
        assert user
        record = db.get(UserMfa, user.id)
        secret = None
        if record and record.secret_encrypted:
            secret = decrypt_secret(record.secret_encrypted, b"iolty-mfa:" + user.id.bytes)
            record.last_used_step = None  # plusieurs connexions par pas de 30 s, en QA seulement
            db.commit()
    body = http.post(
        f"{API}/auth/login", json={"email": email, "password": os.environ["QA_PASSWORD"]}
    ).json()
    if body["status"] == "mfa_required":
        code = totp.code_at(secret, clock.utcnow()) if secret else ""
        body = http.post(
            f"{API}/auth/mfa/verify",
            json={"challenge_token": body["challenge_token"], "code": code},
        ).json()
    return {"Authorization": f"Bearer {body['access_token']}"}


def sql_counts(paths: list[str]) -> dict[str, Any]:
    http = TestClient(app)
    auth = headers(http, "qa.admin00@exemple.mg")
    counter = Counter[str]()
    event.listen(get_engine(), "before_cursor_execute", lambda *_: counter.update(["n"]))
    out = {}
    for path in paths:
        counter.clear()
        begin = time.perf_counter()
        r = http.get(API + path, headers=auth)
        out[
            path.split("?")[0].replace(path.split("/")[2], "{id}")
            if path.count("/") > 1 and "admin" not in path
            else path
        ] = {
            "code": r.status_code,
            "requetes_sql": counter["n"],
            "ms": round((time.perf_counter() - begin) * 1000, 1),
            "ko": round(len(r.content) / 1024, 1),
        }
    return out


def together(calls: list[Any]) -> list[int]:
    barrier = threading.Barrier(len(calls))

    def run(call: Any) -> int:
        barrier.wait()
        return int(call().status_code)

    with ThreadPoolExecutor(len(calls)) as pool:
        return list(pool.map(run, calls))


def concurrency(base: str) -> dict[str, Any]:
    """Chaque scénario lance 8 requêtes simultanées puis vérifie PostgreSQL."""
    http = httpx.Client(base_url=base, timeout=30)
    client, admin = (headers(http, f"qa.{n}@exemple.mg") for n in ("client29", "admin01"))
    eng = headers(http, "qa.engineer09@exemple.mg")
    db = get_sessionmaker()()
    eng_id = str(db.scalar(select(User.id).where(User.email == "qa.engineer09@exemple.mg")))

    def post(path: str, who: dict[str, str], body: Any = None, method: str = "POST") -> Any:
        return httpx.request(method, base + API + path, headers=who, json=body, timeout=30)

    def demand() -> str:
        body = {
            "title": "Concurrence QA",
            "description": "Demande créée par la mesure de concurrence.",
            "address": "Lot QA",
            "city": "Antananarivo",
            "surface": 100,
            "levels": 1,
            "rooms": 4,
            "construction_type": "maconnerie_briques",
            "roof_type": "tole",
            "finish_level": "standard",
        }
        r = post("/demands", client, body)
        assert r.status_code == 201, r.text
        did = r.json()["id"]
        assert (
            post(
                f"/admin/matching/engineers/{eng_id}/verification",
                admin,
                {"status": "verified"},
                method="PUT",
            ).status_code
            == 204
        )
        proposal = post(f"/demands/{did}/invitations", client, {"engineer_id": eng_id})
        assert proposal.status_code == 200, proposal.text
        assert (
            post(
                f"/matching/invitations/{proposal.json()['id']}/respond",
                eng,
                {"decision": "accept"},
            ).status_code
            == 200
        )
        return str(did)

    out: dict[str, Any] = {}
    first, second = demand(), demand()
    at = (clock.utcnow() + timedelta(days=200)).isoformat()
    out["deux visites au même moment"] = sorted(
        together(
            [
                lambda d=d: post(f"/demands/{d}/visit", eng, {"planned_at": at}, "PUT")
                for d in (first, second)
            ]
        )
    )
    study = {"visit_date": clock.today().isoformat(), "soil_type": "Argile", "observations": "RAS"}
    post(f"/demands/{first}/study", eng, study, "PUT")
    post(f"/demands/{first}/study/validate", eng, {"feasible": True})
    out["8 créations de devis"] = Counter(
        together([lambda: post(f"/demands/{first}/quotes", eng, {}) for _ in range(8)])
    )
    q = post(f"/demands/{first}/quotes", eng, {})
    quotes = httpx.get(f"{base}{API}/demands/{first}", headers=eng).json()["quotes"]
    assert len(quotes) == 1 and q.status_code == 409
    qid = quotes[0]["id"]
    lines = [{"designation": "Mur", "unit": "m²", "quantity": 10, "unit_price": 1000}]
    valid = (clock.today() + timedelta(days=10)).isoformat()
    post(f"/quotes/{qid}", eng, {"valid_until": valid, "lines": lines}, "PUT")
    post(f"/quotes/{qid}/send", eng)
    out["8 acceptations du même devis"] = Counter(
        together(
            [
                lambda: post(f"/quotes/{qid}/respond", client, {"decision": "accepter"})
                for _ in range(8)
            ]
        )
    )
    pid = db.scalar(text("SELECT id FROM projets WHERE id_demande = :r"), {"r": first})
    out["projets créés"] = db.scalar(
        text("SELECT count(*) FROM projets WHERE id_demande = :r"), {"r": first}
    )
    post(f"/projects/{pid}", eng, {"name": "QA", "start_date": clock.today().isoformat()}, "PUT")
    stage = post(f"/projects/{pid}/stages", eng, {"name": "S"}).json()["stages"][0]["id"]
    for name in "AB":
        view = post(f"/projects/{pid}/tasks", eng, {"stage_id": stage, "name": name}).json()
    a, b = (t["id"] for t in view["tasks"])
    out["A attend B et B attend A"] = sorted(
        together(
            [
                lambda: post(f"/tasks/{a}/dependencies", eng, {"depends_on": [b]}, "PUT"),
                lambda: post(f"/tasks/{b}/dependencies", eng, {"depends_on": [a]}, "PUT"),
            ]
        )
    )
    for t in (a, b):
        post(f"/tasks/{t}/dependencies", eng, {"depends_on": []}, "PUT")
    post(f"/projects/{pid}/transition", eng, {"action": "demarrer"})
    out["8 saisies d'avancement"] = Counter(
        together(
            [
                lambda p=p: post(f"/tasks/{a}/progress", eng, {"progress": p})
                for p in range(10, 90, 10)
            ]
        )
    )
    rows = db.execute(
        text(
            "SELECT avancement_precedent, avancement FROM mises_a_jour_avancement WHERE id_tache = :t"
        ),
        {"t": a},
    ).all()
    # Chaque valeur enregistrée sert de départ à une seule autre : sinon une saisie est périmée.
    out["saisies périmées dans l'historique"] = len(rows) - len({r[0] for r in rows})
    db.close()
    return out


def load(base: str, users: list[int], seconds: float) -> list[dict[str, Any]]:
    http = httpx.Client(base_url=base, timeout=60)
    tokens = [headers(http, f"qa.{n}@exemple.mg") for n in ("client00", "engineer00", "admin00")]
    projects = httpx.get(f"{base}{API}/projects", headers=tokens[1]).json()
    paths = ["/projects", f"/projects/{projects[0]['id']}", "/demands", "/quotes", "/users/me"]
    results = []
    for count in users:
        stop = time.perf_counter() + seconds
        times: list[float] = []
        codes = Counter[str]()

        def worker(
            index: int, stop: float = stop, times: list[float] = times, codes: Counter[str] = codes
        ) -> None:
            who = tokens[1] if index % 2 else tokens[2]
            with httpx.Client(base_url=base, timeout=60) as session:
                turn = index
                while time.perf_counter() < stop:
                    begin = time.perf_counter()
                    try:
                        codes[str(session.get(API + paths[turn % 5], headers=who).status_code)] += 1
                    except httpx.HTTPError as exc:
                        codes[type(exc).__name__] += 1
                    times.append((time.perf_counter() - begin) * 1000)
                    turn += 1
                    time.sleep(0.5)  # temps de lecture

        threads = [threading.Thread(target=worker, args=(i,)) for i in range(count)]
        for t in threads:
            t.start()
        for t in threads:
            t.join()
        cuts = statistics.quantiles(times, n=100)
        results.append(
            {
                "utilisateurs": count,
                "requetes": len(times),
                "par_seconde": round(len(times) / seconds, 1),
                "p50_ms": round(cuts[49]),
                "p95_ms": round(cuts[94]),
                "p99_ms": round(cuts[98]),
                "codes": dict(codes),
            }
        )
        print(results[-1], flush=True)
    return results


def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("--base", default="http://127.0.0.1:8010")
    parser.add_argument("--report", type=Path)
    parser.add_argument("--users", type=int, nargs="*", default=[10, 25, 50, 100])
    parser.add_argument("--seconds", type=float, default=15)
    parser.add_argument("--only", choices=["sql", "concurrence", "charge"])
    args = parser.parse_args()
    if not get_settings().database_url.endswith("_qa"):
        print("Refusé : base QA exigée.", file=sys.stderr)
        return 2
    with get_sessionmaker()() as db:
        pid = db.scalar(text("SELECT id FROM projets ORDER BY numero LIMIT 1"))
        did = db.scalar(text("SELECT id FROM demandes_construction ORDER BY numero LIMIT 1"))
    report: dict[str, Any] = {}
    if args.only in (None, "sql"):
        report["sql"] = sql_counts(
            [
                "/projects",
                f"/projects/{pid}",
                "/demands",
                f"/demands/{did}",
                "/quotes",
                "/admin/users",
                "/admin/users/statistics",
                "/admin/audit-logs",
            ]
        )
    if args.only in (None, "concurrence"):
        report["concurrence"] = concurrency(args.base)
    if args.only in (None, "charge"):
        report["charge"] = load(args.base, args.users, args.seconds)
    output = json.dumps(report, ensure_ascii=False, indent=2)
    print(output)
    if args.report:
        args.report.write_text(output + "\n")
    return 0


if __name__ == "__main__":
    sys.exit(main())
