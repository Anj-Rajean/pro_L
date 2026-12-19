"""Distinguer une sélection provisoire d’une candidature confirmée.

Revision ID: d43bcf096a21
Revises: c82ab40de106
"""

from alembic import op

revision = "d43bcf096a21"
down_revision = "c82ab40de106"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.drop_constraint("ck_request_applications_status_valid", "request_applications")
    op.create_check_constraint(
        "status_valid",
        "request_applications",
        "status IN ('pending', 'withdrawn', 'selected', 'confirmed', 'rejected')",
    )


def downgrade() -> None:
    op.execute("UPDATE request_applications SET status = 'selected' WHERE status = 'confirmed'")
    op.drop_constraint("ck_request_applications_status_valid", "request_applications")
    op.create_check_constraint(
        "status_valid",
        "request_applications",
        "status IN ('pending', 'withdrawn', 'selected', 'rejected')",
    )
