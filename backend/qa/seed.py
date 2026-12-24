"""Jeu de données QA déterministe et 180 jours de chantier simulés, à travers la vraie API.

    DATABASE_URL=…/iolty_qa EMAIL_BACKEND=memory RATE_LIMIT_ENABLED=false \\
        python -m qa.seed --report ../docs/qa/reports/seed.json

Données entièrement SYNTHÉTIQUES, jamais utilisées pour entraîner un modèle. Le script refuse
toute base dont le nom ne finit pas par « _qa » et toute base contenant déjà ces comptes.
"""

from __future__ import annotations

import argparse
import io
import json
import os
import random
import secrets
import sys
import time
from datetime import datetime, timedelta
from pathlib import Path
from typing import Any

import jwt.api_jwt
from fastapi.testclient import TestClient
from PIL import Image
from sqlalchemy import text

from app.ai.schemas import V2DetailsIn
from app.ai.v2_catalog import DEFAULTS
from app.construction import visits
from app.core import clock
from app.core.config import get_settings
from app.core.security import hash_password
from app.db.session import get_sessionmaker
from app.main import app
from app.mfa import service as mfa
from app.mfa import totp
from app.mfa.models import UserMfa
from app.seed import seed as seed_reference
from app.users import repository as users

API = "/api/v1"
DAYS = 180
rng = random.Random(2027)
FIRST = [
    "Voahangy",
    "Hery",
    "Faly",
    "Tiana",
    "Rado",
    "Lalaina",
    "Mamy",
    "Noro",
    "Solofo",
    "Hanta",
    "Tojo",
    "Vola",
    "Zo",
    "Miora",
    "Ando",
]
LAST = [
    "Rakoto",
    "Randria",
    "Rasoa",
    "Andrianina",
    "Rabe",
    "Razafy",
    "Ravelo",
    "Ramanana",
    "Rajaona",
    "Rakotomalala",
]
CITIES = [
    ("Antananarivo", "Analamanga"),
    ("Antsirabe", "Vakinankaratra"),
    ("Fianarantsoa", "Haute Matsiatra"),
    ("Toamasina", "Atsinanana"),
    ("Mahajanga", "Boeny"),
]
STAGES = ["Terrassement", "Fondations", "Gros œuvre", "Couverture", "Second œuvre", "Finitions"]


class TestClock(datetime):
    """PyJWT lit l'horloge système : il suit ici l'horloge contrôlée."""

    @classmethod
    def now(cls, tz: Any = None) -> datetime:
        return clock.utcnow()


class Actor:
    def __init__(self, http: TestClient, role: str, index: int, password: str) -> None:
        self.http, self.password, self.secret = http, password, None
        self.email = f"qa.{role.lower()}{index:02d}@exemple.mg"
        self._token, self._at = "", None
        with get_sessionmaker()() as db:
            user = users.create_user(
                db,
                email=self.email,
                password_hash=hash_password(password),
                first_name=FIRST[index % len(FIRST)],
                last_name=LAST[index % len(LAST)],
                role=users.role_by_code(db, role),
                status="active",
            )
            user.email_verified_at = user.terms_accepted_at = clock.utcnow()
            db.flush()
            if role != "CLIENT":
                setup = mfa.start_setup(db, user)
                mfa.confirm_setup(db, user, totp.code_at(setup.secret, clock.utcnow()))
                self.secret = setup.secret
                record = db.get(UserMfa, user.id)
                assert record
                record.last_used_step = None
            self.id = str(user.id)
            db.commit()

    def _login(self) -> None:
        body = self.http.post(
            f"{API}/auth/login", json={"email": self.email, "password": self.password}
        ).json()
        if body["status"] == "mfa_required":
            body = self.http.post(
                f"{API}/auth/mfa/verify",
                json={
                    "challenge_token": body["challenge_token"],
                    "code": totp.code_at(self.secret, clock.utcnow()),
                },
            ).json()
        self._token, self._at = body["access_token"], clock.utcnow()

    def call(self, method: str, path: str, body: Any = None, **kwargs: Any) -> Any:
        if self._at is None or clock.utcnow() - self._at > timedelta(minutes=10):
            self._login()
        headers = {"Authorization": f"Bearer {self._token}"}
        r = self.http.request(method, API + path, json=body, headers=headers, **kwargs)
        if r.status_code >= 400:
            raise RuntimeError(f"{method} {path} → {r.status_code} {r.text[:300]}")
        return r.json() if r.content else None


