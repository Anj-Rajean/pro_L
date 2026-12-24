# IOLTY : conception, tables des utilisateurs et dictionnaire des données

Mise à jour du 23 décembre 2026 à partir du catalogue PostgreSQL de la base `iolty`, révision Alembic `e101abcd0009`. Le [livre](boky-conception-corrigee-completee.pdf) reprend le dictionnaire en section 5.1 et le modèle logique en section 5.6.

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
| Prédiction | Estimations globales, modèles ML04 à ML06 et validation par l’ingénieur |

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

Les 28 règles sont numérotées comme dans la section 5.2 du livre.

- **RG01** : Chaque utilisateur possède une adresse électronique unique et un rôle déterminant ses droits d'accès.
- **RG02** : Tout visiteur ou client peut effectuer une simulation de construction.
- **RG03** : Seul un client authentifié peut soumettre une demande de construction.
- **RG04** : Un client peut soumettre plusieurs demandes de construction, avec ou sans simulation préalable.
- **RG05** : Chaque demande prise en charge est affectée à un ingénieur responsable.
- **RG06** : Une étude technique doit être validée et déclarée faisable avant l'élaboration du devis.
- **RG07** : Une demande de construction peut donner lieu à plusieurs versions de devis, mais une seule peut être acceptée.
- **RG08** : Le montant d’une ligne de devis est calculé après remise et arrondi à deux décimales.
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
- **RG20** : Deux visites techniques d’un même ingénieur doivent être espacées d’au moins deux heures.
- **RG21** : Le projet d’un client ne sert à l’apprentissage des modèles que si ce client a donné son accord.
- **RG22** — Dans le prototype, un modèle de prédiction est entraîné sur au moins quinze chantiers de référence. Il n’est activé automatiquement que s’il fait mieux que le calcul par règles.
- **RG23** — Seul un ingénieur actif, vérifié, disponible et disposant de capacité peut être recommandé pour une demande assistée.
- **RG24** — L’administrateur valide les recommandations retenues. Le client choisit qui inviter et l’ingénieur confirme sa participation.
- **RG25** — Une tâche terminée ou verrouillée conserve ses dates. Les informations réelles restent inchangées lors de la replanification.
- **RG26** — La somme des effectifs mobilisés sur les tâches en cours ne dépasse jamais l’effectif disponible du jour. Une tâche mère ne consomme pas une seconde fois les ouvriers de ses sous-tâches.
- **RG27** — Un changement d’effectif ne modifie pas la durée d’une tâche en l’absence de règle de productivité validée.
- **RG28** — Toute simulation conserve son contexte et son résultat. Une proposition déjà appliquée ou devenue obsolète est refusée. Seule une validation explicite modifie le dossier.

### 1.3 Modules et relations principales

| Module | Classes | Relations |
|---|---|---|
| Utilisateurs et accès | Utilisateur, Client, Ingénieur, Administrateur, Rôle, Permission, Session | Un utilisateur a un rôle ; un rôle regroupe des permissions |
| Simulation et prédiction | Simulation, Prédiction, Modèle, Chantier de référence | Une simulation enregistrée produit une prédiction |
| Demandes et études | Demande, Étude technique, Événement | Une demande a un client, au plus un ingénieur et au plus une étude |
| Devis | Devis, Ligne de devis, Prestation | Une demande a plusieurs versions de devis, une seule acceptée |
| Projets et suivi | Projet, Étape, Tâche, Suivi, Photo, Matériau | Un devis accepté crée un projet ; un projet contient des étapes, qui contiennent des tâches |
| Mise en relation | Candidature, affectation, scénario | Un scénario compare les ingénieurs admissibles pour plusieurs demandes |
| Planification | Estimation, scénario, affectation de main-d’œuvre | Le projet conserve les variantes du calendrier et les décisions prises |
| Réception | Événement de réception | Les révisions sont numérotées par projet |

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

### 1.5 Conception de l’IA et du planning

Les simulations décrivent la maison, sa surface, sa région et ses caractéristiques. Le module de prédiction globale conserve ses résultats dans `predictions`. Les calculs ciblés du module IA renvoient une erreur 503 si le modèle demandé est indisponible.

- ML04 estime la durée d’une étape à comparer au planning.
- ML05 estime la charge de main-d’œuvre et ML06 les quantités de matériaux.
- La table `estimations_projet` conserve la version du modèle, les paramètres, le contexte, le résultat et la décision de l’ingénieur. Seule une estimation de tâche peut être appliquée. Le recalcul du calendrier demande une action distincte.
- Les tables `scenarios_planification` et `scenarios_affectation` conservent l’état initial et les résultats des calculs. Le serveur vérifie que cet état reste valable avant application.

### 1.6 Lecture du dictionnaire

Les **61 tables et 580 colonnes** sont réparties entre les parties 2 et 3, hors `alembic_version`. Les noms sont ceux de PostgreSQL. Les attributs Python et les champs de l’API conservent leur nomenclature. Les montants sont exprimés en ariary.

Une colonne facultative accepte NULL. Plusieurs champs marqués « clé primaire » forment ensemble une clé composée. Les références indiquent la table et la colonne cibles. Les contrôles SQL et les conditions des index uniques sont reproduits sous chaque table. Les horodatages TIMESTAMPTZ représentent des instants, les dates DATE des jours civils.

| Domaine | Tables | Colonnes |
|---|---:|---:|
| Comptes et accès | 10 | 84 |
| Sécurité et sessions | 14 | 100 |
| Simulation et prédiction | 5 | 60 |
| Demandes et études | 3 | 50 |
| Mise en relation | 7 | 47 |
| Devis et avenants | 6 | 65 |
| Projets et suivi | 11 | 137 |
| Documents juridiques et consentements | 5 | 37 |
| **Total** | **61** | **580** |

## 2. Tables des utilisateurs

Les clients, ingénieurs et administrateurs partagent la table `utilisateurs`. Le champ `roles.type` indique la famille du rôle. Les profils complètent le compte.

```mermaid
erDiagram
    roles ||--o{ utilisateurs : "attribué à"
    roles ||--o{ permissions_roles : regroupe
    permissions ||--o{ permissions_roles : "incluse dans"
    utilisateurs ||--o| profils_clients : "profil client"
    utilisateurs ||--o| profils_ingenieurs : "profil ingénieur"
    utilisateurs ||--o| preferences_notifications : configure
    utilisateurs ||--o{ notifications : reçoit
    utilisateurs ||--o| mfa_utilisateurs : protège
    utilisateurs ||--o{ sessions_utilisateurs : ouvre
    roles ||--o{ invitations_utilisateurs : propose
```

### Comptes et accès

#### Utilisateur (`utilisateurs`)

Compte d’une personne : client, ingénieur ou administrateur.

| Colonne | Signification | Type SQL | Contraintes | Valeur par défaut |
|---|---|---|---|---|
| `courriel` | Adresse électronique, qui sert d’identifiant de connexion | `VARCHAR(254)` | requis · unique | — |
| `date_verification_courriel` | Date de vérification de l’adresse | `TIMESTAMPTZ` | facultatif | — |
| `empreinte_mot_de_passe` | Empreinte Argon2id du mot de passe (jamais le mot de passe) | `VARCHAR(255)` | requis | — |
| `prenom` | Prénom | `VARCHAR(80)` | requis | — |
| `nom` | Nom | `VARCHAR(80)` | requis | — |
| `telephone` | Téléphone au format international | `VARCHAR(16)` | facultatif | — |
| `cle_avatar` | Nom du fichier de la photo de profil | `VARCHAR(80)` | facultatif | — |
| `id_role` | Rôle de l’utilisateur | `UUID` | requis · référence → roles.id | — |
| `statut` | État du compte | `VARCHAR(24)` | requis | `'pending_verification'::character varying` |
| `date_acceptation_conditions` | Date de la dernière acceptation des conditions d’utilisation | `TIMESTAMPTZ` | facultatif | — |
| `date_derniere_connexion` | Date de la dernière connexion | `TIMESTAMPTZ` | facultatif | — |
| `date_modification_mot_de_passe` | Date du dernier changement de mot de passe | `TIMESTAMPTZ` | requis | `now()` |
| `date_suppression` | Date de désactivation (suppression logique) | `TIMESTAMPTZ` | facultatif | — |
| `id` | Identifiant unique | `UUID` | clé primaire | — |
| `date_modification` | Date et heure de la dernière modification | `TIMESTAMPTZ` | requis | `now()` |
| `date_creation` | Date et heure de création | `TIMESTAMPTZ` | requis | `now()` |
| `date_anonymisation` | Date d’effacement des données personnelles | `TIMESTAMPTZ` | facultatif | — |

Contrôles PostgreSQL

```sql
CHECK (date_anonymisation IS NULL OR statut::text = 'deactivated'::text)
CHECK ((statut::text = 'deactivated'::text) = (date_suppression IS NOT NULL))
CHECK (courriel::text = lower(courriel::text) AND courriel::text = btrim(courriel::text))
CHECK (char_length(prenom::text) >= 1 AND char_length(prenom::text) <= 80)
CHECK (char_length(nom::text) >= 1 AND char_length(nom::text) <= 80)
CHECK (telephone IS NULL OR telephone::text ~ '^\+[1-9][0-9]{6,14}$'::text)
CHECK (statut::text = ANY (ARRAY['pending_verification'::character varying, 'active'::character varying, 'suspended'::character varying, 'deactivated'::character varying]::text[]))
```

#### Rôle (`roles`)

Ensemble de permissions attribué à des utilisateurs.

| Colonne | Signification | Type SQL | Contraintes | Valeur par défaut |
|---|---|---|---|---|
| `code` | Code du rôle, par exemple CLIENT | `VARCHAR(40)` | requis · unique | — |
| `nom` | Nom affiché | `VARCHAR(80)` | requis · unique | — |
| `description` | Description du rôle | `TEXT` | requis | `''::text` |
| `type` | Famille du rôle, qui détermine l’espace et le profil | `VARCHAR(16)` | requis | — |
| `est_systeme` | Vrai pour un rôle fourni par l’application, non supprimable | `BOOLEAN` | requis | `false` |
| `mfa_obligatoire` | Vrai si la double authentification est obligatoire | `BOOLEAN` | requis | `false` |
| `id` | Identifiant unique | `UUID` | clé primaire | — |
| `date_modification` | Date et heure de la dernière modification | `TIMESTAMPTZ` | requis | `now()` |
| `date_creation` | Date et heure de création | `TIMESTAMPTZ` | requis | `now()` |

Contrôles PostgreSQL

```sql
CHECK (code::text ~ '^[A-Z][A-Z0-9_]{1,39}$'::text)
CHECK (type::text = ANY (ARRAY['CLIENT'::character varying, 'ENGINEER'::character varying, 'ADMIN'::character varying]::text[]))
```

#### Permission (`permissions`)

Droit élémentaire vérifié par le serveur.

| Colonne | Signification | Type SQL | Contraintes | Valeur par défaut |
|---|---|---|---|---|
| `code` | Code de la permission, par exemple quotes.respond | `VARCHAR(64)` | requis · unique | — |
| `categorie` | Catégorie d’affichage | `VARCHAR(40)` | requis | — |
| `description` | Description de la permission | `VARCHAR(255)` | requis | — |
| `id` | Identifiant unique | `UUID` | clé primaire | — |

