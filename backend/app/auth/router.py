"""Routes /auth : inscription, connexion, MFA, jetons, mot de passe."""

from __future__ import annotations

import logging
import uuid
from datetime import timedelta
from typing import Annotated

from fastapi import APIRouter, Depends, Query, Request, Response, status
from fastapi.responses import RedirectResponse

from app.audit import service as audit
from app.auth import cookies, google, rate_limit, service, sessions
from app.auth.deps import Auth, Client, DbSession, NotifierDep
from app.auth.schemas import (
    AcceptInvitationIn,
    AuthenticatedOut,
    ChangePasswordIn,
    EmailField,
    EnrollmentConfirmIn,
    EnrollmentConfirmOut,
    EnrollmentIn,
    InvitationPreviewOut,
    LoginIn,
    LoginOut,
    MfaChallengeIn,
    MfaCodeIn,
    MfaEnrollmentRequiredOut,
    MfaRequiredOut,
    MfaSetupOut,
    MfaStatusOut,
    PasswordAndCodeIn,
    PasswordIn,
    ProvidersOut,
    RecoveryChallengeIn,
    RecoveryCodesOut,
    RegisterIn,
    ResetPasswordIn,
    TokenIn,
)
from app.core.config import get_settings
from app.core.errors import (
    AppError,
    bad_request,
    error_body,
    forbidden,
    not_found,
    unauthorized,
)
from app.core.schemas import Message
from app.invitations import service as invitations
from app.mfa import service as mfa
from app.users.presenters import session_user

router = APIRouter(prefix="/auth", tags=["Authentification"])
logger = logging.getLogger(__name__)

E400 = {
    "description": "Requête invalide",
    "content": {
        "application/json": {
            "example": error_body("invalid_token", "Ce lien est invalide ou a expiré.")
        }
    },
}
E401 = {"description": "Non authentifié"}
E403 = {"description": "Accès refusé"}
E422 = {"description": "Données invalides"}
E429 = {"description": "Trop de tentatives"}

GENERIC_EMAIL_SENT = "Si un compte correspond à cette adresse, un email vient d'être envoyé."


def _authenticated(
    db: DbSession, response: Response, result: service.Authenticated
) -> AuthenticatedOut:
    cookies.set_auth_cookies(
        response, result.tokens.refresh_token, result.tokens.session.expires_at
    )
    response.headers["Cache-Control"] = "no-store"
    return AuthenticatedOut(
        access_token=result.tokens.access_token,
        expires_at=result.tokens.access_expires_at,
        user=session_user(db, result.user),
        recovery_codes_remaining=result.recovery_codes_remaining,
    )


# --- Inscription et vérification -------------------------------------------------------------


@router.post(
    "/register",
    status_code=status.HTTP_202_ACCEPTED,
    response_model=Message,
    summary="Créer un compte client ou ingénieur",
    description="Inscription publique pour les clients et ingénieurs. La réponse est identique que "
    "l'adresse soit déjà utilisée ou non (anti-énumération) ; un email de vérification est envoyé.",
    responses={422: E422, 429: E429},
)
def register(body: RegisterIn, db: DbSession, client: Client, notifier: NotifierDep) -> Message:
    service.register(
        db,
        email=body.email,
        password=body.password,
        first_name=body.first_name,
        last_name=body.last_name,
        phone=body.phone,
        accept_terms=body.accept_terms,
        terms_version_id=body.terms_version_id,
        account_type=body.account_type,
        engineer_profile=body.engineer_profile,
        client=client,
        notifier=notifier,
    )
    return Message(message="Vérifiez votre boîte de réception pour confirmer votre adresse email.")


@router.post(
    "/verify-email",
    response_model=Message,
    summary="Confirmer l'adresse email",
    responses={400: E400},
)
def verify_email(body: TokenIn, db: DbSession, client: Client) -> Message:
    service.verify_email(db, body.token, client)
    return Message(message="Adresse confirmée. Vous pouvez vous connecter.")


@router.post(
    "/resend-verification",
    status_code=status.HTTP_202_ACCEPTED,
    response_model=Message,
    summary="Renvoyer le lien de vérification",
    responses={429: E429},
)
def resend_verification(
    body: EmailField, db: DbSession, client: Client, notifier: NotifierDep
) -> Message:
    service.resend_verification(db, body.email, client, notifier)
    return Message(message=GENERIC_EMAIL_SENT)


