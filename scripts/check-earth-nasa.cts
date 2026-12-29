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
const views = [
  {
    name: "Africa",
    baseline: 37.35,
    id: "20151031093647",
    utc: "09:31:58",
    lat: -5.310059,
    lon: 24.748535,
    km: 1452314,
  },
  {
    name: "Americas",
    baseline: 34.71,
    id: "20151031164859",
    utc: "16:44:10",
    lat: -5.412598,
    lon: -83.283691,
    km: 1451569,
  },
  {
    name: "Asia",
    baseline: 32.09,
    id: "20151031022436",
    utc: "02:19:47",
    lat: -5.229492,
    lon: 132.736816,
    km: 1453070,
  },
  {
    name: "Indian",
    baseline: 36.98,
    id: "20160320074842",
    utc: "07:43:54",
    lat: -4.313965,
    lon: 57.971191,
    km: 1537597,
    disc: [541, 539, 411],
  },
  {
    name: "Pacific",
    baseline: 30.81,
    id: "20230621210132",
    utc: "20:56:42",
    lat: 19.665527,
    lon: -145.50293,
    km: 1522056,
    disc: [543, 538, 414],
  },
  {
    name: "Europe",
    baseline: 33.84,
    id: "20230621100657",
    utc: "10:02:08",
    lat: 19.731445,
    lon: 18.105469,
    km: 1523602,
    disc: [543, 538, 414],
  },
]
async function capture(browser: import("playwright").Browser, view: (typeof views)[number] & {date?: string}) {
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
    [view.lat, view.lon, 0, 40000000, 0, 0].join(","),
  )
  url.searchParams.set("sun", String(hour))
  // Reproduce the existing 18° square crop on a 24 mm high sensor.
  url.searchParams.set("lens", "full," + 12 / Math.tan(Math.PI / 20))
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
  assert.ok(Math.abs(radius - (view.disc?.[2] ?? 433)) < 6, view.name + " limb radius " + radius)
  await page.evaluate(() => {
    Object.defineProperty(navigator, "clipboard", { value: undefined })
  })
  await page.getByRole("button", { name: "Copy camera link" }).click()
  const shared = new URL(await page.getByLabel("Camera link", { exact: true }).inputValue())
  assert.ok(shared.searchParams.has("view") && shared.searchParams.has("lens"))
  await page.getByText("Match exposure").click()
  await page.getByText(/Matched midtones/).waitFor({timeout: 5000})
  await page.getByText("Undo calibration").click()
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
      Object.assign(view, {date: view.id.slice(0, 8).replace(/(....)(..)(..)/, "$1-$2-$3")})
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