Contrôles PostgreSQL

```sql
CHECK (code::text ~ '^[a-z_]+(\.[a-z_]+){1,2}$'::text)
```

#### Rôle–Permission (`permissions_roles`)

Association entre les rôles et les permissions.

| Colonne | Signification | Type SQL | Contraintes | Valeur par défaut |
|---|---|---|---|---|
| `id_role` | Rôle concerné | `UUID` | clé primaire · référence → roles.id | — |
| `id_permission` | Permission accordée | `UUID` | clé primaire · référence → permissions.id | — |

#### Profil client (`profils_clients`)

Coordonnées propres à un client.

| Colonne | Signification | Type SQL | Contraintes | Valeur par défaut |
|---|---|---|---|---|
| `id_utilisateur` | Compte du client | `UUID` | clé primaire · référence → utilisateurs.id | — |
| `adresse` | Adresse | `VARCHAR(255)` | facultatif | — |
| `ville` | Ville | `VARCHAR(100)` | facultatif | — |
| `region` | Région de Madagascar | `VARCHAR(60)` | facultatif | — |
| `code_postal` | Code postal | `VARCHAR(3)` | facultatif | — |

Contrôles PostgreSQL

```sql
CHECK (code_postal IS NULL OR code_postal::text ~ '^[0-9]{3}$'::text)
```

#### Profil ingénieur (`profils_ingenieurs`)

Informations professionnelles d’un ingénieur.

| Colonne | Signification | Type SQL | Contraintes | Valeur par défaut |
|---|---|---|---|---|
| `id_utilisateur` | Compte de l’ingénieur | `UUID` | clé primaire · référence → utilisateurs.id | — |
| `specialisation` | Spécialité | `VARCHAR(120)` | facultatif | — |
| `qualification` | Diplôme ou qualification | `VARCHAR(120)` | facultatif | — |
| `annees_experience` | Années d’expérience | `INTEGER` | requis | `0` |
| `numero_inscription` | Numéro d’inscription professionnelle | `VARCHAR(50)` | facultatif | — |
| `adresse_professionnelle` | Adresse professionnelle | `VARCHAR(255)` | facultatif | — |
| `biographie` | Présentation | `TEXT` | facultatif | — |
| `disponibilite` | Disponibilité déclarée | `VARCHAR(16)` | requis | `'available'::character varying` |
| `note_disponibilite` | Précision sur la disponibilité | `VARCHAR(500)` | facultatif | — |
| `statut_verification` | État du contrôle du profil | `VARCHAR(16)` | requis | `'pending'::character varying` |
| `date_verification` | Date de contrôle du profil | `TIMESTAMPTZ` | facultatif | — |
| `verifie_par` | Auteur du contrôle | `UUID` | facultatif · référence → utilisateurs.id | — |
| `region_intervention` | Région d’intervention | `VARCHAR(60)` | facultatif | — |
| `capacite` | Nombre de dossiers simultanés | `INTEGER` | requis | `5` |
| `motif_verification` | Justification de la décision | `TEXT` | facultatif | — |
| `date_soumission` | Date de soumission du profil | `TIMESTAMPTZ` | facultatif | — |

Contrôles PostgreSQL

```sql
CHECK (disponibilite::text = ANY (ARRAY['available'::character varying, 'busy'::character varying, 'unavailable'::character varying]::text[]))
CHECK (capacite >= 1 AND capacite <= 100)
CHECK (statut_verification::text = ANY (ARRAY['pending'::character varying, 'verified'::character varying, 'rejected'::character varying, 'suspended'::character varying]::text[]))
CHECK (annees_experience >= 0 AND annees_experience <= 60)
```

#### Vérification d’un ingénieur (`evenements_verification_ingenieurs`)

Historique des décisions sur le profil professionnel.

| Colonne | Signification | Type SQL | Contraintes | Valeur par défaut |
|---|---|---|---|---|
| `id` | Identifiant unique | `UUID` | clé primaire | — |
| `id_ingenieur` | Ingénieur concerné | `UUID` | requis · référence → utilisateurs.id | — |
| `id_acteur` | Utilisateur à l’origine de l’action | `UUID` | facultatif · référence → utilisateurs.id | — |
| `statut` | État de la décision | `VARCHAR(16)` | requis | — |
| `motif` | Justification | `TEXT` | facultatif | — |
| `date_creation` | Date et heure de création | `TIMESTAMPTZ` | requis | — |

#### Invitation (`invitations_utilisateurs`)

Invitation envoyée par un administrateur pour créer un compte.

| Colonne | Signification | Type SQL | Contraintes | Valeur par défaut |
|---|---|---|---|---|
| `courriel` | Adresse invitée | `VARCHAR(254)` | requis | — |
| `prenom` | Prénom de la personne invitée | `VARCHAR(80)` | requis | — |
| `nom` | Nom de la personne invitée | `VARCHAR(80)` | requis | — |
| `id_role` | Rôle proposé | `UUID` | requis · référence → roles.id | — |
| `empreinte_jeton` | Empreinte SHA-256 du lien d’invitation | `VARCHAR(64)` | requis · unique | — |
| `id_auteur_invitation` | Administrateur qui invite | `UUID` | facultatif · référence → utilisateurs.id | — |
| `date_expiration` | Date d’expiration | `TIMESTAMPTZ` | requis | — |
| `date_acceptation` | Date d’acceptation | `TIMESTAMPTZ` | facultatif | — |
| `date_revocation` | Date d’annulation | `TIMESTAMPTZ` | facultatif | — |
| `id_utilisateur_accepteur` | Compte créé par l’invitation | `UUID` | facultatif · référence → utilisateurs.id | — |
| `id` | Identifiant unique | `UUID` | clé primaire | — |
| `date_creation` | Date et heure de création | `TIMESTAMPTZ` | requis | `now()` |

Index unique sur `courriel` lorsque `((date_acceptation IS NULL) AND (date_revocation IS NULL))`.

Contrôles PostgreSQL

```sql
CHECK (courriel::text = lower(courriel::text))
CHECK (NOT (date_acceptation IS NOT NULL AND date_revocation IS NOT NULL))
```

#### Préférences de notification (`preferences_notifications`)

Emails que l’utilisateur accepte de recevoir.

| Colonne | Signification | Type SQL | Contraintes | Valeur par défaut |
|---|---|---|---|---|
| `id_utilisateur` | Compte concerné | `UUID` | clé primaire · référence → utilisateurs.id | — |
| `mises_a_jour_demandes` | Suivi des demandes | `BOOLEAN` | requis | `true` |
| `mises_a_jour_devis` | Suivi des devis | `BOOLEAN` | requis | `true` |
| `mises_a_jour_projets` | Suivi des projets | `BOOLEAN` | requis | `true` |
| `actualites_produit` | Nouveautés de l’application | `BOOLEAN` | requis | `false` |

#### Notification (`notifications`)

Message adressé à un utilisateur dans l’application.

| Colonne | Signification | Type SQL | Contraintes | Valeur par défaut |
|---|---|---|---|---|
| `id_utilisateur` | Destinataire du message | `UUID` | requis · référence → utilisateurs.id | — |
| `theme` | Catégorie de notification | `VARCHAR(20)` | requis | — |
| `titre` | Titre du message | `VARCHAR(160)` | requis | — |
| `corps` | Texte du message | `TEXT` | requis | — |
| `chemin` | Lien interne vers le dossier | `VARCHAR(255)` | requis | — |
| `date_creation` | Date et heure de création | `TIMESTAMPTZ` | requis | — |
| `date_lecture` | Date de lecture | `TIMESTAMPTZ` | facultatif | — |
| `id` | Identifiant unique | `UUID` | clé primaire | — |

Contrôles PostgreSQL

```sql
CHECK (chemin::text ~ '^/[a-z]'::text)
CHECK (theme::text = ANY (ARRAY['demand_updates'::character varying, 'quote_updates'::character varying, 'project_updates'::character varying, 'account_updates'::character varying]::text[]))
```

### Sécurité et sessions

#### Double authentification (`mfa_utilisateurs`)

Réglage de la double authentification d’un compte.

| Colonne | Signification | Type SQL | Contraintes | Valeur par défaut |
|---|---|---|---|---|
| `id_utilisateur` | Compte concerné | `UUID` | clé primaire · référence → utilisateurs.id | — |
| `secret_chiffre` | Secret TOTP chiffré (AES-256-GCM) | `BYTEA` | facultatif | — |
| `date_activation` | Date d’activation | `TIMESTAMPTZ` | facultatif | — |
| `secret_en_attente_chiffre` | Secret chiffré en attente de confirmation | `BYTEA` | facultatif | — |
| `date_creation_secret_en_attente` | Date de création du secret en attente | `TIMESTAMPTZ` | facultatif | — |
| `dernier_pas_utilise` | Dernier code utilisé, pour refuser sa réutilisation | `BIGINT` | facultatif | — |
| `date_modification` | Date et heure de la dernière modification | `TIMESTAMPTZ` | requis | `now()` |
| `date_creation` | Date et heure de création | `TIMESTAMPTZ` | requis | `now()` |

Contrôles PostgreSQL

```sql
CHECK (date_activation IS NULL OR secret_chiffre IS NOT NULL)
```

#### Code de récupération (`codes_recuperation_mfa`)

Code de secours à usage unique.

| Colonne | Signification | Type SQL | Contraintes | Valeur par défaut |
|---|---|---|---|---|
| `id_utilisateur` | Compte concerné | `UUID` | requis · référence → utilisateurs.id | — |
| `empreinte_code` | Empreinte du code | `VARCHAR(64)` | requis · unique | — |
| `date_utilisation` | Date d’utilisation | `TIMESTAMPTZ` | facultatif | — |
| `id` | Identifiant unique | `UUID` | clé primaire | — |
| `date_creation` | Date et heure de création | `TIMESTAMPTZ` | requis | `now()` |

#### Défi MFA (`defis_mfa`)

Étape de vérification en cours lors d’une connexion.

| Colonne | Signification | Type SQL | Contraintes | Valeur par défaut |
|---|---|---|---|---|
| `id_utilisateur` | Compte concerné | `UUID` | requis · référence → utilisateurs.id | — |
| `empreinte_jeton` | Empreinte du jeton de l’étape | `VARCHAR(64)` | requis · unique | — |
| `finalite` | But : connexion ou première activation | `VARCHAR(10)` | requis | — |
| `date_expiration` | Date d’expiration | `TIMESTAMPTZ` | requis | — |
| `tentatives` | Nombre d’essais | `INTEGER` | requis | `0` |
| `date_consommation` | Date de réussite | `TIMESTAMPTZ` | facultatif | — |
| `adresse_ip` | Adresse IP | `INET` | facultatif | — |
| `agent_utilisateur` | Navigateur déclaré | `VARCHAR(512)` | facultatif | — |
| `id` | Identifiant unique | `UUID` | clé primaire | — |
| `date_creation` | Date et heure de création | `TIMESTAMPTZ` | requis | `now()` |

Contrôles PostgreSQL

```sql
CHECK (tentatives >= 0)
CHECK (finalite::text = ANY (ARRAY['login'::character varying, 'enroll'::character varying]::text[]))
```

#### Session (`sessions_utilisateurs`)

Connexion ouverte sur un appareil.

