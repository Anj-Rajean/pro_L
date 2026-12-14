"""Catalogue des permissions et rôles système (source unique du seed)."""

from __future__ import annotations

from dataclasses import dataclass


@dataclass(frozen=True)
class PermissionDef:
    code: str
    category: str
    description: str


PERMISSIONS: tuple[PermissionDef, ...] = (
    # Compte personnel
    PermissionDef("profile.read", "Compte", "Consulter son profil"),
    PermissionDef("profile.update", "Compte", "Modifier son profil"),
    PermissionDef("security.manage", "Compte", "Gérer sa sécurité (mot de passe, MFA, sessions)"),
    PermissionDef("legal.acceptances.read_own", "Compte", "Consulter ses acceptations juridiques"),
    PermissionDef(
        "privacy.preferences.read_own", "Compte", "Consulter ses choix de confidentialité"
    ),
    PermissionDef(
        "privacy.preferences.update_own", "Compte", "Modifier ses choix de confidentialité"
    ),
    # Administration des comptes
    PermissionDef("users.read", "Administration", "Consulter les utilisateurs"),
    PermissionDef("users.create", "Administration", "Créer et inviter des utilisateurs"),
    PermissionDef("users.update", "Administration", "Modifier les utilisateurs"),
    PermissionDef("users.suspend", "Administration", "Suspendre ou désactiver un compte"),
    PermissionDef("users.activate", "Administration", "Réactiver un compte"),
    PermissionDef("users.change_role", "Administration", "Changer le rôle d'un utilisateur"),
    PermissionDef("roles.read", "Administration", "Consulter les rôles"),
    PermissionDef("roles.manage", "Administration", "Créer et modifier les rôles"),
    PermissionDef("permissions.manage", "Administration", "Modifier la matrice des permissions"),
    PermissionDef("sessions.revoke", "Administration", "Révoquer les sessions d'un utilisateur"),
    PermissionDef("mfa.reset", "Administration", "Lancer la récupération MFA d'un utilisateur"),
    PermissionDef("audit.read", "Administration", "Consulter le journal d'audit"),
    PermissionDef("stats.read", "Administration", "Consulter les statistiques utilisateurs"),
    PermissionDef("policy.manage", "Administration", "Gérer la politique de sécurité"),
    PermissionDef(
        "catalog.manage",
        "Administration",
        "Gérer le référentiel d'estimation, les prestations et le modèle de prédiction",
    ),
    PermissionDef("legal.documents.read", "Administration", "Consulter les documents juridiques"),
    PermissionDef(
        "legal.documents.create",
        "Administration",
        "Créer des documents et brouillons juridiques",
    ),
    PermissionDef("legal.documents.update", "Administration", "Modifier les brouillons juridiques"),
    PermissionDef("legal.documents.publish", "Administration", "Publier les documents juridiques"),
    PermissionDef("legal.documents.archive", "Administration", "Archiver les versions juridiques"),
    PermissionDef(
        "legal.acceptances.read_all", "Administration", "Consulter les acceptations de tous"
    ),
    PermissionDef(
        "legal.statistics.read", "Administration", "Consulter les statistiques d'acceptation"
    ),
    PermissionDef(
        "projects.read_all", "Administration", "Superviser toutes les demandes et projets"
    ),
    # Modules métier (utilisées par les modules suivants)
    PermissionDef("simulations.run", "Simulation", "Effectuer une simulation de construction"),
    PermissionDef("demands.create", "Demandes", "Soumettre une demande de construction"),
    PermissionDef("demands.read_own", "Demandes", "Consulter ses propres demandes"),
    PermissionDef("demands.read_assigned", "Demandes", "Consulter les demandes attribuées"),
    PermissionDef("demands.assign", "Demandes", "Affecter un ingénieur à une demande"),
    PermissionDef("studies.manage", "Demandes", "Réaliser les études techniques"),
    PermissionDef("quotes.read_own", "Devis", "Consulter ses devis"),
    PermissionDef("quotes.respond", "Devis", "Accepter, refuser ou faire réviser un devis"),
    PermissionDef("quotes.manage_assigned", "Devis", "Élaborer les devis des demandes attribuées"),
    PermissionDef("projects.read_own", "Projets", "Consulter ses propres projets"),
    PermissionDef("projects.read_assigned", "Projets", "Consulter les projets attribués"),
    PermissionDef("projects.manage_assigned", "Projets", "Gérer les projets attribués"),
    PermissionDef("projects.cancel", "Projets", "Annuler définitivement un projet avant démarrage"),
    PermissionDef("projects.receive", "Projets", "Valider la réception des travaux de son projet"),
    PermissionDef("tasks.create", "Planification", "Créer étapes, tâches et sous-tâches"),
    PermissionDef("tasks.update", "Planification", "Mettre à jour les tâches"),
    PermissionDef("predictions.validate", "Planification", "Valider les estimations de l'IA"),
)

PERMISSION_CODES = frozenset(p.code for p in PERMISSIONS)
# Permissions d'administration : on ne peut accorder que celles que l'on détient soi-même.
ADMIN_PERMISSION_CODES = frozenset(p.code for p in PERMISSIONS if p.category == "Administration")

_ACCOUNT = (
    "profile.read",
    "profile.update",
    "security.manage",
    "legal.acceptances.read_own",
    "privacy.preferences.read_own",
    "privacy.preferences.update_own",
)
ACCOUNT_PERMISSIONS = frozenset(_ACCOUNT)


@dataclass(frozen=True)
class RoleDef:
    code: str
    name: str
    kind: str
    description: str
    mfa_required: bool
    permissions: tuple[str, ...]


SYSTEM_ROLES: tuple[RoleDef, ...] = (
    RoleDef(
        "CLIENT",
        "Client",
        "CLIENT",
        "Particulier qui simule, dépose des demandes et suit son projet.",
        False,
        (
            *_ACCOUNT,
            "simulations.run",
            "demands.create",
            "demands.read_own",
            "quotes.read_own",
            "quotes.respond",
            "projects.read_own",
            "projects.receive",
        ),
    ),
    RoleDef(
        "ENGINEER",
        "Ingénieur",
        "ENGINEER",
        "Réalise les études, les devis et pilote les projets attribués.",
        True,
        (
            *_ACCOUNT,
            "simulations.run",
            "demands.read_assigned",
            "studies.manage",
            "quotes.manage_assigned",
            "projects.read_assigned",
            "projects.manage_assigned",
            "tasks.create",
            "tasks.update",
            "predictions.validate",
        ),
    ),
    RoleDef(
        "ADMIN",
        "Administrateur",
        "ADMIN",
        "Administre les comptes, les rôles et la sécurité.",
        True,
        (
            *_ACCOUNT,
            "users.read",
            "users.create",
            "users.update",
            "users.suspend",
            "users.activate",
            "users.change_role",
            "roles.read",
            "roles.manage",
            "permissions.manage",
            "sessions.revoke",
            "mfa.reset",
            "audit.read",
            "stats.read",
            "policy.manage",
            "catalog.manage",
            "legal.documents.read",
            "legal.documents.create",
            "legal.documents.update",
            "legal.documents.publish",
            "legal.documents.archive",
            "legal.acceptances.read_all",
            "legal.statistics.read",
            "projects.read_all",
            "projects.cancel",
            "demands.assign",
        ),
    ),
)

# Permissions qu'aucune modification de la matrice ne peut retirer au rôle système ADMIN :
# sans elles, plus personne ne pourrait administrer la plateforme.
LOCKED_ADMIN_PERMISSIONS = frozenset(
    {"users.read", "users.activate", "roles.read", "roles.manage", "permissions.manage"}
)
