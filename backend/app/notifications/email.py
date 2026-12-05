"""Abstraction d'envoi d'emails : SMTP (Mailpit en dev), mémoire (tests), console."""

from __future__ import annotations

import logging
import smtplib
import ssl
from dataclasses import dataclass, field
from email.message import EmailMessage
from email.utils import make_msgid
from functools import lru_cache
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
        with smtp_cls(settings.smtp_host, settings.smtp_port, timeout=10, **kwargs) as smtp:  # type: ignore[arg-type]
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
    if backend == "memory":
        return MemoryEmailSender()
    if backend == "console":
        return ConsoleEmailSender()
    return SmtpEmailSender()


def deliver(message: OutgoingEmail) -> None:
    """Envoi tolérant : une panne SMTP ne doit ni bloquer ni révéler d'information à l'appelant."""
    try:
        get_email_sender().send(message)
    except Exception:  # pragma: no cover - dépend de l'infrastructure
        logger.exception("Échec d'envoi d'email (%s)", message.subject)