| Colonne | Signification | Type SQL | Contraintes | Valeur par défaut |
|---|---|---|---|---|
| `id_utilisateur` | Compte connecté | `UUID` | requis · référence → utilisateurs.id | — |
| `agent_utilisateur` | Navigateur déclaré | `VARCHAR(512)` | facultatif | — |
| `appareil` | Appareil reconnu | `VARCHAR(120)` | facultatif | — |
| `navigateur` | Nom du navigateur | `VARCHAR(120)` | facultatif | — |
| `adresse_ip` | Adresse IP | `INET` | facultatif | — |
| `date_derniere_activite` | Dernière activité | `TIMESTAMPTZ` | requis | — |
| `date_expiration` | Date d’expiration | `TIMESTAMPTZ` | requis | — |
| `date_revocation` | Date de fermeture | `TIMESTAMPTZ` | facultatif | — |
| `motif_revocation` | Motif de fermeture | `VARCHAR(40)` | facultatif | — |
| `id` | Identifiant unique | `UUID` | clé primaire | — |
| `date_creation` | Date et heure de création | `TIMESTAMPTZ` | requis | `now()` |

Contrôles PostgreSQL

```sql
CHECK (date_expiration > date_creation)
```

#### Jeton de renouvellement (`jetons_renouvellement`)

Jeton qui prolonge une session, changé à chaque usage.

| Colonne | Signification | Type SQL | Contraintes | Valeur par défaut |
|---|---|---|---|---|
| `id_session` | Session concernée | `UUID` | requis · référence → sessions_utilisateurs.id | — |
| `empreinte_jeton` | Empreinte SHA-256 du jeton | `VARCHAR(64)` | requis · unique | — |
| `date_utilisation` | Date d’utilisation ; un second usage ferme la session | `TIMESTAMPTZ` | facultatif | — |
| `id` | Identifiant unique | `UUID` | clé primaire | — |
| `date_creation` | Date et heure de création | `TIMESTAMPTZ` | requis | `now()` |

#### Identité externe (`identites_utilisateurs`)

Compte Google associé à un utilisateur.

| Colonne | Signification | Type SQL | Contraintes | Valeur par défaut |
|---|---|---|---|---|
| `id_utilisateur` | Compte concerné | `UUID` | requis · référence → utilisateurs.id | — |
| `fournisseur` | Fournisseur d’identité | `VARCHAR(20)` | requis | — |
| `sujet` | Identifiant stable chez le fournisseur | `VARCHAR(255)` | requis | — |
| `date_derniere_utilisation` | Dernière utilisation | `TIMESTAMPTZ` | facultatif | — |
| `id` | Identifiant unique | `UUID` | clé primaire | — |
| `date_creation` | Date et heure de création | `TIMESTAMPTZ` | requis | `now()` |

Index unique sur `fournisseur`, `sujet`.

Index unique sur `id_utilisateur`, `fournisseur`.

Contrôles PostgreSQL

```sql
CHECK (fournisseur::text = 'google'::text)
```

#### Ticket de connexion Google (`tickets_connexion_oauth`)

Ticket à usage unique remis au retour de Google.

| Colonne | Signification | Type SQL | Contraintes | Valeur par défaut |
|---|---|---|---|---|
| `id_utilisateur` | Compte concerné | `UUID` | requis · référence → utilisateurs.id | — |
| `empreinte_jeton` | Empreinte du ticket | `VARCHAR(64)` | requis · unique | — |
| `date_expiration` | Date d’expiration | `TIMESTAMPTZ` | requis | — |
| `date_utilisation` | Date d’utilisation | `TIMESTAMPTZ` | facultatif | — |
| `id` | Identifiant unique | `UUID` | clé primaire | — |
| `date_creation` | Date et heure de création | `TIMESTAMPTZ` | requis | `now()` |

#### Vérification d’adresse (`jetons_verification_courriel`)

Lien de vérification ou de changement d’adresse.

| Colonne | Signification | Type SQL | Contraintes | Valeur par défaut |
|---|---|---|---|---|
| `id_utilisateur` | Compte concerné | `UUID` | requis · référence → utilisateurs.id | — |
| `courriel` | Adresse à vérifier | `VARCHAR(254)` | requis | — |
| `finalite` | But : vérification ou changement | `VARCHAR(10)` | requis | — |
| `empreinte_jeton` | Empreinte du lien | `VARCHAR(64)` | requis · unique | — |
| `date_expiration` | Date d’expiration | `TIMESTAMPTZ` | requis | — |
| `date_utilisation` | Date d’utilisation | `TIMESTAMPTZ` | facultatif | — |
| `id` | Identifiant unique | `UUID` | clé primaire | — |
| `date_creation` | Date et heure de création | `TIMESTAMPTZ` | requis | `now()` |

Contrôles PostgreSQL

```sql
CHECK (finalite::text = ANY (ARRAY['verify'::character varying, 'change'::character varying]::text[]))
```

#### Réinitialisation du mot de passe (`jetons_reinitialisation_mot_de_passe`)

Lien de réinitialisation à usage unique.

| Colonne | Signification | Type SQL | Contraintes | Valeur par défaut |
|---|---|---|---|---|
| `id_utilisateur` | Compte concerné | `UUID` | requis · référence → utilisateurs.id | — |
| `empreinte_jeton` | Empreinte du lien | `VARCHAR(64)` | requis · unique | — |
| `date_expiration` | Date d’expiration | `TIMESTAMPTZ` | requis | — |
| `date_utilisation` | Date d’utilisation | `TIMESTAMPTZ` | facultatif | — |
| `adresse_ip_demande` | Adresse IP de la demande | `INET` | facultatif | — |
| `id` | Identifiant unique | `UUID` | clé primaire | — |
| `date_creation` | Date et heure de création | `TIMESTAMPTZ` | requis | `now()` |

#### Appareil connu (`appareils_connus`)

Appareil déjà utilisé, pour signaler les nouveaux.

| Colonne | Signification | Type SQL | Contraintes | Valeur par défaut |
|---|---|---|---|---|
| `id_utilisateur` | Compte concerné | `UUID` | requis · référence → utilisateurs.id | — |
| `empreinte` | Empreinte de l’appareil | `VARCHAR(64)` | requis | — |
| `date_derniere_presence` | Dernière utilisation | `TIMESTAMPTZ` | requis | — |
| `de_confiance` | Vrai si l’appareil est reconnu | `BOOLEAN` | requis | `true` |
| `id` | Identifiant unique | `UUID` | clé primaire | — |
| `date_creation` | Date et heure de création | `TIMESTAMPTZ` | requis | `now()` |

Index unique sur `id_utilisateur`, `empreinte`.

#### Tentative de connexion (`tentatives_connexion`)

Essai de connexion, réussi ou non.

| Colonne | Signification | Type SQL | Contraintes | Valeur par défaut |
|---|---|---|---|---|
| `courriel` | Adresse saisie | `VARCHAR(254)` | requis | — |
| `id_utilisateur` | Compte correspondant, s’il existe | `UUID` | facultatif · référence → utilisateurs.id | — |
| `adresse_ip` | Adresse IP | `INET` | facultatif | — |
| `agent_utilisateur` | Navigateur déclaré | `VARCHAR(512)` | facultatif | — |
| `succes` | Vrai si la connexion a réussi | `BOOLEAN` | requis | — |
| `motif` | Résultat ou motif d’échec | `VARCHAR(40)` | requis | — |
| `id` | Identifiant unique | `UUID` | clé primaire | — |
| `date_creation` | Date et heure de création | `TIMESTAMPTZ` | requis | `now()` |

#### Journal d’audit (`journaux_audit`)

Trace des actions sensibles.

| Colonne | Signification | Type SQL | Contraintes | Valeur par défaut |
|---|---|---|---|---|
| `id_acteur` | Auteur de l’action | `UUID` | facultatif · référence → utilisateurs.id | — |
| `action` | Code de l’action | `VARCHAR(60)` | requis | — |
| `type_cible` | Type d’objet concerné | `VARCHAR(40)` | facultatif | — |
| `id_cible` | Identifiant de l’objet | `UUID` | facultatif | — |
| `adresse_ip` | Adresse IP | `INET` | facultatif | — |
| `agent_utilisateur` | Navigateur déclaré | `VARCHAR(512)` | facultatif | — |
| `details` | Détails de l’action, sans aucun secret | `JSONB` | requis | `'{}'::jsonb` |
| `id` | Identifiant unique | `UUID` | clé primaire | — |
| `date_creation` | Date et heure de création | `TIMESTAMPTZ` | requis | `now()` |

#### Politique de sécurité (`politique_securite`)

Réglages de sécurité (une seule ligne).

| Colonne | Signification | Type SQL | Contraintes | Valeur par défaut |
|---|---|---|---|---|
| `id` | Identifiant unique | `INTEGER` | clé primaire | `nextval('politique_securite_id_seq'::regclass)` |
| `longueur_minimale_mot_de_passe` | Longueur minimale du mot de passe | `INTEGER` | requis | `12` |
| `seuil_blocage` | Nombre d’échecs avant blocage | `INTEGER` | requis | `5` |
| `duree_blocage_minutes` | Durée du blocage, en minutes | `INTEGER` | requis | `15` |
| `exiger_verification_courriel` | Vrai si l’adresse doit être vérifiée | `BOOLEAN` | requis | `true` |
| `notifier_nouvel_appareil` | Vrai pour prévenir d’un nouvel appareil | `BOOLEAN` | requis | `true` |
| `date_modification` | Date et heure de la dernière modification | `TIMESTAMPTZ` | requis | `now()` |
| `date_creation` | Date et heure de création | `TIMESTAMPTZ` | requis | `now()` |

Contrôles PostgreSQL

```sql
CHECK (duree_blocage_minutes >= 1 AND duree_blocage_minutes <= 1440)
CHECK (seuil_blocage >= 3 AND seuil_blocage <= 20)
CHECK (longueur_minimale_mot_de_passe >= 10 AND longueur_minimale_mot_de_passe <= 64)
CHECK (id = 1)
```

#### Limitation de débit (`evenements_limitation_debit`)

Appels comptés pour limiter les abus.

| Colonne | Signification | Type SQL | Contraintes | Valeur par défaut |
|---|---|---|---|---|
| `cle` | Clé comptée (action et origine) | `VARCHAR(300)` | requis | — |
| `id` | Identifiant unique | `UUID` | clé primaire | — |
| `date_creation` | Date et heure de création | `TIMESTAMPTZ` | requis | `now()` |

## 3. Dictionnaire des données

Le diagramme présente les principales relations du dossier de construction. Les fiches qui suivent détaillent toutes les références, y compris les liens facultatifs.

```mermaid
erDiagram
    utilisateurs ||--o{ demandes_construction : dépose
    demandes_construction ||--o| etudes_techniques : "donne lieu à"
    demandes_construction ||--o{ devis : reçoit
    devis ||--o{ lignes_devis : contient
    devis ||--o| projets : "sert de base à"
    projets ||--o{ etapes_projet : regroupe
    projets ||--o{ taches : comprend
    projets ||--o{ scenarios_planification : compare
    projets ||--o{ estimations_projet : conserve
    projets ||--o{ evenements_reception : archive
    taches ||--o{ mises_a_jour_avancement : "fait l’objet de"
    taches ||--o{ affectations_main_oeuvre : mobilise
```

