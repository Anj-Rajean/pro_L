# AGENTS.md

IOLTY : plateforme de gestion de projets de construction (Madagascar). Monorepo : API FastAPI
(`backend/`), SPA React (`frontend/`), préparation des données ML (`ml/`) et modèles entraînés
(`models/`). Interface, documentation et commentaires en français ; identifiants de code en anglais.
Les livrables `CONCEPTION.md` et `boky*.docx` peuvent décrire une conception obsolète : le code, les
migrations et les tests font foi.

## Commandes

- Prérequis : Docker, Python 3.12, Node 22. `make install`, puis `make dev` (PostgreSQL sur 5434,
  Mailpit sur 8025, migrations et seed). `make api` (8000) et `make web` (5173) dans deux terminaux.
- Deux fichiers d'environnement : `.env` à la racine pour Compose, `backend/.env` pour l'API et les
  tests. Les commandes backend se lancent depuis `backend/` (les cibles Make le font).
- Tests backend : `make up` puis `make test-back`. `TEST_DATABASE_URL` doit viser une vraie base
  PostgreSQL distincte (ex. `iolty_test`), jamais SQLite ni la base de développement : le conftest
  supprime le schéma public. Un test : depuis `backend/`,
  `.venv/bin/pytest tests/test_project_estimates.py -q`.
- Tests frontend : `make test-front` ; un fichier :
  `cd frontend && npx vitest run src/features/ai/ai.test.tsx`. MSW fait échouer toute requête non
  déclarée : ajouter le handler dans `src/test/server.ts` ou dans le test.
- E2E : `make e2e` / `make e2e-all` ; un fichier : `cd frontend && npx playwright test e2e/ai.spec.ts`.
  Playwright réutilise une API déjà sur 8000, dont la limitation de débit casse les inscriptions :
  arrêter `make api` ou utiliser des ports séparés (recette dans `docs/tests.md`). Jamais en production.
- `make ci` = lint, typecheck, sécurité, tests et build, mais pas les E2E. La CI vérifie aussi
  `alembic upgrade` → `downgrade base` → `upgrade` → `downgrade`.
- Seuils de couverture : backend ≥ 90 % (95 % auth/MFA/RBAC) ; frontend ≥ 80 % (90 % auth,
  `components/ui`, `lib`, gardes de routes).
- Données ML : `make ml-install`, `make ml-test`, `make ml-data` (lit `MLdata/`, non versionné,
  écrit `ml/data/processed/`, ignoré). Les tests `test_ai*.py` sont ignorés (`skipif`) si les
  `.joblib` manquent : vérifier `models/ml_complet/` avant de conclure.

## Architecture

- Backend : un paquet par domaine, `router.py` → `service.py` → `repository.py`/`models.py`.
  Les services possèdent les transactions (`commit()` explicite) et n'importent jamais un routeur.
  Enregistrer tout nouveau routeur dans `app/main.py` (préfixe `/api/v1`).
- Tout nouveau modèle ORM doit être importé dans `app/db/models.py`, sinon Alembic ne le voit pas.
  Les tests créent le schéma par migrations : ajouter une révision et garder `downgrade()` valide.
- Toute nouvelle route protégée sur une ressource (`/projects/…`, `/tasks/…`, etc.) doit être
  déclarée dans `backend/tests/test_permissions_matrix.py` : ce test lit l'OpenAPI et échoue sinon.
- PostgreSQL uniquement. Dates métier via `clock.today()` (Madagascar), stockage UTC. Une ressource
  invisible renvoie 404. Permissions via `require_permission`, revérifiées dans les services.
- Frontend : jeton d'accès en mémoire (jamais `localStorage`, interdit par ESLint), cookie HttpOnly
  pour le renouvellement ; TanStack Query, React Hook Form + Zod ; navigation filtrée par permissions.
  Toute page lazy doit être exportée dans `src/routes/pages.ts` et déclarée dans `src/routes/router.tsx`.
- Les E2E créent leur propre administrateur via `app.cli create-admin` ; aucun compte par défaut.
  Les commandes QA (`backend/qa`) refusent une base dont le nom ne finit pas par `_qa`.

## Prédictions et planning (ML04–ML07)

