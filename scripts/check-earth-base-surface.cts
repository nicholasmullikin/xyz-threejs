// Exercise panorama residency and URL selection through the real page.
const assert: typeof import("node:assert/strict") = require("node:assert/strict")
const { chromium }: typeof import("playwright") = require("playwright")
const {
  previewURL,
  mapboxToken,
  installProbe,
  browserErrors,
  reportFailure,
} = require("./lib/earth-browser.cts")

async function check(browser: import("playwright").Browser, token: string) {
  const page = await browser.newPage({ viewport: { width: 640, height: 400 } })
  const urls: string[] = [],
    errors = browserErrors(page)
  page.on("request", (req: { url: () => string | URL }) => urls.push(new URL(req.url()).pathname))
  let release
  const held = new Promise(resolve => {
    release = resolve
  })
  if (token)
    await page.route("**/resources/earth/background/surface.webp", async (route: import("playwright").Route) => {
      await held
      await route.continue()
    })
  try {
    await installProbe(page)
    const url = new URL("/harp/rendering_globe-atmosphere.html", previewURL)
    if (token) url.searchParams.set("mapbox_token", token)
    // Hold the starting tier until the test moves the camera.
    url.searchParams.set(
      "view",
      `36.1,-112.15,0,${token ? 12000 : 4500000},20,0`,
    )
    await page.goto(url.href, { waitUntil: "domcontentloaded" })
    await page.waitForFunction(() => window.probe?.map?.earth)
    const width = async (expected: number) =>
      page.waitForFunction(
        (w: number) => {
          let found = false
          window.probe.map.scene.traverse(object => {
          const node = object as import("three").Mesh<import("three").BufferGeometry, import("three").ShaderMaterial>
            const material = Array.isArray(node.material) ? node.material[0] : node.material
            if (
              material && "uniforms" in material &&
              material.uniforms.fallbackSurface?.value?.image?.width === w
            )
              found = true
          })
          return found
        },
        expected,
        { timeout: 45000 },
      )
    const pose = (distance: number) =>
      page.evaluate((distance: number) => {
        const m = window.probe.map
        m.earth.environment.setClouds(false)
        m.lookAt({
          target: { latitude: 36.1, longitude: -112.15 },
          distance,
          tilt: 20,
          heading: 0,
        })
        m.update()
      }, distance)
    if (token) {
      await width(1024)
      assert.equal(urls.filter(u => u.endsWith("/surface.webp")).length, 0)
      await Promise.all([
        page.waitForRequest("**/resources/earth/background/surface.webp", {
          timeout: 45000,
        }),
        pose(4500000),
      ])
      await width(1024)
      release!()
      await width(4096)
      await pose(12000)
      await page.waitForTimeout(500)
      await pose(4500000)
      await width(4096)
      assert.equal(urls.filter(u => u.endsWith("/surface.webp")).length, 1)
      await pose(12000)
      await width(1024)
    } else {
      await width(4096)
      await page.setViewportSize({ width: 800, height: 390 })
      await pose(28000000)
      await width(1024)
      await pose(15000000)
      await width(2048)
      await pose(4500000)
      await width(4096)
      const two = urls.filter(u => u.endsWith("/surface-2k.webp"))
      assert.equal(
        two.length,
        1,
        "the medium-distance view uses the 2K panorama once",
      )
      assert.equal(
        urls.filter(u => /mapbox\.(satellite|terrain-rgb)/.test(u)).length,
        0,
      )
    }
    assert.deepEqual(errors, [])
    assert.ok(!urls.includes("/harp/resources/earth-theme.json"), "Earth requested legacy scene lights")
    return urls.filter(u => u.includes("/resources/earth/background/surface"))
  } finally {
    release!()
    await page.close()
  }
}

async function smallBackground(browser: import("playwright").Browser) {
  const page = await browser.newPage({ viewport: { width: 420, height: 260 } })
  try {
    await installProbe(page)
    const urls: string[] = []
    page.on("request", (req: { url: () => string | URL }) => urls.push(new URL(req.url()).pathname))
    await page.addInitScript(() =>
      sessionStorage.setItem(
        "earth-background-orbit-v1",
        JSON.stringify({ distance: 28000000 }),
      ),
    )
    await page.goto(new URL("/harp/earth-background.html", previewURL).href, {
      waitUntil: "domcontentloaded",
    })
    await page.waitForFunction(() => window.probe?.imagery?.ready)
    await page.waitForFunction(() => {
      let width = 0
      window.probe.map.scene.traverse(object => {
          const node = object as import("three").Mesh<import("three").BufferGeometry, import("three").ShaderMaterial>
        const material = Array.isArray(node.material) ? node.material[0] : node.material
        if (material && "defines" in material && "uniforms" in material && material.defines?.EARTH_ORBITAL)
          width = material.uniforms.earthMap.value.image.width
      })
      return width === 1024
    })
    assert.equal(
      urls.some(u => u.endsWith("/surface.webp")),
      false,
    )
    return urls.filter(u => u.includes("/resources/earth/background/surface"))
  } finally {
    await page.close()
  }
}

// Re-upload the same image after the worker exits. A successful first
// upload can hide a stale GPU resource until context restoration.
async function checkSurfaceTransfer(browser: import("playwright").Browser, blocked: boolean) {
  const page = await browser.newPage({ viewport: { width: 1280, height: 800 } })
  try {
    const errors = browserErrors(page)
    await installProbe(page)
    await page.addInitScript(() => {
      Object.defineProperty(navigator, "deviceMemory", { value: 8 })
      const Worker = window.Worker
      window.Worker = class extends Worker {
        constructor(url: string | URL, options?: WorkerOptions) {
          super(url, options)
          if (/earth-surface\./.test(String(url)))
            this.addEventListener("message", e => { window.staged = !!e.data })
        }
      }
    })
    let requests = 0
    await page.route("**/earth-surface.*.js", (route: import("playwright").Route) => {
      requests++
      return blocked ? route.abort() : route.continue()
    })
    await page.goto(previewURL + "/harp/rendering_globe-atmosphere.html?cloud=off")
    const surface = await page.waitForFunction(() => {
      const texture = (window.probe?.map.scene.children as import("three").Mesh<import("three").BufferGeometry, import("three").ShaderMaterial>[] | undefined)?.find(
        (o: import("three").Mesh<import("three").BufferGeometry, import("three").ShaderMaterial>) => o.material.uniforms.fallbackSurface,
      )?.material.uniforms.fallbackSurface.value
      return texture?.image?.width === 4096 && texture
    })
    const result = await surface.evaluate((texture) => {
      const gl = document.createElement("canvas").getContext("webgl")!
      gl.bindTexture(gl.TEXTURE_2D, gl.createTexture())
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, texture.image)
      return { staged: !!window.staged, error: gl.getError(), flipY: texture.flipY }
    })
    assert.equal(requests, 1)
    assert.deepEqual(result, { staged: !blocked, error: 0, flipY: false })
    assert.deepEqual(errors, [])
  } finally {
    await page.close()
  }
}

async function main() {
  const browser = await chromium.launch()
  try {
    await checkSurfaceTransfer(browser, false)
    await checkSurfaceTransfer(browser, true)
    console.log(
      JSON.stringify({
        configured: await check(browser, await mapboxToken()),
        offline: await check(browser, ""),
        orbital: await smallBackground(browser),
      }),
    )
  } finally {
    await browser.close()
  }
}
main().catch(reportFailure)
