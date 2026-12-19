// A stationary fullscreen city must stop requesting evicted ancestor imagery.
const { firefox }: typeof import("playwright") = require("playwright"),
  assert: typeof import("node:assert/strict") = require("node:assert/strict")
const {
  previewURL,
  mapboxToken,
  installProbe,
  browserErrors,
  settleImagery,
  openControls,
  reportFailure,
} = require("./lib/earth-browser.cts")
async function main() {
  const browser = await firefox.launch({
    headless: true,
    firefoxUserPrefs: { "webgl.enable-webgl2": false },
  })
  try {
    const page = await browser.newPage({
        viewport: { width: 1000, height: 500 },
      }),
      errors = browserErrors(page)
    await installProbe(page)
    await page.goto(
      `${previewURL}/harp/rendering_globe-atmosphere.html?view=40.754,-73.985,15,2500,58,15&mapbox_token=${await mapboxToken()}`,
    )
    await page.waitForFunction(() => !!window.probe?.map.earth, null, {
      polling: 100,
    })
    await openControls(page, "Explore")
    await page.getByLabel("Visit a city").selectOption("New York")
    await settleImagery(page)
    await page.setViewportSize({ width: 1366, height: 768 })
    await settleImagery(page)
    const before = await page.evaluate(() => ({
      ...window.probe.map.earth.stats,
    }))
    await page.waitForTimeout(3000)
    const after = await page.evaluate(() => ({
      ...window.probe.map.earth.stats,
    }))
    assert.equal(
      after.requests,
      before.requests,
      "loaded views must not refill evicted lower-resolution ancestors",
    )
    assert.equal(after.pending, 0)
    assert.equal(after.untextured, 0)
    // Simulate a compact page finishing its fade just as its native replacement
    // becomes resident. No further movement or network event should be needed.
    const resumed = await page.evaluate(async () => {
      const map = window.probe.map
      const imagery = map.earth.diagnosticImagery
      const terrain = map.visibleTileSet.dataSourceTileList.find(
        (row: { dataSource: { name: string } }) => row.dataSource.name === "terrain",
      )
      for (const { tileKey: k } of terrain!.renderedTiles.values()) {
        const state = imagery.state({ z: k.level, x: k.column, y: k.row })
        if (!state || state.mix < 1 || state.to.entry.z < 0 || state.to.entry.compact) continue
        const native = state.to
        state.to = { ...native, entry: { ...native.entry, compact: true } }
        state.mix = 0.99
        state.start = performance.now() - 1000
        imagery.configure(undefined)
        await new Promise(resolve => setTimeout(resolve, 1200))
        return state.to.entry === native.entry && state.mix === 1
      }
      throw Error("Expected a settled native imagery tile")
    })
    assert.ok(resumed, "idle renderer stranded a resident page behind a finished fade")
    assert.deepEqual(errors, [])
    console.log({ before, after, errors })
  } finally {
    await browser.close()
  }
}
main().catch(reportFailure)
