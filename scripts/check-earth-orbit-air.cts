// Compare three integrations in one scene so downloads and animation cannot
// explain the differences. The 64-step control is a numerical reference.
const assert: typeof import("node:assert/strict") = require("node:assert/strict")
const { chromium }: typeof import("playwright") = require("playwright")
const { example, load } = require("./lib/earth-source.cts")
const {
  browserErrors,
  installProbe,
  previewURL,
  reportFailure
} = require("./lib/earth-browser.cts")
const { openingPose } = require(example + "/opening-pose")
const { direction, ephemeris, referenceLongitude, solarUtc } = load("ephemeris")

function path(aspect: number, fov: number) {
  const date = Date.UTC(2026, 11, 16)
  const latitude = 38.5,
    longitude = -98.5
  const noon = 12 + (referenceLongitude - longitude) / 15
  const { dec } = ephemeris(solarUtc(date, noon)).sun
  const sunrise =
    noon - (Math.acos(-Math.tan((latitude * Math.PI) / 180) * Math.tan(dec)) * 12) / Math.PI
  const poses = []
  for (let i = 0; i <= 75; i++) {
    const { distance, tilt, eased } = openingPose((i * 1000) / 15, aspect, fov)
    const sky = ephemeris(solarUtc(date, sunrise + (noon - sunrise) * eased))
    const sun = direction({ set: (...v: number[]) => v }, sky.sun, sky.sidereal)
    poses.push({
      latitude,
      longitude,
      distance: distance * 6378137,
      tilt: (tilt * 180) / Math.PI,
      sun
    })
  }
  for (const lon of [-149, -15, 80, 179]) {
    for (let i = 0; i < 12; i++) poses.push({ ...poses[75], longitude: lon + i / 30 })
  }
  return poses
}

async function compare(browser: import("playwright").Browser, width: number, height: number) {
  const page = await browser.newPage({ viewport: { width, height }, reducedMotion: "reduce" })
  const errors = browserErrors(page)
  await installProbe(page)
  await page.clock.setFixedTime(new Date("2026-12-16T12:00:00Z"))
  await page.route("**/orbit-test", (r) =>
    r.fulfill({
      contentType: "text/html",
      body: `
    <script>onmessage=e=>{if(e.data?.type==="earth-background-loaded")
      e.source.postMessage({type:"earth-background-active",active:true,rotating:false},location.origin)}</script>
    <iframe style="position:fixed;inset:0;border:0;width:100%;height:100%"
      src="/harp/rendering_globe-atmosphere.html?backdrop=1"></iframe>`
    })
  )
  await page.goto(previewURL + "/orbit-test")
  const frame = page.frames()[1]
  await frame.waitForFunction(() =>
    window.probe?.map.scene.children.some(
      (mesh: ProbeNode) => mesh.material?.uniforms?.fallbackSurface?.value?.image?.width >= 1024
    )
  )
  await page.evaluate(() =>
    document
      .querySelector("iframe")!
      .contentWindow!.postMessage(
        { type: "earth-background-active", active: false },
        location.origin
      )
  )
  const poses = path(width / height, await frame.evaluate(() => window.probe.map.camera.fov))
  const result = await frame.evaluate((poses) => {
    const m = window.probe.map,
      r = m.renderer,
      gl = r.getContext()
    const mesh = m.scene.children.find((o: ProbeNode) => o.material?.uniforms?.fallbackSurface)
    const current = (mesh as ProbeMesh).material
    if (!current.defines.EARTH_ORBIT_GROUND_STEPS)
      throw Error("Missing orbital integration variant")
    function control(steps: number) {
      const material = current.clone()
      material.uniforms = current.uniforms
      delete material.defines.EARTH_ORBIT_GROUND_STEPS
      material.defines.ATMOSPHERE_STEPS = steps
      return material
    }
    const earlier = control(24),
      reference = control(64)
    const { width: w, height: h } = m.canvas
    const [a, b, c] = [0, 1, 2].map(() => new Uint8Array(w * h * 4))
    function draw(material: import("three").ShaderMaterial, pixels: Uint8Array<ArrayBuffer>) {
      (mesh as ProbeMesh).material = material
      r.clear()
      r.render(m.scene, m.camera)
      gl.readPixels(0, 0, w, h, gl.RGBA, gl.UNSIGNED_BYTE, pixels)
    }
    let max = 0,
      before = 0,
      after = 0,
      peak = 0
    for (const { latitude, longitude, distance, tilt, sun } of poses) {
      m.lookAt({ target: { latitude, longitude, altitude: 0 }, distance, tilt, heading: 0 })
      current.uniforms.sunDirection.value.fromArray(sun)
      m.renderSync()
      draw(earlier, a)
      draw(reference, c)
      draw(current, b)
      let change = 0
      for (let j = 0; j < a.length; j++) {
        if (j % 4 === 3) continue
        before += Math.abs(a[j] - c[j])
        after += Math.abs(b[j] - c[j])
        const error = Math.abs(a[j] - b[j])
        change += error
        max = Math.max(max, error)
      }
      peak = Math.max(peak, change / (w * h * 3))
    }
    earlier.dispose()
    reference.dispose()
    const samples = w * h * 3 * poses.length
    return {
      w,
      h,
      poses: poses.length,
      before: before / samples,
      after: after / samples,
      peak,
      max,
      gl: gl.getError()
    }
  }, poses)
  console.log(result)
  assert.deepEqual(errors, [])
  assert.equal(result.gl, 0)
  assert.ok(result.before > 0 && result.after < result.before, "distance from 64-step reference")
  assert.ok(result.peak < 0.12 && result.max <= 5, "large atmospheric change")
  await page.close()
}
async function main() {
  const browser = await chromium.launch({
    args: ["--enable-gpu", "--use-angle=vulkan", "--enable-features=Vulkan", "--use-vulkan=native"]
  })
  try {
    await compare(browser, 960, 540)
    await compare(browser, 390, 844)
  } finally {
    await browser.close()
  }
}
main().catch(reportFailure)
