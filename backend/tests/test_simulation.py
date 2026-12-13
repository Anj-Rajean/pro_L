"""Simulation (RG02), référentiel d'estimation et modèle de prédiction — PostgreSQL réel."""

from __future__ import annotations

import random
from decimal import Decimal
from typing import Any

from fastapi.testclient import TestClient
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.audit.models import AuditLog
from app.estimation import engine
from app.estimation.defaults import REFERENCES
from app.estimation.models import Prediction, ReferenceProject
from app.estimation.service import to_characteristics
from tests.factories import API, auth_headers

SIM = {
    "surface": 120,
    "levels": 1,
    "rooms": 6,
    "construction_type": "maconnerie_briques",
    "roof_type": "tole",
    "finish_level": "standard",
    "region": "Analamanga",
}


def _estimate(client: TestClient, **overrides: Any) -> Any:
    return client.post(f"{API}/simulations/estimate", json={**SIM, **overrides})


class TestVisitorSimulation:
    def test_anonymous_estimate(self, client: TestClient) -> None:
        response = _estimate(client)
        assert response.status_code == 200, response.text
        body = response.json()
        assert body["method"] == "regles"
        assert body["cost"] == 120 * 900000
        assert body["cost_per_m2"] == 900000
        assert body["duration_months"] == 5.0
        assert body["resources"]["workers"] >= 2
        assert "non contractuelle" in body["disclaimer"]

    def test_nothing_is_stored(self, client: TestClient, db: Session) -> None:
        before = db.scalar(select(Prediction.id).limit(1))
        assert _estimate(client).status_code == 200
        assert db.scalar(select(Prediction.id).limit(1)) == before

    def test_warnings_returned(self, client: TestClient) -> None:
        body = _estimate(client, surface=30, rooms=12).json()
        assert any("6 m²" in w for w in body["warnings"])

    def test_input_validation(self, client: TestClient) -> None:
        cases = [
            {"surface": 5},
            {"surface": 5000},
            {"levels": 0},
            {"levels": 9},
            {"rooms": 0},
            {"construction_type": "paille"},
            {"roof_type": "chaume"},
            {"region": "Paris"},
            {"surface": "beaucoup"},
            {"inconnu": 1},
        ]
        for case in cases:
            response = _estimate(client, **case)
            assert response.status_code == 422, (case, response.text)
            assert response.json()["error"]["fields"], case

    def test_rate_limited(self, client: TestClient) -> None:
        for _ in range(60):
            assert _estimate(client).status_code == 200
        response = _estimate(client)
        assert response.status_code == 429
        assert response.headers["Retry-After"]


class TestClientSimulations:
    def test_save_list_get_delete(self, client: TestClient, make_user: Any) -> None:
        headers = auth_headers(client, make_user("CLIENT"))
        created = client.post(
            f"{API}/simulations", json={**SIM, "label": "  Maison  familiale "}, headers=headers
        )
        assert created.status_code == 201, created.text
        sim = created.json()
        assert sim["label"] == "Maison familiale"
        assert sim["estimate"]["cost"] == 120 * 900000
        listed = client.get(f"{API}/simulations", headers=headers).json()
        assert [s["id"] for s in listed] == [sim["id"]]
        assert client.get(f"{API}/simulations/{sim['id']}", headers=headers).status_code == 200
        assert client.delete(f"{API}/simulations/{sim['id']}", headers=headers).status_code == 204
        assert client.get(f"{API}/simulations/{sim['id']}", headers=headers).status_code == 404

    def test_no_idor_between_clients(self, client: TestClient, make_user: Any) -> None:
        owner = auth_headers(client, make_user("CLIENT"))
        sim = client.post(f"{API}/simulations", json=SIM, headers=owner).json()
        other = auth_headers(client, make_user("CLIENT"))
        assert client.get(f"{API}/simulations/{sim['id']}", headers=other).status_code == 404
        assert client.delete(f"{API}/simulations/{sim['id']}", headers=other).status_code == 404
        assert client.get(f"{API}/simulations", headers=other).json() == []

    def test_requires_authentication_and_permission(
        self, client: TestClient, make_user: Any
    ) -> None:
        assert client.post(f"{API}/simulations", json=SIM).status_code == 401
        admin = auth_headers(client, make_user("ADMIN", with_mfa=True))
        assert client.post(f"{API}/simulations", json=SIM, headers=admin).status_code == 403


