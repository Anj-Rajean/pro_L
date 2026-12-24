import { expect, test } from '@playwright/test'
import { fillLogin, registerClient, uniqueEmail, PASSWORD } from './support/fixtures'
import { submitDemandStepper } from './support/engineer'

test('depuis Demandes, reprendre une simulation ou saisir un projet indépendant', async ({ page }) => {
  const year = String(new Date().getFullYear() + 1)
  const email = uniqueEmail('source')
  await registerClient(page, email)
  await fillLogin(page, email, PASSWORD)
  await expect(page).toHaveURL(/\/espace$/)
  await page.goto('/simulation')
  await page.getByLabel(/Surface habitable/).fill('110')
  await page.getByRole('button', { name: 'Simuler mon projet' }).click()
  await page.getByLabel(/Nom de la simulation/).fill('Maison à Ivato')
  await page.getByRole('button', { name: 'Enregistrer', exact: true }).click()
  await expect(page).toHaveURL(/\/simulations(#.*)?$/)
  for (const linked of [true, false]) {
    await page.goto('/demandes')
    await page.getByRole('link', { name: 'Nouvelle demande' }).first().click()
    const select = page.getByLabel('Reprendre une simulation')
    const floor = page.getByLabel(/Surface habitable par niveau/)
    await expect(select).toBeVisible()
    await page.getByLabel('Nombre de niveaux').selectOption('2')
    await floor.fill('65')
    await select.selectOption({ index: 1 })
    const id = await select.inputValue()
    await expect(page.getByLabel('Titre')).toHaveValue('Maison à Ivato')
    await expect(floor).toHaveValue('110')
    await expect(page.getByLabel('Mois de démarrage')).not.toHaveValue('')
    const steps = page.getByRole('list', { name: 'Étapes de création' })
    await expect(steps.getByRole('listitem')).toHaveCount(3)
    await expect(steps.locator('[aria-current="step"]')).toHaveText('Votre projet')
    if (!linked) {
      await select.selectOption('')
      await expect(floor).toHaveValue('65')
      await expect(page.getByLabel('Nombre de niveaux')).toHaveValue('2')
      await expect(page.getByLabel('Année de démarrage')).toHaveValue('')
      await page.getByLabel('Année de démarrage').selectOption(year)
      await page.getByLabel('Mois de démarrage').selectOption('05')
      await page.getByLabel('Titre').fill('Projet indépendant')
    }
    await page.getByLabel('Description').fill('Une maison familiale avec jardin.')
    await page.getByLabel('Adresse du terrain').fill('Lot 12')
    const region = page.getByLabel('Région', { exact: true })
    if (!linked) await region.selectOption('Analamanga')
    await expect(region).toHaveValue('Analamanga')
    const city = page.getByLabel('Ville', { exact: true })
    await expect(city.locator('option[value="Antsirabe"]')).toHaveCount(0)
    await city.selectOption('Ivato')
    await region.selectOption('Vakinankaratra')
    await expect(city).toHaveValue('')
    await expect(city.locator('option[value="Antsirabe"]')).toHaveCount(1)
    await region.selectOption('Analamanga')
    await city.selectOption('Ivato')
    const land = page.getByLabel(/Surface du terrain/)
    await expect(land).toHaveAttribute('min', linked ? '110' : '65')
    await expect(land).toHaveAttribute('max', '5000')
    await land.fill(linked ? '109.99' : '64.99')
    await expect(land).toHaveAttribute('aria-invalid', 'true')
    await land.fill('5000.01')
    await page.getByRole('button', { name: 'Continuer', exact: true }).click()
    await expect(land).toBeFocused()
    await land.fill(linked ? '110' : '5000')
    await expect(land).not.toHaveAttribute('aria-invalid', 'true')
    for (const width of [320, 768, 1440]) {
      await page.setViewportSize({ width, height: 900 })
      expect(await page.evaluate<number>('document.documentElement.scrollWidth')).toBeLessThanOrEqual(width)
      const buttons = await steps.getByRole('button').all()
      const first = await buttons[0]?.boundingBox()
      if (!first) throw new Error('Étape du projet invisible')
      const firstIcon = await buttons[0]?.locator('svg').boundingBox()
      for (const button of buttons) {
        const icon = await button.locator('svg').boundingBox()
        expect(icon?.y).toBe(firstIcon?.y)
        const box = await button.boundingBox()
        expect(box?.y).toBe(first.y)
        expect(box?.height).toBe(first.height)
        expect(Math.abs((box?.width ?? 0) - first.width)).toBeLessThan(1)
      }
      if (process.env.E2E_SCREENSHOTS && linked)
        await steps.screenshot({ path: process.env.E2E_SCREENSHOTS + '/steps-' + String(width) + '.png' })
      if (process.env.E2E_SCREENSHOTS && linked)
        await page.screenshot({ path: process.env.E2E_SCREENSHOTS + '/demande-' + String(width) + '.png' })
    }
    await page.getByRole('button', { name: 'Continuer', exact: true }).click()
    await expect(steps.locator('[aria-current="step"]')).toHaveText('Mise en relation')
    await steps.getByRole('button', { name: 'Votre projet' }).click()
    await expect(floor).toHaveValue(linked ? '110' : '65')
    const response = page.waitForResponse(
      (r) => r.url().endsWith('/demands') && r.request().method() === 'POST',
    )
    await submitDemandStepper(page)
    const result = await response
    expect(result.ok()).toBeTruthy()
    expect(await result.json()).toMatchObject({
      city: 'Ivato',
      land_area: linked ? 110 : 5000,
      simulation_id: linked ? id : null,
      ...(linked
        ? {}
        : { desired_start: year + '-05-01', surface: 130, levels: 2, house_model: null, budget: null }),
    })
    await expect(
      page.getByRole('heading', { level: 1, name: linked ? /Maison à Ivato/ : /Projet indépendant/ }),
    ).toBeVisible()
  }
})
