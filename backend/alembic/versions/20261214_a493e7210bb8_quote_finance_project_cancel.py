"""Devis détaillés et financiers, annulation des projets avant démarrage.

Revision ID: a493e7210bb8
Revises: 81d7c932ac04
"""

import sqlalchemy as sa
from sqlalchemy.dialects import postgresql

from alembic import op

revision = "a493e7210bb8"
down_revision = "81d7c932ac04"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        "quote_settings",
        sa.Column("id", sa.Integer(), primary_key=True),
        sa.Column("default_tax_rate", sa.Numeric(5, 2), nullable=True),
        sa.CheckConstraint("id = 1", name=op.f("ck_quote_settings_singleton")),
        sa.CheckConstraint(
            "default_tax_rate BETWEEN 0 AND 100", name=op.f("ck_quote_settings_tax_range")
        ),
    )
    op.execute("INSERT INTO quote_settings (id) VALUES (1)")
    for column in [
        sa.Column("tax_rate", sa.Numeric(5, 2), nullable=True),
        sa.Column("discount_kind", sa.String(7), nullable=False, server_default="percent"),
        sa.Column("discount_value", sa.Numeric(15, 2), nullable=False, server_default="0"),
        sa.Column("deposit_kind", sa.String(7), nullable=False, server_default="percent"),
        sa.Column("deposit_value", sa.Numeric(15, 2), nullable=False, server_default="0"),
        sa.Column("financials", postgresql.JSONB(), nullable=True),
        sa.Column("details", postgresql.JSONB(), nullable=True),
        sa.Column("proposed_start", sa.Date(), nullable=True),
        sa.Column("proposed_end", sa.Date(), nullable=True),
    ]:
        op.add_column("quotes", column)
    op.create_check_constraint(
        op.f("ck_quotes_tax_rate_range"), "quotes", "tax_rate BETWEEN 0 AND 100"
    )
    op.create_check_constraint(
        op.f("ck_quotes_adjustments_valid"),
        "quotes",
        "discount_kind IN ('percent', 'amount') AND deposit_kind IN ('percent', 'amount') "
        "AND discount_value >= 0 AND deposit_value >= 0",
    )
    op.add_column("quote_lines", sa.Column("lot", sa.String(60), nullable=True))
    op.execute(
        "UPDATE quote_lines AS l SET lot = s.category FROM services AS s WHERE l.service_id = s.id"
    )
    # Les devis antérieurs conservent leur montant et leurs informations connues, sans TVA inventée.
    op.execute("""
        UPDATE quotes AS q SET details = jsonb_build_object(
            'client_name', c.first_name || ' ' || c.last_name, 'client_email', c.email,
            'client_phone', coalesce(c.phone, ''), 'client_address', '',
            'engineer_name', e.first_name || ' ' || e.last_name, 'engineer_email', e.email,
            'engineer_phone', coalesce(e.phone, ''), 'site_address', r.address,
            'site_city', r.city, 'site_region', coalesce(r.region, ''),
            'description', r.description,
            'characteristics', jsonb_build_object('surface', r.surface, 'levels', r.levels,
                'rooms', r.rooms, 'construction_type', r.construction_type,
                'roof_type', r.roof_type, 'finish_level', r.finish_level, 'region', r.region)
        ) FROM construction_requests AS r, users AS c, users AS e
        WHERE q.request_id = r.id AND r.client_id = c.id AND q.engineer_id = e.id
    """)
    op.add_column("projects", sa.Column("cancelled_at", sa.DateTime(timezone=True), nullable=True))
    op.add_column("projects", sa.Column("cancellation_reason", sa.String(1000), nullable=True))
    op.drop_constraint(op.f("ck_projects_status_valid"), "projects", type_="check")
    op.create_check_constraint(
        op.f("ck_projects_status_valid"),
        "projects",
        "status IN ('planifie', 'en_cours', 'suspendu', 'termine', 'receptionne', 'cloture', 'annule')",
    )
    op.create_check_constraint(
        op.f("ck_projects_cancelled_consistent"),
        "projects",
        "(status = 'annule') = (cancelled_at IS NOT NULL) AND "
        "(status <> 'annule' OR (actual_start_date IS NULL AND cancellation_reason IS NOT NULL))",
    )


def downgrade() -> None:
    # Une annulation conserve son audit ; retour à l'état de préparation pour l'ancien schéma.
    op.execute(
        "UPDATE projects SET status = 'planifie', cancelled_at = NULL WHERE status = 'annule'"
    )
    op.drop_constraint(op.f("ck_projects_cancelled_consistent"), "projects", type_="check")
    op.drop_constraint(op.f("ck_projects_status_valid"), "projects", type_="check")
    op.create_check_constraint(
        op.f("ck_projects_status_valid"),
        "projects",
        "status IN ('planifie', 'en_cours', 'suspendu', 'termine', 'receptionne', 'cloture')",
    )
    op.drop_column("projects", "cancellation_reason")
    op.drop_column("projects", "cancelled_at")
    op.drop_column("quote_lines", "lot")
    op.drop_constraint(op.f("ck_quotes_adjustments_valid"), "quotes", type_="check")
    op.drop_constraint(op.f("ck_quotes_tax_rate_range"), "quotes", type_="check")
    for name in [
        "proposed_end",
        "proposed_start",
        "details",
        "financials",
        "deposit_value",
        "deposit_kind",
        "discount_value",
        "discount_kind",
        "tax_rate",
    ]:
        op.drop_column("quotes", name)
    op.drop_table("quote_settings")
