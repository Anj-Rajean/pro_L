# Double authentification (MFA TOTP)

## Principe

- **TOTP** (RFC 6238) : 6 chiffres, pas de 30 secondes, tolérance de ±1 pas pour la dérive d'horloge. Comparaison en temps constant.
- **Anti-rejeu** : le dernier pas accepté est mémorisé (`user_mfa.last_used_step`). Un code déjà utilisé, ou un code plus ancien, est refusé, même s'il est encore dans la fenêtre.
- **Secret chiffré** en base avec **AES-256-GCM**. La clé vient de `MFA_ENCRYPTION_KEY` (variable d'environnement, jamais en base) et l'identifiant de l'utilisateur sert de donnée associée : un secret copié sur un autre compte devient indéchiffrable.
- **10 codes de récupération** à usage unique, 10 caractères tirés d'un alphabet sans caractères ambigus (`ABCDEFGHJKMNPQRSTUVWXYZ23456789`), affichés sous la forme `XXXXX-XXXXX`. Seule leur empreinte est stockée, et ils ne sont **affichés qu'une seule fois**.
- **Défi de connexion** : après le mot de passe, l'API délivre un jeton de défi valable 5 min et limité à **5 essais**. Il est ensuite consommé ; recommencer la connexion en émet un nouveau, qui annule les précédents.
- **Obligatoire par rôle** : `roles.mfa_required`, actif par défaut pour Ingénieur et Administrateur, modifiable dans *Rôles*. Un utilisateur dont le rôle l'exige ne peut pas désactiver sa MFA.

Ni l'API ni l'interface d'administration ne renvoient jamais un secret TOTP ou un code de récupération déjà émis. Un administrateur ne peut que **réinitialiser** la MFA, en suivant une procédure tracée.

## Activation volontaire (Client)

```mermaid
sequenceDiagram
    actor U as Utilisateur connecté
    participant W as Interface (Sécurité)
    participant A as API
    U->>W: « Activer » + mot de passe
    W->>A: POST /auth/mfa/setup {password}
    A->>A: réauthentification (5 essais / 15 min)
    A-->>W: {secret, otpauth_uri}  (secret « en attente », chiffré)
    W->>U: QR code + clé groupée par 4 (copiable)
    U->>W: premier code de l'application
    W->>A: POST /auth/mfa/enable {code}
    A->>A: vérifie le code, active, génère 10 codes
    A-->>W: {recovery_codes}
    W->>U: codes (copier / télécharger / imprimer)<br/>case « J'ai conservé mes codes » obligatoire
```

## Enrôlement obligatoire à la connexion (Ingénieur, Administrateur)

```mermaid
sequenceDiagram
    actor U as Ingénieur ou administrateur
    participant W as Interface
    participant A as API
    U->>W: email + mot de passe
    W->>A: POST /auth/login
    A-->>W: {status: "mfa_enrollment_required", challenge_token}
    W->>A: POST /auth/mfa/enrollment/setup {challenge_token}
    A-->>W: {secret, otpauth_uri}
    U->>W: premier code
    W->>A: POST /auth/mfa/enrollment/confirm {challenge_token, code}
    A-->>W: session ouverte + 10 codes de récupération
    W->>U: affichage unique des codes, puis accès à l'espace
```

Aucune session n'est ouverte tant que la MFA n'est pas configurée. Un administrateur fraîchement créé par `make create-admin` passe donc forcément par cette étape à sa première connexion.

## Connexion avec MFA

1. `POST /auth/login` renvoie `mfa_required` avec un `challenge_token`.
2. `POST /auth/mfa/verify {challenge_token, code}` ouvre la session et pose les cookies.
3. Sans téléphone, l'utilisateur passe par `POST /auth/mfa/recovery/verify {challenge_token, recovery_code}`. Le code utilisé est invalidé. S'il reste **3 codes ou moins**, l'interface conduit à *Sécurité* pour en générer de nouveaux.

Un code faux répond « Code incorrect. » et décrémente le compteur d'essais. Un défi expiré ou épuisé renvoie 401, et l'interface revient à la page de connexion.

## Gestion par l'utilisateur

| Action | Exigences | Effet |
|---|---|---|
| Désactiver | Mot de passe + code TOTP ou code de récupération ; impossible si le rôle impose la MFA | Secret et codes supprimés, email de notification |
| Régénérer les codes | Mot de passe + code | Anciens codes invalidés, 10 nouveaux affichés une fois, email de notification |

## Récupération par un administrateur

À utiliser quand un utilisateur a perdu à la fois son téléphone et ses codes.

```mermaid
sequenceDiagram
    actor Ad as Administrateur (mfa.reset)
    participant A as API
    actor U as Utilisateur
    Ad->>Ad: vérifie l'identité par un autre canal (appel, rencontre)
    Ad->>A: POST /admin/users/{id}/mfa-recovery {reason, password}
    A->>A: réauthentification de l'administrateur<br/>refus sur son propre compte
    A->>A: MFA supprimée, toutes les sessions de l'utilisateur fermées
    A->>A: journal d'audit (motif, nombre de sessions révoquées)
    A->>U: email « double authentification réinitialisée »
    U->>A: prochaine connexion : nouvel enrôlement si son rôle l'exige
```
