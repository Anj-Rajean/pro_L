import { expect, test } from '@playwright/test'

import { invitedEngineer } from './support/engineer'
import { fillLogin, loginAdmin, PASSWORD, registerClient, uniqueEmail } from './support/fixtures'

function overflow(element: unknown) {
  const el = element as { scrollWidth: number; clientWidth: number }
  return el.scrollWidth - el.clientWidth
}

test('annuaire client, consultation mobile et invitation directe', async ({ page, browser }) => {
  test.setTimeout(120_000)
  const email = uniqueEmail('annuaire')
  await registerClient(page, email)
  await fillLogin(page, email, PASSWORD)
  await expect(page).toHaveURL(/\/espace$/)
  const admin = await (await browser.newContext()).newPage()
  await loginAdmin(admin)
  const name =
    'Annuaire' + email.slice(9, 19).replace(/[0-9]/g, (digit) => String.fromCharCode(103 + Number(digit)))
  const engineer = await invitedEngineer(admin, browser, name)
  await page.goto('/ingenieurs')
  await page.getByRole('searchbox', { name: 'Nom ou spécialité' }).fill(name)
  const row = page.getByRole('link', { name: new RegExp(name) })
  await expect(row).toBeVisible()
  for (const width of [1440, 1024, 768, 390, 320]) {
    await page.setViewportSize({ width, height: 880 })
    await expect(page.getByRole('article')).toBeHidden()
    await expect(row).toBeVisible()
    expect(await page.locator('html').evaluate(overflow)).toBeLessThanOrEqual(0)
    if (process.env.E2E_SCREENSHOTS)
      await page.screenshot({ path: test.info().outputPath(`liste-${width}.png`) })
    if (width < 768) {
      await page.getByRole('button', { name: 'Filtres', exact: true }).click()
      await expect(page.getByLabel('Région d’intervention')).toBeVisible()
      await page.getByRole('button', { name: 'Filtres', exact: true }).click()
    }
    await row.click()
    await expect(page.getByRole('heading', { name: new RegExp(name) })).toBeVisible()
    await expect(page.getByRole('tab', { name: 'Qualifications' })).toBeInViewport()
    await expect(page.getByRole('progressbar', { name: 'Taux de charge' })).toBeVisible()
    expect(await page.locator('html').evaluate(overflow)).toBeLessThanOrEqual(0)
    if (process.env.E2E_SCREENSHOTS)
      await page.screenshot({ path: test.info().outputPath(`annuaire-${width}.png`) })
    await expect(row).toBeHidden()
    if (width === 768) await page.goBack()
    else await page.getByRole('button', { name: 'Retour à la liste' }).click()
    await expect(page.getByRole('searchbox', { name: 'Nom ou spécialité' })).toHaveValue(name)
  }
  await page.setViewportSize({ width: 390, height: 844 })
  await row.click()
  await page.getByRole('button', { name: 'Présenter mon projet' }).click()
  const form = page.getByRole('dialog')
  await form.getByLabel('Titre').fill('Maison pour la famille')
  await form.getByLabel('Description').fill('Une maison avec une terrasse et trois chambres.')
  await form.getByLabel('Adresse du terrain').fill('Lot 16')
  await form.getByLabel('Ville').selectOption('Antananarivo')
  await form.getByLabel('Nombre de niveaux').selectOption('2')
  await form.getByLabel(/Surface habitable par niveau/).fill('70')
  await expect(form.getByText(/Surface totale : 140/)).toBeVisible()
  expect(await form.evaluate(overflow)).toBeLessThanOrEqual(0)
  await form.getByRole('button', { name: 'Soumettre la demande' }).click()
  await expect(form.getByRole('heading', { name: 'Demande envoyée' })).toBeVisible()
  await expect(page).toHaveURL(/\/ingenieurs\?profil=/)
  await engineer.goto('/opportunites')
  await expect(engineer.getByRole('button', { name: 'Accepter la prise en charge' })).toBeVisible()
  await engineer.context().close()
  await admin.context().close()
})
