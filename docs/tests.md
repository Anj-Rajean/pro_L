# Tests

## Stratégie

| Niveau | Outils | Où | Base de données |
|---|---|---|---|
| Unitaires (backend) | Pytest | `backend/tests/test_units.py`, `test_infrastructure.py`, `test_estimation_engine.py` (règles, ridge, validation croisée) | Aucune ou PostgreSQL |
| Intégration (API) | Pytest + client HTTPX de FastAPI | `test_auth_flow.py`, `test_mfa.py`, `test_profile.py`, `test_admin*.py`, `test_cli.py`, `test_simulation.py`, `test_workflow.py` (parcours métier complet et contrôle d'accès) | **PostgreSQL réel** (`iolty_test`), jamais SQLite |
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
>
> Playwright **réutilise** une API déjà lancée sur le port 8000 (par exemple par `make dev`) : sa limitation de débit est alors active, et les inscriptions échouent au-delà de 5 par heure. Arrêtez-la, ou lancez une instance de test à part :
>
> ```bash
> (cd backend && RATE_LIMIT_ENABLED=false FRONTEND_URL=http://localhost:5174 .venv/bin/uvicorn app.main:app --port 8001) &
> (cd frontend && VITE_API_PROXY=http://127.0.0.1:8001 npx vite --port 5174 --bypass-lock) &
> cd frontend && E2E_BASE_URL=http://localhost:5174 E2E_BROWSERS=chromium,firefox npx playwright test
> ```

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

### Mise à jour après les modules métier (6 décembre 2026)

| Suite | Résultat | Couverture |
|---|---|---|
| Backend (pytest) | **211 tests réussis** (dont 51 pour les modules métier) | **95,0 %** au total (seuil 90 %) |
| Frontend (Vitest) | **183 tests réussis** (19 fichiers) | **89,3 %** des instructions, **91,2 %** des lignes ; `components/ui` 97,7 %, `lib` 94,3 %, `routes` 91,9 % |
| E2E Playwright, serveurs de développement, Chromium | **13 parcours réussis** (dont les 2 de `business.spec.ts`) | — |
| E2E Firefox | `business.spec.ts` : **2 réussis** ; les autres fichiers n'ont pas été relancés sur Firefox après les modules métier | — |
| E2E WebKit | **Non exécuté localement** (dépendances système absentes) | — |
| E2E sur la pile Docker | **Non relancé** après les modules métier | — |
| `make ci` | Lint, types, Bandit, pip-audit, npm audit, tests et build : **réussi** | — |

### Mise à jour après PDF, Google et données personnelles (6 décembre 2026)

| Suite | Résultat | Couverture |
|---|---|---|
| Backend (pytest) | **249 tests réussis** (dont `test_quote_pdf.py`, `test_google.py`, `test_privacy.py`) | **95,2 %** au total (seuil 90 %) ; auth + MFA + RBAC au-dessus du seuil de 95 % |
| Frontend (Vitest) | **206 tests réussis** (21 fichiers) | **89,5 %** des instructions, **91,3 %** des lignes |
| E2E Playwright, serveurs de développement | **28 exécutions réussies** : les 14 parcours sur Chromium et sur Firefox | — |
| E2E WebKit | **Non exécuté localement** | — |
| E2E sur la pile Docker | **Non relancé** | — |
| `make ci` | **Réussi** | — |

La connexion Google est testée avec un échange de code simulé et des jetons d'identité signés par une clé RSA générée pendant le test : le code de vérification (signature, émetteur, audience, nonce, expiration) est exécuté, mais **aucun échange avec les vrais serveurs de Google** n'a eu lieu.

### Mise à jour après l'audit QA (7 décembre 2026)

| Suite | Résultat | Couverture |
|---|---|---|
| Backend (pytest) | **312 tests réussis** | **96 %** |
| Frontend (Vitest) | **243 tests réussis** | **88,7 %** des instructions |
| E2E Playwright | **14 parcours réussis** sur Chromium, Firefox et WebKit | — |

Rapports et preuves : [qa/FINAL_REPORT.md](qa/FINAL_REPORT.md).

Outils QA (`backend/qa`), utilisables seulement sur une base dont le nom finit par `_qa` : `python -m qa.seed` (données déterministes, 180 jours simulés), `python -m qa.measure` (requêtes SQL, accès simultanés, charge) et `python -m qa.verify` (écrans comparés à PostgreSQL, plans d'exécution). `QA_REPORT_DIR=…` avec pytest écrit la matrice des autorisations en CSV.

### Mise à jour après les documents juridiques (7 décembre 2026)

| Suite | Résultat | Couverture |
|---|---|---|
| Backend (pytest) | **347 tests réussis** | **96 %** |
| Frontend (Vitest) | **268 tests réussis** | **89,1 %** des instructions |
| E2E Playwright | **23 tests réussis** sur Chromium, Firefox et WebKit | — |

Détail : [legal/TEST_REPORT.md](legal/TEST_REPORT.md). `legal.spec.ts` publie des documents : il est ignoré sans `E2E_LEGAL=1`, à réserver à une pile jetable.

## Parcours E2E

| Fichier | Parcours |
|---|---|
| `auth.spec.ts` | Inscription, email de vérification (Mailpit), connexion, profil, téléphone malgache, photo de profil (image réelle puis faux PNG refusé), déconnexion ; validation des saisies avant envoi ; identifiants invalides (message générique) ; mot de passe oublié et réinitialisation par email ; un client ne peut pas ouvrir l'administration |
| `mfa-admin.spec.ts` | Activation de la MFA par un client puis connexion avec code TOTP, code faux refusé, code de récupération ; enrôlement MFA obligatoire d'un administrateur ; invitation d'un ingénieur, acceptation, enrôlement MFA, profil professionnel ; suspension par l'administrateur ; journal d'audit et matrice des permissions verrouillée |
| `business.spec.ts` | Simulation publique (bornes validées) ; parcours complet : un client s'inscrit, simule et enregistre, puis dépose une demande pré-remplie. Un administrateur invite un ingénieur et le lui affecte. L'ingénieur réalise et valide l'étude, établit le devis (total calculé) et le transmet. Le client l'accepte, ce qui crée le projet. L'ingénieur rejette une proposition de planning, crée une étape et une tâche, démarre les travaux, saisit 100 % et déclare les travaux achevés. La clôture reste impossible avant la réception par le client, puis l'ingénieur clôture le projet. Le client télécharge aussi le PDF du devis (fichier `DEV-…-V1.pdf` commençant par `%PDF-`) |
| `privacy.spec.ts` | Un client exporte ses données (fichier JSON, aucun secret), puis supprime son compte (mot de passe et « SUPPRIMER ») ; page « Compte supprimé », email de confirmation, session fermée et connexion refusée avec l'ancienne adresse |
| `legal.spec.ts` | Les dix scénarios des conditions d'utilisation : lecture publique, inscription refusée puis acceptée, nouvelle version, acceptation, refus, accord facultatif, accès non autorisé, trois tailles d'écran (`E2E_LEGAL=1` requis) |
| `responsive.spec.ts` | Écrans client et administration à 390, 768, 1440 et 1920 px : aucun défilement horizontal ; captures facultatives (`E2E_SCREENSHOTS=1`) |

Les codes TOTP sont calculés par le test à partir du secret affiché (`e2e/support/totp.ts`). Le test respecte l'anti-rejeu du serveur et attend le pas suivant quand un code vient d'être utilisé.

## Règles

- Un test ne doit jamais être affaibli pour masquer une erreur. Si un test révèle un défaut, on corrige le code. Plusieurs défauts réels ont été trouvés ainsi : saisie collée tronquée dans le champ OTP, image PNG corrompue provoquant une erreur 500, dossier de photos non inscriptible dans le conteneur, ordre instable de l'historique de connexion, journaux de l'application désactivés par Alembic.
- Toute requête réseau non prévue dans un test frontend fait échouer le test (`onUnhandledFrame: 'error'`).
- Les données de test utilisent des adresses `@exemple.mg` ou `@iolty.mg`, et les mots de passe de test ne servent nulle part ailleurs.
