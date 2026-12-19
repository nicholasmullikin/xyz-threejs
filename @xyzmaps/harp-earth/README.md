# @xyzmaps/harp-earth

This private workspace package supplies the Earth runtime for the full viewer and the blog iframe. The source entry is TypeScript. Build with the workspace webpack configuration and a single copy of Three.js.

```ts
import { attachEarth, createEarthMap, EarthTerrainDataSource } from "@xyzmaps/harp-earth";

const map = createEarthMap(canvas);
const terrain = new EarthTerrainDataSource(token);
const { earth } = attachEarth(map, terrain, token);
await map.addDataSource(terrain);
earth.setSunHour(14);
// Call map.dispose() when leaving the page.
```

Attach once before adding the terrain source. The package owns the tile preparation and camera callbacks, elevation provider and runtime teardown. A synchronous map created with `createEarthMap(canvas, true)` needs the host to call `renderSync()`. The example supplies controls, a reference image, startup flight and iframe scheduling. The runtime reads browser query parameters for layer settings. The viewer supplies its own sky and surface lighting. Its worker URLs and resource directory come from `scripts/build-earth.cts`.

The `/decoder` entry registers the building worker and exports the terrain decoder service. The example starts it with its survey blending policy. The `/orbital` entry supplies the lightweight orbital bundle. The blog uses the full viewer with `backdrop=1`.

For the smallest entry, import `createOrbitView` and `beginOrbit` from
`@xyzmaps/harp-earth/orbit`. Set the camera on `const view = createOrbitView(canvas)`
with `view.lookAt({ target, distance, heading, tilt })`. Then call
`const orbit = beginOrbit(view, token, backdrop)` and drive frames with `view.renderSync()`.
The orbital viewer draws the same sky, surface and clouds before the map engine loads.

When navigation is needed, dynamically import `createEarthMap` from
`@xyzmaps/harp-earth/startup`. Call `const map = createEarthMap(canvas, backdrop, view)`
once to transfer ownership of the renderer, scene and camera to MapView. Pass
`orbit` as the last argument of `attachEarth` to reuse the same textures and profiler.
Dispose the view or the adopting map on teardown. A viewer that starts with MapView
can still call `beginOrbit(map, token, backdrop)` directly. For ground-level links
attach the terrain immediately so the camera can use real elevation. See the
example's `main.ts`, `navigation.ts` and `detail.ts` for the loading sequence.

Imagery selects texture pages by projected coverage with a separate request queue and cache. Terrain chooses geometry from its own tile budget. See the [single-dataset viewer](../harp-examples/src/terrain-only/main.ts) for terrain without this package.

The browser build resolves Three.js to its source modules. Use named imports for
new code. When passing Three.js into a JS renderer, use the exports from
`@xyzmaps/harp-earth/three`. Adding an entire namespace to the startup chunk
pulls in classes that only the optional survey reader uses. The workspace map
tests check the injected API against the rendering modules.

## Type checking

From the workspace root, run `yarn tsc -p @xyzmaps/harp-earth` to check the package or `yarn typecheck:earth` to include the examples and decoder. Both use the package's strict configuration. Run `yarn typecheck` for the entire workspace, including scripts, build tooling and tests.

The Node tests and build scripts load some source files directly. Use Node 22.18 or later on the Node 22 line, include the extension on runtime imports in those files, and use `import type` for type-only dependencies. Run `yarn test:maps` to exercise those imports.
