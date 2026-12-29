// Generate the simulator half of the ISS comparison. The film stays on YouTube.
const { chromium }: typeof import("playwright") = require("playwright")
const fs: typeof import("node:fs/promises") = require("node:fs/promises")
const path: typeof import("node:path") = require("node:path")
const assert: typeof import("node:assert/strict") = require("node:assert/strict")
const { installProbe, browserErrors, reportFailure } = require("./lib/earth-browser.cts")

async function main() {
  const dir = process.argv[2]
  const lossless = process.argv.includes("--lossless")
  const regional = process.argv.includes("--regional")
  const poses = JSON.parse(await fs.readFile(path.join(dir, "poses.json"), "utf8"))
  const browser = await chromium.launch({ args: [
    "--enable-gpu", "--use-angle=vulkan", "--enable-features=Vulkan", "--use-vulkan=native",
  ] })
  try {
    const page = await browser.newPage({ viewport: { width: 1920, height: 1080 } })
    const errors = browserErrors(page)
    await installProbe(page)
    await page.clock.setFixedTime(new Date("2018-10-06T00:00:00Z"))
    const url = new URL("/harp/rendering_globe-atmosphere.html", process.env.EARTH_PREVIEW_URL)
    url.searchParams.set("view", "23,112,0,580000,49,97")
    url.searchParams.set("sun","9")
    url.searchParams.set("cloud","off")
    if (regional) url.searchParams.set("nightImagery", "regional")
    await page.route("**/*", (route: import("playwright").Route) => {
      const request = new URL(route.request().url())
      if (request.origin === url.origin || (regional && request.origin === "https://gibs.earthdata.nasa.gov" &&
          request.pathname.startsWith("/wmts/epsg3857/best/VIIRS_Night_Lights/"))) return route.continue()
      return route.abort()
    })
    await page.goto(url.href)
    await page.waitForFunction(() => window.probe?.map.earth.environment.status.nightReady)
    await page.evaluate(() => {
      const m = window.probe.map
      m.pixelRatio = 1
      m.dynamicPixelRatio = undefined
      m.setFovCalculation({ type: "fixed", fov: 90 })
      window.pose = ([pos, right, down, forward]: number[][]) => {
        const c = m.camera
        c.position.fromArray(pos)
        const rotation = c.matrix.clone().makeBasis(
          c.up.clone().fromArray(right), c.up.clone().fromArray(down).negate(),
          c.up.clone().fromArray(forward).negate())
        c.quaternion.setFromRotationMatrix(rotation)
        c.updateMatrixWorld()
        m.renderSync()
      }
    })
    await page.evaluate((pose: number[][]) => window.pose(pose), poses[0])
    if (regional) await page.waitForFunction(() => window.probe.map.earth.environment.status.nightPilot?.blend === 1)
    else await page.waitForTimeout(2000)
    if (process.argv.includes("--offshore")) {
      assert(!lossless, "Paired offshore recordings require JPEG")
      await fs.mkdir(path.join(dir, "before"), {recursive:true})
      const lights = JSON.parse(await fs.readFile(path.join(dir, "offshore.json"), "utf8"))
      assert(lights.length && lights.every(([lon, lat, weight]: number[]) =>
        [lon, lat, weight].every(Number.isFinite) && Math.abs(lon) <= 180 && Math.abs(lat) <= 90 &&
        weight > 0 && weight <= 1))
      await page.evaluate(require("./iss/offshore.cts"), lights)
    }
    for (let i=0;i<poses.length;i++) {
      const frame = await page.evaluate(({pose, lossless}: {pose: number[][]; lossless: boolean}) => {
        window.pose(pose)
        const m=window.probe.map
        return { before: window.beforeOffshore, data: window.captureEarthFrame(lossless ? "image/png" : "image/jpeg", .96), zoom:m.zoomLevel, light:m.earth.environment.status.nightPage, focal:m.focalLength,
          position:m.camera.position.toArray(), size:[m.canvas.width,m.canvas.height] }
      }, {pose: poses[i], lossless})
      if (i%100===0) console.log(i,frame.zoom,frame.light,frame.focal,frame.size,frame.position)
      assert.deepEqual(frame.size,[1920,1080])
      assert.ok(Math.abs(frame.focal-540)<1)
      assert.ok(frame.position.every((v: number,j: string | number)=>Math.abs(v-poses[i][0][j])<1))
      await fs.writeFile(path.join(dir,i+(lossless ? ".png" : ".jpg")),Buffer.from(frame.data.split(",")[1],"base64"))
      if (frame.before) await fs.writeFile(path.join(dir,"before",i+".jpg"),Buffer.from(frame.before.split(",")[1],"base64"))
      assert.deepEqual(errors,[])
    }
    if (regional) {
      const stats = await page.evaluate(() => window.probe.map.earth.environment.status.nightPilot)
      console.log(stats)
      assert.equal(stats?.failures, 0)
    }
  } finally { await browser.close() }
}
main().catch(reportFailure)
