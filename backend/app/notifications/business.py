"""Notifications de suivi métier, envoyées selon les préférences de chaque destinataire."""

from __future__ import annotations

from typing import Literal

from sqlalchemy.orm import Session

from app.notifications.service import Notifier
from app.users.models import NotificationPreference, User

Topic = Literal["demand_updates", "quote_updates", "project_updates"]


def notify(
    db: Session,
    notifier: Notifier,
    user: User | None,
    topic: Topic,
    subject: str,
    sentence: str,
    path: str,
) -> None:
    if user is None or not user.is_active:
        return
    prefs = db.get(NotificationPreference, user.id)
    if prefs is not None and not getattr(prefs, topic):
        return
    notifier.business_update(user.email, user.first_name, subject, sentence, path)
