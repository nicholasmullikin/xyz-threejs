// Capture a repeatable on/off comparison and a harbor pan across source tiles.
const { chromium }: typeof import("playwright") = require("playwright")
const assert: typeof import("node:assert/strict") = require("node:assert/strict")
const fs: typeof import("node:fs/promises") = require("node:fs/promises")
const path: typeof import("node:path") = require("node:path")
const {
  installProbe,
  browserErrors,
  reportFailure,
  mapboxToken,
  previewURL,
} = require("./lib/earth-browser.cts")
async function main() {
  const url = new URL("/harp/rendering_globe-atmosphere.html", previewURL)
  const latitude = 33.749,
    longitude = -118.27
  for (const [k, v] of Object.entries({
    mapbox_token: await mapboxToken(),
    view: [latitude, longitude, 0, 8500, 57, 38].join(","),
    sun: "0.4",
    cloud: "off",
    nightDetail: "city",
  }))
    url.searchParams.set(k, v)
  const out = process.argv[2] || "/tmp/earth-harbor-lights"
  await fs.mkdir(out, { recursive: true })
  const browser = await chromium.launch({
    args: ["--use-angle=swiftshader", "--enable-unsafe-swiftshader"],
  })
  try {
    const page = await browser.newPage({
      viewport: process.env.EARTH_TEST_4K
        ? { width: 3840, height: 2160 }
        : { width: 1120, height: 700 },
    })
    page.setDefaultTimeout(60000)
    const errors = browserErrors(page)
    await installProbe(page)
    // Hold one road tile until the other eight are actually on screen.
    let releaseTile,
      held = false
    const gate = new Promise(resolve => {
      releaseTile = resolve
    })
    await page.route(
      /tiles\.openfreemap\.org\/planet\/[^/]+\/(?:1[0-3]|[0-9])\/\d+\/\d+\.pbf$/,
      async (route: import("playwright").Route) => {
        if (!held) {
          held = true
          await gate
        }
        await route.continue()
      },
    )
    await page.goto(url.href, { waitUntil: "domcontentloaded" })
    const active = () =>
      page.waitForFunction(
        () =>
          window.probe?.map.earth.roads.stats.bridgeLights > 0 &&
          window.probe.map.earth.roads.stats.buildingLights > 0,
      )
    const stats = () =>
      page.evaluate(() => ({ ...window.probe.map.earth.roads.stats }))
    try {
      await page.waitForFunction(() => {
        const map = window.probe?.map
        return (
          map?.earth.roads.stats.lightView &&
          map.earth.roads.stats.regionalTilesReady ===
            map.earth.roads.stats.lightView.total - 1 &&
          map.mapAnchors.children.some(
            (m: ProbeNode) =>
              m.material?.uniforms?.facadeCoverage &&
              m.material.uniforms.fade.value > 0,
          )
        )
      })
    } finally {
      releaseTile!()
    }
    await active()
    const snap = async (name: string) => {
      await page.waitForTimeout(1600)
      await page.screenshot({ path: path.join(out, name + ".png") })
    }
    await snap("bridge")
    const initial = await stats()
    console.log("bridge", initial)
    const move = async (lon: number, distance: number) =>
      page.evaluate(
        ({ latitude, lon, distance }: {latitude: number; lon: number; distance: number}) =>
          window.probe.map.lookAt({
            target: { latitude, longitude: lon, altitude: 0 },
            distance,
            tilt: 57,
            heading: 38,
          }),
        { latitude, lon, distance },
      )
    await move(longitude + 0.006, 8500)
    await snap("pan-near")
    await move(longitude + 0.05, 9000)
    await page.waitForFunction(
      (n: number) => window.probe.map.earth.roads.stats.uploads > n,
      initial.uploads,
    )
    await snap("pan-east")
    await move(longitude, 8500)
    await page.waitForFunction(
      (n: number) => window.probe.map.earth.roads.stats.bridgeLights === n,
      initial.bridgeLights,
    )
    await snap("return")
    assert.equal((await stats()).buildingLights, initial.buildingLights)
    await page.evaluate(() => window.probe.map.earth.roads.setEnabled(false))
    await snap("baseline")
    assert.equal((await stats()).active, false)
    await page.evaluate(() => {
      const m = window.probe.map
      m.earth.setSunHour(12.4)
      m.earth.roads.setEnabled(true)
    })
    await page.waitForTimeout(600)
    assert.equal((await stats()).active, false)
    // Fly from the Palos Verdes hills into the harbor while the sun sets.
    await page.evaluate(async () => {
      const m = window.probe.map
      for (let i = 0; i <= 32; i++) {
        const t = i / 32
        m.lookAt({
          target: {
            latitude: 33.762 - 0.013 * t,
            longitude: -118.369 + 0.099 * t,
            altitude: 0,
          },
          distance: 24000 - 15500 * t,
          tilt: 57,
          heading: 38,
        })
        m.earth.setSunHour(18.4 + 4 * t)
        await new Promise(resolve => requestAnimationFrame(resolve))
      }
    })
    await active()
    await snap("approach")
    // Confirm actual facade batches take over, and that still-visible proxies
    // recover if the user disables buildings at the same camera position.
    await move(longitude, 1800)
    function hasCoverage(expected: boolean) {
      const cells = window.probe.map.mapAnchors.children.filter(
        (m: ProbeNode) => m.material?.uniforms?.facadeCoverage,
      )
      const peak = Math.max(
        0,
        ...cells.flatMap((m: ProbeNode) =>
          m.material!.uniforms.facadeCoverage.value.toArray(),
        ),
      )
      return cells.length > 0 && (expected ? peak > 0.8 : peak < 0.01)
    }
    await page.waitForFunction(hasCoverage, true)
    await snap("facades-on")
    await page.evaluate(() =>
      window.probe.map.earth.buildings.setEnabled(false),
    )
    await page.waitForFunction(hasCoverage, false)
    await snap("facades-off")
    await page.evaluate(() => window.probe.map.earth.buildings.setEnabled(true))
    await page.waitForFunction(hasCoverage, true)
    console.log("Facade tile handoff and fallback verified")
    for (const [name, distance, tilt, heading] of [
      ["harbor-wide", 10500, 74, 35],
      ["across-harbor", 10500, 74, 135],
      ["low-camera", 500, 72, 35],
    ] as const) {
      const revision = (await stats()).uploads
      await page.evaluate(
        ({ distance, tilt, heading }: {distance: number; tilt: number; heading: number}) => {
          window.probe.map.lookAt({
            target: { latitude: 33.749, longitude: -118.27, altitude: 0 },
            distance,
            tilt,
            heading,
          })
        },
        { distance, tilt, heading },
      )
      await page.waitForFunction(
        (n: number) => window.probe.map.earth.roads.stats.uploads > n,
        revision,
      )
      const coverage = await page.evaluate(() => {
        const m = window.probe.map,
          view = m.earth.roads.stats.lightView!,
          n = 2 ** view.z
        const { clientWidth: w, clientHeight: h } = m.canvas
        let tested = 0,
          missed = 0
        for (const u of [0.01, 0.25, 0.5, 0.75, 0.99])
          for (const v of [0.01, 0.25, 0.5, 0.75, 0.99]) {
            const wpos = m.getWorldPositionAt(w * u, h * v)
            if (!wpos || wpos.distanceTo(m.camera.position) > 48000) continue
            const p = m.projection.unprojectPoint(wpos),
              x = Math.floor((n * (p.longitude + 180)) / 360)
            const col = x + n * Math.round((view.x - x) / n)
            const row = Math.floor(
              (n *
                (1 -
                  Math.asinh(Math.tan((p.latitude * Math.PI) / 180)) /
                    Math.PI)) /
                2,
            )
            tested++
            if (
              col < view.x ||
              col >= view.x + view.width ||
              row < view.y ||
              row >= view.y + view.height
            )
              missed++
          }
        return { tested, missed, view }
      })
      assert.ok(coverage.tested >= 5)
      assert.equal(coverage.missed, 0)
      assert.ok(coverage.view.total <= 45)
      console.log(name, coverage)
      await snap(name)
    }
    assert.deepEqual(errors, [])
  } finally {
    await browser.close()
  }
}
main().catch(reportFailure)
