"""Date de reprise annoncée lors du signalement d'un retard."""

import sqlalchemy as sa

from alembic import op

revision = "e101abcd0013"
down_revision = "e101abcd0012"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column("mises_a_jour_avancement", sa.Column("reprise_possible", sa.Date()))


def downgrade() -> None:
    op.drop_column("mises_a_jour_avancement", "reprise_possible")
