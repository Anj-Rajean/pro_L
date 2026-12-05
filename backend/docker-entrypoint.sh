#!/bin/sh
# Migrations puis seed idempotent (permissions, rôles système, politique) avant le démarrage.
# Aucun compte administrateur n'est créé ici : utiliser `python -m app.cli create-admin`.
set -e
alembic upgrade head
python -m app.seed
exec "$@"
