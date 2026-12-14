import { execFileSync } from 'node:child_process'
import { randomBytes } from 'node:crypto'
import { rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

export const ADMIN_FILE = join(import.meta.dirname, '.admin.json')

/** Crée un administrateur unique pour cette exécution, via la commande officielle (aucun mot de passe par défaut). */
export default async function globalSetup() {
  // Vérifier le collecteur avant la création du compte et les inscriptions.
  const mailpit = process.env.MAILPIT_URL ?? 'http://localhost:8025'
  const info = await fetch(`${mailpit}/api/v1/info`, { signal: AbortSignal.timeout(5000) })
  if (!info.ok) throw new Error(`Mailpit indisponible (HTTP ${info.status})`)
  const backend = process.env.E2E_BACKEND_DIR ?? join(import.meta.dirname, '../../backend')
  const id = randomBytes(4).toString('hex')
  const email = `admin.e2e.${id}@iolty.mg`
  const password = `Admin-${randomBytes(9).toString('base64url')}7a`
  // setsid : sans terminal de contrôle, getpass lit le mot de passe sur l'entrée standard.
  execFileSync(
    'setsid',
    [
      join(backend, '.venv/bin/python'),
      '-m',
      'app.cli',
      'create-admin',
      '--email',
      email,
      '--first-name',
      'Admin',
      '--last-name',
      'Test',
    ],
    {
      cwd: backend,
      input: `${password}\n${password}\n`,
      stdio: ['pipe', 'ignore', 'inherit'],
    },
  )
  rmSync(join(import.meta.dirname, '.totp-steps.json'), { force: true })
  writeFileSync(ADMIN_FILE, JSON.stringify({ email, password }), { mode: 0o600 })
  return () => {
    rmSync(ADMIN_FILE, { force: true })
    rmSync(join(import.meta.dirname, '.totp-steps.json'), { force: true })
  }
}
