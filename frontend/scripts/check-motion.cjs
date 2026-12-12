const base = process.env.VITE_URL || 'http://localhost:5197'
const { chromium } = require('playwright')
const assert = require('node:assert/strict')
;(async () => {
  const browser = await chromium.launch({ args: ['--enable-unsafe-swiftshader'] })
  try {
    const page = await browser.newPage({ viewport: { width: 1440, height: 900 } })
    page.setDefaultTimeout(8000)
    const errors = []
    page.on('pageerror', (e) => errors.push(e.message))
    page.on('console', (m) => {
      if (m.type() === 'error') errors.push(m.text())
    })
    await page.route('**/api/**', (r) => r.fulfill({ json: null }))
    await page.goto(base + '/')
    const hero = page.locator('#accueil svg[data-stage]')
    await hero.waitFor()
    await page.emulateMedia({ reducedMotion: 'reduce' })
    await page.waitForTimeout(100)
    console.log('Réduction activée', await hero.getAttribute('data-stage'))
    assert.equal(await hero.getAttribute('data-stage'), '6')
    assert.deepEqual(
      await page
        .locator('#accueil figure .glass')
        .evaluateAll((nodes) => nodes.map((el) => getComputedStyle(el).opacity)),
      Array(3).fill('1'),
    )
    await page.emulateMedia({ reducedMotion: 'no-preference' })
    await page.waitForTimeout(150)
    assert.equal(await hero.getAttribute('data-stage'), '6')
    const chapter = page.getByRole('button', { name: /Étape 04/ })
    await chapter.scrollIntoViewIfNeeded()
    for (const i of [4, 8, 1]) {
      const button = page.getByRole('button', { name: new RegExp('Étape 0' + i) })
      await button.click()
      await page.waitForTimeout(350)
      assert.equal(await button.getAttribute('aria-current'), 'step')
    }
    await page.locator('#fonctionnalites').evaluate((el) => el.scrollIntoView({ behavior: 'instant' }))
    const chart = page.locator('.play-gantt')
    await chart.scrollIntoViewIfNeeded()
    await page.waitForSelector('.play-gantt[data-in]')
    await page.waitForTimeout(1100)
    assert.equal(
      await chart
        .locator('[data-gantt="barre"]')
        .first()
        .evaluate((el) => getComputedStyle(el).scale),
      '1',
    )
    const faq = page.locator('.faq').first()
    await faq.locator('summary').click()
    await page.waitForTimeout(300)
    assert.ok(await faq.locator('p').isVisible())
    await page.setViewportSize({ width: 375, height: 380 })
    await page.goto(base + '/?motion=mobile')
    await page.locator('main').waitFor()
    await page.evaluate(() => window.scrollTo({ top: 0, behavior: 'instant' }))
    await page.reload()
    await hero.waitFor()
    await page.waitForTimeout(1000)
    assert.equal(await hero.getAttribute('data-stage'), '0')
    await hero.evaluate((el) => window.scrollBy(0, el.getBoundingClientRect().top - innerHeight + 12))
    await page.waitForTimeout(150)
    assert.equal(await hero.getAttribute('data-stage'), '0')
    await hero.scrollIntoViewIfNeeded()
    await page.waitForSelector('#accueil svg[data-stage="6"]')
    console.log('Démarrage à l’écran validé')
    await page.setViewportSize({ width: 1024, height: 768 })
    await page.goto(base + '/simulation')
    await page.getByRole('button', { name: 'Nuit' }).waitFor()
    await page.waitForTimeout(300)
    await page.emulateMedia({ reducedMotion: 'reduce' })
    await page.waitForTimeout(150)
    const hiddenPaths = await page
      .locator('[data-draw]')
      .evaluateAll(
        (nodes) => nodes.filter((el) => parseFloat(getComputedStyle(el).strokeDashoffset) !== 0).length,
      )
    console.log('Tracés incomplets', hiddenPaths)
    assert.equal(hiddenPaths, 0)
    await page.evaluate(() => {
      window.samples = []
      const proto = WebGL2RenderingContext.prototype
      const original = proto.uniform1f
      proto.uniform1f = function (loc, x) {
        const program = this.getParameter(this.CURRENT_PROGRAM)
        original.call(this, loc, x)
        const perspective = this.getUniformLocation(program, 'perspective')
        if (perspective) window.samples.push(this.getUniform(program, perspective))
      }
    })
    await page.emulateMedia({ reducedMotion: 'no-preference' })
    const view = page.getByLabel('Angle de vue')
    await view.selectOption('Aérienne')
    await view.selectOption('Orthographique')
    await page.waitForTimeout(450)
    assert.equal(await view.inputValue(), 'Orthographique')
    const samples = await page.evaluate(() => window.samples)
    assert.ok(samples.some((value) => value > 0 && value < 0.2799))
    assert.equal(samples.at(-1), 0)
    await page.getByRole('button', { name: 'Réinitialiser' }).click()
    await page.waitForTimeout(400)
    assert.equal(await view.inputValue(), 'Perspective')
    await page.evaluate(() => (window.samples = []))
    await view.selectOption('Orthographique')
    await page.emulateMedia({ reducedMotion: 'reduce' })
    await page.waitForTimeout(250)
    assert.equal(await page.evaluate(() => window.samples.at(-1)), 0)
    await page.evaluate(() => (window.samples = []))
    await page.waitForTimeout(350)
    assert.equal(await page.evaluate(() => window.samples.length), 0)
    console.log('Transitions et arrêt au repos validés. Erreurs', errors.length)
    assert.deepEqual(errors, [])
  } finally {
    await browser.close()
  }
})()
