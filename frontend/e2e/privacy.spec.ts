import { readFile } from 'node:fs/promises'

import { expect, test } from '@playwright/test'

import { fillLogin, PASSWORD, registerClient, uniqueEmail } from './support/fixtures'
import { waitForEmail } from './support/mailpit'

test('export des données puis suppression du compte', async ({ page }) => {
  const email = uniqueEmail('rgpd')
  await registerClient(page, email, 'Lova', 'Rasoa')
  await fillLogin(page, email, PASSWORD)
  await expect(page).toHaveURL(/\/espace$/)

  // Export : un fichier JSON contenant mes données et aucun secret.
  await page.goto('/compte/donnees')
  const downloading = page.waitForEvent('download')
  await page.getByRole('button', { name: 'Télécharger mes données' }).click()
  const download = await downloading
  expect(download.suggestedFilename()).toMatch(/^iolty-mes-donnees-\d{4}-\d{2}-\d{2}\.json$/)
  const path = await download.path()
  const data = JSON.parse(await readFile(path, 'utf8')) as {
    account: { email: string; first_name: string; has_password: boolean }
  }
  expect(data.account).toMatchObject({ email, first_name: 'Lova', has_password: true })
  const raw = await readFile(path, 'utf8')
  expect(raw).not.toContain('password_hash')
  expect(raw).not.toContain('$argon2')

  // Suppression : mot de passe + saisie de SUPPRIMER.
  await page.getByRole('button', { name: 'Supprimer mon compte' }).click()
  const dialog = page.getByRole('dialog')
  await dialog.getByLabel('Mot de passe', { exact: true }).fill(PASSWORD)
  await dialog.getByLabel('Saisissez SUPPRIMER pour confirmer').fill('SUPPRIMER')
  await dialog.getByRole('button', { name: 'Supprimer mon compte' }).click()
  await expect(page).toHaveURL(/\/compte-supprime$/)
  await expect(page.getByRole('heading', { name: 'Compte supprimé' })).toBeVisible()

  const mail = await waitForEmail(email, /Compte supprimé/)
  expect(mail.text).toContain('données personnelles ont été effacées')

  // Session fermée, et plus de connexion possible avec l'ancienne adresse.
  await page.goto('/compte')
  await expect(page).toHaveURL(/\/connexion$/)
  await page.getByLabel('Adresse email').fill(email)
  await page.getByLabel('Mot de passe', { exact: true }).fill(PASSWORD)
  await page.getByRole('button', { name: 'Se connecter' }).click()
  await expect(page.getByText('Adresse email ou mot de passe incorrect.')).toBeVisible()
})
