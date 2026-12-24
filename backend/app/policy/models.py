"""Politique de sécurité configurable par l'administrateur (ligne unique)."""

from __future__ import annotations

from sqlalchemy import Boolean, CheckConstraint, Integer, text
from sqlalchemy.orm import Mapped, mapped_column

from app.db.base import Base, Timestamps


class SecurityPolicy(Timestamps, Base):
    __tablename__ = "politique_securite"
    __table_args__ = (
        CheckConstraint("id = 1", name="singleton"),
        CheckConstraint(
            "longueur_minimale_mot_de_passe BETWEEN 10 AND 64", name="password_min_length"
        ),
        CheckConstraint("seuil_blocage BETWEEN 3 AND 20", name="lockout_threshold"),
        CheckConstraint("duree_blocage_minutes BETWEEN 1 AND 1440", name="lockout_minutes"),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True, default=1)
    password_min_length: Mapped[int] = mapped_column(
        "longueur_minimale_mot_de_passe", Integer, nullable=False, server_default="12"
    )
    lockout_threshold: Mapped[int] = mapped_column(
        "seuil_blocage", Integer, nullable=False, server_default="5"
    )
    lockout_minutes: Mapped[int] = mapped_column(
        "duree_blocage_minutes", Integer, nullable=False, server_default="15"
    )
    require_email_verification: Mapped[bool] = mapped_column(
        "exiger_verification_courriel", Boolean, nullable=False, server_default=text("true")
    )
    notify_new_device: Mapped[bool] = mapped_column(
        "notifier_nouvel_appareil", Boolean, nullable=False, server_default=text("true")
    )
