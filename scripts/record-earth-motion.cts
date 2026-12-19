// Opt-in, local only. Capture the two ordinary browser UIs with the same input schedule.
const assert: typeof import("node:assert/strict") = require("node:assert/strict")
const fs: typeof import("node:fs") = require("node:fs")
const path: typeof import("node:path") = require("node:path")
const { setTimeout: wait }: typeof import("node:timers/promises") = require("node:timers/promises")
const { chromium }: typeof import("playwright") = require("playwright")
const { earthDemoUrl } = require("../@xyzmaps/harp-examples/src/earth/embed.cts")
const {
  browserErrors,
  installProbe,
  configurePhotoTest,
  mapboxToken,
  previewURL,
  reportFailure
} = require("./lib/earth-browser.cts")

// Latitude, longitude, target elevation, vertical ground span (m)
const views = {
  coast: [34.4050363, -119.8439841, 5, 886],
  city: [40.751, -73.986, 20, 1600],
  park: [40.779, -73.969, 30, 278],
  peak: [46.85, -121.76, 4350, 9100]
}
// Local noon alone leaves the solar elevation dependent on the test date.
const solarDate = "2026-12-16"
const viewport = { width: 1440, height: 900 }
const [folder, scene, engine, option] = process.argv.slice(2)

async function google(page: import("playwright").Page, [lat, lon, , span]: number[]) {
  const url =
    "https://www.google.com/maps/@" + [lat, lon, span + "m"].join(",") + "/data=!3m1!1e3?hl=en"
  await page.goto(url, { waitUntil: "domcontentloaded" })
  await page.getByText("Layers", { exact: true }).first().waitFor()
  await page.mouse.move(123, 840)
  await page.getByText("More", { exact: true }).first().click()
  for (const [name, enabled] of [
    ["Labels", false],
    ["Globe view", true]
  ] as const) {
    const button = page.getByRole("checkbox", { name })
    if ((await button.getAttribute("aria-checked")) !== String(enabled)) await button.click()
  }
  await page.waitForTimeout(650)
  await page.mouse.click(325, 294)
  await page.getByText("3D", { exact: true }).first().waitFor()
}

async function earth(page: import("playwright").Page, [latitude, longitude, altitude]: number[]) {
  // Playwright's fixed clock replaces performance.timeOrigin, breaking CDP frame alignment.
  await page.addInitScript((day: string) => {
    const fixed = Date.parse(day + "T12:00:00Z")
    window.Date = new Proxy(Date, {
      construct: (type, args) => Reflect.construct(type, args.length ? args : [fixed]),
    })
  }, solarDate)
  await installProbe(page)
  // Maps rounds to a nearby zoom when loading a link. Read the settled span.
  const ref = JSON.parse(fs.readFileSync(path.join(folder, scene, "google/capture.json"), "utf8"))
  const [lat, lon, meters] = ref.poses[0][1].split(",")
  assert.ok(+lat === latitude && +lon === longitude && meters.endsWith("m"))
  const distance = parseFloat(meters) / (2 * Math.tan((17.5 * Math.PI) / 180))
  const search = new URLSearchParams({
    view: [latitude, longitude, altitude, distance, 0, 0].join(","),
    sun: String(12 + (-112.15 - longitude) / 15),
    cloud: "off"
  })
  if (scene === "park") search.set("canopy", "1")
  await configurePhotoTest(page, search)
  const file = earthDemoUrl({ search, fullWindow: true, mapboxToken: await mapboxToken() })
  await page.goto(new URL("/harp/" + file, previewURL).href, { waitUntil: "domcontentloaded" })
  await page.waitForFunction(() => window.probe?.map.earth)
  const initial = { latitude, longitude, altitude, distance }
  await resetView(page, initial)
  const { ephemeris, solarUtc } = require("./lib/earth-source.cts").load("ephemeris")
  const { sun } = ephemeris(solarUtc(Date.parse(solarDate), Number(search.get("sun"))))
  const z = await page.evaluate(() => window.probe.map.earth.sun.z)
  assert.ok(Math.abs(z - Math.sin(sun.dec)) < 1e-5, "Unexpected solar declination")
  await page.waitForFunction(() => window.probe.map.earth.stats.cache > 0 && !document.getElementById("earth-start"))
  if (scene === "park")
    await page.waitForFunction(() => {
      const { patches, instances, pending } = window.probe.map.earth.canopy.stats
      return patches === 9 && instances > 1000 && !pending
    }, null, { timeout: 60000 })
  return initial
}

