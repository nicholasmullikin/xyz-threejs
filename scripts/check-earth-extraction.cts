// Compare two served builds with identical cameras and only bundled elevation data.
const fs: typeof import("node:fs/promises") = require("node:fs/promises")
const assert: typeof import("node:assert/strict") = require("node:assert/strict")
const { chromium }: typeof import("playwright") = require("playwright")
const {
  installProbe,
  browserErrors,
  previewURL,
  reportFailure,
} = require("./lib/earth-browser.cts")

async function measure(browser: import("playwright").Browser, width: number, tilt: number | number, backdrop: boolean, directory: string) {
  const name = [backdrop ? "blog" : "viewer", width, tilt].join("-")
  const page = await browser.newPage({
    viewport: { width, height: (width * 9) / 16 },
  })
  const errors = browserErrors(page)
  await installProbe(page)
  let local = 0,
    external = 0
  await page.route("**/*", (route: import("playwright").Route) => {
    if (new URL(route.request().url()).origin === new URL(previewURL).origin) {
      local++
      return route.continue()
    }
    external++
    return route.fulfill({
      status: 429,
      headers: { "access-control-allow-origin": "*", "retry-after": "600" },
    })
  })
  const url =
    previewURL +
    "/harp/rendering_globe-atmosphere.html?view=27.9881,86.925,7600,35000," +
    tilt +
    ",304&sun=2&layer=relief"
  let frame: import("playwright").Page | import("playwright").Frame = page
  if (backdrop) {
    await page.route(previewURL + "/fixture", (r) =>
      r.fulfill({
        contentType: "text/html",
        body: `<style>body{margin:0}iframe{width:100%;height:100%;border:0}</style>
      <script>onmessage=e=>{if(e.data?.type==="earth-background-loaded")e.source.postMessage({type:"earth-background-active",active:true,rotating:false},location.origin)}</script>
      <iframe src="${url}&backdrop=1"></iframe>`,
      }),
    )
    await page.goto(previewURL + "/fixture")
    frame = page.frames()[1]
  } else await page.goto(url)
  await frame.waitForFunction(() => window.probe?.map.frameNumber > 0, null, {
    timeout: 60000,
  })
  const first = await frame.evaluate(() => performance.now())
  await frame.waitForFunction(
    () => {
      const m = window.probe.map
      return (
        m.earth.elevationProvider.getHeight({
          latitude: 27.9881,
          longitude: 86.925,
        } as import("@xyzmaps/harp-geoutils").GeoCoordinates) > 7500 &&
        m.visibleTileSet.dataSourceTileList.some(
          (s: import("@xyzmaps/harp-mapview").DataSourceTileList) => s.dataSource.name === "terrain" && s.allVisibleTileLoaded,
        )
      )
    },
    null,
    { timeout: 90000 },
  )
  const terrainReady = await frame.evaluate(() => performance.now())
  await frame.waitForTimeout(3000)
  const stats = await frame.evaluate(() => {
    const map = window.probe.map,
      gl = map.renderer.getContext(),
      pixel = new Uint8Array(4)
    const times = [],
      prep: number[] = [],
      original = map.prepareRenderTiles
    map.dynamicPixelRatio = undefined
    map.prepareRenderTiles = (entries: readonly import("@xyzmaps/harp-mapview").DataSourceTileList[]) => {
      const start = performance.now()
      original!(entries)
      prep.push(performance.now() - start)
    }
    for (let i = 0; i < 25; i++) {
      const start = performance.now()
      map.renderSync()
      gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, pixel)
      times.push(performance.now() - start)
    }
    map.prepareRenderTiles = original
    if (prep.length !== 25) throw Error("Missing terrain preparation frames")
    const buffers = new Set<ArrayBufferLike>()
    let tiles = 0
    map.forEachCachedTile((tile) => {
      if (tile.dataSource.name !== "terrain") return
      tiles++
      for (const object of tile.objects)
        object.traverse(node => {
          const o = node as import("three").Mesh<import("three").BufferGeometry, import("three").ShaderMaterial>
          if (!o.geometry) return
          for (const a of [
            o.geometry.index,
            ...Object.values(o.geometry.attributes),
          ])
            if (a && "array" in a) buffers.add((a.array as Float32Array).buffer)
        })
    })
    const median = (a: number[]) => a.slice(5).sort((a: number, b: number) => a - b)[10]
    return {
      frame: median(times),
      prepare: median(prep),
      tiles,
      meshBytes: [...buffers].reduce((n, b) => n + b.byteLength, 0),
      buffer: [gl.drawingBufferWidth, gl.drawingBufferHeight],
      tilt: map.tilt,
      gpu: gl.getParameter(
        gl.getExtension("WEBGL_debug_renderer_info")!.UNMASKED_RENDERER_WEBGL,
      ),
    }
  })
  assert.ok(
    stats.meshBytes > 0 && Math.abs(stats.tilt - tilt) < 1,
    JSON.stringify(stats),
  )
  assert.deepEqual(errors, [])
  const row = { name, first, terrainReady, local, external, ...stats }
  console.log(row)
  await page.screenshot({ path: directory + "/" + name + ".png" })
  await fs.writeFile(directory + "/" + name + ".json", JSON.stringify(row))
  await page.close()
}
async function main() {
  const directory = process.argv[2]
  await fs.mkdir(directory, { recursive: true })
  const browser = await chromium.launch({
    args: [
      "--enable-gpu",
      "--use-angle=vulkan",
      "--enable-features=Vulkan",
      "--use-vulkan=native",
    ],
  })
  try {
    for (const width of [1920, 3840])
      for (const tilt of [0, 76])
        for (const backdrop of [false, true])
          await measure(browser, width, tilt, backdrop, directory)
  } finally {
    await browser.close()
  }
}
main().catch(reportFailure)
