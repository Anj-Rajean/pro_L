"""Estimations de tâche et d’étape conservées dans le projet.

Revision ID: b61cd9842fa0
Revises: a493e7210bb8
"""

import sqlalchemy as sa
from sqlalchemy.dialects import postgresql

from alembic import op

revision = "b61cd9842fa0"
down_revision = "a493e7210bb8"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        "project_estimates",
        sa.Column("id", sa.UUID(), primary_key=True),
        sa.Column(
            "created_at", sa.DateTime(timezone=True), nullable=False, server_default=sa.func.now()
        ),
        sa.Column(
            "updated_at", sa.DateTime(timezone=True), nullable=False, server_default=sa.func.now()
        ),
        sa.Column(
            "project_id",
            sa.UUID(),
            sa.ForeignKey("projects.id", ondelete="CASCADE"),
            nullable=False,
        ),
        sa.Column("task_id", sa.UUID(), sa.ForeignKey("tasks.id", ondelete="SET NULL")),
        sa.Column("stage_id", sa.UUID(), sa.ForeignKey("project_stages.id", ondelete="SET NULL")),
        sa.Column("kind", sa.String(5), nullable=False),
        sa.Column("target_name", sa.String(160), nullable=False),
        sa.Column("parameters", postgresql.JSONB(), nullable=False),
        sa.Column("result", postgresql.JSONB(), nullable=False),
        sa.Column("context", postgresql.JSONB(), nullable=False),
        sa.Column("model_version", sa.String(255), nullable=False),
        sa.Column("status", sa.String(8), nullable=False),
        sa.Column("author_id", sa.UUID(), sa.ForeignKey("users.id", ondelete="SET NULL")),
        sa.Column("applied_by_id", sa.UUID(), sa.ForeignKey("users.id", ondelete="SET NULL")),
        sa.Column("applied_at", sa.DateTime(timezone=True)),
        sa.Column("retained", postgresql.JSONB()),
        sa.CheckConstraint(
            "kind IN ('task', 'stage')", name=op.f("ck_project_estimates_kind_valid")
        ),
        sa.CheckConstraint(
            "status IN ('proposed', 'applied')", name=op.f("ck_project_estimates_status_valid")
        ),
    )
    op.create_index("ix_project_estimates_project_id", "project_estimates", ["project_id"])


def downgrade() -> None:
    op.drop_table("project_estimates")
