// Exercise the display shader with a known change of photographic tint.
const assert: typeof import("node:assert/strict") = require("node:assert/strict")
const { chromium }: typeof import("playwright") = require("playwright")
const sharp: typeof import("sharp") = require("sharp")
const {
  previewURL,
  installProbe,
  settleImagery,
  browserErrors,
  reportFailure,
} = require("./lib/earth-browser.cts")
async function main() {
  const browser = await chromium.launch({
    args: ["--enable-unsafe-swiftshader"],
  })
  try {
    const page = await browser.newPage({
      viewport: { width: 1440, height: 900 },
    })
    const errors = browserErrors(page)
    await installProbe(page)
    await page.clock.setFixedTime(new Date("2026-12-16T12:00Z"))
    const image = (r: number) =>
      sharp({
        create: {
          width: 512,
          height: 512,
          channels: 3,
          background: { r, g: 100, b: 73 },
        },
      })
        .png()
        .toBuffer()
    const low = await image(170),
      high = await image(138)
    await page.route("**/*", (route: import("playwright").Route) => {
      const url = new URL(route.request().url())
      if (url.origin === previewURL) return route.continue()
      const match = url.pathname.match(/mapbox\.satellite\/(\d+)\//)
      if (!match) return route.abort()
      return route.fulfill({
        contentType: "image/png",
        headers: { "Access-Control-Allow-Origin": "*" },
        body: +match[1] < 8 ? low : high,
      })
    })
    await page.goto(
      previewURL +
        "/harp/rendering_globe-atmosphere.html?view=37,-105,0,700000,32,0&cloud=off&sun=11.52&mapbox_token=local-sampler-test",
      { waitUntil: "domcontentloaded" },
    )
    await page.waitForFunction(() => window.probe?.map.earth)
    await page.evaluate(() => {
      const m = window.probe.map
      m.pixelRatio = 1
      m.dynamicPixelRatio = undefined
      m.resize(1440, 900)
      m.setFovCalculation({ type: "fixed", fov: 35 })
      m.update()
    })
    await settleImagery(page)
    // This camera puts the z7/z8 boundary across the center of the strip.
    // Compare rows 16 pixels apart so a one-pixel feather still fails.
    const pixels = await sharp(
      await page.screenshot({
        clip: { x: 600, y: 450, width: 240, height: 180 },
      }),
    )
      .removeAlpha()
      .raw()
      .toBuffer()
    const rows: number[] = []
    for (let y = 0; y < 180; y++) {
      let red = 0
      for (let x = 0; x < 240; x++) red += pixels[(y * 240 + x) * 3]
      rows.push(red / 240)
    }
    const span = rows[0] - rows.at(-1)!
    const jump = Math.max(
      ...rows.slice(16).map((v, i) => Math.abs(v - rows[i])),
    )
    console.log({ span, jump })
    assert(span > 20, "both photographic levels must be present")
    assert(jump < span * 0.6, "abrupt regional satellite color boundary")
    assert.deepEqual(errors, [])
  } finally {
    await browser.close()
  }
}
main().catch(reportFailure)
