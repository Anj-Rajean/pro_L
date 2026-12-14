import { readFileSync } from 'node:fs'

import { expect, test } from '@playwright/test'

import { invitedEngineer } from './support/engineer'
import { fillLogin, loginAdmin, typeOtp } from './support/fixtures'

/** Estimation par IA (modèles v2 et ML04 à ML06 du dossier models/) contre l'API réelle. */
test.describe('Estimation par IA', () => {
  test('page publique : champs préremplis, prix, durées et coût des matériaux', async ({ page }) => {
    await page.goto('/simulation')
    await page.getByRole('link', { name: 'Simulation avancée' }).click()
    await expect(page).toHaveURL(/\/simulation\/ia$/)
    await expect(
      page.getByRole('heading', { name: 'Estimation par intelligence artificielle' }),
    ).toBeVisible()
    await expect(page.getByText('Fonction expérimentale')).toBeVisible()
    await expect(page.getByLabel(/Nature du sol/)).toHaveValue('laterite_ferme')

    // Maison de référence du modèle, inchangée : mêmes valeurs que le script officiel predict.py.
    const response = page.waitForResponse((r) => r.url().endsWith('/api/v1/ai/project'))
    await page.getByRole('button', { name: 'Estimer' }).click()
    expect((await response).status()).toBe(200)
    const results = page.getByRole('region', { name: 'Résultat de l’estimation' })
    await expect(results).toContainText('245 700 000')
    await expect(results).toContainText('212 jours : gros œuvre 106 j, second œuvre 106 j')
    await expect(results).toContainText(/\d+ ouvriers/)
    await expect(page.getByRole('table', { name: 'Quantités de matériaux estimées' })).toContainText(
      '671 sacs de 50 kg',
    )
    await expect(page.getByRole('table', { name: 'Bon de commande' })).toContainText('935 barres')
    await expect(page.getByRole('table', { name: 'Coût des matériaux estimé' })).toContainText('Ar')
    await expect(page.getByText('Valeurs proposées non modifiées')).toHaveCount(0)
    await expect(page.getByText(/ne remplace pas l'expertise d'un professionnel/)).toBeVisible()

    // Sol rocheux : absent du modèle des matériaux, le coût n'est pas inventé.
    await page.getByLabel(/Nature du sol/).selectOption('rocheux')
    await page.getByRole('button', { name: 'Estimer' }).click()
    await expect(page.getByText(/Coût des matériaux non estimé/)).toBeVisible()
  })

  test('simulation : seule l’estimation par IA est affichée, région proposée', async ({ page }) => {
    let classic = 0
    page.on('request', (r) => {
      if (r.url().endsWith('/simulations/estimate')) classic++
    })
    await page.goto('/simulation')
    await expect(page.getByLabel('Région')).toHaveValue('Analamanga')
    await page.getByLabel(/Surface habitable/).fill('120')
    await page.getByLabel(/Nombre de niveaux/).fill('2')
    await page.getByText('Détails du projet', { exact: true }).click()
    await page.getByLabel(/Mois de démarrage/).selectOption('1')
    await page.getByRole('button', { name: 'Estimer' }).click()
    const results = page.getByRole('region', { name: 'Résultat de l’estimation' })
    await expect(results).toContainText(/\d[\d\s ]* Ar/)
    await expect(results.getByRole('heading', { name: /Budget des matériaux/ })).toBeVisible()
    await expect(results).toContainText('matériaux compris')
    await expect(results).toContainText('Ciment')
    await expect(results).toContainText(/\d+ personnes/)
    await results.getByText('Hypothèses de calcul').click()
    await expect(results).toContainText(/nombre de pièces n.est pas utilisé/i)
    await expect(page.getByRole('table', { name: 'Estimation classique et estimation par IA' })).toHaveCount(
      0,
    )
    expect(classic).toBe(0)
  })

  test('simulation : sans région ou hors domaine, l’IA l’explique', async ({ page }) => {
    await page.goto('/simulation')
    await page.getByLabel('Région').selectOption('')
    await page.getByRole('button', { name: 'Estimer' }).click()
    await expect(page.getByText('Indiquez la région : le modèle en a besoin.')).toBeVisible()

    await page.goto('/simulation/ia')
    let calls = 0
    page.on('request', (r) => {
      if (r.url().endsWith('/ai/project')) calls++
    })
    await page.getByLabel(/Surface habitable/).fill('30')
    await page.getByRole('button', { name: 'Estimer' }).click()
    await expect(page.locator('input:invalid')).toHaveCount(1)
    expect(calls).toBe(0)
  })

  test('outils IA : réservés aux ingénieurs, la tâche et l’étape sont estimées sans rien créer', async ({
    page,
    browser,
  }) => {
    await page.goto('/outils-ia')
    await expect(page).toHaveURL(/\/connexion/)

    const file = process.env.E2E_ENGINEER_FILE
    if (!file) {
      const admin = await browser.newPage()
      await loginAdmin(admin)
      page = await invitedEngineer(admin, browser, 'Estimation')
    } else {
      const eng = JSON.parse(readFileSync(file, 'utf8')) as {
        email: string
        password: string
        secret: string
      }
      await fillLogin(page, eng.email, eng.password)
      await expect(page.getByRole('heading', { name: 'Vérification en deux étapes' })).toBeVisible()
      await typeOtp(page, eng.secret)
      await expect(page).not.toHaveURL(/\/connexion/)
      const accept = page.getByRole('button', { name: 'Accepter et continuer' })
      if (await accept.isVisible().catch(() => false)) await accept.click()
    }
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
