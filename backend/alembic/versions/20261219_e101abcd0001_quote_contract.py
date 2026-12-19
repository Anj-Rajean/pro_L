"""Remises par ligne, avenants et propositions de chiffrage."""

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects.postgresql import JSONB

revision = "e101abcd0001"
down_revision = "d43bcf096a21"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        "quote_predictions",
        sa.Column("id", sa.UUID(), primary_key=True),
        sa.Column(
            "study_id",
            sa.UUID(),
            sa.ForeignKey("technical_studies.id", ondelete="CASCADE"),
            nullable=False,
            index=True,
        ),
        sa.Column(
            "engineer_id", sa.UUID(), sa.ForeignKey("users.id", ondelete="RESTRICT"), nullable=False
        ),
        sa.Column("parameters", JSONB(), nullable=False),
        sa.Column("result", JSONB(), nullable=False),
        sa.Column(
            "created_at", sa.DateTime(timezone=True), nullable=False, server_default=sa.func.now()
        ),
    )
    op.create_table(
        "quote_amendments",
        sa.Column("id", sa.UUID(), primary_key=True),
        sa.Column(
            "quote_id",
            sa.UUID(),
            sa.ForeignKey("quotes.id", ondelete="RESTRICT"),
            nullable=False,
            index=True,
        ),
        sa.Column(
            "engineer_id", sa.UUID(), sa.ForeignKey("users.id", ondelete="RESTRICT"), nullable=False
        ),
        sa.Column("description", sa.String(2000), nullable=False),
        sa.Column("amount_ht", sa.Numeric(15, 2), nullable=False),
        sa.Column("proposed_end", sa.Date()),
        sa.Column("status", sa.String(10), nullable=False),
        sa.Column("responded_at", sa.DateTime(timezone=True)),
        sa.Column(
            "created_at", sa.DateTime(timezone=True), nullable=False, server_default=sa.func.now()
        ),
        sa.CheckConstraint("status IN ('envoye', 'accepte', 'refuse')", name="status_valid"),
    )
    op.create_index(
        "uq_amendment_pending",
        "quote_amendments",
        ["quote_id"],
        unique=True,
        postgresql_where=sa.text("status = 'envoye'"),
    )
    op.add_column("quotes", sa.Column("lots", JSONB(), nullable=False, server_default="[]"))
    op.add_column("quotes", sa.Column("terms", JSONB(), nullable=False, server_default="{}"))
    op.drop_constraint(op.f("ck_quotes_status_valid"), "quotes", type_="check")
    op.create_check_constraint(
        op.f("ck_quotes_status_valid"),
        "quotes",
        "status IN ('brouillon', 'envoye', 'accepte', 'refuse', 'revision_demandee', 'remplace', 'retire')",
    )
    op.add_column(
        "quote_lines", sa.Column("description", sa.String(1000), nullable=False, server_default="")
    )
    op.add_column(
        "quote_lines",
        sa.Column("discount_kind", sa.String(7), nullable=False, server_default="percent"),
    )
    op.add_column(
        "quote_lines",
        sa.Column("discount_value", sa.Numeric(15, 2), nullable=False, server_default="0"),
    )
    op.add_column(
        "quote_lines",
        sa.Column(
            "prediction_id", sa.UUID(), sa.ForeignKey("quote_predictions.id", ondelete="RESTRICT")
        ),
    )
    op.add_column("quote_lines", sa.Column("prediction_code", sa.String(80)))
    op.drop_constraint(op.f("ck_quote_lines_amount_computed"), "quote_lines", type_="check")
    op.create_check_constraint(
        op.f("ck_quote_lines_amount_computed"),
        "quote_lines",
        """discount_value >= 0 AND amount >= 0 AND
        ((discount_kind = 'percent' AND discount_value <= 100 AND
          amount = round(quantity * unit_price * (1 - discount_value / 100), 2))
         OR (discount_kind = 'amount' AND discount_value <= quantity * unit_price AND
          amount = round(quantity * unit_price - discount_value, 2)))""",
    )


def downgrade() -> None:
    # Ne pas transformer une prestation remisée ni supprimer un accord signé en silence.
    op.execute("""
        DO $$ BEGIN
        IF EXISTS (SELECT FROM quote_lines WHERE discount_value <> 0 OR description <> '')
        OR EXISTS (SELECT FROM quote_amendments)
        OR EXISTS (SELECT FROM quote_predictions)
        OR EXISTS (SELECT FROM quotes WHERE status='retire' OR terms <> '{}' OR lots <> '[]')
        THEN RAISE EXCEPTION 'Sauvegarder et réconcilier les nouveaux contrats avant retour arrière.';
        END IF;
        END $$;
    """)
    op.drop_constraint(op.f("ck_quote_lines_amount_computed"), "quote_lines", type_="check")
    op.create_check_constraint(
        op.f("ck_quote_lines_amount_computed"),
        "quote_lines",
        "amount = round(quantity * unit_price, 2)",
    )
    for col in (
        "description",
        "discount_kind",
        "discount_value",
        "prediction_id",
        "prediction_code",
    ):
        op.drop_column("quote_lines", col)
    op.drop_constraint(op.f("ck_quotes_status_valid"), "quotes", type_="check")
    op.create_check_constraint(
        op.f("ck_quotes_status_valid"),
        "quotes",
        "status IN ('brouillon', 'envoye', 'accepte', 'refuse', 'revision_demandee', 'remplace')",
    )
    op.drop_column("quotes", "lots")
    op.drop_column("quotes", "terms")
    op.drop_table("quote_amendments")
    op.drop_table("quote_predictions")
