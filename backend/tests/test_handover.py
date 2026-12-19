"""Réception versionnée et remise effective sur un vrai dossier."""

from datetime import datetime, timedelta
from typing import Any

import pytest

from app.core import clock
from tests.factories import API
from tests.test_qa_regressions import Site, actors, site
from tests.test_workflow import err, ok

__all__ = ["actors", "site"]


def call(s: Site, action: str, *, owner: bool = False, **values: Any) -> Any:
    return s.http.post(
        f"{API}/projects/{s.pid}/handover",
        headers=s.a.client if owner else s.a.engineer,
        json={"action": action, "revision": s.revision, **values},
    )


def act(s: Site, action: str, **values: Any) -> Any:
    result = ok(call(s, action, **values))
    s.revision = result["handover"]["revision"]
    return result["handover"]


def finish(s: Site) -> None:
    s.start_date()
    task = s.task(s.stage(), "Finitions", duration_days=1)
    ok(s.go("demarrer"))
    ok(s.progress(task, 100))
    ok(s.go("terminer"))


def prepare(s: Site, document: str = "Notice de la maison") -> Any:
    return act(
        s, "prepare", controls="Conformité vérifiée", balance_checked=True, document=document
    )


def future() -> str:
    return (clock.utcnow() + timedelta(hours=1)).isoformat()


def appoint(s: Site) -> None:
    act(s, "propose", at=future(), place="Maison", minutes=60, private_note="Information interne")
    data = act(s, "confirm", owner=True)
    assert "Information interne" not in str(data)


def deliver(s: Site) -> Any:
    return act(
        s,
        "deliver",
        at=clock.utcnow().isoformat(),
        place="Maison",
        recipient="Client",
        keys=2,
        visited=True,
        documents=True,
        equipment="Non applicable, maison vide",
        note="Remise anticipée",
    )


def ready(s: Site) -> None:
    prepare(s)
    appoint(s)
    deliver(s)
    act(s, "acknowledge", owner=True)


def test_six_stages(site: Site) -> None:
    assert [st["name"] for st in site.project["stages"]] == [
        "Études et conception",
        "Fondations",
        "Gros œuvre",
        "Second œuvre",
        "Finitions",
        "Réception et clôture",
    ]


def test_no_bypass(site: Site) -> None:
    finish(site)
    err(site.receive(), 409, "handover_required")
    err(site.close(), 409, "reception_required")
    err(
        call(site, "prepare", owner=True, controls="Test", balance_checked=True, document="Notice"),
        403,
        "not_assigned",
    )
    err(call(site, "propose", at=future(), place="Maison", minutes=30), 409, "not_prepared")
    prepare(site)
    err(
        call(site, "propose", at=clock.utcnow().isoformat(), place="Maison", minutes=30),
        400,
        "invalid_slot",
    )
    appoint(site)
    err(
        call(
            site,
            "deliver",
            at=future(),
            place="Maison",
            recipient="Client",
            keys=1,
            visited=True,
            documents=True,
            equipment="Cuisine",
        ),
        400,
        "invalid_delivery",
    )


def test_missed_appointment(site: Site) -> None:
    finish(site)
    prepare(site)
    act(site, "propose", at=future(), place="Maison", minutes=60)
    act(site, "counter", at=future(), owner=True, note="Changement")
    act(site, "confirm")
    err(call(site, "missed", note="Absent"), 409, "appointment_pending")
    act(site, "cancel", note="Report")
    assert not act(site, "propose", at=future(), place="Maison", minutes=60).get("delivery")


def test_dispute_and_final_pdf(site: Site, monkeypatch: pytest.MonkeyPatch) -> None:
    from app.projects import handover

    finish(site)
    ready(site)
    s = site
    before = act(s, "dispute", owner=True, note="Annexe erronée")
    err(s.receive(version=1), 409, "handover_required")
    after = prepare(s, "Notice révisée")
    assert (
        after["acknowledged_at"] == before["acknowledged_at"]
        and after["delivery"] == before["delivery"]
    )
    err(s.receive(version=1), 409, "stale_version")
    with monkeypatch.context() as m:

        def fails(*args: Any, **kwargs: Any) -> bytes:
            raise OSError("PDF")

        m.setattr(handover, "render_pdf", fails)
        result = ok(s.receive(version=2))
        assert result["status"] == "receptionne" and result["handover"]["pdf_error"]
    approved = result["reception_validated_at"]
    closed = ok(s.close())
    assert closed["status"] == "cloture" and closed["reception_validated_at"] == approved
    assert ok(s.close())["closed_at"] == closed["closed_at"]
    path = f"{API}/projects/{s.pid}/handover/pdf"
    pdf = s.http.get(path, headers=s.a.client).content
    assert pdf.startswith(b"%PDF") and pdf == s.http.get(path, headers=s.a.engineer).content
    s.revision = closed["handover"]["revision"]
    act(s, "claim", owner=True, note="Nouveau problème")
    assert s.http.get(path, headers=s.a.client).content == pdf