### Simulation et prédiction

#### Simulation (`simulations`)

Simulation enregistrée par un utilisateur connecté.

| Colonne | Signification | Type SQL | Contraintes | Valeur par défaut |
|---|---|---|---|---|
| `id_utilisateur` | Auteur de la simulation | `UUID` | requis · référence → utilisateurs.id | — |
| `libelle` | Nom donné à la simulation | `VARCHAR(120)` | facultatif | — |
| `id` | Identifiant unique | `UUID` | clé primaire | — |
| `date_creation` | Date et heure de création | `TIMESTAMPTZ` | requis | `now()` |
| `surface` | Surface habitable totale, en m² | `NUMERIC(8,2)` | requis | — |
| `niveaux` | Nombre de niveaux | `INTEGER` | requis | — |
| `pieces` | Nombre de pièces | `INTEGER` | requis | — |
| `type_construction` | Type de construction | `VARCHAR(24)` | requis | — |
| `type_toiture` | Type de toiture | `VARCHAR(12)` | requis | — |
| `niveau_finition` | Niveau de finition | `VARCHAR(16)` | requis | — |
| `region` | Région de Madagascar | `VARCHAR(60)` | facultatif | — |
| `modele_maison` | Modèle de maison choisi | `VARCHAR(24)` | facultatif | — |

Contrôles PostgreSQL

```sql
CHECK (niveau_finition::text = ANY (ARRAY['economique'::character varying, 'standard'::character varying, 'haut_standing'::character varying]::text[]))
CHECK (niveaux >= 1 AND niveaux <= 5)
CHECK (type_toiture::text = ANY (ARRAY['tole'::character varying, 'tuiles'::character varying, 'dalle'::character varying]::text[]))
CHECK (pieces >= 1 AND pieces <= 40)
CHECK (surface >= 9::numeric AND surface <= 2000::numeric)
CHECK (type_construction::text = ANY (ARRAY['maconnerie_briques'::character varying, 'beton_arme'::character varying, 'bois'::character varying, 'mixte'::character varying]::text[]))
```

#### Prédiction (`predictions`)

Estimation d’une simulation ou proposition de planning.

| Colonne | Signification | Type SQL | Contraintes | Valeur par défaut |
|---|---|---|---|---|
| `type` | Nature de la prédiction | `VARCHAR(12)` | requis | — |
| `id_simulation` | Simulation concernée | `UUID` | facultatif · référence → simulations.id | — |
| `id_projet` | Projet concerné | `UUID` | facultatif · référence → projets.id | — |
| `methode` | Méthode utilisée : règles ou modèle appris | `VARCHAR(10)` | requis | — |
| `version_modele` | Version du modèle utilisé | `INTEGER` | facultatif | — |
| `cout` | Coût estimé, en ariary | `NUMERIC(15,2)` | requis | — |
| `duree_mois` | Durée estimée, en mois | `NUMERIC(5,2)` | requis | — |
| `ressources` | Effectif, matériaux, étapes et tâches estimés | `JSONB` | requis | — |
| `statut` | État de la revue | `VARCHAR(12)` | requis | — |
| `id_examinateur` | Ingénieur qui a examiné la proposition | `UUID` | facultatif · référence → utilisateurs.id | — |
| `date_examen` | Date de la revue | `TIMESTAMPTZ` | facultatif | — |
| `note_examen` | Commentaire de la revue | `TEXT` | facultatif | — |
| `id` | Identifiant unique | `UUID` | clé primaire | — |
| `date_modification` | Date et heure de la dernière modification | `TIMESTAMPTZ` | requis | `now()` |
| `date_creation` | Date et heure de création | `TIMESTAMPTZ` | requis | `now()` |

Contrôles PostgreSQL

```sql
CHECK (type::text = ANY (ARRAY['simulation'::character varying, 'planning'::character varying]::text[]))
CHECK (methode::text = ANY (ARRAY['regles'::character varying, 'modele'::character varying]::text[]))
CHECK ((type::text = 'planning'::text) = (id_projet IS NOT NULL))
CHECK ((type::text = 'simulation'::text) = (id_simulation IS NOT NULL))
CHECK (statut::text = ANY (ARRAY['proposee'::character varying, 'validee'::character varying, 'rejetee'::character varying, 'informative'::character varying]::text[]))
```

#### Modèle de prédiction (`modeles_prediction`)

Version entraînée du modèle.

| Colonne | Signification | Type SQL | Contraintes | Valeur par défaut |
|---|---|---|---|---|
| `version` | Numéro de version | `INTEGER` | requis · unique | — |
| `algorithme` | Algorithme d’apprentissage utilisé | `VARCHAR(40)` | requis | — |
| `nombre_echantillons` | Nombre de chantiers utilisés | `INTEGER` | requis | — |
| `parametres` | Variables, moyennes, écarts-types et coefficients | `JSONB` | requis | — |
| `metriques` | Mesures d’erreur, comparées au calcul par règles | `JSONB` | requis | — |
| `actif` | Vrai pour le modèle utilisé | `BOOLEAN` | requis | `false` |
| `id_auteur_entrainement` | Administrateur qui a lancé l’entraînement | `UUID` | facultatif · référence → utilisateurs.id | — |
| `id` | Identifiant unique | `UUID` | clé primaire | — |
| `date_creation` | Date et heure de création | `TIMESTAMPTZ` | requis | `now()` |

#### Chantier de référence (`projets_reference`)

Chantier terminé qui sert à l’apprentissage.

| Colonne | Signification | Type SQL | Contraintes | Valeur par défaut |
|---|---|---|---|---|
| `cout` | Coût réel, en ariary | `NUMERIC(15,2)` | requis | — |
| `duree_mois` | Durée réelle, en mois | `NUMERIC(5,2)` | requis | — |
| `annee` | Année du chantier | `INTEGER` | requis | — |
| `source` | Origine de la donnée | `VARCHAR(10)` | requis | — |
| `note` | Remarque | `VARCHAR(255)` | facultatif | — |
| `id_projet` | Projet IOLTY d’origine | `UUID` | facultatif · référence → projets.id · unique | — |
| `id_createur` | Auteur de la saisie | `UUID` | facultatif · référence → utilisateurs.id | — |
| `id` | Identifiant unique | `UUID` | clé primaire | — |
| `date_creation` | Date et heure de création | `TIMESTAMPTZ` | requis | `now()` |
| `surface` | Surface habitable totale, en m² | `NUMERIC(8,2)` | requis | — |
| `niveaux` | Nombre de niveaux | `INTEGER` | requis | — |
| `pieces` | Nombre de pièces | `INTEGER` | requis | — |
| `type_construction` | Type de construction | `VARCHAR(24)` | requis | — |
| `type_toiture` | Type de toiture | `VARCHAR(12)` | requis | — |
| `niveau_finition` | Niveau de finition | `VARCHAR(16)` | requis | — |
| `region` | Région de Madagascar | `VARCHAR(60)` | facultatif | — |

Contrôles PostgreSQL

```sql
CHECK (cout > 0::numeric)
CHECK (duree_mois > 0::numeric AND duree_mois <= 60::numeric)
CHECK (niveau_finition::text = ANY (ARRAY['economique'::character varying, 'standard'::character varying, 'haut_standing'::character varying]::text[]))
CHECK (niveaux >= 1 AND niveaux <= 5)
CHECK (type_toiture::text = ANY (ARRAY['tole'::character varying, 'tuiles'::character varying, 'dalle'::character varying]::text[]))
CHECK (pieces >= 1 AND pieces <= 40)
CHECK (source::text = ANY (ARRAY['saisie'::character varying, 'import'::character varying, 'projet'::character varying]::text[]))
CHECK (surface >= 9::numeric AND surface <= 2000::numeric)
CHECK (type_construction::text = ANY (ARRAY['maconnerie_briques'::character varying, 'beton_arme'::character varying, 'bois'::character varying, 'mixte'::character varying]::text[]))
CHECK (annee >= 2000 AND annee <= 2100)
```

#### Référence de coût (`references_couts`)

Valeur du référentiel utilisé par le calcul par règles.

| Colonne | Signification | Type SQL | Contraintes | Valeur par défaut |
|---|---|---|---|---|
| `code` | Code de la référence | `VARCHAR(60)` | clé primaire | — |
| `categorie` | Catégorie | `VARCHAR(40)` | requis | — |
| `libelle` | Libellé | `VARCHAR(160)` | requis | — |
| `unite` | Unité | `VARCHAR(30)` | requis | — |
| `valeur` | Valeur | `NUMERIC(14,4)` | requis | — |
| `position` | Ordre d’affichage | `INTEGER` | requis | `0` |
| `date_modification` | Date et heure de la dernière modification | `TIMESTAMPTZ` | facultatif | — |
| `id_auteur_modification` | Auteur de la dernière modification | `UUID` | facultatif · référence → utilisateurs.id | — |

Contrôles PostgreSQL

```sql
CHECK (valeur >= 0::numeric)
```

### Demandes et études

#### Demande de construction (`demandes_construction`)

Demande déposée par un client.

| Colonne | Signification | Type SQL | Contraintes | Valeur par défaut |
|---|---|---|---|---|
| `numero` | Numéro, affiché sous la forme DEM-00001 | `INTEGER` | requis · unique · généré | — |
| `id_client` | Client demandeur | `UUID` | requis · référence → utilisateurs.id | — |
| `id_simulation` | Simulation d’origine | `UUID` | facultatif · référence → simulations.id | — |
| `titre` | Titre de la demande | `VARCHAR(120)` | requis | — |
| `description` | Description du besoin | `TEXT` | requis | — |
| `adresse` | Adresse du terrain | `VARCHAR(255)` | requis | — |
| `ville` | Ville du terrain | `VARCHAR(100)` | requis | — |
| `superficie_terrain` | Surface du terrain, en m² | `NUMERIC(12,2)` | facultatif | — |
| `budget` | Budget du client, en ariary | `NUMERIC(15,2)` | facultatif | — |
| `debut_souhaite` | Date de début souhaitée | `DATE` | facultatif | — |
| `statut` | État de la demande | `VARCHAR(16)` | requis | `'soumise'::character varying` |
| `id_ingenieur` | Ingénieur responsable | `UUID` | facultatif · référence → utilisateurs.id | — |
| `date_affectation` | Date d’affectation | `TIMESTAMPTZ` | facultatif | — |
| `motif_annulation` | Motif d’annulation | `VARCHAR(500)` | facultatif | — |
| `id` | Identifiant unique | `UUID` | clé primaire | — |
| `date_modification` | Date et heure de la dernière modification | `TIMESTAMPTZ` | requis | `now()` |
| `date_creation` | Date et heure de création | `TIMESTAMPTZ` | requis | `now()` |
| `surface` | Surface habitable totale, en m² | `NUMERIC(8,2)` | requis | — |
| `niveaux` | Nombre de niveaux | `INTEGER` | requis | — |
| `pieces` | Nombre de pièces | `INTEGER` | requis | — |
| `type_construction` | Type de construction | `VARCHAR(24)` | requis | — |
| `type_toiture` | Type de toiture | `VARCHAR(12)` | requis | — |
| `niveau_finition` | Niveau de finition | `VARCHAR(16)` | requis | — |
| `region` | Région de Madagascar | `VARCHAR(60)` | facultatif | — |
| `date_visite_prevue` | Date et heure prévues de la visite technique | `TIMESTAMPTZ` | facultatif | — |
| `date_visite_effectuee` | Date effective de la visite | `TIMESTAMPTZ` | facultatif | — |
| `mode_mise_en_relation` | Mode de sélection de l’ingénieur | `VARCHAR(16)` | requis | `'direct'::character varying` |
| `statut_publication` | État de publication de la demande | `VARCHAR(16)` | requis | `'private'::character varying` |
| `modele_maison` | Modèle de maison choisi | `VARCHAR(24)` | facultatif | — |

