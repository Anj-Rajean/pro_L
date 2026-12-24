# Base de données

PostgreSQL 16, schéma géré par **Alembic** (`backend/alembic/versions`). Identifiants `UUID`, dates `timestamptz` en UTC, adresses IP au format `inet`, détails d'audit en `jsonb`.

La [migration e101abcd0009](../backend/alembic/versions/20261223_e101abcd0009_schema_francais.py) utilise des noms français sans accents pour les tables et colonnes. Les attributs Python, les clés JSON et les valeurs de statut restent inchangés. Par exemple, `User.first_name` correspond à `utilisateurs.prenom`. La table technique `alembic_version` reste gérée par Alembic.

Pour déployer cette révision sur une autre base, arrêter les instances de l’API, lancer `make migrate`, puis démarrer la version correspondante du backend. Les requêtes SQL externes doivent utiliser les nouveaux noms.

## Modèle relationnel des comptes et des accès

```mermaid
erDiagram
    roles ||--o{ utilisateurs : "attribué à"
    roles ||--o{ permissions_roles : ""
    permissions ||--o{ permissions_roles : ""
    roles ||--o{ invitations_utilisateurs : "proposé par"
    utilisateurs ||--o| profils_clients : ""
    utilisateurs ||--o| profils_ingenieurs : ""
    utilisateurs ||--o| mfa_utilisateurs : ""
    utilisateurs ||--o{ codes_recuperation_mfa : ""
    utilisateurs ||--o{ defis_mfa : ""
    utilisateurs ||--o{ sessions_utilisateurs : ""
    sessions_utilisateurs ||--o{ jetons_renouvellement : "rotation"
    utilisateurs ||--o{ tentatives_connexion : ""
    utilisateurs ||--o{ appareils_connus : ""
    utilisateurs ||--o{ jetons_verification_courriel : ""
    utilisateurs ||--o{ jetons_reinitialisation_mot_de_passe : ""
    utilisateurs ||--o| preferences_notifications : ""
    utilisateurs ||--o{ journaux_audit : "acteur"
    utilisateurs ||--o{ invitations_utilisateurs : "invite"

    utilisateurs {
        uuid id PK
        varchar courriel UK "normalisé en minuscules"
        timestamptz date_verification_courriel
        varchar empreinte_mot_de_passe "Argon2id"
        varchar prenom
        varchar nom
        varchar telephone "E.164"
        varchar cle_avatar
        uuid id_role FK
        varchar statut "pending_verification | active | suspended | deactivated"
        timestamptz date_acceptation_conditions
        timestamptz date_derniere_connexion
        timestamptz date_modification_mot_de_passe
        timestamptz date_suppression "suppression logique"
    }
    roles {
        uuid id PK
        varchar code UK
        varchar nom UK
        varchar type "CLIENT | ENGINEER | ADMIN"
        bool est_systeme
        bool mfa_obligatoire
    }
    permissions {
        uuid id PK
        varchar code UK
        varchar categorie
        varchar description
    }
    permissions_roles {
        uuid id_role PK,FK
        uuid id_permission PK,FK
    }
    profils_clients {
        uuid id_utilisateur PK,FK
        varchar adresse
        varchar ville
        varchar region "22 régions de Madagascar"
        varchar code_postal "3 chiffres"
    }
    profils_ingenieurs {
        uuid id_utilisateur PK,FK
        varchar specialisation
        varchar qualification
        int annees_experience "0 à 60"
        varchar numero_inscription
        varchar adresse_professionnelle
        text biographie
        varchar disponibilite "available | busy | unavailable"
        varchar note_disponibilite
    }
    mfa_utilisateurs {
        uuid id_utilisateur PK,FK
        bytea secret_chiffre "AES-256-GCM"
        timestamptz date_activation
        bytea secret_en_attente_chiffre
        bigint dernier_pas_utilise "anti-rejeu"
    }
    codes_recuperation_mfa {
        uuid id PK
        uuid id_utilisateur FK
        varchar empreinte_code UK
        timestamptz date_utilisation
    }
    defis_mfa {
        uuid id PK
        uuid id_utilisateur FK
        varchar empreinte_jeton UK
        varchar finalite "login | enroll"
        int tentatives
        timestamptz date_expiration
        timestamptz date_consommation
    }
    sessions_utilisateurs {
        uuid id PK
        uuid id_utilisateur FK
        varchar appareil
        varchar navigateur
        inet adresse_ip
        timestamptz date_derniere_activite
        timestamptz date_expiration
        timestamptz date_revocation
        varchar motif_revocation
    }
    jetons_renouvellement {
        uuid id PK
        uuid id_session FK
        varchar empreinte_jeton UK
        timestamptz date_utilisation "rejeu = révocation"
    }
    tentatives_connexion {
        uuid id PK
        varchar courriel
        uuid id_utilisateur FK
        inet adresse_ip
        bool succes
        varchar motif
    }
    appareils_connus {
        uuid id PK
        uuid id_utilisateur FK
        varchar empreinte "unique par utilisateur"
        bool de_confiance
    }
    jetons_verification_courriel {
        uuid id PK
        uuid id_utilisateur FK
        varchar courriel
        varchar finalite "verify | change"
        varchar empreinte_jeton UK
        timestamptz date_expiration
        timestamptz date_utilisation
    }
    jetons_reinitialisation_mot_de_passe {
        uuid id PK
        uuid id_utilisateur FK
        varchar empreinte_jeton UK
        timestamptz date_expiration
        timestamptz date_utilisation
        inet adresse_ip_demande
    }
    invitations_utilisateurs {
        uuid id PK
        varchar courriel "unique tant qu'ouverte"
        uuid id_role FK
        varchar empreinte_jeton UK
        uuid id_auteur_invitation FK
        timestamptz date_expiration
        timestamptz date_acceptation
        timestamptz date_revocation
        uuid id_utilisateur_accepteur FK
    }
    preferences_notifications {
        uuid id_utilisateur PK,FK
        bool mises_a_jour_demandes
        bool mises_a_jour_devis
        bool mises_a_jour_projets
        bool actualites_produit
    }
    journaux_audit {
        uuid id PK
        uuid id_acteur FK
        varchar action
        varchar type_cible
        uuid id_cible
        inet adresse_ip
        jsonb details "jamais de secret"
    }
    politique_securite {
        int id PK "ligne unique (1)"
        int longueur_minimale_mot_de_passe "10 à 64"
        int seuil_blocage "3 à 20"
        int duree_blocage_minutes "1 à 1440"
        bool exiger_verification_courriel
        bool notifier_nouvel_appareil
    }
    evenements_limitation_debit {
        uuid id PK
        varchar cle
        timestamptz date_creation
    }
```

