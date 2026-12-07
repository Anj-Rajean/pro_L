"""Connexion Google : flux OIDC (état, PKCE, nonce), règles de compte et MFA jamais contournée.

Aucun appel réseau : l'échange du code est remplacé, et la vérification du jeton d'identité est
testée avec une clé RSA générée pour l'occasion.
"""

from __future__ import annotations

import base64
import hashlib
import urllib.parse
import uuid
from datetime import timedelta
from typing import Any

import jwt
import pytest
from cryptography.hazmat.primitives.asymmetric import rsa
from fastapi.testclient import TestClient
from pydantic import SecretStr
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.auth import google
from app.auth.models import UserIdentity
from app.core import clock
from app.core.config import get_settings
from app.core.security import has_usable_password
from app.legal.models import LegalDocumentVersion
from app.notifications.email import MemoryEmailSender
from app.users.models import User
from tests.factories import API, PASSWORD, current_code

CLIENT_ID = "iolty-test.apps.googleusercontent.com"


@pytest.fixture
def google_on(monkeypatch: pytest.MonkeyPatch) -> None:
    settings = get_settings()
    monkeypatch.setattr(settings, "google_client_id", CLIENT_ID)
    monkeypatch.setattr(settings, "google_client_secret", SecretStr("secret-de-test"))


@pytest.fixture
def identity(monkeypatch: pytest.MonkeyPatch) -> dict[str, Any]:
    """Identité renvoyée par le faux échange de code (modifiable par chaque test)."""
    values: dict[str, Any] = {
        "subject": "1098765432101234",
        "email": "Fara.Rabe@Gmail.com",
        "email_verified": True,
        "given_name": "Fara",
        "family_name": "Rabe",
    }
    seen: dict[str, Any] = {}

    def fake_exchange(code: str, flow: google.FlowState) -> google.GoogleIdentity:
        seen.update(code=code, flow=flow)
        return google.GoogleIdentity(**{k: v for k, v in values.items() if k != "_seen"})

    monkeypatch.setattr(google, "exchange_code", fake_exchange)
    values["_seen"] = seen
    return values


def run_flow(client: TestClient, *, accept_terms: bool = False, version_id: Any = None) -> str:
    """Démarre le flux et revient de Google ; renvoie l'adresse de redirection finale."""
    start = client.get(
        f"{API}/auth/google/start",
        params={
            "accept_terms": str(accept_terms).lower(),
            **({"terms_version_id": str(version_id)} if version_id else {}),
        },
        follow_redirects=False,
    )
    assert start.status_code == 302, start.text
    query = urllib.parse.parse_qs(urllib.parse.urlparse(start.headers["location"]).query)
    back = client.get(
        f"{API}/auth/google/callback",
        params={"code": "code-google", "state": query["state"][0]},
        follow_redirects=False,
    )
    assert back.status_code == 302, back.text
    location: str = back.headers["location"]
    return location


def ticket_of(location: str) -> str:
    assert location.startswith("http://localhost:5173/connexion/google#token="), location
    return location.split("#token=", 1)[1]


def complete(client: TestClient, ticket: str) -> Any:
    return client.post(f"{API}/auth/google/complete", json={"token": ticket})


class TestConfiguration:
    def test_disabled_by_default(self, client: TestClient) -> None:
        assert client.get(f"{API}/auth/providers").json() == {"google": False}
        assert client.get(f"{API}/auth/google/start", follow_redirects=False).status_code == 404
        assert client.get(f"{API}/auth/google/callback").status_code == 404

    def test_start_redirects_with_pkce_and_signed_state(
        self, client: TestClient, google_on: None
    ) -> None:
        assert client.get(f"{API}/auth/providers").json() == {"google": True}
        response = client.get(f"{API}/auth/google/start", follow_redirects=False)
        assert response.status_code == 302
        url = urllib.parse.urlparse(response.headers["location"])
        assert f"{url.scheme}://{url.netloc}{url.path}" == google.AUTHORIZATION_ENDPOINT
        query = {k: v[0] for k, v in urllib.parse.parse_qs(url.query).items()}
        assert query["client_id"] == CLIENT_ID
        assert query["redirect_uri"] == "http://localhost:5173/api/v1/auth/google/callback"
        assert query["scope"] == "openid email profile"
        assert query["code_challenge_method"] == "S256"
        cookie = response.headers["set-cookie"]
        assert cookie.startswith("iolty_google=")
        assert "HttpOnly" in cookie and "SameSite=lax" in cookie
        assert "Path=/api/v1/auth/google" in cookie
        # Le vérificateur PKCE reste côté serveur (cookie signé) : seul son empreinte part.
        flow = google.unseal(client.cookies.get("iolty_google"), query["state"])
        digest = hashlib.sha256(flow.verifier.encode()).digest()
        assert query["code_challenge"] == base64.urlsafe_b64encode(digest).rstrip(b"=").decode()
        assert query["nonce"] == flow.nonce and flow.accept_terms is False


