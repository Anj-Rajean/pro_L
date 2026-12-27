"""Échéance contractuelle distincte de la fin prévue ; référence calée sur le planning non démarré."""

import sqlalchemy as sa

from alembic import op

revision = "e101abcd0014"
down_revision = "e101abcd0013"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column("projets", sa.Column("date_fin_contractuelle", sa.Date()))
    # Dernier avenant accepté qui fixe une date, sinon fin proposée au devis.
    op.execute(
        """
        UPDATE projets p SET date_fin_contractuelle = COALESCE(
            (SELECT a.fin_proposee FROM avenants_devis a
             WHERE a.id_devis = p.id_devis AND a.statut = 'accepte' AND a.fin_proposee IS NOT NULL
             ORDER BY a.date_reponse DESC NULLS LAST LIMIT 1),
            (SELECT d.fin_proposee FROM devis d WHERE d.id = p.id_devis)
        )
        """
    )
    # La référence ne se fige qu'au démarrage : avant, elle est le planning lui-même.
    op.execute(
        """
        UPDATE taches t SET debut_reference = t.date_debut, fin_reference = t.date_fin,
            duree_reference_jours = t.duree_jours
        FROM projets p
        WHERE p.id = t.id_projet AND p.statut = 'planifie' AND p.date_debut_reelle IS NULL
        """
    )


def downgrade() -> None:
    op.drop_column("projets", "date_fin_contractuelle")
