# IOLTY — Module de gestion des utilisateurs : conception

Date : 2026-12-05 · Statut : **validé** — le porteur a demandé de passer au code
(« ne t'inquiète pas du temps, code les fonctionnalités ; la conception est dans
boky »). La référence de conception est `boky.docx` (mémoire de L3) ; ce document
en est la déclinaison technique pour le module utilisateurs.

### Alignement avec boky.docx
- Diagramme de classes « Gestion des utilisateurs et des accès » : `Utilisateur`
  (id UUID, nom, prénom, email, motDePasseHash, téléphone, actif) **possède un seul
  Rôle** (0..* → 1) ; `Role` (id, libellé, description, attribuer/retirer
  permission) **regroupe** des `Permission` (id, code, description), n..n.
  Spécialisations Client, Ingénieur, Administrateur → tables de profil.
- RG01 : email unique et rôle déterminant les droits.
- Cas d'utilisation admin : « Gérer les comptes », « Gérer les rôles et les droits
  d'accès » → **rôles personnalisés et matrice des permissions modifiable**.
- Séquence d'authentification : identifiants → compte actif → (opt) MFA → JWT →
  espace selon le rôle ; échec générique sinon.
- Paquetages : Interface (public, client, ingénieur, administration) ; Backend
  (utilisateurs, projets, demandes et devis, planification) ; Accès aux données
  (modèles ORM, persistance) ; Machine Learning.
- Déploiement : navigateur → serveur web (React) et serveur applicatif (FastAPI)
  en HTTPS/REST/JSON → PostgreSQL. Les deux serveurs sont exposés sous un même
  domaine par le reverse proxy (cf. §5).

## 1. Intention

IOLTY est une plateforme web de simulation, de gestion et de suivi de projets de
construction de maisons individuelles (contexte : Madagascar, devise Ariary).
Un prototype fonctionnel existe dans `~/projet/Ra-const` : il valide **ce que** le
produit doit faire, mais pas **comment** (qualité du code, sécurité, interface,
organisation, fiabilité des tests sont tous à reprendre). Le produit final est
reconstruit de zéro dans `~/projet/projet_licenc`.

Le produit sert deux fois : **démonstration à la soutenance (fin janvier 2027)**, puis
**mise en ligne pour de vrais clients et ingénieurs**. Tout est donc construit pour
la production dès le départ ; rien n'est jetable.

Les 8 semaines disponibles couvrent **toute** la reconstruction d'IOLTY. Ordre
convenu, chaque module étant conçu séparément :
1. **Utilisateurs (ce document)** — budget ≈ 2,5 semaines.
2. Demandes. 3. Devis. 4. Projets et planning. 5. Le reste.

Priorités exprimées par le porteur du projet, dans l'ordre :
- **Stabilité** : une application qui ne casse pas.
- **Répondre aux besoins réels des utilisateurs** (client, ingénieur, admin).
- **Validation stricte des données en entrée**, partout.

## 2. Objectifs, non-objectifs, anti-objectifs

### Objectifs (périmètre de ce module)

Authentification
- Inscription publique **client uniquement** (aucun choix de rôle), email normalisé
  (trim + minuscules), unicité, confirmation et robustesse du mot de passe, acceptation
  des CGU, vérification email (jeton 24 h, renvoi possible), limitation anti-abus.
- Connexion email + mot de passe ; contrôle du statut du compte ; email vérifié
  obligatoire pour se connecter ; messages d'erreur non énumérants ; limitation des
  tentatives (par IP et par compte) ; redirection selon le rôle ; journalisation.
- Déconnexion de la session courante et de tous les appareils (révocation effective).
- Mot de passe oublié / réinitialisation (jeton aléatoire, 30 min, usage unique, hash
  stocké, révocation de toutes les sessions, notification).
- Changement de mot de passe (mot de passe actuel requis, révocation des autres
  sessions, notification).

MFA (TOTP, RFC 6238)
- Activation : réauthentification, secret aléatoire chiffré (AEAD), URI otpauth +
  QR code + saisie manuelle, activation seulement après un premier code valide,
  10 codes de récupération affichés une seule fois (hash stockés).
