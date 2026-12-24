"""Référence des quantités et responsable opérationnel de la tâche."""

import sqlalchemy as sa
from alembic import op

revision = "e101abcd0010"
down_revision = "e101abcd0009"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column("taches", sa.Column("responsable_chantier", sa.String(120)))
    op.add_column("taches", sa.Column("quantite_initiale", sa.Numeric(14, 3)))
    op.add_column("taches", sa.Column("unite_initiale", sa.String(20)))
    op.execute("UPDATE taches SET quantite_initiale = quantite_cible, unite_initiale = unite")


def downgrade() -> None:
    op.drop_column("taches", "unite_initiale")
    op.drop_column("taches", "quantite_initiale")
    op.drop_column("taches", "responsable_chantier")
