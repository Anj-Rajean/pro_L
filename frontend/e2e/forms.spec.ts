import { expect, test } from '@playwright/test'
import { fillLogin, PASSWORD, registerClient, uniqueEmail } from './support/fixtures'

for (const [route, count, action] of [
  ['/simulation', 4, 'Simuler mon projet'],
  ['/simulation/ia', 7, 'Estimer'],
] as const) {
  test(`${route} : refuser les saisies numériques invalides avant le calcul`, async ({ page }) => {
    const calls: string[] = []
    page.on('request', (request) => {
      if (new URL(request.url()).pathname === '/api/v1/ai/project') calls.push(request.method())
    })
    await page.goto(route)
    const fields = page.locator('form input[type=number]')
    await expect(fields).toHaveCount(count)
    const submit = page.getByRole('button', { name: action })
    for (const field of await fields.all()) {
      const original = await field.inputValue()
      const max = await field.getAttribute('max')
      expect(max).not.toBeNull()
      const invalid = ['', '-1', String(Number(max) + 1)]
      if ((await field.getAttribute('step')) === '1') invalid.push('2.5')
      for (const value of invalid) {
        await field.fill(value)
        await submit.click()
        await expect(field.and(page.locator(':invalid, [aria-invalid="true"]'))).toBeVisible()
      }
      await field.fill(original)
    }
    if (route === '/simulation/ia') {
      await page.getByLabel(/Nature du sol/).selectOption('pente_forte')
      await page.getByLabel(/Mur de soutènement/).fill('0')
      await submit.click()
      await expect(page.getByLabel(/Mur de soutènement/)).toHaveAttribute('aria-invalid', 'true')
    }
    expect(calls).toEqual([])
  })
}

test('demande : un débutant peut corriger ses erreurs sans quitter la première étape', async ({ page }) => {
  const email = uniqueEmail('client.form')
  await registerClient(page, email)
  await fillLogin(page, email, PASSWORD)
  await expect(page).toHaveURL(/\/espace$/)
  await page.goto('/demandes/nouvelle')
  const form = page.locator('form').filter({ has: page.getByLabel('Titre', { exact: true }) })
  const next = form.getByRole('button', { name: 'Continuer' })
  await next.click()
  await expect(form.getByLabel('Titre', { exact: true })).toHaveAttribute('aria-invalid', 'true')
  const values = {
    title: ['   ', 'Maison test'],
    description: ['court', 'Maison familiale de plain-pied avec trois chambres.'],
    address: [' ', 'Lot test'],

    land_area: ['-1', '250'],
    budget: ['-1', '150000000'],

    rooms: ['0', '5'],
  } as const
  const city = form.getByLabel('Ville', { exact: true })
  await expect(city).toHaveAttribute('aria-invalid', 'true')
  await city.selectOption('other')
  await form.getByLabel('Autre ville').fill(' ')
  await expect(form.getByLabel('Année de démarrage').locator('option[value="2001"]')).toHaveCount(0)
  const levels = form.getByLabel('Nombre de niveaux')
  await expect(levels.locator('option[value="1.5"]')).toHaveCount(0)
  await levels.selectOption('1')
  const area = form.getByLabel(/Surface habitable par niveau/)
  await area.fill('-12')
  for (const [key, [value]] of Object.entries(values)) await form.locator(`[name="${key}"]`).fill(value)
  await next.click()
  await expect(form.getByLabel('Autre ville')).toHaveAttribute('aria-invalid', 'true')
  await city.selectOption('Antananarivo')
  await expect(area).toHaveAttribute('aria-invalid', 'true')
  await area.fill('110')
  for (const [key, [, correction]] of Object.entries(values)) {
    const input = form.locator(`[name="${key}"]`)
    await expect(input).toHaveAttribute('aria-invalid', 'true')
    await input.fill(correction)
  }
  await next.click()
  await expect(form.getByText('Je connais déjà un ingénieur', { exact: false })).toBeVisible()
})
