#!/usr/bin/env bash
# Parcours complet des CGU en local, sur une base séparée (iolty_parcours).
#   scripts/parcours-cgu.sh          démarre (Ctrl+C pour arrêter)
#   scripts/parcours-cgu.sh --reset  efface cette base de démonstration, puis démarre
set -euo pipefail
cd "$(dirname "$0")/.."
ROOT=$PWD
DB=iolty_parcours
WEB=http://127.0.0.1:5190   # et non localhost : cookies séparés de « make web »

main_url=$(grep '^DATABASE_URL=' backend/.env | cut -d= -f2-)
export DATABASE_URL="${main_url%/*}/$DB"
export ENVIRONMENT=development FRONTEND_URL=$WEB CORS_ORIGINS="[\"$WEB\"]" COOKIE_SECURE=false
export UPLOAD_DIR="$ROOT/data/parcours-uploads" PARCOURS_ACCOUNTS="$ROOT/parcours.env.local"
export VITE_API_PROXY=http://127.0.0.1:8020
mkdir -p "$UPLOAD_DIR"

psql_db() { docker compose exec -T db sh -c 'psql -v ON_ERROR_STOP=1 -U "$POSTGRES_USER" -d postgres -tAc "$1"' sh "$1"; }
docker compose up -d --wait db mailpit >/dev/null 2>&1
if [[ "${1:-}" == --reset ]]; then
  psql_db "DROP DATABASE IF EXISTS $DB WITH (FORCE)" >/dev/null
  rm -f "$PARCOURS_ACCOUNTS"
fi
[[ $(psql_db "SELECT 1 FROM pg_database WHERE datname = '$DB'") == 1 ]] || psql_db "CREATE DATABASE $DB" >/dev/null

(cd backend && .venv/bin/alembic upgrade head >/dev/null 2>&1 && .venv/bin/python -m qa.parcours)
(cd frontend && npx vite build --outDir ../data/parcours-web --emptyOutDir --logLevel error)

trap 'kill $(jobs -p) 2>/dev/null' EXIT
(cd backend && exec .venv/bin/uvicorn app.main:app --host 127.0.0.1 --port 8020 --log-level warning) &
(cd frontend && exec node_modules/.bin/vite preview --outDir ../data/parcours-web --host 127.0.0.1 --port 5190 --strictPort --logLevel error) &

echo "Interface : $WEB"
echo "Emails    : http://localhost:8025"
echo "Comptes   : $PARCOURS_ACCOUNTS"
wait -n
