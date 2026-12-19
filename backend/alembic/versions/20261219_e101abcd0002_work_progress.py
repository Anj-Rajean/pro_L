"""Périmètre des travaux, planning de référence, relevés et main-d’œuvre."""

import sqlalchemy as sa
from alembic import op

revision = "e101abcd0002"
down_revision = "e101abcd0001"
branch_labels = None
depends_on = None


def upgrade() -> None:
    for table in ("project_stages", "tasks"):
        op.add_column(
            table, sa.Column("work_kind", sa.String(16), nullable=False, server_default="work")
        )
    op.add_column("project_stages", sa.Column("description", sa.Text()))
    op.add_column("tasks", sa.Column("archive_reason", sa.String(500)))
    op.add_column(
        "tasks",
        sa.Column("quote_line_id", sa.UUID(), sa.ForeignKey("quote_lines.id", ondelete="RESTRICT")),
    )
    op.add_column("tasks", sa.Column("baseline_days", sa.Numeric(6, 2)))
    op.add_column("tasks", sa.Column("baseline_start", sa.Date()))
    op.add_column("tasks", sa.Column("baseline_end", sa.Date()))
    op.add_column("tasks", sa.Column("target_quantity", sa.Numeric(14, 3)))
    op.add_column("tasks", sa.Column("unit", sa.String(20)))
    op.add_column("tasks", sa.Column("validated_at", sa.DateTime(timezone=True)))
    for table in ("tasks", "progress_updates"):
        op.add_column(table, sa.Column("measured_quantity", sa.Numeric(14, 3)))
    for field in ("validated", "verified"):
        op.add_column(
            "progress_updates",
            sa.Column(field, sa.Boolean(), nullable=False, server_default=sa.false()),
        )
    op.add_column("progress_updates", sa.Column("source", sa.String(200)))
    op.create_table(
        "labor_assignments",
        sa.Column("id", sa.UUID(), primary_key=True),
        sa.Column(
            "task_id",
            sa.UUID(),
            sa.ForeignKey("tasks.id", ondelete="RESTRICT"),
            nullable=False,
            index=True,
        ),
        sa.Column("worker", sa.String(100), nullable=False),
        sa.Column("qualification", sa.String(100), nullable=False),
        sa.Column("unit", sa.String(8), nullable=False),
        sa.Column("planned", sa.Numeric(10, 2), nullable=False),
        sa.Column("actual", sa.Numeric(10, 2)),
        sa.Column("rate", sa.Numeric(14, 2), nullable=False),
        sa.Column("receipt", sa.String(120)),
        sa.Column(
            "created_at", sa.DateTime(timezone=True), nullable=False, server_default=sa.func.now()
        ),
        sa.Column(
            "updated_at", sa.DateTime(timezone=True), nullable=False, server_default=sa.func.now()
        ),
    )
    # Conserver le planning connu à la migration, sans inventer de validation.
    op.execute("""UPDATE tasks SET baseline_days=duration_days, baseline_start=tasks.start_date,
        baseline_end=end_date FROM projects WHERE tasks.project_id=projects.id
        AND projects.actual_start_date IS NOT NULL""")


def downgrade() -> None:
    op.drop_table("labor_assignments")
    for field in ("measured_quantity", "validated", "verified", "source"):
        op.drop_column("progress_updates", field)
    for field in (
        "measured_quantity",
        "target_quantity",
        "unit",
        "baseline_days",
        "baseline_start",
        "baseline_end",
        "validated_at",
        "quote_line_id",
        "work_kind",
        "archive_reason",
    ):
        op.drop_column("tasks", field)
    op.drop_column("project_stages", "description")
    op.drop_column("project_stages", "work_kind")
