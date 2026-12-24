"""Journal d'audit des actions sensibles."""

from __future__ import annotations

import uuid
from typing import Any

from sqlalchemy import ForeignKey, Index, String
from sqlalchemy.dialects.postgresql import INET, JSONB
from sqlalchemy.orm import Mapped, mapped_column

from app.db.base import Base, CreatedAt, UUIDPrimaryKey


class AuditLog(UUIDPrimaryKey, CreatedAt, Base):
    __tablename__ = "journaux_audit"
    __table_args__ = (
        Index("ix_audit_logs_created_at", "date_creation"),
        Index("ix_audit_logs_action_created", "action", "date_creation"),
        Index("ix_audit_logs_actor_created", "id_acteur", "date_creation"),
        Index("ix_audit_logs_target", "type_cible", "id_cible"),
    )

    actor_id: Mapped[uuid.UUID | None] = mapped_column(
        "id_acteur", ForeignKey("utilisateurs.id", ondelete="SET NULL")
    )
    action: Mapped[str] = mapped_column(String(60), nullable=False)
    target_type: Mapped[str | None] = mapped_column("type_cible", String(40))
    target_id: Mapped[uuid.UUID | None] = mapped_column("id_cible")
    ip_address: Mapped[str | None] = mapped_column("adresse_ip", INET)
    user_agent: Mapped[str | None] = mapped_column("agent_utilisateur", String(512))
    details: Mapped[dict[str, Any]] = mapped_column(JSONB, nullable=False, server_default="{}")
