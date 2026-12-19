// Read the same stencil bit that suppresses native terrain and footprints.
// A loaded tile can be entirely transparent; only drawn survey pixels count.
const assert: typeof import("node:assert/strict") = require("node:assert/strict")
const { chromium, firefox }: typeof import("playwright") = require("playwright")
const {
  previewURL,
  mapboxToken,
  installProbe,
  browserErrors,
  reportFailure,
} = require("./lib/earth-browser.cts")
function measureCoverage({ disable = false, checkElevation = false } = {}) {
  const { map, THREE } = window.probe,
    r = map.renderer,
    gl = r.getContext()
  if (!gl.getContextAttributes()?.stencil) throw Error("Survey coverage requires a stencil buffer")
  if (disable) map.earth.survey.setEnabled(false)
  // The navigation pass blits color from an offscreen target. Its stencil
  // stays there, so draw to the canvas before reading the stencil here.
  map.dynamicPixelRatio = undefined
  map.renderSync()
  const scene = new THREE.Scene(),
    camera = new THREE.Camera(),
    geometry = new THREE.PlaneGeometry(2, 2)
  const material = new THREE.ShaderMaterial({
    vertexShader: "void main(){gl_Position=vec4(position.xy,0.,1.);}",
    fragmentShader: "void main(){gl_FragColor=vec4(1.);}",
    depthTest: false,
    depthWrite: false,
    stencilWrite: true,
    stencilWriteMask: 0,
    stencilRef: 64,
    stencilFuncMask: 64,
    stencilFunc: THREE.EqualStencilFunc,
  })
  const quad = new THREE.Mesh(geometry, material)
  quad.frustumCulled = false
  scene.add(quad)
  const auto = r.autoClear,
    color = r.getClearColor(new THREE.Color()),
    alpha = r.getClearAlpha()
  try {
    const w = Math.floor(gl.drawingBufferWidth * 0.45),
      h = Math.floor(gl.drawingBufferHeight * 0.32)
    const pixels = new Uint8Array(w * h * 4)
    const left = Math.floor((gl.drawingBufferWidth - w) / 2),
      bottom = Math.floor(gl.drawingBufferHeight * 0.2)
    // A single coarse parent can fill the stencil and still hide the whole city.
    gl.readPixels(left, bottom, w, h, gl.RGBA, gl.UNSIGNED_BYTE, pixels)
    let sum = 0, squares = 0
    for (let i = 1; i < pixels.length; i += 4) {
      sum += pixels[i]
      squares += pixels[i] ** 2
    }
    const contrast = Math.sqrt(Math.max(0, squares / (w * h) - (sum / (w * h)) ** 2))
    r.autoClear = false
    r.setClearColor(0, 1)
    r.clear(true, false, false)
    r.render(scene, camera)
    gl.readPixels(left, bottom, w, h, gl.RGBA, gl.UNSIGNED_BYTE, pixels)
    let hits = 0
    for (let i = 0; i < pixels.length; i += 4) if (pixels[i] > 127) hits++
    const coverage = hits / (w * h)
    let elevationSamples = 0,
      elevationMismatches = 0
    if (checkElevation && (disable || coverage >= 0.8)) {
      const provider = map.earth.elevationProvider
      const { width, height } = map.canvas.getBoundingClientRect()
      const mask = (x: number, y: number) => pixels[4 * (y * w + x)] > 127
      for (let y = 20; y < h - 20; y += 40) {
        for (let x = 20; x < w - 20; x += 40) {
          const masked = mask(x, y)
          // A geographic ray near a raster edge can hit a neighboring pixel.
          if (
            [
              mask(x - 1, y),
              mask(x + 1, y),
              mask(x, y - 1),
              mask(x, y + 1),
            ].some(value => value !== masked)
          )
            continue
          const terrain = provider.rayCast(
            ((left + x + 0.5) * width) / gl.drawingBufferWidth,
            height - ((bottom + y + 0.5) * height) / gl.drawingBufferHeight,
          )
          if (!terrain) continue
          const point = map.projection.unprojectPoint(terrain)
          const displayed = provider.queryElevation(point, "displayed")
          elevationSamples++
          if (masked !== (displayed === undefined)) elevationMismatches++
        }
      }
    }
    return {
      coverage,
      contrast,
      elevationSamples,
      elevationMismatches,
      gl: gl.getError(),
      ...map.earth.survey.stats,
    }
  } finally {
    r.setClearColor(color, alpha)
    r.autoClear = auto
    r.state.buffers.stencil.setMask(255)
    geometry.dispose()
    material.dispose()
    map.update()
  }
}
async function check(engine: string) {
  const browser =
    engine === "firefox"
      ? await firefox.launch({
          firefoxUserPrefs: { "webgl.enable-webgl2": false },
        })
      : await chromium.launch({
          args: [
            "--enable-gpu",
            "--use-angle=vulkan",
            "--enable-features=Vulkan",
            "--use-vulkan=native",
          ],
        })
  try {
    for (const [name, pose] of [
      ["Helsinki", [60.1702, 24.952, 9, 1050, 68, 8]],
      ["Luxembourg", [49.611, 6.132, 298, 660, 70, 42]],
    ] as const) {
      const page = await browser.newPage({
        viewport: { width: 960, height: 660 },
      })
      const errors = browserErrors(page)
      await installProbe(page)
      await page.goto(
        previewURL +
          "/harp/rendering_globe-atmosphere.html?survey=1&view=" +
          pose.join(",") +
          "&mapbox_token=" +
          (await mapboxToken()),
      )
      await page.waitForFunction(
        () => window.probe?.map.earth.survey.stats.visible > 0,
        null,
        { timeout: 90000 },
      )
      await page.evaluate(() =>
        window.probe.map.earth.environment.setClouds(false),
      )
      let initial
      for (let i = 0; i < 35; i++) {
        await page.waitForTimeout(1000)
        initial = await page.evaluate(measureCoverage, { checkElevation: true })
        if (initial.coverage >= 0.8 && initial.elevationSamples > 0) break
      }
      assert.ok(initial)
      const start = initial.coverage
      assert.ok(
        start >= 0.8,
        name + " never established initial survey coverage",
      )
      assert.ok(
        initial.elevationSamples > 0 &&
          initial.elevationMismatches / initial.elevationSamples < 0.05,
        name + " displayed elevation disagrees with the survey stencil",
      )
      await page.evaluate((p: readonly number[]) => {
        const m = window.probe.map
        m.lookAt({
          target: { latitude: p[0], longitude: p[1], altitude: p[2] },
          distance: 150,
          tilt: p[4],
          heading: p[5],
        })
        m.update()
      }, pose)
      const measurements = [], contrasts = []
      for (let i = 0; i < 12; i++) {
        await page.waitForTimeout(2000)
        const row = await page.evaluate(measureCoverage, {})
        assert.equal(row.gl, 0)
        measurements.push(row.coverage)
        contrasts.push(row.contrast)
      }
      const off = await page.evaluate(measureCoverage, {
        disable: true,
        checkElevation: true,
      })
      console.log(
        engine,
        name,
        JSON.stringify({
          start,
          afterApproach: measurements,
          contrast: contrasts,
          disabled: off.coverage,
          elevationSamples: initial.elevationSamples,
          elevationMismatches: initial.elevationMismatches,
        }),
      )
      assert.ok(Math.max(...contrasts.slice(-4)) > 12, name + " close view stayed flat")
      assert.ok(
        Math.min(...measurements) > 0.65,
        name + " lost resident survey coverage on approach",
      )
      assert.equal(
        off.coverage,
        0,
        "unloading the source must clear its stencil",
      )
      assert.ok(
        off.elevationSamples > 0 && off.elevationMismatches === 0,
        name +
          " displayed elevation stayed masked after the survey was disabled",
      )
      assert.deepEqual(errors, [])
      await page.close()
    }
  } finally {
    await browser.close()
  }
}
;(async () => {
  for (const engine of process.argv.length > 2
    ? process.argv.slice(2)
    : ["chromium", "firefox"])
    await check(engine)
})().catch(reportFailure)
