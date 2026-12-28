import { type Browser, expect, type Page } from '@playwright/test'

import { acceptTerms, fillLogin, PASSWORD, readSecret, typeOtp, uniqueEmail } from './fixtures'
import { linkFrom, waitForEmail } from './mailpit'

/** Date ISO (AAAA-MM-JJ) dans `days` jours, à Madagascar (UTC+3) comme l'API. */
export function inDays(days: number): string {
  const d = new Date(Date.now() + 3 * 3_600_000)
  d.setUTCDate(d.getUTCDate() + days)
  return d.toISOString().slice(0, 10)
}

/** L'administrateur invite un ingénieur ; renvoie sa page connectée (MFA activée). */
export async function invitedEngineer(admin: Page, browser: Browser, lastName: string): Promise<Page> {
  await admin.goto('/admin/invitations')
  await admin.getByRole('button', { name: 'Inviter' }).click()
  const email = uniqueEmail('ing.metier')
  const dialog = admin.getByRole('dialog')
  await dialog.getByLabel('Prénom').fill('Tojo')
  await dialog.getByLabel('Nom', { exact: true }).fill(lastName)
  await dialog.getByLabel('Adresse email').fill(email)
  await dialog.getByLabel('Rôle').selectOption({ label: 'Ingénieur' })
  await admin.getByRole('button', { name: 'Envoyer l’invitation' }).click()
  await expect(admin.getByText(`Invitation envoyée à ${email}.`)).toBeVisible()

  const mail = await waitForEmail(email, /invit/i)
  const engineer = await (await browser.newContext()).newPage()
  await engineer.goto(linkFrom(mail.text, '/invitation'))
  await engineer.getByLabel('Choisissez un mot de passe').fill(PASSWORD)
  await engineer.getByLabel('Confirmation').fill(PASSWORD)
  await acceptTerms(engineer)
  await engineer.getByRole('button', { name: 'Créer mon compte' }).click()
  await expect(engineer.getByRole('heading', { name: 'Compte créé' })).toBeVisible()
  await fillLogin(engineer, email, PASSWORD)
  await typeOtp(engineer, await readSecret(engineer))
  await engineer.getByLabel('J’ai conservé mes codes en lieu sûr.').check()
  await engineer.getByRole('button', { name: 'Continuer' }).click()
  await expect(engineer).toHaveURL(/\/espace$/)
  await verifyEngineer(admin, engineer)
  return engineer
}

export async function confirmDialog(page: Page, name: string) {
  await page.getByRole('dialog').getByRole('button', { name }).click()
}

/** Vérification professionnelle indépendante de l’activation et de la MFA. */
export async function verifyEngineer(admin: Page, engineer: Page): Promise<string> {
  const engineerRequest = engineer.waitForRequest(
    (request) => request.url().includes('/api/v1/') && !!request.headers().authorization,
  )
  await engineer.reload()
  const engineerAuthorization = (await engineerRequest).headers().authorization ?? ''
  const profile = await engineer.request.get('/api/v1/users/me', {
    headers: { authorization: engineerAuthorization },
  })
  const { id } = (await profile.json()) as { id: string }
  const adminRequest = admin.waitForRequest(
    (request) => request.url().includes('/api/v1/') && !!request.headers().authorization,
  )
  await admin.reload()
  const authorization = (await adminRequest).headers().authorization ?? ''
  const response = await admin.request.put(`/api/v1/admin/matching/engineers/${id}/verification`, {
    headers: { authorization },
    data: { status: 'verified' },
  })
  expect(response.status()).toBe(204)
  return id
}

export async function submitDemandStepper(page: Page) {
  for (let index = 0; index < 2; index += 1)
    await page.getByRole('button', { name: 'Continuer', exact: true }).click()
  await expect(page.getByRole('heading', { name: 'Vérifiez votre demande' })).toBeVisible()
  await expect(page).toHaveURL(/\/demandes\/nouvelle/)
  await page.getByRole('button', { name: 'Soumettre la demande' }).click()
}
