# harp.gl Terrain Datasource 

[![Build Status](https://travis-ci.com/heremaps/harp-terrain-datasource.svg?token=XqJjRxFbW25Pc73LNRB9&branch=master)](https://travis-ci.com/heremaps/harp-terrain-datasource)

The `harp.gl` Terrain Datasource is a module of [harp.gl](https://github.com/heremaps/harp.gl) to render terrain data encoded using [Quantized Mesh](https://github.com/AnalyticalGraphicsInc/quantized-mesh) or [Mapzen Terrarium](https://mapzen.com/documentation/terrain-tiles/formats/#terrarium).

The image below contains terrain with partially overlaid wireframe.

![Terrain with partially overlaid wireframe](./harp-terrain-datasource.png)

## About This Repository

This repository is organized in a `yarn workspace`.

## Installation

### In Node.js

The module is installable via yarn (or npm):

```sh
yarn add @xyzmaps/harp-terrain-datasource
```

```sh
npm install @xyzmaps/harp-terrain-datasource
```

## Development

### Prerequisites

-   **Node.js** - Please see [nodejs.org](https://nodejs.org/) for installation instructions
-   **Yarn** - Please see [yarnpkg.com](https://yarnpkg.com/en/) for installation instructions.

### Download dependencies

Run:

```sh
yarn install
```

to download and install all required packages and set up the yarn workspace.

### Terrain transitions

Import `createTerrainGeomorph` from `@xyzmaps/harp-terrain-datasource/geomorph/index.js`.
Use one reconciler per spherical map and terrain source. Call it with the visible tile
lists before drawing each frame and with an empty list when removing the source.

```js
const reconcile = createTerrainGeomorph(THREE, map, terrainSource, 80000)
map.prepareRenderTiles = entries => reconcile(entries)
```

The last argument in this example limits the number of surface vertices undergoing
interior blending at once. Edge stitching supports regular grids and compact grids
with terrain topology metadata. Mark custom regular terrain meshes with
`mesh.userData.terrainSurface = true`. Interior blending also requires a material that
applies the signed `terrainSourceOffset` attribute using the `terrainSourceScale`
uniform. A source retaining children during zoom-out can call `setTerrainRetreat`
with the child mesh and a stable `{ parent, start }` target (start time in
`performance.now()` milliseconds), then clear it by passing only the mesh.

### Example Application

The [./example](./example) folder contains source code of [the demo application](https://heremaps.github.io/harp-terrain-datasource/) of harp.gl with Terrain Datasource. See [example's README](./example/README.md).

If you want to learn more about the applications you can create, please check the [Getting Started Guide](docs/GettingStartedGuide.md).

### See Also

* [API Reference](docs/APIReference.md). Introduction to our API.

* [harp.gl](https://github.com/heremaps/harp.gl). 3D map rendering engine based on three.js.

* [TIN Terrain](https://github.com/heremaps/tin-terrain). CLI tool to generate quantized mesh and OBJ tiles out of raster data.

* [Quantized Mesh Viewer](https://github.com/heremaps/quantized-mesh-viewer). Tool for debuging quantized mesh tiles.

* [Quantized Mesh Decoder](https://github.com/heremaps/quantized-mesh-decoder). JavaScript implementation of quantized mesh format decoding.

## License

Copyright © 2017-2020 HERE Europe B.V.

See the [LICENSE](./LICENSE) file in the root of this project for license details about using `harp-terrain-datasource`.

For other use cases not listed in the license terms, please [contact us](https://developer.here.com/contact-us).

### Single-dataset globe

The [terrain-only example](../harp-examples/src/terrain-only/main.ts) uses the
`raster` entry, a single NOAA ETOPO dataset, a tangent-space tile factory and the
`geomorph` pass. Its [worker](../harp-examples/src/terrain-only/worker.ts) starts
the raster decoder without any Earth services. The build checks both dependency
graphs. From the workspace root run

```sh
node scripts/build-terrain-only.cjs
python3 -m http.server 8142 --bind 127.0.0.1 --directory dist/terrain-only
```

Open http://127.0.0.1:8142/ or run `node scripts/check-earth-terrain-only.cjs`
from the sibling site. The viewer uses the shared theme and ETOPO files from
the example assets. It needs no token or network tile service. The smoke test
checks elevations, data source identity and pixel contrast at two distances.
