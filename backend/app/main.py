"""Point d'entrée de l'API IOLTY."""

from __future__ import annotations

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

from app.admin.router import router as admin_router
from app.ai.router import router as ai_router
from app.auth.router import router as auth_router
from app.construction.matching_router import router as matching_router
from app.construction.router import router as demands_router
from app.core.config import get_settings
from app.core.errors import install_error_handlers
from app.core.logging import configure_logging
from app.core.middleware import SecurityHeadersMiddleware
from app.estimation.router import admin_router as estimation_admin_router
from app.estimation.router import router as simulation_router
from app.legal.router import admin_router as legal_admin_router
from app.legal.router import me_router as legal_me_router
from app.legal.router import router as legal_router
from app.notifications.router import router as notifications_router
from app.projects.router import router as projects_router
from app.quotes.router import admin_router as services_admin_router
from app.quotes.router import router as quotes_router
from app.users.router import media_router
from app.users.router import router as users_router


def create_app() -> FastAPI:
    settings = get_settings()
    configure_logging()
    app = FastAPI(
        title="API IOLTY",
        version="1.0.0",
        description="Plateforme de simulation, de gestion et de suivi des projets de construction "
        "de maisons individuelles. Authentification : jeton d'accès JWT (en-tête `Authorization: "
        "Bearer`) renouvelé via un cookie HttpOnly et l'en-tête `X-CSRF-Token`.",
        docs_url=None if settings.is_production else "/docs",
        redoc_url=None if settings.is_production else "/redoc",
        openapi_url=None if settings.is_production else "/openapi.json",
    )
    install_error_handlers(app)
    app.add_middleware(SecurityHeadersMiddleware)
    if settings.cors_origins:
        app.add_middleware(
            CORSMiddleware,
            allow_origins=settings.cors_origins,
            allow_credentials=True,
            allow_methods=["GET", "POST", "PATCH", "PUT", "DELETE"],
            allow_headers=["Authorization", "Content-Type", "X-CSRF-Token"],
            max_age=600,
        )
    prefix = settings.api_prefix
    app.include_router(auth_router, prefix=prefix)
    app.include_router(users_router, prefix=prefix)
    app.include_router(media_router, prefix=prefix)
    app.include_router(admin_router, prefix=prefix)
    app.include_router(simulation_router, prefix=prefix)
    app.include_router(ai_router, prefix=prefix)
    app.include_router(matching_router, prefix=prefix)
    app.include_router(demands_router, prefix=prefix)
    app.include_router(quotes_router, prefix=prefix)
    app.include_router(projects_router, prefix=prefix)
    app.include_router(notifications_router, prefix=prefix)
    app.include_router(estimation_admin_router, prefix=prefix)
    app.include_router(services_admin_router, prefix=prefix)
    app.include_router(legal_router, prefix=prefix)
    app.include_router(legal_me_router, prefix=prefix)
    app.include_router(legal_admin_router, prefix=prefix)

    @app.get(f"{prefix}/health", tags=["Système"], summary="État du service")
    def health() -> dict[str, str]:
        return {"status": "ok"}

    return app


app = create_app()
