# Tests

## Stratégie

| Niveau | Outils | Où | Base de données |
|---|---|---|---|
| Unitaires (backend) | Pytest | `backend/tests/test_units.py`, `test_infrastructure.py` | Aucune ou PostgreSQL |
| Intégration (API) | Pytest + client HTTPX de FastAPI | `test_auth_flow.py`, `test_mfa.py`, `test_profile.py`, `test_admin*.py`, `test_cli.py` | **PostgreSQL réel** (`iolty_test`), jamais SQLite |
| Base de données | Pytest + SQLAlchemy | `test_database.py` (contraintes, migrations aller-retour, concurrence) | PostgreSQL réel |
| Sécurité | Pytest | `test_security.py` (voir [securite.md](securite.md#tests-de-sécurité)) | PostgreSQL réel |
| Composants et pages (frontend) | Vitest, React Testing Library, MSW | `frontend/src/**/*.test.ts(x)` | API simulée par MSW (toute requête non prévue fait échouer le test) |
| Bout en bout | Playwright | `frontend/e2e/*.spec.ts` | API réelle, PostgreSQL et **Mailpit** (les liens reçus par email sont réellement suivis) |

Chaque test backend s'exécute dans une transaction annulée à la fin, ce qui garantit l'isolation sans recréer la base. Le schéma est créé par les **migrations Alembic**, comme en production. Les tests de concurrence utilisent de vraies connexions parallèles.

## Lancer les tests

```bash
make up            # PostgreSQL + Mailpit (la base iolty_test est créée au premier démarrage)
make test-back     # pytest + couverture (échoue sous 90 %, et sous 95 % pour auth/MFA/RBAC)
make test-front    # vitest + couverture (échoue sous 80 %, et sous 90 % pour les composants critiques)
make e2e           # Playwright sur Chromium (démarre l'API et Vite si besoin)
make e2e-all       # Chromium, Firefox et WebKit
make ci            # lint, types, sécurité, tests et build, comme la CI (hors E2E)
```

Les tests E2E créent un administrateur unique à chaque exécution, avec la commande officielle `create-admin` et un mot de passe aléatoire. Ils n'utilisent donc **aucun compte par défaut**. Pour viser la pile conteneurisée plutôt que les serveurs de développement :

```bash
RATE_LIMIT_ENABLED=false make stack
E2E_BASE_URL=http://localhost:8080 make e2e
```

> WebKit nécessite des bibliothèques système. Sur Ubuntu : `sudo npx playwright install-deps webkit` (dont `libavif16`).
> Ne lancez jamais ces tests contre un environnement de production : ils créent des comptes et désactivent la limitation de débit.

## Résultats mesurés

Résultats relevés le 6 décembre 2026 sur le poste de développement (PostgreSQL 16 dans Docker, Node 22, Python 3.12) :

| Suite | Résultat | Couverture |
|---|---|---|
| Backend (pytest) | **160 tests réussis** | **96,2 %** des instructions et branches ; auth + MFA + RBAC : **95,4 %** |
| Frontend (Vitest) | **140 tests réussis** (14 fichiers) | **92,5 %** des instructions (lignes : 94,6 %) ; `components/ui` 97,7 %, `features/auth` 93,1 %, `lib` 95,3 %, `routes` 90 % |
| E2E Playwright, serveurs de développement | **22 parcours réussis** (11 × Chromium, 11 × Firefox) | — |
| E2E Playwright, pile Docker (Caddy, CSP stricte, cookies `Secure`) | **22 parcours réussis** (Chromium, Firefox) | — |
| E2E WebKit | **Non exécuté localement** (bibliothèque `libavif16` absente du poste) ; prévu dans la CI | — |
| Lint et types | Ruff, mypy strict, ESLint (dont jsx-a11y), Prettier, `tsc` strict : 0 erreur | — |
| Audits | Bandit : 0 problème ; pip-audit : aucune vulnérabilité connue ; npm audit : 0 vulnérabilité | — |

## Parcours E2E

| Fichier | Parcours |
|---|---|
| `auth.spec.ts` | Inscription, email de vérification (Mailpit), connexion, profil, téléphone malgache, photo de profil (image réelle puis faux PNG refusé), déconnexion ; validation des saisies avant envoi ; identifiants invalides (message générique) ; mot de passe oublié et réinitialisation par email ; un client ne peut pas ouvrir l'administration |
| `mfa-admin.spec.ts` | Activation de la MFA par un client puis connexion avec code TOTP, code faux refusé, code de récupération ; enrôlement MFA obligatoire d'un administrateur ; invitation d'un ingénieur, acceptation, enrôlement MFA, profil professionnel ; suspension par l'administrateur ; journal d'audit et matrice des permissions verrouillée |
| `responsive.spec.ts` | Écrans client et administration à 390, 768, 1440 et 1920 px : aucun défilement horizontal ; captures facultatives (`E2E_SCREENSHOTS=1`) |

Les codes TOTP sont calculés par le test à partir du secret affiché (`e2e/support/totp.ts`). Le test respecte l'anti-rejeu du serveur et attend le pas suivant quand un code vient d'être utilisé.

## Règles

- Un test ne doit jamais être affaibli pour masquer une erreur. Si un test révèle un défaut, on corrige le code. Plusieurs défauts réels ont été trouvés ainsi : saisie collée tronquée dans le champ OTP, image PNG corrompue provoquant une erreur 500, dossier de photos non inscriptible dans le conteneur, ordre instable de l'historique de connexion, journaux de l'application désactivés par Alembic.
- Toute requête réseau non prévue dans un test frontend fait échouer le test (`onUnhandledFrame: 'error'`).
- Les données de test utilisent des adresses `@exemple.mg` ou `@iolty.mg`, et les mots de passe de test ne servent nulle part ailleurs.
