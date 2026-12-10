import { createHash } from 'node:crypto'

import { expect, test, type Page } from '@playwright/test'

import { CONFIGS } from '../../src/test/illustrations/configs'

const PAGE = '/src/test/illustrations/index.html'

/** Cadre du dessin et position de la toiture par rapport au dernier niveau (unités du viewBox). */
const geometryOf = (page: Page, selector: string) =>
  page.evaluate<{ all: number[]; roofTop: number; lastTop: number }>(`(() => {
    const el = document.querySelector('${selector}')
    const all = el.getBBox()
    const levels = el.querySelectorAll('[data-part="niveau"]')
    return {
      all: [all.x, all.y, all.x + all.width, all.y + all.height],
      roofTop: el.querySelector('[data-part="toiture"]').getBBox().y,
      lastTop: levels[levels.length - 1].getBBox().y,
    }
  })()`)

const durations = async (page: Page) =>
  (
    await page.evaluate<string>(
      `getComputedStyle(document.querySelector('[data-config="A"] svg path')).transitionDuration`,
    )
  )
    .split(', ')
    .map(parseFloat)

test('dix configurations : niveaux, toiture, cadre et dessins distincts', async ({ page }, info) => {
  const errors: string[] = []
  page.on('pageerror', (e) => errors.push(e.message))
  await page.goto(PAGE)
  const hashes = new Set<string>()
  for (const config of CONFIGS) {
    const figure = page.locator(`[data-config="${config.id}"]`)
    const svg = figure.locator('svg')
    await expect(svg).toBeVisible()
    await expect(svg).toHaveAttribute('data-floors', String(config.floorCount))
    await expect(svg.locator('[data-part="niveau"]')).toHaveCount(config.floorCount)
    // Le dessin reste dans son cadre (viewBox 480 × 340) et la toiture coiffe le dernier niveau.
    const { all, roofTop, lastTop } = await geometryOf(page, `[data-config="${config.id}"] svg`)
    const [x0 = -1, y0 = -1, x1 = 1e9, y1 = 1e9] = all
    expect(x0).toBeGreaterThanOrEqual(0)
    expect(y0).toBeGreaterThanOrEqual(0)
    expect(x1).toBeLessThanOrEqual(480)
    expect(y1).toBeLessThanOrEqual(340)
    expect(roofTop).toBeLessThanOrEqual(lastTop + 0.5)
    const shot = await figure.screenshot()
    hashes.add(createHash('sha1').update(shot).digest('hex'))
    await info.attach(`maison-${config.id}`, { body: shot, contentType: 'image/png' })
  }
  expect(hashes.size).toBe(CONFIGS.length)
  expect(errors).toEqual([])
})

test('saisie : un niveau ajouté apparaît, la toiture remonte', async ({ page }) => {
  await page.goto(PAGE)
  const live = page.getByTestId('live').locator('svg')
  await expect(live).toHaveAttribute('data-floors', '2')
  const roofTop = () =>
    page.evaluate<number>(`document.querySelector('[data-testid="live"] [data-part="toiture"]').getBBox().y`)
  const before = await roofTop()
  await page.getByLabel('Niveaux').fill('4')
  await expect(live.locator('[data-part="niveau"]')).toHaveCount(4)
  await expect.poll(roofTop).toBeLessThan(before)
})

test('animations courtes, supprimées si l’utilisateur réduit les animations', async ({ page }) => {
  await page.goto(PAGE)
  expect((await durations(page)).every((s) => s >= 0.2 && s <= 0.4)).toBe(true)
  await page.emulateMedia({ reducedMotion: 'reduce' })
  expect((await durations(page)).every((s) => s <= 0.001)).toBe(true)
})

test('trois tailles, même style, page sans débordement', async ({ page }) => {
  await page.goto(PAGE)
  await expect(page.getByRole('region', { name: 'Tailles' }).locator('svg')).toHaveCount(3)
  await expect(page.getByText('Illustration indicative')).toBeVisible()
  expect(
    await page.evaluate<number>('document.documentElement.scrollWidth - innerWidth'),
  ).toBeLessThanOrEqual(0)
})
