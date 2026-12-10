import { readFileSync } from 'node:fs'

import { expect, test } from '@playwright/test'

import { fillLogin, typeOtp } from './support/fixtures'

/** Estimation par IA (modèles ML01 à ML06 du dossier models/) contre l'API réelle. */
test.describe('Estimation par IA', () => {
  test('page publique : champs vides complétés et signalés, résultat cohérent', async ({ page }) => {
    await page.goto('/simulation')
    await page.getByRole('link', { name: 'Essayez l’estimation par intelligence artificielle' }).click()
    await expect(page).toHaveURL(/\/simulation\/ia$/)
    await expect(
      page.getByRole('heading', { name: 'Estimation par intelligence artificielle' }),
    ).toBeVisible()
    await expect(page.getByText('Fonction expérimentale')).toBeVisible()

    await page.getByLabel(/Surface bâtie totale/).fill('150')
    await page.getByLabel(/Nombre de niveaux/).fill('2')
    await page.getByLabel('Niveau de finition').selectOption('standard')
    const response = page.waitForResponse((r) => r.url().endsWith('/api/v1/ai/project'))
    await page.getByRole('button', { name: 'Estimer' }).click()
    const body = (await (await response).json()) as { cost_mga: number; duration_months: number }
    expect((await response).status()).toBe(200)
    expect(body.cost_mga).toBeGreaterThan(0)

    const results = page.getByRole('region', { name: 'Résultat de l’estimation' })
    await expect(results.getByText('Coût estimé')).toBeVisible()
    await expect(results.getByText(/ Ar \/ m²/)).toBeVisible()
    await expect(page.getByRole('table')).toContainText('Ciment')
    await expect(page.getByRole('heading', { name: 'Valeurs complétées automatiquement' })).toBeVisible()
    await expect(page.getByText(/^Toiture : /)).toBeVisible()
    await expect(page.getByText(/^Niveau de finition : /)).toHaveCount(0)
    await expect(page.getByText(/ne remplace pas l'expertise d'un professionnel/)).toBeVisible()
  })

  test('simulation classique : estimation classique et estimation IA côte à côte', async ({ page }) => {
    await page.goto('/simulation')
    await page.getByLabel(/Surface habitable/).fill('150')
    await page.getByRole('button', { name: 'Estimer' }).click()
    const table = page.getByRole('table', { name: 'Estimation classique et estimation par IA' })
    await expect(table).toBeVisible()
    for (const row of ['Coût total', 'Coût au m²', 'Durée']) {
      await expect(table.getByRole('row', { name: new RegExp(row) })).toContainText(/%/)
    }
    await page.getByText('Détail de l’estimation par IA').click()
    await expect(page.getByText(/nombre de pièces n'est pas utilisé/)).toBeVisible()
  })

  test('page publique : région hors entraînement signalée, surface trop petite bloquée', async ({ page }) => {
    await page.goto('/simulation/ia')
    await page.getByLabel('Région').selectOption('Sava')
    await page.getByRole('button', { name: 'Estimer' }).click()
    await expect(page.getByText(/La région Sava n'apparaît pas/)).toBeVisible()

    let calls = 0
    page.on('request', (r) => {
      if (r.url().endsWith('/ai/project')) calls++
    })
    await page.getByLabel(/Surface bâtie totale/).fill('5')
    await page.getByRole('button', { name: 'Estimer' }).click()
    await expect(page.locator('input:invalid')).toHaveCount(1)
    expect(calls).toBe(0)
  })

  test('outils IA : réservés aux ingénieurs, la tâche et l’étape sont estimées sans rien créer', async ({
    page,
  }) => {
    await page.goto('/outils-ia')
    await expect(page).toHaveURL(/\/connexion/)

    const file = process.env.E2E_ENGINEER_FILE
    test.skip(!file, 'E2E_ENGINEER_FILE absent (compte ingénieur de test)')
    const eng = JSON.parse(readFileSync(file!, 'utf8')) as { email: string; password: string; secret: string }
    await fillLogin(page, eng.email, eng.password)
    await expect(page.getByRole('heading', { name: 'Vérification en deux étapes' })).toBeVisible()
    await typeOtp(page, eng.secret)
    await expect(page).not.toHaveURL(/\/connexion/)
    const accept = page.getByRole('button', { name: 'Accepter et continuer' })
    if (await accept.isVisible().catch(() => false)) await accept.click()

    await page.getByRole('link', { name: 'Outils IA' }).first().click()
    await expect(page.getByRole('heading', { name: 'Outils d’estimation par IA' })).toBeVisible()

    await page.getByLabel(/^Tâche/).selectOption('T04')
    await expect(page.getByLabel(/Quantité de travaux \(m²\)/)).toBeVisible()
    await page.getByLabel('Matériau ou ouvrage').selectOption('bloc AAC')
    await page.getByLabel(/Quantité de travaux/).fill('100')
    await page.getByRole('button', { name: 'Estimer la tâche' }).click()
    await expect(page.getByText('Main-d’œuvre', { exact: true })).toBeVisible()
    await expect(page.getByRole('table')).toContainText(/Ciment|Sable/)
    await expect(page.getByText(/barème de référence \(APSR\)/)).toBeVisible()

    await page.getByLabel(/^Tâche/).selectOption('T10')
    await page.getByRole('button', { name: 'Estimer la tâche' }).click()
    await expect(page.getByText(/non couverte par ML06/)).toBeVisible()

    await page.getByLabel(/^Volume/).fill('30')
    await page.getByRole('button', { name: 'Estimer l’étape' }).click()
    await expect(page.getByText('Durée estimée de l’étape')).toBeVisible()
    await page.screenshot({ path: process.env.E2E_SHOT ?? 'test-results/outils-ia.png', fullPage: true })
  })
})