def characteristics() -> dict[str, Any]:
    _, region = rng.choice(CITIES)
    levels = rng.choice([1, 1, 1, 2, 2, 3])
    return {
        "surface": rng.randrange(45, 280),
        "levels": levels,
        "rooms": rng.randrange(3, 12),
        "construction_type": rng.choice(["maconnerie_briques", "beton_arme", "bois", "mixte"]),
        "roof_type": "tole",
        "finish_level": rng.choice(["economique", "standard", "haut_standing"]),
        "region": region,
    }


def photo() -> bytes:
    out = io.BytesIO()
    color = tuple(rng.randrange(256) for _ in range(3))
    Image.new("RGB", (320, 240), color).save(out, "JPEG")
    return out.getvalue()


def lines(count: int) -> list[dict[str, Any]]:
    return [
        {
            "designation": f"Prestation {i + 1}",
            "unit": "m²",
            "quantity": f"{rng.randrange(1, 400_000) / 1000:.3f}",
            "unit_price": f"{rng.randrange(100_000, 9_000_000) / 100:.2f}",
        }
        for i in range(count)
    ]


def quote(
    eng: Actor, client: Actor, did: str, versions: int, accept: bool, size: int
) -> str | None:
    for version in range(1, versions + 1):
        q = eng.call("POST", f"/demands/{did}/quotes", {"copy_previous": version > 1})
        valid = (clock.today() + timedelta(days=30)).isoformat()
        eng.call("PUT", f"/quotes/{q['id']}", {"valid_until": valid, "lines": lines(size)})
        eng.call("POST", f"/quotes/{q['id']}/send")
        last = version == versions
        decision = ("accepter" if accept else "refuser") if last else "reviser"
        body = {"decision": decision, "comment": "Merci de revoir les quantités."}
        answered = client.call("POST", f"/quotes/{q['id']}/respond", body)
    return answered["project_id"]


def plan(eng: Actor, pid: str) -> list[str]:
    """6 étapes, 30 tâches, 40 dépendances, 75 matériaux par projet."""
    start = clock.today().isoformat()
    view = eng.call("PUT", f"/projects/{pid}", {"name": "Maison QA", "start_date": start})
    tasks: list[str] = []
    for stage_row in view["stages"]:
        stage_name, stage = stage_row["name"], stage_row["id"]
        for i in range(5):
            name = f"{stage_name} {i + 1}"
            body = {"stage_id": stage, "name": name, "duration_days": rng.choice([1, 2, 3.5, 5])}
            view = eng.call("POST", f"/projects/{pid}/tasks", body)
            tasks.append(next(t["id"] for t in view["tasks"] if t["name"] == name))
    for i, task in enumerate(tasks[1:], start=1):
        deps = [tasks[i - 1]] + ([tasks[i - 3]] if 3 <= i < 14 else [])
        eng.call("PUT", f"/tasks/{task}/dependencies", {"depends_on": deps})
    for i in range(75):
        eng.call(
            "POST",
            f"/projects/{pid}/materials",
            {
                "task_id": tasks[i % 30],
                "name": f"Matériau {i % 50 + 1}",
                "unit": "u",
                "planned_quantity": rng.randrange(1, 500),
                "unit_price": rng.randrange(200, 60_000),
            },
        )
    eng.call("POST", f"/projects/{pid}/transition", {"action": "demarrer"})
    return tasks


def entries(tasks: list[str], finished: bool) -> list[tuple[str, int]]:
    """150 saisies par projet : 30 tâches × 5 paliers, ou 25 tâches × 6 (chantier en cours)."""
    if finished:
        return [(t, p) for t in tasks for p in (20, 40, 60, 80, 100)]
    return [(t, p) for t in tasks[:25] for p in (15, 30, 50, 70, 90, 100)]


