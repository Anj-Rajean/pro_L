"""La suspension locale ne modifie ni les comptes ni les règles des autres environnements."""

from unittest.mock import Mock

import pytest

from app.auth import service
from app.core.config import get_settings


@pytest.mark.parametrize(
    ("environment", "host", "database", "role", "enabled", "expected"),
    [
        ("development", "localhost", "local", "ADMIN", True, "session"),
        ("development", "127.0.0.1", "local", "ENGINEER", False, "session"),
        ("development", "localhost", "local", "CLIENT", True, "login"),
        ("development", "localhost", "other", "ADMIN", True, "login"),
        ("development", "db", "local", "ENGINEER", False, "enroll"),
        ("production", "localhost", "local", "ADMIN", True, "login"),
        ("test", "localhost", "local", "ENGINEER", False, "enroll"),
    ],
)
def test_local_login_mfa(monkeypatch, environment, host, database, role, enabled, expected):
    settings = get_settings().model_copy(
        update={
            "environment": environment,
            "database_url": f"postgresql://{host}/{database}",
            "dev_skip_staff_mfa_database": "local",
        }
    )
    monkeypatch.setattr(service, "get_settings", lambda: settings)
    monkeypatch.setattr(service.mfa, "is_enabled", lambda db, user: enabled)
    monkeypatch.setattr(service, "_challenge", lambda db, user, purpose, client: purpose)
    monkeypatch.setattr(service, "complete_login", Mock(return_value="session"))
    user = Mock()
    user.role.kind = role
    user.role.mfa_required = role != "CLIENT"
    assert service.after_first_factor(Mock(), user, Mock(), Mock(), method="password") == expected
