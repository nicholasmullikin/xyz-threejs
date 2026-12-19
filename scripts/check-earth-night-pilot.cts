// Exercise the live NASA layer, reuse on re-entry, and a partial provider outage.
const assert: typeof import("node:assert/strict") = require("node:assert/strict")
const fs: typeof import("node:fs/promises") = require("node:fs/promises")
const path: typeof import("node:path") = require("node:path")
const { chromium }: typeof import("playwright") = require("playwright")
const {
  installProbe,
  mapboxToken,
  reportFailure,
  browserErrors,
  previewURL,
} = require("./lib/earth-browser.cts")

async function main() {
  const url = new URL("/harp/rendering_globe-atmosphere.html", previewURL)
  url.searchParams.set("mapbox_token", await mapboxToken())
  url.searchParams.set("view", "34.05,-118.25,0,95000,25,0")
  url.searchParams.set("sun", "0.4")
  url.searchParams.set("cloud", "off")
  const out = process.argv[2] || "/tmp/earth-night-pilot"
  await fs.mkdir(out, { recursive: true })
  const browser = await chromium.launch({
    args: ["--use-angle=swiftshader", "--enable-unsafe-swiftshader"],
  })
  try {
    for (const mode of ["live", "partial", "local", "regional"]) {
      const page = await browser.newPage({
        viewport: { width: 800, height: 540 },
      })
      page.setDefaultTimeout(90000)
      const errors = browserErrors(page)
      await installProbe(page)
      if (mode === "partial")
        await page.route("**/GoogleMapsCompatible_Level8/8/101/44.png", (route: import("playwright").Route) =>
          route.abort(),
        )
      if (mode === "local" || mode === "regional") url.searchParams.set("nightImagery", mode)
      const active = mode === "live" || mode === "regional"
      await page.goto(url.href, { waitUntil: "domcontentloaded" })
      await page.waitForFunction(
        () =>
          window.probe?.map.earth.environment.uniforms.nightDetailFade.value ===
          1,
      )
      const stats = () =>
        page.evaluate(
          () => window.probe.map.earth.environment.status.nightPilot,
        )
      if (active)
        await page.waitForFunction(
          () =>
            window.probe.map.earth.environment.status.nightPilot?.blend === 1,
        )
      if (mode === "partial")
        await page.waitForFunction(
          () =>
            (window.probe.map.earth.environment.status.nightPilot?.failures ?? 0) > 0,
        )
      const state = await stats()
      assert.ok(state)
      assert.equal(state.requests, { live: 4, partial: 2, local: 0, regional: 16 }[mode])
      assert.equal(state.blend, active ? 1 : 0)
      await page.waitForTimeout(3000)
      await page.screenshot({
        path: path.join(out, mode + ".png"),
        timeout: 90000,
      })
      if (active) {
        for (const hour of [12.4, 0.4]) {
          await page.evaluate((h: number) => window.probe.map.earth.setSunHour(h), hour)
          await page.waitForFunction(
            (n: number) =>
              window.probe.map.earth.environment.status.nightPilot?.blend === n,
            hour > 12 ? 0 : 1,
          )
        }
        for (const [distance, expected] of [
          [4000000, 0],
          [95000, 1],
        ]) {
          await page.evaluate(
            (d: number) =>
              window.probe.map.lookAt({
                target: { latitude: 34.05, longitude: -118.25, altitude: 0 },
                distance: d,
                tilt: 25,
                heading: 0,
              }),
            distance,
          )
          await page.waitForFunction(
            (n: number) =>
              window.probe.map.earth.environment.status.nightPilot?.blend === n,
            expected,
          )
        }
        assert.equal((await stats())?.requests, state.requests)
      }
      assert.deepEqual(errors, [])
      console.log(mode, state)
      await page.close()
    }
  } finally {
    await browser.close()
  }
}
main().catch(reportFailure)
