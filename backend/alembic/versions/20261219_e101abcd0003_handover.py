"""Réception, journal et versions du procès-verbal."""

import sqlalchemy as sa
from sqlalchemy.dialects.postgresql import JSONB
from alembic import op

revision = "e101abcd0003"
down_revision = "e101abcd0002"


def upgrade() -> None:
    op.add_column("projects", sa.Column("handover", JSONB, nullable=False, server_default="{}"))
    op.create_table(
        "handover_events",
        sa.Column(
            "project_id",
            sa.Uuid(),
            sa.ForeignKey("projects.id", ondelete="CASCADE"),
            primary_key=True,
        ),
        sa.Column("revision", sa.Integer(), primary_key=True),
        sa.Column("version", sa.Integer(), nullable=False),
        sa.Column(
            "actor_id", sa.Uuid(), sa.ForeignKey("users.id", ondelete="RESTRICT"), nullable=False
        ),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("action", sa.String(24), nullable=False),
        sa.Column("details", JSONB, nullable=False),
        sa.Column("pdf", sa.LargeBinary()),
        sa.Column("annex", sa.LargeBinary()),
    )
    op.create_index(
        "uq_handover_final",
        "handover_events",
        ["project_id", "version"],
        unique=True,
        postgresql_where=sa.text("action = 'final'"),
    )


def downgrade() -> None:
    op.drop_table("handover_events")
    op.drop_column("projects", "handover")
