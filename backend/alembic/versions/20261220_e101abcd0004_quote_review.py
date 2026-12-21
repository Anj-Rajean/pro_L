"""Préparation interne des devis, distincte de leur statut contractuel."""

import sqlalchemy as sa

from alembic import op

revision = "e101abcd0004"
down_revision = "e101abcd0003"


def upgrade() -> None:
    op.add_column(
        "quotes",
        sa.Column("review_state", sa.String(20), nullable=False, server_default="brouillon"),
    )


def downgrade() -> None:
    op.drop_column("quotes", "review_state")