## Tables des modules métier

Les tables des modules métier (demandes, études, devis, projets, tâches, prédictions…) et leurs contraintes sont décrites dans [modules-metier.md](modules-metier.md#données). Les règles de gestion y sont garanties par la base autant que possible :

- RG05 : `CHECK` ingénieur obligatoire hors `soumise` ;
- RG07 : index unique partiel, un seul devis accepté par demande ;
- RG08 : `CHECK` montant = quantité × prix ;
- RG16 : `CHECK` avancement entre 0 et 100 ;
- RG17 : `CHECK` pas de clôture sans réception.

## Connexion Google et données personnelles

- `identites_utilisateurs` : compte externe associé (`fournisseur = 'google'`, `sujet` = identifiant Google stable). Unicité `(fournisseur, sujet)` et `(id_utilisateur, fournisseur)`.
- `tickets_connexion_oauth` : ticket à usage unique (empreinte SHA-256, 2 minutes) remis au frontend au retour de Google.
- `utilisateurs.date_anonymisation` : date d'effacement des données personnelles. `CHECK` : un compte anonymisé est forcément désactivé, et il ne peut plus être réactivé ni modifié.

## Documents juridiques

`documents_juridiques`, `versions_documents_juridiques`, `acceptations_juridiques_utilisateurs`, `preferences_confidentialite` et `historique_preferences_confidentialite` (migration `39d4aecf7c29`). Des déclencheurs PostgreSQL rendent immuables les versions publiées, les acceptations et l'historique des choix. Détail : [legal/IMPLEMENTATION.md](legal/IMPLEMENTATION.md#base-de-données).

`utilisateurs.date_acceptation_conditions` garde la date de la dernière acceptation des conditions ; la preuve est dans `acceptations_juridiques_utilisateurs`.

## Règles d'intégrité

- **Contraintes en base**, en plus de la validation applicative : statuts et familles de rôle (`CHECK`), bornes de la politique, unicité du courriel, unicité d'une invitation **ouverte** par adresse (index unique partiel), unicité d'un appareil par utilisateur.
- **Aucun secret en clair** : les mots de passe sont hachés avec Argon2id. Les jetons (renouvellement, vérification, réinitialisation, invitation, défi MFA) et les codes de récupération sont stockés sous forme d'empreinte SHA-256. Le secret TOTP est chiffré.
- **Suppression logique** des comptes (`statut = deactivated`, `date_suppression`), pour conserver les données métier qui leur sont liées. Les suppressions physiques en cascade concernent uniquement les données techniques propres à un utilisateur : sessions, jetons, codes.
- **Suppression du compte (anonymisation)** : à la demande de l'utilisateur (*Mon compte › Mes données*) ou par un administrateur sur un compte déjà désactivé. Sont effacés : nom, courriel (remplacé par `anonyme-<id>@anonyme.invalid`), téléphone, photo, adresses, profil professionnel, sessions, appareils, tentatives de connexion, MFA, jetons, liens Google et simulations ; l'adresse IP et le navigateur sont retirés des entrées d'audit de la personne. Les demandes, devis et projets restent, rattachés au compte anonyme. Refusée tant qu'une demande ou un projet de la personne est en cours, ou s'il s'agit du dernier administrateur actif.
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
