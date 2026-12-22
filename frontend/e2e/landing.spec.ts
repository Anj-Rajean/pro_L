import { expect, test, type Page } from '@playwright/test'

/**
 * Éléments qui dépassent à droite. La page masque son propre débordement : il faut donc mesurer les
 * éléments, sauf dans une zone qui défile ou rogne elle-même (Gantt, onglets).
 */
const overflow = (page: Page) =>
  page.evaluate<string[]>(`[...document.querySelectorAll('main *, footer *')]
    .filter((el) => {
      if (el.ownerSVGElement || el.getBoundingClientRect().right <= innerWidth + 1) return false
      for (let p = el.parentElement; p && p.id !== 'contenu'; p = p.parentElement)
        if (['auto', 'scroll'].includes(getComputedStyle(p).overflowX)) return false
      return getComputedStyle(el).position !== 'absolute'
    })
    .map((el) => el.tagName + '.' + el.className)`)
const region = (page: Page, name: RegExp) => page.getByRole('region', { name })

/** Parcourt la page : chaque section s'affiche et les démonstrations différées se chargent. */
async function visit(page: Page) {
  for (const section of await page.locator('main > section').all()) {
    await section.scrollIntoViewIfNeeded()
    await expect(section.getByRole('heading').first()).toBeVisible()
    expect(await overflow(page)).toEqual([])
  }
}

test('découverte : toutes les sections, puis la simulation avec les valeurs saisies', async ({ page }) => {
  const errors: string[] = []
  page.on('pageerror', (e) => errors.push(e.message))
  await page.goto('/')
  await visit(page)
  const form = page.getByRole('form', { name: 'Commencer une simulation' })
  await form.getByLabel(/Surface/).fill('140')
  await form.getByRole('button', { name: 'Simuler mon projet' }).click()
  await expect(page).toHaveURL(/\/simulation\?.*surface=280/)
  await expect(page.getByLabel(/Surface habitable/)).toHaveValue('140')
  await expect(page.getByText(/Estimation indicative/)).toBeVisible()
  expect(errors).toEqual([])
})

test('parcours : huit étapes, au clic puis au défilement', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 })
  await page.goto('/')
  const journey = region(page, /De votre première idée/)
  for (let i = 1; i <= 8; i++) {
    const button = journey.getByRole('button', { name: `Étape 0${i} :` })
    await button.click()
    await expect(button).toHaveAttribute('aria-current', 'step')
    await expect(journey.getByRole('listitem').nth(i - 1)).toBeInViewport()
  }
  // Retour en arrière à la molette : l'étape suit le défilement, sans le bloquer.
  await page.mouse.move(300, 450)
  const fourth = journey.getByRole('heading', { name: 'Comprenez votre budget.' })
  await expect(async () => {
    await page.mouse.wheel(0, -120)
    await page.waitForTimeout(250) // défilement fluide : attendre la fin du cran avant de mesurer
    expect((await fourth.boundingBox())?.y).toBeGreaterThan(300)
  }).toPass({ intervals: [400] })
  await expect(journey.getByRole('button', { name: 'Étape 04 :' })).toHaveAttribute('aria-current', 'step')
})

test('planning et démonstration : vues, tâche, filtres et réinitialisation', async ({ page }) => {
  const writes: string[] = []
  page.on('request', (r) => {
    if (r.method() !== 'GET' && !r.url().endsWith('/auth/refresh')) writes.push(r.url())
  })
  await page.goto('/#fonctionnalites')
  const demo = region(page, /IOLTY en action/)
  for (const view of ['Tableau', 'Calendrier', 'Kanban', 'CPM', 'Gantt']) {
    await demo.getByRole('tab', { name: view }).click()
    await expect(demo.getByRole('tab', { name: view })).toHaveAttribute('aria-selected', 'true')
    await expect(demo.getByRole('tabpanel').last()).toContainText(/Murs|juillet/)
  }
  await demo.getByRole('searchbox').fill('enduits')
  await demo.getByRole('button', { name: /^Enduits/ }).click()
  await expect(page.getByRole('dialog')).toContainText('Électricité')
  await page.keyboard.press('Escape')
  await demo.getByRole('button', { name: 'Réinitialiser la démonstration' }).click()
  await expect(demo.getByRole('searchbox')).toHaveValue('')
  expect(writes).toEqual([])
})

test('inscription depuis l’accueil', async ({ page }) => {
  await page.goto('/')
  await page.getByRole('banner').getByRole('link', { name: 'Commencer' }).click()
  await expect(page).toHaveURL(/\/inscription$/)
  await expect(page.getByRole('heading', { name: 'Créer un compte' })).toBeVisible()
})

for (const width of [320, 390, 768, 1280, 1440, 1920])
  test(`largeur ${width} px : aucun débordement`, async ({ page }) => {
    await page.setViewportSize({ width, height: 850 })
    await page.goto('/')
    await visit(page)
  })

test('clavier et réduction des animations', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await page.goto('/')
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible()
  await page.keyboard.press('Tab')
  await expect(page.getByRole('link', { name: 'Aller au contenu' })).toBeFocused()
  // La maison est terminée d'emblée et aucun contenu n'attend une animation.
  await expect(page.locator('#accueil [data-model]').first()).toHaveAttribute('data-model', 'Imerina')
  await page.getByRole('button', { name: 'Maison suivante' }).click()
  await expect(page.getByRole('link', { name: 'Adapter cette maison' })).toHaveAttribute(
    'href',
    '/simulation?modele=Sava',
  )
  expect(
    await page.evaluate<number>('document.getAnimations().filter((a) => a.playState === "paused").length'),
  ).toBe(0)
  const tab = region(page, /Une plateforme/).getByRole('tab', { name: 'Client' })
  await tab.focus()
  await page.keyboard.press('ArrowRight')
  await expect(region(page, /Une plateforme/).getByRole('tabpanel')).toContainText('sur invitation')
})

test('maison compacte, niveaux et surface totale du simulateur IA', async ({ page }) => {
  await page.goto('/simulation/ia')
  const type = page.getByLabel('Type de maison')
  const levels = page.getByLabel('Nombre de niveaux')
  const surface = page.getByLabel(/Surface habitable par niveau/)
  await surface.fill('100')
  await type.selectOption({ label: 'Maison compacte' })
  await expect(levels).toHaveValue('1')
  await expect(levels).toBeDisabled()
  await expect(page.getByText('RDC uniquement')).toBeVisible()
  await type.selectOption({ label: 'Maison traditionnelle malgache' })
  await expect(levels).toBeEnabled()
  await levels.selectOption('3')
  await expect(page.getByText(/100 × 3 = 300 m²/)).toBeVisible()
  const preview = page.getByTestId('apercu-maison')
  await preview.scrollIntoViewIfNeeded()
  await expect(preview).toBeVisible()
  const request = page.waitForRequest('**/ai/project')
  await page.getByRole('button', { name: 'Estimer', exact: true }).click()
  const body: unknown = (await request).postDataJSON()
  expect(body).toMatchObject({ surface_habitable_m2: 300, nb_niveaux: 3 })
  expect(body).not.toHaveProperty('modele')
})
