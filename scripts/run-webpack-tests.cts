const fs: typeof import("node:fs") = require("node:fs");
const path: typeof import("node:path") = require("node:path");
const { execFileSync }: typeof import("node:child_process") = require("node:child_process");
const webpack: typeof import("webpack") = require("webpack");
const { common } = require("./map-webpack.cts");

// Exercise workspace source with the same aliases as the two browser builds.
const dir = fs.mkdtempSync(path.join(require("node:os").tmpdir(), "harp-tests-"));
webpack({
    ...common,
    target: "node",
    mode: "development",
    devtool: false,
    optimization: { minimize: false },
    entry: fs.readdirSync(__dirname).filter((file: string) => file.endsWith(".test.ts"))
        .sort().map((file: string) => path.join(__dirname, file)),
    output: { path: dir, filename: "maps.cjs" }
}, (error: unknown, stats?: import("webpack").Stats) => {
    try {
        if (error) throw error;
        if (!stats) throw Error("Missing webpack stats");
        if (stats.hasErrors()) throw Error(stats.toString(common.stats));
        execFileSync(process.execPath, ["--test", path.join(dir, "maps.cjs")], {
            cwd: common.context, stdio: "inherit"
        });
    } finally {
        fs.rmSync(dir, { recursive: true, force: true });
    }
});
