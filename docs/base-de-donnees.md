# Base de données

PostgreSQL 16, schéma géré par **Alembic** (`backend/alembic/versions`). Identifiants `UUID`, dates `timestamptz` en UTC, adresses IP au format `inet`, détails d'audit en `jsonb`.

## Modèle relationnel

Les entités utilisent les [noms français de conception](../guide-IOLTY-fr.md). Les colonnes et les valeurs techniques gardent leur nom PostgreSQL.

```mermaid
erDiagram
    Role ||--o{ Utilisateur : "attribué à"
    Role ||--o{ RolePermission : ""
    Permission ||--o{ RolePermission : ""
    Role ||--o{ Invitation : "proposé par"
    Utilisateur ||--o| Client : ""
    Utilisateur ||--o| Ingenieur : ""
    Utilisateur ||--o| DoubleAuthentification : ""
    Utilisateur ||--o{ CodeSecours : ""
    Utilisateur ||--o{ Verification : ""
    Utilisateur ||--o{ Session : ""
    Session ||--o{ JetonRenouvellement : "rotation"
    Utilisateur ||--o{ TentativeConnexion : ""
    Utilisateur ||--o{ Appareil : ""
    Utilisateur ||--o{ JetonVerification : ""
    Utilisateur ||--o{ JetonReinitialisation : ""
    Utilisateur ||--o| Preference : ""
    Utilisateur ||--o{ Journal : "acteur"
    Utilisateur ||--o{ Invitation : "invite"

    Utilisateur {
        uuid id PK
        varchar email UK "normalisée en minuscules"
        timestamptz email_verified_at
        varchar password_hash "Argon2id"
        varchar first_name
        varchar last_name
        varchar phone "E.164"
        varchar avatar_key
        uuid role_id FK
        varchar status "pending_verification | active | suspended | deactivated"
        timestamptz terms_accepted_at
        timestamptz last_login_at
        timestamptz password_changed_at
        timestamptz deleted_at "suppression logique"
    }
    Role {
        uuid id PK
        varchar code UK
        varchar name UK
        varchar kind "CLIENT | ENGINEER | ADMIN"
        bool is_system
        bool mfa_required
    }
    Permission {
        uuid id PK
        varchar code UK
        varchar category
        varchar description
    }
    RolePermission {
        uuid role_id PK,FK
        uuid permission_id PK,FK
    }
    Client {
        uuid user_id PK,FK
        varchar address
        varchar city
        varchar region "22 régions de Madagascar"
        varchar postal_code "3 chiffres"
    }
    Ingenieur {
        uuid user_id PK,FK
        varchar specialization
        varchar qualification
        int years_experience "0 à 60"
        varchar registration_number
        varchar professional_address
        text bio
        varchar availability "available | busy | unavailable"
        varchar availability_note
    }
    DoubleAuthentification {
        uuid user_id PK,FK
        bytea secret_encrypted "AES-256-GCM"
        timestamptz enabled_at
        bytea pending_secret_encrypted
        bigint last_used_step "anti-rejeu"
    }
    CodeSecours {
        uuid id PK
        uuid user_id FK
        varchar code_hash UK
        timestamptz used_at
    }
    Verification {
        uuid id PK
        uuid user_id FK
        varchar token_hash UK
        varchar purpose "login | enroll"
        int attempts
        timestamptz expires_at
        timestamptz consumed_at
    }
    Session {
        uuid id PK
        uuid user_id FK
        varchar device
        varchar browser
        inet ip_address
        timestamptz last_activity_at
        timestamptz expires_at
        timestamptz revoked_at
        varchar revoked_reason
    }
    JetonRenouvellement {
        uuid id PK
        uuid session_id FK
        varchar token_hash UK
        timestamptz used_at "rejeu = révocation"
    }
    TentativeConnexion {
        uuid id PK
        varchar email
        uuid user_id FK
        inet ip_address
        bool success
        varchar reason
    }
    Appareil {
        uuid id PK
        uuid user_id FK
        varchar fingerprint "unique par utilisateur"
        bool trusted
    }
    JetonVerification {
        uuid id PK
        uuid user_id FK
        varchar email
        varchar purpose "verify | change"
        varchar token_hash UK
        timestamptz expires_at
        timestamptz used_at
    }
    JetonReinitialisation {
        uuid id PK
        uuid user_id FK
        varchar token_hash UK
        timestamptz expires_at
        timestamptz used_at
        inet requested_ip
    }
    Invitation {
        uuid id PK
        varchar email "unique tant qu'ouverte"
        uuid role_id FK
        varchar token_hash UK
        uuid invited_by_id FK
        timestamptz expires_at
        timestamptz accepted_at
        timestamptz revoked_at
        uuid accepted_user_id FK
    }
    Preference {
        uuid user_id PK,FK
        bool demand_updates
        bool quote_updates
        bool project_updates
        bool product_news
    }
    Journal {
        uuid id PK
        uuid actor_id FK
        varchar action
        varchar target_type
        uuid target_id
        inet ip_address
        jsonb details "jamais de secret"
    }
    RegleSecurite {
        int id PK "ligne unique (1)"
        int password_min_length "10 à 64"
        int lockout_threshold "3 à 20"
        int lockout_minutes "1 à 1440"
        bool require_email_verification
        bool notify_new_device
    }
    LimitationAcces {
        uuid id PK
        varchar key
        timestamptz created_at
    }
```

