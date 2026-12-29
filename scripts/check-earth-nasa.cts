// Exercise the shipped viewer. The references stay local so a new day or a
// network failure can't silently change the photographs being compared.
const assert: typeof import("node:assert/strict") = require("node:assert/strict")
const fs: typeof import("node:fs/promises") = require("node:fs/promises")
const path: typeof import("node:path") = require("node:path")
const { chromium }: typeof import("playwright") = require("playwright")
const {
  installProbe,
  browserErrors,
  previewURL,
  reportFailure,
} = require("./lib/earth-browser.cts")
const sharp: typeof import("sharp") = require("sharp")
const { solarUtc } = require("./lib/earth-source.cts").load("ephemeris")
const { align, compare } = require("./lib/earth-photo-diff.cts")
const output = path.resolve(process.argv[2] || "/tmp/earth-nasa")
const epic: typeof import("../@xyzmaps/harp-examples/src/earth/epic.json") =
  require("../@xyzmaps/harp-examples/src/earth/epic.json")
const baseline: Record<string, number> = {
  Africa: 37.35, Americas: 34.71, Asia: 32.09, Indian: 36.98, Pacific: 30.81, Europe: 33.84
}
const views = epic.views.map(view => ({
  ...view, baseline: baseline[view.name],
  date: view.id.slice(0, 8).replace(/(....)(..)(..)/, "$1-$2-$3"),
}))
async function capture(browser: import("playwright").Browser, view: (typeof views)[number]) {
  const page = await browser.newPage({
    viewport: { width: 1080, height: 1080 },
  })
  const errors = browserErrors(page)
  await installProbe(page)
  const time = Date.parse(view.date + "T" + view.utc + "Z")
  let midnight = Date.parse(view.date + "T00:00:00Z")
  // An early UTC observation can fall on the previous local solar day.
  if (time < solarUtc(midnight, 0)) midnight -= 86400000
  await page.clock.setFixedTime(new Date(midnight))
  let hour = 12
  for (let i = 0; i < 3; i++)
    hour += (time - solarUtc(midnight, hour)) / 3600000
  assert(hour >= 0 && hour < 24 && Math.abs(time - solarUtc(midnight, hour)) < 1000)
  const url = new URL("/harp/rendering_globe-atmosphere.html", previewURL)
  url.searchParams.set(
    "view",
    [view.lat, view.lon, 0, epic.distance, 0, 0].join(","),
  )
  url.searchParams.set("sun", String(hour))
  // Reproduce the existing 18° square crop on a 24 mm high sensor.
  url.searchParams.set("lens", "full," + 12 / Math.tan(epic.fov * Math.PI / 360))
  const references: string[] = []
  page.on("request", request => {
    if (request.url().includes("/resources/earth/epic/")) references.push(request.url())
  })
  await page.context().route("**/*", (route: import("playwright").Route) => {
    const request = new URL(route.request().url())
    if (request.origin !== url.origin) return route.abort()
    if (process.env.EARTH_PREVIEW_URL) return route.continue()
    if (!request.pathname.startsWith("/harp/"))
      return route.abort()
    return route.fulfill({
      path: path.join(__dirname, "../dist/earth", request.pathname.slice("/harp/".length)),
    })
  })
  await page.goto(url.href)
  await page.waitForFunction(() => window.probe?.map.earth)
  await page.evaluate(() => {
    const { map } = window.probe
    map.pixelRatio = 1
    map.resize(1080, 1080)
    if (!map.earth.lens.current || Math.abs(map.camera.fov - 18) > 1e-6)
      throw new Error("Photo lens did not reproduce the comparison field of view")
    map.update()
  })
  await page.waitForFunction(
    () => {
      const { map } = window.probe,
        { status } = map.earth.environment
      return (
        status.cloudReady &&
        status.noiseReady &&
        status.nightReady &&
        map.earth.textured &&
        map.visibleTileSet.dataSourceTileList.some(
          (s: import("@xyzmaps/harp-mapview").DataSourceTileList) => s.dataSource.name === "terrain" && s.allVisibleTileLoaded,
        )
      )
    },
    null,
    { timeout: 60000 },
  )
  const frame = await page.evaluate(() => {
    const { map } = window.probe,
      env = map.earth.environment
    map.dynamicPixelRatio = undefined
    const update = env.update
    env.update = (mode: string) => update(mode, 0)
    env.uniforms.cloudTime.value = 0
    // Warm the temporal cloud history and copy before WebGL clears the frame.
    for (let i = 0; i < 16; i++) map.renderSync()
    // Finish the GPU work before Chromium snapshots a non-preserved drawing buffer.
    const gl = map.renderer.getContext()
    gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array(4))
    return {
      png: map.canvas.toDataURL(),
      focal: map.focalLength,
      distance: map.camera.position.length(),
      target: map.target,
      sun: map.earth.sun.toArray(),
    }
  })
  // Use the original photo for the limb fit, independent of the resampled comparison.
  await page.getByRole("button", { name: "Camera", exact: true }).click()
  await page.getByLabel("Local reference photo").setInputFiles(
    path.join(__dirname, "fixtures/epic/epic_1b_" + view.id + ".jpg"),
  )
  await page.getByText("Fit whole globe").click()
  const fitted = await page.evaluate(() => window.probe.map.earth.lens.current)
  assert.ok(fitted && fitted.format === "full")
  const radius = fitted.focalMm * 1080 / 24 * Math.tan(Math.asin(6378137 / frame.distance))
  assert.ok(Math.abs(radius - view.disc[2]) < 6, view.name + " limb radius " + radius)
  await page.evaluate(() => {
    Object.defineProperty(navigator, "clipboard", { value: undefined })
  })
  await page.getByRole("button", { name: "Copy camera link" }).click()
  const shared = new URL(await page.getByLabel("Camera link", { exact: true }).inputValue())
  assert.ok(shared.searchParams.has("view") && shared.searchParams.has("lens"))
  await page.getByText("Match exposure").click()
  await page.getByText(/Matched midtones/).waitFor({timeout: 5000})
  await page.getByText("Undo calibration").click()
  assert.equal(references.length, 0, "The gallery should load on demand")
  await page.evaluate(() => window.probe.map.earth.setSunHour(0))
  await page.getByRole("button", { name: "Compare photographs" }).click()
  const gallery = page.getByRole("dialog")
  await gallery.getByLabel("Reference photograph").selectOption(view.id)
  const photo = gallery.locator("img")
  await photo.waitFor()
  const live = await photo.evaluate((img: HTMLImageElement) => {
    const { map } = window.probe
    map.renderSync()
    return {
      src: img.src, width: img.getBoundingClientRect().width, focal: map.focalLength,
      lat: map.target.latitude, lon: map.target.longitude, sun: map.earth.sun.toArray(),
    }
  })
  assert.ok(live.src.endsWith("/" + view.id + ".webp"))
  assert.ok(references.length <= 2, "Only selected images should be requested")
  assert.ok(Math.abs(live.lat - view.lat) < 0.01 && Math.abs(live.lon - view.lon) < 0.01)
  assert.ok(Math.abs(live.width * frame.focal / 1080 - live.focal) < 1)
  assert.ok(live.sun.every((v, i) => Math.abs(v - frame.sun[i]) < 0.0001), "Observation time mismatch")
  const split = gallery.getByRole("slider")
  await split.press("End")
  assert.equal(await split.inputValue(), "100")
  if (view.id === views[0].id) {
    // No external network in this test. Exercise the on-demand path and a failed download.
    const picker = gallery.getByLabel("Reference photograph")
    const paris = "https://eol.jsc.nasa.gov/DatabaseImages/ESC/large/ISS030/ISS030-E-217775.JPG"
    const tahiti = "https://eol.jsc.nasa.gov/DatabaseImages/ESC/large/ISS030/ISS030-E-183777.JPG"
    await page.route(url => url.href === paris || url.href === tahiti, async route => {
      const body = await sharp({create: {width: 4256, height: 2832, channels: 3, background: "black"}}).jpeg().toBuffer()
      await route.fulfill({body, contentType: "image/jpeg"})
    })
    await picker.selectOption("ISS030-E-217775")
    await gallery.getByText(/Median landmark error/).waitFor()
    assert.equal(await photo.getAttribute("src"), paris)
    const projected = await photo.evaluate((image: HTMLImageElement) => {
      const {map} = window.probe
      map.renderSync()
      const matrix = new DOMMatrix(getComputedStyle(image).transform)
      const point = matrix.transformPoint(new DOMPoint(2117, 1734))
      // Paris landmark 4 in the original control-point file.
      const landmark = map.projection.projectPoint(
        { latitude: 48.863719, longitude: 2.301413, altitude: map.target.altitude },
        new window.probe.THREE.Vector3(),
      ).project(map.camera)
      return [point.x - landmark.x * map.canvas.clientWidth / 2,
        point.y + landmark.y * map.canvas.clientHeight / 2,
        map.earth.environment.uniforms.cloudsEnabled.value]
    })
    assert.ok(Math.hypot(projected[0], projected[1]) < 5, "Paris landmark missed the live camera")
    assert.equal(projected[2], 0)
    await picker.selectOption("ISS030-E-183777")
    await photo.waitFor()
    const [flat, ridge] = await photo.evaluate((image: HTMLImageElement) => {
      const {map} = window.probe
      const provider = map.elevationProvider
      if (!provider) throw new Error("Missing elevation provider")
      try {
        // The coastline stays at sea level when the central ridge loads.
        return [0, 325].map(height => {
          map.setElevationProvider({...provider, getCameraTarget: camera =>
            camera.position.clone().setLength(6378137 + height)})
          map.renderSync()
          return { altitude: map.target.altitude ?? 0, scale: new DOMMatrix(getComputedStyle(image).transform).a }
        })
      } finally {
        map.setElevationProvider(provider)
      }
    })
    assert.ok(Math.abs(ridge.altitude - flat.altitude - 325) < 1)
    assert.ok(Math.abs(ridge.scale / flat.scale - 1) < 0.001, "Ridge stretched coastal lights")
    await picker.selectOption("ISS030-E-237358")
    await gallery.getByText(/Photo unavailable/).waitFor()
    assert.ok(await split.isDisabled())
    await picker.selectOption(view.id)
    await photo.waitFor()
    assert.ok(await split.isEnabled())
  }
  await gallery.getByRole("button", { name: "Done" }).click()
  await gallery.waitFor({ state: "detached" })
  assert.deepEqual(await page.evaluate(() => window.probe.map.earth.lens.current), fitted)
  await page.close()
  assert.deepEqual(errors, [])
  assert.ok(
    Math.abs(frame.target.latitude - view.lat) < 0.01 &&
      Math.abs(frame.target.longitude - view.lon) < 0.01,
  )
  const pixels = await sharp(Buffer.from(frame.png.split(",")[1], "base64"))
    .removeAlpha()
    .raw()
    .toBuffer()
  return { pixels, focal: frame.focal, distance: frame.distance }
}