Contrôles PostgreSQL

```sql
CHECK (budget IS NULL OR budget > 0::numeric)
CHECK ((statut::text = ANY (ARRAY['soumise'::character varying, 'annulee'::character varying]::text[])) OR id_ingenieur IS NOT NULL)
CHECK (niveau_finition::text = ANY (ARRAY['economique'::character varying, 'standard'::character varying, 'haut_standing'::character varying]::text[]))
CHECK (superficie_terrain IS NULL OR superficie_terrain >= 20::numeric AND superficie_terrain <= 1000000::numeric)
CHECK (niveaux >= 1 AND niveaux <= 5)
CHECK (mode_mise_en_relation::text = ANY (ARRAY['direct'::character varying, 'open'::character varying, 'assisted'::character varying]::text[]))
CHECK (statut_publication::text = ANY (ARRAY['private'::character varying, 'review'::character varying, 'published'::character varying, 'paused'::character varying, 'closed'::character varying, 'rejected'::character varying]::text[]))
CHECK (type_toiture::text = ANY (ARRAY['tole'::character varying, 'tuiles'::character varying, 'dalle'::character varying]::text[]))
CHECK (pieces >= 1 AND pieces <= 40)
CHECK (statut::text = ANY (ARRAY['soumise'::character varying, 'affectee'::character varying, 'etude'::character varying, 'faisable'::character varying, 'non_faisable'::character varying, 'devis'::character varying, 'acceptee'::character varying, 'annulee'::character varying]::text[]))
CHECK (statut::text <> 'soumise'::text OR id_ingenieur IS NULL)
CHECK (surface >= 9::numeric AND surface <= 2000::numeric)
CHECK (type_construction::text = ANY (ARRAY['maconnerie_briques'::character varying, 'beton_arme'::character varying, 'bois'::character varying, 'mixte'::character varying]::text[]))
```

#### Événement de demande (`evenements_demandes`)

Historique des changements d’état d’une demande.

| Colonne | Signification | Type SQL | Contraintes | Valeur par défaut |
|---|---|---|---|---|
| `id_demande` | Demande concernée | `UUID` | requis · référence → demandes_construction.id | — |
| `id_acteur` | Auteur du changement | `UUID` | facultatif · référence → utilisateurs.id | — |
| `statut_initial` | Ancien état | `VARCHAR(16)` | facultatif | — |
| `statut_final` | Nouvel état | `VARCHAR(16)` | requis | — |
| `note` | Commentaire | `VARCHAR(500)` | facultatif | — |
| `id` | Identifiant unique | `UUID` | clé primaire | — |
| `date_creation` | Date et heure de création | `TIMESTAMPTZ` | requis | `now()` |

#### Étude technique (`etudes_techniques`)

Résultat de la visite et de l’étude de faisabilité.

| Colonne | Signification | Type SQL | Contraintes | Valeur par défaut |
|---|---|---|---|---|
| `id_demande` | Demande étudiée | `UUID` | requis · référence → demandes_construction.id · unique | — |
| `id_ingenieur` | Ingénieur auteur | `UUID` | requis · référence → utilisateurs.id | — |
| `date_visite` | Date réelle de la visite | `DATE` | facultatif | — |
| `type_sol` | Nature du sol | `VARCHAR(120)` | facultatif | — |
| `acces_chantier` | Accès au terrain | `VARCHAR(255)` | facultatif | — |
| `observations` | Observations | `TEXT` | facultatif | — |
| `contraintes` | Contraintes relevées | `TEXT` | facultatif | — |
| `recommandations` | Recommandations | `TEXT` | facultatif | — |
| `realisable` | Vrai si la construction est faisable | `BOOLEAN` | facultatif | — |
| `statut` | État de l’étude | `VARCHAR(10)` | requis | `'brouillon'::character varying` |
| `date_validation` | Date de validation | `TIMESTAMPTZ` | facultatif | — |
| `id` | Identifiant unique | `UUID` | clé primaire | — |
| `date_modification` | Date et heure de la dernière modification | `TIMESTAMPTZ` | requis | `now()` |
| `date_creation` | Date et heure de création | `TIMESTAMPTZ` | requis | `now()` |

Contrôles PostgreSQL

```sql
CHECK (statut::text = ANY (ARRAY['brouillon'::character varying, 'validee'::character varying]::text[]))
CHECK (statut::text = 'brouillon'::text OR realisable IS NOT NULL AND date_validation IS NOT NULL)
```

### Mise en relation

#### Paramètres de mise en relation (`parametres_mise_en_relation`)

Durée des invitations et pondération des critères de sélection.

| Colonne | Signification | Type SQL | Contraintes | Valeur par défaut |
|---|---|---|---|---|
| `id` | Identifiant unique | `INTEGER` | clé primaire | `nextval('parametres_mise_en_relation_id_seq'::regclass)` |
| `duree_invitation_heures` | Validité de l’invitation en heures | `INTEGER` | requis | `72` |
| `publication_automatique` | Publication automatique activée | `BOOLEAN` | requis | `true` |
| `proximite` | Poids de la proximité géographique | `DOUBLE PRECISION` | requis | `'0.25'::double precision` |
| `experience` | Poids de l’expérience | `DOUBLE PRECISION` | requis | `'0.2'::double precision` |
| `disponibilite` | Poids de la disponibilité | `DOUBLE PRECISION` | requis | `'0.2'::double precision` |
| `compatibilite` | Poids de la compatibilité | `DOUBLE PRECISION` | requis | `'0.15'::double precision` |
| `evaluations` | Poids des évaluations | `DOUBLE PRECISION` | requis | `'0.1'::double precision` |
| `charge_travail` | Poids de la charge de travail | `DOUBLE PRECISION` | requis | `'0.1'::double precision` |

Contrôles PostgreSQL

```sql
CHECK (duree_invitation_heures >= 1 AND duree_invitation_heures <= 720)
CHECK (id = 1)
CHECK (proximite >= 0::double precision AND proximite <= 1::double precision AND experience >= 0::double precision AND experience <= 1::double precision AND disponibilite >= 0::double precision AND disponibilite <= 1::double precision AND compatibilite >= 0::double precision AND compatibilite <= 1::double precision AND evaluations >= 0::double precision AND evaluations <= 1::double precision AND charge_travail >= 0::double precision AND charge_travail <= 1::double precision AND abs(proximite + experience + disponibilite + compatibilite + evaluations + charge_travail - 1::double precision) < 0.000001::double precision)
```

#### Candidature (`candidatures_demandes`)

Réponse d’un ingénieur à une demande publiée.

| Colonne | Signification | Type SQL | Contraintes | Valeur par défaut |
|---|---|---|---|---|
| `id` | Identifiant unique | `UUID` | clé primaire | — |
| `date_creation` | Date et heure de création | `TIMESTAMPTZ` | requis | `now()` |
| `date_modification` | Dernière modification | `TIMESTAMPTZ` | requis | `now()` |
| `id_demande` | Demande concernée | `UUID` | requis · référence → demandes_construction.id | — |
| `id_ingenieur` | Ingénieur concerné | `UUID` | requis · référence → utilisateurs.id | — |
| `statut` | État de la décision | `VARCHAR(16)` | requis | `'pending'::character varying` |
| `message` | Message du candidat | `VARCHAR(2000)` | requis | — |

Combinaison unique de `id_demande`, `id_ingenieur`.

Contrôles PostgreSQL

```sql
CHECK (statut::text = ANY (ARRAY['pending'::character varying, 'withdrawn'::character varying, 'selected'::character varying, 'confirmed'::character varying, 'rejected'::character varying]::text[]))
```

#### Affectation (`affectations_demandes`)

Proposition de prise en charge et décision de l’ingénieur.

| Colonne | Signification | Type SQL | Contraintes | Valeur par défaut |
|---|---|---|---|---|
| `id` | Identifiant unique | `UUID` | clé primaire | — |
| `date_creation` | Date et heure de création | `TIMESTAMPTZ` | requis | `now()` |
| `date_modification` | Dernière modification | `TIMESTAMPTZ` | requis | `now()` |
| `id_demande` | Demande concernée | `UUID` | requis · référence → demandes_construction.id | — |
| `id_ingenieur` | Ingénieur concerné | `UUID` | requis · référence → utilisateurs.id | — |
| `statut` | État de la décision | `VARCHAR(16)` | requis | `'pending'::character varying` |
| `propose_par` | Auteur de la proposition | `UUID` | facultatif · référence → utilisateurs.id | — |
| `date_expiration` | Échéance de la proposition | `TIMESTAMPTZ` | facultatif | — |
| `date_decision` | Date de la décision | `TIMESTAMPTZ` | facultatif | — |

Index unique sur `id_demande` lorsque `((statut)::text = ANY ((ARRAY['pending'::character varying, 'accepted'::character varying, 'legacy'::character varying])::text[]))`.

Contrôles PostgreSQL

```sql
CHECK (statut::text = ANY (ARRAY['pending'::character varying, 'accepted'::character varying, 'declined'::character varying, 'expired'::character varying, 'cancelled'::character varying, 'legacy'::character varying]::text[]))
```

#### Message (`messages_mise_en_relation`)

Échange avec un ingénieur au sujet d’une demande.

| Colonne | Signification | Type SQL | Contraintes | Valeur par défaut |
|---|---|---|---|---|
| `id` | Identifiant unique | `UUID` | clé primaire | — |
| `date_creation` | Date et heure de création | `TIMESTAMPTZ` | requis | `now()` |
| `id_demande` | Demande concernée | `UUID` | requis · référence → demandes_construction.id | — |
| `id_ingenieur` | Ingénieur concerné | `UUID` | requis · référence → utilisateurs.id | — |
| `id_auteur` | Auteur de l’enregistrement | `UUID` | requis · référence → utilisateurs.id | — |
| `corps` | Texte du message | `VARCHAR(2000)` | requis | — |

#### Favori (`opportunites_favorites`)

Demande conservée par un ingénieur.

| Colonne | Signification | Type SQL | Contraintes | Valeur par défaut |
|---|---|---|---|---|
| `id_demande` | Demande concernée | `UUID` | clé primaire · référence → demandes_construction.id | — |
| `id_ingenieur` | Ingénieur concerné | `UUID` | clé primaire · référence → utilisateurs.id | — |
| `date_creation` | Date et heure de création | `TIMESTAMPTZ` | requis | `now()` |

#### Signalement (`signalements_opportunites`)

Motif du signalement et date de résolution.