class TestCallback:
    def test_new_account_requires_terms(
        self, client: TestClient, google_on: None, identity: dict[str, Any], db: Session
    ) -> None:
        location = run_flow(client)
        assert location == "http://localhost:5173/inscription?google=cgu"
        assert db.scalar(select(User).where(User.email == "fara.rabe@gmail.com")) is None

    def test_published_terms_need_the_exact_version(
        self,
        client: TestClient,
        google_on: None,
        identity: dict[str, Any],
        db: Session,
        published_terms: LegalDocumentVersion,
    ) -> None:
        for version_id in (None, uuid.uuid4()):
            location = run_flow(client, accept_terms=True, version_id=version_id)
            assert location == "http://localhost:5173/inscription?google=cgu"
        assert db.scalar(select(User).where(User.email == "fara.rabe@gmail.com")) is None

    def test_creates_client_then_signs_in(
        self,
        client: TestClient,
        google_on: None,
        identity: dict[str, Any],
        db: Session,
        published_terms: LegalDocumentVersion,
    ) -> None:
        ticket = ticket_of(run_flow(client, accept_terms=True, version_id=published_terms.id))
        assert identity["_seen"]["code"] == "code-google"
        body = complete(client, ticket).json()
        assert body["status"] == "authenticated", body
        assert body["user"]["email"] == "fara.rabe@gmail.com"
        assert body["user"]["role_code"] == "CLIENT"
        assert client.cookies.get("iolty_csrf")
        user = db.scalar(select(User).where(User.email == "fara.rabe@gmail.com"))
        assert user is not None
        assert (user.first_name, user.last_name, user.status) == ("Fara", "Rabe", "active")
        assert user.email_verified_at and user.terms_accepted_at
        assert not has_usable_password(user.password_hash)
        # Le ticket ne sert qu'une fois.
        again = complete(client, ticket)
        assert again.status_code == 400 and again.json()["error"]["code"] == "invalid_token"
        # Connexion suivante : retrouvé par l'identifiant Google, sans nouvelle création.
        ticket = ticket_of(run_flow(client))
        assert complete(client, ticket).json()["status"] == "authenticated"
        links = db.scalars(select(UserIdentity).where(UserIdentity.user_id == user.id)).all()
        assert len(links) == 1 and links[0].last_used_at is not None

    def test_expired_ticket(
        self, client: TestClient, google_on: None, identity: dict[str, Any]
    ) -> None:
        ticket = ticket_of(run_flow(client, accept_terms=True))
        clock.shift(timedelta(minutes=3))
        assert complete(client, ticket).status_code == 400

    def test_links_existing_account_and_keeps_mfa(
        self,
        client: TestClient,
        google_on: None,
        identity: dict[str, Any],
        make_user: Any,
        outbox: MemoryEmailSender,
    ) -> None:
        engineer = make_user("ENGINEER", with_mfa=True, email="hery@exemple.mg")
        identity["email"] = "hery@exemple.mg"
        outbox.outbox.clear()
        body = complete(client, ticket_of(run_flow(client))).json()
        # Google remplace le mot de passe, jamais le second facteur.
        assert body["status"] == "mfa_required"
        assert "access_token" not in body
        assert [m.subject for m in outbox.outbox] == ["IOLTY — Connexion Google associée"]
        verified = client.post(
            f"{API}/auth/mfa/verify",
            json={"challenge_token": body["challenge_token"], "code": current_code(engineer)},
        )
        assert verified.status_code == 200 and verified.json()["status"] == "authenticated"
        # Le mot de passe existant reste utilisable.
        login = client.post(
            f"{API}/auth/login", json={"email": "hery@exemple.mg", "password": PASSWORD}
        )
        assert login.json()["status"] == "mfa_required"

    def test_role_requiring_mfa_goes_to_enrollment(
        self, client: TestClient, google_on: None, identity: dict[str, Any], make_user: Any
    ) -> None:
        make_user("ADMIN", email="admin.g@exemple.mg")
        identity["email"] = "admin.g@exemple.mg"
        body = complete(client, ticket_of(run_flow(client))).json()
        assert body["status"] == "mfa_enrollment_required"

    def test_pending_account_is_confirmed_by_google(
        self,
        client: TestClient,
        google_on: None,
        identity: dict[str, Any],
        make_user: Any,
        db: Session,
    ) -> None:
        account = make_user("CLIENT", status="pending_verification", email="attente@exemple.mg")
        identity["email"] = "attente@exemple.mg"
        assert complete(client, ticket_of(run_flow(client))).json()["status"] == "authenticated"
        db.refresh(account.user)
        assert account.user.status == "active" and account.user.email_verified_at

    @pytest.mark.parametrize(
        ("status", "expected"),
        [("suspended", "suspended"), ("deactivated", "unavailable")],
    )
    def test_refused_accounts(
        self,
        client: TestClient,
        google_on: None,
        identity: dict[str, Any],
        make_user: Any,
        db: Session,
        status: str,
        expected: str,
    ) -> None:
        account = make_user("CLIENT", status=status, email="bloque@exemple.mg")
        identity["email"] = "bloque@exemple.mg"
        assert run_flow(client) == f"http://localhost:5173/connexion?google={expected}"
        assert (
            db.scalar(select(UserIdentity).where(UserIdentity.user_id == account.user.id)) is None
        )

    def test_suspended_after_linking(
        self,
        client: TestClient,
        google_on: None,
        identity: dict[str, Any],
        make_user: Any,
        db: Session,
    ) -> None:
        account = make_user("CLIENT", email="plus.tard@exemple.mg")
        identity["email"] = "plus.tard@exemple.mg"
        ticket = ticket_of(run_flow(client))
        account.user.status = "suspended"
        db.commit()
        # Ticket déjà remis : refusé à l'échange.
        response = complete(client, ticket)
        assert response.status_code == 403
        assert run_flow(client) == "http://localhost:5173/connexion?google=suspended"

    def test_unverified_google_email_is_refused(
        self, client: TestClient, google_on: None, identity: dict[str, Any], make_user: Any
    ) -> None:
        make_user("CLIENT", email="cible@exemple.mg")
        identity.update(email="cible@exemple.mg", email_verified=False)
        assert run_flow(client) == "http://localhost:5173/connexion?google=email_not_verified"

    def test_account_already_linked_to_another_google_account(
        self, client: TestClient, google_on: None, identity: dict[str, Any], make_user: Any
    ) -> None:
        make_user("CLIENT", email="double@exemple.mg")
        identity["email"] = "double@exemple.mg"
        complete(client, ticket_of(run_flow(client)))
        identity["subject"] = "un-autre-compte-google"
        assert run_flow(client) == "http://localhost:5173/connexion?google=other_account"

    def test_cancel_and_forged_state(
        self, client: TestClient, google_on: None, identity: dict[str, Any]
    ) -> None:
        cancelled = client.get(
            f"{API}/auth/google/callback",
            params={"error": "access_denied"},
            follow_redirects=False,
        )
        assert cancelled.headers["location"] == "http://localhost:5173/connexion?google=cancelled"
        client.get(f"{API}/auth/google/start", follow_redirects=False)
        forged = client.get(
            f"{API}/auth/google/callback",
            params={"code": "x", "state": "etat-fabrique"},
            follow_redirects=False,
        )
        assert forged.headers["location"] == "http://localhost:5173/connexion?google=failed"
        assert identity["_seen"] == {}  # le code n'a jamais été échangé
        # Sans cookie d'état (autre navigateur), le retour est refusé aussi.
        client.cookies.clear()
        response = client.get(
            f"{API}/auth/google/callback",
            params={"code": "x", "state": "y"},
            follow_redirects=False,
        )
        assert response.headers["location"].endswith("google=failed")


