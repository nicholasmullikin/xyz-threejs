// Live night road LOD check. Run with a Mapbox token and a local Earth preview.
const { chromium, firefox }: typeof import("playwright") = require("playwright"),
    fs: typeof import("node:fs/promises") = require("node:fs/promises"),
    assert: typeof import("node:assert/strict") = require("node:assert/strict")
const {
    installProbe,
    browserErrors,
    mapboxToken,
    reportFailure,
    previewURL
} = require("./lib/earth-browser.cts")
const sharp: typeof import("sharp") = require("sharp")
const measured = process.env.EARTH_NIGHT_RADIANCE === "1"
;(async () => {
    for (const engine of ["chromium", "firefox"]) {
        const b =
            engine === "firefox"
                ? await firefox.launch(measured ? {} : { firefoxUserPrefs: { "webgl.enable-webgl2": false } })
                : await chromium.launch({
                      args: [
                          "--enable-gpu",
                          "--use-angle=vulkan",
                          "--enable-features=Vulkan",
                          "--use-vulkan=native"
                      ]
                  })
        try {
            const dir = process.argv[2]
            if (dir) await fs.mkdir(dir, { recursive: true })
            const p = await b.newPage({ viewport: { width: 960, height: 540 } }),
                errors = browserErrors(p)
            await installProbe(p)
            await p.clock.setFixedTime(new Date("2018-10-06T00:00:00Z"))
            const url = new URL("/harp/rendering_globe-atmosphere.html", previewURL)
            const [first, last] = [190000, 90000]
            url.search = new URLSearchParams({
                view: [22.62, 114.05, 0, first, 0, 0].join(","),
                sun: "9",
                cloud: "off",
                nightDetail: measured ? "facilities" : "city",
                ...(measured ? { nightImagery: "radiance" } : {}),
                mapbox_token: await mapboxToken()
            }).toString()
            let gate: Promise<void> | undefined, release: () => void
            await p.route("https://tiles.openfreemap.org/**", async (r: import("playwright").Route) => {
                await gate
                await r.continue()
            })
            await p.goto(url.href)
            await p.waitForFunction(() => window.probe?.map.earth.roads.stats.active)
            await p.waitForTimeout(700)
            const prev = await p.evaluate(() => window.probe.map.earth.roads.stats.lightView)
            gate = new Promise<void>(ok => (release = ok))
            await p.evaluate(
                (distance: number) =>
                    window.probe.map.lookAt({
                        target: { latitude: 22.62, longitude: 114.05, altitude: 0 },
                        distance,
                        tilt: 0,
                        heading: 0
                    }),
                last
            )
            // Hold vector requests while the new camera and base imagery settle.
            await p.waitForTimeout(3200)
            const next = await p.evaluate(() => window.probe.map.earth.roads.stats.lightView)
            assert.ok(prev && next)
            assert.notEqual(prev.z, next.z)
            await p.evaluate(() => {
                const m = window.probe.map
                window.framesAtSwap = []
                const previous = m.earth.roads.stats.uploads
                function tick() {
                    m.renderSync()
                    if (m.earth.roads.stats.uploads === previous) window.framesAtSwap.length = 0
                    window.framesAtSwap.push([
                        performance.now(),
                        m.earth.roads.stats.uploads,
                        window.captureEarthFrame("image/png")
                    ])
                    if (window.framesAtSwap.length < 36) requestAnimationFrame(tick)
                }
                tick()
            })
            release!()
            await p.waitForFunction(() => window.framesAtSwap.length >= 36)
            const rows = await p.evaluate(() => window.framesAtSwap)
            assert.equal(rows[1][1], rows[0][1] + 1)
            const frames = []
            for (const [i, row] of rows.entries()) {
                const bytes = Buffer.from(row[2].split(",")[1], "base64")
                if (dir) await fs.writeFile(dir + "/" + engine + "-" + i + ".png", bytes)
                frames.push(await sharp(bytes).greyscale().raw().toBuffer())
            }
            // Compare only pixels where the old and new mask differ visibly.
            const steps = new Float64Array(frames.length)
            let changed = 0,
                total = 0
            for (let j = 0; j < frames[0].length; j++) {
                const diff = Math.abs(frames[0][j] - frames.at(-1)![j])
                if (diff <= 5) continue
                changed++
                total += diff
                for (let i = 1; i < frames.length; i++)
                    steps[i] += Math.abs(frames[i][j] - frames[i - 1][j])
            }
            assert.ok(changed > 1000, engine + " regional road detail missing")
            const peak = Math.max(...steps) / total
            console.log(engine, { changed, peak })
            assert.ok(peak < 0.45, engine + " road resolution changed abruptly")
            assert.deepEqual(errors, [])
        } finally {
            await b.close()
        }
    }
})().catch(reportFailure)
