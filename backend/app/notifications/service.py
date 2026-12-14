"""Notifications par email liées au compte.

Les notifications de sécurité sont toujours envoyées : elles ne dépendent pas des préférences.
"""

from __future__ import annotations

from datetime import datetime

from fastapi import BackgroundTasks

from app.core.clock import MADAGASCAR
from app.core.config import get_settings
from app.notifications.email import OutgoingEmail, deliver
from app.notifications.templates import Action, render


def _url(path: str, token: str) -> str:
    return f"{get_settings().frontend_url.rstrip('/')}{path}#token={token}"


def _fmt(dt: datetime) -> str:
    return dt.strftime("%d/%m/%Y à %H:%M UTC")


class Notifier:
    """Construit les emails et les confie aux tâches de fond de la requête."""

    def __init__(self, background: BackgroundTasks) -> None:
        self._background = background

    def _send(self, message: OutgoingEmail) -> None:
        self._background.add_task(deliver, message)

    # --- Compte ---------------------------------------------------------------------------
    def verify_email(self, to: str, name: str, token: str) -> None:
        hours = get_settings().email_verification_hours
        self._send(
            render(
                to,
                "Confirmez votre adresse email",
                name,
                [
                    "Bienvenue sur IOLTY. Confirmez votre adresse pour activer votre compte.",
                    f"Ce lien est valable {hours} heures et ne peut être utilisé qu'une fois.",
                ],
                Action("Confirmer mon adresse", _url("/verifier-email", token)),
                footer="Si vous n'avez pas créé de compte IOLTY, ignorez ce message.",
            )
        )

    def registration_attempt_on_existing(self, to: str, name: str) -> None:
        self._send(
            render(
                to,
                "Tentative d'inscription",
                name,
                [
                    "Quelqu'un a essayé de créer un compte IOLTY avec votre adresse, "
                    "qui possède déjà un compte.",
                    "Si c'était vous, connectez-vous ou utilisez « Mot de passe oublié ».",
                ],
                Action("Se connecter", f"{get_settings().frontend_url.rstrip('/')}/connexion"),
            )
        )

    def invitation(self, to: str, name: str, role_name: str, inviter: str, token: str) -> None:
        hours = get_settings().invitation_hours
        self._send(
            render(
                to,
                "Invitation à rejoindre IOLTY",
                name,
                [
                    f"{inviter} vous invite à rejoindre IOLTY en tant que {role_name}.",
                    f"Cette invitation est valable {hours} heures.",
                ],
                Action("Accepter l'invitation", _url("/invitation", token)),
                footer="Si vous ne vous attendiez pas à cette invitation, ignorez ce message.",
            )
        )

    def password_reset(self, to: str, name: str, token: str) -> None:
        minutes = get_settings().password_reset_minutes
        self._send(
            render(
                to,
                "Réinitialisation du mot de passe",
                name,
                [
                    "Une réinitialisation de votre mot de passe a été demandée.",
                    f"Ce lien est valable {minutes} minutes et ne peut être utilisé qu'une fois.",
                ],
                Action("Choisir un nouveau mot de passe", _url("/reinitialiser", token)),
                footer="Si vous n'avez rien demandé, ignorez ce message : votre mot de passe "
                "reste inchangé.",
            )
        )

    # --- Suivi métier (soumis aux préférences, vérifiées par l'appelant) ----------------------
    def business_update(self, to: str, name: str, subject: str, sentence: str, path: str) -> None:
        url = f"{get_settings().frontend_url.rstrip('/')}{path}"
        self._send(
            render(
                to,
                subject,
                name,
                [sentence],
                Action("Ouvrir dans IOLTY", url),
                category="Suivi de votre projet",
                footer="Vous pouvez désactiver ces emails dans Mon compte › Notifications.",
            )
        )

    # --- Documents juridiques (toujours envoyés) --------------------------------------------
    def legal_update(
        self,
        to: str,
        name: str,
        title: str,
        version: str,
        effective_at: datetime,
        summary: str | None,
        path: str,
    ) -> None:
        day = effective_at.astimezone(MADAGASCAR).strftime("%d/%m/%Y")
        self._send(
            render(
                to,
                f"{title} : version {version}",
                name,
                [
                    f"La version {version} du document « {title} » s'applique à partir du {day}.",
                    *([f"Ce qui change : {summary}"] if summary else []),
                    "Votre accord vous sera demandé dans IOLTY. Vous pouvez refuser : votre compte "
                    "et vos données sont conservés.",
                ],
                Action("Lire le document", f"{get_settings().frontend_url.rstrip('/')}{path}"),
                category="Documents juridiques",
                footer="Retrouvez vos documents et vos décisions dans votre espace IOLTY.",
            )
        )

    # --- Sécurité (toujours envoyées) ------------------------------------------------------
    def security_event(self, to: str, name: str, subject: str, sentence: str) -> None:
        self._send(render(to, subject, name, [sentence], category="Sécurité du compte"))

    def password_changed(self, to: str, name: str) -> None:
        self.security_event(
            to,
            name,
            "Mot de passe modifié",
            "Le mot de passe de votre compte vient d'être modifié. "
            "Vos autres sessions ont été déconnectées.",
        )

    def email_change_requested(self, to_new: str, name: str, token: str) -> None:
        hours = get_settings().email_verification_hours
        self._send(
            render(
                to_new,
                "Confirmez votre nouvelle adresse",
                name,
                [
                    "Confirmez cette adresse pour qu'elle devienne celle de votre compte IOLTY.",
                    f"Ce lien est valable {hours} heures.",
                ],
                Action("Confirmer la nouvelle adresse", _url("/confirmer-email", token)),
            )
        )

    def email_change_notice(self, to_old: str, name: str, new_email: str) -> None:
        masked = _mask(new_email)
        self.security_event(
            to_old,
            name,
            "Changement d'adresse email",
            f"Un changement d'adresse vers {masked} a été demandé pour votre compte.",
        )

    def email_changed(self, to_old: str, name: str) -> None:
        self.security_event(
            to_old,
            name,
            "Adresse email modifiée",
            "L'adresse email de votre compte a été modifiée. Ce message est le dernier envoyé "
            "à cette adresse.",
        )

    def new_device_login(
        self, to: str, name: str, device: str, browser: str, ip: str | None, at: datetime
    ) -> None:
        where = f" depuis l'adresse IP {ip}" if ip else ""
        self.security_event(
            to,
            name,
            "Nouvelle connexion",
            f"Nouvelle connexion le {_fmt(at)} sur {device} ({browser}){where}.",
        )

    def mfa_enabled(self, to: str, name: str) -> None:
        self.security_event(
            to,
            name,
            "Double authentification activée",
            "La double authentification est maintenant active sur votre compte.",
        )

    def mfa_disabled(self, to: str, name: str) -> None:
        self.security_event(
            to,
            name,
            "Double authentification désactivée",
            "La double authentification a été désactivée sur votre compte.",
        )

    def mfa_reset_by_admin(self, to: str, name: str) -> None:
        self.security_event(
            to,
            name,
            "Double authentification réinitialisée",
            "Un administrateur a réinitialisé votre double authentification à la suite d'une "
            "demande de récupération. Toutes vos sessions ont été fermées ; vous devrez la "
            "configurer à nouveau à votre prochaine connexion.",
        )

    def recovery_codes_regenerated(self, to: str, name: str) -> None:
        self.security_event(
            to,
            name,
            "Codes de récupération régénérés",
            "De nouveaux codes de récupération ont été générés ; les anciens ne fonctionnent plus.",
        )

    def recovery_code_used(self, to: str, name: str, remaining: int) -> None:
        self.security_event(
            to,
            name,
            "Code de récupération utilisé",
            f"Un code de récupération a servi à vous connecter. Il vous en reste {remaining}.",
        )

    def account_suspended(self, to: str, name: str) -> None:
        self.security_event(
            to,
            name,
            "Compte suspendu",
            "Votre compte IOLTY a été suspendu par un administrateur. Contactez-le pour en "
            "connaître la raison.",
        )

    def account_activated(self, to: str, name: str) -> None:
        self.security_event(to, name, "Compte réactivé", "Votre compte IOLTY est de nouveau actif.")

    def account_deleted(self, to: str, name: str) -> None:
        self.security_event(
            to,
            name,
            "Compte supprimé",
            "Votre compte IOLTY a été supprimé à votre demande : vos données personnelles ont été "
            "effacées. Les demandes, devis et projets déjà engagés sont conservés sans votre nom. "
            "Si vous n'êtes pas à l'origine de cette suppression, contactez l'administrateur.",
        )

    def google_linked(self, to: str, name: str) -> None:
        self.security_event(
            to,
            name,
            "Connexion Google associée",
            "Votre compte Google vient d'être associé à votre compte IOLTY : vous pouvez "
            "désormais vous connecter avec Google. Si ce n'est pas vous, changez votre mot de "
            "passe et contactez l'administrateur.",
        )

    def role_changed(self, to: str, name: str, role_name: str) -> None:
        self.security_event(
            to,
            name,
            "Rôle modifié",
            f"Votre rôle sur IOLTY est désormais : {role_name}. Reconnectez-vous pour accéder "
            "à votre nouvel espace.",
        )


def _mask(email: str) -> str:
    local, _, domain = email.partition("@")
    visible = local[:2] if len(local) > 2 else local[:1]
    return f"{visible}{'•' * max(len(local) - len(visible), 1)}@{domain}"
