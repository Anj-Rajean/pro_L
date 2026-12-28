# IOLTY — commandes courantes. `make help` liste les cibles.
# Prérequis : Docker, Python 3.12, Node 22. Copier .env.example → .env et backend/.env.example → backend/.env.

SHELL := /bin/bash
.DEFAULT_GOAL := help

PY     := backend/.venv/bin/python
VENV   := backend/.venv/bin
NPM    := npm --prefix frontend

.PHONY: help install up down migrate seed api web dev \
        create-admin demo parcours-cgu lint format typecheck test test-back test-front coverage e2e e2e-all \
        audit security build stack stack-down purge ci clean ml-install ml-test ml-data

help: ## Afficher cette aide
	@grep -E '^[a-zA-Z_-]+:.*?## ' $(MAKEFILE_LIST) | awk 'BEGIN{FS=":.*?## "}{printf "  \033[1m%-12s\033[0m %s\n",$$1,$$2}'

# --- Installation -----------------------------------------------------------------------------

install: ## Installer les dépendances backend (venv) et frontend
	python3.12 -m venv backend/.venv
	$(VENV)/pip install -r backend/requirements.lock -e backend
	$(NPM) ci

# --- Environnement local ----------------------------------------------------------------------

up: ## Démarrer PostgreSQL et Mailpit (http://localhost:8025)
	docker compose up -d --wait db mailpit

down: ## Arrêter les services Docker (les données sont conservées)
	docker compose down

migrate: ## Appliquer les migrations Alembic
	cd backend && .venv/bin/alembic upgrade head

seed: ## Seed idempotent : permissions, rôles système, politique de sécurité
	cd backend && .venv/bin/python -m app.seed

create-admin: ## Créer un administrateur (mot de passe saisi au clavier) : make create-admin EMAIL=… FIRST=… LAST=…
	@test -n "$(EMAIL)" -a -n "$(FIRST)" -a -n "$(LAST)" || { echo "Usage : make create-admin EMAIL=a@exemple.mg FIRST=Prénom LAST=Nom"; exit 2; }
	cd backend && .venv/bin/python -m app.cli create-admin --email "$(EMAIL)" --first-name "$(FIRST)" --last-name "$(LAST)"

demo: ## Comptes de démonstration client et ingénieur (hors production, mots de passe aléatoires affichés une fois)
	cd backend && .venv/bin/python -m app.cli demo

parcours-cgu: ## Parcours complet des CGU sur une base séparée (http://127.0.0.1:5190) ; ARGS=--reset pour repartir de zéro
	scripts/parcours-cgu.sh $(ARGS)

api: ## Lancer l'API en développement (http://127.0.0.1:8000/docs)
	cd backend && .venv/bin/uvicorn app.main:app --reload --host 127.0.0.1 --port 8000

web: ## Lancer l'interface en développement (http://localhost:5173)
	$(NPM) run dev

dev: up migrate seed ## Préparer l'environnement complet de développement
	@echo "Lancer ensuite « make api » et « make web » dans deux terminaux."

# --- Qualité ----------------------------------------------------------------------------------

lint: ## Ruff + ESLint + Prettier (vérification)
	cd backend && .venv/bin/ruff check . && .venv/bin/ruff format --check .
	$(NPM) run lint
	$(NPM) run format:check

format: ## Formater le code (Ruff, Prettier)
	cd backend && .venv/bin/ruff check --fix . && .venv/bin/ruff format .
	$(NPM) run format

typecheck: ## mypy + TypeScript strict
	cd backend && .venv/bin/mypy app
	$(NPM) run typecheck

test-back: ## Tests backend sur PostgreSQL réel, couverture ≥ 90 % (95 % auth/MFA/RBAC)
	cd backend && .venv/bin/pytest --cov=app --cov-report=term --cov-report=xml
	cd backend && .venv/bin/coverage report --include='app/auth/*,app/mfa/*,app/rbac/*' --fail-under=95 --skip-covered

test-front: ## Tests unitaires et de composants frontend (Vitest), avec seuils de couverture
	$(NPM) run test:coverage

test: test-back test-front ## Tous les tests unitaires et d'intégration

e2e: ## Parcours Playwright (Chromium) contre l'API et Mailpit locaux
	cd frontend && npx playwright test

e2e-all: ## Parcours Playwright sur Chromium, Firefox et WebKit
	cd frontend && E2E_BROWSERS=chromium,firefox,webkit npx playwright test

# --- Données d'entraînement ML (ml/) -----------------------------------------------------------

# Taux INR→MGA du 04/12/2026 : BFM (USD 4 607,06 Ar, 02/12/2026) ÷ RBI/FBIL (93,0431 INR/USD, 04/12/2026).
INR_MGA     ?= 49.5153
RATE_SOURCE ?= BFM (USD, 02/12/2026) ÷ RBI/FBIL (USD, 04/12/2026)
RATE_DATE   ?= 2026-12-04
ROWS        ?= 5000

ml-install: ## Créer l'environnement Python de ml/
	python3 -m venv ml/.venv && ml/.venv/bin/pip install -q -r ml/requirements.txt

ml-test: ## Tests de la préparation des données ML
	cd ml && .venv/bin/python -m pytest -q

ml-data: ## Générer le classeur, les CSV et un dossier par modèle (lit MLdata/)
	cd ml && .venv/bin/python src/build_datasets.py --mldata ../MLdata --out data/processed \
		--inr-mga $(INR_MGA) --rate-source "$(RATE_SOURCE)" --rate-date $(RATE_DATE) --rows $(ROWS)

ml-train: ## Réentraîner ML05 à ML07, puis réinstaller les modèles recalés (après ml-data)
	cd ml && ../backend/.venv/bin/python src/train_task_models.py --out ../models/ml_complet
	cd ml_amelioration/entrainement && ../../backend/.venv/bin/python installer.py

audit: ## Vulnérabilités connues des dépendances
	cd backend && .venv/bin/pip-audit -r requirements.prod.lock
	$(NPM) audit --audit-level=moderate

security: audit ## Analyse statique (bandit) et recherche de secrets (gitleaks si installé)
	cd backend && .venv/bin/bandit -q -r app
	@command -v gitleaks >/dev/null && gitleaks detect --no-banner --redact || echo "gitleaks non installé : vérification faite en CI."

# --- Build et pile complète -------------------------------------------------------------------

build: ## Construire l'interface de production
	$(NPM) run build

stack: ## Pile complète conteneurisée (Caddy + API + PostgreSQL + Mailpit) sur http://localhost:8080
	docker compose --profile full up -d --build --wait

stack-down: ## Arrêter la pile complète
	docker compose --profile full down

purge: ## Appliquer la politique de conservation des données techniques
	cd backend && .venv/bin/python -m app.cli purge

ci: lint typecheck security test build ## Reproduire localement les vérifications de la CI (hors E2E)

clean: ## Supprimer caches et rapports générés
	rm -rf backend/.pytest_cache backend/.ruff_cache backend/.mypy_cache backend/htmlcov backend/coverage.xml backend/.coverage
	rm -rf frontend/dist frontend/coverage frontend/test-results frontend/playwright-report