- Connexion : après le mot de passe, un **challenge MFA** (5 min, usage limité à la
  vérification, 5 essais max) ; **aucun jeton d'accès avant le second facteur** ;
  anti-rejeu (le pas de temps TOTP accepté est mémorisé).
- Codes de récupération : usage unique, régénération après réauthentification
  (invalide les anciens), compteur restant affiché.
- Désactivation : mot de passe + second facteur ; refusée si la politique du rôle
  l'impose.
- Politique par rôle configurable (table de configuration) : client facultative,
  ingénieur et admin obligatoires. Un ingénieur/admin sans MFA est forcé vers
  l'écran d'activation après connexion et ne peut rien faire d'autre.
- Récupération après perte d'appareil : procédure **déclenchée par un admin**
  (`POST /admin/users/{id}/mfa-recovery`), qui réinitialise la MFA, révoque toutes
  les sessions, envoie un email à l'utilisateur, est inscrite dans l'audit, et
  impose une nouvelle activation à la connexion suivante. Un admin ne peut pas
  l'utiliser sur son propre compte.

Sessions et jetons
- JWT d'accès 15 min, gardé **en mémoire uniquement** côté frontend.
- Jeton de renouvellement opaque aléatoire, 7 jours d'expiration absolue + expiration
  d'inactivité, stocké haché, en cookie HttpOnly / Secure (prod) / SameSite=Strict,
  chemin restreint à `/api/v1/auth`.
- Rotation à chaque renouvellement ; **réutilisation d'un ancien jeton = révocation
  de toute la famille** (session compromise).
- Protection CSRF : double-submit cookie (cookie lisible `csrf_token` + en-tête
  `X-CSRF-Token`) sur les routes qui s'appuient sur le cookie.
- Chaque session : appareil, navigateur, IP, création, dernière activité, expiration,
  révocation. L'utilisateur voit ses sessions et peut les révoquer une à une ou
  « toutes sauf celle-ci ». Historique des connexions personnelles visible.

RBAC
- Rôles `CLIENT`, `ENGINEER`, `ADMIN` et permissions **fixés par seed** (idempotent),
  y compris les permissions des futurs modules (`demands.*`, `projects.*`,
  `tasks.*`, `predictions.validate`) pour que ces modules s'y branchent.
- Vérification **systématique côté serveur** par une dépendance FastAPI
  `require_permission(...)` ; contrôles de propriété (l'utilisateur ne touche que
  ses propres ressources) contre IDOR/BOLA. Le frontend n'adapte que l'affichage.
- Impossible : s'attribuer un rôle, modifier son propre rôle/statut, suspendre ou
  rétrograder le dernier admin actif.

Profils
- Commun : prénom, nom, email, téléphone, photo, statut, création, dernière
  connexion, préférences de notification.
- Client : adresse, ville, région, code postal (facultatif).
- Ingénieur : spécialisation, qualification, années d'expérience, numéro
  d'enregistrement (facultatif), adresse professionnelle, biographie, disponibilité.
- Avatar : JPEG/PNG/WebP, 2 Mo max, contenu réel vérifié (décodage Pillow),
  ré-encodage (supprime métadonnées et contenu caché), nom aléatoire, servi
  hors répertoire exécutable ; remplacement et suppression.
- Changement d'email : mot de passe requis, lien de confirmation envoyé à la
  **nouvelle** adresse, notification à l'**ancienne** ; l'email ne change qu'après
  confirmation.

Administration
- Liste des utilisateurs : pagination, recherche, filtres (rôle, statut), tri côté
  serveur. Détail d'un utilisateur (profil, sessions, état MFA sans secret, audit).
- Création d'un ingénieur ou d'un admin **par invitation** (lien 72 h, usage unique) ; l'invité
  choisit son mot de passe puis active la MFA. Liste et révocation des invitations.
- Modification d'un compte (champs non sensibles), suspension / réactivation
  (la suspension révoque les sessions), révocation des sessions, récupération MFA.
