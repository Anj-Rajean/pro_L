"""Calendrier prévisionnel de l’étape, indépendant des dates des tâches."""

import sqlalchemy as sa
from alembic import op

revision = "e101abcd0011"
down_revision = "e101abcd0010"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column("etapes_projet", sa.Column("debut_souhaite", sa.Date()))
    op.add_column("etapes_projet", sa.Column("duree_cible_jours", sa.Numeric(6, 2)))


def downgrade() -> None:
    op.drop_column("etapes_projet", "duree_cible_jours")
    op.drop_column("etapes_projet", "debut_souhaite")
