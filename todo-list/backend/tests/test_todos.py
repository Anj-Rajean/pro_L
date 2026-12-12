import json

import pytest
from fastapi.testclient import TestClient

from app.db.file import TodoFile
from app.main import app
from app.todos.router import get_db

URL = "/api/v1/todos"


@pytest.fixture
def client(tmp_path):
    # Aucun test ne modifie data/todos.json.
    db = TodoFile(tmp_path / "test.json")
    app.dependency_overrides[get_db] = lambda: db
    try:
        with TestClient(app) as session:
            yield session
    finally:
        app.dependency_overrides.clear()


def test_cycle(client, tmp_path):
    assert client.get(URL).json() == []
    response = client.post(URL, json={"title": "  Préparer le devis  "})
    assert response.status_code == 201
    task = response.json()
    assert task["title"] == "Préparer le devis" and task["done"] is False
    path = URL + "/" + task["id"]
    updated = client.put(path, json={"title": "Envoyer le devis", "done": True})
    assert updated.json() == {**task, "title": "Envoyer le devis", "done": True}
    assert json.loads((tmp_path / "test.json").read_text()) == [updated.json()]
    assert client.get(URL).json() == [updated.json()]
    assert client.delete(path).status_code == 204
    assert client.get(URL).json() == []
    assert client.delete(path).status_code == 404
    assert client.put(path, json={"title": "Test"}).status_code == 404


@pytest.mark.parametrize(
    "body",
    [
        {"title": "   "},
        {"title": "x" * 121},
        {"title": "Test", "id": "faux"},
        {"title": "Test", "done": "oui"},
    ],
)
def test_validation(client, body):
    assert client.post(URL, json=body).status_code == 422
    assert client.get(URL).json() == []


def test_json_abime(client, tmp_path):
    path = tmp_path / "test.json"
    path.write_text("[")
    assert client.post(URL, json={"title": "Test"}).status_code == 503
    assert path.read_text() == "["