| Colonne | Signification | Type SQL | Contraintes | Valeur par défaut |
|---|---|---|---|---|
| `id` | Identifiant unique | `UUID` | clé primaire | — |
| `date_creation` | Date et heure de création | `TIMESTAMPTZ` | requis | `now()` |
| `id_demande` | Demande concernée | `UUID` | requis · référence → demandes_construction.id | — |
| `id_auteur_signalement` | Auteur du signalement | `UUID` | requis · référence → utilisateurs.id | — |
| `motif` | Justification | `VARCHAR(2000)` | requis | — |
| `date_resolution` | Date de traitement du signalement | `TIMESTAMPTZ` | facultatif | — |

Combinaison unique de `id_demande`, `id_auteur_signalement`.

#### Scénario d’affectation (`scenarios_affectation`)

Candidats et recommandations pour un ensemble de demandes.

| Colonne | Signification | Type SQL | Contraintes | Valeur par défaut |
|---|---|---|---|---|
| `id` | Identifiant unique | `UUID` | clé primaire | — |
| `id_auteur` | Auteur de l’enregistrement | `UUID` | facultatif · référence → utilisateurs.id | — |
| `id_applicateur` | Utilisateur ayant appliqué la proposition | `UUID` | facultatif · référence → utilisateurs.id | — |
| `date_creation` | Date et heure de création | `TIMESTAMPTZ` | requis | `now()` |
| `date_application` | Date d’application de la proposition | `TIMESTAMPTZ` | facultatif | — |
| `instantane` | État des données au moment du calcul | `JSONB` | requis | — |
| `resultat` | Résultat du calcul | `JSONB` | requis | — |

### Devis et avenants

#### Prestation (`services`)

Catalogue des prestations.

| Colonne | Signification | Type SQL | Contraintes | Valeur par défaut |
|---|---|---|---|---|
| `designation` | Désignation | `VARCHAR(160)` | requis · unique | — |
| `categorie` | Catégorie | `VARCHAR(60)` | requis | — |
| `unite` | Unité | `VARCHAR(20)` | requis | — |
| `prix_unitaire` | Prix unitaire indicatif, en ariary | `NUMERIC(14,2)` | requis | — |
| `actif` | Faux si la prestation est archivée | `BOOLEAN` | requis | `true` |
| `id` | Identifiant unique | `UUID` | clé primaire | — |
| `date_modification` | Date et heure de la dernière modification | `TIMESTAMPTZ` | requis | `now()` |
| `date_creation` | Date et heure de création | `TIMESTAMPTZ` | requis | `now()` |

Contrôles PostgreSQL

```sql
CHECK (prix_unitaire >= 0::numeric)
```

#### Devis (`devis`)

Version d’un devis établie pour une demande.

| Colonne | Signification | Type SQL | Contraintes | Valeur par défaut |
|---|---|---|---|---|
| `id_demande` | Demande concernée | `UUID` | requis · référence → demandes_construction.id | — |
| `version` | Numéro de version | `INTEGER` | requis | — |
| `id_ingenieur` | Ingénieur auteur | `UUID` | requis · référence → utilisateurs.id | — |
| `statut` | État du devis | `VARCHAR(20)` | requis | `'brouillon'::character varying` |
| `valide_jusqu_au` | Date limite de validité | `DATE` | facultatif | — |
| `total` | Montant total, en ariary | `NUMERIC(15,2)` | requis | `'0'::numeric` |
| `notes` | Remarques de l’ingénieur | `TEXT` | facultatif | — |
| `commentaire_client` | Commentaire du client | `VARCHAR(1000)` | facultatif | — |
| `date_envoi` | Date d’envoi | `TIMESTAMPTZ` | facultatif | — |
| `date_reponse` | Date de réponse | `TIMESTAMPTZ` | facultatif | — |
| `id` | Identifiant unique | `UUID` | clé primaire | — |
| `date_modification` | Date et heure de la dernière modification | `TIMESTAMPTZ` | requis | `now()` |
| `date_creation` | Date et heure de création | `TIMESTAMPTZ` | requis | `now()` |
| `taux_taxe` | Taux de taxe en pourcentage | `NUMERIC(5,2)` | facultatif | — |
| `type_remise` | Remise en montant ou en pourcentage | `VARCHAR(7)` | requis | `'percent'::character varying` |
| `valeur_remise` | Valeur de la remise selon son type | `NUMERIC(15,2)` | requis | `'0'::numeric` |
| `type_acompte` | Mode de calcul de l’acompte | `VARCHAR(7)` | requis | `'percent'::character varying` |
| `valeur_acompte` | Montant ou pourcentage de l’acompte | `NUMERIC(15,2)` | requis | `'0'::numeric` |
| `donnees_financieres` | Détail du calcul financier | `JSONB` | facultatif | — |
| `details` | Informations complémentaires | `JSONB` | facultatif | — |
| `debut_propose` | Date de début proposée | `DATE` | facultatif | — |
| `fin_proposee` | Date de fin proposée | `DATE` | facultatif | — |
| `lots` | Regroupement des prestations | `JSONB` | requis | `'[]'::jsonb` |
| `conditions` | Conditions du devis | `JSONB` | requis | `'{}'::jsonb` |
| `etat_examen` | État de la vérification du devis | `VARCHAR(20)` | requis | `'brouillon'::character varying` |

Combinaison unique de `id_demande`, `version`.

Index unique sur `id_demande` lorsque `((statut)::text = 'accepte'::text)`.

Contrôles PostgreSQL

```sql
CHECK ((type_remise::text = ANY (ARRAY['percent'::character varying, 'amount'::character varying]::text[])) AND (type_acompte::text = ANY (ARRAY['percent'::character varying, 'amount'::character varying]::text[])) AND valeur_remise >= 0::numeric AND valeur_acompte >= 0::numeric)
CHECK (statut::text = 'brouillon'::text OR date_envoi IS NOT NULL)
CHECK (statut::text = ANY (ARRAY['brouillon'::character varying, 'envoye'::character varying, 'accepte'::character varying, 'refuse'::character varying, 'revision_demandee'::character varying, 'remplace'::character varying, 'retire'::character varying]::text[]))
CHECK (taux_taxe >= 0::numeric AND taux_taxe <= 100::numeric)
CHECK (total >= 0::numeric)
CHECK (version >= 1)
```

#### Ligne de devis (`lignes_devis`)

Prestation chiffrée d’un devis.

| Colonne | Signification | Type SQL | Contraintes | Valeur par défaut |
|---|---|---|---|---|
| `id_devis` | Devis concerné | `UUID` | requis · référence → devis.id | — |
| `id_service` | Prestation du catalogue ; vide pour une ligne libre | `UUID` | facultatif · référence → services.id | — |
| `position` | Ordre de la ligne | `INTEGER` | requis | — |
| `designation` | Désignation | `VARCHAR(160)` | requis | — |
| `unite` | Unité | `VARCHAR(20)` | requis | — |
| `quantite` | Quantité | `NUMERIC(12,3)` | requis | — |
| `prix_unitaire` | Prix unitaire, en ariary | `NUMERIC(14,2)` | requis | — |
| `montant` | Montant après remise en ariary | `NUMERIC(15,2)` | requis | — |
| `id` | Identifiant unique | `UUID` | clé primaire | — |
| `lot` | Lot de rattachement | `VARCHAR(60)` | facultatif | — |
| `description` | Description détaillée | `VARCHAR(1000)` | requis | `''::character varying` |
| `type_remise` | Remise en montant ou en pourcentage | `VARCHAR(7)` | requis | `'percent'::character varying` |
| `valeur_remise` | Valeur de la remise selon son type | `NUMERIC(15,2)` | requis | `'0'::numeric` |
| `id_prediction` | Prévision à l’origine de la ligne | `UUID` | facultatif · référence → predictions_devis.id | — |
| `code_prediction` | Code du poste estimé | `VARCHAR(80)` | facultatif | — |

Contrôles PostgreSQL

```sql
CHECK (valeur_remise >= 0::numeric AND montant >= 0::numeric AND (type_remise::text = 'percent'::text AND valeur_remise <= 100::numeric AND montant = round(quantite * prix_unitaire * (1::numeric - valeur_remise / 100::numeric), 2) OR type_remise::text = 'amount'::text AND valeur_remise <= (quantite * prix_unitaire) AND montant = round(quantite * prix_unitaire - valeur_remise, 2)))
CHECK (prix_unitaire >= 0::numeric)
CHECK (quantite > 0::numeric)
```

#### Paramètres du devis (`parametres_devis`)

Taux de taxe proposé par défaut.

| Colonne | Signification | Type SQL | Contraintes | Valeur par défaut |
|---|---|---|---|---|
| `id` | Identifiant unique | `INTEGER` | clé primaire | `nextval('parametres_devis_id_seq'::regclass)` |
| `taux_taxe_par_defaut` | Taux de taxe initial en pourcentage | `NUMERIC(5,2)` | facultatif | — |

Contrôles PostgreSQL

```sql
CHECK (id = 1)
CHECK (taux_taxe_par_defaut >= 0::numeric AND taux_taxe_par_defaut <= 100::numeric)
```

#### Prévision de devis (`predictions_devis`)

Calcul réalisé à partir d’une étude technique.

| Colonne | Signification | Type SQL | Contraintes | Valeur par défaut |
|---|---|---|---|---|
| `id` | Identifiant unique | `UUID` | clé primaire | — |
| `id_etude` | Étude technique utilisée | `UUID` | requis · référence → etudes_techniques.id | — |
| `id_ingenieur` | Ingénieur concerné | `UUID` | requis · référence → utilisateurs.id | — |
| `parametres` | Entrées du calcul | `JSONB` | requis | — |
| `resultat` | Résultat du calcul | `JSONB` | requis | — |
| `date_creation` | Date et heure de création | `TIMESTAMPTZ` | requis | `now()` |

#### Avenant (`avenants_devis`)

Modification proposée du montant ou du délai du devis.

| Colonne | Signification | Type SQL | Contraintes | Valeur par défaut |
|---|---|---|---|---|
| `id` | Identifiant unique | `UUID` | clé primaire | — |
| `id_devis` | Devis concerné | `UUID` | requis · référence → devis.id | — |
| `id_ingenieur` | Ingénieur concerné | `UUID` | requis · référence → utilisateurs.id | — |
| `description` | Description détaillée | `VARCHAR(2000)` | requis | — |
| `montant_ht` | Montant hors taxes en ariary | `NUMERIC(15,2)` | requis | — |
| `fin_proposee` | Date de fin proposée | `DATE` | facultatif | — |
| `statut` | État de la décision | `VARCHAR(10)` | requis | — |
| `date_reponse` | Date de réponse du client | `TIMESTAMPTZ` | facultatif | — |
| `date_creation` | Date et heure de création | `TIMESTAMPTZ` | requis | `now()` |

Index unique sur `id_devis` lorsque `((statut)::text = 'envoye'::text)`.

Contrôles PostgreSQL

```sql
CHECK (statut::text = ANY (ARRAY['envoye'::character varying, 'accepte'::character varying, 'refuse'::character varying]::text[]))
```

### Projets et suivi

#### Projet (`projets`)

Chantier créé par l’acceptation d’un devis.

