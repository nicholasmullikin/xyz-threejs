const assert: typeof import("node:assert/strict") = require("node:assert/strict")
const {catalog, questions}: {catalog: Record<string, string[][]>; questions: Record<string, [string,string]>} = require("./catalog.cts")
const {chromium, firefox}: typeof import("playwright") = require("playwright")
const url = process.argv[2] || "http://127.0.0.1:18285/"

async function run(engine: import("playwright").BrowserType, width: number) {
    const browser = await engine.launch()
    try {
        const page = await browser.newPage({viewport:{width, height:800}})
        const errors: string[] = [], media: string[] = []
        page.on("pageerror", (err: Error) => errors.push(err.message))
        page.on("response", (r: import("playwright").Response) => { if (r.status() >= 400) errors.push(r.url()) })
        page.on("request", (r: { url: () => string; }) => { if (/\.(mp4|png|jpg|svg)$/.test(r.url())) media.push(r.url()) })
        await page.goto(url)
        const rows = Object.values(catalog).flat()
        assert.equal(await page.locator(".card").count(), rows.length)
        assert.deepEqual(media, [])
        for (const [name, [,ids]] of Object.entries(questions)) {
            await page.selectOption("#question", name)
            const links = await page.locator(".card").evaluateAll((cards: Element[]) => cards.map(a => a.getAttribute("href")))
            const expected = rows.filter(([id]) => ids.split(" ").includes(id))
            assert.deepEqual(links, expected.map(([id,,,,href]) => href || "#" + id))
            assert(await page.evaluate(() => document.body.scrollWidth <= innerWidth), name)
        }
        await page.selectOption("#kind", "Orbital footage")
        await page.reload()
        assert.equal(await page.locator(".card").count(), 2)
        await page.click("#clear")
        await page.fill("#query", "missing-study-123")
        assert.equal(await page.locator(".card").count(), 0)
        await page.click("#clear")
        if (width < 800) await page.selectOption("#topic", "Night lighting")
        else await page.getByRole("button", {name:/Night lighting/}).click()
        const night = await page.locator(".card").evaluateAll((cards: Element[]) => cards.map(a => a.getAttribute("href")))
        assert.equal(new Set(night).size, night.length)
        assert.deepEqual(night.slice(-2), ["/iss/", "/iss/luzon/"])
        await page.click('a[href="#night"]')
        await page.waitForSelector("#night")
        assert.equal(await page.locator("#following").getAttribute("href"), "/iss/")
        await page.click("#back")
        await page.selectOption("#format", "Chart or table")
        assert.equal(await page.locator('.card[href^="/iss/"]').count(), 2)
        await page.selectOption("#kind", "Orbital footage")
        assert.equal(await page.locator(".card").count(), 2)
        await page.selectOption("#kind", "")
        await page.selectOption("#format", "Slider")
        await page.fill("#query", "Tokyo")
        await page.click('a[href="#skyglow"]')
        await page.selectOption("#skyglow select", "tokyo")
        await page.waitForFunction(() => document.querySelector<HTMLImageElement>("#skyglow img")?.naturalWidth)
        await page.goBack()
        await page.waitForSelector(".card")
        assert.equal(await page.locator(".card").count(), 1)
        await page.click("#clear")
        let sliders = 0
        for (const [id,,,,href] of [...rows, rows[0]] as const) {
            if (href) continue
            await page.evaluate((id: string) => location.hash = id, id)
            const selector = "#panel > section:not([hidden])"
            await page.waitForFunction(({ selector, id }: { selector: string; id: string }) => document.querySelector(selector)?.id === id, { selector, id: id === "scene" ? "motion" : id })
            assert(await page.evaluate(() => document.body.scrollWidth <= innerWidth), id)
            sliders += await page.locator(selector + " input[type=range]").evaluateAll((inputs: HTMLInputElement[]) => {
                for (const input of inputs) {
                    input.value = "67"
                    input.dispatchEvent(new Event("input"))
                    if ((input.previousElementSibling as HTMLElement | null)?.style.getPropertyValue("--split") !== "67%") throw Error(input.outerHTML)
                }
                return inputs.length
            })
            if (id === "polar" || id === "arctic") {
                const images = page.locator(selector + " img")
                assert.equal(await images.count(), 2)
                if (id === "arctic") {
                    for (const view of ["edge", "turn", "outer", "pole"]) {
                        await page.selectOption("#arctic select", view)
                        await page.waitForFunction((view: string) => [...document.querySelectorAll<HTMLImageElement>("#arctic img")].every(
                            img => img.complete && img.naturalWidth && img.currentSrc.includes("/poles/" + view + "-")), view)
                    }
                }
                await images.evaluateAll((nodes: HTMLImageElement[]) => Promise.all(nodes.map(image => {
                    image.loading = "eager"
                    return image.decode()
                })))
            }
            if (id === "dateline") {
                const controls = page.locator("#dateline select")
                await controls.first().selectOption("north")
                await controls.last().selectOption("")
            }
            if (id === "canopy") {
                const controls = page.locator("#canopy select")
                await controls.first().selectOption("park")
                await controls.last().selectOption("off")
            }
            if (id === "canopy" || id === "dateline") {
                const images = page.locator("#" + id + " img")
                const sources = await images.evaluateAll((nodes: HTMLImageElement[]) => nodes.map(image => {
                    image.loading = "eager"
                    return image.getAttribute("src")
                }))
                assert.deepEqual(sources, id === "canopy" ? ["/crowns/park-off.png", "/crowns/park-new.png"] :
                    ["/dateline/north-old.png", "/dateline/north-new.png"])
                // Firefox can still be decoding the previous selection after src changes.
                await page.waitForFunction((id: string) => [...document.querySelectorAll<HTMLImageElement>("#" + id + " img")].every(
                    image => image.complete && image.naturalWidth && image.currentSrc === image.src), id)
                await images.evaluateAll((nodes: HTMLImageElement[]) => Promise.all(nodes.map(image => image.decode())))
            }
            if (id === "scene") {
                await page.selectOption("#scene", "city")
                await page.waitForFunction(() => document.querySelector<HTMLVideoElement>("#film")!.src.includes("city/compare"))
            }
        }
        await page.click("#back")
        await page.waitForSelector(".card")
        assert.deepEqual(errors, [])
        console.log(engine.name(), width, rows.length, "cards,", sliders, "sliders")
    } finally {
        await browser.close()
    }
}
run(chromium,1440).then(() => run(firefox,320)).catch(e=>{console.error(e);process.exitCode=1})
