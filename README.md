# IOLTY

[**Soutenance du 20 janvier 2027**](nancy/soutenance/README.md) · Mémoire, présentation, 24 questions du jury et vérifications reproductibles.

IOLTY est une plateforme web de simulation, de gestion et de suivi de projets de construction de maisons individuelles à Madagascar. Ce dépôt contient :

**Les modules métier** ([détail](docs/modules-metier.md)) :

- simulation de construction, ouverte aux visiteurs ;
- demandes de construction, affectation à un ingénieur, études techniques ;
- devis versionnés, accepter, refuser ou réviser, export PDF ;
- projets : étapes, tâches, dépendances, avancement, photos, matériaux, réception, clôture ;
- prédiction : planning proposé et validé par l'ingénieur, modèle de régression entraînable.

**Le module de gestion des utilisateurs** :

- inscription, vérification de l'adresse email, connexion ;
- double authentification TOTP et codes de récupération ;
- connexion avec Google (facultative, MFA conservée) ;
- sessions révocables ;
- export des données personnelles et suppression du compte (anonymisation) ;
- rôles et permissions modifiables ;
- invitations des ingénieurs et des administrateurs ;
- administration des comptes, journal d'audit et politique de sécurité.

| Acteur | Accès |
|---|---|
| Visiteur | Pages publiques, inscription (compte client), connexion, mot de passe oublié |
| Client | Simulations, demandes, réponse aux devis, suivi et réception de son chantier ; son profil et sa sécurité (MFA facultative) |
| Ingénieur | Études, devis, planification et suivi des projets qui lui sont affectés, validation des prédictions ; profil professionnel. MFA obligatoire, arrivée sur invitation |
| Administrateur | Affectation des demandes, supervision des projets, référentiel d'estimation, modèles, prestations ; comptes, invitations, rôles, permissions, audit, politique. MFA obligatoire |

## Pile technique

- **Backend** : Python 3.12, FastAPI, SQLAlchemy 2, Pydantic v2, Alembic, PostgreSQL 16 (psycopg 3), Argon2id, JWT, TOTP (pyotp), AES-GCM.
- **Frontend** : React 19, TypeScript strict, Vite, Tailwind CSS 4, TanStack Query, React Router, React Hook Form, Zod, Lucide.
- **Tests** : Pytest et HTTPX sur PostgreSQL réel, Vitest, React Testing Library et MSW, Playwright avec Mailpit.
- **Outillage** : Docker Compose, Caddy, Makefile, GitHub Actions, Ruff, mypy, ESLint, Prettier, Bandit, pip-audit, npm audit, gitleaks.

## Démarrage rapide (développement)

Prérequis : Docker, Python 3.12, Node 22 et `make`.

```bash
cp .env.example .env                    # choisir POSTGRES_PASSWORD
cp backend/.env.example backend/.env    # même mot de passe dans les URL, puis générer JWT_SECRET et MFA_ENCRYPTION_KEY
make install                            # venv Python + dépendances npm
make dev                                # PostgreSQL + Mailpit, migrations, seed
make create-admin EMAIL=admin@exemple.mg FIRST=Prénom LAST=Nom   # mot de passe saisi au clavier
make api                                # terminal 1 : http://127.0.0.1:8000/docs
make web                                # terminal 2 : http://localhost:5173
```

Les emails (vérification, invitations, réinitialisation) sont visibles dans Mailpit : http://localhost:8025.

**Aucun compte n'existe par défaut**, et aucun mot de passe n'est écrit dans le code. Le premier administrateur se crée uniquement avec `make create-admin` ; la double authentification lui sera demandée à la première connexion.

Pour une démonstration, `make demo` crée un client et un ingénieur de test. La commande est refusée en production ; les mots de passe sont aléatoires et ne s'affichent qu'une fois.

Pour montrer le parcours des conditions d'utilisation, `make parcours-cgu` lance l'application sur une base séparée où elles sont publiées (voir `docs/legal/IMPLEMENTATION.md`).

