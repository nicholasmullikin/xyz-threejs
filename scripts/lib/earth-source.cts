const path = (require("node:path") as typeof import("node:path")),
  { createRequire } = (require("node:module") as typeof import("node:module"))
const root = path.resolve(__dirname, "../..")
const source = path.join(root, "@xyzmaps/harp-earth/src")
const example = path.join(root, "@xyzmaps/harp-examples/src/earth")
const sourceRequire = createRequire(
  path.join(root, "@xyzmaps/harp-earth/package.json"),
)
const earthSource = {
  root,
  source,
  example,
  sourceRequire,
  get terrainRequire() {
    return createRequire(sourceRequire.resolve("@xyzmaps/harp-terrain-datasource/geomorph/index.ts"))
  },
  load<T>(name: string): T {
    return require(path.join(source, path.extname(name) ? name : name + ".ts"))
  },
}
export type EarthSource = typeof earthSource
module.exports = earthSource