class TestIdTokenVerification:
    @pytest.fixture
    def keys(self, monkeypatch: pytest.MonkeyPatch, google_on: None) -> rsa.RSAPrivateKey:
        private = rsa.generate_private_key(public_exponent=65537, key_size=2048)

        class FakeJwks:
            def get_signing_key_from_jwt(self, token: str) -> Any:
                return type("Key", (), {"key": private.public_key()})()

        monkeypatch.setattr(google, "_jwks_client", FakeJwks)
        return private

    def token(self, key: rsa.RSAPrivateKey, **overrides: Any) -> str:
        now = int(clock.utcnow().timestamp())
        claims = {
            "iss": "https://accounts.google.com",
            "aud": CLIENT_ID,
            "sub": "42",
            "email": "a@gmail.com",
            "email_verified": True,
            "nonce": "nonce-1",
            "iat": now,
            "exp": now + 3600,
            **overrides,
        }
        return jwt.encode(claims, key, algorithm="RS256")

    def test_valid_token(self, keys: rsa.RSAPrivateKey) -> None:
        identity = google.verify_id_token(self.token(keys), "nonce-1")
        assert (identity.subject, identity.email, identity.email_verified) == (
            "42",
            "a@gmail.com",
            True,
        )

    @pytest.mark.parametrize(
        "overrides",
        [
            {"aud": "autre-application"},
            {"iss": "https://pirate.example"},
            {"nonce": "rejoue"},
            {"exp": 1},
            {"email": None},
        ],
    )
    def test_rejected_tokens(self, keys: rsa.RSAPrivateKey, overrides: dict[str, Any]) -> None:
        with pytest.raises(google.GoogleError):
            google.verify_id_token(self.token(keys, **overrides), "nonce-1")

    def test_wrong_signature(self, keys: rsa.RSAPrivateKey) -> None:
        other = rsa.generate_private_key(public_exponent=65537, key_size=2048)
        with pytest.raises(google.GoogleError):
            google.verify_id_token(self.token(other), "nonce-1")

    def test_exchange_code_posts_pkce_verifier(
        self, keys: rsa.RSAPrivateKey, monkeypatch: pytest.MonkeyPatch
    ) -> None:
        sent: dict[str, Any] = {}

        def fake_post(url: str, data: dict[str, str]) -> dict[str, Any]:
            sent.update(url=url, **data)
            return {"id_token": self.token(keys), "access_token": "ignoré"}

        monkeypatch.setattr(google, "_post_form", fake_post)
        flow = google.FlowState(state="s", nonce="nonce-1", verifier="v" * 60, accept_terms=True)
        assert google.exchange_code("le-code", flow).subject == "42"
        assert sent["url"] == google.TOKEN_ENDPOINT
        assert sent["code_verifier"] == "v" * 60 and sent["client_secret"] == "secret-de-test"
        monkeypatch.setattr(google, "_post_form", lambda url, data: {"error": "invalid_grant"})
        with pytest.raises(google.GoogleError):
            google.exchange_code("le-code", flow)

    def test_post_form_sends_urlencoded_body(self, monkeypatch: pytest.MonkeyPatch) -> None:
        captured: dict[str, Any] = {}

        class Answer:
            def __enter__(self) -> Answer:
                return self

            def __exit__(self, *args: object) -> None:
                return None

            def read(self) -> bytes:
                return b'{"id_token": "abc"}'

        def fake_urlopen(request: Any, timeout: int) -> Answer:
            captured.update(url=request.full_url, data=request.data, timeout=timeout)
            return Answer()

        monkeypatch.setattr(google.urllib.request, "urlopen", fake_urlopen)
        assert google._post_form(google.TOKEN_ENDPOINT, {"code": "a b"}) == {"id_token": "abc"}
        assert captured == {
            "url": google.TOKEN_ENDPOINT,
            "data": b"code=a+b",
            "timeout": google.HTTP_TIMEOUT_SECONDS,
        }
        assert google._jwks_client().uri == google.JWKS_URI

    def test_unreachable_google(self, monkeypatch: pytest.MonkeyPatch) -> None:
        def boom(*args: Any, **kwargs: Any) -> Any:
            raise OSError("réseau indisponible")

        monkeypatch.setattr(google.urllib.request, "urlopen", boom)
        with pytest.raises(google.GoogleError):
            google._post_form(google.TOKEN_ENDPOINT, {"a": "b"})

    def test_state_tampering(self, google_on: None) -> None:
        flow = google.new_flow(False)
        sealed = google.seal(flow)
        assert google.unseal(sealed, flow.state).verifier == flow.verifier
        for cookie, state in ((sealed[:-2] + "xx", flow.state), (sealed, "autre"), (None, "s")):
            with pytest.raises(google.GoogleError):
                google.unseal(cookie, state)


