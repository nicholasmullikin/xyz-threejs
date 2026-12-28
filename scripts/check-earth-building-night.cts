// Exercise a close view with large windows. Hashing an interpolated seed without
// restoring its 16-bit value produces thousands of pixel-sized holes in panes.
const assert: typeof import("node:assert/strict") = require("node:assert/strict")
const fs: typeof import("node:fs") = require("node:fs")
const path: typeof import("node:path") = require("node:path")
const sharp: typeof import("sharp") = require("sharp")
const { chromium, firefox }: typeof import("playwright") = require("playwright")
const { browserErrors, mapboxToken, installProbe, previewURL, reportFailure } = require("./lib/earth-browser.cts")
async function main() {
  const measured = process.env.EARTH_NIGHT_RADIANCE === "1"
  const browser = measured ? await chromium.launch(process.env.EARTH_USE_CHROME === "1"
    ? { channel: "chrome", args: ["--use-angle=gl", "--enable-gpu", "--ignore-gpu-blocklist"] }
    : { args: ["--use-angle=swiftshader", "--enable-unsafe-swiftshader"] })
    : await firefox.launch({ firefoxUserPrefs: { "webgl.enable-webgl2": false } })
  try {
    const context = await browser.newContext({ viewport: { width: 1280, height: 850 } })
    const assets = process.env.EARTH_ASSET_DIR
    if (assets) {
      const shared = fs.readdirSync(assets).find((name: string) => /^earth-shared\..*\.js$/.test(name))
      assert.ok(shared, "staged shared bundle exists")
      await context.route("**/harp/*.js*", (route: import("playwright").Route) => {
        let name = new URL(route.request().url()).pathname.split("/").pop()
        if (name!.startsWith("earth-shared.")) name = shared
        if (!name) throw Error("Missing Earth asset name")
        const file = path.join(assets, name)
        return fs.existsSync(file)
          ? route.fulfill({ path: file, contentType: "application/javascript" })
          : route.continue()
      })
    }
    const page = await context.newPage(), errors = browserErrors(page)
    await installProbe(page)
    const token = await mapboxToken()
    const layers = measured ? "&nightDetail=facilities&nightImagery=radiance&lamps=1" : ""
    await page.goto(`${previewURL}/harp/rendering_globe-atmosphere.html?view=40.751,-73.986,20,320,70,22${layers}&mapbox_token=${token}`)
    await page.waitForFunction(() => window.probe?.map.earth.environment.status.nightReady, null, { timeout: 60000 })
    await page.waitForFunction(() => {
      const map = window.probe.map
      const entry = map.visibleTileSet.dataSourceTileList.find((e: { dataSource: { name: string } }) => e.dataSource.name === "buildings")
      return map.earth.buildings.stats.buildings > 50 && entry?.allVisibleTileLoaded
    }, null, { timeout: 90000 })
    await page.waitForTimeout(4000)
    await page.getByRole("button", { name: "Environment", exact: true }).click()
    await page.getByRole("button", { name: "Night", exact: true }).click()
    await page.waitForTimeout(1400)
    const range = await page.evaluate(() => {
      const { map, THREE } = window.probe
      const target = map.projection.projectPoint({ latitude: 40.751, longitude: -73.986, altitude: 20 }, new THREE.Vector3())
      return map.camera.position.distanceTo(target)
    })
    assert.ok(Math.abs(range - 320) < 32, `unexpected building camera range ${range}`)
    const screenshot = await page.screenshot()
    if (process.env.EARTH_TEST_SCREENSHOT) fs.writeFileSync(process.env.EARTH_TEST_SCREENSHOT, screenshot)
    const pixels = await sharp(screenshot).extract({ left: 420, top: 300, width: 600, height: 500 }).removeAlpha().raw().toBuffer()
    let bright = 0, transitions = 0
    for (let y = 0; y < 500; y++) {
      let previous = false
      for (let x = 0; x < 600; x++) {
        const i = (y * 600 + x) * 3
        const lit = pixels[i] + pixels[i + 1] + pixels[i + 2] > 210
        bright += Number(lit)
        if (x && lit !== previous) transitions++
        previous = lit
      }
    }
    // Project many rooms and their unresolved average into adjacent halves.
    const samples = await page.evaluate((measured: boolean) => {
      const { map, THREE } = window.probe
      let source = ""
      map.scene.traverse(object => {
          const o = object as import("three").Mesh<import("three").BufferGeometry, import("three").ShaderMaterial>
        const shader = o.material?.fragmentShader
        if (shader?.includes("float facadeHash(")) source = shader.slice(shader.indexOf("float facadeHash("), shader.indexOf("void main(){", shader.indexOf("float facadeHash(")))
      })
      if (!source) throw Error("missing building shader")
      const depth = source.includes("vec3 wallEye")
      if (measured && !depth) throw Error("missing close room shader")
      const renderer = map.renderer, target = new THREE.WebGLRenderTarget(512, 256)
      const mesh = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), new THREE.ShaderMaterial({
        vertexShader: "void main(){gl_Position=vec4(position.xy,0.,1.);}",
        fragmentShader: source + `
          void main(){
            vec2 cell=gl_FragCoord.xy;
            float office=step(128.,cell.y), evening=step(64.,mod(cell.y,128.));
            vec3 sun=vec3(0.,1.-2.*evening,0.);
            vec3 rgb=facadeLamps(cell,.48,office,1.,1.,step(cell.x,256.),vec3(1.,0.,0.),sun,vec2(.5),vec2(cell.x<256. ? .5 : 8.)${depth ? ",vec3(0.,0.,1.)" : ""});
            ${depth ? `
            vec2 pixel=vec2(cell.x<256. ? .025 : 8.);
            rgb.r=facadeLamps(cell,.48,office,1.,1.,step(cell.x,256.),vec3(1.,0.,0.),sun,vec2(.5),pixel,vec3(0.,0.,1.)).g;
            rgb.b=facadeLamps(cell,.48,office,1.,1.,step(cell.x,256.),vec3(1.,0.,0.),sun,vec2(.5),pixel,vec3(.6,.4,.7)).g;
            ` : ""}
            gl_FragColor=vec4(rgb,1.);
          }`
      }))
      const scene = new THREE.Scene(), camera = new THREE.Camera()
      scene.add(mesh)
      const bytes = new Uint8Array(512 * 256 * 4), before = renderer.getRenderTarget()
      try {
        renderer.setRenderTarget(target)
        renderer.render(scene, camera)
        renderer.readRenderTargetPixels(target, 0, 0, 512, 256, bytes)
      } finally {
        renderer.setRenderTarget(before)
        target.dispose(); mesh.geometry.dispose(); mesh.material.dispose()
      }
      if (depth) {
        let changed = 0
        for (let i = 0; i < bytes.length; i += 4) {
          if (bytes[i] === bytes[i + 2]) continue
          if ((i / 4) % 512 >= 256) throw Error("view-dependent light in unresolved rooms")
          changed++
        }
        if (changed < 1000) throw Error("missing interior lighting variation")
      }
      return Array.from({ length: 4 }, (_, band) => {
        let sum = 0, lo = 255, hi = 0
        for (let i = band * 512 * 64; i < (band + 1) * 512 * 64; i++) {
          const green = bytes[i * 4 + 1]
          if (i % 512 < 256) sum += green
          else { lo = Math.min(lo, green); hi = Math.max(hi, green) }
        }
        return [sum / (256 * 64), lo, hi]
      })
    }, measured)
    console.log("Room mean and distant green range", samples)
    for (const [mean, min, max] of samples) {
      assert.ok(mean > 3 && Math.abs(mean - min) < 5, "unresolved wall changed emission")
      assert.equal(min, max, "unresolved wall retained per-room noise")
    }
    assert.equal(errors.length, 0, errors.join("\n"))
    assert.ok(bright > 2000 && bright < 150000, `expected lit and dark window pixels, got ${bright}`)
    assert.ok(transitions < 18000, `window panes show pixel noise: ${transitions} transitions`)
    console.log(`WebGL${measured ? 2 : 1} night panes: ${bright} bright pixels, ${transitions} transitions`)
  } finally {
    await browser.close()
  }
}
main().catch(reportFailure)
