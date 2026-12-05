"""Politique de sécurité configurable par l'administrateur (ligne unique)."""

from __future__ import annotations

from sqlalchemy import Boolean, CheckConstraint, Integer, text
from sqlalchemy.orm import Mapped, mapped_column

from app.db.base import Base, Timestamps


class SecurityPolicy(Timestamps, Base):
    __tablename__ = "security_policy"
    __table_args__ = (
        CheckConstraint("id = 1", name="singleton"),
        CheckConstraint("password_min_length BETWEEN 10 AND 64", name="password_min_length"),
        CheckConstraint("lockout_threshold BETWEEN 3 AND 20", name="lockout_threshold"),
        CheckConstraint("lockout_minutes BETWEEN 1 AND 1440", name="lockout_minutes"),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True, default=1)
    password_min_length: Mapped[int] = mapped_column(Integer, nullable=False, server_default="12")
    lockout_threshold: Mapped[int] = mapped_column(Integer, nullable=False, server_default="5")
    lockout_minutes: Mapped[int] = mapped_column(Integer, nullable=False, server_default="15")
    require_email_verification: Mapped[bool] = mapped_column(
        Boolean, nullable=False, server_default=text("true")
    )
    notify_new_device: Mapped[bool] = mapped_column(
        Boolean, nullable=False, server_default=text("true")
    )
