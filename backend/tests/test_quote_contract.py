"""Contrat de devis, accord idempotent, avenants et aide au chiffrage."""

from datetime import timedelta

from fastapi.testclient import TestClient

from app.ai import v2
from app.ai.predictor import ModelUnavailableError
from app.core import clock
from tests.factories import AI_PARAMETERS, API
from tests.test_quote_pdf import compact, shown_strings
from tests.test_workflow import Actors, actors, ok, sent_quote, to_feasible

__all__ = ["actors"]

PAINT = {
    "designation": "Peinture intérieure",
    "unit": "m²",
    "quantity": 180,
    "unit_price": 25000,
    "discount_kind": "percent",
    "discount_value": 10,
    "description": "Deux couches",
    "category": "Finitions",
}
NICHE = {
    "designation": "Niche",
    "unit": "forfait",
    "quantity": 1,
    "unit_price": 250000,
    "category": "Finitions",
}


def draft(client: TestClient, a: Actors) -> str:
    did = to_feasible(client, a)["id"]
    q = ok(client.post(f"{API}/demands/{did}/quotes", json={}, headers=a.engineer), 201)
    return f"{API}/quotes/{q['id']}"


def terms():
    return {
        "lines": [PAINT, NICHE],
        "lots": ["Finitions", "Autres"],
        "terms": {"payment": "Virement"},
        "valid_until": str(clock.today() + timedelta(days=5)),
    }


def test_contract_discount_pdf_and_amendment(client: TestClient, actors: Actors):
    a = actors
    path = draft(client, a)
    q = ok(client.put(path, json=terms(), headers=a.engineer))
    assert q["financials"]["total_ht"] == 4300000
    assert q["lots"] == ["Finitions", "Autres"]
    ok(client.post(path + "/send", headers=a.engineer))
    text = compact(shown_strings(client.get(path + "/pdf", headers=a.client).content))
    for value in ("4300000Ar", "Deuxcouches", "10%", "Virement"):
        assert value in text
    accepted = ok(client.post(path + "/respond", json={"decision": "accepter"}, headers=a.client))
    for decision in ("refuser", "accepter"):
        offer = ok(
            client.post(
                path + "/amendments",
                json={"description": "Étagère", "amount_ht": 150000},
                headers=a.engineer,
            )
        )
        assert offer["revised_total_ht"] == 4300000
        answer = {"amendment_id": offer["amendments"][-1]["id"], "decision": decision}
        assert (
            client.post(path + "/amendments/respond", json=answer, headers=a.admin).status_code
            == 403
        )
        result = ok(client.post(path + "/amendments/respond", json=answer, headers=a.client))
        expected = 4450000 if decision == "accepter" else 4300000
        assert result["revised_total_ht"] == expected
        assert result["total"] == 4300000
        assert (
            ok(client.get(f"{API}/projects/{accepted['project_id']}", headers=a.client))["budget"]
            == expected
        )


def test_revise_then_withdraw(client: TestClient, actors: Actors):
    a = actors
    did = to_feasible(client, a)["id"]
    v1 = sent_quote(client, a, did)
    old = f"{API}/quotes/{v1['id']}"
    new = ok(
        client.post(f"{API}/demands/{did}/quotes", json={"revision": True}, headers=a.engineer), 201
    )
    assert ok(client.get(old, headers=a.client))["can_respond"]
    path = f"{API}/quotes/{new['id']}"
    ok(client.post(path + "/send", headers=a.engineer))
    assert ok(client.get(old, headers=a.client))["status"] == "remplace"
    ok(client.post(path + "/withdraw", headers=a.engineer))
    assert ok(client.get(path, headers=a.client))["status"] == "retire"
    for offer in (path, old):
        assert (
            client.post(
                offer + "/respond", json={"decision": "accepter"}, headers=a.client
            ).status_code
            == 409
        )


def test_agreement_is_idempotent(client: TestClient, actors: Actors):
    a = actors
    v1 = sent_quote(client, a, to_feasible(client, a)["id"])
    path = f"{API}/quotes/{v1['id']}/respond"
    first, second = [
        ok(client.post(path, json={"decision": "accepter"}, headers=a.client)) for _ in range(2)
    ]
    assert first["project_id"] and first["project_id"] == second["project_id"]
    assert first["responded_at"] == second["responded_at"]


