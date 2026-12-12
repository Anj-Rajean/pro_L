const { chromium } = require('playwright')
const base = process.env.VITE_URL || 'http://localhost:5197'
;(async () => {
  const browser = await chromium.launch({ args: ['--enable-unsafe-swiftshader'] })
  try {
    const page = await browser.newPage()
    const errors = []
    page.on('pageerror', (e) => errors.push(e.message))
    page.on('console', (m) => {
      if (m.type() === 'error') errors.push(m.text().slice(0, 120))
    })
    await page.route('**/blank', (r) => r.fulfill({ contentType: 'text/html', body: '<html></html>' }))
    await page.goto(base + '/blank')
    const [catalog, result] = await page.evaluate(async () => {
      const m = await import('/src/test/ai.ts')
      return [m.aiCatalog(), m.aiResult()]
    })
    await page.route('**/api/**', (r) =>
      r.fulfill({
        json: r.request().url().endsWith('/ai/catalog')
          ? catalog
          : r.request().url().endsWith('/ai/simulation')
            ? result
            : null,
      }),
    )
    const assert = require('node:assert/strict')
    page.setDefaultTimeout(20000)
    await page.goto(base + '/')
    await page.locator('#accueil svg[data-stage="6"]').waitFor()
    for (const width of [375, 768, 1024, 1440, 1920]) {
      await page.setViewportSize({ width, height: 950 })
      await page.waitForTimeout(300)
      await page.screenshot({ path: '/tmp/accueil' + width + '.png' })
      assert.equal(await page.evaluate(() => document.body.scrollWidth), width)
      assert.equal(await page.locator('#accueil').evaluate((el) => el.scrollWidth), Math.min(width, 1280))
    }
    await page.goto(base + '/simulation')
    await page.getByRole('button', { name: 'Nuit' }).waitFor()
    await page.waitForTimeout(1300)
    assert.equal(
      await page
        .locator('.studio')
        .evaluate(
          (root) =>
            Array.from(root.querySelectorAll('button,input,select')).filter(
              (e) => !(e.labels?.length || e.textContent || e.getAttribute('aria-label')),
            ).length,
        ),
      0,
    )
    await page.evaluate(() => {
      window.draws = 0
      const gl = WebGL2RenderingContext.prototype,
        draw = gl.drawArrays
      gl.drawArrays = function (...args) {
        window.draws++
        return draw.apply(this, args)
      }
    })
    await page.waitForTimeout(450)
    assert.equal(await page.evaluate(() => window.draws), 0)
    for (const width of [1440, 375, 768, 1024, 1920]) {
      await page.setViewportSize({ width, height: 980 })
      await page.waitForTimeout(400)
      console.log(
        width,
        await page.evaluate(() => [
          document.body.scrollWidth,
          document.body.innerText.slice(0, 75),
          document.querySelectorAll('canvas').length,
        ]),
      )
      assert.equal(await page.evaluate(() => document.body.scrollWidth), width)
      assert.equal(await page.locator('canvas:visible').count(), 1)
      await page.screenshot({ path: '/tmp/' + process.argv[2] + width + '.png' })
    }
    await page.getByLabel('Architecture', { exact: true }).selectOption('Imerina')
    await page.getByLabel('Surface habitable', { exact: false }).fill('175')
    const canvas = page.locator('canvas')
    await page.waitForTimeout(800)
    await page.getByLabel('Angle de vue').selectOption('Aérienne')
    for (const label of [
      'Nuit',
      'Technique',
      'Plein écran',
      'Agrandir',
      'Réinitialiser',
      'Plein écran',
      '2D',
      '3D',
    ]) {
      await page.getByRole('button', { name: label, exact: true }).click()
    }
    const dl = page.waitForEvent('download')
    await page.getByRole('button', { name: 'Exporter en PNG' }).click()
    assert.equal((await dl).suggestedFilename(), 'Tradition malgache.png')
    const post = page.waitForRequest('**/ai/simulation')
    await page.getByRole('button', { name: 'Estimer', exact: true }).click()
    const body = (await post).postDataJSON()
    assert.equal(body.surface, 175)
    assert.equal(body.details.nb_chambres, 4)
    await page
      .getByRole('region', { name: 'Résultat de l’estimation' })
      .screenshot({ path: '/tmp/summary.png' })
    await page.setViewportSize({ width: 375, height: 812 })
    await page
      .getByRole('region', { name: 'Résultat de l’estimation' })
      .screenshot({ path: '/tmp/summary-mobile.png' })
    assert.equal(await page.evaluate(() => document.body.scrollWidth), 375)
    await page.setViewportSize({ width: 1440, height: 980 })
    await page.getByRole('button', { name: 'Ajouter au comparatif' }).click()
    await page.getByLabel('Nombre de niveaux').fill('3')
    assert.equal(await page.getByRole('region', { name: 'Résultat de l’estimation' }).count(), 0)
    console.log('GPU', await canvas.evaluate((c) => c.getContext('webgl2').getError()))
    await page.getByRole('link', { name: 'Catalogue', exact: true }).click()
    await page.locator('#modeles article').first().waitFor()
    await page
      .locator('#modeles')
      .evaluate((el) => el.scrollIntoView({ block: 'start', behavior: 'instant' }))
    await page.waitForTimeout(750)
    await page.screenshot({ path: '/tmp/catalogue-ux.png' })
    assert.equal(await page.locator('#modeles article').count(), 6)
    await page.getByRole('button', { name: 'Voir 6 autres maisons' }).click()
    assert.equal(await page.locator('#modeles article').count(), 12)
    await page.getByLabel('Trier les maisons').selectOption('small')
    assert.equal(await page.locator('#modeles h3').first().innerText(), 'Compacte économique')
    assert.doesNotMatch(await page.locator('#modeles article').first().innerText(), /Akany|m²/)
    await page.getByLabel('Style', { exact: true }).selectOption('Contemporaine minimaliste')
    assert.equal(await page.locator('#modeles article').count(), 1)
    await page.getByRole('button', { name: 'Chiffrer' }).click()
    await page.getByLabel('Budget maximal (Ar)').fill('1000')
    assert.equal(await page.locator('#modeles article').count(), 0)
    await page.setViewportSize({ width: 375, height: 812 })
    await page.emulateMedia({ reducedMotion: 'reduce' })
    await page.getByRole('button', { name: /^Filtres/ }).click()
    assert.equal(await page.evaluate(() => document.body.scrollWidth), 375)
    await page.getByLabel('Budget maximal (Ar)').fill('')
    await page.getByLabel('Style', { exact: true }).selectOption('Scandinave')
    assert.equal(await page.getByRole('button', { name: 'Chiffrer' }).count(), 0)
    await page.getByRole('link', { name: 'Personnaliser Scandinave', exact: false }).click()
    await page.getByRole('button', { name: 'Nuit' }).waitFor()
    assert.equal(await page.locator('.studio details[open]').count(), 0)
    await page.locator('.studio summary').first().press('Enter')
    assert.equal(await page.getByLabel('Surface habitable', { exact: false }).inputValue(), '94')
    const surface = page.getByLabel('Surface habitable', { exact: false })
    await surface.fill('5')
    await page.locator('.studio summary').first().click()
    await page.getByRole('button', { name: 'Estimer', exact: true }).click()
    await page.getByText('9 m² au minimum.').waitFor()
    assert.equal(await surface.evaluate((el) => document.activeElement === el), true)
    assert.deepEqual(errors, [])
    console.log('Parcours validé')
  } finally {
    await browser.close()
  }
})()
