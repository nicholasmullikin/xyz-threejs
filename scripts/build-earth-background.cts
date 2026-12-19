// Build optimized textures and capture the poster from the actual Earth renderer.
// Run yarn build:earth first, then pass the source Blue Marble JPEG.
const fs: typeof import("node:fs/promises") = require("node:fs/promises")
const path: typeof import("node:path") = require("node:path")
const express: typeof import("express") = require("express")
const { firefox }: typeof import("playwright") = require("playwright")
const sharp: typeof import("sharp") = require("sharp")
const root = path.resolve(__dirname, "..")
const resources = path.join(root, "@xyzmaps/harp-examples/src/earth/resources")
const destination = path.join(resources, "background")
const photo = process.argv[2]
if (!photo) throw Error("Pass the Blue Marble JPEG path")
async function build() {
  await fs.mkdir(destination, { recursive: true })
  for (const [name, file, width, webp] of [
    [
      "surface",
      photo,
      4096,
      { quality: 80, effort: 6 },
    ],
    [
      "surface-2k",
      photo,
      2048,
      { quality: 80, effort: 6 },
    ],
    [
      "surface-medium",
      photo,
      1024,
      { quality: 80, effort: 6 },
    ],
    ["lights", path.join(resources, "night-lights.jpg"), 2048, { quality: 85 }],
  ] as const) {
    await sharp(file)
      .resize(width, width / 2)
      .webp(webp)
      .toFile(path.join(destination, name + ".webp"))
  }
  const app = express()
  app.use("/harp/resources/earth/background", express.static(destination))
  app.use("/harp", express.static(path.join(root, "dist/earth")))
  const server = app.listen(0, "127.0.0.1")
  await require("node:events").once(server, "listening")
  let browser
  try {
    browser = await firefox.launch({
      firefoxUserPrefs: { "webgl.enable-webgl2": false },
    })
    const page = await browser.newPage({
      viewport: { width: 1440, height: 900 },
    })
    page.on("pageerror", (e: Error) => console.error(e.message))
    await page.addInitScript(() => {
      window.addEventListener("earth-ready", event => {
        window.earthCapture = event.detail
      })
      window.addEventListener("message", event => {
        if (event.data?.type === "earth-background-ready") {
          window.earthCapture.background.setPaused(true)
          window.earthCaptured = true
        }
      })
    })
    await page.goto(
      `http://127.0.0.1:${(server.address() as import("node:net").AddressInfo).port}/harp/earth-background.html`,
    )
    await page.waitForFunction(() => window.earthCaptured, null, {
      polling: 100,
      timeout: 60000,
    })
    const png = await page.screenshot()
    await sharp(png)
      .webp({ quality: 85 })
      .toFile(path.join(destination, "poster.webp"))
    await sharp(png)
      .resize(720, 450)
      .webp({ quality: 80 })
      .toFile(path.join(destination, "poster-mobile.webp"))
  } finally {
    await browser?.close()
    await new Promise(resolve => server.close(resolve))
  }
  for (const file of await fs.readdir(destination))
    console.log(
      file,
      (await fs.stat(path.join(destination, file))).size,
      "bytes",
    )
}
build().catch(error => {
  console.error(error)
  process.exitCode = 1
})
