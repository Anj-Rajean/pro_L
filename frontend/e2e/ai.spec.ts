import { readFileSync } from 'node:fs'

import { expect, test } from '@playwright/test'

import { fillLogin, typeOtp } from './support/fixtures'

/** Estimation par IA (modèles v2 et ML04 à ML06 du dossier models/) contre l'API réelle. */
test.describe('Estimation par IA', () => {
  test('page publique : champs préremplis, prix, durées et coût des matériaux', async ({ page }) => {
    await page.goto('/simulation')
    await page.getByRole('link', { name: 'Voir la simulation détaillée' }).click()
    await expect(page).toHaveURL(/\/simulation\/ia\?.*surface_habitable_m2=/)
    await page.goto('/simulation/ia')
    await expect(page.getByRole('heading', { name: 'Simulation détaillée' })).toBeVisible()
    await expect(page.getByLabel(/Nature du sol/)).toHaveValue('laterite_ferme')

    // La page propose le mois courant ; la référence démarre en saison sèche.
    await page.getByLabel('Année de démarrage').selectOption(String(new Date().getFullYear() + 1))
    await page.getByRole('button', { name: 'mai', exact: true }).click()
    // Maison de référence du modèle : mêmes valeurs que le script officiel predict.py.
    const response = page.waitForResponse((r) => r.url().endsWith('/api/v1/ai/project'))
    await page.getByRole('button', { name: 'Estimer' }).click()
    expect((await response).status()).toBe(200)
    const results = page.getByRole('region', { name: 'Résultat de l’estimation' })
    await expect(results).toContainText('245 700 000')
    await expect(page.getByText(/Calculés à partir de ces estimations : effectif/)).toBeVisible()
    await expect(results).toContainText('212 jours : gros œuvre 106 j, second œuvre 106 j')
    await expect(results).toContainText(/\d+ ouvriers/)
    await expect(page.getByRole('table', { name: 'Quantités de matériaux estimées' })).toContainText(
      '668 sacs de 50 kg',
    )
    await expect(page.getByRole('table', { name: 'Bon de commande' })).toContainText('471 barres')
    await expect(page.getByRole('table', { name: 'Coût des matériaux estimé' })).toContainText('Ar')
    await expect(page.getByText('Valeurs proposées non modifiées')).toHaveCount(0)
    await expect(page.getByText(/ne remplace pas l'expertise d'un professionnel/)).toBeVisible()

    // Sol rocheux : absent du modèle des matériaux, le coût n'est pas inventé.
    await page.getByLabel(/Nature du sol/).selectOption('rocheux')
    await page.getByRole('button', { name: 'Estimer' }).click()
    await expect(page.getByText(/Coût des matériaux non estimé/)).toBeVisible()
  })

  test('simulation classique : seule l’estimation par IA est affichée, région proposée', async ({ page }) => {
    let classic = 0
    page.on('request', (r) => {
      if (r.url().endsWith('/simulations/estimate')) classic++
    })
    await page.goto('/simulation')
    await expect(page.getByLabel(/Région/)).toHaveValue('Analamanga')
    await page.getByRole('button', { name: 'R+1', exact: true }).click()
    await page.getByLabel(/Surface habitable/).fill('120')
    await page.getByRole('button', { name: 'Simuler mon projet' }).click()
    const results = page.getByRole('region', { name: 'Résultat de l’estimation' })
    await expect(results).toContainText(/\d[\d\s ]* Ar/)
    await expect(results).toContainText('Matériaux principaux')
    await expect(results).toContainText('Équipe moyenne')
    await expect(page.getByText('Détails du projet')).toHaveCount(0)
    await expect(page.getByText(/nombre de pièces n'est pas utilisé/)).toHaveCount(0)
    await expect(page.getByRole('table', { name: 'Estimation classique et estimation par IA' })).toHaveCount(
      0,
    )
    expect(classic).toBe(0)
  })

  test('simulation : hors domaine, l’IA l’explique', async ({ page }) => {
    let calls = 0
    page.on('request', (r) => {
      if (r.url().endsWith('/ai/project')) calls++
    })
    await page.goto('/simulation')
    await page.getByLabel(/Surface habitable/).fill('5')
    await page.getByRole('button', { name: 'Simuler mon projet' }).click()
    await expect(page.getByText('Le modèle accepte de 40 à 500.')).toBeVisible()
    expect(calls).toBe(0)

    await page.goto('/simulation/ia')
    await page.getByLabel(/Surface habitable/).fill('5')
    await page.getByRole('button', { name: 'Estimer' }).click()
    await expect(page.getByText('Le modèle accepte de 40 à 500.')).toBeVisible()
    expect(calls).toBe(0)
  })

  test('ancienne page des outils : redirection vers les projets', async ({ page }) => {
    const file = process.env.E2E_ENGINEER_FILE
    test.skip(!file, 'E2E_ENGINEER_FILE absent')
    const eng = JSON.parse(readFileSync(file!, 'utf8')) as { email: string; password: string; secret: string }
    await fillLogin(page, eng.email, eng.password)
    await typeOtp(page, eng.secret)
    await expect(page).not.toHaveURL(/\/connexion/)
    await page.goto('/outils-ia')
    await expect(page).toHaveURL(/\/projets$/)
    await expect(page.getByRole('link', { name: 'Outils IA' })).toHaveCount(0)
  })
})
