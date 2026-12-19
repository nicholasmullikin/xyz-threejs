# Getting started with terrain

[Run the Grand Teton example](../example/README.md) to try a quantized mesh dataset without credentials. The [standalone globe](../README.md#single-dataset-globe) uses bundled NOAA elevation data and works offline.

## Add quantized mesh terrain to a MapView

Use the tiling scheme of the dataset. Grand Teton uses Web Mercator and numbers its rows from the bottom. Its [fetch function](../example/src/fetch-sample-tile.js) flips the row number, passes the abort signal to fetch and returns an empty buffer outside coverage.

```js
import { webMercatorTilingScheme } from '@xyzmaps/harp-geoutils'
import { TerrainDataSource } from '@xyzmaps/harp-terrain-datasource'
import { QUANTIZED_MESH_TILE_DECODER_ID } from '@xyzmaps/harp-terrain-datasource/src/quantized-mesh/tile-decoder.ts'
import fetchTile from './fetch-sample-tile'

const terrain = new TerrainDataSource({
  name: 'sample',
  tilingScheme: webMercatorTilingScheme,
  concurrentDecoderServiceName: QUANTIZED_MESH_TILE_DECODER_ID,
  concurrentDecoderScriptUrl: './dist/quantized-mesh-decoder.bundle.js',
  fetchTile,
  storageLevelOffset: 2,
  minDataLevel: 8,
  maxDataLevel: 14
})
await mapView.addDataSource(terrain)
mapView.lookAt({
  target: { latitude: 43.752, longitude: -110.732 },
  zoomLevel: 12,
  tilt: 35
})
```

Bundle the [worker entry](../example/src/quantized-mesh-decoder-worker.js) as a web worker and serve it at the configured URL. The [example Webpack config](../example/webpack.config.js) bundles Three.js in each target and resolves the local mapping packages.

## Change the dataset or style

The [example app](../example/src/app.js) shows how to obtain an endpoint token for Cesium World Terrain and use its tiling scheme. For PNG elevation tiles use the [PNG worker](../example/src/png-decoder-worker.js) and configure the DEM encoding and grid size in [decoderOptions](APIReference.md).

The default material colors terrain by elevation. Supply [getTileMaterial](../example/src/get-tile-material.js) for a custom color ramp, textured terrain or wireframe. Return a material directly or a promise that resolves after the texture loads.