CHECKS = {
    "total de devis ≠ somme des lignes": "SELECT count(*) FROM devis q WHERE q.total <> "
    "(SELECT coalesce(sum(montant), 0) FROM lignes_devis l WHERE l.id_devis = q.id)",
    "budget de projet ≠ devis accepté": "SELECT count(*) FROM projets p JOIN devis q "
    "ON q.id = p.id_devis WHERE p.budget <> q.total OR q.statut <> 'accepte'",
    "plusieurs devis acceptés par demande": "SELECT count(*) FROM (SELECT id_demande FROM devis "
    "WHERE statut = 'accepte' GROUP BY 1 HAVING count(*) > 1) x",
    "dernière saisie ≠ avancement de la tâche": "SELECT count(*) FROM taches t JOIN LATERAL "
    "(SELECT avancement FROM mises_a_jour_avancement u WHERE u.id_tache = t.id "
    "ORDER BY date_creation DESC LIMIT 1) u ON true WHERE u.avancement <> t.avancement",
    "historique discontinu": "SELECT count(*) FROM (SELECT avancement_precedent, lag(avancement, 1, 0) "
    "OVER (PARTITION BY id_tache ORDER BY date_creation) AS before FROM mises_a_jour_avancement) x "
    "WHERE avancement_precedent <> before",
    "avancement du projet ≠ moyenne des tâches": "SELECT count(*) FROM projets p WHERE "
    "abs(p.avancement - (SELECT coalesce(sum(avancement*duree_reference_jours)/nullif(sum(duree_reference_jours),0), 0) FROM taches t "
    "WHERE t.id_projet = p.id AND t.type_travaux='work' AND t.motif_archivage IS NULL AND NOT EXISTS (SELECT 1 FROM taches c WHERE c.id_parent=t.id))) > 0.01",
    "dépendance entre deux projets": "SELECT count(*) FROM dependances_taches d JOIN taches a "
    "ON a.id = d.id_tache JOIN taches b ON b.id = d.id_tache_precedente WHERE a.id_projet <> b.id_projet",
    "projet achevé avec une tâche inachevée": "SELECT count(*) FROM projets p JOIN taches t "
    "ON t.id_projet = p.id WHERE p.statut IN ('termine', 'receptionne', 'cloture') "
    "AND t.type_travaux='work' AND t.motif_archivage IS NULL AND t.avancement < 100",
}
TABLES = [
    "utilisateurs",
    "simulations",
    "demandes_construction",
    "etudes_techniques",
    "devis",
    "lignes_devis",
    "projets",
    "etapes_projet",
    "taches",
    "dependances_taches",
    "materiaux",
    "mises_a_jour_avancement",
    "photos_taches",
    "journaux_audit",
]