## Tables des modules métier

Les 18 tables des modules métier (demandes, études, devis, projets, tâches, prédictions…) et leurs contraintes sont décrites dans [modules-metier.md](modules-metier.md#données). Les règles de gestion y sont garanties par la base autant que possible :

- RG05 : `CHECK` ingénieur obligatoire hors `soumise` ;
- RG07 : index unique partiel, un seul devis accepté par demande ;
- RG08 : `CHECK` montant = quantité × prix ;
- RG16 : `CHECK` avancement entre 0 et 100 ;
- RG17 : `CHECK` pas de clôture sans réception.

## Connexion Google et données personnelles

- `user_identities` : compte externe associé (`provider = 'google'`, `subject` = identifiant Google stable). Unicité `(provider, subject)` et `(user_id, provider)`.
- `oauth_login_tickets` : ticket à usage unique (empreinte SHA-256, 2 minutes) remis au frontend au retour de Google.
- `users.anonymized_at` : date d'effacement des données personnelles. `CHECK` : un compte anonymisé est forcément désactivé, et il ne peut plus être réactivé ni modifié.

## Documents juridiques

`legal_documents`, `legal_document_versions`, `user_legal_acceptances`, `user_privacy_preferences` et `user_privacy_preference_history` (migration `39d4aecf7c29`). Des déclencheurs PostgreSQL rendent immuables les versions publiées, les acceptations et l'historique des choix. Détail : [legal/IMPLEMENTATION.md](legal/IMPLEMENTATION.md#base-de-données).

`users.terms_accepted_at` garde la date de la dernière acceptation des conditions ; la preuve est dans `user_legal_acceptances`.

## Règles d'intégrité

- **Contraintes en base**, en plus de la validation applicative : statuts et familles de rôle (`CHECK`), bornes de la politique, unicité de l'email, unicité d'une invitation **ouverte** par adresse (index unique partiel), unicité d'un appareil par utilisateur.
- **Aucun secret en clair** : les mots de passe sont hachés avec Argon2id. Les jetons (renouvellement, vérification, réinitialisation, invitation, défi MFA) et les codes de récupération sont stockés sous forme d'empreinte SHA-256. Le secret TOTP est chiffré.
- **Suppression logique** des comptes (`status = deactivated`, `deleted_at`), pour conserver les données métier qui leur sont liées. Les suppressions physiques en cascade concernent uniquement les données techniques propres à un utilisateur : sessions, jetons, codes.
- **Suppression du compte (anonymisation)** : à la demande de l'utilisateur (*Mon compte › Mes données*) ou par un administrateur sur un compte déjà désactivé. Sont effacés : nom, email (remplacé par `anonyme-<id>@anonyme.invalid`), téléphone, photo, adresses, profil professionnel, sessions, appareils, tentatives de connexion, MFA, jetons, liens Google et simulations ; l'adresse IP et le navigateur sont retirés des entrées d'audit de la personne. Les demandes, devis et projets restent, rattachés au compte anonyme. Refusée tant qu'une demande ou un projet de la personne est en cours, ou s'il s'agit du dernier administrateur actif.
- **Concurrence** : les opérations sensibles (consommation d'un jeton, acceptation d'invitation, rotation du jeton de renouvellement) verrouillent la ligne (`SELECT … FOR UPDATE`). Dans `tests/test_database.py`, deux tests le vérifient avec de vraies transactions concurrentes. Quand deux renouvellements utilisent le même jeton, un seul réussit. Quand deux inscriptions visent la même adresse, un seul compte est créé.

## Seed et comptes

`python -m app.seed` (ou `make seed`, exécuté automatiquement au démarrage du conteneur API) est **idempotent**. Il crée ou complète les permissions du catalogue, les trois rôles système avec leur matrice par défaut, ainsi que la politique de sécurité. Il ne modifie jamais une matrice, un réglage MFA ou une politique déjà changés par un administrateur.

Le seed **ne crée aucun compte**. Le premier administrateur se crée ainsi :

```bash
make create-admin EMAIL=admin@exemple.mg FIRST=Prénom LAST=Nom
# Le mot de passe est demandé au clavier (deux fois) et vérifié contre la politique.
```

Pour une démonstration ou des essais, `make demo` (`python -m app.cli demo`) crée `client.demo@iolty.mg` et `ingenieur.demo@iolty.mg`. Leurs mots de passe sont **aléatoires** et ne s'affichent qu'une seule fois. La commande est **refusée en production** ; si on la relance, elle ne modifie rien.

## Conservation des données techniques

`make purge` (`python -m app.cli purge`, à planifier par exemple chaque nuit) supprime :

| Donnée | Conservée |
|---|---|
| Tentatives de connexion | 90 jours |
| Sessions expirées et leurs jetons | 90 jours après expiration |
| Événements de limitation de débit | 1 jour |
| Défis MFA expirés | 1 jour |
| Journal d'audit | 1 an |

## Migrations

```bash
make migrate                                  # alembic upgrade head
cd backend && .venv/bin/alembic downgrade -1  # retour arrière d'une révision
```

La CI applique les migrations dans les deux sens (`upgrade head`, `downgrade base`, puis de nouveau `upgrade head`) sur une base vide, pour vérifier qu'elles sont réversibles.
