"""Configuration de l'application, lue exclusivement depuis l'environnement."""

from __future__ import annotations

import base64
from datetime import timedelta
from functools import lru_cache
from typing import Literal
from urllib.parse import urlsplit

from pydantic import Field, SecretStr, field_validator, model_validator
from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_file=".env", env_file_encoding="utf-8", extra="ignore")

    environment: Literal["development", "test", "production"] = "development"
    app_name: str = "IOLTY"
    api_prefix: str = "/api/v1"

    database_url: str = Field(min_length=1)

    # Jetons
    jwt_secret: SecretStr
    jwt_algorithm: Literal["HS256", "HS384", "HS512"] = "HS256"
    jwt_issuer: str = "iolty"
    access_token_minutes: int = Field(default=15, ge=1, le=60)
    refresh_token_days: int = Field(default=7, ge=1, le=30)
    session_idle_hours: int = Field(default=72, ge=1, le=24 * 30)
    mfa_challenge_minutes: int = Field(default=5, ge=1, le=15)
    password_reset_minutes: int = Field(default=30, ge=5, le=120)
    email_verification_hours: int = Field(default=24, ge=1, le=72)
    invitation_hours: int = Field(default=72, ge=1, le=24 * 14)

    # Chiffrement des secrets MFA (clé AES-256 encodée en base64 urlsafe)
    mfa_encryption_key: SecretStr

    # Cookies et origines
    frontend_url: str = "http://localhost:5173"
    cors_origins: list[str] = Field(default_factory=list)
    cookie_secure: bool = True
    cookie_domain: str | None = None
    trusted_proxies: list[str] = Field(default_factory=list)

    # Email
    email_backend: Literal["smtp", "sendpulse", "memory", "console"] = "smtp"
    sendpulse_client_id: str | None = None
    sendpulse_client_secret: SecretStr | None = None
    smtp_host: str = "localhost"
    smtp_port: int = 1025
    smtp_username: str | None = None
    smtp_password: SecretStr | None = None
    smtp_starttls: bool = False
    smtp_use_ssl: bool = False
    email_from: str = "IOLTY <no-reply@iolty.local>"

    # Fichiers
    upload_dir: str = "uploads"
    avatar_max_bytes: int = Field(default=2 * 1024 * 1024, ge=10_000, le=10 * 1024 * 1024)

    # Modèles ML01 à ML06 (.joblib). Vide : dossier models/ à la racine du dépôt.
    ml_models_dir: str | None = None

    # Rate limiting
    rate_limit_enabled: bool = True

    # Connexion Google (OpenID Connect). Désactivée tant que les deux valeurs ne sont pas définies.
    google_client_id: str | None = None
    google_client_secret: SecretStr | None = None

    @field_validator("jwt_secret")
    @classmethod
    def _jwt_secret_long(cls, value: SecretStr) -> SecretStr:
        if len(value.get_secret_value().encode()) < 32:
            raise ValueError("JWT_SECRET doit contenir au moins 32 octets")
        return value

    @field_validator("mfa_encryption_key")
    @classmethod
    def _mfa_key_valid(cls, value: SecretStr) -> SecretStr:
        try:
            raw = base64.urlsafe_b64decode(value.get_secret_value())
        except ValueError as exc:  # pragma: no cover - message explicite
            raise ValueError("MFA_ENCRYPTION_KEY doit être encodée en base64 urlsafe") from exc
        if len(raw) != 32:
            raise ValueError("MFA_ENCRYPTION_KEY doit représenter exactement 32 octets")
        return value

    @model_validator(mode="after")
    def _production_guards(self) -> Settings:
        if self.environment == "production":
            if not self.cookie_secure:
                raise ValueError("COOKIE_SECURE doit être activé en production")
            if self.email_backend not in ("smtp", "sendpulse"):
                raise ValueError("EMAIL_BACKEND doit être smtp ou sendpulse en production")
            origins = list(self.cors_origins)
            # Le profil Docker local « full » reproduit la production avec Mailpit.
            local_demo = (
                self.email_backend == "smtp"
                and self.smtp_host == "mailpit"
                and self.frontend_url == "http://localhost:8080"
            )
            if not local_demo:
                origins.append(self.frontend_url)
            for origin in origins:
                parsed = urlsplit(origin)
                if (
                    parsed.scheme != "https"
                    or not parsed.hostname
                    or "*" in parsed.netloc
                    or parsed.username is not None
                    or parsed.query
                    or parsed.fragment
                    or parsed.path not in ("", "/")
                ):
                    raise ValueError(
                        "FRONTEND_URL et CORS_ORIGINS exigent des origines HTTPS explicites"
                    )
        if self.email_backend == "smtp":
            if self.smtp_starttls and self.smtp_use_ssl:
                raise ValueError("Choisissez SMTP_STARTTLS ou SMTP_USE_SSL")
            if bool(self.smtp_username) != bool(self.smtp_password):
                raise ValueError("SMTP_USERNAME et SMTP_PASSWORD doivent être fournis ensemble")
            if self.smtp_username and not (self.smtp_starttls or self.smtp_use_ssl):
                raise ValueError("Authentification SMTP sans chiffrement interdite")
        if self.email_backend == "sendpulse" and not (
            self.sendpulse_client_id and self.sendpulse_client_secret
        ):
            raise ValueError("Identifiants SendPulse requis")
        return self

    @property
    def google_enabled(self) -> bool:
        return bool(self.google_client_id and self.google_client_secret)

    @property
    def google_redirect_uri(self) -> str:
        # L'API est servie sous la même origine que l'interface (Caddy en production, proxy Vite
        # en développement) : l'adresse de retour est donc celle du frontend.
        return f"{self.frontend_url.rstrip('/')}{self.api_prefix}/auth/google/callback"

    @property
    def is_production(self) -> bool:
        return self.environment == "production"

    @property
    def access_ttl(self) -> timedelta:
        return timedelta(minutes=self.access_token_minutes)

    @property
    def refresh_ttl(self) -> timedelta:
        return timedelta(days=self.refresh_token_days)

    @property
    def idle_ttl(self) -> timedelta:
        return timedelta(hours=self.session_idle_hours)

    @property
    def mfa_challenge_ttl(self) -> timedelta:
        return timedelta(minutes=self.mfa_challenge_minutes)

    @property
    def reset_ttl(self) -> timedelta:
        return timedelta(minutes=self.password_reset_minutes)

    @property
    def verification_ttl(self) -> timedelta:
        return timedelta(hours=self.email_verification_hours)

    @property
    def invitation_ttl(self) -> timedelta:
        return timedelta(hours=self.invitation_hours)

    @property
    def mfa_key_bytes(self) -> bytes:
        return base64.urlsafe_b64decode(self.mfa_encryption_key.get_secret_value())


@lru_cache
def get_settings() -> Settings:
    return Settings()
