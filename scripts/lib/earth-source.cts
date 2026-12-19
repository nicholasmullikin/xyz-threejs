const path = require("node:path"),
  { createRequire } = require("node:module")
const root = path.resolve(__dirname, "../..")
const source = path.join(root, "@xyzmaps/harp-earth/src")
const example = path.join(root, "@xyzmaps/harp-examples/src/earth")
const sourceRequire = createRequire(
  path.join(root, "@xyzmaps/harp-earth/package.json"),
)
module.exports = {
  root,
  source,
  example,
  sourceRequire,
  get terrainRequire() {
    return createRequire(sourceRequire.resolve("@xyzmaps/harp-terrain-datasource/geomorph/index.ts"))
  },
  load(name: string) {
    return require(path.join(source, path.extname(name) ? name : name + ".ts"))
  },
}
