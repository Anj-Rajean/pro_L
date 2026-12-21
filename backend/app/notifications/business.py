"""Notifications de suivi métier : toujours dans l'application, par email selon les préférences.

À appeler avant le commit : la notification est enregistrée avec l'action qui la déclenche. Les
emails partent après la réponse, donc jamais si l'enregistrement échoue.
"""

from __future__ import annotations

from typing import Literal

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core import clock
from app.notifications.models import Notification
from app.notifications.service import Notifier
from app.rbac.models import Permission, Role
from app.users.models import NotificationPreference, User

Topic = Literal["demand_updates", "quote_updates", "project_updates"]
InAppTopic = Topic | Literal["account_updates"]


def in_app(
    db: Session, user: User, topic: InAppTopic, subject: str, sentence: str, path: str
) -> None:
    db.add(
        Notification(
            user_id=user.id,
            topic=topic,
            title=subject,
            body=sentence,
            path=path,
            created_at=clock.utcnow(),
        )
    )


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
    in_app(db, user, topic, subject, sentence, path)
    prefs = db.get(NotificationPreference, user.id)
    if prefs is not None and not getattr(prefs, topic):
        return
    notifier.business_update(user.email, user.first_name, subject, sentence, path)


def notify_holders(
    db: Session, permission: str, topic: Topic, subject: str, sentence: str, path: str
) -> None:
    """Prévient dans l'application les comptes actifs qui détiennent la permission."""
    holders = db.scalars(
        select(User)
        .join(Role, Role.id == User.role_id)
        .where(User.status == "active", Role.permissions.any(Permission.code == permission))
    )
    for user in holders.all():
        in_app(db, user, topic, subject, sentence, path)
