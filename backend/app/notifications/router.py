"""Notifications de l'utilisateur connecté : chacun ne voit et ne modifie que les siennes."""

from __future__ import annotations

import uuid
from datetime import datetime
from typing import Annotated

from fastapi import APIRouter, Query
from pydantic import BaseModel, ConfigDict
from sqlalchemy import func, select, update

from app.auth.deps import Auth, DbSession
from app.core import clock
from app.core.errors import not_found
from app.notifications.models import Notification

router = APIRouter(prefix="/notifications", tags=["Notifications"])


class NotificationOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    topic: str
    title: str
    body: str
    path: str
    created_at: datetime
    read_at: datetime | None


class NotificationListOut(BaseModel):
    items: list[NotificationOut]
    total: int
    unread: int


def _list(
    db: DbSession, user_id: uuid.UUID, page: int, page_size: int, unread_only: bool
) -> NotificationListOut:
    mine = Notification.user_id == user_id
    unread = db.scalar(
        select(func.count()).select_from(Notification).where(mine, Notification.read_at.is_(None))
    )
    stmt = select(Notification).where(mine)
    if unread_only:
        stmt = stmt.where(Notification.read_at.is_(None))
        total = unread
    else:
        total = db.scalar(select(func.count()).select_from(Notification).where(mine))
    rows = db.scalars(
        stmt.order_by(Notification.created_at.desc(), Notification.id)
        .offset((page - 1) * page_size)
        .limit(page_size)
    )
    return NotificationListOut(
        items=[NotificationOut.model_validate(n) for n in rows],
        total=total or 0,
        unread=unread or 0,
    )


@router.get("", response_model=NotificationListOut, summary="Mes notifications")
def list_notifications(
    auth: Auth,
    db: DbSession,
    page: Annotated[int, Query(ge=1, le=1000)] = 1,
    page_size: Annotated[int, Query(ge=1, le=50)] = 20,
    unread_only: bool = False,
) -> NotificationListOut:
    return _list(db, auth.user.id, page, page_size, unread_only)


@router.post("/read-all", status_code=204, summary="Tout marquer comme lu")
def read_all(auth: Auth, db: DbSession) -> None:
    db.execute(
        update(Notification)
        .where(Notification.user_id == auth.user.id, Notification.read_at.is_(None))
        .values(read_at=clock.utcnow())
    )
    db.commit()


@router.post("/{notification_id}/read", status_code=204, summary="Marquer comme lue")
def read_one(notification_id: uuid.UUID, auth: Auth, db: DbSession) -> None:
    item = db.get(Notification, notification_id)
    if item is None or item.user_id != auth.user.id:
        raise not_found("Notification introuvable.")
    if item.read_at is None:
        item.read_at = clock.utcnow()
        db.commit()
