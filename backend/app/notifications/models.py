"""Notifications affichées dans l'application."""

from __future__ import annotations

import uuid
from datetime import datetime

from sqlalchemy import CheckConstraint, ForeignKey, Index, String, Text, text
from sqlalchemy.orm import Mapped, mapped_column

from app.db.base import Base, UUIDPrimaryKey


class Notification(UUIDPrimaryKey, Base):
    """Événement métier adressé à une personne ; purgé après 90 jours."""

    __tablename__ = "notifications"
    __table_args__ = (
        CheckConstraint(
            "topic IN ('demand_updates', 'quote_updates', 'project_updates', 'account_updates')",
            name="topic_valid",
        ),
        # Chemin interne uniquement : une notification ne mène jamais vers un autre site.
        CheckConstraint("path ~ '^/[a-z]'", name="path_internal"),
        Index("ix_notifications_user_created", "user_id", "created_at"),
        Index("ix_notifications_unread", "user_id", postgresql_where=text("read_at IS NULL")),
    )

    user_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("users.id", ondelete="CASCADE"), nullable=False
    )
    topic: Mapped[str] = mapped_column(String(20), nullable=False)
    title: Mapped[str] = mapped_column(String(160), nullable=False)
    body: Mapped[str] = mapped_column(Text, nullable=False)
    path: Mapped[str] = mapped_column(String(255), nullable=False)
    created_at: Mapped[datetime] = mapped_column(nullable=False)
    read_at: Mapped[datetime | None]
