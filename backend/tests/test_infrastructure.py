"""Infrastructure : envoi SMTP, IP derrière proxy, seed idempotent, limitation de débit, politique."""

from __future__ import annotations

from datetime import timedelta
from typing import Any, ClassVar

import pytest
from pydantic import SecretStr
from sqlalchemy import select
from sqlalchemy.orm import Session
from starlette.requests import Request

from app.auth import rate_limit
from app.auth.models import RateLimitEvent
from app.core import clock
from app.core.config import get_settings
from app.core.errors import AppError
from app.core.request_meta import client_info, client_ip
from app.notifications import email as email_module
from app.notifications.email import (
    ConsoleEmailSender,
    MemoryEmailSender,
    OutgoingEmail,
    SmtpEmailSender,
    get_email_sender,
)
from app.policy.models import SecurityPolicy
from app.policy.service import get_policy
from app.rbac.models import Role
from app.seed import seed

MESSAGE = OutgoingEmail(
    to="client@exemple.mg", subject="Bienvenue", text="Texte", html="<p>Texte</p>"
)


class FakeSmtp:
    """Remplace smtplib.SMTP / SMTP_SSL et enregistre les appels."""

    instances: ClassVar[list[FakeSmtp]] = []

    def __init__(self, host: str, port: int, timeout: int, **kwargs: Any) -> None:
        self.args = (host, port, timeout, kwargs)
        self.calls: list[str] = []
        self.sent: Any = None
        FakeSmtp.instances.append(self)

    def __enter__(self) -> FakeSmtp:
        return self

    def __exit__(self, *exc: object) -> None:
        self.calls.append("quit")

    def starttls(self, context: object) -> None:
        self.calls.append("starttls")

    def login(self, user: str, password: str) -> None:
        self.calls.append(f"login:{user}:{len(password)}")

    def send_message(self, msg: Any) -> None:
        self.sent = msg
        self.calls.append("send")


@pytest.fixture
def email_logs(caplog: pytest.LogCaptureFixture) -> Any:
    """L'application coupe la propagation de ses journaux : on branche la capture directement."""
    email_module.logger.addHandler(caplog.handler)
    caplog.set_level("INFO", logger="iolty.email")
    yield caplog
    email_module.logger.removeHandler(caplog.handler)


@pytest.fixture
def fake_smtp(monkeypatch: pytest.MonkeyPatch) -> type[FakeSmtp]:
    FakeSmtp.instances = []
    monkeypatch.setattr(email_module.smtplib, "SMTP", FakeSmtp)
    monkeypatch.setattr(email_module.smtplib, "SMTP_SSL", FakeSmtp)
    return FakeSmtp


class TestSmtp:
    def test_plain_smtp_multipart(
        self, fake_smtp: type[FakeSmtp], monkeypatch: pytest.MonkeyPatch
    ) -> None:
        settings = get_settings()
        monkeypatch.setattr(settings, "smtp_use_ssl", False)
        monkeypatch.setattr(settings, "smtp_starttls", False)
        monkeypatch.setattr(settings, "smtp_username", None)
        SmtpEmailSender().send(MESSAGE)
        smtp = fake_smtp.instances[0]
        assert smtp.args[:2] == (settings.smtp_host, settings.smtp_port)
        assert smtp.args[3] == {}
        assert smtp.calls == ["send", "quit"]
        assert smtp.sent["To"] == "client@exemple.mg"
        assert smtp.sent["Subject"] == "Bienvenue"
        assert [part.get_content_type() for part in smtp.sent.iter_parts()] == [
            "text/plain",
            "text/html",
        ]

    def test_starttls_and_login(
        self, fake_smtp: type[FakeSmtp], monkeypatch: pytest.MonkeyPatch
    ) -> None:
        settings = get_settings()
        monkeypatch.setattr(settings, "smtp_use_ssl", False)
        monkeypatch.setattr(settings, "smtp_starttls", True)
        monkeypatch.setattr(settings, "smtp_username", "iolty")
        monkeypatch.setattr(settings, "smtp_password", SecretStr("mot-de-passe-smtp"))
        SmtpEmailSender().send(MESSAGE)
        # La connexion chiffrée précède l'authentification ; le mot de passe n'apparaît pas.
        assert fake_smtp.instances[0].calls == ["starttls", "login:iolty:17", "send", "quit"]

    def test_implicit_tls(self, fake_smtp: type[FakeSmtp], monkeypatch: pytest.MonkeyPatch) -> None:
        settings = get_settings()
        monkeypatch.setattr(settings, "smtp_use_ssl", True)
        monkeypatch.setattr(settings, "smtp_starttls", False)
        monkeypatch.setattr(settings, "smtp_username", None)
        SmtpEmailSender().send(MESSAGE)
        assert "context" in fake_smtp.instances[0].args[3]

    def test_deliver_swallows_failures(
        self, monkeypatch: pytest.MonkeyPatch, email_logs: Any
    ) -> None:
        class Broken:
            def send(self, message: OutgoingEmail) -> None:
                raise ConnectionRefusedError("smtp indisponible")

        monkeypatch.setattr(email_module, "get_email_sender", Broken)
        email_module.deliver(MESSAGE)  # ne lève pas
        assert "Échec d'envoi d'email (Bienvenue)" in email_logs.text

    def test_backend_selection(self, monkeypatch: pytest.MonkeyPatch, email_logs: Any) -> None:
        settings = get_settings()
        factory = get_email_sender.__wrapped__
        for backend, expected in (
            ("memory", MemoryEmailSender),
            ("console", ConsoleEmailSender),
            ("smtp", SmtpEmailSender),
        ):
            monkeypatch.setattr(settings, "email_backend", backend)
            assert isinstance(factory(), expected)
        ConsoleEmailSender().send(MESSAGE)
        # La console ne journalise que le destinataire et le sujet, jamais le contenu (liens à jeton).
        assert "Bienvenue" in email_logs.text and "Texte" not in email_logs.text


