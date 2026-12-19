// Assemble a static preview from two existing builds. Keep both source manifests untouched.
const fs: typeof import("node:fs") = require("node:fs")
const path: typeof import("node:path") = require("node:path")
const { createHash }: typeof import("node:crypto") = require("node:crypto")
const [modern, legacy, output] = process.argv.slice(2)
if (!modern || !legacy || !output)
  throw Error("Usage: node scripts/stage-earth-pair.cts MODERN WEBGL1 NEW_OUTPUT")
const pages = ["rendering_globe-atmosphere.html", "earth-background.html"]
fs.mkdirSync(output)
for (const [source, target] of [[modern, output], [legacy, path.join(output, "webgl1")]]) {
  const { assets, inputs } = JSON.parse(fs.readFileSync(path.join(source, "earth-build.json"), "utf8"))
  if (Object.hasOwn(inputs, "@xyzmaps/harp-examples/src/earth/webgl-fallback.ts") !== (target === output))
    throw Error("Expected a modern renderer followed by the stable WebGL 1 build")
  for (const page of pages) if (!Object.hasOwn(assets, page)) throw Error("Missing " + page)
  for (const [name, hash] of Object.entries(assets)) {
    if (path.isAbsolute(name) || name.split(/[\\/]/).includes("..")) throw Error("Bad asset path")
    if (name.endsWith(".map")) continue
    const file = path.join(target, name)
    const bytes = fs.readFileSync(path.join(source, name))
    if (createHash("sha256").update(bytes).digest("hex") !== hash) throw Error("Changed asset " + name)
    fs.mkdirSync(path.dirname(file), { recursive: true })
    if (target === output && pages.includes(name)) {
      const fallback = "webgl1/" + name
      const head = `<link rel="alternate" data-webgl1 href="${fallback}">
<script>if (!window.WebGL2RenderingContext) location.replace("${fallback}" + location.search + location.hash)</script>`
      const html = bytes.toString()
      if (!html.includes("<title>")) throw Error("Missing Earth page title")
      fs.writeFileSync(file, html.replace("<title>", head + "<title>"))
    } else fs.writeFileSync(file, bytes)
  }
}