def _reference_rows(n: int, noise: float = 0.03) -> list[dict[str, Any]]:
    """Données synthétiques : coût au m² dépendant du type et de la finition, bruit de ±3 %."""
    rng = random.Random(42)  # noqa: S311 — données de test reproductibles
    base = {
        "maconnerie_briques": 1_000_000,
        "beton_arme": 1_400_000,
        "bois": 650_000,
        "mixte": 1_150_000,
    }
    finish = {"economique": 0.85, "standard": 1.0, "haut_standing": 1.5}
    rows = []
    for i in range(n):
        ctype = list(base)[i % 4]
        level = ("economique", "standard", "haut_standing")[i % 3]
        surface = 60 + (i * 17) % 200
        m2 = base[ctype] * finish[level] * (1 + rng.uniform(-noise, noise))
        rows.append(
            {
                "surface": surface,
                "levels": 1 + i % 2,
                "rooms": max(2, surface // 20),
                "construction_type": ctype,
                "roof_type": ("tole", "tuiles")[i % 2],
                "finish_level": level,
                "cost": round(m2 * surface),
                "duration_months": round(3 + surface / 60, 1),
                "year": 2024,
            }
        )
    return rows


class TestEstimationAdministration:
    def test_references_read_and_update(
        self, client: TestClient, make_user: Any, db: Session
    ) -> None:
        headers = auth_headers(client, make_user("ADMIN", with_mfa=True))
        refs = client.get(f"{API}/admin/estimation/references", headers=headers).json()
        assert any(r["code"] == "cost_m2.beton_arme" for r in refs)
        response = client.put(
            f"{API}/admin/estimation/references",
            json={"items": [{"code": "cost_m2.maconnerie_briques", "value": 1000000}]},
            headers=headers,
        )
        assert response.status_code == 200, response.text
        assert _estimate(client).json()["cost"] == 120 * 1000000
        assert db.scalar(select(AuditLog).where(AuditLog.action == "estimation.references_updated"))

    def test_reference_bounds(self, client: TestClient, make_user: Any) -> None:
        headers = auth_headers(client, make_user("ADMIN", with_mfa=True))
        for item, code in [
            ({"code": "roof.tole", "value": 50}, "invalid_value"),
            ({"code": "level_surcharge", "value": 150}, "invalid_value"),
            ({"code": "inconnu", "value": 1}, "unknown_reference"),
        ]:
            response = client.put(
                f"{API}/admin/estimation/references", json={"items": [item]}, headers=headers
            )
            assert response.status_code == 400 and response.json()["error"]["code"] == code
        negative = client.put(
            f"{API}/admin/estimation/references",
            json={"items": [{"code": "roof.tole", "value": -1}]},
            headers=headers,
        )
        assert negative.status_code == 422

    def test_forbidden_to_engineer_and_client(self, client: TestClient, make_user: Any) -> None:
        for role, mfa in (("ENGINEER", True), ("CLIENT", False)):
            headers = auth_headers(client, make_user(role, with_mfa=mfa))
            assert (
                client.get(f"{API}/admin/estimation/references", headers=headers).status_code == 403
            )
            assert (
                client.post(
                    f"{API}/admin/estimation/models/train", json={}, headers=headers
                ).status_code
                == 403
            )

    def test_reference_projects_crud(self, client: TestClient, make_user: Any) -> None:
        headers = auth_headers(client, make_user("ADMIN", with_mfa=True))
        row = _reference_rows(1)[0]
        created = client.post(
            f"{API}/admin/estimation/reference-projects", json=row, headers=headers
        )
        assert created.status_code == 201, created.text
        rid = created.json()["id"]
        assert created.json()["source"] == "saisie"
        assert (
            len(client.get(f"{API}/admin/estimation/reference-projects", headers=headers).json())
            == 1
        )
        bad = client.post(
            f"{API}/admin/estimation/reference-projects",
            json={**row, "year": 1990},
            headers=headers,
        )
        assert bad.status_code == 422
        assert (
            client.delete(
                f"{API}/admin/estimation/reference-projects/{rid}", headers=headers
            ).status_code
            == 204
        )
        assert (
            client.delete(
                f"{API}/admin/estimation/reference-projects/{rid}", headers=headers
            ).status_code
            == 404
        )

    def test_csv_import_all_or_nothing(
        self, client: TestClient, make_user: Any, db: Session
    ) -> None:
        headers = auth_headers(client, make_user("ADMIN", with_mfa=True))
        header = "surface;levels;rooms;construction_type;roof_type;finish_level;cost;duration_months;year\n"
        good = "120,5;1;5;bois;tole;standard;90000000;4,5;2023\n"
        bad = "120;1;5;paille;tole;standard;90000000;4;2023\n"
        files = {"file": ("ref.csv", (header + good + bad).encode(), "text/csv")}
        result = client.post(
            f"{API}/admin/estimation/reference-projects/import", files=files, headers=headers
        )
        assert result.status_code == 200
        assert result.json()["imported"] == 0
        assert "Ligne 3" in result.json()["errors"][0]
        assert db.scalar(select(ReferenceProject.id).limit(1)) is None

        files = {"file": ("ref.csv", (header + good * 3).encode(), "text/csv")}
        result = client.post(
            f"{API}/admin/estimation/reference-projects/import", files=files, headers=headers
        )
        assert result.json() == {"imported": 3, "errors": []}
        stored = db.scalars(select(ReferenceProject)).all()
        assert {r.source for r in stored} == {"import"}
        assert stored[0].surface == Decimal("120.5")

        missing = {"file": ("ref.csv", b"surface;cost\n1;2\n", "text/csv")}
        response = client.post(
            f"{API}/admin/estimation/reference-projects/import", files=missing, headers=headers
        )
        assert (
            response.status_code == 400
            and "Colonnes manquantes" in response.json()["error"]["message"]
        )
        latin1 = {"file": ("ref.csv", "surface;é\n".encode("latin-1"), "text/csv")}
        response = client.post(
            f"{API}/admin/estimation/reference-projects/import", files=latin1, headers=headers
        )
        assert response.status_code == 400

    def test_training_lifecycle(self, client: TestClient, make_user: Any) -> None:
        headers = auth_headers(client, make_user("ADMIN", with_mfa=True))
        too_few = client.post(f"{API}/admin/estimation/models/train", json={}, headers=headers)
        assert too_few.status_code == 409 and too_few.json()["error"]["code"] == "not_enough_data"

        for row in _reference_rows(40):
            assert (
                client.post(
                    f"{API}/admin/estimation/reference-projects", json=row, headers=headers
                ).status_code
                == 201
            )
        trained = client.post(
            f"{API}/admin/estimation/models/train", json={"alpha": 0.1}, headers=headers
        )
        assert trained.status_code == 201, trained.text
        model = trained.json()
        metrics = model["metrics"]
        # Les données synthétiques suivent une loi que les règles par défaut ignorent :
        # le modèle doit faire mieux qu'elles en validation croisée, et il est activé.
        assert metrics["cost"]["mape"] < metrics["baseline_rules"]["cost"]["mape"]
        assert metrics["duration"]["mape"] <= metrics["baseline_rules"]["duration"]["mape"]
        assert metrics["better_than_rules"] is True and model["active"] is True

        estimate = _estimate(client, construction_type="beton_arme").json()
        assert estimate["method"] == "modele" and estimate["model_version"] == model["version"]
        # Coût au m² proche de la loi synthétique (béton armé standard : 1,4 M Ar/m²).
        assert abs(estimate["cost_per_m2"] - 1_400_000) / 1_400_000 < 0.15

        assert (
            client.post(f"{API}/admin/estimation/models/deactivate", headers=headers).status_code
            == 204
        )
        assert _estimate(client).json()["method"] == "regles"
        activated = client.post(
            f"{API}/admin/estimation/models/{model['id']}/activate", headers=headers
        )
        assert activated.json()["active"] is True
        assert len(client.get(f"{API}/admin/estimation/models", headers=headers).json()) == 1

    def test_worse_duration_prevents_auto_activation(
        self, client: TestClient, make_user: Any, db: Session
    ) -> None:
        headers = auth_headers(client, make_user("ADMIN", with_mfa=True))
        refs = {ref.code: ref.value for ref in REFERENCES}
        for row in _reference_rows(40):
            # Coût synthétique prévisible par ridge, durée des règles exacte par construction.
            sample = ReferenceProject(**row, source="saisie")
            sample.duration_months = engine.estimate_rules(
                to_characteristics(sample), refs
            ).duration_months
            db.add(sample)
        db.commit()
        response = client.post(
            f"{API}/admin/estimation/models/train", json={"alpha": 0.1}, headers=headers
        )
        assert response.status_code == 201, response.text
        model = response.json()
        metrics = model["metrics"]
        assert metrics["cost"]["mape"] < metrics["baseline_rules"]["cost"]["mape"]
        assert metrics["duration"]["mape"] > metrics["baseline_rules"]["duration"]["mape"]
        assert not metrics["better_than_rules"] and not model["active"]
        assert _estimate(client).json()["method"] == "regles"