def _request(peer: str | None, headers: dict[str, str] | None = None) -> Request:
    scope: dict[str, Any] = {
        "type": "http",
        "method": "GET",
        "path": "/",
        "headers": [(k.lower().encode(), v.encode()) for k, v in (headers or {}).items()],
        "client": (peer, 1234) if peer else None,
    }
    return Request(scope)


class TestClientIp:
    def test_direct_connection_ignores_forwarded_header(
        self, monkeypatch: pytest.MonkeyPatch
    ) -> None:
        monkeypatch.setattr(get_settings(), "trusted_proxies", [])
        request = _request("203.0.113.9", {"X-Forwarded-For": "1.2.3.4"})
        assert client_ip(request) == "203.0.113.9"

    def test_trusted_proxy_chain(self, monkeypatch: pytest.MonkeyPatch) -> None:
        monkeypatch.setattr(get_settings(), "trusted_proxies", ["10.0.0.2", "10.0.0.3"])
        forged = "6.6.6.6, 198.51.100.7, 10.0.0.3"
        assert client_ip(_request("10.0.0.2", {"X-Forwarded-For": forged})) == "198.51.100.7"
        # Uniquement des proxys de confiance : on retombe sur le pair.
        assert client_ip(_request("10.0.0.2", {"X-Forwarded-For": "10.0.0.3"})) == "10.0.0.2"
        # Valeur invalide : ignorée.
        assert client_ip(_request("10.0.0.2", {"X-Forwarded-For": "pas-une-ip"})) is None

    def test_trusted_proxy_networks(self, monkeypatch: pytest.MonkeyPatch) -> None:
        # Réseau Docker : l'adresse du proxy n'est pas connue à l'avance.
        monkeypatch.setattr(get_settings(), "trusted_proxies", ["172.16.0.0/12", "::1"])
        headers = {"X-Forwarded-For": "198.51.100.7, 172.18.0.5"}
        assert client_ip(_request("172.18.0.4", headers)) == "198.51.100.7"
        assert client_ip(_request("::1", {"X-Forwarded-For": "198.51.100.8"})) == "198.51.100.8"
        # Pair hors du réseau de confiance : l'en-tête est ignoré.
        assert client_ip(_request("192.0.2.1", headers)) == "192.0.2.1"

    def test_missing_peer_and_user_agent(self) -> None:
        info = client_info(_request(None))
        assert info.ip is None and info.user_agent is None
        assert (info.device, info.browser) == ("Appareil inconnu", "Inconnu")

    def test_mobile_user_agent(self) -> None:
        ua = (
            "Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 "
            "(KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1"
        )
        info = client_info(_request("203.0.113.9", {"User-Agent": ua}))
        assert info.device.startswith("Mobile · iOS")
        assert info.browser.startswith("Mobile Safari")
        assert len(info.fingerprint) == 64


class TestSeed:
    def test_idempotent_and_preserves_admin_choices(self, db: Session) -> None:
        engineer = db.scalar(select(Role).where(Role.code == "ENGINEER"))
        assert engineer is not None
        engineer.mfa_required = False
        engineer.permissions = engineer.permissions[:1]
        kept = engineer.permission_codes
        policy = db.get(SecurityPolicy, 1)
        assert policy is not None
        db.delete(policy)
        db.flush()

        seed(db)
        seed(db)

        db.refresh(engineer)
        assert engineer.mfa_required is False and engineer.permission_codes == kept
        assert db.get(SecurityPolicy, 1) is not None
        codes = [r.code for r in db.scalars(select(Role).where(Role.is_system.is_(True)))]
        assert sorted(codes) == sorted(set(codes))

    def test_policy_fallback_when_missing(self, db: Session) -> None:
        policy = db.get(SecurityPolicy, 1)
        assert policy is not None
        db.delete(policy)
        db.flush()
        fallback = get_policy(db)
        assert fallback.id == 1 and db.get(SecurityPolicy, 1) is fallback


