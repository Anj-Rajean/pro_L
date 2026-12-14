"""Contract financials, frozen quotes and explicit project date/cancellation decisions."""

from decimal import Decimal

import pytest
from fastapi.testclient import TestClient

from app.quotes.finance import calculate
from app.quotes.models import QuoteSettings
from tests.factories import API
from tests.test_workflow import LINES, Actors, accepted_project, ok, to_feasible
from tests.test_workflow import actors as workflow_actors

actors = workflow_actors


def test_financial_rounding_and_bases():
    assert calculate(
        Decimal("150.08"), Decimal("17.5"), "percent", Decimal("10"), "percent", Decimal("30")
    ) == {
        "subtotal_ht": Decimal("150.08"),
        "discount_amount": Decimal("15.01"),
        "total_ht": Decimal("135.07"),
        "tax_amount": Decimal("23.64"),
        "total_ttc": Decimal("158.71"),
        "deposit_amount": Decimal("47.61"),
        "balance_after_deposit": Decimal("111.10"),
    }
    amounts = calculate(
        Decimal("1000"), Decimal("20"), "amount", Decimal("100"), "amount", Decimal("200")
    )
    assert amounts["total_ttc"] == Decimal("1080")
    assert amounts["balance_after_deposit"] == Decimal("880")


@pytest.mark.parametrize("field,value", [("discount", "101"), ("deposit", "101")])
def test_adjustment_limits(field, value):
    from app.core.errors import AppError

    with pytest.raises(AppError):
        calculate(
            Decimal("100"),
            Decimal("0"),
            "percent",
            Decimal(value if field == "discount" else "0"),
            "percent",
            Decimal(value if field == "deposit" else "0"),
        )


def test_quote_snapshot_settings_and_acceptance(client: TestClient, actors: Actors):
    settings = f"{API}/admin/quotes/settings"
    assert (
        client.put(settings, json={"default_tax_rate": 17.5}, headers=actors.engineer).status_code
        == 403
    )
    ok(client.put(settings, json={"default_tax_rate": 17.5}, headers=actors.admin))
    demand = to_feasible(client, actors)
    q = ok(
        client.post(f"{API}/demands/{demand['id']}/quotes", json={}, headers=actors.engineer), 201
    )
    assert q["tax_rate"] == 17.5
    assert q["details"]["site_address"] == demand["address"]
    path = f"{API}/quotes/{q['id']}"
    details = {**q["details"], "client_name": "Client contractuel", "description": "Dossier figé"}
    body = {
        "valid_until": q["valid_until"],
        "lines": [{**LINES[0], "category": "Gros œuvre"}],
        "details": details,
        "tax_rate": 12.5,
        "discount_kind": "percent",
        "discount_value": 10,
        "deposit_kind": "amount",
        "deposit_value": 500,
        "proposed_start": "2027-03-01",
        "proposed_end": "2027-06-01",
    }
    saved = ok(client.put(path, json=body, headers=actors.engineer))
    assert saved["financials"]["total_ttc"] == 16486031.25
    assert saved["total"] == saved["financials"]["total_ttc"]
    ok(client.post(path + "/send", headers=actors.engineer))
    assert client.put(path, json=body, headers=actors.engineer).status_code == 409
    ok(client.put(settings, json={"default_tax_rate": 0}, headers=actors.admin))
    frozen = ok(client.get(path, headers=actors.client))
    assert frozen["tax_rate"] == 12.5
    assert frozen["client_name"] == "Client contractuel"
    assert frozen["lines"][0]["category"] == "Gros œuvre"
    pdf = client.get(path + "/pdf", headers=actors.client)
    assert pdf.status_code == 200 and pdf.content.startswith(b"%PDF")
    accepted = ok(
        client.post(
            path + "/respond",
            json={"decision": "accepter", "comment": "Début confirmé"},
            headers=actors.client,
        )
    )
    assert accepted["client_comment"] == "Début confirmé"
    p = ok(client.get(f"{API}/projects/{accepted['project_id']}", headers=actors.engineer))
    assert p["budget"] == saved["total"]
    assert p["start_date"] == "2027-03-01" and p["planned_end_date"] == "2027-06-01"