async function main() {
  await fs.mkdir(output, { recursive: true })
  const browser = await chromium.launch({
    args: [
      "--enable-gpu",
      "--use-angle=vulkan",
      "--enable-features=Vulkan",
      "--use-vulkan=native",
    ],
  })
  try {
    const results = []
    for (const view of views) {
      const frame = await capture(browser, view)
      const raw = { width: 1080, height: 1080, channels: 3 } as const
      const photo = await sharp(
        path.join(__dirname, "fixtures/epic/epic_1b_" + view.id + ".jpg"),
      )
        .raw()
        .toBuffer()
      const { reference, radius } = align(photo, frame, view.km, view.disc)
      const { heat, metrics } = compare(reference, frame.pixels, radius)
      for (const [key, image] of Object.entries({
        reference,
        render: frame.pixels,
        heat,
      }))
        await sharp(image, { raw })
          .png()
          .toFile(path.join(output, view.name + "-" + key + ".png"))
      console.log(view.name, metrics)
      results.push({ ...view, ...metrics })
    }
    await fs.writeFile(
      path.join(output, "metrics.json"),
      JSON.stringify(results, null, 2),
    )
    await fs.writeFile(path.join(output, "index.html"), report(results))
    console.log("Report", path.join(output, "index.html"))
    for (const row of results) {
      assert.ok(row.contrast > 10, row.name + " has little visible detail")
      assert.ok(
        row.blockMAE <= row.baseline + 5,
        row.name + " broad color error regressed",
      )
    }
  } finally {
    await browser.close()
  }
}
main().catch(reportFailure)

