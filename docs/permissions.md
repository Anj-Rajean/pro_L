# Rôles et permissions (RBAC)

## Modèle

Un utilisateur possède **un rôle** ; un rôle regroupe des **permissions**. Chaque route protégée de l'API déclare la ou les permissions qu'elle exige (`require_permission("users.suspend")`) : la vérification est **toujours faite côté serveur**. L'interface utilise les mêmes codes (`can("users.suspend")`) uniquement pour masquer ce qui serait refusé.

Le **visiteur** n'a pas de rôle enregistré : il n'accède qu'aux routes publiques (inscription, connexion, réinitialisation, invitation, pages d'information).

```mermaid
classDiagram
    class User {
        UUID id
        string email
        string status
        datetime deleted_at
    }
    class Role {
        UUID id
        string code
        string name
        string kind  CLIENT | ENGINEER | ADMIN
        bool is_system
        bool mfa_required
    }
    class Permission {
        UUID id
        string code
        string category
        string description
    }
    class ClientProfile
    class EngineerProfile
    User "*" --> "1" Role : role_id
    Role "*" -- "*" Permission : role_permissions
    User "1" -- "0..1" ClientProfile
    User "1" -- "0..1" EngineerProfile
```

La **famille** (`kind`) d'un rôle détermine l'espace d'accueil et le profil associé (client ou ingénieur) ; les permissions déterminent ce que l'utilisateur peut faire. Un rôle personnalisé (par exemple « Chef de chantier », famille Ingénieur) se crée dans *Administration → Rôles*, puis reçoit ses permissions dans la matrice.

## Matrice par défaut des rôles système

Créée par le seed lors de la première installation. Le seed ne réécrit **jamais** une matrice déjà modifiée par un administrateur. 🔒 : permission verrouillée sur le rôle Administrateur.

| Catégorie | Permission | Description | Client | Ingénieur | Administrateur |
|---|---|---|:-:|:-:|:-:|
| Compte | `profile.read` | Consulter son profil | ✔ | ✔ | ✔ |
| Compte | `profile.update` | Modifier son profil | ✔ | ✔ | ✔ |
| Compte | `security.manage` | Gérer sa sécurité (mot de passe, MFA, sessions) | ✔ | ✔ | ✔ |
| Compte | `legal.acceptances.read_own` | Consulter ses acceptations juridiques | ✔ | ✔ | ✔ |
| Compte | `privacy.preferences.read_own` | Consulter ses choix de confidentialité | ✔ | ✔ | ✔ |
| Compte | `privacy.preferences.update_own` | Modifier ses choix de confidentialité | ✔ | ✔ | ✔ |
| Administration | `users.read` | Consulter les utilisateurs |  |  | ✔ 🔒 |
| Administration | `users.create` | Créer et inviter des utilisateurs |  |  | ✔ |
| Administration | `users.update` | Modifier les utilisateurs |  |  | ✔ |
| Administration | `users.suspend` | Suspendre ou désactiver un compte |  |  | ✔ |
| Administration | `users.activate` | Réactiver un compte |  |  | ✔ 🔒 |
| Administration | `users.change_role` | Changer le rôle d'un utilisateur |  |  | ✔ |
| Administration | `roles.read` | Consulter les rôles |  |  | ✔ 🔒 |
| Administration | `roles.manage` | Créer et modifier les rôles |  |  | ✔ 🔒 |
| Administration | `permissions.manage` | Modifier la matrice des permissions |  |  | ✔ 🔒 |
| Administration | `sessions.revoke` | Révoquer les sessions d'un utilisateur |  |  | ✔ |
| Administration | `mfa.reset` | Lancer la récupération MFA d'un utilisateur |  |  | ✔ |
| Administration | `audit.read` | Consulter le journal d'audit |  |  | ✔ |
| Administration | `stats.read` | Consulter les statistiques utilisateurs |  |  | ✔ |
| Administration | `policy.manage` | Gérer la politique de sécurité |  |  | ✔ |
| Administration | `catalog.manage` | Gérer le référentiel d'estimation, les prestations et le modèle de prédiction |  |  | ✔ |
| Administration | `legal.documents.read` | Consulter les documents juridiques |  |  | ✔ |
| Administration | `legal.documents.create` | Créer des documents et brouillons juridiques |  |  | ✔ |
| Administration | `legal.documents.update` | Modifier les brouillons juridiques |  |  | ✔ |
| Administration | `legal.documents.publish` | Publier les documents juridiques |  |  | ✔ |
| Administration | `legal.documents.archive` | Archiver les versions juridiques |  |  | ✔ |
| Administration | `legal.acceptances.read_all` | Consulter les acceptations de tous |  |  | ✔ |
| Administration | `legal.statistics.read` | Consulter les statistiques d'acceptation |  |  | ✔ |
| Administration | `projects.read_all` | Superviser toutes les demandes et projets |  |  | ✔ |
| Simulation | `simulations.run` | Effectuer une simulation de construction | ✔ | ✔ |  |
| Demandes | `demands.create` | Soumettre une demande de construction | ✔ |  |  |
| Demandes | `demands.read_own` | Consulter ses propres demandes | ✔ |  |  |
| Demandes | `demands.read_assigned` | Consulter les demandes attribuées |  | ✔ |  |
| Demandes | `demands.assign` | Affecter un ingénieur à une demande |  |  | ✔ |
| Demandes | `studies.manage` | Réaliser les études techniques |  | ✔ |  |
| Devis | `quotes.read_own` | Consulter ses devis | ✔ |  |  |
| Devis | `quotes.respond` | Accepter, refuser ou faire réviser un devis | ✔ |  |  |
| Devis | `quotes.manage_assigned` | Élaborer les devis des demandes attribuées |  | ✔ |  |
| Projets | `projects.read_own` | Consulter ses propres projets | ✔ |  |  |
| Projets | `projects.read_assigned` | Consulter les projets attribués |  | ✔ |  |
| Projets | `projects.manage_assigned` | Gérer les projets attribués |  | ✔ |  |
| Projets | `projects.cancel` | Annuler définitivement un projet non démarré avec motif |  |  | ✔ |
| Projets | `projects.receive` | Valider la réception des travaux de son projet | ✔ |  |  |
| Planification | `tasks.create` | Créer étapes, tâches et sous-tâches |  | ✔ |  |
| Planification | `tasks.update` | Mettre à jour les tâches |  | ✔ |  |
| Planification | `predictions.validate` | Valider les estimations de l'IA |  | ✔ |  |

