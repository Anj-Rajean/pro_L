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
            "theme IN ('demand_updates', 'quote_updates', 'project_updates', 'account_updates')",
            name="topic_valid",
        ),
        # Chemin interne uniquement : une notification ne mène jamais vers un autre site.
        CheckConstraint("chemin ~ '^/[a-z]'", name="path_internal"),
        Index("ix_notifications_user_created", "id_utilisateur", "date_creation"),
        Index(
            "ix_notifications_unread",
            "id_utilisateur",
            postgresql_where=text("date_lecture IS NULL"),
        ),
    )

    user_id: Mapped[uuid.UUID] = mapped_column(
        "id_utilisateur", ForeignKey("utilisateurs.id", ondelete="CASCADE"), nullable=False
    )
    topic: Mapped[str] = mapped_column("theme", String(20), nullable=False)
    title: Mapped[str] = mapped_column("titre", String(160), nullable=False)
    body: Mapped[str] = mapped_column("corps", Text, nullable=False)
    path: Mapped[str] = mapped_column("chemin", String(255), nullable=False)
    created_at: Mapped[datetime] = mapped_column("date_creation", nullable=False)
    read_at: Mapped[datetime | None] = mapped_column("date_lecture")