# --- Connexion -------------------------------------------------------------------------------


@router.post(
    "/login",
    response_model=LoginOut,
    summary="Se connecter",
    description="Renvoie soit une session (`authenticated`), soit un challenge MFA "
    "(`mfa_required` ou `mfa_enrollment_required`). Aucun jeton d'accès n'est délivré avant "
    "la validation du second facteur.",
    responses={401: E401, 403: E403, 429: E429},
)
def login(
    body: LoginIn, response: Response, db: DbSession, client: Client, notifier: NotifierDep
) -> LoginOut:
    return _login_out(db, response, service.login(db, body.email, body.password, client, notifier))


def _login_out(db: DbSession, response: Response, result: service.LoginResult) -> LoginOut:
    if isinstance(result, service.ChallengeIssued):
        if result.purpose == "login":
            return MfaRequiredOut(challenge_token=result.token, expires_at=result.expires_at)
        return MfaEnrollmentRequiredOut(challenge_token=result.token, expires_at=result.expires_at)
    return _authenticated(db, response, result)


# --- Connexion Google ------------------------------------------------------------------------

GOOGLE_COOKIE = "iolty_google"


def _google_cookie_path() -> str:
    return f"{get_settings().api_prefix}/auth/google"


def _require_google() -> None:
    if not get_settings().google_enabled:
        raise not_found("Connexion Google non configurée.")


def _front_redirect(path: str) -> RedirectResponse:
    target = f"{get_settings().frontend_url.rstrip('/')}{path}"
    redirect = RedirectResponse(target, status_code=status.HTTP_302_FOUND)
    redirect.delete_cookie(GOOGLE_COOKIE, path=_google_cookie_path())
    redirect.headers["Cache-Control"] = "no-store"
    redirect.headers["Referrer-Policy"] = "no-referrer"
    return redirect


@router.get(
    "/providers",
    response_model=ProvidersOut,
    summary="Fournisseurs de connexion disponibles",
)
def providers() -> ProvidersOut:
    return ProvidersOut(google=get_settings().google_enabled)


@router.get(
    "/google/start",
    status_code=status.HTTP_302_FOUND,
    response_class=RedirectResponse,
    summary="Démarrer la connexion Google",
    description="Redirige vers Google (OpenID Connect, PKCE). `accept_terms=true` est requis pour "
    "créer un compte client s'il n'en existe pas encore, avec `terms_version_id` dès que des "
    "conditions sont publiées.",
    responses={404: {"description": "Connexion Google non configurée"}, 429: E429},
)
def google_start(
    db: DbSession,
    client: Client,
    accept_terms: bool = False,
    terms_version_id: uuid.UUID | None = None,
) -> RedirectResponse:
    _require_google()
    rate_limit.hit(db, f"google_start:ip:{client.ip}", limit=20, window=timedelta(minutes=15))
    flow = google.new_flow(accept_terms, terms_version_id)
    redirect = RedirectResponse(google.authorization_url(flow), status_code=status.HTTP_302_FOUND)
    settings = get_settings()
    redirect.set_cookie(
        GOOGLE_COOKIE,
        google.seal(flow),
        max_age=int(google.STATE_TTL.total_seconds()),
        path=_google_cookie_path(),
        domain=settings.cookie_domain,
        secure=settings.cookie_secure,
        httponly=True,
        # Lax : le cookie doit accompagner le retour de Google (navigation venant d'un autre site).
        samesite="lax",
    )
    redirect.headers["Cache-Control"] = "no-store"
    return redirect