function report(rows: {name: string; utc: string; date: string; id: string; pixelMAE: number; blockMAE: number; baseline: number; rgbBias: number[]; centerBias: number; rimBias: number}[]) {
  return `<!doctype html><html lang="en"><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Earth • NASA comparison</title>
<style>
body{background:#090e14;color:#e7eff8;margin:4vw auto;width:92%;max-width:1250px;font:16px/1.5 system-ui}
h1,h2{letter-spacing:-.035em;margin-bottom:0}h2{margin-top:2em}p{color:#becbd8;margin:.45em 0 1em}
a{color:#8edbff}figure{margin:0}figcaption{margin:.5em 0;color:#9cb2c9}
section{display:grid;grid-template-columns:1fr 1fr;gap:1em}img{display:block;width:100%}
div{position:relative}div img+img{position:absolute;inset:0;clip-path:inset(0 50% 0 0)}
input{width:100%;margin:1em 0;accent-color:#8edbff}strong{color:white}
@media(max-width:650px){section{grid-template-columns:1fr}}
</style>
<h1>Earth against NASA EPIC</h1>
<p>NASA EPIC on NOAA DSCOVR · <a href="metrics.json">Measurements</a></p>
<p>Drag to compare the aligned photograph on the left with the simulator on the right.
Yellow marks larger RGB differences. Space and the outermost 2% of the radius are excluded.
Clouds are simulated independently of the day's weather.</p>
${rows
  .map(
    (r) => `<h2>${r.name}</h2>
<p>${r.date} · ${r.utc} UTC · <a href="https://epic.gsfc.nasa.gov/archive/natural/${r.date.replaceAll("-", "/")}/jpg/epic_1b_${r.id}.jpg">Original NASA photo</a> · <a href="${r.name}-render.png">Renderer capture</a></p>
<section>
<figure><figcaption>NASA / Simulator</figcaption><div><img src="${r.name}-render.png" alt="Simulated ${r.name}"><img src="${r.name}-reference.png" alt="NASA view of ${r.name}"></div>
<input aria-label="NASA share of ${r.name} comparison" type="range" value="50" oninput="this.previousElementSibling.lastChild.style.clipPath='inset(0 '+(100-this.value)+'% 0 0)'"></figure>
<figure><figcaption>Absolute difference</figcaption><img src="${r.name}-heat.png" alt="Color differences over ${r.name}"></figure>
</section>
<p>Mean absolute RGB error out of 255 · per pixel <strong>${r.pixelMAE}</strong> · 36 px blocks <strong>${r.blockMAE}</strong> · regression baseline ${r.baseline}</p>
<p>Simulator minus NASA · red, green, blue <strong>${r.rgbBias.join(", ")}</strong> · central brightness <strong>${r.centerBias}</strong> · rim brightness <strong>${r.rimBias}</strong></p>`,
  )
  .join("")}</html>`
}