def test_missing_tax_blocks_transmission(client: TestClient, actors: Actors):
    actors.db.get(QuoteSettings, 1).default_tax_rate = None
    actors.db.commit()
    demand = to_feasible(client, actors)
    q = ok(
        client.post(f"{API}/demands/{demand['id']}/quotes", json={}, headers=actors.engineer), 201
    )
    path = f"{API}/quotes/{q['id']}"
    assert q["tax_rate"] is None
    ok(client.put(path, json={"lines": LINES}, headers=actors.engineer))
    assert client.post(path + "/send", headers=actors.engineer).status_code == 400


def test_explicit_shift_and_definitive_cancel(client: TestClient, actors: Actors):
    p = accepted_project(client, actors)
    path = f"{API}/projects/{p['id']}"
    ok(
        client.put(
            path, json={"name": p["name"], "start_date": "2027-01-04"}, headers=actors.engineer
        )
    )
    stage = ok(
        client.post(path + "/stages", json={"name": "Gros œuvre"}, headers=actors.engineer), 201
    )
    task = ok(
        client.post(
            path + "/tasks",
            json={
                "name": "Murs",
                "stage_id": stage["stages"][-1]["id"],
                "start_date": "2027-01-06",
                "end_date": "2027-01-08",
                "duration_days": 3,
            },
            headers=actors.engineer,
        ),
        201,
    )
    undated = ok(
        client.post(
            path + "/tasks",
            json={"name": "Sans dates", "stage_id": stage["stages"][-1]["id"]},
            headers=actors.engineer,
        ),
        201,
    )
    change = {"name": p["name"], "start_date": "2027-01-11"}
    assert client.put(path, json=change, headers=actors.engineer).status_code == 400
    shifted = ok(
        client.put(path, json={**change, "planning_action": "shift"}, headers=actors.engineer)
    )
    shifted_task = next(
        t
        for t in shifted["tasks"]
        if t["id"] == next(t["id"] for t in task["tasks"] if t["name"] == "Murs")
    )
    assert shifted_task["start_date"] == "2027-01-13"
    assert shifted_task["end_date"] == "2027-01-15"
    assert (
        next(
            t
            for t in shifted["tasks"]
            if t["id"] == next(t["id"] for t in undated["tasks"] if t["name"] == "Sans dates")
        )["start_date"]
        is None
    )
    kept = ok(
        client.put(
            path,
            json={**change, "start_date": "2027-01-18", "planning_action": "keep"},
            headers=actors.engineer,
        )
    )
    assert (
        next(
            t
            for t in kept["tasks"]
            if t["id"] == next(t["id"] for t in task["tasks"] if t["name"] == "Murs")
        )["start_date"]
        == "2027-01-13"
    )
    for who in (actors.client, actors.engineer):
        assert (
            client.post(path + "/cancel", json={"reason": "Abandon"}, headers=who).status_code
            == 403
        )
    assert (
        client.post(path + "/cancel", json={"reason": " "}, headers=actors.admin).status_code == 422
    )
    canceled = ok(
        client.post(
            path + "/cancel", json={"reason": "Financement interrompu"}, headers=actors.admin
        )
    )
    assert (
        canceled["status"] == "annule" and not canceled["can_cancel"] and not canceled["can_manage"]
    )
    assert canceled["cancellation_reason"] == "Financement interrompu"
    assert client.put(path, json=change, headers=actors.engineer).status_code == 409
    assert (
        client.post(
            path + "/transition", json={"action": "demarrer"}, headers=actors.engineer
        ).status_code
        == 409
    )
    assert ok(client.get(path, headers=actors.client))["tasks"]
    again = ok(client.post(path + "/cancel", json={"reason": "Autre motif"}, headers=actors.admin))
    assert again["cancellation_reason"] == "Financement interrompu"
