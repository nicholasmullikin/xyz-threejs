// Use the host's elapsed time to compare exactly the last inline canvas and
// the first live WebGL frame, before its drawing buffer is cleared.
const assert: typeof import("node:assert/strict") = require("node:assert/strict")
const { chromium }: typeof import("playwright") = require("playwright")
const { browserErrors, previewURL, reportFailure } = require("./lib/earth-browser.cts")

async function compare(browser: import("playwright").Browser, width: number, height: number, month: number, elapsed: number, host: string) {
  const page = await browser.newPage({ viewport: { width, height } })
  const errors = browserErrors(page)
  const requests: string[] = []
  page.on("request", (request) => requests.push(request.url()))
  await page.clock.setFixedTime(new Date(Date.UTC(2026, month - 1, 16, 13)))
  let coverage: import("playwright").Route | undefined
  if (host === "matching") await page.route("**/cloud-coverage-orbit.webp", (route: import("playwright").Route) => { coverage = route })
  await page.route("**/opening-fixture", (route: import("playwright").Route) => route.fulfill({
    contentType: "text/html",
    body: `<style>body{margin:0;height:100vh}</style>
      <canvas hidden data-earth-opening data-flight-ms="${elapsed}"></canvas>
      <script src="/harp/resources/earth/opening-preview.js"></script>
      <script>
        const canvas = document.querySelector("canvas")
        if (${host !== "empty"}) {
          drawEarthOpening(canvas)
          canvas.dataset.flightDone = "true"
          if (${host === "resized"}) canvas.width = 1
        }
      </script>
      <script>onmessage=e=>{if(e.data?.type==="earth-background-loaded")
        e.source.postMessage({type:"earth-background-active",active:true,rotating:false},location.origin)}</script>
      <iframe width="${width}" height="${height}" style="border:0"
        src="/harp/rendering_globe-atmosphere.html?backdrop=1"></iframe>`,
  }))
  await page.addInitScript(() => {
    window.addEventListener("earth-ready", event => { window.probe = event.detail })
    window.adapters = 0
    Object.defineProperty(navigator, "gpu", { value: {
      async requestAdapter() { window.adapters++; return null },
    } })
    const draw = CanvasRenderingContext2D.prototype.drawImage
    CanvasRenderingContext2D.prototype.drawImage = function (source, ...args: number[]) {
      if ("dataset" in source && source.dataset?.earthOpening !== undefined) window.copiedOpening = true
      return Reflect.apply(draw, this, [source, ...args])
    }
    const remove = Element.prototype.remove
    Element.prototype.remove = function () {
      if (this.id === "earth-start") {
        const preview = this.querySelector("canvas")!
        const live = document.getElementById("mapCanvas") as HTMLCanvasElement
        const { width, height, x, y } = preview.getBoundingClientRect()
        const size = preview.width
        const ctx = new OffscreenCanvas(size, size).getContext("2d")!
        ctx.drawImage(live, -x * size / width, -y * size / height,
          innerWidth * size / width, innerHeight * size / height)
        const a = preview!.getContext("2d")!.getImageData(0, 0, size, size).data
        const b = ctx.getImageData(0, 0, size, size).data
        let sum = 0, count = 0
        for (let i = 0; i < a.length; i += 4) {
          if (a[i + 3] !== 255 || !b[i + 3]) continue
          for (let c = i; c < i + 3; c++) sum += Math.abs(a[c] - b[c])
          count++
        }
        window.handoff = { elapsed: Number(preview.dataset.flightMs), count, error: sum / (count * 3) }
      }
      return remove.call(this)
    }
  })
  await page.goto(previewURL + "/opening-fixture")
  const frame = page.frames()[1]
  const result = await (await frame.waitForFunction(() => window.handoff)).jsonValue()
  assert.equal(await frame.evaluate(() => !!window.copiedOpening), host === "matching",
    "reuse only a matching rendered host frame")
  const entries = await frame.evaluate(() => {
    const template = document.querySelector<HTMLTemplateElement>("#earth-entries")!
    return [...template.content.querySelectorAll("script")].map(script =>
      new URL(script.getAttribute("src")!, document.baseURI).href)
  })
  const preload = await frame.evaluate(() =>
    [...document.head.querySelectorAll<HTMLLinkElement>('link[rel="preload"][as="script"]')].map(link => link.href))
  assert.ok(entries.length)
  assert.deepEqual(preload, entries, "preload only the orbit entries in a blog")
  for (const src of entries) assert.equal(requests.filter(url => url === src).length, 1, src)
  if (host === "matching") {
    // Hold back a real texture until the flight and all other uploads settle.
    const frames = () => frame.evaluate(() => window.probe.map.frameNumber)
    let before = await frames()
    for (let i = 0; i < 20; i++) {
      await frame.waitForTimeout(600)
      const after = await frames()
      if (after === before) break
      before = after
    }
    await frame.waitForTimeout(700)
    assert.equal(await frames(), before, "rotation-off orbit kept drawing")
    assert.ok(coverage, "no cloud coverage request")
    await coverage!.continue()
    await frame.waitForFunction((n: number) => window.probe.map.frameNumber > n &&
      window.probe.map.scene.children.some((o: ProbeNode) => o.visible && o.material?.uniforms?.cloudMap?.value?.image?.width > 1),
      before, {timeout: 5000})
    const cloud = coverage!.request()
    assert.equal(requests.filter(url => url === cloud.url()).length, 1, "duplicate orbital cloud request")
    const response = await cloud.response()
    assert.ok(response && response.ok(), "orbital coverage failed to load")
    const bytes = (await response.body()).length
    assert.ok(bytes > 0 && bytes <= 100 * 1024, `unexpected orbital coverage size ${bytes}`)
    const longitude = await frame.evaluate(() => window.probe.map.target.longitude)
    await page.evaluate(() => document.querySelector("iframe")!.contentWindow!.postMessage(
      { type: "earth-background-active", active: true, rotating: true }, location.origin))
    await frame.waitForFunction((lon: number) => window.probe.map.target.longitude !== lon, longitude, {timeout: 5000})
  }
  if (elapsed === 0) {
    const noise = () => requests.filter(url => /\/(earth-noise\.|cloud-noise\.)/.test(url))
    await frame.waitForFunction(() => window.probe?.map.scene.children.some(
      (o: ProbeNode) => o.material?.uniforms?.starAtlas?.value?.userData.starSource === "catalogue"))
    assert.equal(await frame.evaluate(() => window.adapters), 0, "background requested a second graphics device")
    assert.deepEqual(noise(), [], "orbital coverage does not use a cloud volume")
    assert.deepEqual(requests.filter(url => /\/(earth-(map|detail|canopy)\.|tree-crowns\.)/.test(url)),
      [], "orbital background fetched detail before interaction")
    // Keep the globe interactive while the full navigation bundle is in flight.
    let release
    const navigation = new Promise(resolve => { release = resolve })
    await page.route("**/earth-map.*.js", async (route: import("playwright").Route) => {
      await navigation
      await route.continue()
    })
    await page.evaluate(() => {
      const host = document.querySelector("iframe")!.contentWindow
      host!.postMessage({ type: "earth-background-active", active: true, interactive: true }, location.origin)
      for (let i = 0; i < 5; i++)
        host!.postMessage({ type: "earth-background-command", command: "zoom-in" }, location.origin)
    })
    try {
      await frame.waitForFunction(() => window.probe.map.targetDistance < 2100000)
      await frame.waitForFunction(() => window.probe.map.scene.children.some(
        (o: ProbeNode) => o.material?.uniforms?.cloudMap?.value?.image?.width > 1))
      assert.ok(await frame.evaluate(() => window.probe.map.scene.children.some(
        (o: ProbeNode) => o.visible && o.material?.uniforms?.orbitalMix?.value === 1)),
        "retain orbital clouds during zoom while noise is unavailable")
      assert.deepEqual(noise(), [])
    } finally {
      release!()
    }
    await frame.waitForFunction(() => window.probe?.map.earth?.environment.status.noiseReady)
    await frame.waitForFunction(() => window.probe.map.scene.children.some(
      (o: ProbeNode) => o.visible && o.material?.uniforms?.orbitalMix?.value < 1))
    assert.equal(noise().length, 1, "Explore initializes the volume once")
  }
  console.log(width, height, result)
  assert.deepEqual(errors, [])
  assert.equal(result.elapsed, elapsed)
  assert.ok(result.count > 20000 && result.error < 12, "preview color jump")
  await page.close()
}

async function main() {
  const browser = await chromium.launch({ args: ["--enable-unsafe-swiftshader"] })
  try {
    await compare(browser, 960, 540, 12, 0, "empty")
    await compare(browser, 390, 844, 6, 1700, "matching")
    await compare(browser, 960, 540, 3, 2280, "resized")
  } finally {
    await browser.close()
  }
}
main().catch(reportFailure)
