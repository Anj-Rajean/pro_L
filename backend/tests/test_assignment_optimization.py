from uuid import uuid4

from fastapi.testclient import TestClient

from app.optimization.assignment import Candidate, Demand, Requirements, solve
from tests.factories import API
from tests.test_matching import verify
from tests.test_workflow import Actors, actors, ok, submit  # noqa: F401


def test_global_score() -> None:
    first, second = uuid4(), uuid4()

    def demand(a: int, b: int) -> Demand:
        return Demand(
            id=uuid4(),
            title="Maison",
            requirements=Requirements(),
            candidates=[
                Candidate(
                    id=i,
                    name="Ingénieur",
                    load=1,
                    capacity=2,
                    experience=5,
                    region=None,
                    qualification=None,
                    specialization=None,
                    score=s,
                )
                for i, s in [(first, a), (second, b)]
            ],
        )

    result = solve([demand(95, 92), demand(94, 65)])
    assert result.optimal
    assert [p.candidate.id for p in result.proposals if p.candidate] == [second, first]


def test_admin_batch(client: TestClient, actors: Actors) -> None:  # noqa: F811
    path = f"{API}/admin/matching/scenarios"
    did = submit(client, actors, matching_mode="assisted")["id"]
    payload = {"requests": {did: {}}}
    assert client.post(path, json=payload, headers=actors.client).status_code == 403
    empty = ok(client.post(path, json=payload, headers=actors.admin), 201)
    assert empty["result"]["proposals"][0]["candidate"] is None
    verify(client, actors)
    blocked = ok(
        client.post(
            path,
            json={"requests": {did: {"qualification": "Spécialité absente"}}},
            headers=actors.admin,
        ),
        201,
    )
    assert blocked["result"]["proposals"][0]["candidate"] is None
    stale = ok(client.post(path, json=payload, headers=actors.admin), 201)
    scenario = ok(client.post(path, json=payload, headers=actors.admin), 201)
    assert scenario["result"]["proposals"][0]["candidate"]
    url = f"{path}/{scenario['id']}/apply"
    selection = {"requests": [did]}
    assert client.post(url, json=selection, headers=actors.engineer).status_code == 403
    assert ok(client.post(url, json=selection, headers=actors.admin))["applied_at"]
    assert client.post(url, json=selection, headers=actors.admin).status_code == 409
    assert ok(client.get(f"{API}/demands/{did}", headers=actors.client))["engineer"] is None
    assert (
        client.post(f"{path}/{stale['id']}/apply", json=selection, headers=actors.admin).json()[
            "error"
        ]["code"]
        == "scenario_stale"
    )
    assert len(ok(client.get(path, headers=actors.admin))) == 4
