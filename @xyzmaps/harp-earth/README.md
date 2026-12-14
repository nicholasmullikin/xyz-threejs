# @xyzmaps/harp-earth

This private workspace package supplies the Earth runtime for the full viewer and the blog iframe. The source entry uses TypeScript, CommonJS and ES modules. Build with the workspace webpack configuration and a single copy of Three.js.

```ts
import { attachEarth, createEarthMap, EarthTerrainDataSource } from "@xyzmaps/harp-earth";

const map = createEarthMap(canvas);
const terrain = new EarthTerrainDataSource(token);
const { earth } = attachEarth(map, terrain, token);
await map.addDataSource(terrain);
earth.setSunHour(14);
// Call map.dispose() when leaving the page.
```

Attach once before adding the terrain source. The package owns the tile preparation and camera callbacks, elevation provider and runtime teardown. A synchronous map created with `createEarthMap(canvas, true)` needs the host to call `renderSync()`. The example supplies controls, a reference image, startup flight and iframe scheduling. The runtime reads browser query parameters for layer settings. Its matching theme, worker URLs and resource directory come from `scripts/build-earth.cjs`.

The `/decoder` entry registers the building worker and exports the terrain decoder service. The example starts it with its survey blending policy. The `/orbital` entry supplies the lightweight orbital bundle. The blog uses the full viewer with `backdrop=1`.

Imagery selects texture pages by projected coverage with a separate request queue and cache. Terrain chooses geometry from its own tile budget. See the [single-dataset viewer](../harp-examples/src/terrain-only/main.ts) for terrain without this package.
