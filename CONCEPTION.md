# IOLTY : conception, tables des utilisateurs et dictionnaire des données

Voir le [mémoire de soutenance](nancy/soutenance/Memoire-IOLTY.pdf) et le [guide des preuves](nancy/soutenance/README.md).

1. [Récapitulatif de la conception](#1-récapitulatif-de-la-conception)
2. [Tables des utilisateurs](#2-tables-des-utilisateurs)
3. [Dictionnaire des données](#3-dictionnaire-des-données)

## 1. Récapitulatif de la conception

IOLTY est une application web de gestion de projets de construction de maisons individuelles à Madagascar. Elle suit le dossier de la simulation à la clôture du chantier.

| Élément | Choix |
|---|---|
| Démarche | 2TUP pour la conception, Scrum pour l’organisation |
| Modélisation | UML |
| Interface | React, TypeScript |
| API | FastAPI (Python), SQLAlchemy, Alembic |
| Base de données | PostgreSQL 16 |
| Serveur web | Caddy : sert l’interface et relaie `/api` |
| Prédiction | Calcul par règles ; régression ridge si un modèle est activé |

### 1.1 Acteurs et cas d’utilisation

**Visiteur**

- Simuler une construction.
- S’inscrire et accepter les conditions d’utilisation.

**Utilisateur connecté (client, ingénieur ou administrateur)**

- S’authentifier.
- Gérer son compte.

**Client**

- Soumettre une demande de construction et suivre son traitement.
- Répondre à un devis : l’accepter, le refuser ou demander sa révision.
- Suivre l’avancement de son projet.
- Réceptionner les travaux.

**Ingénieur**

- Planifier la visite technique.
- Réaliser l’étude technique et évaluer la faisabilité.
- Établir un devis.
- Planifier les étapes et les tâches, avec ou sans proposition du module de prédiction.
- Valider ou rejeter la proposition de planning.
- Mettre à jour l’avancement des travaux.
- Clôturer le projet après sa réception par le client.

**Administrateur**

- Affecter un ingénieur à une demande.
- Gérer les comptes, les rôles et les permissions.
- Gérer le référentiel d’estimation et les modèles de prédiction.
- Gérer les documents juridiques.

### 1.2 Règles de gestion

RG01 à RG17 viennent du livre d’origine. RG18 à RG22 ont été ajoutées, car l’application les applique déjà.

- **RG01** : Chaque utilisateur possède une adresse électronique unique et un rôle déterminant ses droits d'accès.
- **RG02** : Tout visiteur ou client peut effectuer une simulation de construction.
- **RG03** : Seul un client authentifié peut soumettre une demande de construction.
- **RG04** : Un client peut soumettre plusieurs demandes de construction, avec ou sans simulation préalable.
- **RG05** : Chaque demande prise en charge est affectée à un ingénieur responsable.
- **RG06** : Une étude technique doit être validée et déclarée faisable avant l'élaboration du devis.
- **RG07** : Une demande de construction peut donner lieu à plusieurs versions de devis, mais une seule peut être acceptée.
- **RG08** : Chaque devis contient des prestations dont le montant est calculé à partir des quantités et des prix unitaires.
- **RG09** : Le client peut accepter, refuser ou demander la révision d'un devis.
- **RG10** : Les travaux ne peuvent commencer qu'après l'acceptation du devis par le client.
- **RG11** : Chaque projet est associé à un seul client et à un ingénieur responsable.
- **RG12** : Un projet peut contenir plusieurs étapes, et chaque étape peut contenir plusieurs tâches.
- **RG13** : Une tâche peut contenir plusieurs sous-tâches et dépendre de plusieurs autres tâches, sans dépendance circulaire.
- **RG14** : Les matériaux peuvent être associés au projet ou aux tâches, avec leurs quantités et leurs prix.
- **RG15** : Les prédictions relatives à la planification doivent être vérifiées et validées par l'ingénieur avant leur utilisation définitive.
- **RG16** : L'avancement d'une tâche doit être compris entre 0 et 100 %, et chaque modification doit être conservée dans l'historique.
- **RG17** : Un projet ne peut être clôturé qu'après l'achèvement des travaux et la validation de leur réception.
- **RG18** : L’utilisateur doit accepter la version en vigueur des conditions d’utilisation pour créer ou modifier des données. La consultation reste possible.
- **RG19** : La double authentification est obligatoire pour les ingénieurs et les administrateurs.
- **RG20** : Deux visites techniques d’un même ingénieur sont espacées d’au moins deux heures. Ce choix de conception reste à évaluer sur le terrain.
- **RG21** : À chaque entraînement local, seuls les projets dont le client a donné et maintenu son accord sont admissibles. Les références issues de projets supprimés sont exclues.
- **RG22** : Il faut au moins quinze références admissibles pour entraîner la régression locale. L’activation automatique, si demandée, exige une MAPE du coût strictement inférieure à celle des règles et une MAPE de durée inférieure ou égale, sur les mêmes dossiers.

### 1.3 Modules et relations principales

| Module | Classes | Relations |
|---|---|---|
| Utilisateurs et accès | Utilisateur, Client, Ingénieur, Administrateur, Rôle, Permission, Session | Un utilisateur a un rôle ; un rôle regroupe des permissions |
| Simulation et prédiction | Simulation, Prédiction, Modèle, Chantier de référence | Une simulation enregistrée produit une prédiction |
| Demandes et études | Demande, Étude technique, Événement | Une demande a un client, au plus un ingénieur et au plus une étude |
| Devis | Devis, Ligne de devis, Prestation | Une demande a plusieurs versions de devis, une seule acceptée |
| Projets et suivi | Projet, Étape, Tâche, Suivi, Photo, Matériau | Un devis accepté crée un projet ; un projet contient des étapes, qui contiennent des tâches |

### 1.4 Cycles de vie

```mermaid
stateDiagram-v2
    state "Demande" as D {
        [*] --> soumise
        soumise --> affectee
        affectee --> etude
        etude --> faisable
        etude --> non_faisable
        faisable --> devis
        devis --> acceptee
    }
```

La demande peut être annulée tant qu’aucun devis n’est accepté et qu’elle n’est pas déclarée non faisable.

```mermaid
stateDiagram-v2
    state "Devis" as Q {
        [*] --> brouillon
        brouillon --> envoye
        envoye --> accepte
        envoye --> refuse
        envoye --> revision_demandee
        envoye --> remplace : expiré, nouvelle version
        revision_demandee --> remplace : nouvelle version
    }
```

```mermaid
stateDiagram-v2
    state "Projet" as P {
        [*] --> planifie
        planifie --> en_cours
        en_cours --> suspendu
        suspendu --> en_cours
        en_cours --> termine : 100 %
        termine --> en_cours : rouvrir
        termine --> receptionne : client
        receptionne --> cloture : ingénieur
    }
```

### 1.5 Conception de l’IA

L’aperçu public (`POST /ai/simulation`) fait appel à des modèles préentraînés avec des données en grande partie synthétiques. Il exploite notamment la région et les détails du bâtiment. Les montants restent indicatifs.

La sauvegarde (`POST /simulations`) recalcule le dossier. Six caractéristiques donnent dix variables après codage. La région est conservée mais exclue de cette régression. Si le modèle local est indisponible ou incohérent, le serveur utilise le référentiel. Les effectifs et matériaux du dossier reposent sur des ratios. La proposition de planning requiert une décision de l’ingénieur.

La régression ridge apprend le coût au m² et la durée. Une référence de projet clôturé reprend le budget issu du devis accepté. Les dépenses finales demanderaient un relevé séparé. Les blocs de validation croisée sont constitués par répartition cyclique après tri par surface puis identifiant. La règle RG22 détermine l’éligibilité à l’activation automatique. Le retrait d’accord porte sur les entraînements futurs, sans recalcul rétroactif des coefficients.

## 2. Tables des utilisateurs

Les trois types de compte partagent la table `users`. Le rôle (`roles.kind`) indique s’il s’agit d’un client, d’un ingénieur ou d’un administrateur. Les informations propres au client et à l’ingénieur sont dans deux tables de profil.

```mermaid
erDiagram
    roles ||--o{ users : "attribué à"
    roles ||--o{ role_permissions : regroupe
    permissions ||--o{ role_permissions : "incluse dans"
    users ||--o| client_profiles : "profil client"
    users ||--o| engineer_profiles : "profil ingénieur"
    users ||--o| notification_preferences : règle
    users ||--o| user_mfa : protège
    users ||--o{ user_sessions : ouvre
    roles ||--o{ user_invitations : propose
```

### Utilisateurs et accès

#### Utilisateur (`users`)

Compte d’une personne : client, ingénieur ou administrateur.

| Donnée | Signification | Type | Contraintes |
|---|---|---|---|
| `id` | Identifiant unique | UUID | clé primaire |
| `email` | Adresse électronique, qui sert d’identifiant de connexion | VARCHAR(254) | obligatoire ; en minuscules, sans espace ; unique |
| `email_verified_at` | Date de vérification de l’adresse | TIMESTAMPTZ |  |
| `password_hash` | Empreinte Argon2id du mot de passe (jamais le mot de passe) | VARCHAR(255) | obligatoire |
| `first_name` | Prénom | VARCHAR(80) | obligatoire ; 1 à 80 caractères |
| `last_name` | Nom | VARCHAR(80) | obligatoire ; 1 à 80 caractères |
| `phone` | Téléphone au format international | VARCHAR(16) | format « +261… » |
| `avatar_key` | Nom du fichier de la photo de profil | VARCHAR(80) |  |
| `role_id` | Rôle de l’utilisateur | UUID | clé étrangère → roles ; obligatoire |
| `status` | État du compte | VARCHAR(24) | obligatoire ; valeurs : pending_verification, active, suspended, deactivated |
| `terms_accepted_at` | Date de la dernière acceptation des conditions d’utilisation | TIMESTAMPTZ |  |
| `last_login_at` | Date de la dernière connexion | TIMESTAMPTZ |  |
| `password_changed_at` | Date du dernier changement de mot de passe | TIMESTAMPTZ | obligatoire |
| `deleted_at` | Date de désactivation (suppression logique) | TIMESTAMPTZ | remplie si et seulement si le compte est désactivé |
| `anonymized_at` | Date d’effacement des données personnelles | TIMESTAMPTZ | compte forcément désactivé |
| `updated_at` | Date et heure de la dernière modification | TIMESTAMPTZ | obligatoire |
| `created_at` | Date et heure de création | TIMESTAMPTZ | obligatoire |

#### Rôle (`roles`)

Ensemble de permissions attribué à des utilisateurs.

| Donnée | Signification | Type | Contraintes |
|---|---|---|---|
| `id` | Identifiant unique | UUID | clé primaire |
| `code` | Code du rôle, par exemple CLIENT | VARCHAR(40) | obligatoire ; majuscules, chiffres et « _ » ; unique |
| `name` | Nom affiché | VARCHAR(80) | obligatoire ; unique |
| `description` | Description du rôle | TEXT | obligatoire |
| `kind` | Famille du rôle, qui détermine l’espace et le profil | VARCHAR(16) | obligatoire ; valeurs : CLIENT, ENGINEER, ADMIN |
| `is_system` | Vrai pour un rôle fourni par l’application, non supprimable | BOOLEAN | obligatoire |
| `mfa_required` | Vrai si la double authentification est obligatoire | BOOLEAN | obligatoire |
| `updated_at` | Date et heure de la dernière modification | TIMESTAMPTZ | obligatoire |
| `created_at` | Date et heure de création | TIMESTAMPTZ | obligatoire |

#### Permission (`permissions`)

Droit élémentaire vérifié par le serveur.

| Donnée | Signification | Type | Contraintes |
|---|---|---|---|
| `id` | Identifiant unique | UUID | clé primaire |
| `code` | Code de la permission, par exemple quotes.respond | VARCHAR(64) | obligatoire ; format « domaine.action » ; unique |
| `category` | Catégorie d’affichage | VARCHAR(40) | obligatoire |
| `description` | Description de la permission | VARCHAR(255) | obligatoire |

#### Rôle–Permission (`role_permissions`)

Association entre les rôles et les permissions.

| Donnée | Signification | Type | Contraintes |
|---|---|---|---|
| `role_id` | Rôle concerné | UUID | clé primaire ; clé étrangère → roles |
| `permission_id` | Permission accordée | UUID | clé primaire ; clé étrangère → permissions |

#### Profil client (`client_profiles`)

Coordonnées propres à un client.

| Donnée | Signification | Type | Contraintes |
|---|---|---|---|
| `user_id` | Compte du client | UUID | clé primaire ; clé étrangère → users |
| `address` | Adresse | VARCHAR(255) |  |
| `city` | Ville | VARCHAR(100) |  |
| `region` | Région de Madagascar | VARCHAR(60) |  |
| `postal_code` | Code postal | VARCHAR(3) | 3 chiffres |

#### Profil ingénieur (`engineer_profiles`)

Informations professionnelles d’un ingénieur.

| Donnée | Signification | Type | Contraintes |
|---|---|---|---|
| `user_id` | Compte de l’ingénieur | UUID | clé primaire ; clé étrangère → users |
| `specialization` | Spécialité | VARCHAR(120) |  |
| `qualification` | Diplôme ou qualification | VARCHAR(120) |  |
| `years_experience` | Années d’expérience | INTEGER | obligatoire ; de 0 à 60 |
| `registration_number` | Numéro d’inscription professionnelle | VARCHAR(50) |  |
| `professional_address` | Adresse professionnelle | VARCHAR(255) |  |
| `bio` | Présentation | TEXT |  |
| `availability` | Disponibilité déclarée | VARCHAR(16) | obligatoire ; valeurs : available, busy, unavailable |
| `availability_note` | Précision sur la disponibilité | VARCHAR(500) |  |

#### Invitation (`user_invitations`)

Invitation envoyée par un administrateur pour créer un compte.

| Donnée | Signification | Type | Contraintes |
|---|---|---|---|
| `id` | Identifiant unique | UUID | clé primaire |
| `email` | Adresse invitée | VARCHAR(254) | obligatoire ; en minuscules |
| `first_name` | Prénom de la personne invitée | VARCHAR(80) | obligatoire |
| `last_name` | Nom de la personne invitée | VARCHAR(80) | obligatoire |
| `role_id` | Rôle proposé | UUID | clé étrangère → roles ; obligatoire |
| `token_hash` | Empreinte SHA-256 du lien d’invitation | VARCHAR(64) | obligatoire ; unique |
| `invited_by_id` | Administrateur qui invite | UUID | clé étrangère → users |
| `expires_at` | Date d’expiration | TIMESTAMPTZ | obligatoire |
| `accepted_at` | Date d’acceptation | TIMESTAMPTZ | incompatible avec une annulation |
| `revoked_at` | Date d’annulation | TIMESTAMPTZ |  |
| `accepted_user_id` | Compte créé par l’invitation | UUID | clé étrangère → users |
| `created_at` | Date et heure de création | TIMESTAMPTZ | obligatoire |

Une seule invitation ouverte par adresse.

#### Préférences de notification (`notification_preferences`)

Emails que l’utilisateur accepte de recevoir.

| Donnée | Signification | Type | Contraintes |
|---|---|---|---|
| `user_id` | Compte concerné | UUID | clé primaire ; clé étrangère → users |
| `demand_updates` | Suivi des demandes | BOOLEAN | obligatoire |
| `quote_updates` | Suivi des devis | BOOLEAN | obligatoire |
| `project_updates` | Suivi des projets | BOOLEAN | obligatoire |
| `product_news` | Nouveautés de l’application | BOOLEAN | obligatoire |

### Sécurité et sessions

#### Double authentification (`user_mfa`)

Réglage de la double authentification d’un compte.

| Donnée | Signification | Type | Contraintes |
|---|---|---|---|
| `user_id` | Compte concerné | UUID | clé primaire ; clé étrangère → users |
| `secret_encrypted` | Secret TOTP chiffré (AES-256-GCM) | BYTEA |  |
| `enabled_at` | Date d’activation | TIMESTAMPTZ | exige un secret |
| `pending_secret_encrypted` | Secret chiffré en attente de confirmation | BYTEA |  |
| `pending_created_at` | Date de création du secret en attente | TIMESTAMPTZ |  |
| `last_used_step` | Dernier code utilisé, pour refuser sa réutilisation | BIGINT |  |
| `updated_at` | Date et heure de la dernière modification | TIMESTAMPTZ | obligatoire |
| `created_at` | Date et heure de création | TIMESTAMPTZ | obligatoire |

#### Code de récupération (`mfa_recovery_codes`)

Code de secours à usage unique.

| Donnée | Signification | Type | Contraintes |
|---|---|---|---|
| `id` | Identifiant unique | UUID | clé primaire |
| `user_id` | Compte concerné | UUID | clé étrangère → users ; obligatoire |
| `code_hash` | Empreinte du code | VARCHAR(64) | obligatoire ; unique |
| `used_at` | Date d’utilisation | TIMESTAMPTZ |  |
| `created_at` | Date et heure de création | TIMESTAMPTZ | obligatoire |

#### Défi MFA (`mfa_challenges`)

Étape de vérification en cours lors d’une connexion.

| Donnée | Signification | Type | Contraintes |
|---|---|---|---|
| `id` | Identifiant unique | UUID | clé primaire |
| `user_id` | Compte concerné | UUID | clé étrangère → users ; obligatoire |
| `token_hash` | Empreinte du jeton de l’étape | VARCHAR(64) | obligatoire ; unique |
| `purpose` | But : connexion ou première activation | VARCHAR(10) | obligatoire ; valeurs : login, enroll |
| `expires_at` | Date d’expiration | TIMESTAMPTZ | obligatoire |
| `attempts` | Nombre d’essais | INTEGER | obligatoire ; ≥ 0 |
| `consumed_at` | Date de réussite | TIMESTAMPTZ |  |
| `ip_address` | Adresse IP | INET |  |
| `user_agent` | Navigateur déclaré | VARCHAR(512) |  |
| `created_at` | Date et heure de création | TIMESTAMPTZ | obligatoire |

#### Session (`user_sessions`)

Connexion ouverte sur un appareil.

| Donnée | Signification | Type | Contraintes |
|---|---|---|---|
| `id` | Identifiant unique | UUID | clé primaire |
| `user_id` | Compte connecté | UUID | clé étrangère → users ; obligatoire |
| `user_agent` | Navigateur déclaré | VARCHAR(512) |  |
| `device` | Appareil reconnu | VARCHAR(120) |  |
| `browser` | Nom du navigateur | VARCHAR(120) |  |
| `ip_address` | Adresse IP | INET |  |
| `last_activity_at` | Dernière activité | TIMESTAMPTZ | obligatoire |
| `expires_at` | Date d’expiration | TIMESTAMPTZ | obligatoire ; après la création |
| `revoked_at` | Date de fermeture | TIMESTAMPTZ |  |
| `revoked_reason` | Motif de fermeture | VARCHAR(40) |  |
| `created_at` | Date et heure de création | TIMESTAMPTZ | obligatoire |

#### Jeton de renouvellement (`refresh_tokens`)

Jeton qui prolonge une session, changé à chaque usage.

| Donnée | Signification | Type | Contraintes |
|---|---|---|---|
| `id` | Identifiant unique | UUID | clé primaire |
| `session_id` | Session concernée | UUID | clé étrangère → user_sessions ; obligatoire |
| `token_hash` | Empreinte SHA-256 du jeton | VARCHAR(64) | obligatoire ; unique |
| `used_at` | Date d’utilisation ; un second usage ferme la session | TIMESTAMPTZ |  |
| `created_at` | Date et heure de création | TIMESTAMPTZ | obligatoire |

#### Identité externe (`user_identities`)

Compte Google associé à un utilisateur.

| Donnée | Signification | Type | Contraintes |
|---|---|---|---|
| `id` | Identifiant unique | UUID | clé primaire |
| `user_id` | Compte concerné | UUID | clé étrangère → users ; obligatoire |
| `provider` | Fournisseur d’identité | VARCHAR(20) | obligatoire ; valeur : google |
| `subject` | Identifiant stable chez le fournisseur | VARCHAR(255) | obligatoire |
| `last_used_at` | Dernière utilisation | TIMESTAMPTZ |  |
| `created_at` | Date et heure de création | TIMESTAMPTZ | obligatoire |

Unicité de (provider, subject) et de (user_id, provider).

#### Ticket de connexion Google (`oauth_login_tickets`)

Ticket à usage unique remis au retour de Google.

| Donnée | Signification | Type | Contraintes |
|---|---|---|---|
| `id` | Identifiant unique | UUID | clé primaire |
| `user_id` | Compte concerné | UUID | clé étrangère → users ; obligatoire |
| `token_hash` | Empreinte du ticket | VARCHAR(64) | obligatoire ; unique |
| `expires_at` | Date d’expiration | TIMESTAMPTZ | obligatoire |
| `used_at` | Date d’utilisation | TIMESTAMPTZ |  |
| `created_at` | Date et heure de création | TIMESTAMPTZ | obligatoire |

#### Vérification d’adresse (`email_verification_tokens`)

Lien de vérification ou de changement d’adresse.

| Donnée | Signification | Type | Contraintes |
|---|---|---|---|
| `id` | Identifiant unique | UUID | clé primaire |
| `user_id` | Compte concerné | UUID | clé étrangère → users ; obligatoire |
| `email` | Adresse à vérifier | VARCHAR(254) | obligatoire |
| `purpose` | But : vérification ou changement | VARCHAR(10) | obligatoire ; valeurs : verify, change |
| `token_hash` | Empreinte du lien | VARCHAR(64) | obligatoire ; unique |
| `expires_at` | Date d’expiration | TIMESTAMPTZ | obligatoire |
| `used_at` | Date d’utilisation | TIMESTAMPTZ |  |
| `created_at` | Date et heure de création | TIMESTAMPTZ | obligatoire |

#### Réinitialisation du mot de passe (`password_reset_tokens`)

Lien de réinitialisation à usage unique.

| Donnée | Signification | Type | Contraintes |
|---|---|---|---|
| `id` | Identifiant unique | UUID | clé primaire |
| `user_id` | Compte concerné | UUID | clé étrangère → users ; obligatoire |
| `token_hash` | Empreinte du lien | VARCHAR(64) | obligatoire ; unique |
| `expires_at` | Date d’expiration | TIMESTAMPTZ | obligatoire |
| `used_at` | Date d’utilisation | TIMESTAMPTZ |  |
| `requested_ip` | Adresse IP de la demande | INET |  |
| `created_at` | Date et heure de création | TIMESTAMPTZ | obligatoire |

#### Appareil connu (`known_devices`)

Appareil déjà utilisé, pour signaler les nouveaux.

| Donnée | Signification | Type | Contraintes |
|---|---|---|---|
| `id` | Identifiant unique | UUID | clé primaire |
| `user_id` | Compte concerné | UUID | clé étrangère → users ; obligatoire |
| `fingerprint` | Empreinte de l’appareil | VARCHAR(64) | obligatoire |
| `last_seen_at` | Dernière utilisation | TIMESTAMPTZ | obligatoire |
| `trusted` | Vrai si l’appareil est reconnu | BOOLEAN | obligatoire |
| `created_at` | Date et heure de création | TIMESTAMPTZ | obligatoire |

Unicité de (user_id, fingerprint).

#### Tentative de connexion (`login_attempts`)

Essai de connexion, réussi ou non.

| Donnée | Signification | Type | Contraintes |
|---|---|---|---|
| `id` | Identifiant unique | UUID | clé primaire |
| `email` | Adresse saisie | VARCHAR(254) | obligatoire |
| `user_id` | Compte correspondant, s’il existe | UUID | clé étrangère → users |
| `ip_address` | Adresse IP | INET |  |
| `user_agent` | Navigateur déclaré | VARCHAR(512) |  |
| `success` | Vrai si la connexion a réussi | BOOLEAN | obligatoire |
| `reason` | Résultat ou motif d’échec | VARCHAR(40) | obligatoire |
| `created_at` | Date et heure de création | TIMESTAMPTZ | obligatoire |

#### Journal d’audit (`audit_logs`)

Trace des actions sensibles.

| Donnée | Signification | Type | Contraintes |
|---|---|---|---|
| `id` | Identifiant unique | UUID | clé primaire |
| `actor_id` | Auteur de l’action | UUID | clé étrangère → users |
| `action` | Code de l’action | VARCHAR(60) | obligatoire |
| `target_type` | Type d’objet concerné | VARCHAR(40) |  |
| `target_id` | Identifiant de l’objet | UUID |  |
| `ip_address` | Adresse IP | INET |  |
| `user_agent` | Navigateur déclaré | VARCHAR(512) |  |
| `details` | Détails de l’action, sans aucun secret | JSONB | obligatoire |
| `created_at` | Date et heure de création | TIMESTAMPTZ | obligatoire |

#### Politique de sécurité (`security_policy`)

Réglages de sécurité (une seule ligne).

| Donnée | Signification | Type | Contraintes |
|---|---|---|---|
| `id` | Identifiant unique | INTEGER | clé primaire ; toujours 1 |
| `password_min_length` | Longueur minimale du mot de passe | INTEGER | obligatoire ; de 10 à 64 |
| `lockout_threshold` | Nombre d’échecs avant blocage | INTEGER | obligatoire ; de 3 à 20 |
| `lockout_minutes` | Durée du blocage, en minutes | INTEGER | obligatoire ; de 1 à 1440 |
| `require_email_verification` | Vrai si l’adresse doit être vérifiée | BOOLEAN | obligatoire |
| `notify_new_device` | Vrai pour prévenir d’un nouvel appareil | BOOLEAN | obligatoire |
| `updated_at` | Date et heure de la dernière modification | TIMESTAMPTZ | obligatoire |
| `created_at` | Date et heure de création | TIMESTAMPTZ | obligatoire |

#### Limitation de débit (`rate_limit_events`)

Appels comptés pour limiter les abus.

| Donnée | Signification | Type | Contraintes |
|---|---|---|---|
| `id` | Identifiant unique | UUID | clé primaire |
| `key` | Clé comptée (action et origine) | VARCHAR(300) | obligatoire |
| `created_at` | Date et heure de création | TIMESTAMPTZ | obligatoire |

## 3. Dictionnaire des données

La base compte 45 tables et 404 colonnes, hors table technique d’Alembic. Les tables des utilisateurs et de sécurité sont détaillées dans la partie 2 ; les autres le sont ici. Les montants sont en ariary.

| Module | Table | Rôle |
|---|---|---|
| Utilisateurs et accès | `users` | Compte d’une personne : client, ingénieur ou administrateur. |
| Utilisateurs et accès | `roles` | Ensemble de permissions attribué à des utilisateurs. |
| Utilisateurs et accès | `permissions` | Droit élémentaire vérifié par le serveur. |
| Utilisateurs et accès | `role_permissions` | Association entre les rôles et les permissions. |
| Utilisateurs et accès | `client_profiles` | Coordonnées propres à un client. |
| Utilisateurs et accès | `engineer_profiles` | Informations professionnelles d’un ingénieur. |
| Utilisateurs et accès | `user_invitations` | Invitation envoyée par un administrateur pour créer un compte. |
| Utilisateurs et accès | `notification_preferences` | Emails que l’utilisateur accepte de recevoir. |
| Sécurité et sessions | `user_mfa` | Réglage de la double authentification d’un compte. |
| Sécurité et sessions | `mfa_recovery_codes` | Code de secours à usage unique. |
| Sécurité et sessions | `mfa_challenges` | Étape de vérification en cours lors d’une connexion. |
| Sécurité et sessions | `user_sessions` | Connexion ouverte sur un appareil. |
| Sécurité et sessions | `refresh_tokens` | Jeton qui prolonge une session, changé à chaque usage. |
| Sécurité et sessions | `user_identities` | Compte Google associé à un utilisateur. |
| Sécurité et sessions | `oauth_login_tickets` | Ticket à usage unique remis au retour de Google. |
| Sécurité et sessions | `email_verification_tokens` | Lien de vérification ou de changement d’adresse. |
| Sécurité et sessions | `password_reset_tokens` | Lien de réinitialisation à usage unique. |
| Sécurité et sessions | `known_devices` | Appareil déjà utilisé, pour signaler les nouveaux. |
| Sécurité et sessions | `login_attempts` | Essai de connexion, réussi ou non. |
| Sécurité et sessions | `audit_logs` | Trace des actions sensibles. |
| Sécurité et sessions | `security_policy` | Réglages de sécurité (une seule ligne). |
| Sécurité et sessions | `rate_limit_events` | Appels comptés pour limiter les abus. |
| Simulation et prédiction | `simulations` | Simulation enregistrée par un utilisateur connecté. |
| Simulation et prédiction | `predictions` | Estimation d’une simulation ou proposition de planning. |
| Simulation et prédiction | `prediction_models` | Version entraînée du modèle. |
| Simulation et prédiction | `reference_projects` | Chantier terminé qui sert à l’apprentissage. |
| Simulation et prédiction | `cost_references` | Valeur du référentiel utilisé par le calcul par règles. |
| Demandes et études | `construction_requests` | Demande déposée par un client. |
| Demandes et études | `request_events` | Historique des changements d’état d’une demande. |
| Demandes et études | `technical_studies` | Résultat de la visite et de l’étude de faisabilité. |
| Devis | `services` | Catalogue des prestations. |
| Devis | `quotes` | Version d’un devis établie pour une demande. |
| Devis | `quote_lines` | Prestation chiffrée d’un devis. |
| Projets et suivi | `projects` | Chantier créé par l’acceptation d’un devis. |
| Projets et suivi | `project_stages` | Grande phase d’un projet. |
| Projets et suivi | `tasks` | Travail à réaliser dans une étape. |
| Projets et suivi | `task_dependencies` | Tâche à terminer avant une autre. |
| Projets et suivi | `progress_updates` | Historique des avancements d’une tâche. |
| Projets et suivi | `task_photos` | Photo de chantier liée à une tâche. |
| Projets et suivi | `materials` | Matériau prévu et utilisé. |
| Documents juridiques et consentements | `legal_documents` | Document : conditions, confidentialité, mentions ou licences. |
| Documents juridiques et consentements | `legal_document_versions` | Version d’un document, non modifiable après publication. |
| Documents juridiques et consentements | `user_legal_acceptances` | Preuve d’acceptation d’une version. |
| Documents juridiques et consentements | `user_privacy_preferences` | Choix actuel, par exemple l’usage des données pour l’IA. |
| Documents juridiques et consentements | `user_privacy_preference_history` | Trace de chaque choix. |

### Simulation et prédiction

#### Simulation (`simulations`)

Simulation enregistrée par un utilisateur connecté.

| Donnée | Signification | Type | Contraintes |
|---|---|---|---|
| `id` | Identifiant unique | UUID | clé primaire |
| `user_id` | Auteur de la simulation | UUID | clé étrangère → users ; obligatoire |
| `label` | Nom donné à la simulation | VARCHAR(120) |  |
| `surface` | Surface habitable totale, en m² | NUMERIC(8,2) | obligatoire ; de 9 à 2000 |
| `levels` | Nombre de niveaux | INTEGER | obligatoire ; de 1 à 5 |
| `rooms` | Nombre de pièces | INTEGER | obligatoire ; de 1 à 40 |
| `construction_type` | Type de construction | VARCHAR(24) | obligatoire ; valeurs : maconnerie_briques, beton_arme, bois, mixte |
| `roof_type` | Type de toiture | VARCHAR(12) | obligatoire ; valeurs : tole, tuiles, dalle |
| `finish_level` | Niveau de finition | VARCHAR(16) | obligatoire ; valeurs : economique, standard, haut_standing |
| `region` | Région de Madagascar | VARCHAR(60) |  |
| `created_at` | Date et heure de création | TIMESTAMPTZ | obligatoire |

#### Prédiction (`predictions`)

Estimation d’une simulation ou proposition de planning.

| Donnée | Signification | Type | Contraintes |
|---|---|---|---|
| `id` | Identifiant unique | UUID | clé primaire |
| `kind` | Nature de la prédiction | VARCHAR(12) | obligatoire ; valeurs : simulation, planning |
| `simulation_id` | Simulation concernée | UUID | clé étrangère → simulations ; obligatoire pour une simulation, vide sinon |
| `project_id` | Projet concerné | UUID | clé étrangère → projects ; obligatoire pour un planning, vide sinon |
| `method` | Méthode utilisée : règles ou modèle appris | VARCHAR(10) | obligatoire ; valeurs : regles, modele |
| `model_version` | Version du modèle utilisé | INTEGER |  |
| `cost` | Coût estimé, en ariary | NUMERIC(15,2) | obligatoire |
| `duration_months` | Durée estimée, en mois | NUMERIC(5,2) | obligatoire |
| `resources` | Effectif, matériaux, étapes et tâches estimés | JSONB | obligatoire |
| `status` | État de la revue | VARCHAR(12) | obligatoire ; valeurs : proposee, validee, rejetee, informative |
| `reviewed_by_id` | Ingénieur qui a examiné la proposition | UUID | clé étrangère → users |
| `reviewed_at` | Date de la revue | TIMESTAMPTZ |  |
| `review_note` | Commentaire de la revue | TEXT |  |
| `updated_at` | Date et heure de la dernière modification | TIMESTAMPTZ | obligatoire |
| `created_at` | Date et heure de création | TIMESTAMPTZ | obligatoire |

#### Modèle de prédiction (`prediction_models`)

Version entraînée du modèle.

| Donnée | Signification | Type | Contraintes |
|---|---|---|---|
| `id` | Identifiant unique | UUID | clé primaire |
| `version` | Numéro de version | INTEGER | obligatoire ; unique |
| `algorithm` | Algorithme (régression ridge) | VARCHAR(40) | obligatoire |
| `sample_count` | Nombre de chantiers utilisés | INTEGER | obligatoire |
| `parameters` | Variables, moyennes, écarts-types et coefficients | JSONB | obligatoire |
| `metrics` | Mesures d’erreur, comparées au calcul par règles | JSONB | obligatoire |
| `active` | Vrai pour le modèle utilisé | BOOLEAN | obligatoire |
| `trained_by_id` | Administrateur qui a lancé l’entraînement | UUID | clé étrangère → users |
| `created_at` | Date et heure de création | TIMESTAMPTZ | obligatoire |

#### Chantier de référence (`reference_projects`)

Chantier terminé qui sert à l’apprentissage.

| Donnée | Signification | Type | Contraintes |
|---|---|---|---|
| `id` | Identifiant unique | UUID | clé primaire |
| `cost` | Coût réel, en ariary | NUMERIC(15,2) | obligatoire ; > 0 |
| `duration_months` | Durée réelle, en mois | NUMERIC(5,2) | obligatoire ; > 0 et ≤ 60 |
| `year` | Année du chantier | INTEGER | obligatoire ; de 2000 à 2100 |
| `source` | Origine de la donnée | VARCHAR(10) | obligatoire ; valeurs : saisie, import, projet |
| `note` | Remarque | VARCHAR(255) |  |
| `project_id` | Projet IOLTY d’origine | UUID | clé étrangère → projects ; unique |
| `created_by_id` | Auteur de la saisie | UUID | clé étrangère → users |
| `surface` | Surface habitable totale, en m² | NUMERIC(8,2) | obligatoire ; de 9 à 2000 |
| `levels` | Nombre de niveaux | INTEGER | obligatoire ; de 1 à 5 |
| `rooms` | Nombre de pièces | INTEGER | obligatoire ; de 1 à 40 |
| `construction_type` | Type de construction | VARCHAR(24) | obligatoire ; valeurs : maconnerie_briques, beton_arme, bois, mixte |
| `roof_type` | Type de toiture | VARCHAR(12) | obligatoire ; valeurs : tole, tuiles, dalle |
| `finish_level` | Niveau de finition | VARCHAR(16) | obligatoire ; valeurs : economique, standard, haut_standing |
| `region` | Région de Madagascar | VARCHAR(60) |  |
| `created_at` | Date et heure de création | TIMESTAMPTZ | obligatoire |

#### Référence de coût (`cost_references`)

Valeur du référentiel utilisé par le calcul par règles.

| Donnée | Signification | Type | Contraintes |
|---|---|---|---|
| `code` | Code de la référence | VARCHAR(60) | clé primaire |
| `category` | Catégorie | VARCHAR(40) | obligatoire |
| `label` | Libellé | VARCHAR(160) | obligatoire |
| `unit` | Unité | VARCHAR(30) | obligatoire |
| `value` | Valeur | NUMERIC(14,4) | obligatoire ; ≥ 0 |
| `position` | Ordre d’affichage | INTEGER | obligatoire |
| `updated_by_id` | Auteur de la dernière modification | UUID | clé étrangère → users |
| `updated_at` | Date et heure de la dernière modification | TIMESTAMPTZ |  |

### Demandes et études

#### Demande de construction (`construction_requests`)

Demande déposée par un client.

| Donnée | Signification | Type | Contraintes |
|---|---|---|---|
| `id` | Identifiant unique | UUID | clé primaire |
| `number` | Numéro, affiché sous la forme DEM-00001 | INTEGER | obligatoire ; unique |
| `client_id` | Client demandeur | UUID | clé étrangère → users ; obligatoire |
| `simulation_id` | Simulation d’origine | UUID | clé étrangère → simulations |
| `title` | Titre de la demande | VARCHAR(120) | obligatoire |
| `description` | Description du besoin | TEXT | obligatoire |
| `address` | Adresse du terrain | VARCHAR(255) | obligatoire |
| `city` | Ville du terrain | VARCHAR(100) | obligatoire |
| `land_area` | Surface du terrain, en m² | NUMERIC(12,2) | de 20 à 1000000 |
| `budget` | Budget du client, en ariary | NUMERIC(15,2) | > 0 |
| `desired_start` | Date de début souhaitée | DATE |  |
| `status` | État de la demande | VARCHAR(16) | obligatoire ; valeurs : soumise, affectee, etude, faisable, non_faisable, devis, acceptee, annulee |
| `engineer_id` | Ingénieur responsable | UUID | clé étrangère → users ; obligatoire sauf demande soumise ou annulée ; vide si la demande est soumise |
| `assigned_at` | Date d’affectation | TIMESTAMPTZ |  |
| `cancel_reason` | Motif d’annulation | VARCHAR(500) |  |
| `visit_planned_at` | Date et heure prévues de la visite technique | TIMESTAMPTZ |  |
| `surface` | Surface habitable totale, en m² | NUMERIC(8,2) | obligatoire ; de 9 à 2000 |
| `levels` | Nombre de niveaux | INTEGER | obligatoire ; de 1 à 5 |
| `rooms` | Nombre de pièces | INTEGER | obligatoire ; de 1 à 40 |
| `construction_type` | Type de construction | VARCHAR(24) | obligatoire ; valeurs : maconnerie_briques, beton_arme, bois, mixte |
| `roof_type` | Type de toiture | VARCHAR(12) | obligatoire ; valeurs : tole, tuiles, dalle |
| `finish_level` | Niveau de finition | VARCHAR(16) | obligatoire ; valeurs : economique, standard, haut_standing |
| `region` | Région de Madagascar | VARCHAR(60) |  |
| `updated_at` | Date et heure de la dernière modification | TIMESTAMPTZ | obligatoire |
| `created_at` | Date et heure de création | TIMESTAMPTZ | obligatoire |

#### Événement de demande (`request_events`)

Historique des changements d’état d’une demande.

| Donnée | Signification | Type | Contraintes |
|---|---|---|---|
| `id` | Identifiant unique | UUID | clé primaire |
| `request_id` | Demande concernée | UUID | clé étrangère → construction_requests ; obligatoire |
| `actor_id` | Auteur du changement | UUID | clé étrangère → users |
| `from_status` | Ancien état | VARCHAR(16) |  |
| `to_status` | Nouvel état | VARCHAR(16) | obligatoire |
| `note` | Commentaire | VARCHAR(500) |  |
| `created_at` | Date et heure de création | TIMESTAMPTZ | obligatoire |

#### Étude technique (`technical_studies`)

Résultat de la visite et de l’étude de faisabilité.

| Donnée | Signification | Type | Contraintes |
|---|---|---|---|
| `id` | Identifiant unique | UUID | clé primaire |
| `request_id` | Demande étudiée | UUID | clé étrangère → construction_requests ; obligatoire ; unique |
| `engineer_id` | Ingénieur auteur | UUID | clé étrangère → users ; obligatoire |
| `visit_date` | Date réelle de la visite | DATE |  |
| `soil_type` | Nature du sol | VARCHAR(120) |  |
| `site_access` | Accès au terrain | VARCHAR(255) |  |
| `observations` | Observations | TEXT |  |
| `constraints` | Contraintes relevées | TEXT |  |
| `recommendations` | Recommandations | TEXT |  |
| `feasible` | Vrai si la construction est faisable | BOOLEAN |  |
| `status` | État de l’étude | VARCHAR(10) | obligatoire ; valeurs : brouillon, validee |
| `validated_at` | Date de validation | TIMESTAMPTZ | obligatoire si l’étude est validée |
| `updated_at` | Date et heure de la dernière modification | TIMESTAMPTZ | obligatoire |
| `created_at` | Date et heure de création | TIMESTAMPTZ | obligatoire |

### Devis

#### Prestation (`services`)

Catalogue des prestations.

| Donnée | Signification | Type | Contraintes |
|---|---|---|---|
| `id` | Identifiant unique | UUID | clé primaire |
| `designation` | Désignation | VARCHAR(160) | obligatoire ; unique |
| `category` | Catégorie | VARCHAR(60) | obligatoire |
| `unit` | Unité | VARCHAR(20) | obligatoire |
| `unit_price` | Prix unitaire indicatif, en ariary | NUMERIC(14,2) | obligatoire ; ≥ 0 |
| `active` | Faux si la prestation est archivée | BOOLEAN | obligatoire |
| `updated_at` | Date et heure de la dernière modification | TIMESTAMPTZ | obligatoire |
| `created_at` | Date et heure de création | TIMESTAMPTZ | obligatoire |

#### Devis (`quotes`)

Version d’un devis établie pour une demande.

| Donnée | Signification | Type | Contraintes |
|---|---|---|---|
| `id` | Identifiant unique | UUID | clé primaire |
| `request_id` | Demande concernée | UUID | clé étrangère → construction_requests ; obligatoire |
| `version` | Numéro de version | INTEGER | obligatoire ; ≥ 1 |
| `engineer_id` | Ingénieur auteur | UUID | clé étrangère → users ; obligatoire |
| `status` | État du devis | VARCHAR(20) | obligatoire ; valeurs : brouillon, envoye, accepte, refuse, revision_demandee, remplace |
| `valid_until` | Date limite de validité | DATE |  |
| `total` | Montant total, en ariary | NUMERIC(15,2) | obligatoire ; ≥ 0 |
| `notes` | Remarques de l’ingénieur | TEXT |  |
| `client_comment` | Commentaire du client | VARCHAR(1000) |  |
| `sent_at` | Date d’envoi | TIMESTAMPTZ | obligatoire sauf brouillon |
| `responded_at` | Date de réponse | TIMESTAMPTZ |  |
| `updated_at` | Date et heure de la dernière modification | TIMESTAMPTZ | obligatoire |
| `created_at` | Date et heure de création | TIMESTAMPTZ | obligatoire |

Unicité de (request_id, version).

Un seul devis accepté par demande (index unique partiel, RG07).

#### Ligne de devis (`quote_lines`)

Prestation chiffrée d’un devis.

| Donnée | Signification | Type | Contraintes |
|---|---|---|---|
| `id` | Identifiant unique | UUID | clé primaire |
| `quote_id` | Devis concerné | UUID | clé étrangère → quotes ; obligatoire |
| `service_id` | Prestation du catalogue ; vide pour une ligne libre | UUID | clé étrangère → services |
| `position` | Ordre de la ligne | INTEGER | obligatoire |
| `designation` | Désignation | VARCHAR(160) | obligatoire |
| `unit` | Unité | VARCHAR(20) | obligatoire |
| `quantity` | Quantité | NUMERIC(12,3) | obligatoire ; > 0 |
| `unit_price` | Prix unitaire, en ariary | NUMERIC(14,2) | obligatoire ; ≥ 0 |
| `amount` | Montant de la ligne, en ariary | NUMERIC(15,2) | obligatoire ; = quantité × prix unitaire, arrondi à 2 décimales |

### Projets et suivi

#### Projet (`projects`)

Chantier créé par l’acceptation d’un devis.

| Donnée | Signification | Type | Contraintes |
|---|---|---|---|
| `id` | Identifiant unique | UUID | clé primaire |
| `number` | Numéro, affiché sous la forme PRJ-00001 | INTEGER | obligatoire ; unique |
| `request_id` | Demande d’origine | UUID | clé étrangère → construction_requests ; obligatoire ; unique |
| `quote_id` | Devis accepté | UUID | clé étrangère → quotes ; obligatoire ; unique |
| `client_id` | Client | UUID | clé étrangère → users ; obligatoire |
| `engineer_id` | Ingénieur responsable | UUID | clé étrangère → users ; obligatoire |
| `name` | Nom du projet | VARCHAR(120) | obligatoire |
| `budget` | Budget, en ariary | NUMERIC(15,2) | obligatoire |
| `status` | État du projet | VARCHAR(12) | obligatoire ; valeurs : planifie, en_cours, suspendu, termine, receptionne, cloture |
| `progress` | Avancement global, en % | NUMERIC(5,2) | obligatoire ; de 0 à 100 |
| `start_date` | Date de début prévue | DATE |  |
| `planned_end_date` | Date de fin prévue | DATE |  |
| `actual_start_date` | Date de début réelle | DATE |  |
| `actual_end_date` | Date de fin réelle | DATE |  |
| `reception_validated_at` | Date de réception par le client | TIMESTAMPTZ | obligatoire pour clôturer |
| `reception_note` | Remarque de réception | VARCHAR(1000) |  |
| `closed_at` | Date de clôture | TIMESTAMPTZ |  |
| `updated_at` | Date et heure de la dernière modification | TIMESTAMPTZ | obligatoire |
| `created_at` | Date et heure de création | TIMESTAMPTZ | obligatoire |

#### Étape (`project_stages`)

Grande phase d’un projet.

| Donnée | Signification | Type | Contraintes |
|---|---|---|---|
| `id` | Identifiant unique | UUID | clé primaire |
| `project_id` | Projet concerné | UUID | clé étrangère → projects ; obligatoire |
| `name` | Nom de l’étape | VARCHAR(120) | obligatoire |
| `position` | Ordre de l’étape | INTEGER | obligatoire |
| `progress` | Avancement, en % | NUMERIC(5,2) | obligatoire ; de 0 à 100 |
| `updated_at` | Date et heure de la dernière modification | TIMESTAMPTZ | obligatoire |
| `created_at` | Date et heure de création | TIMESTAMPTZ | obligatoire |

#### Tâche (`tasks`)

Travail à réaliser dans une étape.

| Donnée | Signification | Type | Contraintes |
|---|---|---|---|
| `id` | Identifiant unique | UUID | clé primaire |
| `project_id` | Projet concerné | UUID | clé étrangère → projects ; obligatoire |
| `stage_id` | Étape concernée | UUID | clé étrangère → project_stages ; obligatoire |
| `parent_id` | Tâche parente, pour une sous-tâche | UUID | clé étrangère → tasks ; différente de la tâche |
| `name` | Nom de la tâche | VARCHAR(160) | obligatoire |
| `description` | Description | TEXT |  |
| `position` | Ordre de la tâche | INTEGER | obligatoire |
| `start_date` | Date de début prévue | DATE |  |
| `end_date` | Date de fin prévue | DATE | pas avant la date de début |
| `duration_days` | Durée, en jours ouvrés | NUMERIC(6,2) | de 0 à 1000 |
| `planned_workers` | Effectif prévu | INTEGER | de 1 à 500 |
| `progress` | Avancement, en % | NUMERIC(5,2) | obligatoire ; de 0 à 100 |
| `status` | État de la tâche | VARCHAR(10) | obligatoire ; valeurs : a_faire, en_cours, terminee, bloquee |
| `updated_at` | Date et heure de la dernière modification | TIMESTAMPTZ | obligatoire |
| `created_at` | Date et heure de création | TIMESTAMPTZ | obligatoire |

#### Dépendance (`task_dependencies`)

Tâche à terminer avant une autre.

| Donnée | Signification | Type | Contraintes |
|---|---|---|---|
| `task_id` | Tâche qui attend | UUID | clé primaire ; clé étrangère → tasks |
| `depends_on_id` | Tâche préalable | UUID | clé primaire ; clé étrangère → tasks ; différente de la tâche |

#### Suivi d’avancement (`progress_updates`)

Historique des avancements d’une tâche.

| Donnée | Signification | Type | Contraintes |
|---|---|---|---|
| `id` | Identifiant unique | UUID | clé primaire |
| `task_id` | Tâche concernée | UUID | clé étrangère → tasks ; obligatoire |
| `author_id` | Auteur de la saisie | UUID | clé étrangère → users |
| `previous_progress` | Ancien avancement, en % | NUMERIC(5,2) | obligatoire |
| `progress` | Nouvel avancement, en % | NUMERIC(5,2) | obligatoire ; de 0 à 100 |
| `observation` | Observation | VARCHAR(1000) |  |
| `previous_status` | Ancien état | VARCHAR(10) |  |
| `status` | Nouvel état | VARCHAR(10) |  |
| `created_at` | Date et heure de création | TIMESTAMPTZ | obligatoire |

#### Photo (`task_photos`)

Photo de chantier liée à une tâche.

| Donnée | Signification | Type | Contraintes |
|---|---|---|---|
| `id` | Identifiant unique | UUID | clé primaire |
| `task_id` | Tâche concernée | UUID | clé étrangère → tasks ; obligatoire |
| `file_key` | Nom du fichier | VARCHAR(80) | obligatoire ; unique |
| `caption` | Légende | VARCHAR(255) |  |
| `uploaded_by_id` | Auteur de l’envoi | UUID | clé étrangère → users |
| `created_at` | Date et heure de création | TIMESTAMPTZ | obligatoire |

#### Matériau (`materials`)

Matériau prévu et utilisé.

| Donnée | Signification | Type | Contraintes |
|---|---|---|---|
| `id` | Identifiant unique | UUID | clé primaire |
| `project_id` | Projet concerné | UUID | clé étrangère → projects ; obligatoire |
| `task_id` | Tâche concernée, si elle est précisée | UUID | clé étrangère → tasks |
| `name` | Nom du matériau | VARCHAR(120) | obligatoire |
| `unit` | Unité | VARCHAR(20) | obligatoire |
| `planned_quantity` | Quantité prévue | NUMERIC(14,3) | obligatoire ; ≥ 0 |
| `used_quantity` | Quantité utilisée | NUMERIC(14,3) | obligatoire ; ≥ 0 |
| `unit_price` | Prix unitaire, en ariary | NUMERIC(14,2) | obligatoire ; ≥ 0 |
| `note` | Remarque | TEXT |  |
| `updated_at` | Date et heure de la dernière modification | TIMESTAMPTZ | obligatoire |
| `created_at` | Date et heure de création | TIMESTAMPTZ | obligatoire |

### Documents juridiques et consentements

#### Document juridique (`legal_documents`)

Document : conditions, confidentialité, mentions ou licences.

| Donnée | Signification | Type | Contraintes |
|---|---|---|---|
| `id` | Identifiant unique | UUID | clé primaire |
| `code` | Code du document | VARCHAR(50) | obligatoire ; unique |
| `title` | Titre | VARCHAR(255) | obligatoire |
| `document_type` | Type de document | VARCHAR(50) | obligatoire ; valeurs : TERMS_OF_SERVICE, PRIVACY_POLICY, LEGAL_NOTICE, THIRD_PARTY_LICENSES |
| `updated_at` | Date et heure de la dernière modification | TIMESTAMPTZ | obligatoire |
| `created_at` | Date et heure de création | TIMESTAMPTZ | obligatoire |

#### Version de document (`legal_document_versions`)

Version d’un document, non modifiable après publication.

| Donnée | Signification | Type | Contraintes |
|---|---|---|---|
| `id` | Identifiant unique | UUID | clé primaire |
| `document_id` | Document concerné | UUID | clé étrangère → legal_documents ; obligatoire |
| `version` | Numéro de version | VARCHAR(20) | obligatoire |
| `language` | Langue | VARCHAR(10) | obligatoire |
| `content` | Texte | TEXT | obligatoire |
| `change_summary` | Résumé des modifications | TEXT |  |
| `content_hash` | Empreinte SHA-256 du texte | VARCHAR(64) | obligatoire |
| `status` | État de la version | VARCHAR(20) | obligatoire ; valeurs : DRAFT, SCHEDULED, PUBLISHED, ARCHIVED |
| `requires_acceptance` | Vrai si un nouvel accord est demandé | BOOLEAN | obligatoire |
| `effective_at` | Date d’entrée en vigueur | TIMESTAMPTZ |  |
| `published_at` | Date de publication | TIMESTAMPTZ | obligatoire si publiée ou programmée |
| `created_by` | Auteur | UUID | clé étrangère → users |
| `created_at` | Date et heure de création | TIMESTAMPTZ | obligatoire |

Unicité de (document_id, version, language).

Une seule version publiée par document et par langue. Des déclencheurs interdisent de modifier une version publiée.

#### Acceptation (`user_legal_acceptances`)

Preuve d’acceptation d’une version.

| Donnée | Signification | Type | Contraintes |
|---|---|---|---|
| `id` | Identifiant unique | UUID | clé primaire |
| `user_id` | Utilisateur | UUID | clé étrangère → users ; obligatoire |
| `document_version_id` | Version acceptée | UUID | clé étrangère → legal_document_versions ; obligatoire |
| `accepted_at` | Date d’acceptation | TIMESTAMPTZ | obligatoire |
| `acceptance_source` | Moment de l’acceptation | VARCHAR(30) | obligatoire ; valeurs : REGISTRATION, LOGIN, SETTINGS, TERMS_UPDATE |
| `content_hash` | Empreinte du texte accepté | VARCHAR(64) | obligatoire |

Unicité de (user_id, document_version_id).

#### Consentement facultatif (`user_privacy_preferences`)

Choix actuel, par exemple l’usage des données pour l’IA.

| Donnée | Signification | Type | Contraintes |
|---|---|---|---|
| `id` | Identifiant unique | UUID | clé primaire |
| `user_id` | Utilisateur | UUID | clé étrangère → users ; obligatoire |
| `purpose` | Finalité | VARCHAR(100) | obligatoire |
| `is_granted` | Vrai si l’accord est donné | BOOLEAN | obligatoire |
| `notice_version_id` | Version du texte présenté | UUID | clé étrangère → legal_document_versions |
| `updated_at` | Date et heure de la dernière modification | TIMESTAMPTZ | obligatoire |

Unicité de (user_id, purpose).

#### Historique des consentements (`user_privacy_preference_history`)

Trace de chaque choix.

| Donnée | Signification | Type | Contraintes |
|---|---|---|---|
| `id` | Identifiant unique | UUID | clé primaire |
| `user_id` | Utilisateur | UUID | clé étrangère → users ; obligatoire |
| `purpose` | Finalité | VARCHAR(100) | obligatoire |
| `is_granted` | Vrai si l’accord est donné | BOOLEAN | obligatoire |
| `notice_version_id` | Version du texte présenté | UUID | clé étrangère → legal_document_versions |
| `decided_at` | Date du choix | TIMESTAMPTZ | obligatoire |
