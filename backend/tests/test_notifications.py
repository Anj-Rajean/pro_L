"""Notifications dans l'application : création, lecture, cloisonnement et conservation."""

from __future__ import annotations

from datetime import timedelta
from typing import Any

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.core import clock
from app.notifications.email import MemoryEmailSender
from app.notifications.models import Notification
from tests.factories import API, auth_headers
from tests.test_workflow import Actors, accepted_project, actors, ok, submit, take_charge  # noqa: F401

URL = f"{API}/notifications"


def titles(client: TestClient, headers: dict[str, str]) -> list[str]:
    return [n["title"] for n in ok(client.get(URL, headers=headers))["items"]]


def assign(client: TestClient, a: Actors) -> dict[str, Any]:
    demand = submit(client, a)
    take_charge(client, a, demand["id"])
    return demand


def test_each_role_is_notified(client: TestClient, actors: Actors) -> None:  # noqa: F811
    demand = submit(client, actors)
    [item] = ok(client.get(URL, headers=actors.admin))["items"]
    assert item["title"] == "Nouvelle demande à affecter"
    assert demand["reference"] in item["body"] and item["path"] == f"/demandes/{demand['id']}"
    assert titles(client, actors.client) == []

    accepted_project(client, actors)
    assert "Mise en relation" in titles(client, actors.engineer)
    assert "Devis accepté" in " ".join(titles(client, actors.engineer))
    assert {"Votre demande est prise en charge", "Nouveau devis disponible"} <= set(
        titles(client, actors.client)
    )


def test_read_filter_and_pagination(client: TestClient, actors: Actors) -> None:  # noqa: F811
    for _ in range(3):
        assign(client, actors)
    page = ok(client.get(URL, params={"page_size": 2}, headers=actors.client))
    assert (len(page["items"]), page["total"], page["unread"]) == (2, 3, 3)
    last = ok(client.get(URL, params={"page_size": 2, "page": 2}, headers=actors.client))
    assert len({n["id"] for n in page["items"] + last["items"]}) == 3

    read = f"{URL}/{page['items'][0]['id']}/read"
    for _ in range(2):  # sans effet la seconde fois
        assert client.post(read, headers=actors.client).status_code == 204
    left = ok(client.get(URL, params={"unread_only": True}, headers=actors.client))
    assert (left["unread"], left["total"], len(left["items"])) == (2, 2, 2)

    assert client.post(f"{URL}/read-all", headers=actors.client).status_code == 204
    assert ok(client.get(URL, headers=actors.client))["unread"] == 0
    assert (
        ok(client.get(URL, headers=actors.engineer))["unread"] == 9
    )  # invitation, confirmation et décision de vérification pour chaque dossier


def test_isolation(client: TestClient, actors: Actors, make_user: Any) -> None:  # noqa: F811
    assign(client, actors)
    other = auth_headers(client, make_user("CLIENT"))
    assert ok(client.get(URL, headers=other)) == {"items": [], "total": 0, "unread": 0}
    mine = ok(client.get(URL, headers=actors.client))["items"][0]
    assert client.post(f"{URL}/{mine['id']}/read", headers=other).status_code == 404
    assert client.post(f"{URL}/{mine['id']}/read", headers=actors.admin).status_code == 404
    assert ok(client.get(URL, headers=actors.client))["unread"] == 1


def test_email_preference_does_not_hide_in_app(
    client: TestClient,
    actors: Actors,  # noqa: F811
    outbox: MemoryEmailSender,
) -> None:
    prefs = {"demand_updates": False}
    ok(client.patch(f"{API}/users/me/notification-preferences", json=prefs, headers=actors.client))
    outbox.outbox.clear()
    assign(client, actors)
    assert actors.client_account.email not in {m.to for m in outbox.outbox}
    assert titles(client, actors.client) == ["Votre demande est prise en charge"]


def test_refused_action_creates_nothing(
    client: TestClient,
    actors: Actors,  # noqa: F811
    db: Session,
) -> None:
    demand = submit(client, actors)
    before = db.scalar(select(func.count()).select_from(Notification))
    url = f"{API}/demands/{demand['id']}/cancel"
    assert client.post(url, json={"reason": "Non"}, headers=actors.engineer).status_code == 404
    assert db.scalar(select(func.count()).select_from(Notification)) == before


def test_export_erasure_and_purge(
    client: TestClient,
    actors: Actors,  # noqa: F811
    db: Session,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    from app import cli
    from app.core.request_meta import ClientInfo
    from app.users import privacy

    demand = assign(client, actors)
    user = actors.client_account.user
    info = ClientInfo(ip=None, user_agent=None, device="", browser="")
    assert len(privacy.export_data(db, user, info)["notifications"]) == 1

    old = db.scalars(
        select(Notification)
        .where(Notification.user_id == actors.engineer_account.user.id)
        .order_by(Notification.created_at)
        .limit(1)
    ).one()
    old.created_at = clock.utcnow() - timedelta(days=91)
    db.commit()
    old_id = old.id

    class Reuse:
        def __enter__(self) -> Session:
            return db

        def __exit__(self, *_: object) -> None:
            return None

    monkeypatch.setattr(cli, "get_sessionmaker", lambda: Reuse)
    assert cli.purge() == 0
    db.expire_all()
    assert db.get(Notification, old_id) is None

    cancel = {"reason": "Abandon"}
    ok(client.post(f"{API}/demands/{demand['id']}/cancel", json=cancel, headers=actors.client))
    privacy.anonymize(db, user, actor_id=user.id, client=info)
    db.commit()
    assert not db.scalars(select(Notification).where(Notification.user_id == user.id)).all()