- Modèles dans `models/ml_complet/` par défaut ; `ML_MODELS_DIR` surcharge (`/opt/models` dans
  l'image Docker). Chargés par `app/ai/predictor.py` avec scikit-learn 1.10.0, LightGBM 4.7.0 et
  xgboost 3.4.1. Modèle absent/illisible → 503 `model_unavailable`, jamais de repli sur des règles.
- `app/ai/router.py` ne fait que calculer (`/ai/stage`, `/ai/task`, `/ai/quantity`,
  `/ai/project`, `/ai/simulation`) :
  aucune tâche, étape ou dépense n'y est créée. Les estimations conservées et appliquées au dossier
  vivent dans `app/projects/estimates.py`, routes `GET/POST /projects/{id}/estimates` et
  `POST /projects/{id}/estimates/{estimate_id}/apply`. La proposition globale de planning
  (`POST /projects/{id}/planning/propose`) reste un flux distinct.
- ML04 = durée d'étape (comparaison avec le planning, jamais répartie entre les tâches) ; ML05 =
  main-d'œuvre ; ML06 = matériaux ; ML07 = quantité
  (formules de métier, `app/ai/quantities.py`). Réentraînement : `make ml-train`, qui se termine par
  `ml_amelioration/entrainement/installer.py` (recale ML03, ML04, ML05, ML06, ML07 et le modèle relationnel).
  ML04 reprend aussi le délai du contrat (`start_date`, `contract_end_date`) et l'effectif prévu des tâches
  quand ils sont connus, sans les demander.
  Au-delà de 20 % d'écart, l'UI ouvre le métré avant ML07. Préremplir les informations connues du projet (surface, région,
  niveaux, dates, effectif) et ne demander que les entrées ML manquantes.
- L'écart habituel affiché avec une estimation vient de `models/ml_complet/evaluation.json`, écrit par
  `ml_amelioration/entrainement/evaluer.py` : ne pas le recopier dans le code. Fichier absent → rien n'est affiché.
- Métré du plan (`app/ai/takeoff.py`) et rendement saisi (`daily_output`) sont des calculs demandés par
  l'ingénieur, présentés comme tels : jamais un repli automatique quand ML05 ou ML07 manque.
- Lecture réservée à l'ingénieur responsable ou à `projects.read_all`. Création : `tasks.create`.
  Application : `tasks.update` + `predictions.validate`, en une transaction. Refus 409 si la tâche a
  commencé, possède des sous-tâches, est déjà appliquée ou si son instantané a changé
  (`estimate_stale`) ; une estimation d'étape ne s'applique pas. Conserver quantités réelles, prix,
  notes et avancement, et réutiliser une ligne de matériau existante (même nom + unité) au lieu d'en
  créer une seconde.
- Chaque estimation conserve paramètres, résultat, version du modèle (empreinte du fichier), auteur
  et décision. Un projet annulé ou verrouillé reste en lecture seule. Après application, proposer
  explicitement `POST /projects/{id}/planning/recalculate` ; ne jamais déplacer les dates en silence.
- UI : `/outils-ia` redirige vers `/projets` ; les boutons « Estimer cette tâche/étape » et
  l'historique sont dans Projet → Planning (`features/planning/ProjectEstimates.tsx`,
  `EstimateForms.tsx`). L'écran confronte valeurs actuelles et proposées, laisse l'ingénieur
  ajuster/choisir puis confirmer, et ne modifie rien avant validation. La page publique d'estimation
  reste `/simulation/ia`.
- `docs/modules-metier.md` décrit les règles RG mais peut être en retard sur les derniers endpoints :
  vérifier `app/projects/router.py` et les tests. Tests dédiés :
  `backend/tests/test_project_estimates.py` (application, instantané obsolète, permissions,
  doublons), `frontend/src/features/ai/ai.test.tsx` (formulaires, redirection) et
  `frontend/e2e/ai.spec.ts` (parcours réel).

## Conventions

- Messages d'erreur, UI et documentation en français ; codes d'erreur API stables
  (`estimate_stale`, `task_started`, `model_unavailable`…). Les schémas Pydantic d'entrée utilisent
  `extra="forbid"`.
- Avant de pousser : `make format`, `make ci`, puis les E2E concernés. Ne jamais affaiblir un test
  pour masquer un défaut. Les changements de modules métier vont sur `feature/modules-metier` ;
  la CI ne se déclenche que sur `main` et les PR.
- Ne jamais committer `.env`, `*.env.local`, `comptes-dev.local/`, `test.md`, des secrets, ni les
  artefacts (`dist/`, `coverage/`, `uploads/`, `MLdata/`, `ml/data/processed/`).
