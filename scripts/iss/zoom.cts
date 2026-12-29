// Matched nadir pullback. Local assets only so network arrivals don't set the exposure.
const { chromium }: typeof import("playwright") = require("playwright")
const fs: typeof import("node:fs/promises") = require("node:fs/promises")
const assert: typeof import("node:assert/strict") = require("node:assert/strict")
const { installProbe, browserErrors, previewURL, reportFailure } = require("../lib/earth-browser.cts")

async function main() {
  const [, , dir, pixels = "960", hour = "9"] = process.argv
  const width = Number(pixels)
  assert.ok(dir && Number.isInteger(width) && width >= 320 && width <= 4096)
  assert.ok(Number(hour) >= 0 && Number(hour) <= 24)
  const url = new URL("/harp/rendering_globe-atmosphere.html", previewURL)
  url.searchParams.set("view", "22.62,114.05,0,90000,0,0")
  url.searchParams.set("cloud", "off")
  url.searchParams.set("sun", hour)
  await fs.mkdir(dir, { recursive: true })
  const browser = await chromium.launch({ args: [
    "--enable-gpu", "--use-angle=vulkan", "--enable-features=Vulkan", "--use-vulkan=native",
  ] })
  try {
    const page = await browser.newPage({ viewport: { width, height: Math.round(width * 9 / 16) } })
    const errors = browserErrors(page)
    await installProbe(page)
    await page.clock.setFixedTime(new Date("2018-10-06T00:00:00Z"))
    await page.route("**/*", (r: import("playwright").Route) => new URL(r.request().url()).origin === url.origin ? r.continue() : r.abort())
    await page.goto(url.href)
    await page.waitForFunction(() => window.probe?.map.earth.environment.status.nightReady)
    await page.waitForTimeout(1700)
    const rows = []
    for (let i = 0; i <= 144; i++) {
      const distance = 90000 * 2 ** (i / 32)
      const { data, ...row } = await page.evaluate(async (distance: number) => {
        const map = window.probe.map
        map.lookAt({ target: { latitude: 22.62, longitude: 114.05, altitude: 0 }, distance, tilt: 0, heading: 0 })
        await new Promise(requestAnimationFrame)
        map.renderSync()
        return { h: (map.camera.position.length() - 6378137) / 1000, z: map.zoomLevel,
          key: map.earth.environment.status.nightPage, data: window.captureEarthFrame() }
      }, distance)
      assert.ok(Math.abs(row.h - distance / 1000) < 1)
      await fs.writeFile(dir + "/" + i + ".png", Buffer.from(data.split(",")[1], "base64"))
      rows.push(row)
    }
    assert.deepEqual(errors, [])
    await fs.writeFile(dir + "/rows.json", JSON.stringify(rows))
  } finally {
    await browser.close()
  }
}
main().catch(reportFailure)