Les permissions des catégories *Simulation*, *Demandes*, *Devis*, *Projets* et *Planification* sont utilisées par les modules métier ([modules-metier.md](modules-metier.md)). Lors d'une mise à jour, le seed ajoute aux rôles système les permissions **nouvellement créées** (par exemple `catalog.manage`). Il ne retire jamais une permission et ne modifie pas une matrice déjà personnalisée.

## Garde-fous (contre l'élévation de privilèges)

| Règle | Où | Code d'erreur |
|---|---|---|
| Aucune action sensible sur **son propre compte** (suspension, désactivation, rôle, sessions, MFA) | `admin/service.py` `_not_self` | 403 `self_action_forbidden` |
| On ne peut **accorder une permission d'administration** (rôle, matrice, invitation) que si on la détient soi-même | `_can_grant` | 403 `privilege_escalation` |
| Impossible de suspendre, désactiver ou rétrograder **le dernier administrateur actif** | `_protect_last_admin` | 409 `last_admin` |
| Un administrateur ne modifie pas les permissions **de son propre rôle** | `set_role_permissions` | 403 `self_role_edit` |
| Le rôle système ADMIN conserve toujours `users.read`, `users.activate`, `roles.read`, `roles.manage`, `permissions.manage` | `LOCKED_ADMIN_PERMISSIONS` | 403 `locked_permission` |
| Les rôles système ne sont pas supprimables ; un rôle attribué ou visé par une invitation ouverte non plus | `delete_role` | 403 `system_role` / 409 `role_in_use` |
| Changer un rôle exige le **mot de passe** de l'administrateur et ferme les sessions de l'utilisateur concerné | `change_role` | 422 sur `password` |
| Le rôle n'est jamais accepté à l'inscription publique (champs inconnus refusés) | `RegisterIn` (`extra="forbid"`) | 422 |

## Protection contre les IDOR

Les routes « Mon compte » (`/users/me/...`) ne prennent **aucun identifiant d'utilisateur** : elles agissent toujours sur l'utilisateur du jeton. Quand un identifiant de ressource est fourni (par exemple une session à fermer), le service vérifie qu'elle appartient bien à l'utilisateur et répond 404 sinon, sans révéler l'existence de la ressource d'autrui. Les routes `/admin/...` exigent les permissions d'administration correspondantes.

Ces règles sont couvertes par `tests/test_security.py` (client vers admin, ingénieur vers admin, profil d'autrui, session d'autrui) et `tests/test_admin.py` (`test_delegated_admin_cannot_escalate`, `test_last_admin_protection`).

## Matrice dans l'interface

*Administration → Permissions* affiche la matrice d'un rôle par catégorie. Les permissions verrouillées sont signalées (« Permission verrouillée ») et non modifiables ; sans `permissions.manage`, la page est en lecture seule. Les modifications sont enregistrées en une fois et tracées dans le journal d'audit (permissions ajoutées et retirées).
