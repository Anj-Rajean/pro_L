"""Tableaux de bord comparés à PostgreSQL et plans d'exécution, sur la base QA uniquement.

    QA_PASSWORD=… python -m qa.verify --base http://127.0.0.1:8010 --report ../docs/qa/reports

Les requêtes de contrôle sont écrites en SQL, sans réutiliser le code de l'application.
"""

from __future__ import annotations

import argparse
import sys
from pathlib import Path
from typing import Any

import httpx
from sqlalchemy import text

from app.core.config import get_settings
from app.db.session import get_sessionmaker
from qa.measure import API, headers

ADMIN = {
    "total_users": "SELECT count(*) FROM utilisateurs",
    "mfa_enabled": "SELECT count(*) FROM mfa_utilisateurs WHERE date_activation IS NOT NULL",
    "active_sessions": "SELECT count(*) FROM sessions_utilisateurs"
    " WHERE date_revocation IS NULL AND date_expiration > now()",
    "pending_invitations": "SELECT count(*) FROM invitations_utilisateurs"
    " WHERE date_acceptation IS NULL AND date_revocation IS NULL AND date_expiration > now()",
}
ROWS = {
    "CLIENT": {
        "/simulations": "SELECT id FROM simulations WHERE id_utilisateur = :u",
        "/demands": "SELECT id FROM demandes_construction WHERE id_client = :u",
        "/quotes": "SELECT q.id FROM devis q JOIN demandes_construction r ON r.id = q.id_demande"
        " WHERE r.id_client = :u AND q.statut <> 'brouillon'",
        "/projects": "SELECT id FROM projets WHERE id_client = :u",
    },
    "ENGINEER": {
        "/demands": "SELECT id FROM demandes_construction WHERE id_ingenieur = :u",
        "/quotes": "SELECT q.id FROM devis q JOIN demandes_construction r ON r.id = q.id_demande"
        " WHERE r.id_ingenieur = :u",
        "/projects": "SELECT id FROM projets WHERE id_ingenieur = :u",
    },
}
PLANS = {
    "projets d'un client": "SELECT * FROM projets WHERE id_client ="
    " (SELECT id_client FROM projets LIMIT 1)",
    "tâches d'un projet": "SELECT * FROM taches WHERE id_projet = (SELECT id FROM projets LIMIT 1)",
    "dépendances d'un projet": "SELECT d.* FROM dependances_taches d JOIN taches t ON t.id = d.id_tache"
    " WHERE t.id_projet = (SELECT id FROM projets LIMIT 1)",
    "matériaux d'un projet": "SELECT * FROM materiaux"
    " WHERE id_projet = (SELECT id FROM projets LIMIT 1)",
    "historique d'une tâche": "SELECT * FROM mises_a_jour_avancement"
    " WHERE id_tache = (SELECT id_tache FROM mises_a_jour_avancement LIMIT 1) ORDER BY date_creation",
    "lignes d'un devis": "SELECT * FROM lignes_devis WHERE id_devis = (SELECT id FROM devis LIMIT 1)",
    "journal d'audit, première page": "SELECT * FROM journaux_audit ORDER BY date_creation DESC LIMIT 20",
}


def ids(payload: Any) -> set[str]:
    return {row["id"] for row in (payload["items"] if isinstance(payload, dict) else payload)}


def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("--base", default="http://127.0.0.1:8010")
    parser.add_argument("--report", type=Path, required=True)
    args = parser.parse_args()
    if not get_settings().database_url.endswith("_qa"):
        print("Refusé : base QA exigée.", file=sys.stderr)
        return 2
    lines: list[str] = []
    checks = wrong = 0
    with httpx.Client(base_url=args.base, timeout=60) as http, get_sessionmaker()() as db:
        people = db.execute(
            text(
                "SELECT u.id, u.courriel AS email, r.code FROM utilisateurs u JOIN roles r ON r.id = u.id_role"
                " WHERE u.statut = 'active' AND u.courriel LIKE '%qa%' ORDER BY r.code, u.courriel"
            )
        ).all()
        db.commit()
        admin = next(p for p in people if p.code == "ADMIN")
        auth = headers(http, admin.email)
        stats = http.get(f"{API}/admin/users/statistics", headers=auth).json()
        for key, sql in ADMIN.items():
            expected = db.scalar(text(sql))
            checks += 1
            wrong += stats[key] != expected
            lines.append(f"admin {key} : API {stats[key]} ; PostgreSQL {expected}")
        for label, sql in (
            (
                "by_role",
                "SELECT r.code, count(u.id) FROM roles r"
                " LEFT JOIN utilisateurs u ON u.id_role = r.id GROUP BY 1",
            ),
            ("by_status", "SELECT statut, count(*) FROM utilisateurs GROUP BY 1"),
        ):
            expected_map = {k: n for k, n in db.execute(text(sql)).all() if n}
            actual = {c["key"]: c["count"] for c in stats[label] if c["count"]}
            checks += 1
            wrong += actual != expected_map
            lines.append(f"admin {label} : API {actual} ; PostgreSQL {expected_map}")
        db.commit()
        for person in people:
            if person.code not in ROWS:
                continue
            auth = headers(http, person.email)
            for path, sql in ROWS[person.code].items():
                response = http.get(f"{API}{path}", headers=auth, params={"page_size": 100})
                actual_ids = ids(response.json())
                expected_ids = {str(i) for i in db.scalars(text(sql), {"u": person.id})}
                checks += 1
                wrong += actual_ids != expected_ids
                verdict = "identique" if actual_ids == expected_ids else "DIFFÉRENT"
                lines.append(
                    f"{person.code} {path} : API {len(actual_ids)} ;"
                    f" PostgreSQL {len(expected_ids)} ; {verdict}"
                )
        lines.append(f"TOTAL : {checks} comparaisons, {wrong} écart(s)")
        (args.report / "tableaux-de-bord.txt").write_text("\n".join(lines) + "\n")
        plans: list[str] = []
        for name, sql in PLANS.items():
            plan = db.scalars(text(f"EXPLAIN (ANALYZE, BUFFERS) {sql}")).all()
            plans += [f"## {name}", *plan, ""]
        (args.report / "explain-analyze.txt").write_text("\n".join(plans))
    print(lines[-1])
    return 1 if wrong else 0


if __name__ == "__main__":
    sys.exit(main())