| Colonne | Signification | Type SQL | Contraintes | Valeur par défaut |
|---|---|---|---|---|
| `numero` | Numéro, affiché sous la forme PRJ-00001 | `INTEGER` | requis · unique · généré | — |
| `id_demande` | Demande d’origine | `UUID` | requis · référence → demandes_construction.id · unique | — |
| `id_devis` | Devis accepté | `UUID` | requis · référence → devis.id · unique | — |
| `id_client` | Client | `UUID` | requis · référence → utilisateurs.id | — |
| `id_ingenieur` | Ingénieur responsable | `UUID` | requis · référence → utilisateurs.id | — |
| `nom` | Nom du projet | `VARCHAR(120)` | requis | — |
| `budget` | Budget, en ariary | `NUMERIC(15,2)` | requis | — |
| `statut` | État du projet | `VARCHAR(12)` | requis | `'planifie'::character varying` |
| `avancement` | Avancement global, en % | `NUMERIC(5,2)` | requis | `'0'::numeric` |
| `date_debut` | Date de début prévue | `DATE` | facultatif | — |
| `date_fin_prevue` | Date de fin prévue | `DATE` | facultatif | — |
| `date_fin_reelle` | Date de fin réelle | `DATE` | facultatif | — |
| `date_validation_reception` | Date de réception par le client | `TIMESTAMPTZ` | facultatif | — |
| `note_reception` | Remarque de réception | `VARCHAR(1000)` | facultatif | — |
| `date_cloture` | Date de clôture | `TIMESTAMPTZ` | facultatif | — |
| `id` | Identifiant unique | `UUID` | clé primaire | — |
| `date_modification` | Date et heure de la dernière modification | `TIMESTAMPTZ` | requis | `now()` |
| `date_creation` | Date et heure de création | `TIMESTAMPTZ` | requis | `now()` |
| `date_debut_reelle` | Date de début réelle | `DATE` | facultatif | — |
| `date_annulation` | Date d’annulation | `TIMESTAMPTZ` | facultatif | — |
| `motif_annulation` | Justification de l’annulation | `VARCHAR(1000)` | facultatif | — |
| `reception` | Dossier de réception du chantier | `JSONB` | requis | `'{}'::jsonb` |
| `date_fin_reference` | Échéance du planning de référence | `DATE` | facultatif | — |
| `capacite_main_oeuvre` | Effectif disponible par jour | `INTEGER` | facultatif | — |

Contrôles PostgreSQL

```sql
CHECK ((statut::text = 'annule'::text) = (date_annulation IS NOT NULL) AND (statut::text <> 'annule'::text OR date_debut_reelle IS NULL AND motif_annulation IS NOT NULL))
CHECK (statut::text <> 'cloture'::text OR date_validation_reception IS NOT NULL)
CHECK (avancement >= 0::numeric AND avancement <= 100::numeric)
CHECK (statut::text = ANY (ARRAY['planifie'::character varying, 'en_cours'::character varying, 'suspendu'::character varying, 'termine'::character varying, 'receptionne'::character varying, 'cloture'::character varying, 'annule'::character varying]::text[]))
```

#### Étape (`etapes_projet`)

Grande phase d’un projet.

| Colonne | Signification | Type SQL | Contraintes | Valeur par défaut |
|---|---|---|---|---|
| `id_projet` | Projet concerné | `UUID` | requis · référence → projets.id | — |
| `nom` | Nom de l’étape | `VARCHAR(120)` | requis | — |
| `position` | Ordre de l’étape | `INTEGER` | requis | — |
| `avancement` | Avancement, en % | `NUMERIC(5,2)` | requis | `'0'::numeric` |
| `id` | Identifiant unique | `UUID` | clé primaire | — |
| `date_modification` | Date et heure de la dernière modification | `TIMESTAMPTZ` | requis | `now()` |
| `date_creation` | Date et heure de création | `TIMESTAMPTZ` | requis | `now()` |
| `type_travaux` | Nature des travaux | `VARCHAR(16)` | requis | `'work'::character varying` |
| `description` | Description détaillée | `TEXT` | facultatif | — |

Contrôles PostgreSQL

```sql
CHECK (avancement >= 0::numeric AND avancement <= 100::numeric)
```

#### Tâche (`taches`)

Travail à réaliser dans une étape.

| Colonne | Signification | Type SQL | Contraintes | Valeur par défaut |
|---|---|---|---|---|
| `id_projet` | Projet concerné | `UUID` | requis · référence → projets.id | — |
| `id_etape` | Étape concernée | `UUID` | requis · référence → etapes_projet.id | — |
| `id_parent` | Tâche parente, pour une sous-tâche | `UUID` | facultatif · référence → taches.id | — |
| `nom` | Nom de la tâche | `VARCHAR(160)` | requis | — |
| `description` | Description | `TEXT` | facultatif | — |
| `position` | Ordre de la tâche | `INTEGER` | requis | — |
| `date_debut` | Date de début prévue | `DATE` | facultatif | — |
| `date_fin` | Date de fin prévue | `DATE` | facultatif | — |
| `effectif_prevu` | Effectif prévu | `INTEGER` | facultatif | — |
| `avancement` | Avancement, en % | `NUMERIC(5,2)` | requis | `'0'::numeric` |
| `statut` | État de la tâche | `VARCHAR(10)` | requis | `'a_faire'::character varying` |
| `id` | Identifiant unique | `UUID` | clé primaire | — |
| `date_modification` | Date et heure de la dernière modification | `TIMESTAMPTZ` | requis | `now()` |
| `date_creation` | Date et heure de création | `TIMESTAMPTZ` | requis | `now()` |
| `duree_jours` | Durée, en jours ouvrés | `NUMERIC(6,2)` | facultatif | — |
| `priorite` | Priorité de la tâche | `VARCHAR(8)` | requis | `'normale'::character varying` |
| `type_travaux` | Nature des travaux | `VARCHAR(16)` | requis | `'work'::character varying` |
| `motif_archivage` | Raison de l’archivage | `VARCHAR(500)` | facultatif | — |
| `id_ligne_devis` | Ligne du devis à l’origine de la tâche | `UUID` | facultatif · référence → lignes_devis.id | — |
| `duree_reference_jours` | Durée de référence en jours | `NUMERIC(6,2)` | facultatif | — |
| `debut_reference` | Début du planning de référence | `DATE` | facultatif | — |
| `fin_reference` | Fin du planning de référence | `DATE` | facultatif | — |
| `quantite_cible` | Quantité à réaliser | `NUMERIC(14,3)` | facultatif | — |
| `unite` | Unité de mesure | `VARCHAR(20)` | facultatif | — |
| `date_validation` | Date de validation | `TIMESTAMPTZ` | facultatif | — |
| `quantite_mesuree` | Quantité constatée sur le chantier | `NUMERIC(14,3)` | facultatif | — |

Contrôles PostgreSQL

```sql
CHECK (date_debut IS NULL OR date_fin IS NULL OR date_fin >= date_debut)
CHECK (duree_jours IS NULL OR duree_jours >= 0::numeric AND duree_jours <= 1000::numeric)
CHECK (id_parent IS NULL OR id_parent <> id)
CHECK (priorite::text = ANY (ARRAY['faible'::character varying, 'normale'::character varying, 'elevee'::character varying, 'urgente'::character varying]::text[]))
CHECK (avancement >= 0::numeric AND avancement <= 100::numeric)
CHECK (statut::text = ANY (ARRAY['a_faire'::character varying, 'en_cours'::character varying, 'terminee'::character varying, 'bloquee'::character varying]::text[]))
CHECK (effectif_prevu IS NULL OR effectif_prevu >= 1 AND effectif_prevu <= 500)
```

#### Dépendance (`dependances_taches`)

Tâche à terminer avant une autre.

| Colonne | Signification | Type SQL | Contraintes | Valeur par défaut |
|---|---|---|---|---|
| `id_tache` | Tâche qui attend | `UUID` | clé primaire · référence → taches.id | — |
| `id_tache_precedente` | Tâche préalable | `UUID` | clé primaire · référence → taches.id | — |

Contrôles PostgreSQL

```sql
CHECK (id_tache <> id_tache_precedente)
```

#### Suivi d’avancement (`mises_a_jour_avancement`)

Historique des avancements d’une tâche.

| Colonne | Signification | Type SQL | Contraintes | Valeur par défaut |
|---|---|---|---|---|
| `id_tache` | Tâche concernée | `UUID` | requis · référence → taches.id | — |
| `id_auteur` | Auteur de la saisie | `UUID` | facultatif · référence → utilisateurs.id | — |
| `avancement_precedent` | Ancien avancement, en % | `NUMERIC(5,2)` | requis | — |
| `avancement` | Nouvel avancement, en % | `NUMERIC(5,2)` | requis | — |
| `observation` | Observation | `VARCHAR(1000)` | facultatif | — |
| `id` | Identifiant unique | `UUID` | clé primaire | — |
| `date_creation` | Date et heure de création | `TIMESTAMPTZ` | requis | `now()` |
| `statut_precedent` | Ancien état | `VARCHAR(10)` | facultatif | — |
| `statut` | Nouvel état | `VARCHAR(10)` | facultatif | — |
| `quantite_mesuree` | Quantité constatée sur le chantier | `NUMERIC(14,3)` | facultatif | — |
| `valide` | Indicateur de validation | `BOOLEAN` | requis | `false` |
| `verifie` | Indicateur de vérification | `BOOLEAN` | requis | `false` |
| `source` | Origine de la saisie | `VARCHAR(200)` | facultatif | — |

Contrôles PostgreSQL

```sql
CHECK (avancement >= 0::numeric AND avancement <= 100::numeric)
```

#### Photo (`photos_taches`)

Photo de chantier liée à une tâche.

| Colonne | Signification | Type SQL | Contraintes | Valeur par défaut |
|---|---|---|---|---|
| `id_tache` | Tâche concernée | `UUID` | requis · référence → taches.id | — |
| `cle_fichier` | Nom du fichier | `VARCHAR(80)` | requis · unique | — |
| `legende` | Légende | `VARCHAR(255)` | facultatif | — |
| `id_auteur_depot` | Auteur de l’envoi | `UUID` | facultatif · référence → utilisateurs.id | — |
| `id` | Identifiant unique | `UUID` | clé primaire | — |
| `date_creation` | Date et heure de création | `TIMESTAMPTZ` | requis | `now()` |

#### Matériau (`materiaux`)

Matériau prévu et utilisé.

| Colonne | Signification | Type SQL | Contraintes | Valeur par défaut |
|---|---|---|---|---|
| `id_projet` | Projet concerné | `UUID` | requis · référence → projets.id | — |
| `id_tache` | Tâche concernée, si elle est précisée | `UUID` | facultatif · référence → taches.id | — |
| `nom` | Nom du matériau | `VARCHAR(120)` | requis | — |
| `unite` | Unité | `VARCHAR(20)` | requis | — |
| `quantite_prevue` | Quantité prévue | `NUMERIC(14,3)` | requis | — |
| `quantite_utilisee` | Quantité utilisée | `NUMERIC(14,3)` | requis | `'0'::numeric` |
| `prix_unitaire` | Prix unitaire, en ariary | `NUMERIC(14,2)` | requis | — |
| `note` | Remarque | `TEXT` | facultatif | — |
| `id` | Identifiant unique | `UUID` | clé primaire | — |
| `date_modification` | Date et heure de la dernière modification | `TIMESTAMPTZ` | requis | `now()` |
| `date_creation` | Date et heure de création | `TIMESTAMPTZ` | requis | `now()` |

Contrôles PostgreSQL

```sql
CHECK (quantite_prevue >= 0::numeric)
CHECK (prix_unitaire >= 0::numeric)
CHECK (quantite_utilisee >= 0::numeric)
```

