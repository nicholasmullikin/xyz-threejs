const fs = (require("node:fs/promises") as typeof import("node:fs/promises")),
  path = (require("node:path") as typeof import("node:path")),
  assert: typeof import("node:assert/strict") = require("node:assert/strict")
const previewURL = process.env.EARTH_PREVIEW_URL || "http://127.0.0.1:8011"
async function mapboxToken() {
  const env = await fs
    .readFile(path.join(__dirname, "../../.env.development"), "utf8")
    .catch(() => "")
  const token =
    process.env.MAPBOX_TOKEN ||
    process.env.GATSBY_MAPBOX_TOKEN ||
    env.match(/GATSBY_MAPBOX_TOKEN\s*=\s*["']?([^\s"']+)/)?.[1]
  assert.ok(token, "MAPBOX_TOKEN is required for live map checks")
  return token
}
function redact(value: string) {
  return String(value).replace(
    /(mapbox_token|access_token)=[^\s"')]+/g,
    "$1=[redacted]",
  )
}
function reportFailure(error: unknown) {
  console.error(redact(error instanceof Error ? error.stack || error.message : String(error)))
  process.exitCode = 1
}
async function configurePhotoTest(page: import("playwright").Page, params: { set: (arg0: string, arg1: string) => void }) {
  const memory = Number(process.env.EARTH_PHOTO_MEMORY_GIB || 0)
  const codec = process.env.EARTH_PHOTO_CACHE
  assert.ok(Number.isFinite(memory) && memory >= 0, "invalid EARTH_PHOTO_MEMORY_GIB")
  assert.ok(!codec || ["off", "auto", "bc7", "etc2"].includes(codec), "invalid EARTH_PHOTO_CACHE")
  if (codec) params.set("texture_cache", codec)
  if (memory) await page.addInitScript((value) => {
    Object.defineProperty(navigator, "deviceMemory", { get: () => value })
  }, memory)
}
async function installProbe(page: import("playwright").Page) {
  await page.addInitScript(() =>
    window.addEventListener("earth-ready", event => {
      window.probe = event.detail
      window.captureEarthFrame = (type, quality) => {
        const { map } = window.probe
        // Chromium's OpenGL backend can export incomplete tiles on immediate readback.
        // Submit only at capture time so ordinary frames keep their asynchronous pipeline.
        map.renderer.getContext().flush()
        return map.canvas.toDataURL(type, quality)
      }
    }),
  )
}
function browserErrors(page: import("playwright").Page) {
  const errors: string[] = []
  page.on("pageerror", (e) => errors.push(redact(e.message)))
  page.on("console", (m) => {
    // Chromium reports an unlinked production shader as a repeated WebGL warning.
    if (m.type() !== "error" && m.type() !== "warning") return
    const message = redact(m.text())
    if (
      ((m.type() === "error" && /Shader Error|WebGLProgram|initialization failed/.test(message)) ||
        /INVALID_OPERATION: useProgram: program not valid/.test(message)) &&
      !errors.includes(message)
    ) errors.push(message)
  })
  return errors
}
async function settleImagery(page: import("playwright").Page) {
  const frame = await page.evaluate(() => {
    const map = window.probe.map
    map.update()
    return map.frameNumber
  })
  await page.waitForFunction(
    (previous: number) => window.probe.map.frameNumber > previous,
    frame,
    { polling: 100, timeout: 10000 },
  )
  await page.waitForFunction(
    () => {
      const map = window.probe.map,
        stats = map.earth.stats
      const terrain = map.visibleTileSet.dataSourceTileList.find(
        (e: { dataSource: { name: string } }) => e.dataSource.name === "terrain",
      )
      return (
        stats.cache > 0 &&
        stats.pending === 0 &&
        stats.fading === 0 &&
        terrain?.allVisibleTileLoaded
      )
    },
    null,
    { polling: 100, timeout: 90000 },
  )
}

async function waitForWind(page: import("playwright").Page) {
  // At orbital distances the idle renderer requests just one wind frame per second.
  const start = await page.evaluate(() => window.probe.map.earth.environment.uniforms.cloudTime.value)
  await page.waitForFunction(
    (previous: number) => window.probe.map.earth.environment.uniforms.cloudTime.value > previous,
    start, { timeout: 3000 },
  )
}
async function openControls(page: import("playwright").Page, name: string) {
  const button = page.getByRole("button", { name, exact: true })
  if ((await button.getAttribute("aria-expanded")) !== "true")
    await button.click()
}
// Average over one imagery planning interval on either side of each reversal.
function arrivalDetail(frames: { t: number; matchedSamples: number; meanMissingLevels: number }[], t: number) {
  const near = frames.filter((f) => Math.abs(f.t - t) < 0.17 && f.matchedSamples)
  const samples = near.reduce((n, f) => n + f.matchedSamples, 0)
  const missing = near.reduce((n: number, f: { meanMissingLevels: number; matchedSamples: number }) => n + f.meanMissingLevels * f.matchedSamples, 0)
  return { t, samples, meanMissingLevels: samples ? missing / samples : null }
}
const earthBrowser = {
  arrivalDetail,
  openControls,
  previewURL,
  mapboxToken,
  redact,
  reportFailure,
  installProbe,
  configurePhotoTest,
  browserErrors,
  settleImagery,
  waitForWind,
}
export type EarthBrowser = typeof earthBrowser
module.exports = earthBrowser
