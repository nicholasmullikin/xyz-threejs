// Match the published example URL without serving anything outside the build.
const express: typeof import("express") = require("express")
const app = express()
app.use("/harp", express.static(require("node:path").resolve(process.argv[2] || "dist/earth")))
const port = Number(process.env.PORT || 8011)
app.listen(port, "127.0.0.1", () =>
  console.log(`http://127.0.0.1:${port}/harp/rendering_globe-atmosphere.html`),
)