class TestRateLimit:
    def test_limit_retry_after_and_purge(
        self, db: Session, monkeypatch: pytest.MonkeyPatch
    ) -> None:
        monkeypatch.setattr(get_settings(), "rate_limit_enabled", True)
        window = timedelta(minutes=10)
        for _ in range(2):
            rate_limit.hit(db, "test:cle", limit=2, window=window)
        with pytest.raises(AppError) as excinfo:
            rate_limit.hit(db, "test:cle", limit=2, window=window)
        assert excinfo.value.status_code == 429
        retry = int(excinfo.value.headers["Retry-After"])
        assert 1 <= retry <= 600
        clock.shift(timedelta(minutes=11))
        rate_limit.hit(db, "test:cle", limit=2, window=window)  # fenêtre écoulée
        assert rate_limit.purge_older_than(db, timedelta(minutes=5)) == 2

    def test_disabled(self, db: Session, monkeypatch: pytest.MonkeyPatch) -> None:
        monkeypatch.setattr(get_settings(), "rate_limit_enabled", False)
        for _ in range(5):
            rate_limit.hit(db, "test:off", limit=1, window=timedelta(minutes=1))
        assert db.scalar(select(RateLimitEvent).where(RateLimitEvent.key == "test:off")) is None


def test_sendpulse(monkeypatch: pytest.MonkeyPatch) -> None:
    settings = get_settings()
    monkeypatch.setattr(settings, "sendpulse_client_id", "client")
    monkeypatch.setattr(settings, "sendpulse_client_secret", SecretStr("secret"))
    sender = email_module.SendPulseEmailSender()
    calls = []

    def post(path: str, payload: dict[str, Any], token: str = "") -> dict[str, Any]:
        calls.append(path)
        if path == "/oauth/access_token":
            assert payload["client_secret"] == "secret"
            return {"access_token": "access", "expires_in": 3600}
        assert token == "access"
        assert payload["email"]["html"] == "w6k="
        return {"result": len(calls) == 2}

    monkeypatch.setattr(sender, "_post", post)
    message = email_module.OutgoingEmail("test@example.org", "Test", "é", "é")
    sender.send(message)
    with pytest.raises(RuntimeError, match="refusé"):
        sender.send(message)
    assert calls == ["/oauth/access_token", "/smtp/emails", "/smtp/emails"]


def test_email_template_escapes_all_dynamic_content() -> None:
    from app.notifications.templates import Action, render

    url = "https://example.org/projets?vue=1&jour=2"
    email = render(
        MESSAGE.to,
        "Étude <maison>",
        "Zoé & Léo",
        ["<b>Visite</b>"],
        Action("Voir l'étude", url),
        footer="A & B",
    )
    assert "Étude &lt;maison&gt;" in email.html
    assert "Zoé &amp; Léo" in email.html and "A &amp; B" in email.html
    assert "&lt;b&gt;Visite&lt;/b&gt;" in email.html
    assert "Voir l&#x27;étude" in email.html and "vue=1&amp;jour=2" in email.html
    assert url in email.text and "Zoé & Léo" in email.text
    assert "<a " not in render(MESSAGE.to, "Alerte", None, ["Information"]).html


def test_smtp_reconnects_before_sending_only_once(
    fake_smtp: type[FakeSmtp], monkeypatch: pytest.MonkeyPatch
) -> None:
    from unittest.mock import Mock

    connection = fake_smtp("localhost", 1025, 10)
    monkeypatch.setattr(get_settings(), "smtp_use_ssl", False)
    monkeypatch.setattr(email_module.time, "sleep", lambda _: None)
    factory = Mock(side_effect=[ConnectionRefusedError(), connection])
    monkeypatch.setattr(email_module.smtplib, "SMTP", factory)
    SmtpEmailSender().send(MESSAGE)
    assert factory.call_count == 2
    assert connection.calls.count("send") == 1


@pytest.mark.parametrize(
    "overrides",
    [
        {"frontend_url": "http://example.org"},
        {"cors_origins": ["*"]},
        {"cors_origins": ["https://*.example.org"]},
        {"smtp_starttls": True, "smtp_use_ssl": True},
        {"smtp_username": "client"},
        {"smtp_username": "client", "smtp_password": "example"},
    ],
)
def test_production_settings_reject_invalid_origins_and_smtp(overrides: dict[str, Any]) -> None:
    from app.core.config import Settings

    values = get_settings().model_dump()
    values.update(
        environment="production",
        frontend_url="https://example.org",
        cookie_secure=True,
        email_backend="smtp",
        smtp_username=None,
        smtp_password=None,
        smtp_use_ssl=False,
        smtp_starttls=False,
    )
    Settings.model_validate(values)
    with pytest.raises(ValueError):
        Settings.model_validate({**values, **overrides})


def test_local_docker_mailpit_configuration() -> None:
    from app.core.config import Settings

    values = get_settings().model_dump()
    values.update(
        environment="production",
        frontend_url="http://localhost:8080",
        cookie_secure=True,
        email_backend="smtp",
        smtp_host="mailpit",
        smtp_username="",
        smtp_password="",
        smtp_starttls=False,
        smtp_use_ssl=False,
    )
    Settings.model_validate(values)
    with pytest.raises(ValueError, match="HTTPS"):
        Settings.model_validate({**values, "cors_origins": ["http://localhost:8080"]})
