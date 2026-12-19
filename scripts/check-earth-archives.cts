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
    }, null, { timeout: 45000 }).catch((error: unknown) => {
      console.error("Archive responses", ranges, errors)
      throw error
    })
    assert.deepEqual(errors, [])
    assert.ok(ranges.some(([path]) => path.includes("/mapped-buildings/")))
    assert.ok(ranges.some(([path]) => path.endsWith("/street-lamps.pmtiles")))
    assert.deepEqual(ranges.filter(([, status]) => status !== 206), [])
    console.log("Mapped roofs and street lamps loaded with", ranges.length, "range responses")
  } finally {
    await browser.close()
  }
}
main().catch(reportFailure)
