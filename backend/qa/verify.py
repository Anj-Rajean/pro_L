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
    "total_users": "SELECT count(*) FROM users",
    "mfa_enabled": "SELECT count(*) FROM user_mfa WHERE enabled_at IS NOT NULL",
    "active_sessions": "SELECT count(*) FROM user_sessions"
    " WHERE revoked_at IS NULL AND expires_at > now()",
    "pending_invitations": "SELECT count(*) FROM user_invitations"
    " WHERE accepted_at IS NULL AND revoked_at IS NULL AND expires_at > now()",
}
ROWS = {
    "CLIENT": {
        "/simulations": "SELECT id FROM simulations WHERE user_id = :u",
        "/demands": "SELECT id FROM construction_requests WHERE client_id = :u",
        "/quotes": "SELECT q.id FROM quotes q JOIN construction_requests r ON r.id = q.request_id"
        " WHERE r.client_id = :u AND q.status <> 'brouillon'",
        "/projects": "SELECT id FROM projects WHERE client_id = :u",
    },
    "ENGINEER": {
        "/demands": "SELECT id FROM construction_requests WHERE engineer_id = :u",
        "/quotes": "SELECT q.id FROM quotes q JOIN construction_requests r ON r.id = q.request_id"
        " WHERE r.engineer_id = :u",
        "/projects": "SELECT id FROM projects WHERE engineer_id = :u",
    },
}
PLANS = {
    "projets d'un client": "SELECT * FROM projects WHERE client_id ="
    " (SELECT client_id FROM projects LIMIT 1)",
    "tâches d'un projet": "SELECT * FROM tasks WHERE project_id = (SELECT id FROM projects LIMIT 1)",
    "dépendances d'un projet": "SELECT d.* FROM task_dependencies d JOIN tasks t ON t.id = d.task_id"
    " WHERE t.project_id = (SELECT id FROM projects LIMIT 1)",
    "matériaux d'un projet": "SELECT * FROM materials"
    " WHERE project_id = (SELECT id FROM projects LIMIT 1)",
    "historique d'une tâche": "SELECT * FROM progress_updates"
    " WHERE task_id = (SELECT task_id FROM progress_updates LIMIT 1) ORDER BY created_at",
    "lignes d'un devis": "SELECT * FROM quote_lines WHERE quote_id = (SELECT id FROM quotes LIMIT 1)",
    "journal d'audit, première page": "SELECT * FROM audit_logs ORDER BY created_at DESC LIMIT 20",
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
                "SELECT u.id, u.email, r.code FROM users u JOIN roles r ON r.id = u.role_id"
                " WHERE u.status = 'active' AND u.email LIKE '%qa%' ORDER BY r.code, u.email"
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
                " LEFT JOIN users u ON u.role_id = r.id GROUP BY 1",
            ),
            ("by_status", "SELECT status, count(*) FROM users GROUP BY 1"),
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