def test_prediction_history_private(client: TestClient, actors: Actors):
    a = actors
    path = draft(client, a)
    ok(client.put(path, json=terms(), headers=a.engineer))
    url = path + "/predictions"
    prediction = ok(client.post(url, json={"ai_parameters": AI_PARAMETERS}, headers=a.engineer))
    assert prediction["result"]["quantities"]
    assert ok(client.get(url, headers=a.engineer)) == [prediction]
    assert ok(client.get(path, headers=a.engineer))["total"] == 4300000
    first = prediction["result"]["quantities"][0]
    supply = {
        **NICHE,
        "designation": first["label"],
        "unit": first["unit"],
        "custom_unit": True,
        "prediction_id": prediction["id"],
        "prediction_code": first["code"],
        "quantity": 3,
    }
    for invalid in ([{**supply, "unit": "erreur"}], [supply, supply]):
        assert (
            client.put(path, json={**terms(), "lines": invalid}, headers=a.engineer).status_code
            == 400
        )
    saved = ok(client.put(path, json={**terms(), "lines": [NICHE, supply]}, headers=a.engineer))
    assert saved["lines"][1]["prediction_id"] == prediction["id"]
    rerun = ok(client.post(url, json={"ai_parameters": AI_PARAMETERS}, headers=a.engineer))
    assert rerun["id"] != prediction["id"]
    assert ok(client.get(path, headers=a.engineer))["lines"] == saved["lines"]
    ok(client.post(path + "/send", headers=a.engineer))
    shared = ok(client.get(path, headers=a.client))
    assert shared["lines"][1]["prediction_id"] is None
    assert shared["lines"][1]["prediction_code"] is None
    assert client.get(url, headers=a.client).status_code == 403
    assert client.get(url, headers=a.admin).status_code == 403


def test_discount_rounding_and_bounds(client: TestClient, actors: Actors):
    path = draft(client, actors)
    small = {**PAINT, "quantity": 1.005, "unit_price": 1, "discount_value": 50}
    fixed = {**NICHE, "discount_kind": "amount", "discount_value": 250}
    q = ok(client.put(path, json={**terms(), "lines": [small, fixed]}, headers=actors.engineer))
    assert q["lines"][0]["amount"] == 0.50
    assert q["lines"][1]["amount"] == 249750
    for line in ({**small, "discount_value": 101}, {**fixed, "discount_value": 251000}):
        assert client.put(path, json={"lines": [line]}, headers=actors.engineer).status_code == 400


def test_draft_revision_does_not_block_acceptance(client: TestClient, actors: Actors):
    a = actors
    did = to_feasible(client, a)["id"]
    v1 = sent_quote(client, a, did)
    draft_v2 = ok(
        client.post(f"{API}/demands/{did}/quotes", json={"revision": True}, headers=a.engineer), 201
    )
    ok(
        client.post(
            f"{API}/quotes/{v1['id']}/respond", json={"decision": "accepter"}, headers=a.client
        )
    )
    v2 = f"{API}/quotes/{draft_v2['id']}"
    assert client.post(v2 + "/send", headers=a.engineer).status_code == 409
    assert client.put(v2, json=terms(), headers=a.engineer).status_code == 409


def test_manual_after_unavailable_model(client: TestClient, actors: Actors, monkeypatch):
    path = draft(client, actors)
    a = actors
    url = path + "/predictions"

    def unavailable(*args, **kwargs):
        raise ModelUnavailableError("Estimation indisponible.")

    monkeypatch.setattr(v2, "predict_from_characteristics", unavailable)
    failed = client.post(url, json={"ai_parameters": AI_PARAMETERS}, headers=a.engineer)
    assert failed.status_code == 503
    assert failed.json()["error"]["code"] == "model_unavailable"
    assert ok(client.get(url, headers=a.engineer)) == []
    free = {**NICHE, "unit": "module", "custom_unit": True}
    ok(client.put(path, json={**terms(), "lines": [free]}, headers=a.engineer))
    sent = ok(client.post(path + "/send", headers=a.engineer))
    assert sent["total"] == 250000 and sent["lines"][0]["unit"] == "module"


def test_internal_review_resets_when_content_changes(client: TestClient, actors: Actors):
    path = draft(client, actors)
    ok(client.put(path, json=terms(), headers=actors.engineer))
    assert (
        client.post(path + "/review", json={"state": "pret"}, headers=actors.engineer).status_code
        == 409
    )
    q = ok(client.post(path + "/review", json={"state": "verification"}, headers=actors.engineer))
    assert q["review_state"] == "verification"
    assert client.post(path + "/send", headers=actors.engineer).status_code == 409
    q = ok(client.post(path + "/review", json={"state": "pret"}, headers=actors.engineer))
    assert q["review_state"] == "pret"
    q = ok(client.put(path, json=terms(), headers=actors.engineer))
    assert q["review_state"] == "brouillon"
    assert (
        client.post(
            path + "/review", json={"state": "verification"}, headers=actors.client
        ).status_code
        == 403
    )
