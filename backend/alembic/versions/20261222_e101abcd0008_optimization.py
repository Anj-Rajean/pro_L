"""Capacité du chantier, référence de livraison et recommandations groupées."""

import sqlalchemy as sa
from sqlalchemy.dialects.postgresql import JSONB

from alembic import op

revision = "e101abcd0008"
down_revision = "e101abcd0007"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        "assignment_scenarios",
        sa.Column("id", sa.UUID, primary_key=True),
        sa.Column("author_id", sa.UUID, sa.ForeignKey("users.id", ondelete="SET NULL")),
        sa.Column("applied_by_id", sa.UUID, sa.ForeignKey("users.id", ondelete="SET NULL")),
        sa.Column(
            "created_at", sa.DateTime(timezone=True), nullable=False, server_default=sa.func.now()
        ),
        sa.Column("applied_at", sa.DateTime(timezone=True)),
        *(sa.Column(name, JSONB, nullable=False) for name in ("snapshot", "result")),
    )

    op.add_column("projects", sa.Column("baseline_end_date", sa.Date))
    op.add_column("projects", sa.Column("workforce_capacity", sa.Integer))
    op.execute("""
        UPDATE projects p SET workforce_capacity = (
            SELECT (resources->>'workers')::integer FROM predictions
            WHERE project_id = p.id AND status = 'validee'
            AND resources->>'workers' ~ '^[1-9][0-9]{0,3}$'
            ORDER BY reviewed_at DESC NULLS LAST LIMIT 1
        )
    """)


def downgrade() -> None:
    op.drop_column("projects", "workforce_capacity")
    op.drop_column("projects", "baseline_end_date")
    op.drop_table("assignment_scenarios")