def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("--report", type=Path)
    args = parser.parse_args()
    name = get_settings().database_url.rsplit("/", 1)[-1]
    if not name.endswith("_qa") or get_settings().is_production:
        print(f"Refusé : « {name} » n'est pas une base QA.", file=sys.stderr)
        return 2
    if get_settings().email_backend != "memory":
        print("Refusé : EMAIL_BACKEND=memory est exigé.", file=sys.stderr)
        return 2
    begin = time.perf_counter()
    jwt.api_jwt.datetime = TestClock  # type: ignore[misc]
    clock.shift(timedelta(days=-DAYS - 10))
    with get_sessionmaker()() as db:
        seed_reference(db)
        db.commit()
    # Mot de passe aléatoire, jamais écrit dans le dépôt ; fourni par QA_PASSWORD si besoin.
    password = os.environ.get("QA_PASSWORD") or f"{secrets.token_urlsafe(16)}-Aa7"
    http = TestClient(app)
    admins = [Actor(http, "ADMIN", i, password) for i in range(3)]
    engineers = [Actor(http, "ENGINEER", i, password) for i in range(10)]
    clients = [Actor(http, "CLIENT", i, password) for i in range(30)]
    for i in range(150):
        clients[i % 30].call(
            "POST",
            "/simulations",
            {
                **characteristics(),
                "ai_parameters": {
                    "details": {k: DEFAULTS[k] for k in V2DetailsIn.model_fields},
                    "materiau_mur_principal": "brique_cuite",
                },
            },
        )

    works: list[dict[str, Any]] = []
    for i in range(60):
        client, eng = clients[i % 30], engineers[i % 10]
        city, _ = rng.choice(CITIES)
        demand = client.call(
            "POST",
            "/demands",
            {
                **characteristics(),
                "title": f"Maison QA {i + 1}",
                "description": "Maison individuelle, données synthétiques de test.",
                "address": f"Lot QA {i + 1}",
                "city": city,
            },
        )
        did = demand["id"]
        if i >= 50:
            continue  # 10 demandes attendent une affectation
        admins[i % 3].call(
            "PUT", f"/admin/matching/engineers/{eng.id}/verification", {"status": "verified"}
        )
        eng.call("PUT", "/matching/profile", {"capacity": 100, "intervention_region": None})
        proposal = client.call("POST", f"/demands/{did}/invitations", {"engineer_id": eng.id})
        eng.call("POST", f"/matching/invitations/{proposal['id']}/respond", {"decision": "accept"})
        if i < 45:
            day = clock.today() + timedelta(days=1)
            while not visits.slots(day):
                day += timedelta(days=1)
            at = visits.slots(day)[0]
            eng.call("PUT", f"/demands/{did}/visit", {"planned_at": at.isoformat()})
        if i < 40:
            clock.shift(at + visits.LENGTH - clock.utcnow())
            study = {
                "soil_type": rng.choice(["Latérite", "Argile", "Sable"]),
                "observations": "Terrain accessible.",
            }
            eng.call("PUT", f"/demands/{did}/study", study)
            eng.call("POST", f"/demands/{did}/study/validate", {"feasible": i < 35})
        if i < 35:  # 80 versions au total
            versions = 3 if i < 20 else 2 if i < 25 else 1
            size = 60 if i == 0 else 8
            pid = quote(eng, client, did, versions, i < 20, size)
            if pid:
                tasks = plan(eng, pid)
                todo = entries(tasks, i < 12)
                works.append({"pid": pid, "eng": eng, "client": client, "todo": todo, "i": i})

    done = photos = 0
    for day in range(1, DAYS + 1):
        clock.shift(timedelta(days=1))
        for work in works:
            target = len(work["todo"]) * day // DAYS
            for task, progress in work["todo"][len(work["todo"]) * (day - 1) // DAYS : target]:
                body = {
                    "progress": progress,
                    "validated": progress == 100,
                    "observation": f"Jour {day}",
                }
                work["eng"].call("POST", f"/tasks/{task}/progress", body)
                done += 1
                if done % 10 == 0:
                    files = {"file": ("chantier.jpg", photo(), "image/jpeg")}
                    work["eng"].call("POST", f"/tasks/{task}/photos", files=files)
                    photos += 1
        if day % 30 == 0:
            print(f"jour {day} : {done} saisies, {photos} photos", flush=True)
    for work in works[:12]:
        path = f"/projects/{work['pid']}"
        work["eng"].call("POST", f"{path}/transition", {"action": "terminer"})
        if work["i"] < 10:
            eng, customer = work["eng"], work["client"]
            commands = [
                (
                    eng,
                    {
                        "action": "prepare",
                        "controls": "Contrôles QA",
                        "balance_checked": True,
                        "document": "Notice",
                    },
                ),
                (
                    eng,
                    {
                        "action": "propose",
                        "at": (clock.utcnow() + timedelta(minutes=5)).isoformat(),
                        "place": "Maison",
                        "minutes": 30,
                    },
                ),
                (customer, {"action": "confirm"}),
                (
                    eng,
                    {
                        "action": "deliver",
                        "place": "Maison",
                        "recipient": "Client",
                        "keys": 2,
                        "visited": True,
                        "documents": True,
                        "equipment": "Aucun",
                        "note": "En avance",
                    },
                ),
                (customer, {"action": "acknowledge"}),
            ]
            for revision, (actor, command) in enumerate(commands):
                if command["action"] == "deliver":
                    command["at"] = clock.utcnow().isoformat()
                actor.call("POST", f"{path}/handover", {"revision": revision, **command})
            if work["i"] < 8:
                customer.call("POST", f"{path}/reception", {"accepted": True, "version": 1})

    with get_sessionmaker()() as db:
        report = {
            "base": name,
            "duree_s": round(time.perf_counter() - begin, 1),
            "jours_simules": DAYS,
            "lignes": {t: db.scalar(text(f"SELECT count(*) FROM {t}")) for t in TABLES},
            "anomalies": {label: db.scalar(text(sql)) for label, sql in CHECKS.items()},
        }
    output = json.dumps(report, ensure_ascii=False, indent=2)
    print(output)
    if args.report:
        args.report.write_text(output + "\n")
    return 1 if any(report["anomalies"].values()) else 0


if __name__ == "__main__":
    sys.exit(main())
