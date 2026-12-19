// Exercise real wheel input over oblique terrain where a sea-level sphere
// and the cursor's visible mesh intersection can be kilometres apart.
const assert: typeof import("node:assert/strict") = require("node:assert/strict")
const { chromium, firefox }: typeof import("playwright") = require("playwright")
const { installProbe, mapboxToken, previewURL, settleImagery, browserErrors, reportFailure } =
  require("./lib/earth-browser.cts")

async function anchorAtTerrain(page: import("playwright").Page) {
  return page.evaluate(() => {
    const { map } = window.probe
    const elevation = map.earth.elevationProvider
    const cameraGround = elevation.getHeight(map.projection.unprojectPoint(map.camera.position)) || 0
    let best
    for (const x of [340, 600, 480]) {
      for (const y of [340, 425, 540]) {
        const hit = elevation.rayCast(x, y)
        if (!hit) continue
        const relief = Math.abs(map.projection.unprojectAltitude(hit) - cameraGround)
        if (!best || relief > best.relief) best = { x, y, hit, relief }
      }
    }
    if (!best) throw Error("No visible terrain for the input test")
    const { x, y, hit } = best
    window.projectGestureAnchor = () => {
      const ndc = hit.clone().project(map.camera)
      return { x: ((ndc.x + 1) * innerWidth) / 2, y: ((1 - ndc.y) * innerHeight) / 2, zoom: map.zoomLevel }
    }
    return { x, y, zoom: map.zoomLevel }
  })
}
// Exercise the handoff from a wheel animation to a drag, a bookmarked view,
// and the next wheel event in the same renderer.
async function checkZoomInterruption(page: import("playwright").Page) {
  const result = await page.evaluate(async () => {
    const map = window.probe.map
    const canvas = map.canvas
    const target = { latitude: 0, longitude: -150, altitude: 0 }
    const wait = (ms: number | undefined) => new Promise(resolve => setTimeout(resolve, ms))
    const point = { clientX: canvas.clientWidth / 2, clientY: canvas.clientHeight / 2 }
    const wheel = (deltaY: number) => canvas.dispatchEvent(new WheelEvent("wheel", { ...point, deltaY, cancelable: true }))
    map.lookAt({ target, distance: 100000, tilt: 15 })
    await wait(220)
    for (let i = 0; i < 12; i++) wheel(-100)
    canvas.dispatchEvent(new MouseEvent("mousedown", { ...point, button: 2, bubbles: true }))
    window.dispatchEvent(new MouseEvent("mousemove", { ...point, clientX: point.clientX + 4, buttons: 2 }))
    window.dispatchEvent(new MouseEvent("mouseup", { ...point, button: 2 }))
    map.lookAt({ target, distance: 2000000, tilt: 10 })
    await wait(250)
    const before = map.zoomLevel
    wheel(100)
    await wait(350)
    return { before, after: map.zoomLevel }
  })
  console.log("Wheel after interrupted zoom and camera change", result)
  const expected = -0.32 * Math.tanh(1.5)
  assert.ok(Math.abs(result.after - result.before - expected) < 0.07, "Wheel resumed an interrupted zoom")
}

// Fix a known roof height over open water to isolate controls from building coverage.
async function checkRaisedPan(page: import("playwright").Page) {
  await page.evaluate(() => {
    const { map } = window.probe
    map.lookAt({ target: { latitude: 0, longitude: -150, altitude: 0 }, distance: 1200, tilt: 0, heading: 0 })
  })
  await page.waitForTimeout(300)
  await page.evaluate(() => {
    const provider = window.probe.map.elevationProvider!
    window.restorePick = provider.getPanAltitude
    window.picks = 0
    provider.getPanAltitude = () => (++window.picks === 1 ? 300 : undefined)
  })
  await page.mouse.move(480, 360)
  await page.mouse.down()
  try {
    await page.mouse.move(660, 432, { steps: 12 })
    const [picks, drift] = await page.evaluate(() => {
      const point = window.probe.map.getScreenPosition({ latitude: 0, longitude: -150, altitude: 300 })
      return [window.picks, Math.hypot(point!.x - 660, point!.y - 432)]
    })
    console.log("Raised pan", { picks, drift })
    assert.equal(picks, 1)
    assert.ok(drift < 2, "Dragged surface slipped from under the cursor")
  } finally {
    await page.mouse.up()
    await page.evaluate(() => { window.probe.map.elevationProvider!.getPanAltitude = window.restorePick })
  }
}

