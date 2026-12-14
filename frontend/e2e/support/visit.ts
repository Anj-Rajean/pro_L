import { execFileSync } from 'node:child_process'
import { join } from 'node:path'

/**
 * Fixture historique réservée aux comptes générés par ces tests E2E locaux.
 * Simule le temps écoulé sans modifier l'horloge de l'application utilisée par le développeur.
 */
export function elapsedVisitForTest(requestId: string) {
  const backend = process.env.E2E_BACKEND_DIR ?? join(import.meta.dirname, '../../../backend')
  execFileSync(
    join(backend, '.venv/bin/python'),
    [
      '-c',
      `
import sys
from datetime import datetime, time, timedelta
from uuid import UUID
from urllib.parse import urlsplit
from app.core import clock
from app.core.config import get_settings
from app.construction import visits
from app.construction.models import ConstructionRequest
from app.db import models
from app.db.session import get_sessionmaker
settings = get_settings()
if settings.environment != 'development' or urlsplit(settings.database_url).hostname not in ('localhost', '127.0.0.1'):
    raise SystemExit('Fixture réservée au développement local.')
with get_sessionmaker()() as db:
    req = db.get(ConstructionRequest, UUID(sys.argv[1]))
    if req is None or not req.client.email.startswith(('client.metier.', 'espace.client.')):
        raise SystemExit('Fixture réservée aux comptes de ces tests E2E.')
    day = clock.today()
    hour = req.visit_planned_at.astimezone(clock.MADAGASCAR).time() if req.visit_planned_at else time(8)
    at = datetime.combine(day, hour, clock.MADAGASCAR)
    while at > clock.utcnow() or not visits.working_day(day):
        day -= timedelta(days=1)
        at = datetime.combine(day, hour, clock.MADAGASCAR)
    req.visit_planned_at = at
    db.commit()
`,
      requestId,
    ],
    { cwd: backend, stdio: ['ignore', 'ignore', 'pipe'] },
  )
}
