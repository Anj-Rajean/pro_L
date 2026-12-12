const { chromium } = require('playwright')
;(async () => {
  const browser = await chromium.launch({ args: ['--enable-unsafe-swiftshader'] })
  try {
    const page = await browser.newPage({ deviceScaleFactor: 2 })
    page.on('console', (m) => console.log(m.text().slice(0, 120)))
    await page.route('**/blank', (r) =>
      r.fulfill({ contentType: 'text/html', body: '<canvas style="width:720px;height:480px"></canvas>' }),
    )
    await page.goto((process.env.VITE_URL || 'http://localhost:5197') + '/blank')
    const shots = await page.evaluate(async () => {
      const { plans } = await import('/src/features/architecture/models.ts')
      const { createRenderer } = await import('/src/features/architecture/renderer.ts')
      const canvas = document.querySelector('canvas'),
        r = createRenderer(canvas)
      const output = document.createElement('canvas')
      output.width = 720
      output.height = 480
      const ctx = output.getContext('2d')
      ctx.imageSmoothingQuality = 'high'
      return plans.map((plan) => {
        r.update({
          plan,
          form: { ...plan, rooms: plan.beds + 2, finish_level: 'standard' },
          beds: plan.beds,
          baths: 2,
          ratio: plan.ratio,
          height: 3,
          land: 0,
          angle: 0,
          garage: plan.feature === 'garage',
          deck: plan.feature !== 'bare',
          balcony: true,
        })
        ctx.drawImage(canvas, 0, 0, 720, 480)
        return output.toDataURL('image/webp', 0.92).split(',')[1]
      })
    })
    shots.forEach((s, i) =>
      require('fs').writeFileSync('public/maisons/' + i + '.webp', Buffer.from(s, 'base64')),
    )
  } finally {
    await browser.close()
  }
})()
