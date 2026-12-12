# Dans IOLTY, le même environnement Python peut servir aux deux applications.
# Un dossier autonome peut installer ses dépendances avec make install.
PYTHON := $(firstword $(wildcard backend/.venv/bin/python ../backend/.venv/bin/python))
PYTHON := $(if $(PYTHON),$(abspath $(PYTHON)),python3)

.PHONY: install build run api web test browser
install:
	python3 -m venv backend/.venv
	backend/.venv/bin/python -m pip install -r backend/requirements.txt
	cd frontend && npm ci

build:
	cd frontend && npm run build

run: build
	cd backend && $(PYTHON) -m uvicorn app.main:app --host 127.0.0.1 --port 8010

api:
	cd backend && $(PYTHON) -m uvicorn app.main:app --reload --port 8010

web:
	cd frontend && npm run dev

test:
	cd backend && $(PYTHON) -m pytest -q

browser: build
	cd frontend && TODO_PYTHON=$(PYTHON) npx playwright test
