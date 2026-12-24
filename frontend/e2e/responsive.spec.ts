import { expect, test } from '@playwright/test'

import { fillLogin, loginAdmin, PASSWORD, registerClient, uniqueEmail } from './support/fixtures'

const WIDTHS = [390, 768, 1440, 1920] as const
const SHOTS = process.env.E2E_SCREENSHOTS

/** Aucune page ne doit défiler horizontalement, quelle que soit la largeur. */
async function assertNoHorizontalScroll(page: import('@playwright/test').Page) {
  const overflow = await page.evaluate(() => {
    const root = (
      globalThis as unknown as { document: { documentElement: { scrollWidth: number; clientWidth: number } } }
    ).document
    return root.documentElement.scrollWidth - root.documentElement.clientWidth
  })
  expect(overflow).toBeLessThanOrEqual(0)
}

test.describe('Affichage adaptatif', () => {
  test('pages publiques et compte client', async ({ page }) => {
    const email = uniqueEmail('responsive')
    await registerClient(page, email)
    for (const width of WIDTHS) {
      await page.setViewportSize({ width, height: 900 })
      for (const path of ['/', '/connexion', '/inscription']) {
        await page.goto(path)
        await assertNoHorizontalScroll(page)
        if (SHOTS)
          await page.screenshot({
            path: `${SHOTS}/${width}${path.replace(/\//g, '_') || '_'}.png`,
            fullPage: true,
          })
      }
    }
    await page.setViewportSize({ width: 1440, height: 900 })
    await fillLogin(page, email, PASSWORD)
    await expect(page).toHaveURL(/\/espace$/)
    for (const width of WIDTHS) {
      await page.setViewportSize({ width, height: 900 })
      for (const path of ['/espace', '/compte', '/compte/informations', '/compte/securite']) {
        await page.goto(path)
        await expect(page.getByRole('heading', { level: 1 })).toBeVisible()
        if (path === '/espace')
          await expect(page.getByRole('heading', { name: 'Votre future maison commence ici.' })).toBeVisible()
        await assertNoHorizontalScroll(page)
        if (SHOTS)
          await page.screenshot({ path: `${SHOTS}/${width}${path.replace(/\//g, '_')}.png`, fullPage: true })
      }
    }
  })

  test('administration', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 })
    await loginAdmin(page)
    for (const width of WIDTHS) {
      await page.setViewportSize({ width, height: 900 })
      for (const path of [
        '/admin',
        '/admin/utilisateurs',
        '/admin/roles',
        '/admin/permissions',
        '/admin/audit',
      ]) {
        await page.goto(path)
        await expect(page.getByRole('heading', { level: 1 })).toBeVisible()
        await assertNoHorizontalScroll(page)
        if (SHOTS)
          await page.screenshot({ path: `${SHOTS}/${width}${path.replace(/\//g, '_')}.png`, fullPage: true })
      }
    }
  })
})