type Initial = Awaited<ReturnType<typeof earth>>
async function resetView(page: import("playwright").Page, initial: Initial) {
  await page.evaluate(({ latitude, longitude, altitude, distance }) => {
    const map = window.probe.map
    map.setFovCalculation({ type: "fixed", fov: 35 })
    map.lookAt({ target: { latitude, longitude, altitude }, distance, tilt: 0, heading: 0 })
  }, initial)
}

function instrument({ engine, live = false }: {engine: string; live?: boolean}) {
  const bar = document.createElement("div")
  bar.style.cssText =
    "position:fixed;z-index:2147483647;top:70px;right:64px;padding:4px 8px;background:#081321ed;color:white;font:15px monospace;pointer-events:none"
  document.body.append(bar)
  addEventListener("keydown", e => {
    if (e.key === "F8") bar.hidden = !bar.hidden
  })
  const data: Window["motionLog"] = { frames: [], input: [], poses: [] }
  const time = () => performance.timeOrigin + performance.now()
  performance.setResourceTimingBufferSize(10000)
  let calls = 0
  let action = "ready",
    last = 0
  for (const type of ["wheel", "mousedown", "mouseup", "mousemove"])
    addEventListener(
      type,
      event => {
        const e = event as WheelEvent
        action =
          type === "wheel"
            ? "wheel " + e.deltaY
            : type === "mouseup"
              ? "released"
              : (e.ctrlKey ? "orbit" : "pan") + " " + e.clientX + "," + e.clientY
        if (!live) data.input.push([time(), type, e.clientX, e.clientY, e.ctrlKey, e.deltaY])
      },
      { capture: true, passive: true }
    )
  function tick(now: number) {
    calls++
    if (!live) data.frames.push(performance.timeOrigin + now)
    if (now - last > 100) {
      const m = window.probe?.map
      const pose = m
        ? [m.target.latitude, m.target.longitude, m.targetDistance, m.tilt, m.heading]
            .map(n => +n.toFixed(5))
            .join(",")
        : location.pathname.match(/@([0-9a-z.,-]+)/)?.[1]
      const count = (performance.getEntriesByType("resource") as PerformanceResourceTiming[]).length
      if (!live) {
        const row: typeof data.poses[number] = [time(), pose, count]
        if (m) {
          const { screenPixelsAtTarget, meanMissingLevels, matchedSamples, feedbackSamples, pending, fading } = m.earth.stats
          // Retain the original pose tuple for consumers of earlier recordings.
          row.push({
            view: [m.target.latitude, m.target.longitude, m.target.altitude, m.targetDistance, m.tilt, m.heading].join(","),
            screenPixelsAtTarget, meanMissingLevels, matchedSamples, feedbackSamples, pending, fading
          })
        }
        data.poses.push(row)
      }
      const cadence = Math.round((calls * 1000) / (now - last))
      calls = 0
      bar.textContent = [engine, action, pose, count + " resources", cadence + " rAF/s"].join(" | ")
      last = now
    }
    requestAnimationFrame(tick)
  }
  requestAnimationFrame(tick)
  window.motionLog = data
}

async function move(page: import("playwright").Page) {
  const start = performance.now()
  const at = (ms: number) => wait(Math.max(0, ms - (performance.now() - start)))
  const drag = async (t: number, x: number, y: number, ctrl: boolean) => {
    await at(t)
    if (ctrl) await page.keyboard.down("Control")
    await page.mouse.down()
    for (let i = 1; i <= 48; i++) {
      await at(t + 25 * i)
      await page.mouse.move(720 + (x * i) / 48, 450 + (y * i) / 48)
    }
    await page.mouse.up()
    if (ctrl) await page.keyboard.up("Control")
  }
  await drag(0, 0, -288, true)
  await at(2600)
  await page.mouse.move(720, 450)
  await drag(2900, 240, 96, false)
  await at(5350)
  await page.mouse.move(720, 450)
  for (const [t, dy] of [
    [5700, -120],
    [6000, -120],
    [7500, 120],
    [7800, 120]
  ]) {
    await at(t)
    await page.mouse.wheel(0, dy)
  }
  await at(11000)
}