class TestAccountSettings:
    def test_profile_flags_and_unlink(
        self,
        client: TestClient,
        google_on: None,
        identity: dict[str, Any],
        db: Session,
        outbox: MemoryEmailSender,
    ) -> None:
        body = complete(client, ticket_of(run_flow(client, accept_terms=True))).json()
        headers = {"Authorization": f"Bearer {body['access_token']}"}
        me = client.get(f"{API}/users/me", headers=headers).json()
        assert me["google_linked"] is True and me["has_password"] is False
        # Sans mot de passe, dissocier Google rendrait le compte inaccessible.
        response = client.delete(f"{API}/users/me/google", headers=headers)
        assert response.status_code == 409
        assert response.json()["error"]["code"] == "password_required"

        user = db.scalar(select(User).where(User.email == "fara.rabe@gmail.com"))
        assert user is not None
        from app.core.security import hash_password

        user.password_hash = hash_password(PASSWORD)
        db.commit()
        outbox.outbox.clear()
        me = client.delete(f"{API}/users/me/google", headers=headers).json()
        assert me["google_linked"] is False and me["has_password"] is True
        assert [m.subject for m in outbox.outbox] == ["IOLTY — Connexion Google dissociée"]
        assert client.delete(f"{API}/users/me/google", headers=headers).status_code == 404
