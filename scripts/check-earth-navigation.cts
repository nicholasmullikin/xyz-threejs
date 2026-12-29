// Replay an orbit-to-ground movement. Write snapshots and timing data in the
// supplied directory; EARTH_RECORD_VIDEO=1 also records the actual frames.
// EARTH_FLIGHT_STILLS=1 saves the first rendered frame at each descent stop.
// PNG readback can stall a draw, so measure timings in a separate run.
// EARTH_TRACE_UPLOADS=1 captures CPU texture submission per frame. Set it to
// gpu to additionally collect sparse GPU upload queries instead of frame queries.
const fs: typeof import("node:fs/promises") = require("node:fs/promises")
const path: typeof import("node:path") = require("node:path")
const assert: typeof import("node:assert/strict") = require("node:assert/strict")
const { chromium }: typeof import("playwright") = require("playwright")
const {
  installProbe,
  arrivalDetail,
  browserErrors,
  mapboxToken,
  reportFailure,
} = require("./lib/earth-browser.cts")

const mountain = [
  // time (s), latitude, longitude, target height (m), distance (m), tilt, heading
  [0, 44, -124, 0, 4800000, 30, 0],
  [5, 49.8, -123, 0, 210000, 35, 330],
  [10, 49.92, -123.03, 1300, 15000, 58, 335],
  [15, 49.95, -123.04, 1650, 1800, 76, 330],
  [19, 49.95, -123.04, 1650, 1800, 76, 330],
  [23, 49.95, -123.04, 1650, 1800, 76, 55],
  [26, 49.95, -123.04, 1650, 1800, 76, 330],
  [30, 49.95, -123.04, 1650, 1800, 76, 330],
  [35, 49.35, -123.1, 0, 190000, 50, 300],
  [40, 46.0, -124, 0, 3200000, 68, 320],
]
// Reverse before the high-resolution imagery has time to settle.
function descent(latitude: number, longitude: number, altitude: number, distance: number) {
  const far = [latitude, longitude, altitude, distance * 128, 20, 0]
  const near = [latitude, longitude, altitude, distance, 48, 0]
  return [
    [0, ...far],
    [3, ...far],
    [4.67, ...near],
    [6.34, ...far],
    [8, ...far],
    [9.67, ...near],
    [11.34, ...far],
    [13, ...far],
  ]
}
const routes = {
  mountain,
  descent: descent(46.8892, -121.80455, 2220, 14326),
  "city-descent": descent(40.751, -73.986, 20, 2580),
  "chicago-descent": descent(41.883, -87.632, 184, 2100),
  "tokyo-descent": descent(35.692, 139.696, 36, 2100),
  coast: [
    [0, 33.8, -121, 0, 900000, 25, 320],
    [6, 34.38, -119.88, 0, 9000, 55, 320],
    [12, 34.406, -119.846, 8, 370, 78, 320.12],
    [18, 34.406, -119.846, 8, 370, 78, 320.12],
    [23, 34.415, -119.852, 12, 440, 72, 130],
    [29, 34.406, -119.846, 8, 370, 78, 320.12],
    [35, 34.406, -119.846, 8, 370, 78, 320.12],
    [40, 34.6, -120.3, 0, 420000, 60, 300],
  ],
  city: [
    [0, 40.3, -74.3, 0, 300000, 30, 10],
    [7, 40.73, -73.99, 0, 12500, 55, 25],
    [14, 40.751, -73.986, 45, 850, 71, 22],
    [20, 40.751, -73.986, 45, 850, 71, 22],
    [26, 40.757, -73.98, 45, 800, 69, 215],
    [31, 40.751, -73.986, 45, 850, 71, 22],
    [36, 40.751, -73.986, 45, 850, 71, 22],
    [40, 40.8, -74.2, 0, 220000, 30, 10],
  ],
  dateline: [
    [0, -17, 177, 0, 1100000, 45, 80],
    [8, -16.85, 179.8, 0, 75000, 65, 80],
    [15, -16.82, -179.96, 0, 8500, 72, 100],
    [20, -16.82, -179.96, 0, 8500, 72, 100],
    [25, -16.8, 179.97, 0, 6500, 66, 250],
    [30, -16.82, -179.96, 0, 8500, 72, 100],
    [35, -16.82, -179.96, 0, 8500, 72, 100],
    [40, -18.3, -178.8, 0, 1100000, 40, 100],
  ],
}
const launches = {
  discrete: [
    "--enable-gpu",
    "--use-angle=vulkan",
    "--enable-features=Vulkan",
    "--use-vulkan=native",
  ],
  integrated: [
    "--ozone-platform=x11",
    "--enable-gpu",
    "--use-angle=gl-egl",
    "--ignore-gpu-blocklist",
  ],
  software: ["--use-angle=swiftshader", "--enable-unsafe-swiftshader"],
}
function summary(values: number[]) {
  if (!values.length) return null
  const sorted = [...values].sort((a, b) => a - b)
  return {
    count: values.length,
    p50: sorted[sorted.length >> 1],
    p95: sorted[Math.floor(0.95 * sorted.length)],
    over50: sorted.filter(x => x > 50).length,
  }
}
async function main() {
  const out = path.resolve(process.argv[2] || "/tmp/earth-navigation")
  await fs.mkdir(out, { recursive: true })
  const route = process.env.EARTH_FLIGHT_ROUTE || "mountain"
  const city = route.endsWith("-descent")
  assert.ok(Object.hasOwn(routes, route), "unknown EARTH_FLIGHT_ROUTE")
  const hold = process.env.EARTH_FLIGHT_HOLD === "1"
  assert.ok(!hold || city, "EARTH_FLIGHT_HOLD requires a city descent")
  const pathFrames = routes[route as keyof typeof routes]
  const views = hold ? [...pathFrames.slice(0, 3), [16, ...pathFrames[2].slice(1)]] : pathFrames
  const stops = route.endsWith("descent") ? (hold ? [views[2]] : [views[2], views[5]]) : []
  const capture = process.env.EARTH_FLIGHT_STILLS === "1"
  assert.ok(!capture || stops.length, "EARTH_FLIGHT_STILLS requires a descent route")
  const engine = process.env.EARTH_FLIGHT_GPU || "discrete",
    args = launches[engine as keyof typeof launches]
  assert.ok(args, "invalid EARTH_FLIGHT_GPU")
  const profile = process.env.EARTH_FLIGHT_CACHE
  let b, context
  try {
    const video = process.env.EARTH_RECORD_VIDEO === "1"
    const mobile = process.env.EARTH_FLIGHT_MOBILE === "1"
    const viewport = mobile ? { width: 390, height: 844 } : { width: 960, height: 720 }
    const options = {
      viewport,
      isMobile: mobile,
      hasTouch: mobile,
      deviceScaleFactor: Number(process.env.EARTH_FLIGHT_DPR || (mobile ? 2 : 1)),
      ...(video
        ? { recordVideo: { dir: out, size: viewport } }
        : {}),
    }
    if (profile) {
      context = await chromium.launchPersistentContext(path.resolve(profile), {
        ...options,
        args,
      })
    } else {
      b = await chromium.launch({ args })
      context = await b.newContext(options)
    }
    const p = context.pages()[0] || (await context.newPage()),
      cdp = await context.newCDPSession(p),
      errors = browserErrors(p)
    const requests = new Map<string, { group: string; received: number }>(),
      net: Record<string, {started: number; finished: number; failed: number; transferred: number; canceled: number; canceledBodyBytes: number}> = {}
    await cdp.send("Network.enable")
    if (process.env.EARTH_FLIGHT_NETWORK === "constrained") {
      await cdp.send("Network.emulateNetworkConditions", {
        offline: false,
        latency: 150,
        downloadThroughput: 500000,
        uploadThroughput: 125000,
      })
    }
    cdp.on("Network.requestWillBeSent", (e) => {
      const url = new URL(e.request.url)
      const group = url.pathname.includes("/mapbox.satellite/")
        ? "imagery"
        : url.pathname.includes("/mapbox.terrain-rgb/")
          ? "elevation"
          : url.host.includes("openfreemap")
            ? "buildings"
            : url.protocol.startsWith("http")
              ? "other"
              : null
      if (!group) return
      requests.set(e.requestId, { group, received: 0 })
      net[group] ||= {
        started: 0, finished: 0, failed: 0, transferred: 0,
        canceled: 0, canceledBodyBytes: 0,
      }
      net[group].started++
    })
    // Canceled downloads never emit loadingFinished. Count the encoded body chunks seen so far.
    cdp.on("Network.dataReceived", (e) => {
      const request = requests.get(e.requestId)
      if (request) request.received += e.encodedDataLength
    })
    cdp.on("Network.loadingFinished", (e) => {
      const group = requests.get(e.requestId)?.group
      if (group) {
        net[group].finished++
        net[group].transferred += e.encodedDataLength
        requests.delete(e.requestId)
      }
    })
    cdp.on("Network.loadingFailed", (e) => {
      const request = requests.get(e.requestId)
      if (request) {
        const totals = net[request.group]
        totals.failed++
        if (e.canceled) {
          totals.canceled++
          totals.canceledBodyBytes += request.received
        }
        requests.delete(e.requestId)
      }
    })
    const uploadMode = process.env.EARTH_TRACE_UPLOADS
    if (uploadMode === "1" || uploadMode === "gpu")
      await require("./lib/earth-upload-probe.cts").installUploadProbe(
        p,
        uploadMode === "gpu",
      )
    await installProbe(p)
    const url = new URL(
      "/harp/rendering_globe-atmosphere.html",
      process.env.EARTH_PREVIEW_URL || "http://127.0.0.1:8014",
    )
    url.searchParams.set("mapbox_token", await mapboxToken())
    // A shared pose suppresses the demo's independent opening animation.
    url.searchParams.set("view", routes[route as keyof typeof routes][0].slice(1).join(","))
    if (route.endsWith("descent")) url.searchParams.set("cloud", "off")
    if (city) url.searchParams.set("sun", route === "tokyo-descent" ? "19.21" : "9.46")
    await p.goto(url.href, { waitUntil: "domcontentloaded" })
    await p.waitForFunction(() => window.probe?.map.earth)
    const {shots, ...run} = await p.evaluate(async ({ views, city, shotTimes }: {views: number[][]; city: boolean; shotTimes: number[]}) => {
      const shots: {t: number; distance: number; png: string}[] = []
      const m = window.probe.map,
        frames: {ms: number; t: number; moving: boolean; distance: number; drawCalls: number; triangles: number; centerBuildingFade?: number; centerElevationLevel: number | null; matchedSamples: number; feedbackSamples: number; meanMissingLevels: number | null}[] = [],
        trace: Record<string, unknown>[] = []
      const gl = m.renderer.getContext(),
        ext = gl.getExtension("WEBGL_debug_renderer_info")
      const renderer = ext
        ? gl.getParameter(ext.UNMASKED_RENDERER_WEBGL)
        : gl.getParameter(gl.RENDERER)
      let previous: number | undefined,
        moving = false
      const buildings = city && m.getDataSourceByName("buildings")
      const key = buildings && buildings.getTilingScheme().getTileKey(m.target, 14)!.mortonCode()
      const start = performance.now()
      const draw = () => {
        const now = performance.now()
        if (previous !== undefined) {
          const { matchedSamples, feedbackSamples, meanMissingLevels } = m.earth.stats
          const terrain = m.visibleTileSet.dataSourceTileList.find((e: { dataSource: { name: string } }) => e.dataSource.name === "terrain")
          let centerElevationLevel = null
          if (terrain) {
            const target = m.target.clone()
            target.altitude = undefined
            for (const tile of terrain.renderedTiles.values()) {
              if (!tile.geoBox.contains(target)) continue
              const mesh = (tile.objects as ProbeMesh[]).find(o => o.isMesh)
              if (!mesh) continue
              // A cropped parent can be drawn under a finer tile key.
              const meta = mesh.geometry.userData.attributeMetadata?.position
              centerElevationLevel = meta?.terrainNativeSourceLevel ?? meta?.terrainSourceLevel ?? tile.tileKey.level
              break
            }
          }
          let centerBuildingFade
          if (city) {
            centerBuildingFade = 0
            const entry = m.visibleTileSet.dataSourceTileList.find((e: import("@xyzmaps/harp-mapview").DataSourceTileList) => e.dataSource === buildings)
            for (const tile of entry?.renderedTiles.values() ?? []) {
              if (tile.tileKey.mortonCode() !== key) continue
              centerBuildingFade = (tile.objects as ProbeMesh[]).find(o => o.isMesh)?.material.uniforms.tileFade.value ?? 0
              break
            }
          }
          const t = (now - start) / 1000
          if (shots.length < shotTimes.length && t >= shotTimes[shots.length])
            shots.push({ t, distance: m.targetDistance, png: window.captureEarthFrame().split(",")[1] })
          frames.push({
            ms: now - previous,
            t,
            moving,
            distance: m.targetDistance,
            drawCalls: m.renderer.info.render.calls,
            triangles: m.renderer.info.render.triangles,
            centerElevationLevel,
            centerBuildingFade,
            matchedSamples,
            feedbackSamples,
            meanMissingLevels: matchedSamples ? meanMissingLevels : null,
          })
        }
        previous = now
      }
      const uploads = window.earthUploadTrace
      const startFrame = () => {
        uploads.frame++
      }
      if (uploads) m.addEventListener("render" as import("@xyzmaps/harp-mapview").MapViewEventNames.Render, startFrame)
      m.addEventListener("didrender" as import("@xyzmaps/harp-mapview").MapViewEventNames.AfterRender, draw)
      const lerp = (a: number, b: number, t: number) => a + (b - a) * t
      let bucket = -1
      await new Promise<void>(resolve => {
        function tick(now: number) {
          const t = (now - start) / 1000,
            end = views[views.length - 1][0]
          const i = views.findIndex((v: number[]) => v[0] > t)
          const to = views[i < 0 ? views.length - 1 : i],
            from = views[i < 0 ? views.length - 1 : Math.max(0, i - 1)]
          let f =
            from === to
              ? 1
              : Math.max(0, Math.min(1, (t - from[0]) / (to[0] - from[0])))
          f = f * f * (3 - 2 * f)
          moving = from.some((v: number, j: number) => j > 0 && v !== to[j])
          if (moving || previous === undefined)
            m.lookAt({
              target: {
                latitude: lerp(from[1], to[1], f),
                longitude:
                  ((from[2] +
                    f * (((to[2] - from[2] + 540) % 360) - 180) +
                    540) %
                    360) -
                  180,
                altitude: lerp(from[3], to[3], f),
              },
              distance: Math.exp(lerp(Math.log(from[4]), Math.log(to[4]), f)),
              tilt: lerp(from[5], to[5], f),
              heading: from[6] + f * (((to[6] - from[6] + 540) % 360) - 180),
            })
          if (Math.floor(t) !== bucket) {
            bucket = Math.floor(t)
            const terrain = m.visibleTileSet.dataSourceTileList.find(
              (e: { dataSource: { name: string } }) => e.dataSource.name === "terrain",
            )
            trace.push({
              t,
              sceneScale:
                m.dynamicPixelRatio === undefined
                  ? 1
                  : m.dynamicPixelRatio / m.pixelRatio,
              terrain: terrain?.renderedTiles.size ?? 0,
              imagery: { ...m.earth.stats },
            })
          }
          if (t >= end) resolve()
          else requestAnimationFrame(tick)
        }
        requestAnimationFrame(tick)
      })
      m.removeEventListener("didrender" as import("@xyzmaps/harp-mapview").MapViewEventNames.AfterRender, draw)
      if (uploads) m.removeEventListener("render" as import("@xyzmaps/harp-mapview").MapViewEventNames.Render, startFrame)
      return {
        renderer,
        shots,
        frames,
        trace,
        ...(uploads ? { uploads } : {}),
        profile: m.earth.performance.snapshot(),
      }
    }, { views, city, shotTimes: capture ? stops.map(([t]) => t) : [] })
    if (capture) {
      assert.equal(shots.length, stops.length, "missed a descent stop")
      for (const [i, shot] of shots.entries()) {
        const bytes = Buffer.from(shot.png, "base64")
        assert.ok(bytes.length > 0 && shot.t - stops[i][0] < .17, "missing or late descent capture")
        await fs.writeFile(path.join(out, "arrival" + i + ".png"), bytes)
      }
    }
    await p.screenshot({ path: path.join(out, "orbit.jpg") })
    const frames = summary(run.frames.filter((f: {moving: boolean}) => f.moving).map((f: {ms: number}) => f.ms))
    const arrivals = route.endsWith("descent") ? stops.map(([t]) => arrivalDetail(run.frames, t)) : undefined
    const centerReady = hold && run.frames.find(frame => (frame.centerBuildingFade ?? 0) >= .9)
    const centerWaitMs = hold ? (centerReady ? Math.round(1000 * Math.max(0, centerReady.t - views[2][0])) : null) : undefined
    const result = {
      engine,
      centerWaitMs,
      arrivals,
      route,
      movingIntervalsMs: frames,
      network: net,
      errors,
      ...run,
      shots: capture ? shots.map(({t, distance}, i) => ({t, distance, file: "arrival" + i + ".png"})) : undefined,
      uploadSummary: run.uploads ? require("./lib/earth-upload-probe.cts").summarizeUploads(run.uploads) : undefined,
    }
    await fs.writeFile(
      path.join(out, "navigation.json"),
      JSON.stringify(result, null, 2),
    )
    if (video) {
      const recording = p.video()
      assert.ok(recording)
      await p.close()
      await recording.saveAs(path.join(out, "navigation.webm"))
      await recording.delete()
    }
    console.log(
      JSON.stringify({ renderer: run.renderer, frames, arrivals, centerWaitMs, net, errors }, null, 2),
    )
    assert.deepEqual(errors, [])
    assert.ok(run.frames.some((f: { drawCalls: number; triangles: number }) => f.drawCalls > 0 && f.triangles > 0), "Missing renderer statistics")
    for (const totals of Object.values(net)) {
      assert.ok(totals.canceled <= totals.failed)
      assert.ok(Number.isFinite(totals.canceledBodyBytes) && totals.canceledBodyBytes >= 0)
    }
    if (hold) assert.ok(centerReady, "The central building tile never reached 90% opacity")
    else if (city)
      assert.ok(run.frames.some(f => (f.centerBuildingFade ?? 0) > 0), "No central buildings during either descent")
    if (arrivals) {
      for (const { t, meanMissingLevels } of arrivals) {
        assert.ok(Number.isFinite(meanMissingLevels), "Missing imagery statistics at " + t + " s")
        assert.ok(
          run.frames.some((f: {t: number; distance: number; matchedSamples: number; centerElevationLevel: number | null}) => Math.abs(f.t - t) < 0.3 && f.distance < routes[route as keyof typeof routes][2][4] * 1.12 && f.matchedSamples && Number.isFinite(f.centerElevationLevel)),
          "No terrain samples at the bottom of the descent near " + t + " s",
        )
      }
    }
  } finally {
    if (b) await b.close()
    else await context?.close()
  }
}
main().catch(reportFailure)