@router.get(
    "/google/callback",
    status_code=status.HTTP_302_FOUND,
    response_class=RedirectResponse,
    summary="Retour de Google",
    description="Vérifie l'état et le jeton d'identité, puis redirige vers l'interface avec un "
    "ticket à usage unique (dans le fragment d'URL, jamais envoyé aux serveurs).",
    responses={404: {"description": "Connexion Google non configurée"}},
)
def google_callback(
    request: Request,
    db: DbSession,
    client: Client,
    notifier: NotifierDep,
    code: Annotated[str | None, Query(max_length=2048)] = None,
    state: Annotated[str | None, Query(max_length=256)] = None,
    error: Annotated[str | None, Query(max_length=256)] = None,
) -> RedirectResponse:
    _require_google()
    if error:
        return _front_redirect("/connexion?google=cancelled")
    rate_limit.hit(db, f"google_callback:ip:{client.ip}", limit=30, window=timedelta(minutes=15))
    try:
        flow = google.unseal(request.cookies.get(GOOGLE_COOKIE), state)
        if not code:
            raise google.GoogleError("code absent")
        identity = google.exchange_code(code, flow)
    except google.GoogleError as exc:
        logger.warning("Connexion Google refusée : %s", exc)
        return _front_redirect("/connexion?google=failed")
    try:
        ticket = service.google_sign_in(db, identity, flow, client, notifier)
    except service.GoogleSignInError as exc:
        if exc.code == "terms_required":
            return _front_redirect("/inscription?google=cgu")
        return _front_redirect(f"/connexion?google={exc.code}")
    return _front_redirect(f"/connexion/google#token={ticket}")


@router.post(
    "/google/complete",
    response_model=LoginOut,
    summary="Terminer la connexion Google",
    description="Échange le ticket à usage unique (2 minutes) contre une session ou un défi MFA, "
    "exactement comme après un mot de passe.",
    responses={400: E400, 403: E403, 429: E429},
)
def google_complete(
    body: TokenIn, response: Response, db: DbSession, client: Client, notifier: NotifierDep
) -> LoginOut:
    return _login_out(db, response, service.complete_google(db, body.token, client, notifier))


@router.post(
    "/mfa/verify",
    response_model=AuthenticatedOut,
    summary="Valider le code TOTP de connexion",
    responses={400: E400, 401: E401},
)
def mfa_verify(
    body: MfaChallengeIn, response: Response, db: DbSession, client: Client, notifier: NotifierDep
) -> AuthenticatedOut:
    return _authenticated(
        db,
        response,
        service.verify_mfa_login(db, body.challenge_token, body.code, client, notifier),
    )


@router.post(
    "/mfa/recovery/verify",
    response_model=AuthenticatedOut,
    summary="Se connecter avec un code de récupération",
    responses={400: E400, 401: E401},
)
def mfa_recovery_verify(
    body: RecoveryChallengeIn,
    response: Response,
    db: DbSession,
    client: Client,
    notifier: NotifierDep,
) -> AuthenticatedOut:
    result = service.verify_recovery_login(
        db, body.challenge_token, body.recovery_code, client, notifier
    )
    return _authenticated(db, response, result)


@router.post(
    "/mfa/enrollment/setup",
    response_model=MfaSetupOut,
    summary="Configurer la MFA obligatoire (pendant la connexion)",
    responses={401: E401},
)
def mfa_enrollment_setup(body: EnrollmentIn, response: Response, db: DbSession) -> MfaSetupOut:
    response.headers["Cache-Control"] = "no-store"
    data = service.enrollment_setup(db, body.challenge_token)
    return MfaSetupOut(secret=data.secret, otpauth_uri=data.otpauth_uri)


@router.post(
    "/mfa/enrollment/confirm",
    response_model=EnrollmentConfirmOut,
    summary="Activer la MFA obligatoire et ouvrir la session",
    responses={400: E400, 401: E401},
)
def mfa_enrollment_confirm(
    body: EnrollmentConfirmIn,
    response: Response,
    db: DbSession,
    client: Client,
    notifier: NotifierDep,
) -> EnrollmentConfirmOut:
    result, codes = service.enrollment_confirm(
        db, body.challenge_token, body.code, client, notifier
    )
    base = _authenticated(db, response, result)
    return EnrollmentConfirmOut(**base.model_dump(), recovery_codes=codes)


# --- Jetons et déconnexion -------------------------------------------------------------------


@router.post(
    "/refresh",
    response_model=AuthenticatedOut,
    summary="Renouveler le jeton d'accès",
    description="Utilise le cookie HttpOnly `iolty_refresh` et l'en-tête `X-CSRF-Token`. Le jeton "
    "de renouvellement est remplacé à chaque appel ; la réutilisation d'un ancien jeton révoque la "
    "session.",
    responses={401: E401, 403: E403},
)
def refresh(
    request: Request, response: Response, db: DbSession, client: Client
) -> AuthenticatedOut:
    cookies.require_csrf(request)
    raw = cookies.refresh_cookie(request)
    if raw is None:
        raise unauthorized("invalid_refresh", "Session expirée. Reconnectez-vous.")
    try:
        user, tokens = sessions.rotate(db, raw, client)
    except AppError:
        cookies.clear_auth_cookies(response)
        raise
    return _authenticated(db, response, service.Authenticated(user, tokens))


