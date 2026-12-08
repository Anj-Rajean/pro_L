import { type Browser, expect, type Page } from '@playwright/test'

import { acceptTerms, fillLogin, PASSWORD, readSecret, typeOtp, uniqueEmail } from './fixtures'
import { linkFrom, waitForEmail } from './mailpit'

/** Date ISO (AAAA-MM-JJ) dans `days` jours. */
export function inDays(days: number): string {
  const d = new Date()
  d.setDate(d.getDate() + days)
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
  return engineer
}

export async function confirmDialog(page: Page, name: string) {
  await page.getByRole('dialog').getByRole('button', { name }).click()
}