// Replay without screencasting or a DOM overlay, both of which add compositor work.
async function profile(page: import("playwright").Page, initial: Initial, dir: string) {
  const output = path.join(dir, "profile.json")
  assert.ok(!fs.existsSync(output), "Choose a fresh profile directory")
  const runs = []
  for (let i = 0; i < 4; i++) {
    await resetView(page, initial)
    await page.mouse.move(720, 450)
    await page.waitForTimeout(i ? 2000 : 6500)
    const finish = await page.evaluateHandle(() => {
      const map = window.probe.map
      performance.clearResourceTimings()
      map.earth.performance.reset()
      const inputs: [number, string][] = [], intervals: [number, number, number][] = [], start = performance.now()
      // A responsive browser can skip map draws while the GPU is busy.
      const draws: number[] = []
      const recordDraw = () => draws.push(performance.now() - start)
      map.addEventListener("didrender" as import("@xyzmaps/harp-mapview").MapViewEventNames.AfterRender, recordDraw)
      const events = new AbortController()
      function markInput(e: MouseEvent) {
        const gesture = e.type === "wheel" ? ((e as WheelEvent).deltaY < 0 ? "in" : "out") : (e.ctrlKey ? "tilt" : "pan")
        inputs.push([performance.now() - start, gesture])
      }
      for (const type of ["mousedown", "wheel"] as const)
        addEventListener(type, markInput, { capture: true, passive: true, signal: events.signal })
      let last: number | undefined, tickId: number
      function tick(now: number) {
        // Browser clock in ms. Keep end time, elapsed time and pending imagery together.
        if (last !== undefined) intervals.push([now - start, now - last, map.earth.stats.pending])
        last = now
        tickId = requestAnimationFrame(tick)
      }
      tickId = requestAnimationFrame(tick)
      return () => {
        cancelAnimationFrame(tickId)
        events.abort()
        map.removeEventListener("didrender" as import("@xyzmaps/harp-mapview").MapViewEventNames.AfterRender, recordDraw)
        const samples = intervals.map(row => row[1]).sort((a, b) => a - b)
        const resources = (performance.getEntriesByType("resource") as PerformanceResourceTiming[])
        const completions = resources.map(r => r.responseEnd - start)
        const byLevel: Record<string, { loads: number; cacheBytes: number }> = {}
        const level = (z: string | number) => (byLevel[z] ??= { loads: 0, cacheBytes: 0 })
        // Keep only level counts and bytes. Resource URLs can contain credentials.
        for (const entry of resources) {
          const match = new URL(entry.name).pathname.match(/\/mapbox\.satellite\/(\d+)\//)
          if (match) level(match[1]).loads++
        }
        for (const page of map.earth.diagnosticImagery.pages().resident)
          level(page.z).cacheBytes += page.bytes
        return {
          resources: completions.length,
          imagery: {
            byLevel,
            deviceMemory: (navigator as Navigator & {deviceMemory?:number}).deviceMemory,
            compressedPages: map.earth.stats.compressedPages,
            cacheBytes: map.earth.stats.cacheBytes,
            encodedBytes: map.earth.stats.encodedBytes,
          },
          timeline: { inputs, intervals, draws, completions },
          p95: samples[Math.floor(samples.length * 0.95)],
          slow: samples.filter(t => t > 33).length,
          pose: [map.target.latitude, map.target.longitude, map.targetDistance, map.tilt],
          ...map.earth.performance.snapshot()
        }
      }
    })
    await move(page)
    const run = await finish.evaluate((stop) => stop())
    await finish.dispose()
    const { draws } = run.timeline
    assert.ok(draws.length > 1 && draws.every((t: number, j: number) => t >= (draws[j - 1] ?? 0)))
    assert.ok(run.p95 && run.cpu.frame && run.pose[3] > 30)
    assert.equal(
      Object.values(run.imagery.byLevel).reduce((sum, row) => sum + row.cacheBytes, 0),
      run.imagery.cacheBytes,
    )
    assert.deepEqual(run.timeline.inputs.map((row) => row[1]), ["tilt", "pan", "in", "in", "out", "out"])
    console.log(i, run.resources, run.slow, run.p95, run.cpu.frame, run.gpu.frame)
    runs.push(run)
  }
  fs.writeFileSync(output, JSON.stringify({ scene, viewport, solarDate, warmup: runs.shift(), runs }, null, 2))
}

async function capture(page: import("playwright").Page, dir: string) {
  const session = await page.context().newCDPSession(page)
  const video: number[] = []
  session.on("Page.screencastFrame", ({ sessionId, metadata, data }) => {
    session.send("Page.screencastFrameAck", { sessionId }).catch(() => {})
    fs.writeFileSync(path.join(dir, video.length + ".jpg"), data, "base64")
    video.push(metadata.timestamp! * 1000)
  })
  await page.mouse.move(720, 450)
  await page.waitForTimeout(6500)
  await page.evaluate(instrument, { engine })
  await session.send("Page.startScreencast", { format: "jpeg", quality: 92, everyNthFrame: 2 })
  await wait(1100)
  await move(page)
  await session.send("Page.stopScreencast")
  const log = await page.evaluate(() => window.motionLog)
  const t0 = log.input.find(r => r[1] === "mousedown")?.[0]
  if (t0 === undefined) throw Error("Missing mousedown")
  assert.ok(video.length > 40 && t0 > video[0] && video.at(-1)! > t0 + 10000)
  assert.equal(log.input.filter(r => r[1] === "wheel").length, 4)
  if (engine === "google")
    assert.ok(
      log.poses.some(r => r[1]?.includes("t")),
      "Google stayed flat"
    )
  else
    assert.ok(log.poses.every(row => {
      if (!row[3]) return false
      const { matchedSamples, feedbackSamples } = row[3]
      assert.ok(matchedSamples >= 0 && matchedSamples <= feedbackSamples)
      const view = row[3].view.split(",")
      return view.length === 6 && view.every(v => v && Number.isFinite(+v))
    }), "incomplete Earth camera pose")
  if (engine === "earth" && scene === "park") {
    // The overhead-to-tilt move can reparent an existing survey patch to a new imagery tile.
    const bindings = await page.evaluate(() => {
      const m = window.probe.map
      let linked = 0, stale = 0
      for (const mesh of m.mapAnchors.children) {
        if (!mesh.visible || !mesh.userData.lidarSurface) continue
        const { uniforms } = m.renderer.properties.get((mesh as ProbeMesh).material) as {uniforms?: ProbeMesh["material"]["uniforms"]}
        if (!uniforms) continue
        linked++
        if (uniforms.toMap !== (mesh as ProbeMesh).material.uniforms.toMap) stale++
      }
      return { linked, stale }
    })
    log.lidarBindings = bindings
    assert.equal(bindings.stale, 0, "LiDAR patch still samples its former imagery tile")
  }
  fs.writeFileSync(
    path.join(dir, "capture.json"),
    JSON.stringify({ scene, engine, viewport, solarDate: engine === "earth" ? solarDate : undefined, t0, video, ...log })
  )
  console.log(
    scene,
    engine,
    video.length,
    "frames",
    [0, 2400, 5100, 7250, 10600].map(t => log.poses.find(r => r[0] > t0 + t)?.[1])
  )
}

async function main() {
  assert.ok(
    folder && Object.hasOwn(views, scene) && ["earth", "google"].includes(engine),
    "Usage: node scripts/record-earth-motion.cts DIRECTORY coast|city|peak|park earth|google [--profile]"
  )
  const live = folder === "--debug"
  if (live) assert.equal(engine, "google")
  if (option) assert.ok(option === "--profile" && engine === "earth")
  const browser = await chromium.launch({
    headless: !live,
    args: live
      ? []
      : ["--enable-gpu", "--use-angle=vulkan", "--enable-features=Vulkan", "--use-vulkan=native"]
  })
  try {
    const page = await browser.newPage({ viewport })
    const errors = browserErrors(page)
    const initial = await (engine === "google" ? google : earth)(page, views[scene as keyof typeof views])
    if (live) {
      await page.evaluate(instrument, { engine, live })
      console.log("F8 toggles diagnostics. Close the browser to exit.")
      return await page.waitForEvent("close", { timeout: 0 })
    }
    const dir = path.resolve(folder, scene, engine)
    fs.mkdirSync(dir, { recursive: true })
    if (option === "--profile" && initial) await profile(page, initial, dir)
    else {
      assert.ok(
        !fs.existsSync(path.join(dir, "capture.json")),
        "Choose a fresh directory for each capture"
      )
      await capture(page, dir)
    }
    if (engine === "earth") assert.deepEqual(errors, [])
  } finally {
    await browser.close()
  }
}
main().catch(reportFailure)