@router.post(
    "/logout",
    status_code=status.HTTP_204_NO_CONTENT,
    summary="Se déconnecter (session courante)",
    responses={403: E403},
)
def logout(request: Request, response: Response, db: DbSession, client: Client) -> Response:
    cookies.require_csrf(request)
    raw = cookies.refresh_cookie(request)
    if raw is not None:
        service.logout(db, sessions.find_by_refresh(db, raw), client)
    resp = Response(status_code=status.HTTP_204_NO_CONTENT)
    cookies.clear_auth_cookies(resp)
    return resp


@router.post(
    "/logout-all",
    status_code=status.HTTP_204_NO_CONTENT,
    summary="Se déconnecter de tous les appareils",
    responses={401: E401},
)
def logout_all(auth: Auth, db: DbSession, client: Client) -> Response:
    service.logout_all(db, auth.user, client)
    resp = Response(status_code=status.HTTP_204_NO_CONTENT)
    cookies.clear_auth_cookies(resp)
    return resp


# --- Mot de passe ----------------------------------------------------------------------------


@router.post(
    "/forgot-password",
    status_code=status.HTTP_202_ACCEPTED,
    response_model=Message,
    summary="Demander un lien de réinitialisation",
    responses={429: E429},
)
def forgot_password(
    body: EmailField, db: DbSession, client: Client, notifier: NotifierDep
) -> Message:
    service.forgot_password(db, body.email, client, notifier)
    return Message(message=GENERIC_EMAIL_SENT)


@router.post(
    "/reset-password",
    response_model=Message,
    summary="Réinitialiser le mot de passe",
    responses={400: E400, 422: E422},
)
def reset_password(
    body: ResetPasswordIn, db: DbSession, client: Client, notifier: NotifierDep
) -> Message:
    service.reset_password(db, body.token, body.password, client, notifier)
    return Message(message="Mot de passe modifié. Vous pouvez vous connecter.")


@router.post(
    "/change-password",
    response_model=Message,
    summary="Changer son mot de passe",
    responses={401: E401, 422: E422, 429: E429},
)
def change_password(
    body: ChangePasswordIn, auth: Auth, db: DbSession, client: Client, notifier: NotifierDep
) -> Message:
    if not auth.can("security.manage"):
        raise forbidden("permission_denied", "Vous n'avez pas les droits nécessaires.")
    service.change_password(
        db, auth.user, auth.session.id, body.current_password, body.new_password, client, notifier
    )
    return Message(message="Mot de passe modifié. Vos autres sessions ont été fermées.")


# --- MFA du compte connecté ------------------------------------------------------------------


def _security(auth: Auth) -> Auth:
    if not auth.can("security.manage"):
        raise forbidden("permission_denied", "Vous n'avez pas les droits nécessaires.")
    return auth


SecurityAuth = Annotated[Auth, Depends(_security)]


@router.get("/mfa/status", response_model=MfaStatusOut, summary="État de la MFA")
def mfa_status(auth: SecurityAuth, db: DbSession) -> MfaStatusOut:
    record = mfa.get_mfa(db, auth.user)
    enabled = bool(record and record.enabled_at)
    return MfaStatusOut(
        enabled=enabled,
        enabled_at=record.enabled_at if record else None,
        required_by_role=auth.user.role.mfa_required,
        recovery_codes_remaining=mfa.remaining_recovery_codes(db, auth.user) if enabled else 0,
    )


@router.post(
    "/mfa/setup",
    response_model=MfaSetupOut,
    summary="Démarrer l'activation (réauthentification)",
    responses={400: E400, 422: E422},
)
def mfa_setup(
    body: PasswordIn, auth: SecurityAuth, response: Response, db: DbSession
) -> MfaSetupOut:
    service.reauthenticate(db, auth.user, body.password)
    data = mfa.start_setup(db, auth.user)
    db.commit()
    response.headers["Cache-Control"] = "no-store"
    return MfaSetupOut(secret=data.secret, otpauth_uri=data.otpauth_uri)


