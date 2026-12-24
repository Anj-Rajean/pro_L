import { expect, type Page } from '@playwright/test'
import { randomBytes } from 'node:crypto'
import { readFileSync, writeFileSync } from 'node:fs'

import { ADMIN_FILE } from '../global-setup'
import { linkFrom, waitForEmail } from './mailpit'
import { freshCode } from './totp'

export const PASSWORD = 'Construire-Maison-2026'

export function uniqueEmail(prefix: string): string {
  return `${prefix}.${randomBytes(5).toString('hex')}@iolty.mg`
}

interface AdminFile {
  email: string
  password: string
  /** Secret TOTP, enregistré après l'enrôlement (partagé entre navigateurs d'une même exécution). */
  secret?: string
}

export function adminCredentials(): AdminFile {
  return JSON.parse(readFileSync(ADMIN_FILE, 'utf8')) as AdminFile
}

export async function fillLogin(page: Page, email: string, password: string) {
  await page.goto('/connexion')
  await page.getByLabel('Adresse email').fill(email)
  await page.getByLabel('Mot de passe', { exact: true }).fill(password)
  await page.getByRole('button', { name: 'Se connecter' }).click()
}

/** Coche les conditions à l'inscription ; rien à cocher tant qu'aucune version n'est publiée. */
export async function acceptTerms(page: Page) {
  const box = page.getByRole('checkbox', { name: /J’ai lu et j’accepte/ })
  await expect(box.or(page.getByText(/ne sont pas encore publiées/))).toBeVisible()
  if (await box.isVisible()) await box.check()
}

/** Inscription + vérification de l'adresse via le lien reçu dans Mailpit. */
export async function registerClient(
  page: Page,
  email: string,
  firstName = 'Voahangy',
  lastName = 'Randria',
) {
  await page.goto('/inscription')
  await page.getByLabel('Prénom').fill(firstName)
  await page.getByLabel('Nom', { exact: true }).fill(lastName)
  await page.getByLabel('Adresse email').fill(email)
  await page.getByLabel('Mot de passe', { exact: true }).fill(PASSWORD)
  await page.getByLabel('Confirmation du mot de passe').fill(PASSWORD)
  await acceptTerms(page)
  await page.getByRole('button', { name: 'Créer mon compte' }).click()
  await expect(page.getByRole('heading', { name: 'Vérifiez votre boîte de réception' })).toBeVisible()
  const mail = await waitForEmail(email, /Confirmez/i)
  await page.goto(linkFrom(mail.text, '/verifier-email'))
  await expect(page.getByRole('heading', { name: 'Adresse confirmée' })).toBeVisible()
}

/** Lit la clé secrète affichée pendant l'activation MFA. */
export async function readSecret(page: Page): Promise<string> {
  const raw = await page.getByLabel('Clé secrète').textContent()
  return (raw ?? '').replace(/\s/g, '')
}

export async function typeOtp(page: Page, secret: string) {
  await page.getByLabel('Code à 6 chiffres').fill(await freshCode(secret))
}

/** Connexion admin : enrôlement MFA à la première connexion, code TOTP ensuite. */
export async function loginAdmin(page: Page) {
  const admin = adminCredentials()
  const legalStatus = page.waitForResponse((r) => r.url().endsWith('/users/me/legal/status'))
  await fillLogin(page, admin.email, admin.password)
  const secret = admin.secret
  if (!secret) {
    await expect(page.getByRole('heading', { name: 'Activez la double authentification' })).toBeVisible()
    const s = await readSecret(page)
    writeFileSync(ADMIN_FILE, JSON.stringify({ ...admin, secret: s }), { mode: 0o600 })
    await typeOtp(page, s)
    await expect(page.getByRole('heading', { name: 'Conservez vos codes de récupération' })).toBeVisible()
    await page.getByLabel('J’ai conservé mes codes en lieu sûr.').check()
    await page.getByRole('button', { name: 'Continuer' }).click()
  } else {
    await expect(page.getByRole('heading', { name: 'Vérification en deux étapes' })).toBeVisible()
    await typeOtp(page, secret)
  }
  await expect(page).toHaveURL(/\/admin/)
  // Conditions déjà publiées sur cette pile : l'administrateur les accepte comme tout le monde.
  const { pending } = (await (await legalStatus).json()) as { pending: unknown[] }
  if (pending.length) {
    await page.getByRole('button', { name: 'Accepter et continuer' }).click()
    await expect(page.getByRole('dialog')).toBeHidden()
  }
}

/** Déconnexion depuis le menu du profil de la barre supérieure. */
export async function logout(page: Page) {
  await page.getByRole('button', { name: 'Menu du profil' }).click()
  await page.getByRole('menuitem', { name: 'Se déconnecter' }).click()
  await page
    .getByRole('dialog', { name: 'Se déconnecter ?' })
    .getByRole('button', { name: 'Se déconnecter' })
    .click()
}