async function main() {
  const useFirefox = process.env.EARTH_GESTURE_BROWSER === "firefox"
  const browser = useFirefox
    ? await firefox.launch({ firefoxUserPrefs: { "webgl.enable-webgl2": false } })
    : await chromium.launch({ args: ["--enable-gpu", "--use-angle=vulkan", "--enable-features=Vulkan", "--use-vulkan=native"] })
  try {
    const page = await browser.newPage({ viewport: { width: 960, height: 720 } })
    await installProbe(page)
    const errors = browserErrors(page)
    await page.goto(previewURL + "/harp/rendering_globe-atmosphere.html?view=46.85,-121.76,4350,18500,0,0&mapbox_token=" + await mapboxToken())
    await page.waitForFunction(() => window.probe?.map.earth)
    await page.evaluate(() => window.probe.map.earth.environment.setClouds(false))
    // A summit should remain under the cursor while orbiting, even after resizing.
    for (const height of [600, 900]) {
      await page.setViewportSize({ width: 960, height })
      await page.evaluate(() => window.probe.map.lookAt({
        target: { latitude: 46.85, longitude: -121.76, altitude: 4350 },
        distance: 18500, tilt: 0, heading: 0,
      }))
      await settleImagery(page)
      const anchor = await page.evaluate(() => {
        const map = window.probe.map
        const point = map.elevationProvider!.getCameraTarget!(map.camera)!
        return map.projection.unprojectPoint(point)
      })
      await page.mouse.move(480, height / 2)
      await page.mouse.down({ button: "right" })
      await page.mouse.move(480, height * 0.3, { steps: 12 })
      await page.mouse.up({ button: "right" })
      const result = await page.evaluate((anchor: import("@xyzmaps/harp-geoutils").GeoCoordinatesLike) => {
        const map = window.probe.map
        const point = map.getScreenPosition(anchor)
        return { tilt: map.tilt, drift: Math.hypot(point!.x - 480, point!.y - innerHeight / 2) }
      }, anchor)
      console.log("Rainier orbit", height, result)
      assert.ok(Math.abs(result.tilt - 30) < 0.3 && result.drift < 3)
    }
    await page.setViewportSize({ width: 960, height: 720 })
    for (const [pose, latitude, longitude, altitude, distance, tilt, heading] of [
      ["Garibaldi", 49.95, -123.04, 1650, 3500, 78, 330],
      ["Alps", 45.91, 6.87, 3000, 5700, 78, 185],
      ["Campus Point", 34.406, -119.846, 8, 650, 72, 320],
    ] as const) {
      for (const [pulses, dy] of [[1,-100],[10,-10],[12,1],[1,100]]) {
        await page.evaluate((args: Partial<import("@xyzmaps/harp-mapview").LookAtParams>) => {
          window.probe.map.lookAt(args)
          window.probe.map.update()
        }, { target: { latitude, longitude, altitude }, distance, tilt, heading })
        await settleImagery(page)
        const anchor = await anchorAtTerrain(page)
        await page.mouse.move(anchor.x, anchor.y)
        for (let i = 0; i < pulses; i++) {
          await page.mouse.wheel(0, dy)
          await page.waitForTimeout(20)
        }
        await page.waitForTimeout(700)
        const after = await page.evaluate(() => window.projectGestureAnchor())
        const drift = Math.hypot(after.x - anchor.x, after.y - anchor.y)
        const zoom = after.zoom - anchor.zoom
        console.log(pose, pulses, dy, { drift, zoom })
        assert.ok(drift < 3, "Picked ground moved away from the cursor")
        assert.equal(Math.sign(zoom), -Math.sign(dy), "Wrong zoom direction")
        const expected = -pulses * 0.32 * Math.tanh(1.5 * dy / 100)
        assert.ok(Math.abs(zoom - expected) < 0.08, "Unexpected wheel sensitivity")
      }
    }
    // Compare rendered zoom against landmark motion measured in satellite view.
    const burstCases: [string, number[], number, number, number?][] = [
      ["five quick notches", Array(5).fill(-100), 35, 1.43],
      ["sustained spin", Array(12).fill(-100), 35, 3.44],
      ["slower spin", Array(12).fill(-100), 80, 3.44],
      ["reverse mid-spin", [-100,-100,-100,100,100,100], 33, 0],
      ["Firefox line-mode notches", Array(5).fill(-3), 35, 1.43, 1],
      ["fractional precision input", Array(10).fill(-10), 35, 0.47],
    ]
    for (const [name, deltas, gap, expected, mode = 0] of burstCases) {
      await page.evaluate(() => window.probe.map.lookAt({
        target: { latitude: 0, longitude: -150, altitude: 0 }, distance: 100000, tilt: 0,
      }))
      await page.waitForTimeout(250)
      const zoom = () => page.evaluate(() => window.probe.map.zoomLevel)
      const before = await zoom()
      const samples = []
      await page.mouse.move(480, 360)
      for (const deltaY of deltas) {
        if (mode) {
          await page.locator("#mapCanvas").dispatchEvent("wheel", {
            deltaY, deltaMode: mode, clientX: 480, clientY: 360,
          })
        } else {
          await page.mouse.wheel(0, deltaY)
        }
        await page.waitForTimeout(gap)
        samples.push(await zoom() - before)
      }
      await page.waitForTimeout(500)
      const actual = await zoom() - before
      console.log(name, actual, "during gesture", samples)
      assert.ok(Math.abs(actual - expected) < 0.07, name)
      if (deltas.length === 12) {
        for (const i of [3, 6, 9])
          assert.ok(samples[i + 2] - samples[i] > 0.25, "scroll stalled during " + name)
      }
    }
    // An off-centre zoom out from a high ridge can put the centre ray over
    // the horizon. The reverse gesture must still bring the surface back.
    await page.evaluate(() => window.probe.map.lookAt({
      target: { latitude: 35.8, longitude: 78.2, altitude: 4800 },
      distance: 90000, tilt: 80, heading: 40,
    }))
    await page.waitForTimeout(500)
    const sweep = await page.evaluate(async () => {
      const { map, THREE } = window.probe
      const direction = new THREE.Vector3()
      const nearest = new THREE.Vector3()
      let maximumMiss = 0
      const zooms = []
      function measure() {
        const eye = map.camera.position
        map.camera.getWorldDirection(direction)
        nearest.copy(eye).addScaledVector(direction, Math.max(0, -eye.dot(direction)))
        maximumMiss = Math.max(maximumMiss, map.projection.groundDistance(nearest))
      }
      map.addEventListener("didrender" as import("@xyzmaps/harp-mapview").MapViewEventNames, measure)
      try {
        for (const sign of [1, -1, 1, -1]) {
          for (let i = 0; i < 34; i++) {
            map.canvas.dispatchEvent(new WheelEvent("wheel", {
              deltaY: sign * 120, clientX: 540, clientY: 465, cancelable: true,
            }))
            await new Promise(resolve => setTimeout(resolve, 14))
          }
          await new Promise(resolve => setTimeout(resolve, 250))
          zooms.push(map.zoomLevel)
        }
      } finally {
        map.removeEventListener("didrender" as import("@xyzmaps/harp-mapview").MapViewEventNames, measure)
      }
      return { maximumMiss, zooms }
    })
    console.log("Off-centre orbit reversals", sweep)
    assert.ok(sweep.maximumMiss < 9000, "The centre ray lost the entire Earth")
    for (const i of [0, 2]) {
      assert.ok(sweep.zooms[i] < 3 && sweep.zooms[i + 1] > 8, "Orbit-to-ground reversal stalled")
    }
    await checkZoomInterruption(page)
    await checkRaisedPan(page)
    assert.deepEqual(errors, [])
  } finally {await browser.close()}
}
main().catch(reportFailure)