Pile complète conteneurisée (Caddy, CSP stricte, mode production) : `make stack`, puis http://localhost:8080. Voir [docs/deploiement.md](docs/deploiement.md).

## Commandes

`make help` liste toutes les cibles. Les principales :

| Commande | Effet |
|---|---|
| `make test` | Tests backend et frontend, avec seuils de couverture |
| `make e2e` / `make e2e-all` | Parcours Playwright (Chromium / les trois navigateurs) |
| `make lint`, `make typecheck`, `make security` | Qualité, types, Bandit, audits de dépendances, gitleaks |
| `make ci` | Les vérifications de la CI, en local |
| `make purge` | Politique de conservation des données techniques |

## Structure

```
backend/
  app/            API FastAPI : core, auth, mfa, users, rbac, admin, invitations, audit, notifications, policy, estimation, construction, quotes, projects
  alembic/        migrations
  tests/          211 tests (unitaires, intégration, sécurité, concurrence, parcours métier) sur PostgreSQL
frontend/
  src/            interface React (components/ui, features/{auth,account,admin,home,business,simulation,demands,quotes,projects}, lib, routes)
  e2e/            parcours Playwright contre l'API réelle et Mailpit
  deploy/         configuration Caddy (CSP, en-têtes, proxy /api)
docs/             documentation technique (ci-dessous)
.github/workflows CI : sécurité, qualité, tests, E2E, images Docker
```

## Documentation

| Document | Contenu |
|---|---|
| [Architecture](docs/architecture.md) | Composants, découpage en couches, choix structurants |
| [Authentification](docs/authentification.md) | Jetons, cookies, inscription, connexion, renouvellement, réinitialisation (diagrammes de séquence) |
| [MFA](docs/mfa.md) | TOTP, enrôlement, récupération, réinitialisation par un administrateur |
| [Base de données](docs/base-de-donnees.md) | Modèle relationnel, contraintes, seed, conservation |
| [Permissions](docs/permissions.md) | RBAC, matrice rôles × permissions, garde-fous contre l'élévation de privilèges |
| [Sécurité](docs/securite.md) | OWASP Top 10, limitation de débit, en-têtes, fichiers, journalisation |
| [Modules métier](docs/modules-metier.md) | Règles de gestion RG02–RG17, estimation et prédiction, routes et écrans métier |
| [API](docs/api.md) | Format des erreurs, routes de la gestion des utilisateurs et accès requis |
| [Documents juridiques](docs/legal/IMPLEMENTATION.md) | Conditions d'utilisation : versions, acceptations, consentements, publication |
| [Tests](docs/tests.md) | Stratégie, commandes, résultats mesurés |
| [Déploiement](docs/deploiement.md) | Images, variables d'environnement, mise en production, sauvegardes |
| [Design system](docs/design-system.md) | Jetons, composants, accessibilité, écrans |
| [Rapport final](docs/rapport-final.md) | Bilan du module, chiffres vérifiés, limites |
| [Données ML](ml/README.md) | Données d'entraînement ML01–ML06 : sources, corrections motivées, un dossier par modèle |

La conception d'origine (cahier des charges) se trouve dans `docs/superpowers/specs/`.

## État

Les résultats mesurés figurent dans [docs/tests.md](docs/tests.md#résultats-mesurés) :

- backend : 249 tests, 95 % de couverture ;
- frontend : 206 tests, 89 % des instructions et 91 % des lignes couvertes ;
- E2E : 14 parcours réussis sur Chromium et sur Firefox (28 exécutions), dont le parcours métier complet et la suppression de compte ; WebKit non exécuté localement.

La connexion Google est testée avec des réponses de Google simulées ; elle n'a pas été essayée avec de vrais identifiants Google.

Les valeurs du référentiel d'estimation et du catalogue des prestations sont des **valeurs de démonstration**, à ajuster avant tout usage réel (voir [modules-metier.md](docs/modules-metier.md#estimation-et-prédiction)).
