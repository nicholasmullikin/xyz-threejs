// Both renderers use hashed scripts. Share identical static data, keeping the
// stable renderer's original Draco path and the modern renderer's public aliases.
const fs: typeof import("node:fs") = require("node:fs")
const path: typeof import("node:path") = require("node:path")
const { createHash }: typeof import("node:crypto") = require("node:crypto")
const hash = (data: string | Buffer) => createHash("sha256").update(data).digest("hex")
const pages = ["rendering_globe-atmosphere.html", "earth-background.html"]
const stableRevision = "37af0a4c343aeaf55403cc2cad0cc6ee51699cfb"
const stableAssets = "37e956fd152122ac46180bf49cb43c252111f8ea9caa49d1c058179fc2c7b128"

function stage(modern: string, legacy: string, output: string) {
  const read = (dir: string) => JSON.parse(fs.readFileSync(path.join(dir, "earth-build.json"), "utf8"))
  const current = read(modern), stable = read(legacy)
  const shipped = (assets: Record<string, string>) =>
    Object.entries(assets).filter(([name]) => !name.endsWith(".map"))
  if (stable.sourceRevision !== stableRevision || hash(JSON.stringify(shipped(stable.assets))) !== stableAssets)
    throw Error("Expected the verified WebGL 1 build at " + stableRevision)
  if (current.format !== 1 || current.webgl1 || !current.inputs["@xyzmaps/harp-examples/src/earth/webgl-fallback.ts"])
    throw Error("Expected an unpaired WebGL 2 build")
  const assets: Record<string, string> = Object.create(null)
  fs.mkdirSync(output)
  for (const [source, manifest] of [[legacy, stable], [modern, current]] as const) {
    const fallback = source === legacy
    for (const page of pages) if (!Object.hasOwn(manifest.assets, page)) throw Error("Missing " + page)
    for (const [name, digest] of shipped(manifest.assets)) {
      if (path.isAbsolute(name) || name.split(/[\\/]/).some(part => !part || part === ".." || part === "."))
        throw Error("Bad asset path")
      let bytes = fs.readFileSync(path.join(source, name))
      if (hash(bytes) !== digest) throw Error("Changed asset " + name)
      let target = name
      if (fallback && /\.bundle\.js(?:\.LICENSE\.txt)?$|^rendering_globe-atmosphere_bundle\.js$/.test(name)) continue
      // Gatsby uses the current URL parser and opening preview. Each renderer embeds its own preview.
      if (fallback && (name === "resources/earth/embed.js" || name === "resources/earth/opening-preview.js")
          && Object.hasOwn(current.assets, name)) continue
      if (fallback && name === "resources/earth/credits.html" && Object.hasOwn(current.assets, name)) {
        const credits = fs.readFileSync(path.join(modern, name), "utf8")
        if (!credits.startsWith(bytes.toString().split("</html>")[0]))
          throw Error("Missing WebGL 1 credits")
        continue
      }
      if (fallback && name === "resources/earth/three-LICENSE.txt") target = "resources/earth/three-webgl1-LICENSE.txt"
      if (pages.includes(name)) {
        const alternate = "webgl1-" + name
        if (fallback) target = alternate
        else {
          const html = bytes.toString()
          if (!html.includes("<title>")) throw Error("Missing Earth page title")
          const head = `<link rel="alternate" data-webgl1 href="${alternate}">
<script>if (!window.WebGL2RenderingContext) location.replace("${alternate}" + location.search + location.hash)</script>`
          bytes = Buffer.from(html.replace("<title>", head + "<title>"))
        }
      }
      if (assets[target]) {
        if (assets[target] !== digest) throw Error("Conflicting renderer asset " + target)
        continue
      }
      const file = path.join(output, target)
      fs.mkdirSync(path.dirname(file), { recursive: true })
      fs.writeFileSync(file, bytes)
      assets[target] = hash(bytes)
    }
  }
  const webgl1 = { sourceRevision: stableRevision, assetHash: stableAssets }
  fs.writeFileSync(path.join(output, "earth-build.json"), JSON.stringify({ ...current, webgl1, assets }, null, 2) + "\n")
}

module.exports = { stage }
if (require.main === module) {
  const [modern, legacy, output] = process.argv.slice(2)
  if (!modern || !legacy || !output)
    throw Error("Usage: node scripts/stage-earth-pair.cts MODERN WEBGL1 NEW_OUTPUT")
  stage(modern, legacy, output)
}
