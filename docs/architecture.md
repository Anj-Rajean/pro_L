# Architecture

Le module de gestion des utilisateurs d'IOLTY se compose d'une **API FastAPI** et d'une **application React monopage**. Les deux sont servies sur la **même origine** : en production, Caddy sert l'interface et relaie `/api` vers l'API. Ce choix permet un cookie de renouvellement `SameSite=Strict` et supprime le besoin de CORS.

```mermaid
flowchart LR
    subgraph Navigateur
        SPA["Application React<br/>(jeton d'accès en mémoire)"]
    end
    subgraph Serveur
        Caddy["Caddy<br/>HTTPS · CSP · fichiers statiques"]
        API["API FastAPI<br/>(uvicorn, utilisateur non privilégié)"]
        PG[("PostgreSQL 16")]
        Files[("Volume /data/uploads<br/>photos ré-encodées")]
    end
    SMTP["Serveur SMTP<br/>(Mailpit en développement)"]

    SPA -- "HTTPS, même origine" --> Caddy
    Caddy -- "/api/*" --> API
    Caddy -- "/, /assets/*" --> SPA
    API --> PG
    API --> Files
    API -- "liens à jeton (#token=…)" --> SMTP
```

## Backend (`backend/app`)

Chaque domaine fonctionnel occupe un paquet qui suit le même découpage :

| Couche | Fichier | Rôle |
|---|---|---|
| Routes | `router.py` | Contrats HTTP, dépendances d'authentification et de permission, codes de statut |
| Schémas | `schemas.py` | Validation Pydantic v2 des entrées (`extra="forbid"`) et des sorties |
| Services | `service.py` | Règles métier et transactions (`commit` explicite) |
| Accès aux données | `repository.py` | Requêtes SQLAlchemy réutilisées |
| Modèles | `models.py` | Tables ORM SQLAlchemy 2 (typage `Mapped[...]`) |

| Paquet | Responsabilité |
|---|---|
| `core` | Configuration (variables d'environnement), sécurité (Argon2id, JWT, AES-GCM), erreurs uniformes, journalisation masquée, en-têtes HTTP, horloge, informations client |
| `auth` | Inscription, connexion, verrouillage, sessions et jetons de renouvellement, cookies, CSRF, limitation de débit, mot de passe |
| `mfa` | TOTP, chiffrement des secrets, défis de connexion, codes de récupération |
| `users` | Profil, profils client et ingénieur, photo, changement d'adresse email, préférences |
| `rbac` | Catalogue des permissions, rôles système, dépendance `require_permission` |
| `admin` | Comptes, invitations, rôles, matrice, statistiques, politique de sécurité |
| `invitations` | Cycle de vie des invitations (création, renvoi, révocation, acceptation) |
| `audit` | Journal d'audit (détails filtrés : aucun secret) |
| `notifications` | Gabarits des emails et envoi (SMTP, mémoire pour les tests, console) |
| `policy` | Politique de sécurité modifiable (longueur minimale, seuil de verrouillage) |
| `legal` | Documents juridiques versionnés, acceptations, consentements facultatifs, export PDF |
| `seed.py`, `cli.py` | Seed idempotent ; création d'administrateur et purge en ligne de commande |

```mermaid
flowchart TB
    R["router.py<br/>(HTTP)"] --> D["deps : utilisateur courant,<br/>require_permission"]
    R --> S["service.py<br/>(règles métier)"]
    S --> Rep["repository.py"]
    S --> M["models.py"]
    S --> A["audit"]
    S --> N["notifications"]
    Rep --> M
    M --> DB[("PostgreSQL")]
```

Les dépendances vont toujours des routes vers les services, puis vers les modèles. Aucun service n'importe un routeur.

## Frontend (`frontend/src`)

| Dossier | Contenu |
|---|---|
| `components/ui` | Système de composants accessibles (boutons, champs, OTP, dialogues, menus, tableaux, toasts…) |
| `components/layout` | Mise en page des écrans d'authentification et coque de l'application (menu supérieur filtré par permissions) |
| `features/auth` | Connexion, inscription, MFA, récupération, réinitialisation, invitations, pages d'état |
| `features/account` | Profil, photo, sécurité, appareils, notifications, profil professionnel |
| `features/admin` | Tableau de bord, utilisateurs, invitations, rôles, permissions, audit, politique |
| `features/legal` | Pages juridiques publiques, demande d'acceptation, informations légales du compte, administration des versions |
| `lib` | Client HTTP (`api.ts`), contexte d'authentification (`auth.tsx`), schémas Zod (`validation.ts`), formatage, animations GSAP (`motion.ts`) |
| `routes` | Routeur et gardes (`RequireAuth`, `RequirePermission`, `RequireKind`, `GuestOnly`) |

Les données serveur passent par TanStack Query. Les formulaires utilisent React Hook Form et Zod, avec les mêmes règles que le backend. Le backend reste toutefois la seule autorité : ses erreurs de champ (`fields`) sont reportées sur les champs du formulaire.

## Choix structurants

- **Même origine.** En production comme en développement (proxy Vite), l'API est servie sous `/api` : pas de CORS ouvert, et le cookie de renouvellement peut être `SameSite=Strict`.
- **Jeton d'accès en mémoire.** Il n'est jamais stocké dans `localStorage` ni dans `sessionStorage`. Une règle ESLint interdit d'ailleurs `localStorage` dans le code. La session survit au rechargement grâce au cookie HttpOnly.
- **PostgreSQL partout.** Les tests d'intégration s'exécutent sur une vraie base PostgreSQL, jamais sur SQLite. La limitation de débit est elle aussi persistée en base : elle fonctionne avec plusieurs processus et ne demande pas de Redis.
- **Connexions PostgreSQL bornées.** Chaque processus de l'API traite au plus 20 requêtes en base à la fois ; les suivantes attendent leur tour sans occuper de fil d'exécution. Sans cette limite, l'API se bloquait à 100 utilisateurs. Docker lance 4 processus (`WEB_CONCURRENCY`).
- **Dates de Madagascar.** Les instants sont stockés en UTC ; la date du jour (échéances, validité, statistiques) est celle de Madagascar (`clock.today()`).
- **Suppression logique.** Un compte désactivé reste en base (`deleted_at`), parce que les projets et les devis qui lui sont liés doivent être conservés.
- **Aucun compte par défaut.** Le seed crée les rôles et les permissions ; un administrateur ne peut être créé que par `make create-admin`, avec un mot de passe saisi au clavier.
