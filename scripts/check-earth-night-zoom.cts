// Repeatable continuous harbor-to-orbit pullback. Save every frame so tile
// arrivals and layer fades can be inspected between named camera stops.
const { chromium }: typeof import("playwright") = require("playwright")
const assert: typeof import("node:assert/strict") = require("node:assert/strict")
const fs: typeof import("node:fs/promises") = require("node:fs/promises")
const sharp: typeof import("sharp") = require("sharp")
const path: typeof import("node:path") = require("node:path")
const {
  installProbe,
  settleImagery,
  mapboxToken,
  browserErrors,
  reportFailure,
  previewURL,
} = require("./lib/earth-browser.cts")

async function main() {
  const out = process.argv[2] || "/tmp/earth-night-zoom"
  await fs.mkdir(out, { recursive: true })
  const url = new URL("/harp/rendering_globe-atmosphere.html", previewURL)
  const measured = process.env.EARTH_NIGHT_RADIANCE === "1"
  const steps = Number(process.env.EARTH_ZOOM_STEPS || 96)
  assert.ok(Number.isInteger(steps) && steps >= 12 && steps <= 999)
  const heading = Number(process.env.EARTH_TEST_HEADING ?? 35)
  const startTilt = Number(process.env.EARTH_TEST_TILT ?? 64)
  const endTilt = Math.min(startTilt, 25)
  assert.ok(Number.isFinite(heading) && startTilt >= 0 && startTilt <= 85)
  const target = { latitude: 33.749, longitude: -118.27, altitude: 0 }
  for (const [key, value] of Object.entries({
    mapbox_token: await mapboxToken(),
    view: [target.latitude, target.longitude, 0, 700, startTilt, heading].join(
      ",",
    ),
    sun: process.env.EARTH_TEST_SUN || "0.4",
    cloud: "off",
    nightDetail: measured ? "facilities" : "city",
    ...(measured ? { nightImagery:"radiance", lamps:"1" } : {}),
  }))
    url.searchParams.set(key, value)
  const browser = await chromium.launch(process.env.EARTH_USE_CHROME === "1" ? {
    channel:"chrome", args:["--use-angle=gl", "--enable-gpu", "--ignore-gpu-blocklist"],
  } : {
    args: ["--use-angle=swiftshader", "--enable-unsafe-swiftshader"],
  })
  try {
    const page = await browser.newPage({
      viewport: { width: 960, height: 600 },
    })
    await installProbe(page)
    const errors = browserErrors(page)
    await page.goto(url.href, { waitUntil: "domcontentloaded" })
    await page.waitForFunction(
      () =>
        window.probe?.map.earth.roads.stats.active &&
        window.probe.map.earth.environment.status.nightReady,
      null,
      { timeout: 60000 },
    )
    await page.waitForFunction(
      () =>
        window.probe.map.canvas.style.opacity !== "0" &&
        window.probe.map.earth.environment.status.nightPilot?.blend === 1,
    )
    const rows = []
    const count = measured ? 2 * steps : steps
    const framePath = (i: number) => path.join(out, String(i).padStart(3, "0") + ".jpg")
    for (let i = 0; i <= count; i++) {
      const t = (measured ? Math.min(i, count - i) : i) / steps,
        distance = 700 * Math.pow(4500000 / 700, t)
      const row = await page.evaluate(
        async ({ target, distance, tilt, heading }: {target: {latitude: number; longitude: number; altitude: number}; distance: number; tilt: number; heading: number}) => {
          const map = window.probe.map
          map.lookAt({ target, distance, tilt, heading })
          await new Promise(resolve =>
            requestAnimationFrame(() => requestAnimationFrame(resolve)),
          )
          return {
            altitudeKm: (map.camera.position.length() - 6378137) / 1000,
            zoom: map.zoomLevel,
            tilt: map.tilt,
            heading: map.heading,
            vectors: map.earth.roads.stats.active,
            pilot: map.earth.environment.status.nightPilot?.blend || 0,
          }
        },
        {
          target,
          distance,
          tilt: startTilt + (endTilt - startTilt) * t,
          heading,
        },
      )
      rows.push({ ...row, distance })
      await page.screenshot({
        path: framePath(i),
        type: "jpeg",
        quality: 88,
      })
    }
    await fs.writeFile(path.join(out, "frames.json"), JSON.stringify(rows))
    assert.ok(rows[0].vectors && !rows[steps].vectors)
    assert.ok(rows.some(r => r.pilot > 0.9))
    if (measured) {
      await page.waitForFunction(() => window.probe.map.earth.roads.stats.active &&
        window.probe.map.earth.environment.status.nightPilot?.blend === 1)
      assert.equal(await page.evaluate(() => window.probe.map.earth.environment.status.nightPilot?.failures), 0)
    }
    if (measured && steps === 96 && heading === 35 && startTilt === 64 && url.searchParams.get("sun") === "0.4") {
      // Compare identical poses after capture so decoding cannot slow down the flight.
      const pixels = (i: number) => sharp(framePath(i))
        .extract({ left: 76, top: 64, width: 808, height: 496 }).greyscale().raw().toBuffer()
      let worst = 0
      for (let i = 0; i < steps; i++) {
        if (rows[i].zoom > 9) continue
        const [outbound, inbound] = await Promise.all([pixels(i), pixels(count - i)])
        let diff = 0
        for (let j = 0; j < outbound.length; j++) diff += Math.abs(outbound[j] - inbound[j])
        worst = Math.max(worst, diff / outbound.length)
      }
      console.log("Worst regional return-frame difference", worst)
      assert.ok(rows[steps].zoom < 6 && worst < 1.25, "Regional night lighting changed with zoom direction")

      // Track resolved street cores at 4.4–5.2 km without depending on one tile arrival.
      const streets = await Promise.all([20, 21, 22].map(async i => {
        const patch = (await pixels(i)).sort()
        return patch[Math.floor(patch.length * .995)]
      }))
      const harbor = streets.sort((a, b) => a - b)[1]
      console.log("Harbor p99.5", harbor)
      assert.ok(harbor >= 143 && harbor <= 190, "Harbor street lights too dim or washed out")

      // At 419 km range the basin should retain highlights without becoming one white patch.
      const basin = (await pixels(70)).sort()
      const high = basin[Math.floor(basin.length * .995)]
      console.log("LA basin p99.5", high)
      assert.ok(high >= 90 && high <= 205, "Orbital highlights lost or washed out")

      // At city scale a cool fixture can stand out without tinting an entire block.
      const blocks = await sharp(framePath(32)).extract({ left: 96, top: 60, width: 768, height: 480 })
        .resize(48, 30).raw().toBuffer()
      let lit = 0, blue = 0
      for (let i = 0; i < blocks.length; i += 3) {
        if (blocks[i + 1] < 13) continue
        lit++
        if (blocks[i + 2] > blocks[i]) blue++
      }
      console.log("Blue-dominant blocks", blue, "of", lit)
      assert.ok(lit > 600 && blue < .025 * lit, "Missing or excessively blue harbor lighting")

      // The central square stays inside the night side of the globe, clear of stars.
      await page.evaluate(target => window.probe.map.lookAt({ target, distance: 20000000, tilt: 0, heading: 0 }), target)
      await page.waitForFunction(() => !window.probe.map.earth.roads.stats.active)
      const globe = await page.screenshot({ path: path.join(out, "globe.png") })
      const center = await sharp(globe).extract({ left: 340, top: 160, width: 280, height: 280 })
        .greyscale().raw().toBuffer()
      const highlights = center.filter(value => value >= 30).length
      console.log("Orbital highlight pixels", highlights)
      assert.ok(highlights >= 100 && highlights <= 600, "Orbital city lights faded out or overexposed")

      // Hold the camera still as the drawing buffer changes, as on a high-DPI display.
      await page.evaluate(target => window.probe.map.lookAt({ target, distance: 16000, tilt: 0, heading: 0 }), target)
      await page.waitForFunction(() => window.probe.map.earth.roads.stats.active &&
        window.probe.map.earth.environment.status.nightPilot?.blend === 1)
      const brightness = async (ratio: number) => {
        await page.evaluate((ratio: number) => { window.probe.map.pixelRatio = ratio }, ratio)
        await settleImagery(page)
        assert.equal(await page.evaluate(() => window.probe.map.renderer.getContext().drawingBufferWidth), 960 * ratio)
        const patch = await sharp(await page.screenshot())
          .extract({ left: 96, top: 60, width: 768, height: 480 }).greyscale().raw().toBuffer()
        return patch.reduce((sum, value) => sum + value, 0) / patch.length
      }
      const normal = await brightness(1)
      // Immediate exports of a settled view must not intermittently drop whole tiles.
      const snapshots = await page.evaluate(() => {
        const time = performance.now()
        return Array.from({ length: 6 }, () => {
          window.probe.map.renderSync(time)
          return window.captureEarthFrame().split(",")[1]
        })
      })
      const decode = (png: string) => sharp(Buffer.from(png, "base64")).greyscale().raw().toBuffer()
      const first = await decode(snapshots[0])
      for (const snapshot of snapshots.slice(1)) {
        const next = await decode(snapshot)
        const changed = next.reduce((n, v, i) => n + Number(Math.abs(first[i] - v) > 16), 0)
        assert.ok(changed < first.length * .002, "Unstable night frame export")
      }
      const dense = await brightness(3)
      console.log("Harbor brightness at 1x and 3x", normal, dense)
      assert.ok(normal > 10 && Math.abs(dense / normal - 1) < .12, "Night exposure changed with display density")

      // Hold a 2.5 km vertical footprint while moving the camera away from the harbor.
      const levels = []
      for (const distance of [3500, 7000, 12500, 25000]) {
        const span = await page.evaluate(({ distance, target }) => {
          const map = window.probe.map
          map.setFovCalculation({ type: "lens", fov: 360 / Math.PI * Math.atan(1250 / distance) })
          map.lookAt({ target, distance, tilt: 0, heading: 0 })
          return 600 * map.targetDistance / map.focalLength
        }, { distance, target })
        assert.ok(Math.abs(span - 2500) < 25, "Lens test lost its ground footprint")
        levels.push(await brightness(1))
      }
      console.log("Fixed footprint luminance", levels)
      assert.ok(Math.min(...levels) > 5 && Math.max(...levels) / Math.min(...levels) < 1.55,
        "Zooming with the same ground footprint changed exposure")
    }
    assert.deepEqual(errors, [])
    console.log(rows.length, "frames", rows[0], rows.at(-1))
  } finally {
    await browser.close()
  }
}
main().catch(reportFailure)
