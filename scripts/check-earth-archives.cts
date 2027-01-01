// Exercise both optional PMTiles layers through the viewer's actual host and path.
const assert: typeof import("node:assert/strict") = require("node:assert/strict")
const { chromium }: typeof import("playwright") = require("playwright")
const { browserErrors, installProbe, previewURL, reportFailure } = require("./lib/earth-browser.cts")

async function main() {
  const url = new URL(process.argv[2] || previewURL + "/harp/rendering_globe-atmosphere.html")
  url.search = new URLSearchParams({
    view: "48.859,2.35,35,960,54,-65", sun: "16", cloud: "off", roofs: "1", lamps: "1",
  }).toString()
  const browser = await chromium.launch()
  try {
    const page = await browser.newPage()
    await installProbe(page)
    await page.route("**/street-lamps.pmtiles", route => route.abort(), { times: 1 })
    await page.addInitScript(() => Object.defineProperty(navigator, "deviceMemory", { value: 8 }))
    const errors = browserErrors(page)
    const ranges: [string, number][] = []
    page.on("response", (response: import("playwright").Response) => {
      const path = new URL(response.url()).pathname
      if (path.endsWith(".pmtiles")) ranges.push([path, response.status()])
    })
    await page.goto(url.href, { waitUntil: "domcontentloaded" })
    await page.waitForFunction(() => {
      const earth = window.probe?.map?.earth
      return earth?.buildings.stats.shapedRoofs > 0 && earth.lamps.stats.fixtures > 0
    }, null, { timeout: 75000 }).catch((error: unknown) => {
      console.error("Archive responses", ranges, errors)
      throw error
    })
    assert.deepEqual(errors, [])
    assert.equal(await page.evaluate(() => window.probe.map.earth.lamps.stats.failures), 1,
      "the viewer recovers from a failed archive header without a reload")
    assert.ok(ranges.some(([path]) => path.includes("/mapped-buildings/")))
    assert.ok(ranges.some(([path]) => path.endsWith("/street-lamps.pmtiles")))
    assert.deepEqual(ranges.filter(([, status]) => status !== 206), [])
    const away = await page.evaluate(() => {
      const { map } = window.probe
      map.lookAt({ distance: 5300 })
      map.renderSync()
      const { fixtures, bytes } = map.earth.lamps.stats
      map.lookAt({ distance: 960 })
      map.renderSync()
      return { fixtures, bytes }
    })
    assert.equal(away.fixtures, 0)
    assert.ok(away.bytes > 0, "keep the nearby records for a quick zoom reversal")
    await page.waitForFunction(() => window.probe.map.earth.lamps.stats.fixtures > 0)
    await page.getByRole("button", { name: "Environment", exact: true }).click()
    const reset = page.getByRole("button", { name: "Reset to recommended layers" })
    const lamps = page.getByRole("button", { name: "Mapped street lights" })
    assert.equal(await lamps.count(), 0, "detailed layers start collapsed")
    await page.getByText("Advanced layers", { exact: true }).click()
    assert.equal(await lamps.getAttribute("aria-pressed"), "true")
    await reset.click()
    assert.ok(await reset.isDisabled())
    for (const name of ["Mapped street lights", "Mapped architecture", "Clouds"]) {
      assert.equal(await page.getByRole("button", { name, exact: true }).getAttribute("aria-pressed"), "false")
    }
    assert.equal(await page.evaluate(() => window.probe.map.earth.lamps.stats.fixtures), 0)
    assert.equal(await page.evaluate(() => window.probe.map.earth.lamps.stats.bytes), 0)
    assert.deepEqual(errors, [])
    console.log("Mapped roofs and street lamps loaded with", ranges.length, "range responses")
  } finally {
    await browser.close()
  }
}
main().catch(reportFailure)
