"""Mise en relation : candidatures et confirmation explicite.

Revision ID: c82ab40de106
Revises: b61cd9842fa0
"""

import sqlalchemy as sa
from alembic import op

revision = "c82ab40de106"
down_revision = "b61cd9842fa0"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column(
        "construction_requests",
        sa.Column("matching_mode", sa.String(16), nullable=False, server_default="direct"),
    )
    op.add_column(
        "construction_requests",
        sa.Column("publication_status", sa.String(16), nullable=False, server_default="private"),
    )
    op.create_check_constraint(
        "matching_mode_valid",
        "construction_requests",
        "matching_mode IN ('direct', 'open', 'assisted')",
    )
    op.create_check_constraint(
        "publication_status_valid",
        "construction_requests",
        "publication_status IN ('private', 'review', 'published', 'paused', 'closed', 'rejected')",
    )
    op.add_column(
        "engineer_profiles",
        sa.Column("verification_status", sa.String(16), nullable=False, server_default="pending"),
    )
    op.add_column("engineer_profiles", sa.Column("verified_at", sa.DateTime(timezone=True)))
    op.add_column(
        "engineer_profiles",
        sa.Column("verified_by", sa.UUID(), sa.ForeignKey("users.id", ondelete="SET NULL")),
    )
    op.add_column("engineer_profiles", sa.Column("intervention_region", sa.String(60)))
    op.add_column(
        "engineer_profiles", sa.Column("capacity", sa.Integer(), nullable=False, server_default="5")
    )
    op.create_check_constraint(
        "verification_valid",
        "engineer_profiles",
        "verification_status IN ('pending', 'verified', 'rejected', 'suspended')",
    )
    op.create_check_constraint("capacity_valid", "engineer_profiles", "capacity BETWEEN 1 AND 100")
    for table in ("request_applications", "request_assignments"):
        columns = [
            sa.Column("id", sa.UUID(), primary_key=True),
            sa.Column(
                "created_at",
                sa.DateTime(timezone=True),
                nullable=False,
                server_default=sa.func.now(),
            ),
            sa.Column(
                "updated_at",
                sa.DateTime(timezone=True),
                nullable=False,
                server_default=sa.func.now(),
            ),
            sa.Column(
                "request_id",
                sa.UUID(),
                sa.ForeignKey("construction_requests.id", ondelete="CASCADE"),
                nullable=False,
            ),
            sa.Column(
                "engineer_id",
                sa.UUID(),
                sa.ForeignKey("users.id", ondelete="RESTRICT"),
                nullable=False,
            ),
            sa.Column("status", sa.String(16), nullable=False, server_default="pending"),
        ]
        if table == "request_applications":
            columns.extend(
                [
                    sa.Column("message", sa.String(2000), nullable=False),
                    sa.UniqueConstraint("request_id", "engineer_id"),
                    sa.CheckConstraint(
                        "status IN ('pending', 'withdrawn', 'selected', 'rejected')",
                        name="status_valid",
                    ),
                ]
            )
        else:
            columns.extend(
                [
                    sa.Column(
                        "proposed_by", sa.UUID(), sa.ForeignKey("users.id", ondelete="SET NULL")
                    ),
                    sa.Column("expires_at", sa.DateTime(timezone=True)),
                    sa.Column("decided_at", sa.DateTime(timezone=True)),
                    sa.CheckConstraint(
                        "status IN ('pending', 'accepted', 'declined', 'expired', 'cancelled', 'legacy')",
                        name="status_valid",
                    ),
                ]
            )
        op.create_table(table, *columns)
        op.create_index(f"ix_{table}_request_id", table, ["request_id"])
    op.create_index(
        "uq_request_active_assignment",
        "request_assignments",
        ["request_id"],
        unique=True,
        postgresql_where=sa.text("status IN ('pending', 'accepted', 'legacy')"),
    )
    op.create_table(
        "matching_settings",
        sa.Column("id", sa.Integer(), primary_key=True),
        sa.Column("invitation_hours", sa.Integer(), nullable=False, server_default="72"),
        sa.Column("automatic_publication", sa.Boolean(), nullable=False, server_default="true"),
        *[
            sa.Column(name, sa.Float(), nullable=False, server_default=str(weight))
            for name, weight in {
                "proximity": 0.25,
                "experience": 0.20,
                "availability": 0.20,
                "compatibility": 0.15,
                "ratings": 0.10,
                "workload": 0.10,
            }.items()
        ],
    )
    op.create_check_constraint("singleton", "matching_settings", "id = 1")
    op.create_check_constraint(
        "invitation_hours_valid", "matching_settings", "invitation_hours BETWEEN 1 AND 720"
    )
    op.create_check_constraint(
        "weights_valid",
        "matching_settings",
        "proximity BETWEEN 0 AND 1 AND experience BETWEEN 0 AND 1 AND availability BETWEEN 0 AND 1 AND compatibility BETWEEN 0 AND 1 AND ratings BETWEEN 0 AND 1 AND workload BETWEEN 0 AND 1 AND abs(proximity + experience + availability + compatibility + ratings + workload - 1) < 0.000001",
    )
    op.execute("INSERT INTO matching_settings (id) VALUES (1)")
    op.create_table(
        "opportunity_favorites",
        sa.Column(
            "request_id",
            sa.UUID(),
            sa.ForeignKey("construction_requests.id", ondelete="CASCADE"),
            primary_key=True,
        ),
        sa.Column(
            "engineer_id",
            sa.UUID(),
            sa.ForeignKey("users.id", ondelete="CASCADE"),
            primary_key=True,
        ),
        sa.Column(
            "created_at", sa.DateTime(timezone=True), nullable=False, server_default=sa.func.now()
        ),
    )
    op.create_table(
        "matching_messages",
        sa.Column("id", sa.UUID(), primary_key=True),
        sa.Column(
            "created_at", sa.DateTime(timezone=True), nullable=False, server_default=sa.func.now()
        ),
        sa.Column(
            "request_id",
            sa.UUID(),
            sa.ForeignKey("construction_requests.id", ondelete="CASCADE"),
            nullable=False,
        ),
        sa.Column(
            "engineer_id", sa.UUID(), sa.ForeignKey("users.id", ondelete="RESTRICT"), nullable=False
        ),
        sa.Column(
            "author_id", sa.UUID(), sa.ForeignKey("users.id", ondelete="RESTRICT"), nullable=False
        ),
        sa.Column("body", sa.String(2000), nullable=False),
    )
    op.create_index("ix_matching_messages_request_id", "matching_messages", ["request_id"])
    op.create_table(
        "opportunity_reports",
        sa.Column("id", sa.UUID(), primary_key=True),
        sa.Column(
            "created_at", sa.DateTime(timezone=True), nullable=False, server_default=sa.func.now()
        ),
        sa.Column(
            "request_id",
            sa.UUID(),
            sa.ForeignKey("construction_requests.id", ondelete="CASCADE"),
            nullable=False,
        ),
        sa.Column(
            "reporter_id", sa.UUID(), sa.ForeignKey("users.id", ondelete="RESTRICT"), nullable=False
        ),
        sa.Column("reason", sa.String(2000), nullable=False),
        sa.Column("resolved_at", sa.DateTime(timezone=True)),
        sa.UniqueConstraint("request_id", "reporter_id"),
    )
    # Les affectations antérieures sont conservées, sans inventer un consentement.
    op.execute("""INSERT INTO request_assignments (id, request_id, engineer_id, status, created_at, updated_at)
        SELECT gen_random_uuid(), id, engineer_id, 'legacy', COALESCE(assigned_at, created_at), now()
        FROM construction_requests WHERE engineer_id IS NOT NULL""")


def downgrade() -> None:
    op.drop_table("opportunity_reports")
    op.drop_table("matching_messages")
    op.drop_table("opportunity_favorites")
    op.drop_table("matching_settings")
    op.drop_table("request_assignments")
    op.drop_table("request_applications")
    op.drop_constraint("ck_engineer_profiles_verification_valid", "engineer_profiles")
    op.drop_constraint("ck_engineer_profiles_capacity_valid", "engineer_profiles")
    for column in (
        "capacity",
        "intervention_region",
        "verified_by",
        "verified_at",
        "verification_status",
    ):
        op.drop_column("engineer_profiles", column)
    op.drop_constraint("ck_construction_requests_matching_mode_valid", "construction_requests")
    op.drop_constraint("ck_construction_requests_publication_status_valid", "construction_requests")
    op.drop_column("construction_requests", "publication_status")
    op.drop_column("construction_requests", "matching_mode")