#### Main-d’œuvre (`affectations_main_oeuvre`)

Travail prévu et réalisé pour une tâche, tarif et justificatif.

| Colonne | Signification | Type SQL | Contraintes | Valeur par défaut |
|---|---|---|---|---|
| `id` | Identifiant unique | `UUID` | clé primaire | — |
| `id_tache` | Tâche concernée | `UUID` | requis · référence → taches.id | — |
| `ouvrier` | Nom de l’ouvrier | `VARCHAR(100)` | requis | — |
| `qualification` | Qualification professionnelle | `VARCHAR(100)` | requis | — |
| `unite` | Unité de mesure | `VARCHAR(8)` | requis | — |
| `prevu` | Quantité de travail prévue | `NUMERIC(10,2)` | requis | — |
| `reel` | Quantité de travail réalisée | `NUMERIC(10,2)` | facultatif | — |
| `tarif` | Tarif par unité en ariary | `NUMERIC(14,2)` | requis | — |
| `justificatif` | Pièce justificative | `VARCHAR(120)` | facultatif | — |
| `date_creation` | Date et heure de création | `TIMESTAMPTZ` | requis | `now()` |
| `date_modification` | Dernière modification | `TIMESTAMPTZ` | requis | `now()` |

#### Estimation du projet (`estimations_projet`)

Proposition chiffrée pour une étape ou une tâche et décision de l’ingénieur.

| Colonne | Signification | Type SQL | Contraintes | Valeur par défaut |
|---|---|---|---|---|
| `id` | Identifiant unique | `UUID` | clé primaire | — |
| `date_creation` | Date et heure de création | `TIMESTAMPTZ` | requis | `now()` |
| `date_modification` | Dernière modification | `TIMESTAMPTZ` | requis | `now()` |
| `id_projet` | Projet concerné | `UUID` | requis · référence → projets.id | — |
| `id_tache` | Tâche concernée | `UUID` | facultatif · référence → taches.id | — |
| `id_etape` | Étape concernée | `UUID` | facultatif · référence → etapes_projet.id | — |
| `type` | Nature de l’estimation | `VARCHAR(5)` | requis | — |
| `nom_cible` | Nom de la tâche ou de l’étape | `VARCHAR(160)` | requis | — |
| `parametres` | Entrées du calcul | `JSONB` | requis | — |
| `resultat` | Résultat du calcul | `JSONB` | requis | — |
| `contexte` | État du projet lors du calcul | `JSONB` | requis | — |
| `version_modele` | Version du modèle utilisé | `VARCHAR(255)` | requis | — |
| `statut` | État de la décision | `VARCHAR(8)` | requis | — |
| `id_auteur` | Auteur de l’enregistrement | `UUID` | facultatif · référence → utilisateurs.id | — |
| `id_applicateur` | Utilisateur ayant appliqué la proposition | `UUID` | facultatif · référence → utilisateurs.id | — |
| `date_application` | Date d’application de la proposition | `TIMESTAMPTZ` | facultatif | — |
| `valeurs_retenues` | Valeurs confirmées par l’ingénieur | `JSONB` | facultatif | — |

Contrôles PostgreSQL

```sql
CHECK (type::text = ANY (ARRAY['task'::character varying, 'stage'::character varying]::text[]))
CHECK (statut::text = ANY (ARRAY['proposed'::character varying, 'applied'::character varying]::text[]))
```

#### Scénario de planification (`scenarios_planification`)

Hypothèses, état initial et résultat du calcul du calendrier.

| Colonne | Signification | Type SQL | Contraintes | Valeur par défaut |
|---|---|---|---|---|
| `id` | Identifiant unique | `UUID` | clé primaire | — |
| `id_projet` | Projet concerné | `UUID` | requis · référence → projets.id | — |
| `id_auteur` | Auteur de l’enregistrement | `UUID` | facultatif · référence → utilisateurs.id | — |
| `id_applicateur` | Utilisateur ayant appliqué la proposition | `UUID` | facultatif · référence → utilisateurs.id | — |
| `date_creation` | Date et heure de création | `TIMESTAMPTZ` | requis | `now()` |
| `date_application` | Date d’application de la proposition | `TIMESTAMPTZ` | facultatif | — |
| `instantane` | État des données au moment du calcul | `JSONB` | requis | — |
| `parametres` | Entrées du calcul | `JSONB` | requis | — |
| `resultat` | Résultat du calcul | `JSONB` | requis | — |

#### Réception (`evenements_reception`)

Révisions successives du dossier de réception du projet.

| Colonne | Signification | Type SQL | Contraintes | Valeur par défaut |
|---|---|---|---|---|
| `id_projet` | Projet concerné | `UUID` | clé primaire · référence → projets.id | — |
| `revision` | Rang de la révision dans le projet | `INTEGER` | clé primaire | — |
| `version` | Version du dossier de réception | `INTEGER` | requis | — |
| `id_acteur` | Utilisateur à l’origine de l’action | `UUID` | requis · référence → utilisateurs.id | — |
| `date_creation` | Date et heure de création | `TIMESTAMPTZ` | requis | — |
| `action` | Opération enregistrée | `VARCHAR(24)` | requis | — |
| `details` | Informations complémentaires | `JSONB` | requis | — |
| `pdf` | Document de réception au format PDF | `BYTEA` | facultatif | — |
| `annexe` | Pièce jointe à la réception | `BYTEA` | facultatif | — |

Index unique sur `id_projet`, `version` lorsque `((action)::text = 'final'::text)`.

### Documents juridiques et consentements

#### Document juridique (`documents_juridiques`)

Document : conditions, confidentialité, mentions ou licences.

| Colonne | Signification | Type SQL | Contraintes | Valeur par défaut |
|---|---|---|---|---|
| `code` | Code du document | `VARCHAR(50)` | requis · unique | — |
| `titre` | Titre | `VARCHAR(255)` | requis | — |
| `type_document` | Type de document | `VARCHAR(50)` | requis | — |
| `id` | Identifiant unique | `UUID` | clé primaire | — |
| `date_modification` | Date et heure de la dernière modification | `TIMESTAMPTZ` | requis | `now()` |
| `date_creation` | Date et heure de création | `TIMESTAMPTZ` | requis | `now()` |

Contrôles PostgreSQL

```sql
CHECK (type_document::text = ANY (ARRAY['TERMS_OF_SERVICE'::character varying, 'PRIVACY_POLICY'::character varying, 'LEGAL_NOTICE'::character varying, 'THIRD_PARTY_LICENSES'::character varying]::text[]))
```

#### Version de document (`versions_documents_juridiques`)

Version d’un document, non modifiable après publication.

| Colonne | Signification | Type SQL | Contraintes | Valeur par défaut |
|---|---|---|---|---|
| `id_document` | Document concerné | `UUID` | requis · référence → documents_juridiques.id | — |
| `version` | Numéro de version | `VARCHAR(20)` | requis | — |
| `langue` | Langue | `VARCHAR(10)` | requis | `'fr'::character varying` |
| `contenu` | Texte | `TEXT` | requis | — |
| `resume_modifications` | Résumé des modifications | `TEXT` | facultatif | — |
| `empreinte_contenu` | Empreinte SHA-256 du texte | `VARCHAR(64)` | requis | — |
| `statut` | État de la version | `VARCHAR(20)` | requis | `'DRAFT'::character varying` |
| `acceptation_requise` | Vrai si un nouvel accord est demandé | `BOOLEAN` | requis | `false` |
| `date_entree_en_vigueur` | Date d’entrée en vigueur | `TIMESTAMPTZ` | facultatif | — |
| `date_publication` | Date de publication | `TIMESTAMPTZ` | facultatif | — |
| `cree_par` | Auteur | `UUID` | facultatif · référence → utilisateurs.id | — |
| `id` | Identifiant unique | `UUID` | clé primaire | — |
| `date_creation` | Date et heure de création | `TIMESTAMPTZ` | requis | `now()` |

Combinaison unique de `id_document`, `version`, `langue`.

Index unique sur `id_document`, `langue` lorsque `((statut)::text = 'PUBLISHED'::text)`.

Contrôles PostgreSQL

```sql
CHECK ((statut::text <> ALL (ARRAY['SCHEDULED'::character varying, 'PUBLISHED'::character varying]::text[])) OR date_entree_en_vigueur IS NOT NULL AND date_publication IS NOT NULL)
CHECK (statut::text = ANY (ARRAY['DRAFT'::character varying, 'SCHEDULED'::character varying, 'PUBLISHED'::character varying, 'ARCHIVED'::character varying]::text[]))
```

#### Acceptation (`acceptations_juridiques_utilisateurs`)

Preuve d’acceptation d’une version.

| Colonne | Signification | Type SQL | Contraintes | Valeur par défaut |
|---|---|---|---|---|
| `id_utilisateur` | Utilisateur | `UUID` | requis · référence → utilisateurs.id | — |
| `id_version_document` | Version acceptée | `UUID` | requis · référence → versions_documents_juridiques.id | — |
| `date_acceptation` | Date d’acceptation | `TIMESTAMPTZ` | requis | — |
| `source_acceptation` | Moment de l’acceptation | `VARCHAR(30)` | requis | — |
| `empreinte_contenu` | Empreinte du texte accepté | `VARCHAR(64)` | requis | — |
| `id` | Identifiant unique | `UUID` | clé primaire | — |

Combinaison unique de `id_utilisateur`, `id_version_document`.

Contrôles PostgreSQL

```sql
CHECK (source_acceptation::text = ANY (ARRAY['REGISTRATION'::character varying, 'LOGIN'::character varying, 'SETTINGS'::character varying, 'TERMS_UPDATE'::character varying]::text[]))
```

#### Consentement facultatif (`preferences_confidentialite`)

Choix actuel, par exemple l’usage des données pour l’IA.

| Colonne | Signification | Type SQL | Contraintes | Valeur par défaut |
|---|---|---|---|---|
| `id_utilisateur` | Utilisateur | `UUID` | requis · référence → utilisateurs.id | — |
| `finalite` | Finalité | `VARCHAR(100)` | requis | — |
| `est_accorde` | Vrai si l’accord est donné | `BOOLEAN` | requis | — |
| `id_version_notice` | Version du texte présenté | `UUID` | facultatif · référence → versions_documents_juridiques.id | — |
| `date_modification` | Date et heure de la dernière modification | `TIMESTAMPTZ` | requis | `now()` |
| `id` | Identifiant unique | `UUID` | clé primaire | — |

Combinaison unique de `id_utilisateur`, `finalite`.

#### Historique des consentements (`historique_preferences_confidentialite`)

Trace de chaque choix.

| Colonne | Signification | Type SQL | Contraintes | Valeur par défaut |
|---|---|---|---|---|
| `id_utilisateur` | Utilisateur | `UUID` | requis · référence → utilisateurs.id | — |
| `finalite` | Finalité | `VARCHAR(100)` | requis | — |
| `est_accorde` | Vrai si l’accord est donné | `BOOLEAN` | requis | — |
| `id_version_notice` | Version du texte présenté | `UUID` | facultatif · référence → versions_documents_juridiques.id | — |
| `date_decision` | Date du choix | `TIMESTAMPTZ` | requis | — |
| `id` | Identifiant unique | `UUID` | clé primaire | — |
