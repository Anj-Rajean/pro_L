"""Format d'erreur unique de l'API : {"error": {"code", "message", "fields"?}}."""

from __future__ import annotations

import logging
from typing import Any

from fastapi import FastAPI, Request, status
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse
from sqlalchemy.exc import OperationalError
from starlette.exceptions import HTTPException as StarletteHTTPException

logger = logging.getLogger("iolty")


class AppError(Exception):
    def __init__(
        self,
        status_code: int,
        code: str,
        message: str,
        fields: list[dict[str, str]] | None = None,
        headers: dict[str, str] | None = None,
    ) -> None:
        super().__init__(message)
        self.status_code = status_code
        self.code = code
        self.message = message
        self.fields = fields
        self.headers = headers


def bad_request(code: str, message: str, field: str | None = None) -> AppError:
    fields = [{"field": field, "message": message}] if field else None
    return AppError(status.HTTP_400_BAD_REQUEST, code, message, fields)


def unauthorized(
    code: str = "not_authenticated", message: str = "Authentification requise."
) -> AppError:
    return AppError(
        status.HTTP_401_UNAUTHORIZED, code, message, headers={"WWW-Authenticate": "Bearer"}
    )


def forbidden(code: str = "forbidden", message: str = "Accès refusé.") -> AppError:
    return AppError(status.HTTP_403_FORBIDDEN, code, message)


def not_found(message: str = "Ressource introuvable.") -> AppError:
    return AppError(status.HTTP_404_NOT_FOUND, "not_found", message)


def conflict(code: str, message: str, field: str | None = None) -> AppError:
    fields = [{"field": field, "message": message}] if field else None
    return AppError(status.HTTP_409_CONFLICT, code, message, fields)


def too_many(retry_after: int) -> AppError:
    return AppError(
        status.HTTP_429_TOO_MANY_REQUESTS,
        "rate_limited",
        "Trop de tentatives. Réessayez dans quelques minutes.",
        headers={"Retry-After": str(retry_after)},
    )


# Traduction des erreurs de validation Pydantic les plus courantes.
_MESSAGES = {
    "missing": "Ce champ est obligatoire.",
    "string_too_short": "Valeur trop courte.",
    "string_too_long": "Valeur trop longue.",
    "string_type": "Une chaîne de caractères est attendue.",
    "extra_forbidden": "Champ non autorisé.",
    "value_error": "Valeur invalide.",
    "int_parsing": "Un nombre entier est attendu.",
    "bool_parsing": "Une valeur vrai/faux est attendue.",
    "literal_error": "Valeur non autorisée.",
    "enum": "Valeur non autorisée.",
    "uuid_parsing": "Identifiant invalide.",
    "greater_than_equal": "Valeur trop petite.",
    "less_than_equal": "Valeur trop grande.",
    "string_pattern_mismatch": "Format invalide.",
    "json_invalid": "JSON invalide.",
    "model_attributes_type": "Objet attendu.",
    "dict_type": "Objet attendu.",
}


def _field_name(loc: tuple[Any, ...]) -> str:
    parts = [str(p) for p in loc if p not in ("body", "query", "path")]
    return ".".join(parts) or "body"


def error_body(
    code: str, message: str, fields: list[dict[str, str]] | None = None
) -> dict[str, Any]:
    body: dict[str, Any] = {"code": code, "message": message}
    if fields:
        body["fields"] = fields
    return {"error": body}


def install_error_handlers(app: FastAPI) -> None:
    @app.exception_handler(AppError)
    async def _app_error(_: Request, exc: AppError) -> JSONResponse:
        return JSONResponse(
            error_body(exc.code, exc.message, exc.fields),
            status_code=exc.status_code,
            headers=exc.headers,
        )

    @app.exception_handler(RequestValidationError)
    async def _validation_error(_: Request, exc: RequestValidationError) -> JSONResponse:
        fields = []
        for err in exc.errors():
            err_type = str(err.get("type", "value_error"))
            message = _MESSAGES.get(err_type, "Valeur invalide.")
            if err_type == "value_error":
                # Nos validateurs lèvent ValueError avec un message destiné à l'utilisateur.
                ctx_error = (err.get("ctx") or {}).get("error")
                if ctx_error is not None:
                    message = str(ctx_error)
            fields.append({"field": _field_name(tuple(err.get("loc", ()))), "message": message})
        return JSONResponse(
            error_body("validation_error", "Certaines données sont invalides.", fields),
            status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
        )

    @app.exception_handler(StarletteHTTPException)
    async def _http_error(_: Request, exc: StarletteHTTPException) -> JSONResponse:
        codes = {404: "not_found", 405: "method_not_allowed", 413: "payload_too_large"}
        message = exc.detail if isinstance(exc.detail, str) else "Erreur."
        return JSONResponse(
            error_body(codes.get(exc.status_code, "http_error"), message),
            status_code=exc.status_code,
            headers=getattr(exc, "headers", None),
        )

    @app.exception_handler(OperationalError)
    async def _database_down(_: Request, exc: OperationalError) -> JSONResponse:
        logger.error("Base de données indisponible : %s", type(exc.orig).__name__)
        return JSONResponse(
            error_body(
                "service_unavailable",
                "Le service est momentanément indisponible. Réessayez dans un instant.",
            ),
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            headers={"Retry-After": "5"},
        )

    @app.exception_handler(Exception)
    async def _unexpected(_: Request, exc: Exception) -> JSONResponse:
        logger.exception("Erreur interne non gérée", exc_info=exc)
        return JSONResponse(
            error_body("internal_error", "Une erreur interne est survenue."),
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
        )


def validation_failed(field: str, message: str) -> AppError:
    """Erreur de validation métier, au même format que les erreurs Pydantic."""
    return AppError(
        422,
        "validation_error",
        "Certaines données sont invalides.",
        [{"field": field, "message": message}],
    )
