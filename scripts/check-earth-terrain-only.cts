const assert: typeof import("node:assert/strict") = require("node:assert/strict")
const { chromium }: typeof import("playwright") = require("playwright")
const { browserErrors, reportFailure } = require("./lib/earth-browser.cts")
async function main() {
  const browser = await chromium.launch({
    args: [
      "--use-angle=vulkan",
      "--enable-features=Vulkan",
      "--use-vulkan=native",
      "--enable-gpu",
    ],
  })
  try {
    const page = await browser.newPage({
      viewport: { width: 1280, height: 720 },
    })
    const errors = browserErrors(page)
    await page.addInitScript(() =>
      addEventListener("terrain-ready", e => (window.viewer = (e as CustomEvent).detail)),
    )
    await page.goto(process.argv[2] || "http://127.0.0.1:8142/")
    await page.waitForFunction(() => window.viewer)
    assert.equal(await page.evaluate(() => window.viewer.map.renderLabels), false)
    for (const distance of [35000, 12000]) {
      await page.evaluate(
        (distance: number) =>
          window.viewer.map.lookAt({
            target: { latitude: 27.9881, longitude: 86.925, altitude: 7600 },
            distance,
            tilt: 60,
            heading: 304,
          }),
        distance,
      )
      await page.waitForFunction(() => {
        const { map, terrain } = window.viewer
        const cut = map.getDataSourceTiles(terrain)
        return (
          (cut?.renderedTiles.size ?? 0) > 0 &&
          [...cut!.renderedTiles.values()].some(t =>
            t.objects.some(
              (o) =>
                (o as import("three").Mesh).geometry?.userData.attributeMetadata?.position?.maxHeight >
                7500,
            ),
          )
        )
      })
      await page.waitForTimeout(750)
      const result = await page.evaluate(() => {
        const { map, terrain } = window.viewer,
          cut = map.getDataSourceTiles(terrain)
        const meshes = [...cut!.renderedTiles.values()]
          .flatMap(t => t.objects)
          .filter((o): o is import("three").Mesh => (o as import("three").Mesh).isMesh)
        const meta = meshes.map(
          o => o.geometry.userData.attributeMetadata.position,
        )
        // A valid tile list can still draw a blank frame. Sample the lower half below the skyline.
        const gl = map.renderer.getContext()
        map.renderSync()
        const pixels = new Uint8Array(4 * 128 * 128)
        gl.readPixels(576, 180, 128, 128, gl.RGBA, gl.UNSIGNED_BYTE, pixels)
        const red = pixels.filter((_, i) => i % 4 === 0)
        return {
          dark: Math.min(...red),
          bright: Math.max(...red),
          altitude: map.camera.position.length() - 6378137,
          meshes: meshes.length,
          max: Math.max(...meta.map(m => m.maxHeight)),
          providers: [...new Set(meta.map(m => m.terrainProvider))],
          earth: !!(map as Partial<ProbeMap>).earth,
        }
      })
      console.log(result)
      assert.deepEqual(result.providers, [4])
      assert.ok(
        result.dark > 0 && result.bright - result.dark > 30,
        "Expected visible relief",
      )
      assert.ok(
        !result.earth &&
          result.max > 7500 &&
          result.meshes > 1 &&
          Math.abs(result.altitude - 7600 - distance * 0.5) < 150,
      )
      await page.screenshot({ path: "/tmp/terrain-" + distance + ".png" })
    }
    await page.evaluate(() => window.viewer.map.dispose())
    assert.deepEqual(errors, [])
  } finally {
    await browser.close()
  }
}
main().catch(reportFailure)
