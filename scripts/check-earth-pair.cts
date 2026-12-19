// Exercise both entry points with normal, disabled, and failed WebGL2 creation.
const assert: typeof import("node:assert/strict") = require("node:assert/strict")
const { chromium, firefox }: typeof import("playwright") = require("playwright")
const { installProbe, mapboxToken, previewURL, reportFailure }: import("./lib/earth-browser.cts").EarthBrowser = require("./lib/earth-browser.cts")

async function check(mode: "modern" | "disabled" | "failed") {
  const browser = mode === "disabled"
    ? await firefox.launch({ firefoxUserPrefs: { "webgl.enable-webgl2": false } })
    : await chromium.launch({ args: ["--use-angle=swiftshader", "--enable-unsafe-swiftshader"] })
  try {
    for (const name of ["earth-background.html", "rendering_globe-atmosphere.html"]) {
      const page = await browser.newPage({ viewport: { width: 720, height: 480 } })
      await installProbe(page)
      if (mode === "failed") await page.addInitScript(() => {
        HTMLCanvasElement.prototype.getContext = new Proxy(HTMLCanvasElement.prototype.getContext, {
          apply(target, canvas, args) {
            if (canvas.id === "mapCanvas" && args[0] === "webgl2") return null
            return Reflect.apply(target, canvas, args)
          },
        })
      })
      const url = new URL("/harp/" + name, previewURL)
      url.searchParams.set("view", "40.751,-73.986,20,2580,48,0")
      url.searchParams.set("mapbox_token", await mapboxToken())
      url.hash = "retained"
      const expected = mode === "modern" ? url.pathname : "/harp/webgl1/" + name
      const errors: string[] = []
      page.on("pageerror", e => errors.push(e.message))
      await page.goto(url.href, { waitUntil: "commit" })
      await page.waitForURL(u => u.pathname === expected)
      await page.waitForFunction(() => window.probe?.map.frameNumber > 1)
      assert.equal(await page.evaluate(() => window.probe.map.renderer.capabilities.isWebGL2), mode === "modern")
      assert.ok(new URL(page.url()).search === url.search && new URL(page.url()).hash === url.hash)
      assert.deepEqual(errors, [])
      console.log(mode, expected)
      await page.close()
    }
  } finally {
    await browser.close()
  }
}
;(async () => {
  for (const mode of ["modern", "disabled", "failed"] as const) await check(mode)
})().catch(reportFailure)
