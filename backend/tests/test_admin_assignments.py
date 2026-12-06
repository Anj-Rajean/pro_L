"""Un ingénieur qui a des affectations en cours ne peut être ni suspendu, ni désactivé, ni changer de rôle."""

from __future__ import annotations

from typing import Any

from fastapi.testclient import TestClient

from tests.factories import API, PASSWORD, auth_headers
from tests.test_workflow import DEMAND, actors, err, ok, to_feasible  # noqa: F401 (fixture)


def _role_id(client: TestClient, headers: dict[str, str], code: str) -> str:
    roles = ok(client.get(f"{API}/admin/roles", headers=headers))
    items = roles["items"] if isinstance(roles, dict) else roles
    return next(r["id"] for r in items if r["code"] == code)


def test_engineer_with_assigned_demand_cannot_be_suspended(client: TestClient, actors: Any) -> None:  # noqa: F811
    to_feasible(client, actors)
    eid = actors.engineer_account.user.id
    body = {"reason": "Départ de l'entreprise"}
    err(
        client.post(f"{API}/admin/users/{eid}/suspend", json=body, headers=actors.admin),
        409,
        "engineer_has_assignments",
    )
    err(
        client.post(f"{API}/admin/users/{eid}/deactivate", json=body, headers=actors.admin),
        409,
        "engineer_has_assignments",
    )


def test_engineer_with_assigned_demand_cannot_change_role(client: TestClient, actors: Any) -> None:  # noqa: F811
    to_feasible(client, actors)
    eid = actors.engineer_account.user.id
    body = {"role_id": _role_id(client, actors.admin, "CLIENT"), "password": PASSWORD}
    err(
        client.put(f"{API}/admin/users/{eid}/role", json=body, headers=actors.admin),
        409,
        "engineer_has_assignments",
    )


def test_engineer_without_assignment_can_be_suspended(client: TestClient, make_user: Any) -> None:
    engineer = make_user("ENGINEER", with_mfa=True)
    admin = auth_headers(client, make_user("ADMIN", with_mfa=True))
    response = client.post(
        f"{API}/admin/users/{engineer.user.id}/suspend",
        json={"reason": "Congé long"},
        headers=admin,
    )
    assert ok(response)["status"] == "suspended"


def test_conflict_names_the_assignments(client: TestClient, actors: Any) -> None:  # noqa: F811
    to_feasible(client, actors)
    response = client.post(
        f"{API}/admin/users/{actors.engineer_account.user.id}/suspend",
        json={"reason": "Départ"},
        headers=actors.admin,
    )
    assert "1 demande" in response.json()["error"]["message"]
