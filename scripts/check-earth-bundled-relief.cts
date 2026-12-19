// Exercise the last-resort, bundled DEM with both external elevation services unavailable.
const assert: typeof import("node:assert/strict") = require("node:assert/strict")
const { chromium, firefox }: typeof import("playwright") = require("playwright")
const {
  installProbe,
  browserErrors,
  previewURL,
  reportFailure,
} = require("./lib/earth-browser.cts")

const refuse = (route: import("playwright").Route) =>
  route.fulfill({
    status: 429,
    headers: { "retry-after": "600", "access-control-allow-origin": "*" },
    body: "Unavailable",
  })

// Start a fresh page so the failed request cannot use the previous tour's cache.
async function verifyRegionalRepair(browser: import("playwright").Browser, damagedBitmap: boolean) {
  const page = await browser.newPage({ viewport: { width: 690, height: 440 } })
  const errors = browserErrors(page)
  await installProbe(page)
  // Routing belongs to the page. A fresh repair page must also refuse
  // remote elevation, or a real Mapterhorn tile can mask the missing DEM.
  await page.route("**/*", (route: import("playwright").Route) =>
    new URL(route.request().url()).origin === new URL(previewURL).origin
      ? route.continue() : refuse(route))
  let offline = true
  let unavailable = 0
  let repaired = 0
  await page.route("**/terrain-base-v1/4-*.webp", (route: import("playwright").Route) => {
    if (offline) {
      unavailable++
      if (damagedBitmap) {
        // A valid 1×1 WebP passes the transport and file header checks but
        // cannot represent the expected 1026×1026 source image.
        return route.fulfill({
          contentType: "image/webp",
          body: Buffer.from(
            "UklGRhoAAABXRUJQVlA4TA4AAAAvAAAAAAeQmf0PRET/Aw==",
            "base64",
          ),
        })
      }
      return route.fulfill({ status: 503, body: "Unavailable" })
    }
    repaired++
    return route.continue()
  })
  const url = new URL("/harp/rendering_globe-atmosphere.html", previewURL)
  url.searchParams.set("view", "27.9881,86.925,7600,11000,76,304")
  await page.goto(url.href)
  // The coarse global DEM remains visible while the regional file is missing.
  await page.waitForFunction(
    () => {
      const map = window.probe?.map
      const terrain = map?.getDataSourceByName("terrain")
      if (!terrain || !map.getDataSourceTiles(terrain)?.allVisibleTileLoaded) return false
      // Sampling the coarse page directly resolves more height than
      // cropping its parent mesh. Check the actual provider and native LOD.
      const hit = map.earth.elevationProvider.queryElevation(
        { latitude: 27.9881, longitude: 86.925 }, "displayed",
      )
      return hit?.sourceId === "bundled-relief" && hit.sourceLevel === 3 &&
        hit.height > 3000 && hit.height < 5500
    },
    null,
    { timeout: 90000 },
  )
  assert.ok(unavailable > 0)
  offline = false
  await page.evaluate(() => window.dispatchEvent(new Event("online")))
  await page.waitForFunction(
    () => {
      const map = window.probe.map
      const h = map.earth.elevationProvider.getHeight({
        latitude: 27.9881,
        longitude: 86.925,
      } as import("@xyzmaps/harp-geoutils").GeoCoordinates)
      return h > 7800 && h < 8100
    },
    null,
    { timeout: 30000 },
  )
  assert.ok(repaired > 0)
  assert.deepEqual(errors, [])
  console.log({ damagedBitmap, unavailable, repaired })
  await page.close()
}

