# API Reference

```javascript
import { TerrainDataSource } from '@xyzmaps/harp-terrain-datasource'

new TerrainDataSource(TerrainDataSourceOptions)
```

##### TerrainDataSourceOptions

- `concurrentDecoderScriptUrl`: string
  URL from which to fetch decoder worker script. See [Getting Started Guide](./GettingStartedGuide.md) on how to setup worker.
- `concurrentDecoderServiceName`: string
  Use the service ID registered by the worker.
- `fetchTile(tileKey, signal?)` returns a promise for an ArrayBuffer or a decoder-specific object.
  Pass the optional AbortSignal to fetch so requests stop when a tile leaves the view.
- `tilingScheme`: [TilingScheme](https://heremaps.github.io/harp.gl/doc/classes/_here_harp_geoutils.tilingscheme.html)
  Tiling scheme used by the data source. See [predefined tiling schemes](https://github.com/heremaps/harp.gl/tree/master/%40here/harp-geoutils/lib/tiling) by harp.gl.
- `getTileMaterial(tile, decodedTile)` can return a Three.js material or a promise for one.
  Default: [ElevationMaterial](#elevation-material)
- `decoderOptions?`: [PNGDecoderOptions](#PNGDecoderOptions)
- `getDisplayZoomLevel?`: (level: number) → number
  Generates custom zoom level for the data source depending on map's zoom.
- `getCustomObjects?`:(terrainTile: [TerrainTile](../src/terrain-tile.js)) → Promise | void
  Allows you to add custom objects on top of the terrain.

##### PNGDecoderOptions

* `widthSegments?`: number
  Number of horizontal segments per tile.
  Default: 63
* `heightSegments?`: number
  Default: 63

* `demEncoding` accepts `terrarium` (default), `terrainRgb` or `float32`.
* `elevationExaggeration` multiplies decoded heights and defaults to 1.

### Elevation Material

Terrain Datasource comes with three.js material for elevation based styling. You can specify different colors for different altitudes.

```js
import { ElevationMaterial } from '@xyzmaps/harp-terrain-datasource/src/terrain-tile.ts'

new ElevationMaterial(decodedTile, options)
```

##### ElevationMaterialOptions

* `colorSteps`: [[ColorStep](#colorstep)]
  Defines the color at each terrain elevation.
* `texture?`: [THREE.Texture](https://threejs.org/docs/index.html#api/en/textures/Texture)
* `textureIntensity?`: number
  Defines how to mix texture color (if present) and elevation based color. Ratio in the [0, 1] range, 1 means only texture color, 0 — only elevation based color.
* `lightVector?`: [THREE.Vector3](https://threejs.org/docs/index.html#api/en/math/Vector3)
  Direction of the light, used to shade the terrain.
  Default: `new THREE.Vector3(1.0, 0.0, 0.5)`

##### ColorStep

* `altitude`: number
  Altitude where to apply color.
* `color`: [THREE.Vector3](https://threejs.org/docs/index.html#api/en/math/Vector3)
  Color of the specified altitude. Defined as a vector with RGB components.

See also TypeScript typings in [../src/index.d.ts](../src/index.d.ts)