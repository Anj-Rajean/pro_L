"""Suivi de fin des visites techniques.

Revision ID: 81d7c932ac04
Revises: 28c4e5646306
"""
from alembic import op
import sqlalchemy as sa

revision = '81d7c932ac04'
down_revision = '28c4e5646306'
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column('construction_requests', sa.Column('visit_completed_at', sa.DateTime(timezone=True), nullable=True))
    op.execute("""
        UPDATE construction_requests AS r
        SET visit_completed_at = COALESCE(s.validated_at, s.updated_at)
        FROM technical_studies AS s
        WHERE s.request_id = r.id AND s.visit_date IS NOT NULL
          AND s.soil_type IS NOT NULL AND s.observations IS NOT NULL
    """)


def downgrade() -> None:
    op.drop_column('construction_requests', 'visit_completed_at')
