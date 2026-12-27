"""Signalement et résolution d'un retard sans interrompre les travaux."""

import sqlalchemy as sa

from alembic import op

revision = "e101abcd0012"
down_revision = "e101abcd0011"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column("mises_a_jour_avancement", sa.Column("retard_signale", sa.Boolean()))


def downgrade() -> None:
    op.drop_column("mises_a_jour_avancement", "retard_signale")
