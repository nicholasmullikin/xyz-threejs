// Build the Earth example from workspace source into an isolated, verifiable asset set.
const fs: typeof import("node:fs") = require("node:fs"),
    path: typeof import("node:path") = require("node:path"),
    crypto: typeof import("node:crypto") = require("node:crypto"),
    { execFileSync }: typeof import("node:child_process") = require("node:child_process");
const root = path.resolve(__dirname, ".."),
    earth = path.join(root, "@xyzmaps/harp-earth"),
    examples = path.join(root, "@xyzmaps/harp-examples");
const destination = path.resolve(process.argv[2] || path.join(root, "dist/earth"));
const { common: base, aliases, req, withoutLabels } = require("./map-webpack.cts");
const webpack = req("webpack");
const common = { ...base, output: { path: destination } };
const configs = [
    {
        ...common,
        name: "browser",
        plugins: [withoutLabels],
        target: "web",
        // Resolve individual Three modules so survey-only exports stay in the survey chunk.
        resolve: { ...base.resolve, alias: { "three$": path.join(aliases.three, "src/Three.js"), ...aliases } },
        entry: {
            "earth-background.bundle": path.join(examples, "src/earth/background.ts"),
            "rendering_globe-atmosphere_bundle": path.join(
                examples,
                "src/rendering_globe-atmosphere.ts"
            )
        },
        optimization: {
            minimize: true,
            splitChunks: {
                chunks: "initial",
                cacheGroups: {
                    default: false,
                    defaultVendors: false,
                    shared: {
                        name: "earth-shared",
                        filename: "earth-shared.[contenthash:12].js",
                        minChunks: 2,
                        enforce: true
                    }
                }
            }
        },
        output: {
            ...common.output,
            // The interactive entry is addressed by its content so returning
            // visitors can reuse it without a revalidation round trip. Both
            // entry points and their lazy chunks use content-addressed URLs.
            filename: (pathData: { chunk: { name: string; }; }) =>
                ["rendering_globe-atmosphere_bundle", "earth-background.bundle"].includes(pathData.chunk.name)
                    ? "[name].[contenthash:12].js"
                    : "[name].js",
            chunkFilename: "[name].[contenthash:12].js"
        }
    },
    {
        ...common,
        name: "earth-horizon",
        target: "webworker",
        entry: path.join(earth, "src/terrain-horizon-worker.ts"),
        output: { ...common.output, filename: "earth-horizon.[contenthash:12].js" }
    },
    {
        ...common,
        name: "earth-surface",
        target: "webworker",
        entry: path.join(earth, "src/surface-worker.ts"),
        output: { ...common.output, filename: "earth-surface.[contenthash:12].js" }
    },
    {
        ...common,
        name: "earth-noise",
        target: "webworker",
        entry: path.join(earth, "src/cloud-volume-worker.ts"),
        output: { ...common.output, filename: "earth-noise.[contenthash:12].js" }
    },
    {
        ...common,
        name: "earth-bc7",
        target: "webworker",
        entry: path.join(earth, "src/bc7-worker.ts"),
        output: { ...common.output, filename: "earth-bc7.[contenthash:12].js" }
    },
    {
        ...common,
        name:"earth-lidar",
        target:"webworker",
        entry:path.join(earth,"src/lidar-worker.ts"),
        output:{...common.output,filename:"earth-lidar.[contenthash:12].js"}
    },
    {
        ...common,
        name: "earth-canopy",
        // Keep LERC’s import.meta.url independent of the build machine’s filesystem.
        plugins: [new webpack.DefinePlugin({ "import.meta.url": "self.location.href" })],
        target: "webworker",
        entry: path.join(earth, "src/canopy-worker.ts"),
        output: { ...common.output, filename: "earth-canopy.[contenthash:12].js" }
    },
    {
        ...common,
        name: "earth-weather",
        target: "webworker",
        entry: path.join(earth, "src/forecast-worker.ts"),
        output: { ...common.output, filename: "earth-weather.[contenthash:12].js" }
    },
    {
        ...common,
        name: "earth-road-worker",
        target: "webworker",
        entry: path.join(earth, "src/road-worker.ts"),
        output: { ...common.output, filename: "earth-road-worker.[contenthash:12].js" }
    },
    {
        ...common,
        name: "earth-worker",
        target: "webworker",
        entry: path.join(examples, "src/earth/decoder.ts"),
        output: { ...common.output, filename: "earth-decoder.[contenthash:12].js" }
    },
    {
        ...common,
        name: "worker",
        target: "webworker",
        entry: path.join(examples, "decoder/decoder.ts"),
        output: { ...common.output, filename: "decoder.bundle.js" }
    }
];
const sha = (b: string | Buffer) => crypto.createHash("sha256").update(b).digest("hex");
require("./build-atmosphere-lut.cts").build();
webpack(configs, (error: Error | null, stats: import("webpack").MultiStats) => {
    if (error || stats.hasErrors()) {
        console.error(error || stats.toString());
        process.exitCode = 1;
        return;
    }
    fs.mkdirSync(path.join(destination, "resources/earth"), { recursive: true });
    const source = path.join(examples, "src/earth");
    const embed = path.join(source, "embed.cts");
    fs.writeFileSync(path.join(destination, "resources/earth/embed.js"),
        require("typescript").transpileModule(fs.readFileSync(embed, "utf8"), {
            compilerOptions: { target: require("typescript").ScriptTarget.ES2022 }
        }).outputText);
    fs.cpSync(path.join(source, "resources"), path.join(destination, "resources/earth"), {
        recursive: true
    });
    const tilesRoot = path.join(__dirname, "../node_modules/3d-tiles-renderer");
    fs.copyFileSync(path.join(tilesRoot,"LICENSE"),path.join(destination,"resources/earth/survey-renderer-LICENSE.txt"));
    fs.copyFileSync(req.resolve("laz-perf/lib/web/laz-perf.wasm"),path.join(destination,"resources/earth/laz-perf.wasm"));
    fs.copyFileSync(path.join(aliases.three, "LICENSE"), path.join(destination, "resources/earth/three-LICENSE.txt"));
    const dracoDir = path.join(aliases.three,"examples/jsm/libs/draco/gltf");
    fs.mkdirSync(path.join(destination,"resources/earth/draco-r187"), {recursive:true});
    for(const file of ["draco_decoder.wasm","draco_wasm_wrapper.js","draco_decoder.js"])
        fs.copyFileSync(path.join(dracoDir,file),path.join(destination,"resources/earth/draco-r187",file));
    execFileSync(process.execPath, [
        path.join(root, "scripts/build-earth-environment.cts"),
        path.join(source, "resources"),
        path.join(destination, "resources/earth")
    ]);
    fs.copyFileSync(
        path.join(source, "earth-theme.json"),
        path.join(destination, "resources/earth-theme.json")
    );
    const html =
        '<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Interactive Earth</title><style>html,body{margin:0;width:100%;height:100%;overflow:hidden;background:black}#mapCanvas{width:100%;height:100%;position:absolute;inset:0}#copyrightNotice{display:none}</style><script defer src="rendering_globe-atmosphere_bundle.js"></script></head><body><canvas id="mapCanvas"></canvas><div id="app"></div><div id="copyrightNotice"></div></body></html>\n';
    const browser = stats.stats.find(s => s.compilation.name === "browser")!.compilation;
    const interactive = browser.entrypoints
        .get("rendering_globe-atmosphere_bundle")!
        .getFiles()
        .find((name: string) => /^rendering_globe-atmosphere_bundle\.[a-f0-9]{12}\.js$/.test(name));
    if (!interactive) throw Error("Missing hashed interactive entry");
    // Keep the previous public URL for older HTML and external consumers. It
    // remains revalidated; only the content-addressed URL is immutable.
    fs.copyFileSync(
        path.join(destination, interactive),
        path.join(destination, "rendering_globe-atmosphere_bundle.js")
    );
    const background = browser.entrypoints
        .get("earth-background.bundle")!
        .getFiles()
        .find((name: string) => /^earth-background\.bundle\.[a-f0-9]{12}\.js$/.test(name));
    if (!background) throw Error("Missing hashed background entry");
    fs.copyFileSync(
        path.join(destination, background),
        path.join(destination, "earth-background.bundle.js")
    );
    const workers = [
        ["earth-worker", "earth-decoder"],
        ["earth-horizon", "earth-horizon"],
        ["earth-noise", "earth-noise"],
        ["earth-surface", "earth-surface"],
        ["earth-bc7", "earth-bc7"],
        ["earth-lidar", "earth-lidar"],
        ["earth-canopy", "earth-canopy"],
        ["earth-weather", "earth-weather"],
        ["earth-road-worker", "earth-road-worker"]
    ].map(([compilationName, workerName]) => {
        const compilation = stats.stats.find(s => s.compilation.name === compilationName)?.compilation;
        const name = compilation?.getAssets().map(asset => asset.name).find((file: string) =>
            new RegExp(`^${workerName}\\.[a-f0-9]{12}\\.js$`).test(file)
        );
        if (!name) throw Error(`Missing hashed worker ${workerName}`);
        fs.copyFileSync(path.join(destination, name), path.join(destination, `${workerName}.bundle.js`));
        return { workerName, name };
    });
    const workerMeta = workers.map(({workerName, name}) =>
        `<meta name="earth-worker-${workerName}" content="${name}">`
    ).join("");
    // Retain prior lazy chunks when a page crosses a deployment boundary.
    const versionedMeta = browser.getAssets().map(asset => asset.name).concat(workers.map(worker => worker.name))
        .filter((name: string) => /^(?:[0-9]+|earth-[a-z0-9-]+|earth-background\.bundle|rendering_globe-atmosphere_bundle)\.[a-f0-9]{12}\.js$/.test(name))
        .map((name: string) => `<meta name="earth-versioned-asset" content="${name}">`)
        .join("");
    const sharedFiles = new Set(stats.stats.flatMap(s => s.compilation.getAssets().map(asset => asset.name)));
    for (const name of fs.readdirSync(destination)) {
        if (
            /^(?:[0-9]+|earth-[a-z0-9-]+|earth-background\.bundle|rendering_globe-atmosphere_bundle)\.[a-f0-9]{12}\.js(?:\.map|\.LICENSE\.txt)?$/.test(name) &&
            !sharedFiles.has(name)
        )
            fs.unlinkSync(path.join(destination, name));
    }
    for (const [entry, filename, title] of [
        [
            "rendering_globe-atmosphere_bundle",
            "rendering_globe-atmosphere.html",
            "Interactive Earth"
        ],
        ["earth-background.bundle", "earth-background.html", "Earth background"]
    ]) {
        const entries = browser.entrypoints
            .get(entry)!
            .getFiles()
            .filter((name: string) => name.endsWith(".js"));
        const scripts = entries
            .map((name) => `<script defer src="${name}"></script>`)
            .join("");
        let page = html.replace("<title>", workerMeta + versionedMeta + "<title>")
            .replace("Interactive Earth", title);
        const scriptTag = '<script defer src="rendering_globe-atmosphere_bundle.js"></script>';
        if (entry === "rendering_globe-atmosphere_bundle") {
            const engine = browser.getAssets().find((asset: { name: string; }) => /^earth-map\.[a-f0-9]{12}\.js$/.test(asset.name));
            if (!engine) throw Error("Missing lazy Earth map engine");
            const surface = require(path.join(source, "resources/opening-surface.json")).background;
            const { drawOpeningSphere } = require(path.join(source, "opening-sphere.ts"));
            const { openingPose } = require(path.join(source, "opening-pose.ts"));
            const atlas = require(path.join(earth, "src/surface-preview.json"));
            const { cameraPose } = require(path.join(earth, "src/share-view.ts"));
            const draw = `(${drawOpeningSphere})(surface, ${JSON.stringify(atlas)}, ${openingPose}, ${cameraPose})`;
            fs.writeFileSync(path.join(destination, "resources/earth/opening-preview.js"),
                `window.drawEarthOpening = surface => ${draw};\n`);
            // Start the downloads before the first canvas upload can block the main thread.
            // Keep execution behind the first paint and leave Explore chunks lazy.
            const preload = entries.map((name) => `<link rel="preload" as="script" href="${name}">`).join("");
            page = page.replace(scriptTag, preload)
                .replace("</body>", `<div id="earth-start" aria-hidden="true" style="position:absolute;inset:0;pointer-events:none;background:${surface}"></div>
<template id="earth-entries">${scripts}</template>
<script>
const surface = document.getElementById("earth-start");
${draw};
requestAnimationFrame(() => requestAnimationFrame(() => {
    for (const entry of document.querySelector("#earth-entries").content.querySelectorAll("script")) {
        const script = document.createElement("script");
        script.async = false;
        script.src = entry.src;
        script.onerror = () => {
            const surface = document.querySelector("#earth-start");
            if (surface) surface.remove();
            if (parent !== window && new URLSearchParams(location.search).get("backdrop") === "1")
                parent.postMessage({type:"earth-background-failed"}, location.origin);
            else document.body.append("Earth could not load. Reload to retry.");
        };
        document.head.appendChild(script);
    }
    const query = new URLSearchParams(location.search);
    if (parent === window || query.get("backdrop") !== "1" || query.has("view")) {
        const link = document.createElement("link");
        link.rel = "preload";
        link.as = "script";
        link.href = "${engine.name}";
        document.head.appendChild(link);
    }
}));
</script></body>`);
        } else {
            page = page.replace(scriptTag, scripts);
        }
        fs.writeFileSync(path.join(destination, filename), page);
    }
    const licenses = ["3d-tiles-renderer", "@mapbox/vector-tile", "@mapbox/point-geometry", "pbf", "earcut"]
        .map(name => {
            let dir = name === "3d-tiles-renderer" ? tilesRoot : path.dirname(req.resolve(name));
            while (!fs.existsSync(path.join(dir, "package.json"))) dir = path.dirname(dir);
            const file = ["LICENSE", "LICENSE.txt", "LICENSE.md"]
                .map(f => path.join(dir, f))
                .find(f => fs.existsSync(f));
            if (!file) throw Error("Missing license for " + name);
            return name + "\n" + fs.readFileSync(file, "utf8");
        })
        .join("\n\n");
    fs.writeFileSync(path.join(destination, "earth-buildings-worker.LICENSE.txt"), licenses);
    fs.writeFileSync(path.join(destination, "earth-road-worker.LICENSE.txt"), licenses);
    const inputs: Record<string, string> = {};
    for (const compilation of stats.stats)
        for (const file of compilation.compilation.fileDependencies) {
            if (
                file.startsWith(root + path.sep) &&
                !file.includes("/node_modules/") &&
                fs.statSync(file).isFile()
            )
                inputs[path.relative(root, file)] = sha(fs.readFileSync(file));
        }
    for (const file of [
        "yarn.lock",
        "scripts/build-earth.cts",
        "scripts/map-webpack.cts",
        "scripts/build-earth-background.cts",
        "scripts/build-earth-water-mask.py",
        "scripts/build-cloud-noise.cts",
        "scripts/build-bright-stars.py",
        "scripts/build-lunar-surface.py",
        "scripts/build-forest-types.py",
        "scripts/build-lidar-index.py",
        "scripts/build-ocean-relief.py",
        "scripts/build-earth-relief.py",
        "scripts/build-page-encoders.cts",
        "scripts/build-roof-shapes.py",
        "scripts/build-tree-crowns.py",
        "scripts/encode-bc7.c",
        "scripts/build-earth-environment.cts",
        "scripts/lib/earth-photo-diff.cts",
        ...require("../@xyzmaps/harp-examples/src/earth/epic.json").views.map(
            ({ id }: { id: string }) => "scripts/fixtures/epic/epic_1b_" + id + ".jpg"
        ),
        "scripts/build-atmosphere-lut.cts",
        "scripts/multiple-scattering.cts",
        "@xyzmaps/harp-examples/src/earth/embed.cts",
        "@xyzmaps/harp-examples/src/earth/opening-sphere.ts",
        "@xyzmaps/harp-earth/src/atmosphere-lut.ts",
        "@xyzmaps/harp-earth/src/cloud-noise.ts",
        "tsconfig.base.json",
        "tsconfig.json",
        "@xyzmaps/harp-earth/tsconfig.json",
        "@xyzmaps/harp-examples/tsconfig.earth.json",
        "@xyzmaps/harp-examples/src/earth/earth-theme.json"
    ])
        inputs[file] = sha(fs.readFileSync(path.join(root, file)));
    const walk = (dir: string): string[] =>
        fs
            .readdirSync(dir, { withFileTypes: true })
            .flatMap((e: import("node:fs").Dirent) =>
                e.isDirectory() ? walk(path.join(dir, e.name)) : [path.join(dir, e.name)]
            );
    for (const file of walk(path.join(source, "resources")))
        inputs[path.relative(root, file)] = sha(fs.readFileSync(file));
    const assets = Object.fromEntries(
        walk(destination)
            .filter((f: string) => !f.endsWith("earth-build.json"))
            .sort()
            .map((f) => [path.relative(destination, f), sha(fs.readFileSync(f))])
    );
    const sortedInputs = Object.fromEntries(
        Object.entries(inputs).sort(([a], [b]) => a.localeCompare(b))
    );
    const manifest = {
        format: 1,
        sourceRevision: execFileSync("git", ["rev-parse", "HEAD"], {
            cwd: root,
            encoding: "utf8"
        }).trim(),
        lockHash: sha(fs.readFileSync(path.join(root, "yarn.lock"))),
        inputHash: sha(JSON.stringify(sortedInputs)),
        inputs: sortedInputs,
        assets
    };
    fs.writeFileSync(
        path.join(destination, "earth-build.json"),
        JSON.stringify(manifest, null, 2) + "\n"
    );
    console.log(stats.toString());
    console.log("Verified Earth build:", destination, "input", manifest.inputHash);
});
