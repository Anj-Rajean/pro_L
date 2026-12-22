"""Conserver le modèle visuel choisi indépendamment des entrées IA."""

import sqlalchemy as sa

from alembic import op

revision = "e101abcd0006"
down_revision = "e101abcd0005"
branch_labels = None
depends_on = None


def upgrade() -> None:
    for table in ("simulations", "construction_requests"):
        op.add_column(table, sa.Column("house_model", sa.String(24), nullable=True))


def downgrade() -> None:
    for table in ("construction_requests", "simulations"):
        op.drop_column(table, "house_model")
