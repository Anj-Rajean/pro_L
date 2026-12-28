"""Prévision par étape : rapprochement des noms, lecture seule et refus hors domaine."""

from __future__ import annotations

from uuid import UUID

import pytest
from fastapi.testclient import TestClient

from app.ai import relational
from app.construction.models import ConstructionRequest
from app.projects.models import Project
from app.projects.service import DEFAULT_STAGES
from app.projects.stage_forecast import match_stages
from tests.factories import API
from tests.test_workflow import Actors, accepted_project, ok
from tests.test_workflow import actors as workflow_actors

actors = workflow_actors
needs_model = pytest.mark.skipif(not relational.available(), reason="modèle relationnel absent")


def test_etapes_par_defaut_rapprochees() -> None:
    names = list(DEFAULT_STAGES)
    found = {names[i] for i in match_stages(names).values()}
    # La réception n'existe pas dans le modèle : elle n'est jamais rapprochée d'une autre étape.
    assert found == set(names) - {"Réception et clôture"}
    assert "E14" not in match_stages(names)


def test_etape_dediee_prioritaire_sur_l_etape_generale() -> None:
    names = ["Gros œuvre", "Charpente et couverture", "Second œuvre", "Électricité"]
    matched = match_stages(names)
    assert (matched["E06"], matched["E07"]) == (0, 1)
    assert (matched["E09"], matched["E10"]) == (3, 2)


@needs_model
def test_prevision_sans_modifier_le_planning(client: TestClient, actors: Actors) -> None:
    project = accepted_project(client, actors)
    path = f"{API}/projects/{project['id']}"
    before = ok(client.get(path, headers=actors.engineer))
    out = ok(client.get(path + "/stage-forecast", headers=actors.engineer))
    stages = {s["name"]: s for s in out["stages"]}
    assert stages["Études et conception"]["days"] > 0
    assert stages["Fondations"]["materials_cost_mga"] > 0
    assert stages["Réception et clôture"]["days"] is None
    assert out["assumptions"][0].startswith("Matériau des murs")
    assert out["total_mga"] > 0 and out["assumptions"] and out["unmatched"]
    assert ok(client.get(path, headers=actors.engineer)) == before
    assert client.get(path + "/stage-forecast", headers=actors.client).status_code == 403


@needs_model
@pytest.mark.parametrize(("field", "value"), [("surface", 900), ("levels", 5), ("region", None)])
def test_hors_domaine(client: TestClient, actors: Actors, field: str, value: object) -> None:
    project = accepted_project(client, actors)
    row = actors.db.get_one(Project, UUID(project["id"]))
    setattr(actors.db.get_one(ConstructionRequest, row.request_id), field, value)
    actors.db.commit()
    response = client.get(f"{API}/projects/{project['id']}/stage-forecast", headers=actors.engineer)
    assert response.status_code == 400
    assert response.json()["error"]["code"] == "out_of_domain"
    assert response.json()["error"]["fields"][0]["field"] == field
