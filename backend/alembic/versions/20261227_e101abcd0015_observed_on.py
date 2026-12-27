"""Date du constat distincte de la date de saisie de l'avancement."""

import sqlalchemy as sa

from alembic import op

revision = "e101abcd0015"
down_revision = "e101abcd0014"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column("mises_a_jour_avancement", sa.Column("date_constat", sa.Date()))
    op.execute(
        "UPDATE mises_a_jour_avancement SET date_constat ="
        " (date_creation AT TIME ZONE 'Indian/Antananarivo')::date"
    )
    op.alter_column("mises_a_jour_avancement", "date_constat", nullable=False)


def downgrade() -> None:
    op.drop_column("mises_a_jour_avancement", "date_constat")
