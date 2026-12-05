"""Importe tous les modèles pour qu'Alembic et SQLAlchemy les enregistrent."""

from app.audit.models import AuditLog
from app.auth.models import (
    EmailVerificationToken,
    KnownDevice,
    LoginAttempt,
    PasswordResetToken,
    RateLimitEvent,
    RefreshToken,
    UserSession,
)
from app.db.base import Base
from app.invitations.models import UserInvitation
from app.mfa.models import MfaChallenge, MfaRecoveryCode, UserMfa
from app.policy.models import SecurityPolicy
from app.rbac.models import Permission, Role, role_permissions
from app.users.models import ClientProfile, EngineerProfile, NotificationPreference, User

__all__ = [
    "AuditLog",
    "Base",
    "ClientProfile",
    "EmailVerificationToken",
    "EngineerProfile",
    "KnownDevice",
    "LoginAttempt",
    "MfaChallenge",
    "MfaRecoveryCode",
    "NotificationPreference",
    "PasswordResetToken",
    "Permission",
    "RateLimitEvent",
    "RefreshToken",
    "Role",
    "SecurityPolicy",
    "User",
    "UserInvitation",
    "UserMfa",
    "UserSession",
    "role_permissions",
]
