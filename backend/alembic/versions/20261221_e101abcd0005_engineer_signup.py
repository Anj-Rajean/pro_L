"""Inscription et historique des vérifications professionnelles."""

import sqlalchemy as sa

from alembic import op

revision = "e101abcd0005"
down_revision = "e101abcd0004"


def upgrade() -> None:
    op.drop_constraint(op.f("ck_notifications_topic_valid"), "notifications", type_="check")
    op.create_check_constraint(
        op.f("ck_notifications_topic_valid"),
        "notifications",
        "topic IN ('demand_updates', 'quote_updates', 'project_updates', 'account_updates')",
    )
    op.add_column("engineer_profiles", sa.Column("verification_reason", sa.Text()))
    op.add_column("engineer_profiles", sa.Column("submitted_at", sa.DateTime(timezone=True)))
    op.create_table(
        "engineer_verification_events",
        sa.Column("id", sa.Uuid(), primary_key=True),
        sa.Column(
            "engineer_id", sa.Uuid(), sa.ForeignKey("users.id", ondelete="CASCADE"), nullable=False
        ),
        sa.Column("actor_id", sa.Uuid(), sa.ForeignKey("users.id", ondelete="SET NULL")),
        sa.Column("status", sa.String(16), nullable=False),
        sa.Column("reason", sa.Text()),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
    )
    op.execute(
        "UPDATE engineer_profiles SET submitted_at = users.created_at "
        "FROM users WHERE users.id = engineer_profiles.user_id"
    )


def downgrade() -> None:
    op.execute("DELETE FROM notifications WHERE topic = 'account_updates'")
    op.drop_constraint(op.f("ck_notifications_topic_valid"), "notifications", type_="check")
    op.create_check_constraint(
        op.f("ck_notifications_topic_valid"),
        "notifications",
        "topic IN ('demand_updates', 'quote_updates', 'project_updates')",
    )
    op.drop_table("engineer_verification_events")
    op.drop_column("engineer_profiles", "submitted_at")
    op.drop_column("engineer_profiles", "verification_reason")