def test_reserve_reopened(site: Site) -> None:
    s = site
    finish(s)
    ready(s)
    before = act(s, "defect", owner=True, note="Charnière", place="Cuisine")
    for decision in ["reopen", "verify"]:
        act(s, "correct", index=0, note="Réparation vérifiée sur place")
        err(s.receive(version=1), 409, "handover_required")
        act(s, decision, index=0, note="Contrôle technique")
    after = prepare(s)
    assert after["delivery"] == before["delivery"]
    assert ok(s.receive(version=2))["status"] == "cloture"


def test_rescheduled_absence_preserves_history(site: Site, monkeypatch: pytest.MonkeyPatch) -> None:
    finish(site)
    prepare(site)
    first = clock.utcnow() + timedelta(hours=1)
    second = first + timedelta(days=1)
    act(site, "propose", at=first.isoformat(), place="Maison", minutes=60)
    act(site, "counter", owner=True, at=second.isoformat(), note="Indisponible")
    act(site, "confirm")
    monkeypatch.setattr(clock, "utcnow", lambda: second + timedelta(hours=2))
    state = act(site, "missed", note="Client absent")
    assert state["appointment"]["status"] == "missed"
    assert not state.get("delivery")
    labels = [event["label"] for event in state["history"]]
    assert "Autre créneau demandé" in labels and "Rendez-vous non effectué" in labels


def test_documents_private_and_stale_command(site: Site, make_user: Any) -> None:
    from tests.factories import auth_headers

    finish(site)
    ready(site)
    path = f"{API}/projects/{site.pid}/handover"
    stranger = auth_headers(site.http, make_user("CLIENT"))
    for kind in ["draft", "pv", "annex"]:
        assert (
            site.http.get(path + "/pdf", params={"kind": kind}, headers=stranger).status_code == 404
        )
    assert (
        site.http.post(
            path, headers=stranger, json={"action": "acknowledge", "revision": site.revision}
        ).status_code
        == 404
    )
    err(
        site.http.post(
            path,
            headers=site.a.engineer,
            json={
                "action": "prepare",
                "revision": 0,
                "controls": "Contrôle",
                "balance_checked": True,
                "document": "Notice",
            },
        ),
        409,
        "handover_stale",
    )
    assert site.http.get(path + "/pdf?kind=draft", headers=site.a.client).content.startswith(
        b"%PDF"
    )


def test_reopened_reserve_invalidates_failed_finalization(
    site: Site, monkeypatch: pytest.MonkeyPatch
) -> None:
    from app.projects import handover

    finish(site)
    act(
        site,
        "reserve",
        note="Porte",
        place="Entrée",
        responsible="Menuisier",
        due=clock.today().isoformat(),
    )
    act(site, "correct", index=0, note="Réglage")
    act(site, "verify", index=0, note="Contrôle sur place")
    ready(site)
    with monkeypatch.context() as patch:

        def failure(*args: Any, **kwargs: Any) -> bytes:
            raise OSError("Indisponibilité du moteur PDF")

        patch.setattr(handover, "render_pdf", failure)
        result = ok(site.receive(version=1))
    site.revision = result["handover"]["revision"]
    reopened = act(site, "reopen", index=0, note="Le défaut réapparaît")
    assert not reopened.get("accepted_at") and reopened["delivery"]
    err(site.close(), 409, "reception_required")
    err(site.receive(version=1), 409, "handover_required")
    act(site, "correct", index=0, note="Seconde réparation")
    act(site, "verify", index=0, note="Essai satisfaisant")
    prepare(site)
    assert ok(site.receive(version=2))["status"] == "cloture"


def test_email_retry_does_not_rewrite_final_pdf(
    site: Site, monkeypatch: pytest.MonkeyPatch
) -> None:
    from app.notifications import email

    finish(site)
    ready(site)
    with monkeypatch.context() as patch:

        def unavailable() -> Any:
            raise OSError("SMTP indisponible")

        patch.setattr(email, "get_email_sender", unavailable)
        closed = ok(site.receive(version=1))
    assert closed["status"] == "cloture"
    site.revision = closed["handover"]["revision"]
    path = f"{API}/projects/{site.pid}/handover/pdf"
    pdf = site.http.get(path, headers=site.a.client).content
    resent = act(site, "resend")
    assert resent["accepted_at"] == closed["handover"]["accepted_at"]
    assert datetime.fromisoformat(ok(site.close())["closed_at"]) == datetime.fromisoformat(
        closed["closed_at"]
    )
    assert site.http.get(path, headers=site.a.client).content == pdf
    act(site, "claim", owner=True, note="Réclamation distincte")
    assert site.http.get(path, headers=site.a.client).content == pdf
