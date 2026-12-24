"""Historique des simulations RCPSP et de leur validation."""

import sqlalchemy as sa
from sqlalchemy.dialects.postgresql import JSONB

from alembic import op

revision = "e101abcd0007"
down_revision = "e101abcd0006"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        "planning_scenarios",
        sa.Column("id", sa.UUID, primary_key=True),
        sa.Column(
            "project_id", sa.UUID, sa.ForeignKey("projects.id", ondelete="CASCADE"), nullable=False
        ),
        sa.Column("author_id", sa.UUID, sa.ForeignKey("users.id", ondelete="SET NULL")),
        sa.Column("applied_by_id", sa.UUID, sa.ForeignKey("users.id", ondelete="SET NULL")),
        sa.Column(
            "created_at", sa.DateTime(timezone=True), nullable=False, server_default=sa.func.now()
        ),
        sa.Column("applied_at", sa.DateTime(timezone=True)),
        *(sa.Column(name, JSONB, nullable=False) for name in ("snapshot", "parameters", "result")),
    )
    op.create_index("ix_planning_scenarios_project_id", "planning_scenarios", ["project_id"])


def downgrade() -> None:
    op.drop_table("planning_scenarios")
