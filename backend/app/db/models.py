"""Importe tous les modèles pour qu'Alembic et SQLAlchemy les enregistrent."""

from app.audit.models import AuditLog
from app.auth.models import (
    EmailVerificationToken,
    KnownDevice,
    LoginAttempt,
    OAuthLoginTicket,
    PasswordResetToken,
    RateLimitEvent,
    RefreshToken,
    UserIdentity,
    UserSession,
)
from app.construction.models import ConstructionRequest, RequestEvent, TechnicalStudy
from app.db.base import Base
from app.estimation.models import (
    CostReference,
    Prediction,
    PredictionModel,
    ReferenceProject,
    Simulation,
)
from app.invitations.models import UserInvitation
from app.legal.models import (
    LegalDocument,
    LegalDocumentVersion,
    UserLegalAcceptance,
    UserPrivacyPreference,
    UserPrivacyPreferenceHistory,
)
from app.mfa.models import MfaChallenge, MfaRecoveryCode, UserMfa
from app.notifications.models import Notification
from app.policy.models import SecurityPolicy
from app.projects.estimates import ProjectEstimate
from app.projects.models import (
    Material,
    ProgressUpdate,
    Project,
    Stage,
    Task,
    TaskDependency,
    TaskPhoto,
)
from app.quotes.models import Quote, QuoteLine, QuoteSettings, Service
from app.rbac.models import Permission, Role, role_permissions
from app.users.models import ClientProfile, EngineerProfile, NotificationPreference, User

__all__ = [
    "AuditLog",
    "Base",
    "ClientProfile",
    "ConstructionRequest",
    "CostReference",
    "EmailVerificationToken",
    "EngineerProfile",
    "KnownDevice",
    "LegalDocument",
    "LegalDocumentVersion",
    "LoginAttempt",
    "Material",
    "MfaChallenge",
    "MfaRecoveryCode",
    "Notification",
    "NotificationPreference",
    "OAuthLoginTicket",
    "PasswordResetToken",
    "Permission",
    "Prediction",
    "PredictionModel",
    "ProgressUpdate",
    "Project",
    "ProjectEstimate",
    "Quote",
    "QuoteLine",
    "QuoteSettings",
    "RateLimitEvent",
    "ReferenceProject",
    "RefreshToken",
    "RequestEvent",
    "Role",
    "SecurityPolicy",
    "Service",
    "Simulation",
    "Stage",
    "Task",
    "TaskDependency",
    "TaskPhoto",
    "TechnicalStudy",
    "User",
    "UserIdentity",
    "UserInvitation",
    "UserLegalAcceptance",
    "UserMfa",
    "UserPrivacyPreference",
    "UserPrivacyPreferenceHistory",
    "UserSession",
    "role_permissions",
]
