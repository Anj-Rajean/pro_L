# IOLTY — gestion des utilisateurs

IOLTY est une plateforme web de simulation, de gestion et de suivi de projets de construction de maisons individuelles à Madagascar. Ce dépôt contient son **module de gestion des utilisateurs** :

- inscription, vérification de l'adresse email, connexion ;
- double authentification TOTP et codes de récupération ;
- sessions révocables ;
- rôles et permissions modifiables ;
- invitations des ingénieurs et des administrateurs ;
- administration des comptes, journal d'audit et politique de sécurité.

| Acteur | Accès |
|---|---|
| Visiteur | Pages publiques, inscription (compte client), connexion, mot de passe oublié |
| Client | Son profil, sa sécurité (mot de passe, MFA facultative, appareils), ses notifications |
| Ingénieur | Idem, plus son profil professionnel et sa disponibilité. MFA obligatoire, arrivée sur invitation |
| Administrateur | Comptes, invitations, rôles, matrice des permissions, audit, statistiques, politique. MFA obligatoire |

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
  app/            API FastAPI : core, auth, mfa, users, rbac, admin, invitations, audit, notifications, policy
  alembic/        migrations
  tests/          160 tests (unitaires, intégration, sécurité, concurrence) sur PostgreSQL
frontend/
  src/            interface React (components/ui, features/{auth,account,admin,home}, lib, routes)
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
| [API](docs/api.md) | Format des erreurs, liste des 61 routes et des accès requis |
| [Tests](docs/tests.md) | Stratégie, commandes, résultats mesurés |
| [Déploiement](docs/deploiement.md) | Images, variables d'environnement, mise en production, sauvegardes |
| [Design system](docs/design-system.md) | Jetons, composants, accessibilité, écrans |
| [Rapport final](docs/rapport-final.md) | Bilan du module, chiffres vérifiés, limites |

La conception d'origine (cahier des charges) se trouve dans `docs/superpowers/specs/`.

## État

Les résultats mesurés figurent dans [docs/tests.md](docs/tests.md#résultats-mesurés) :

- backend : 160 tests, 96 % de couverture ;
- frontend : 140 tests, 92 % de couverture ;
- E2E : 22 parcours sur Chromium et Firefox.

Les modules métier (simulations, demandes, devis, projets, planification) ne font pas partie de ce module. Leurs permissions sont toutefois déjà déclarées dans la matrice.
