from __future__ import annotations

from sqlalchemy.orm import Session

from app.policy.models import SecurityPolicy


def get_policy(db: Session) -> SecurityPolicy:
    policy = db.get(SecurityPolicy, 1)
    if policy is None:
        # Le seed crée la ligne ; ce repli garantit des valeurs sûres si ce n'est pas encore fait.
        policy = SecurityPolicy(id=1)
        db.add(policy)
        db.flush()
    return policy
