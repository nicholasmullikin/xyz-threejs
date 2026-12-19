// Build the example and decoder separately so neither can accidentally use the Earth runtime.
const fs: typeof import("node:fs") = require("node:fs"), path: typeof import("node:path") = require("node:path")
const { common, req, withoutLabels } = require("./map-webpack.cts")
const out = path.resolve(__dirname, "../dist/terrain-only")
const example = path.resolve(__dirname, "../@xyzmaps/harp-examples/src")
req("webpack")(["main", "worker"].map(name => ({
    ...common,
    plugins: [withoutLabels],
    target: name === "main" ? "web" : "webworker",
    entry: path.join(example, "terrain-only", name + ".ts"),
    output: { path: out, filename: name + ".js" }
})), (error: Error | null, stats: import("webpack").MultiStats) => {
    if (error || stats.hasErrors()) throw error || Error(stats.toString())
    for (const build of stats.stats)
        for (const file of build.compilation.fileDependencies)
            if (file.includes("/harp-earth/")) throw Error("Earth dependency: " + file)
    fs.cpSync(path.join(example, "earth/resources/terrain-base-v1"),
        path.join(out, "resources/earth/terrain-base-v1"), { recursive: true })
    fs.copyFileSync(path.join(example, "earth/earth-theme.json"), path.join(out, "resources/earth-theme.json"))
    fs.writeFileSync(path.join(out, "index.html"), `<!doctype html>
<title>NOAA ETOPO terrain</title><style>body{margin:0}canvas{display:block}</style>
<canvas aria-label="Everest terrain from NOAA ETOPO"></canvas><script src="main.js"></script>`)
    console.log("Terrain-only viewer built in", out)
})