- Journal d'audit consultable et filtrable.
- Gestion des rôles et matrice rôles × permissions modifiable (voir ci-dessous).
- Tableau de bord et statistiques (par rôle, par statut, inscriptions dans le
  temps, taux MFA, connexions récentes, échecs).
- Un admin ne voit jamais mot de passe, secret MFA ni jeton.

Notifications
- Service email derrière une interface (`EmailSender`) : SMTP (Mailpit en dev,
  fournisseur réel en prod via variables d'environnement), modèles HTML + texte.
- Emails : vérification, invitation, réinitialisation, changement de mot de passe,
  changement d'email, MFA activée/désactivée/réinitialisée, codes régénérés,
  suspension/réactivation.
- Préférences : les notifications **de sécurité ne sont pas désactivables** ; seules
  les catégories non critiques (actualités, rappels de projet futurs) le sont.

Interfaces (React, style inspiré des Apple HIG — le skill Apple Design n'est pas
installé, on n'affirme pas l'avoir utilisé)
- Public : connexion, inscription, vérification email, mot de passe oublié,
  réinitialisation, vérification MFA, connexion par code de récupération,
  acceptation d'invitation, compte suspendu, accès refusé, session expirée.
- Compte : vue générale, informations personnelles, profil professionnel
  (ingénieur), mot de passe, sécurité, configuration MFA, codes de récupération,
  appareils et sessions, historique de connexion, préférences de notification.
- Admin : tableau de bord, liste, détail, modification, invitations, matrice des
  permissions (lecture), journal d'audit, sessions d'un utilisateur.
- Design system : tokens (couleurs, typographie système, espacements, rayons,
  ombres, états, animations, breakpoints, clair/sombre) et composants réutilisables
  (Button, Input, PasswordInput, OTPInput, Select, Checkbox, Switch, Avatar, Badge,
  Dialog, ConfirmDialog, Dropdown, DataTable, Pagination, Toast, Skeleton,
  EmptyState, ErrorState, SettingsSection, SecurityCard).
- WCAG 2.2 AA, clavier, focus visible et piégé dans les modales, `prefers-reduced-motion`,
  collage des codes OTP, compatibilité gestionnaires de mots de passe
  (`autocomplete` corrects). Responsive vérifié à 390 / 768 / 1440 / 1920 px.
- Identité reprise du prototype : pictogramme maison (SVG de `Brand.tsx`), accent
  bleu `#2563eb`, nom **IOLTY**.

Validation des entrées (priorité du porteur)
- **Double validation** : Zod côté client (retour immédiat), Pydantic v2 en mode
  strict côté serveur (`extra="forbid"`, longueurs max, formats), **et** contraintes
  PostgreSQL (NOT NULL, UNIQUE, CHECK) en dernier rempart.
- Les règles partagées (mot de passe, email, téléphone, noms) sont définies une fois
  par côté et testées avec les mêmes jeux de cas.
- Les erreurs serveur ont un format unique `{code, message, fields?}` que le
  frontend affiche champ par champ.

Qualité et livraison
- Tests backend (pytest) unitaires + intégration sur **PostgreSQL réel** (jamais
  SQLite), tests frontend (Vitest + RTL), E2E Playwright (Chromium, Firefox, WebKit si disponibles), tests de
  sécurité explicites (hors ZAP) : mot de passe incorrect, compte suspendu, JWT
  expiré, JWT modifié, refresh révoqué, réutilisation d'un ancien refresh, code MFA
  incorrect/expiré/rejoué, code de récupération réutilisé, contournement du
  challenge MFA, accès admin par un client, modification de rôle non autorisée,
  accès au profil d'un autre, révocation de la session d'un autre, modification de
  champs sensibles (mass assignment), injection SQL, XSS, CSRF, fichier malveillant
  téléversé, contournement du rate limiting, fuite de secrets dans réponses/logs.
- Couverture visée : 90 % backend, 95 % auth/MFA/autorisations, 80 % frontend.
- CI (GitHub Actions) : format, lint (Ruff, ESLint/Prettier), types (mypy, tsc),
  PostgreSQL de service, migrations, tests, build, E2E, pip-audit, npm audit,
  Bandit, Gitleaks, rapports de couverture. Échoue au moindre contrôle obligatoire.
- Docker Compose (api, web, postgres, mailpit), Makefile, `.env.example`.
- Seed idempotent + commande `make create-admin` interactive (aucun mot de passe
  par défaut). Comptes de démo seulement en dev/test.
- Documentation : README, architecture, authentification, MFA, base de données,
  permissions, sécurité, API, tests, déploiement, design system ; diagrammes
  Mermaid (classes, séquences connexion / MFA / renouvellement / réinitialisation,
  modèle relationnel, matrice rôles-permissions).

### Périmètre rétabli (le temps n'est plus une contrainte)
- Rôles personnalisés (création, modification) et **matrice des permissions
  modifiable** par l'admin (conforme à boky), avec garde-fous : rôles système
  `CLIENT`/`ENGINEER`/`ADMIN` non supprimables, l'admin ne peut pas modifier son
  propre rôle ni retirer `roles.manage`/`users.*` au dernier rôle admin actif.
- Changement de rôle d'un utilisateur par l'admin (audit + email), jamais sur
  soi-même, jamais pour rétrograder le dernier admin actif. Invitations
  d'ingénieurs **et** d'admins.
- Tableau de statistiques utilisateurs complet.
- Détection de connexion inhabituelle (nouvel appareil/IP) avec email.
- E2E sur Chromium, Firefox et WebKit si l'environnement le permet ; OWASP ZAP en
  environnement de test si disponible.
- Couverture visée du cahier des charges : 90 % backend, 95 % auth/MFA/autorisations,
  80 % frontend.

### Non-objectifs
- Connexion Google (présente dans le prototype, absente du cahier des charges).
- Les modules demandes, devis, projets, planning, prédiction (conçus ensuite) ;
  seules leurs permissions sont déclarées ici.

### Anti-objectifs (échec même si « ça marche »)
- Un jeton d'accès délivré avant le second facteur, ou un jeton en `localStorage`.
- Un secret (mot de passe, secret TOTP, jeton) en clair en base, dans les logs ou
  dans une réponse API.
- Une règle d'autorisation qui n'existe que dans le frontend.
- Des données fictives dans les écrans de production.
- Un mot de passe administrateur écrit dans le code ou le Makefile.
- Des tests « verts » obtenus en affaiblissant les assertions, ou annoncés sans
  avoir été exécutés.
- Un module démontrable seulement à moitié le jour de la soutenance.
- Une conception qui contredit boky.docx sans que l'écart soit documenté.

## 3. Contraintes

- Stack imposée : React + TypeScript strict + Vite + Tailwind + TanStack Query +
  React Router + React Hook Form + Zod + Lucide ; Python 3.12 + FastAPI +
  SQLAlchemy 2 + Pydantic v2 + Alembic + PostgreSQL 16 ; pytest + HTTPX ; Vitest +
  RTL + Playwright ; Docker Compose, Makefile, Ruff, ESLint, Prettier.
- Poste de dev : Python 3.12.3, Node 24, Docker 29 + Compose, PostgreSQL 16, make.
- Préfixe API : `/api/v1`. Identifiants UUID, dates `TIMESTAMPTZ`, UTC.
- Interface en français.
- Délai : le porteur a levé la contrainte de temps ; le périmètre complet du cahier
  des charges est visé.

## 4. Approches envisagées

| | Approche | Atout | Limite | Décision |
|---|---|---|---|---|
| A | **Tranches verticales** (base → API → écran → tests, une fonctionnalité complète à la fois) | Toujours quelque chose de stable et démontrable ; s'arrête proprement si le temps manque | Le design system se construit au fil de l'eau | **Retenue** |
| B | Couches successives (tous les modèles, puis tout le backend, puis toute l'UI, puis les tests) | Architecture pensée d'un bloc | Rien de démontrable avant tard ; risque d'arriver à la soutenance avec un backend sans écran | Écartée |
| C | Reprendre et durcir le code du prototype | Démarrage rapide | Contredit la décision de refaire le produit final proprement | Écartée |

Ordre des tranches (A) :
1. Socle : dépôt, Docker Compose, CI, config, design system minimal, modèles
   utilisateurs/rôles/permissions/sessions, seed, `create-admin`, inscription,
   vérification email, connexion, renouvellement, déconnexion, mot de passe
   oublié/réinitialisé/modifié, écran « compte ».
2. MFA, codes de récupération, politique par rôle, écrans associés.
3. Profils (client, ingénieur), avatar, changement d'email, préférences,
   sessions et historique.
4. Administration : utilisateurs, invitations, suspension, révocation, récupération
   MFA, audit, matrice en lecture, compteurs.
5. Durcissement : tests de sécurité, E2E complets, audit de dépendances,
   documentation et diagrammes, vérification responsive et accessibilité.

Chaque tranche se termine par : tests verts exécutés, lint et types propres,
parcours vérifié dans le navigateur, documentation à jour.

## 5. Choix techniques arrêtés (décisions de l'assistant, contestables)

- Authentification écrite sur des bibliothèques éprouvées : `argon2-cffi`
  (Argon2id), `PyJWT` (HS256, clé ≥ 256 bits en variable d'environnement),
  `pyotp`, `cryptography` (AES-GCM pour les secrets TOTP, clé dédiée). Pas de
  `fastapi-users` (rotation et flux MFA demandés mal couverts).
- SQLAlchemy 2 **synchrone** + psycopg 3 : plus simple à tester, suffisant pour la
  charge visée.
- Rate limiting persisté en PostgreSQL (pas de Redis à ajouter à l'infrastructure).
- Organisation backend par domaine : `app/{core,db,auth,users,admin,rbac,
  notifications,audit}/` avec dans chacun `router.py`, `service.py`,
  `repository.py`, `models.py`, `schemas.py`.
- Organisation frontend : `src/{app,components/ui,features/{auth,account,admin},
  lib,routes,styles}`.
- Police système (`-apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, …`), aucune
  police propriétaire Apple distribuée.
- Téléphone validé au format E.164 avec indicatif Madagascar (+261) proposé par
  défaut ; région choisie parmi les régions de Madagascar ; code postal facultatif
  (3 chiffres).
- Git initialisé dans `projet_licenc` ; une branche par tranche.

- **Hébergement** : frontend et API servis sous **un seul domaine** derrière un
  reverse proxy (Caddy, HTTPS automatique) ; l'API sous `/api/v1`. Cela rend le
  cookie SameSite=Strict et le CSRF double-submit valides, sans CORS en prod.
  L'IP réelle est lue dans `X-Forwarded-For` uniquement depuis le proxy de
  confiance (configurable). Avatars sur un volume local monté (`/data/uploads`),
  derrière une interface de stockage pour passer à un stockage objet plus tard.
  Fournisseur email réel choisi au déploiement (SMTP générique).
- **Statuts de compte** (CHECK PostgreSQL) : `pending_verification`, `active`,
  `suspended`, `deactivated`. Seul `active` peut se connecter (un compte
  `pending_verification` reçoit un message l'invitant à vérifier son email).
- **Suppression** : pas de suppression physique. Un admin peut passer un compte en
  `deactivated` (suppression logique, `deleted_at`) ; les ressources liées
  (futurs projets, devis) ne sont jamais supprimées. Anonymisation et export des
  données personnelles : repoussés après la soutenance, le schéma le permet.
- **Conservation** : tentatives de connexion 90 jours, sessions expirées 90 jours
  après expiration, journal d'audit 1 an ; purge par une commande `make purge`.
- **Disponibilité ingénieur** : statut `available` / `busy` / `unavailable` +
  note libre (500 car. max). Un calendrier structuré relèvera du module planning.

## 6. Laissé au constructeur

- Noms exacts des fichiers, des fonctions et des composants.
- Découpage précis des migrations Alembic.
- Textes exacts des emails et des messages d'interface (en français, ton sobre).
- Paramètres Argon2 (au moins les recommandations OWASP actuelles).
- Seuils précis de rate limiting (point de départ : 5 échecs/15 min par compte,
  20/15 min par IP, réponse générique).