@router.post(
    "/mfa/enable",
    response_model=RecoveryCodesOut,
    summary="Activer la MFA (premier code)",
    responses={400: E400},
)
def mfa_enable(
    body: MfaCodeIn,
    auth: SecurityAuth,
    response: Response,
    db: DbSession,
    client: Client,
    notifier: NotifierDep,
) -> RecoveryCodesOut:
    codes = mfa.confirm_setup(db, auth.user, body.code)
    audit.record(
        db,
        "mfa.enabled",
        actor_id=auth.user.id,
        target_type="user",
        target_id=auth.user.id,
        client=client,
    )
    db.commit()
    notifier.mfa_enabled(auth.user.email, auth.user.first_name)
    response.headers["Cache-Control"] = "no-store"
    return RecoveryCodesOut(recovery_codes=codes)


def _check_second_factor(db: DbSession, auth: Auth, code: str) -> None:
    ok = (
        mfa.verify_totp(db, auth.user, code)
        if code.isdigit()
        else mfa.use_recovery_code(db, auth.user, code)
    )
    if not ok:
        db.commit()
        raise AppError(
            400,
            "invalid_mfa_code",
            "Code incorrect.",
            [{"field": "code", "message": "Code incorrect."}],
        )


@router.post(
    "/mfa/disable",
    response_model=Message,
    summary="Désactiver la MFA",
    responses={400: E400, 403: E403, 422: E422},
)
def mfa_disable(
    body: PasswordAndCodeIn,
    auth: SecurityAuth,
    db: DbSession,
    client: Client,
    notifier: NotifierDep,
) -> Message:
    if auth.user.role.mfa_required:
        raise forbidden(
            "mfa_required_by_role", "La double authentification est obligatoire pour votre rôle."
        )
    if not mfa.is_enabled(db, auth.user):
        raise bad_request("mfa_not_enabled", "La double authentification n'est pas active.")
    service.reauthenticate(db, auth.user, body.password)
    _check_second_factor(db, auth, body.code)
    mfa.disable(db, auth.user)
    audit.record(
        db,
        "mfa.disabled",
        actor_id=auth.user.id,
        target_type="user",
        target_id=auth.user.id,
        client=client,
    )
    db.commit()
    notifier.mfa_disabled(auth.user.email, auth.user.first_name)
    return Message(message="Double authentification désactivée.")


@router.post(
    "/mfa/recovery/regenerate",
    response_model=RecoveryCodesOut,
    summary="Régénérer les codes de récupération",
    responses={400: E400, 422: E422},
)
def mfa_regenerate(
    body: PasswordAndCodeIn,
    auth: SecurityAuth,
    response: Response,
    db: DbSession,
    client: Client,
    notifier: NotifierDep,
) -> RecoveryCodesOut:
    if not mfa.is_enabled(db, auth.user):
        raise bad_request("mfa_not_enabled", "La double authentification n'est pas active.")
    service.reauthenticate(db, auth.user, body.password)
    _check_second_factor(db, auth, body.code)
    codes = mfa.regenerate_recovery_codes(db, auth.user)
    audit.record(
        db,
        "mfa.recovery_regenerated",
        actor_id=auth.user.id,
        target_type="user",
        target_id=auth.user.id,
        client=client,
    )
    db.commit()
    notifier.recovery_codes_regenerated(auth.user.email, auth.user.first_name)
    response.headers["Cache-Control"] = "no-store"
    return RecoveryCodesOut(recovery_codes=codes)


# --- Invitations (côté invité) ---------------------------------------------------------------


@router.get(
    "/invitations/{token}",
    response_model=InvitationPreviewOut,
    summary="Consulter une invitation",
    responses={400: E400},
)
def invitation_preview(token: str, db: DbSession) -> InvitationPreviewOut:
    invitation = invitations.open_invitation(db, token)
    return InvitationPreviewOut(
        email=invitation.email,
        first_name=invitation.first_name,
        last_name=invitation.last_name,
        role_name=invitation.role.name,
        expires_at=invitation.expires_at,
    )


@router.post(
    "/invitations/accept",
    response_model=Message,
    status_code=status.HTTP_201_CREATED,
    summary="Accepter une invitation",
    responses={400: E400, 422: E422},
)
def invitation_accept(body: AcceptInvitationIn, db: DbSession, client: Client) -> Message:
    invitations.accept(db, body, client)
    return Message(message="Compte créé. Connectez-vous pour terminer la configuration.")
