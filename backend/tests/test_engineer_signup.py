"""Inscription publique et vérification manuelle des ingénieurs."""

from uuid import uuid4

from sqlalchemy import select

from app.core import clock
from app.mfa import totp
from app.users.models import EngineerVerificationEvent, User
from tests.factories import API, auth_headers, token_from_outbox


def test_public_engineer_registration_and_review(client, db, outbox, make_user) -> None:
    body = {
        "account_type": "ENGINEER",
        "email": "ingenieur.nouveau@exemple.mg",
        "first_name": "Hery",
        "last_name": "Rabe",
        "phone": "034 12 345 67",
        "password": "Maison-Solide-2026",
        "password_confirm": "Maison-Solide-2026",
        "accept_terms": True,
        "engineer_profile": {
            "qualification": "Ingénieur génie civil",
            "specialization": "Structure",
            "years_experience": 4,
            "intervention_region": "Analamanga",
        },
    }
    assert (
        client.post(f"{API}/auth/register", json={**body, "account_type": "ADMIN"}).status_code
        == 422
    )
    assert client.post(f"{API}/auth/register", json=body).status_code == 202
    user = db.scalar(select(User).where(User.email == body["email"]))
    assert user is not None and user.role.code == "ENGINEER"
    assert user.engineer_profile.verification_status == "pending"
    assert user.engineer_profile.submitted_at is not None
    assert (
        client.post(
            f"{API}/auth/login", json={"email": body["email"], "password": body["password"]}
        ).status_code
        == 403
    )

    token = token_from_outbox(outbox, "/verifier-email")
    assert client.post(f"{API}/auth/verify-email", json={"token": token}).status_code == 200
    started = client.post(
        f"{API}/auth/login", json={"email": body["email"], "password": body["password"]}
    ).json()
    assert started["status"] == "mfa_enrollment_required"
    challenge = started["challenge_token"]
    setup = client.post(
        f"{API}/auth/mfa/enrollment/setup", json={"challenge_token": challenge}
    ).json()
    done = client.post(
        f"{API}/auth/mfa/enrollment/confirm",
        json={"challenge_token": challenge, "code": totp.code_at(setup["secret"], clock.utcnow())},
    ).json()
    assert done["status"] == "authenticated"
    assert "quotes.manage_assigned" not in done["user"]["permissions"]
    headers = {"Authorization": f"Bearer {done['access_token']}"}
    assert client.get(f"{API}/matching/opportunities", headers=headers).status_code == 403
    assert (
        client.post(f"{API}/demands/{uuid4()}/quotes", json={}, headers=headers).status_code == 403
    )

    admin = auth_headers(client, make_user("ADMIN", with_mfa=True))
    path = f"{API}/admin/matching/engineers/{user.id}/verification"
    assert client.put(path, json={"status": "rejected"}, headers=admin).status_code == 422
    assert (
        client.put(
            path, json={"status": "rejected", "reason": "Diplôme à clarifier"}, headers=admin
        ).status_code
        == 204
    )
    assert (
        client.get(f"{API}/users/me", headers=headers).json()["engineer_profile"][
            "verification_reason"
        ]
        == "Diplôme à clarifier"
    )
    assert (
        client.patch(
            f"{API}/users/me",
            json={"engineer_profile": {"qualification": "Diplôme vérifié"}},
            headers=headers,
        ).status_code
        == 200
    )
    assert (
        client.post(f"{API}/users/me/engineer-verification/resubmit", headers=headers).status_code
        == 200
    )
    assert client.put(path, json={"status": "verified"}, headers=admin).status_code == 204
    assert client.get(f"{API}/matching/opportunities", headers=headers).status_code == 200
    reviews = client.get(f"{API}/admin/matching/engineers/reviews", headers=admin).json()
    assert any(
        row["id"] == str(user.id) and row["verification_status"] == "verified" for row in reviews
    )
    history = client.get(f"{path}/history", headers=admin).json()
    assert [entry["status"] for entry in history] == ["verified", "pending", "rejected", "pending"]
    assert [
        event.status
        for event in db.scalars(
            select(EngineerVerificationEvent)
            .where(EngineerVerificationEvent.engineer_id == user.id)
            .order_by(EngineerVerificationEvent.created_at)
        ).all()
    ] == ["pending", "rejected", "pending", "verified"]
