const fs: typeof import("node:fs") = require("node:fs"), path: typeof import("node:path") = require("node:path");
const root = path.resolve(__dirname, ".."), examples = path.join(root, "@xyzmaps/harp-examples");
const req = require("node:module").createRequire(path.join(examples, "package.json"));
const three = path.dirname(path.dirname(req.resolve("three")));
const aliases = { "three/addons": path.join(three, "examples/jsm"), three };
for (const name of fs.readdirSync(path.join(root, "@xyzmaps"))) {
    const dir = path.join(root, "@xyzmaps", name);
    if (fs.existsSync(path.join(dir, "index.ts"))) {
        // Workspace packages may publish a separate browser entry. Resolve its
        // source as well, even before any package JS has been built.
        const browser = require(path.join(dir,"package.json")).browser;
        const browserSource = typeof browser === "string" && path.join(dir, browser.replace(/\.js$/, ".ts"));
        aliases["@xyzmaps/" + name as keyof typeof aliases] = browserSource && fs.existsSync(browserSource) ? browserSource : dir;
    }
}
const common = {
    mode: "production",
    devtool: "source-map",
    context: root,
    resolve: {
        extensions: [".ts", ".tsx", ".mjs", ".js"],
        alias: aliases,
        fallback: { fs: false }
    },
    module: {
        rules: [
            {
                test: /\.tsx?$/,
                use: {
                    loader: req.resolve("ts-loader"),
                    options: {
                        transpileOnly: true,
                        // Preserve ESM exports for webpack's package and worker tree shaking.
                        compilerOptions: { module: "ESNext" },
                        configFile: path.join(examples, "tsconfig.earth.json")
                    }
                }
            }
        ]
    },
    optimization: { minimize: true },
    stats: { all: false, errors: true, warnings: true, assets: true }
};
const { DefinePlugin } = req("webpack");
const withoutLabels = new DefinePlugin({ HARP_FEATURE_LABELS: false });
module.exports = { common, aliases, req, withoutLabels };
