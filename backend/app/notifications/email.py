"""Abstraction d'envoi d'emails : SMTP (Mailpit en dev), mémoire (tests), console."""

from __future__ import annotations

import base64
import json
import logging
import smtplib
import ssl
import time
from dataclasses import dataclass, field
from email.message import EmailMessage
from email.utils import make_msgid, parseaddr
from functools import lru_cache
from http.client import HTTPSConnection
from threading import Lock
from typing import Protocol

from app.core.config import get_settings

logger = logging.getLogger("iolty.email")


@dataclass(frozen=True)
class OutgoingEmail:
    to: str
    subject: str
    text: str
    html: str


class EmailSender(Protocol):
    def send(self, message: OutgoingEmail) -> None: ...


class SmtpEmailSender:
    def send(self, message: OutgoingEmail) -> None:
        settings = get_settings()
        msg = EmailMessage()
        msg["From"] = settings.email_from
        msg["To"] = message.to
        msg["Subject"] = message.subject
        msg["Message-ID"] = make_msgid(domain="iolty")
        msg.set_content(message.text)
        msg.add_alternative(message.html, subtype="html")
        context = ssl.create_default_context()
        smtp_cls = smtplib.SMTP_SSL if settings.smtp_use_ssl else smtplib.SMTP
        kwargs = {"context": context} if settings.smtp_use_ssl else {}

        # Réessayer seulement la connexion. Après l’envoi, le serveur peut déjà
        # avoir accepté le message même si la confirmation ne nous parvient pas.
        def connect() -> smtplib.SMTP:
            return smtp_cls(settings.smtp_host, settings.smtp_port, timeout=10, **kwargs)  # type: ignore[arg-type]

        try:
            connection = connect()
        except (ConnectionRefusedError, TimeoutError):
            time.sleep(1)
            connection = connect()
        with connection as smtp:
            if settings.smtp_starttls:
                smtp.starttls(context=context)
            if settings.smtp_username and settings.smtp_password:
                smtp.login(settings.smtp_username, settings.smtp_password.get_secret_value())
            smtp.send_message(msg)


@dataclass
class MemoryEmailSender:
    outbox: list[OutgoingEmail] = field(default_factory=list)

    def send(self, message: OutgoingEmail) -> None:
        self.outbox.append(message)


class ConsoleEmailSender:
    def send(self, message: OutgoingEmail) -> None:
        logger.info("Email (console) à %s : %s", message.to, message.subject)


@lru_cache
def get_email_sender() -> EmailSender:
    backend = get_settings().email_backend
    if backend == "sendpulse":
        return SendPulseEmailSender()
    if backend == "memory":
        return MemoryEmailSender()
    if backend == "console":
        return ConsoleEmailSender()
    return SmtpEmailSender()


def deliver(message: OutgoingEmail) -> None:
    """Envoi tolérant : une panne SMTP ne doit ni bloquer ni révéler d'information à l'appelant."""
    try:
        get_email_sender().send(message)
    except Exception:
        logger.exception("Échec d'envoi d'email (%s)", message.subject)


class SendPulseEmailSender:
    def __init__(self) -> None:
        self._lock = Lock()
        self._token: str | None = None
        self._expires = 0.0

    @staticmethod
    def _post(path: str, payload: dict[str, object], token: str | None = None) -> dict[str, object]:
        headers = {"Content-Type": "application/json"}
        if token:
            headers["Authorization"] = f"Bearer {token}"
        conn = HTTPSConnection("api.sendpulse.com", timeout=10)
        try:
            conn.request("POST", path, json.dumps(payload), headers)
            response = conn.getresponse()
            if not 200 <= response.status < 300:
                raise RuntimeError(f"SendPulse {path} HTTP {response.status}")
            data = json.loads(response.read())
            if not isinstance(data, dict):
                raise ValueError("Réponse SendPulse invalide")
            return data
        finally:
            conn.close()

    def _access_token(self) -> str:
        with self._lock:
            if self._token is None or time.monotonic() >= self._expires:
                settings = get_settings()
                secret = settings.sendpulse_client_secret
                if not secret:
                    raise ValueError("Secret SendPulse manquant")
                data = self._post(
                    "/oauth/access_token",
                    {
                        "grant_type": "client_credentials",
                        "client_id": settings.sendpulse_client_id,
                        "client_secret": secret.get_secret_value(),
                    },
                )
                token = data["access_token"]
                if not isinstance(token, str) or not token:
                    raise ValueError("Jeton SendPulse invalide")
                self._expires = time.monotonic() + int(str(data["expires_in"])) - 30
                self._token = token
            return self._token

    def send(self, message: OutgoingEmail) -> None:
        name, address = parseaddr(get_settings().email_from)
        email = {
            "from": {"email": address, "name": name},
            "to": [{"email": message.to}],
            "subject": message.subject,
            "text": message.text,
            "html": base64.b64encode(message.html.encode()).decode(),
        }
        result = self._post("/smtp/emails", {"email": email}, self._access_token())
        if not result.get("result"):
            raise RuntimeError("Envoi refusé par SendPulse")
