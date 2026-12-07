# API REST

- **Base** : `/api/v1` (même origine que l'interface).
- **Documentation interactive** : en développement, `http://127.0.0.1:8000/docs` (Swagger) et `/redoc`. Elle est désactivée en production (`/openapi.json` répond 404).
- **Authentification** : en-tête `Authorization: Bearer <jeton d'accès>`. Seules `/auth/refresh` et `/auth/logout` utilisent le cookie HttpOnly, avec l'en-tête `X-CSRF-Token`. Voir [authentification.md](authentification.md).
- **Entrées** : JSON strict, où tout champ inconnu est refusé (422). La photo de profil est envoyée en `multipart/form-data` (champ `file`).
- **Modules métier** (simulation, demandes, devis, projets, prédiction) : leurs 62 opérations sont décrites dans [modules-metier.md](modules-metier.md#routes). Les montants sont des nombres JSON en ariary.
- **Documents juridiques** (conditions, acceptations, consentements) : 19 opérations, décrites dans [legal/IMPLEMENTATION.md](legal/IMPLEMENTATION.md#api). Tant qu'une version exigée n'est pas acceptée, toute écriture hors compte, authentification et documents juridiques répond 403 `terms_acceptance_required`.
- **Pagination** des listes : `?page=1&page_size=20` (100 au maximum). Les réponses ont la forme `{items, total, page, page_size}`.

## Format des erreurs

Toutes les erreurs ont la même forme. Le champ `message` est rédigé en français et peut être affiché tel quel ; `fields` permet de placer chaque erreur sous le bon champ du formulaire.

```json
{
  "error": {
    "code": "validation_error",
    "message": "Certaines données sont invalides.",
    "fields": [
      { "field": "client_profile.postal_code", "message": "Code postal à 3 chiffres." }
    ]
  }
}
```

| Statut | Exemples de `code` |
|---|---|
| 400 | `invalid_token`, `invalid_invitation`, `invalid_status`, `invalid_mfa_code`, `mfa_not_enabled`, `invitation_accepted` |
| 401 | `not_authenticated`, `invalid_credentials`, `session_expired`, `session_revoked`, `invalid_refresh`, `mfa_challenge_invalid` |
| 403 | `csrf_failed`, `permission_denied`, `account_suspended`, `email_not_verified`, `self_action_forbidden`, `privilege_escalation`, `locked_permission`, `mfa_required_by_role` |
| 404 | `not_found` (y compris pour une ressource appartenant à un autre utilisateur) |
| 409 | `email_taken`, `role_exists`, `role_in_use`, `last_admin` |
| 413 | `payload_too_large` |
| 422 | `validation_error` (avec `fields`) |
| 429 | `rate_limited`, `account_locked` (en-tête `Retry-After`) |
| 500 | `internal_error` (message générique, sans détail technique) |

## Routes

La colonne *Accès* indique la permission exigée. *Connecté* signifie un jeton d'accès valide, sans permission particulière.

### Authentification

| Méthode | Chemin | Rôle | Accès | Succès |
|---|---|---|---|---|
| `POST` | `/auth/register` | Créer un compte client | Public | 202 |
| `POST` | `/auth/verify-email` | Confirmer l'adresse email | Public | 200 |
| `POST` | `/auth/resend-verification` | Renvoyer le lien de vérification | Public | 202 |
| `POST` | `/auth/login` | Se connecter | Public | 200 |
| `POST` | `/auth/mfa/verify` | Valider le code TOTP de connexion | Public | 200 |
| `POST` | `/auth/mfa/recovery/verify` | Se connecter avec un code de récupération | Public | 200 |
| `POST` | `/auth/mfa/enrollment/setup` | Configurer la MFA obligatoire (pendant la connexion) | Public | 200 |
| `POST` | `/auth/mfa/enrollment/confirm` | Activer la MFA obligatoire et ouvrir la session | Public | 200 |
| `POST` | `/auth/refresh` | Renouveler le jeton d’accès | Cookie de session + CSRF | 200 |
| `POST` | `/auth/logout` | Se déconnecter (session courante) | Cookie de session + CSRF | 204 |
| `POST` | `/auth/logout-all` | Se déconnecter de tous les appareils | Connecté | 204 |
| `POST` | `/auth/forgot-password` | Demander un lien de réinitialisation | Public | 202 |
| `POST` | `/auth/reset-password` | Réinitialiser le mot de passe | Public | 200 |
| `POST` | `/auth/change-password` | Changer son mot de passe | Connecté | 200 |
| `GET` | `/auth/mfa/status` | État de la MFA | Connecté | 200 |
| `POST` | `/auth/mfa/setup` | Démarrer l'activation (réauthentification) | Connecté | 200 |
| `POST` | `/auth/mfa/enable` | Activer la MFA (premier code) | Connecté | 200 |
| `POST` | `/auth/mfa/disable` | Désactiver la MFA | Connecté | 200 |
| `POST` | `/auth/mfa/recovery/regenerate` | Régénérer les codes de récupération | Connecté | 200 |
| `GET` | `/auth/invitations/{token}` | Consulter une invitation | Public | 200 |
| `POST` | `/auth/invitations/accept` | Accepter une invitation | Public | 201 |
| `GET` | `/auth/providers` | Fournisseurs de connexion disponibles (`{"google": bool}`) | Public | 200 |
| `GET` | `/auth/google/start` | Démarrer la connexion Google (`?accept_terms=true` pour créer un compte) | Public, si Google est configuré | 302 |
| `GET` | `/auth/google/callback` | Retour de Google ; redirige vers l’interface avec un ticket | Public, si Google est configuré | 302 |
| `POST` | `/auth/google/complete` | Échanger le ticket contre une session ou un défi MFA | Public | 200 |

### Mon compte

| Méthode | Chemin | Rôle | Accès | Succès |
|---|---|---|---|---|
| `GET` | `/users/me` | Mon profil | `profile.read` | 200 |
| `PATCH` | `/users/me` | Modifier mon profil | `profile.update` | 200 |
| `POST` | `/users/me/avatar` | Téléverser ma photo | `profile.update` | 200 |
| `DELETE` | `/users/me/avatar` | Supprimer ma photo | `profile.update` | 200 |
| `GET` | `/users/me/export` | Exporter mes données personnelles (fichier JSON, 5 par heure) | `profile.read` | 200 |
| `POST` | `/users/me/delete` | Supprimer mon compte (anonymisation) : `{password, confirmation: "SUPPRIMER"}` | `profile.read` | 204 |
| `DELETE` | `/users/me/google` | Dissocier mon compte Google (refusé sans mot de passe) | `security.manage` | 200 |
| `POST` | `/users/me/email-change` | Demander un changement d'adresse email | `security.manage` | 202 |
| `POST` | `/users/me/email-change/confirm` | Confirmer la nouvelle adresse email | Public | 200 |
| `GET` | `/users/me/permissions` | Mes permissions | `profile.read` | 200 |
| `GET` | `/users/me/notification-preferences` | Mes préférences de notification | `profile.read` | 200 |
| `PATCH` | `/users/me/notification-preferences` | Modifier mes préférences | `profile.update` | 200 |
| `GET` | `/users/me/sessions` | Mes appareils connectés | `security.manage` | 200 |
| `DELETE` | `/users/me/sessions/others` | Fermer toutes mes autres sessions | `security.manage` | 204 |
| `DELETE` | `/users/me/sessions/{session_id}` | Fermer une session | `security.manage` | 204 |
| `GET` | `/users/me/login-history` | Mon historique de connexion | `security.manage` | 200 |

### Fichiers

| Méthode | Chemin | Rôle | Accès | Succès |
|---|---|---|---|---|
| `GET` | `/media/avatars/{key}` | Photo de profil | Public | 200 |

### Administration

| Méthode | Chemin | Rôle | Accès | Succès |
|---|---|---|---|---|
| `GET` | `/admin/users` | Lister les utilisateurs | `users.read` | 200 |
| `GET` | `/admin/users/statistics` | Statistiques des utilisateurs | `stats.read` | 200 |
| `POST` | `/admin/users` | Créer un utilisateur (par invitation) | `users.create` | 201 |
| `GET` | `/admin/users/{user_id}` | Détail d'un utilisateur | `users.read` | 200 |
| `PATCH` | `/admin/users/{user_id}` | Modifier un utilisateur | `users.update` | 200 |
| `POST` | `/admin/users/{user_id}/activate` | Activer un compte | `users.activate` | 200 |
| `POST` | `/admin/users/{user_id}/suspend` | Suspendre un compte | `users.suspend` | 200 |
| `POST` | `/admin/users/{user_id}/deactivate` | Désactiver un compte (suppression logique) | `users.suspend` | 200 |
| `POST` | `/admin/users/{user_id}/anonymize` | Effacer les données personnelles d’un compte désactivé (mot de passe de l’administrateur) | `users.suspend` | 200 |
| `PUT` | `/admin/users/{user_id}/role` | Changer le rôle | `users.change_role` | 200 |
| `POST` | `/admin/users/{user_id}/revoke-sessions` | Révoquer toutes les sessions | `sessions.revoke` | 204 |
| `DELETE` | `/admin/users/{user_id}/sessions/{session_id}` | Révoquer une session | `sessions.revoke` | 204 |
| `POST` | `/admin/users/{user_id}/mfa-recovery` | Récupération MFA | `mfa.reset` | 200 |
| `GET` | `/admin/invitations` | Lister les invitations | `users.create` | 200 |
| `POST` | `/admin/invitations` | Inviter un ingénieur ou un administrateur | `users.create` | 201 |
| `POST` | `/admin/invitations/{invitation_id}/resend` | Renvoyer une invitation (nouveau lien) | `users.create` | 200 |
| `POST` | `/admin/invitations/{invitation_id}/revoke` | Révoquer une invitation | `users.create` | 204 |
| `GET` | `/admin/roles` | Lister les rôles | `roles.read` | 200 |
| `POST` | `/admin/roles` | Créer un rôle | `roles.manage` | 201 |
| `PATCH` | `/admin/roles/{role_id}` | Modifier un rôle | `roles.manage` | 200 |
| `DELETE` | `/admin/roles/{role_id}` | Supprimer un rôle personnalisé | `roles.manage` | 204 |
| `GET` | `/admin/permissions` | Lister les permissions | `roles.read` | 200 |
| `PUT` | `/admin/roles/{role_id}/permissions` | Définir les permissions d'un rôle | `permissions.manage` | 200 |
| `GET` | `/admin/audit-logs` | Journal d'audit | `audit.read` | 200 |
| `GET` | `/admin/security-policy` | Politique de sécurité | `policy.manage` | 200 |
| `PATCH` | `/admin/security-policy` | Modifier la politique de sécurité | `policy.manage` | 200 |

### Système

| Méthode | Chemin | Rôle | Accès | Succès |
|---|---|---|---|---|
| `GET` | `/health` | État du service | Public | 200 |

## Exemple : connexion avec MFA

```bash
# 1. Mot de passe
curl -s -X POST localhost:8000/api/v1/auth/login -H 'Content-Type: application/json' \
  -d '{"email":"ingenieur@exemple.mg","password":"…"}'
# → {"status":"mfa_required","challenge_token":"…","expires_at":"…","methods":["totp","recovery_code"]}

# 2. Code TOTP : ouvre la session (cookies iolty_refresh et iolty_csrf posés)
curl -s -X POST localhost:8000/api/v1/auth/mfa/verify -H 'Content-Type: application/json' \
  -c cookies.txt -d '{"challenge_token":"…","code":"123456"}'
# → {"status":"authenticated","access_token":"…","token_type":"bearer","expires_at":"…","user":{…}}
```