async function main() {
  const useFirefox = process.env.EARTH_BROWSER === "firefox"
  const browser = useFirefox
    ? await firefox.launch({
        firefoxUserPrefs: {
          "webgl.force-enabled": true,
          "webgl.enable-webgl2": false,
        },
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
    const page = await browser.newPage({
      viewport: { width: 640, height: 400 },
    })
    const errors = browserErrors(page)
    await installProbe(page)
    let paid = 0,
      local = 0,
      world = 0
    await page.route("**/mapbox.terrain-rgb/**", (route: import("playwright").Route) => {
      paid++
      return refuse(route)
    })
    await page.route(/https:\/\/[^/]+\.mapterhorn\.com\//, (route: import("playwright").Route) => {
      world++
      return refuse(route)
    })
    page.on("request", (r: { url: () => string | string[] }) => {
      if (r.url().includes("/terrain-base-v1/")) local++
    })
    // The open source mode runs without a paid token.
    const url = new URL("/harp/rendering_globe-atmosphere.html", previewURL)
    url.searchParams.set("terrain", "mapterhorn")
    url.searchParams.set("view", "27.9881,86.925,7600,11000,76,304")
    await page.goto(url.href)
    await page.waitForFunction(() => window.probe?.map?.earth)
    await page.evaluate(() => {
      const map = window.probe.map
      map.earth.environment.setClouds(false)
      map.earth.buildings.setEnabled(false)
      map.earth.setMode("c")
    })
    const places: [string, number, number, number, number, number, number][] = [
      ["Everest", 27.9881, 86.925, 7600, 11000, 6500, 8600],
      ["Pacific Ocean", 0, -145, 0, 2500, -1, 1],
      ["Death Valley", 36.2478, -116.817, -82, 3200, -150, -30],
      ["Greenland interior", 72.581, -38.459, 3216, 2500, 3000, 3400],
    ]
    for (const [
      name,
      latitude,
      longitude,
      altitude,
      distance,
      low,
      high,
    ] of places) {
      const frame = await page.evaluate(
        (pose: Partial<import("@xyzmaps/harp-mapview").LookAtParams>) => {
          const map = window.probe.map
          map.lookAt(pose)
          map.update()
          return map.frameNumber
        },
        {
          target: { latitude, longitude, altitude },
          distance,
          tilt: 70,
          heading: 15,
        },
      )
      await page.waitForFunction(
        (previous: number) => {
          const map = window.probe.map
          const entry = map.getDataSourceTiles(map.getDataSourceByName("terrain")!)
          // A loaded mesh can still be morphing away from a coarse
          // spherical chord. Measure the final height, including at sea.
          return (
            map.frameNumber > previous &&
            entry?.allVisibleTileLoaded &&
            entry.renderedTiles.size > 0 &&
            !Array.from(entry.renderedTiles.values()).some((tile) =>
              tile.objects.some(o => (o as import("three").Mesh<import("three").BufferGeometry, import("three").ShaderMaterial>).geometry?.userData.terrainTransition))
          )
        },
        frame,
        { timeout: 90000, polling: 100 },
      )
      const height = await page.evaluate(
        (point: {latitude: number; longitude: number}) => window.probe.map.earth.elevationProvider.getHeight(point as import("@xyzmaps/harp-geoutils").GeoCoordinates),
        { latitude, longitude },
      )
      assert.ok(height >= low && height <= high, name + " returned " + height)
      console.log(name, Math.round(height) + " m")
    }
    assert.equal(paid, 0)
    assert.ok(world > 0 && world <= 24, "open provider pauses after refusals")
    assert.ok(local > 0 && local < 30, "visible regions share local pages")
    const stats = await page.evaluate(
      () => (window.probe.map.getDataSourceByName("terrain") as import("@xyzmaps/harp-earth").EarthTerrainDataSource).terrainBaseline,
    )
    assert.ok(stats.tiles > 0 && stats.pages < stats.tiles)
    assert.ok(
      stats.bytes < 1024 * 1024,
      "global tour downloads only its local regional pages",
    )
    assert.deepEqual(errors, [])
    console.log({ paid, refused: world, local, ...stats })
    await page.close()
    await verifyRegionalRepair(browser, false)
    await verifyRegionalRepair(browser, true)
  } finally {
    await browser.close()
  }
}
main().catch(reportFailure)
