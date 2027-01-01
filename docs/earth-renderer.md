# Earth example

This checkout contains the XYZ Maps packages, Earth demo, data, build tools, fixtures and renderer tests. The demo runs independently of a website. Use Node 22.18+ or Node 24 LTS and the checked-in Yarn 4 release.

```sh
corepack enable
yarn install --immutable
yarn build:earth
yarn serve:earth
```

Open [the viewer](http://127.0.0.1:8011/harp/rendering_globe-atmosphere.html) or [the orbital demo](http://127.0.0.1:8011/harp/earth-background.html). Set `PORT` for a different port. Serve the contents of `dist/earth/` together. Terrain packs, imagery, worker scripts and catalogs resolve relative to the example. The server supports byte ranges for PMTiles.

The public helper `resources/earth/embed.js` exports `earthDemoUrl(options)` and ships with TypeScript declarations. It returns a relative URL. The host supplies the URL prefix, credentials and page preferences. Host pages may use the lightweight preview via `resources/earth/opening-preview.js`.

## Release with WebGL 1 fallback

Three r187 requires WebGL 2. For the website, build a paired release. Keep the WebGL 1 checkout pinned to the verified revision below. Use fresh output directories. The standalone modern build is useful for development.

```sh
git worktree add --detach ../earth-webgl1 37af0a4c343aeaf55403cc2cad0cc6ee51699cfb
(cd ../earth-webgl1 && yarn install --immutable && yarn build:earth && yarn verify:earth)
yarn build:earth
node scripts/stage-earth-pair.cts dist/earth ../earth-webgl1/dist/earth dist/release
yarn verify:earth dist/release/earth-build.json ../earth-webgl1/dist/earth
yarn serve:earth dist/release
```

Run `node scripts/check-earth-pair.cts` with `MAPBOX_TOKEN` in a second shell. It checks both pages with normal WebGL 2, disabled WebGL 2 and a refused context. The alternate documents preserve the query and fragment. Browsers without either WebGL version require the host failure UI. For a repeatable mobile emulation run use `EARTH_PREVIEW_URL=http://127.0.0.1:8011 EARTH_FLIGHT_MOBILE=1 EARTH_FLIGHT_ROUTE=city-descent node scripts/check-earth-navigation.cts dist/mobile-run`.

Import `dist/release` through the site's existing Earth importer. The release shares identical data, keeps versioned scripts for both engines, uses separate Draco paths and omits source maps. To update the fallback, verify its source first, then pin its revision and the SHA-256 of the JSON array of non-map asset entries in `scripts/stage-earth-pair.cts`. Any differing shared resource needs a separate URL. To roll back, reimport the previous verified distribution.

## Validation and release

```sh
yarn typecheck
yarn typecheck:earth
yarn lint:earth
yarn test:maps
yarn test:maps:nasa
# With the local example server running
yarn test:maps:smoke
```

The [NASA EPIC comparison](../scripts/fixtures/epic/README.md) uses checked-in photographs. Additional live checks use `MAPBOX_TOKEN` and `EARTH_PREVIEW_URL`. Run `yarn test:maps:browser` for rendering and `yarn test:maps:browser-source` for cloud checks. Run `node scripts/check-earth-extraction.cts /tmp/earth-run` against each candidate for performance comparisons.

Before publishing, commit the renderer changes and run `yarn build:earth && yarn verify:earth`. Verification checks the tracked inputs and rebuilds in an empty directory. To compare with a consumer's installed distribution, pass its manifest path to `yarn verify:earth`. Publish the source revision before distributing the example. The normal build uses checked-in imagery. To regenerate panoramas and posters after a build, run `yarn build:earth-background /path/to/worldColour.5400x2700.jpg` with Playwright Firefox installed, then rebuild.

## Source and ownership

- `@xyzmaps/harp-examples/src/earth/main.ts` uses `@xyzmaps/harp-earth` to create the map, attach the runtime and expose `map.earth`. The example retains the controls, comparison image, survey blending policy, lifecycle listeners, diagnostics and opening flight.
- The package coordinates imagery, elevation sampling, buildings, atmosphere and environment. It accepts an optional control factory. Materials are created through `DataSource.createTileMaterial`; harp tiles own geometry and material disposal. Shared imagery textures belong to the imagery resource manager. Effect textures belong to the effects subsystem.
- Terrain and buildings both use `TileDataSource`, `DataProvider`, harp's worker services, and the native visible-tile/cache lifecycle. Building footprint decoding produces `DecodedTile` buffers and a shader technique; the separate building worker and its independent tile cache have been retired.
- `prepareRenderTiles` runs after tile selection and geometry creation, before drawing. Shared terrain edges update when the tile cover changes or an edge is moving. At a mixed-resolution boundary, the coarser mesh temporarily splits the faces touching the edge so both sides can follow the same heights. Picking and elevation sampling use the split triangles until the original mesh takes over. Imagery uniforms update before the first visible draw. `beforeCameraUpdate` applies camera clearance before camera matrices and visibility are computed.
- Earth diagnostics report both elevation queries at the pin. `displayed` intersects the terrain currently drawn, including geomorphs, stitched edges, and LiDAR. `source` samples the best loaded finished terrain, including provider feathering, by intersecting the original triangles at the requested coordinates. Continuous photomeshes without classified ground leave the displayed value empty where the visible photomesh masks the terrain. The source result includes its dataset, revision, and native resolution level. Both queries are read-only. The existing `getHeight()` still provides the fallback behavior used by the camera and foundations.
- The browser's `earth-ready` event carries `{map, THREE}`. Regression tests attach a listener before navigation; production code does not publish a global map. `map.earth` remains the controls/diagnostics facade.

The older `globe-atmosphere` source directory contains pre-existing local work and is preserved. The served example delegates to `earth/main.ts`; the older implementation is not bundled.

## Coordinate and rendering conventions

Harp world coordinates and geometry use meters. Atmosphere shaders use kilometers. Camera-relative shader coordinates reconstruct ECEF world position from the relative object transform and the true camera position. Terrain vertices use the tile's local tangent frame; building vertices use world-axis offsets from the decoded tile center. Mercator rows must not be interpolated linearly in latitude.

The frame order is camera protection, harp tile selection/creation, continuity and uniform preparation, the bounded cloud volume/reconstruction passes, opaque terrain/buildings, sky where depth is unobstructed, and transparent cloud compositing with logarithmic depth. The fallback globe uses a geographic anchor at Earth's center. Background and polar data sources are explicitly disabled because the fallback globe provides that coverage; other application sources are not hidden.

`prepareRenderTiles` runs once in the render path. Tile-change queries must not
call it: doing so duplicates the atmosphere/cloud work and advances simulation
clocks twice per frame.

The native geometry cache uses a 200 MiB soft budget shared by data sources. Visible tiles are pinned and may exceed that budget in dense cities. Tests check that unused geometry is evicted rather than requiring visible buildings to disappear. Imagery separately keeps a 96 MiB estimated RGBA/mipmap budget, a 160-entry ceiling, and at most eight requests. Visible and transition textures remain pinned, so this is a soft budget. `stats.cacheBytes` reports cached tile residency separately from the global image and effect targets. Ancestor requests stop at the nearest loaded tile so evicted lower-resolution ancestors are not continuously refetched in large views; buildings permit four network requests through an abort-aware provider.

## Matching photographs

Open **Camera** in the WebGL 2 viewer. Choose the sensor and enter the focal length on the lens. For a 35 mm equivalent focal length choose full frame. The sensor and local reference image both fill the window with a centered crop. For the closest match use the original photo aspect ratio and landscape orientation. Move the map to match the horizon and landmarks, then adjust roll and exposure. The reference photo is a browser overlay. Only the pose, solar hour and lens settings go into **Copy camera link**. Use the same viewport aspect ratio when replaying a shot.

The reusable API is `map.earth.lens.set({ format: "full", focalMm: 50, roll: 2, ev: -0.5 })`. Call `map.earth.lens.set()` to restore the previous map projection. Changing the lens keeps the eye position fixed. A rectilinear lens uses the active sensor height and focal length to compute vertical field of view, including telephoto views below the map's usual 10° minimum. With zero roll and exposure compensation this needs no additional draw.

Share links require a valid `view`. Use `lens=full,50,2,-0.5` for full frame, 50 mm, 2° clockwise image rotation and −0.5 EV. Other sensor codes are `aps` and `mft`. The supported focal range is 8–1200 mm. Roll and EV are optional. A fifth number sets radial correction between −0.18 and +0.18, relative to the sensor corner. The `lens=iss` preset uses the centered 640 × 360 radial fit from `scripts/iss/pass.py`. It takes optional roll and EV without a focal length. The existing offline ISS recording pipeline still expects undistorted frames.

Radial correction, ISS distortion and roll resample an overscanned frame. The camera panel shows the output field of view and flags any extra crop needed to stay within the renderer's 140° limit. Picking still uses the underlying rectilinear camera. Exposure compensation approximates display gamma and cannot recover clipped highlights. The model uses the selected solar time and simulated weather.

### Calibrating a reference

- **Fit whole globe** detects a nearly centered sunlit disk surrounded by dark space. It fits a circle to 120 radial scans of a reduced copy and rejects incomplete outlines. It keeps the target region and camera altitude, solves framing with a rectilinear lens and reports the edge residual in original photo pixels. A silhouette alone leaves focal length and range ambiguous. Zoom out first if the required lens is too wide.
- **Match landmarks** alternates between a photo point and its corresponding ground point. Pick at least five pairs across the frame, including near and far features. Avoid rooftops and clouds. The picker undoes the lens warp before intersecting terrain. Choose fixed focal length for known optics or nearly flat scenes. With at least eight pairs spanning the edges, the solver can also fit radial correction. The ISS preset keeps its original calibration.
- The damped least-squares fit uses the map camera in spherical Earth coordinates and a robust reprojection loss. It estimates target latitude and longitude, distance, tilt, heading, roll and the selected optical parameters. The reported eye altitude is in metres and the reprojection residuals are in viewport pixels. Low residuals measure agreement with the points. Nearly vertical shots can have ambiguous roll and heading. Weak depth variation can trade focal length for altitude.
- **Match exposure** compares corresponding midtones after alignment and adjusts EV. Use **Undo calibration** to revert the last fit. The viewer processes the photo locally and discards it on removal or reload. No image bytes or landmarks are included in camera links.

## Clouds

`environment.ts` owns the NASA coverage/night textures and wind clock. `cloud-model.ts` defines the ten WMO genera, latitude-adjusted height profiles, regional weather selection, density, conservative horizon/latitude bounds, and quality budgets. `clouds.ts` integrates density through spherical shell intervals using Beer extinction, two light probes, a dual-lobe phase, and approximate multiple scattering. These are visual approximations, not a forecast, microphysics model, or live cloud observations.

The ten presets are cirrus, cirrocumulus, cirrostratus, altocumulus, altostratus, nimbostratus, stratocumulus, stratus, cumulus, and cumulonimbus. Automatic mode mixes families using the historical NASA coverage field and procedural regional masks. Convective clouds have column envelopes and height-varying caps/anvils; ice clouds use stretched noise; decks have shallow profiles. Wind varies with altitude. Unresolvable local detail fades to regional coverage at orbital distances.

`cloud-reconstruction.ts` owns one raw cloud target and two history targets, including depth textures that store normalized scattering altitude (0–18.1 km), rather than logarithmic viewing distance. This preserves sub-metre height precision even with 16-bit depth storage when the camera is in orbit. Camera altitude is computed in JavaScript at double precision, and cloud altitude and shell intersections use factored differences rather than subtracting nearly equal planet-scale squared distances. This prevents terrain-colored stippling through clouds at grazing angles. It reprojects the first-scattering point, rejects depth disocclusions, clamps history to a spatial neighbourhood, and filters **premultiplied** radiance/opacity. Cloud preset, quality, sun, and target-size changes invalidate history. Lost WebGL contexts do not advance cloud history; restoration recreates the attachments before accumulation resumes. The main composite reconstructs the resolved scattering altitude on the full-resolution viewing ray before comparing logarithmic depth against terrain/buildings. Copying a neighbouring ray’s depth directly causes clouds to disappear over the curved globe in orbital views. Scene colours are never accumulated into cloud history. Resizing replaces the color/depth attachments together, because repeated in-place depth-target resizing left empty buffers on Firefox WebGL 1. All render-target, viewport, scissor, clear-colour, and auto-clear state is restored before MapView draws its main scene.

| Quality            | Maximum volume samples per ray | Maximum cloud-pass pixels | Maximum scale relative to drawing buffer |
| ------------------ | -----------------------------: | ------------------------: | ---------------------------------------: |
| Fast               |                             24 |                   130,000 |                                      0.4 |
| Balanced           |                             40 |                   260,000 |                                      0.5 |
| Detailed (default) |                             64 |                   560,000 |                                     0.65 |

The full viewer caps high-quality moving clouds at 420,000 pixels. A lower
scene scale already below this cap receives no further reduction. The full
budget returns at rest. Custom budgets and constrained devices keep their own
limits. The default deck shares one shader across the 20 km transition.
While only orbital coverage is visible, WebGL 2 can start linking the volume
shader in parallel. Without parallel compilation it waits for 250 ms without
another draw. Navigation, disabling clouds and disposal cancel pending work.

After the first three seconds, the wind alone requests a frame no more often
than once per second beyond 2,000 km of target distance, every 250 ms beyond
100 km and every 150 ms closer in. Device limits can slow this further.
Input, tile updates and fades continue to schedule their own draws.

The volume pass skips empty density, exits at transmittance 0.015, bounds tangent traces to 360 km, and avoids sampling noise after it becomes subpixel. Cloud-only animation requests at most 20 frames/second and pauses in hidden tabs; camera interaction can render more often. Platforms without depth textures use a direct, 24-sample cloud pass without temporal reconstruction. Firefox WebGL 1 is supported; no WebGL 2 volume texture is required.

`cloud-noise.ts` generates a periodic 64³ Perlin-style value/Worley volume offline; `scripts/build-cloud-noise.cts` encodes it using Node built-ins. The 528² RGBA atlas includes a wrapping gutter around every slice and **must be uploaded with `flipY = false`**, linear filtering, and no 2D mipmaps. Flipping a packed atlas reorders slice rows and introduces seams. The build generates and hashes a lossless WebP for normal loading and retains the PNG as a decode or network fallback. Browser checks compare all uploaded WebGL pixels and exercise both fallback paths. No CPU noise generation runs during animation.

The compact toolbar has **Earth**, **Explore**, and **Environment**. Explore contains landscapes, the Sky viewpoint, and city navigation; choosing a destination closes the panel. Environment groups local solar time, day/night/animation, weather, and ground-layer switches. The solar-time readout follows the current target longitude, and cloud settings disable when clouds are switched off. Only one panel is open at a time; Escape restores focus to its trigger, clicking the map dismisses it, and panels scroll independently on small screens. Native harp zoom, compass, and tilt controls use matching styling without the debug zoom input. Fullscreen remains available at the upper right, with accessible labels for entry and exit. The site iframe must retain `allowFullScreen`.

UI structure and behavior live in `controls.ts`; scoped styles live in `controls-style.ts`. Regression helpers open the relevant panel through its visible toolbar button before interacting with its controls.

The implementation draws on [Guerrilla's Nubis weather/Perlin-Worley approach](https://www.guerrilla-games.com/read/nubis-authoring-real-time-volumetric-cloudscapes-with-the-decima-engine), [Unreal's scalable volume rendering and lighting approximations](https://dev.epicgames.com/documentation/en-us/unreal-engine/volumetric-cloud-component-in-unreal-engine), and the [WMO genus/height classification](https://cloudatlas.wmo.int/clouds-definitions.html). It does not implement Nubis³ voxel simulation or promise those engines' frame times.

Cloud browser checks render all ten genera in Chrome and Firefox WebGL 1, sample atlas row boundaries on the GPU, exercise shell crossings and quality bounds, and check the no-depth-texture fallback. The browser matrix covers Chrome, Firefox with WebGL 2 disabled, Firefox with all WebGL disabled, and rejected MapLibre context allocation. Lifecycle checks cover contour/satellite switching, page-history retention, repeated disposal, pending requests, and zero remaining uploaded geometry after teardown.


## Opening flight

The renderer build emits `resources/earth/opening-preview.js` from the same atlas and projection as the iframe. Gatsby defers this small script until the preview canvas is in the document. The `EarthOpening` component carries the pixels, transform and elapsed flight time across Gatsby's root replacement. The full-window page and the backdrop both use it. Gatsby also preloads the route and static query JSON needed to mount the page. The post grid reserves space for images and requests later thumbnails near the viewport.

The 224 × 224 preview and live camera use `opening-pose.ts` for the same projected size, tilt and easing. The iframe inherits the host's elapsed time. It slows the approach near the midpoint while waiting for WebGL, which finishes the flight. The preview uses the live camera's link validator. Reduced motion and valid camera links skip the animation. The blog checks the same device and motion preferences before and after hydration. Pausing also stops the iframe preview during a slow download. Explore enables toolbar zoom immediately and advertises drag gestures once navigation is ready.

The browser build resolves Three.js source modules independently so the optional survey reader can load its own dependencies on demand. Keep the injected JS API in `@xyzmaps/harp-earth/three.ts` narrow. The renderer map tests check the exported names.

Start new orbital demos with `createOrbitView` and `beginOrbit` from `@xyzmaps/harp-earth/orbit`. Keep `@xyzmaps/harp-earth/startup`, map controls and the full Earth package out of the initial bundle. See `main.ts` and the dynamically imported `navigation.ts` in the Earth example. The map engine adopts the running orbit's renderer, scene and camera. The resulting MapView owns disposal. `detail.ts` attaches terrain and reuses the live textures. Consumers of the background's `earth-ready` event should read `event.detail.map` again after Explore to access the new MapView.

The full viewer preloads the map engine alongside the orbital scripts. Shared camera links go straight to MapView and wait for terrain before reveal. The blog defers the map engine and terrain until Explore and caps the initial panorama at 2048 pixels when the shorter drawing-buffer dimension is below 700 pixels. The cap lifts on attachment.

### Separate orbital demo

The standalone `earth-background.html` page uses `@xyzmaps/harp-earth/orbital` through the example's `background.ts`. It has its own orbital camera, imagery and performance settings. Use the full viewer in an iframe for blog performance comparisons.

The background uses a fixed 40-degree vertical field of view: resizing and then
reloading at the same viewport size must produce the same projection. The
posters share a 16:10 composition and scale by height rather than `cover`, so
short/wide windows cannot inflate the fallback globe. Eligible animated desktops
wait for the live view instead of crossfading from a fixed-pose poster to a
restored orbit. Static-device, failure and no-JavaScript fallbacks retain the
poster.

The camera circles Earth once every 20 minutes of active rendering. Pause/resume,
scrolling, theme changes, resizing and navigation between articles keep the same
renderer instance and orbit. The current longitude and cloud time are saved in
session storage on suspension, page exit and every ten seconds, so leaving the blog
or reloading can restore the last view. Paused time does not advance the clocks.

MapView uses synchronous rendering with an explicit six-frame-per-second timer;
its normal RAF loop and the environment's autonomous wind timer are disabled in
this mode. The drawing budget is 1,200,000 pixels, independent of DPR. The quality controller
uses three levels: 1.2M/900K/700K pixels, 6/4/3 idle FPS and 30/24/15 interaction
FPS. It excludes three seconds of startup/resume work, smooths CPU submission
and available GPU timings, reduces quality under sustained pressure, and requires
extended headroom before recovering. The matching cloud budgets are
130K/80K/50K pixels and 24/20/16 samples per ray. Deadlines run start-to-start and never
accumulate catch-up frames. Volumetric clouds use the real 24-step low
preset, with a separate 130,000-pixel target and temporal reconstruction when
depth textures are available. No texture readback runs during animation.

The 4096×2048 surface and 2048×1024 night image are optimized copies of the same
NASA imagery used in the demo. Clouds and the noise atlas are the shared demo
assets. The full renderer and these sharper assets cost more than the former
small approximation; they load after the article, only on eligible desktops.
## Performance instrumentation and orbital atmosphere

`earth/performance.js` samples CPU and optional asynchronous GPU timings every
sixth frame, with bounded history and at most 24 pending queries. It supports
WebGL 1 and 2 timer extensions, rejects disjoint results, and releases query
resources on disposal. Unsupported timers are reported explicitly; CPU timing
is never labeled GPU timing. The full demo exposes a snapshot in the H debug HUD
and `map.earth.performance`; the blog iframe exposes `event.detail.performance` from
`earth-ready` even before `map.earth` is attached. The separate orbital demo exposes
`background.performance`. No synchronous GPU readback occurs in production.

`scripts/build-atmosphere-lut.cts` generates `earth/atmosphere-lut.json` before
bundling. `atmosphere-lut.ts` retains the reference physical integration for
builds and tests; that integration is absent from the browser dependency graph.
Every byte of the baked 256×64 table is checked against the reference generator.

The orbital background specializes the shared terrain shader to remove tile
blends and contours. Its `atmosphere-cache.ts` stores surface scattering and
transmission in two halves of an RGBA8 atlas. Each half is capped at 60K pixels
and half drawing-buffer resolution. Camera, sun, viewport, and context-restoration
changes invalidate the cache; stationary frames reuse it. The sky and the narrow
surface band with view/normal cosine below 0.2 still integrate at full resolution:
caching that band produced colored horizon fringes. Ground-level terrain retains
direct atmospheric integration. All targets and GL state belong to the effect
and are restored/disposed through the normal lifecycle.

`check-earth-performance.cts` measures stationary and moving orbital views, with
and without clouds. It attaches the same profiler to an older reference build
when needed. A one-pixel synchronous readback is deliberately confined to this
offline benchmark to bound submitted work; the reported completed-frame time
includes CPU/driver/readback overhead and is not a pure GPU duration. GPU query
results are reported separately. Chromium runs use SwiftShader, so they measure
software rendering and must not be presented as physical-device battery results.

`check-earth-adaptive-quality.cts` verifies that real software-renderer timings
reduce both drawing and cloud budgets, then checks complete resource disposal.

`check-earth-atmosphere-cache.cts` compares four orbital views against a reference
preview, including the night-side horizon, close orbit and a polar view. Run the
reference on a separate asset set before replacing the preview:

```sh
EARTH_REFERENCE_URL=http://127.0.0.1:8011 EARTH_BACKGROUND_URL=http://127.0.0.1:8012 node scripts/check-earth-atmosphere-cache.cts
EARTH_BACKGROUND_URL=http://127.0.0.1:8012 EARTH_PERF_LABEL=candidate node scripts/check-earth-performance.cts
```

The November 17 optimization comparison used a 1440×900 Chromium/SwiftShader
viewport and the same 1,199,410-pixel drawing buffer for reference and candidate.
For a moving view with clouds disabled, median completed-frame time fell from
57.7 ms to 47.2 ms; average GPU-query time fell from 55.8 ms to 46.7 ms. Cloud-heavy
results were more variable and do not establish a universal end-to-end speedup.
The slowest adaptive cloud tier reduces the maximum volume-sample budget from
130K×24 to 50K×16 (about 74% fewer samples), in addition to reducing update rate.
These are software-rendering measurements and work limits, not measured battery
savings. The four-view visual comparison had mean maximum-channel differences
of 0.007–1.052 on an 8-bit scale after keeping the horizon on direct integration.

### Optional surveyed terrain

The full-window Earth page can use a regional USGS 3DEP terrain pack. These links open the same renderer with surveyed terrain enabled at [Campus Point](http://127.0.0.1:8011/harp/rendering_globe-atmosphere.html?terrain_pack=resources/earth/terrain-packs/usgs-3dep-v1/manifest.json&view=34.40632,-119.8447,10,260,72,320), [Torrey Pines](http://127.0.0.1:8011/harp/rendering_globe-atmosphere.html?terrain_pack=resources/earth/terrain-packs/usgs-3dep-v1/manifest.json&view=32.8917,-117.2536,3,280,77,72), [Grand Canyon](http://127.0.0.1:8011/harp/rendering_globe-atmosphere.html?terrain_pack=resources/earth/terrain-packs/usgs-3dep-v1/manifest.json&view=36.0617,-112.1075,2162,270,77,2), or [Yosemite](http://127.0.0.1:8011/harp/rendering_globe-atmosphere.html?terrain_pack=resources/earth/terrain-packs/usgs-3dep-v1/manifest.json&view=37.74,-119.589,1271,330,72,15). Removing `terrain_pack` shows worldwide terrain from the same camera. Article backgrounds use the worldwide data.

The sample contains 129 terrain tiles (2.15 MB total). The renderer requests the index first and fetches tiles as the camera approaches surveyed ground. Each sample uses the same public builder. To regenerate it from the recorded surveys, run this command from the renderer checkout with the site checked out alongside it:

```sh
uv run --python 3.12 scripts/build-usgs-terrain.py \
  --sources-json @xyzmaps/harp-examples/src/earth/resources/terrain-packs/usgs-3dep-v1/sources.json \
  --output /tmp/usgs-3dep-rebuilt
```

For new coverage, supply one or more `--bbox WEST SOUTH EAST NORTH` arguments in place of `--sources-json`. Coverage is limited by the available source surveys and by the tile budget. [USGS 3DEP products](https://www.usgs.gov/3d-elevation-program/about-3dep-products-services)

In the full-window demo, open **Environment → On the ground → Elevation source** to switch the active terrain beneath the current camera. The daylight, layers and navigation stay in place. The address bar captures the selected source and viewpoint. A link with a regional pack also includes that pack in the selector.

The optional worldwide source uses Mapterhorn’s regional elevation surveys wherever its PMTiles index confirms coverage. [Try Mapterhorn at Campus Point](/blog/earth/?terrain=mapterhorn&view=34.40632,-119.8447,10,260,72,320) or [on the Grand Canyon rim](/blog/earth/?terrain=mapterhorn&view=36.0617,-112.1075,2162,270,77,2). With a configured Mapbox token, areas outside the surveys keep the standard terrain. Without a token, this mode also reads Mapterhorn’s global elevation pyramid and uses the bundled Earth imagery. The full-window demo loads the optional source reader on demand. Each 512-pixel source image supplies four neighboring terrain patches. [Mapterhorn coverage](https://mapterhorn.com/coverage/) · [Data access](https://mapterhorn.com/data-access/) · [Source attribution](https://mapterhorn.com/attribution/)

The [global Mapterhorn archive](https://mapterhorn.com/data-access/) omits some areas, especially open water. The optional terrain reader checks a small coverage map through level 7 before fetching global elevation. A marked branch means at least one tile exists somewhere within it. Before opening a regional survey directory the reader checks only its level 6 region. The generator verifies that every archive listed in Mapterhorn’s download catalog has a marked region. Individual survey tiles still use their independent directories. An explicit repair can retry a skipped tile.

When adopting a new archive, run `node scripts/build-world-coverage.cts` from the workspace root and commit the resulting `@xyzmaps/harp-earth/src/world-coverage.json` with the reader. The generator reads about 21 MB of directory data, checks the archive identifier and tile count, and propagates coverage from each child to its ancestors. The JSON includes the source ETag. A stale snapshot may delay access to newly mapped areas until the next refresh. The coverage check itself requires no runtime network request.

When live elevation is unavailable, the renderer keeps sufficiently detailed cached terrain. Elsewhere it reads a bundled approximation from NOAA ETOPO 2022. The global dataset occupies 3 MB. Only regional pages under the view download, and the normal live path requests none. The source is the public 60 arc-second ice-surface GeoTIFF, reprojected to Web Mercator up to ±85.05°. It preserves inland basins below sea level and the tops of the ice sheets. Near a cliff or a narrow valley its kilometer-scale samples can differ from surveyed terrain by hundreds of meters. Run `uv run --script scripts/build-earth-relief.py ETOPO_2022_v1_60s_N90W180_surface.tif @xyzmaps/harp-examples/src/earth/resources/terrain-base-v1` in the renderer checkout to rebuild the pages. [NOAA ETOPO 2022 downloads and citation](https://www.ncei.noaa.gov/products/etopo-global-relief-model)

With **Sun shadows** enabled near the ground, a worker also checks whether ridges 2.3–37 km toward the sun block its light. It reads the regional ETOPO pages only when the sun is about 2–27° above the horizon. A 33×33 field shares the local shadow texture. The globe uses the same field on terrain and buildings, and tapers the effect toward the edge of the 32 km viewing region. It approximates broad mountain shadows while the nearby shadow map resolves individual buildings and local relief.


Interactive and background entry scripts, lazy chunks, and Earth workers use
content-addressed filenames. The generated HTML pins worker URLs to the same
build; legacy fixed-name aliases continue to support older HTML and direct
embeddings. Vercel gives only hashed JavaScript immutable caching, while HTML
and fixed aliases revalidate. During an import, the immediately previous
HTML-referenced scripts, workers and lazy chunks are retained for a deployment
transition; older unreferenced generations are removed on the next import.

### Close-range survey and lighting controls

In the full-window viewer, open **Environment → On the ground** to change buildings, lights or water reflections. **Advanced layers** holds the remaining controls. **Reset** restores the recommended ground settings for this device without moving the camera or changing the time or weather.

The full-window demo can stream textured aerial meshes in Helsinki and Luxembourg, surveyed building geometry in the Netherlands and Switzerland, and building models from Japanese PLATEAU releases. Choose **Surveyed cities** or open a link with `survey=1`. Coverage, texture dates and model detail vary by provider. During refinement, a stencil lets up to three resident textured parents fill uncovered pixels while the finer models arrive. Both layers reuse the surveyed geometry already in memory. The Helsinki catalog points directly to the photographed surface subtree. The other 469 assets in its companion floor layer are fully transparent. When the view settles, it selectively restores higher-resolution textures from the original model. The original encoded images and GPU upgrades have separate memory limits.

With `lidar=1`, covered US locations can load classified public airborne survey returns near the camera. Ground returns refine the existing terrain shader in satellite and relief views. Buildings with an estimated height can use consistent above-ground returns inside their footprint. The catalog identifies survey coverage before requesting point data.

The full-window viewer combines VIIRS radiance, mapped roads and facilities, grouped facade windows and street lamps. See the [night lighting study](earth-night-lighting.md) for the device defaults and matched camera tests. **Mapped street lights** turns on automatically for the detailed lighting mode on capable desktops. Use `lamps=0` or `lamps=1` to override the recommendation. The renderer requests local byte ranges from a 29 MB worldwide PMTiles archive after dark. The November 2026 catalog contains 6,810,006 mapped positions. Counts vary with OpenStreetMap coverage. Near mapped urban water, the surface shader reads water polygons already present in the building vector tiles. Waves use a directional slope spectrum. Sun and Moon lighting vary with the viewing angle, lunar phase and altitude. The lunar surface uses a reduced NASA LRO albedo map in the atmosphere’s existing lookup texture.

Use `?view=52.5163,13.3777,35,90,65,-65&sun=15.6315&cloud=off&nightDetail=city&lamps=1` to inspect the Brandenburg Gate. City detail also enables experimental reflected street lighting on extruded walls when WebGL 2 has at least 16 texture units and the imagery budget exceeds 48 MiB. The local light field adds one 256 KiB texture while mapped lamps are enabled nearby. It combines fixture records with indirect light estimated from the existing zoom 13 road mask. The latter can illuminate walls beside a major road even when the lamp archive is empty. Its directional estimate assumes similar ground heights and omits intervening walls. Reflections in water and surveyed buildings retain their existing lighting.

Serve byte ranges for `resources/earth/earth-data/street-lamps.pmtiles` and `resources/earth/earth-data/mapped-buildings/*.pmtiles`. Run `node scripts/check-earth-archives.cts <full-renderer-URL>` to verify HTTP 206 responses and populated roofs and lamps in Paris. Omit the URL for the local preview.

The source checkout includes `scripts/build-street-lamps.py`, `scripts/build-lidar-index.py`, `scripts/build-survey-directory.py`, and `scripts/build-lunar-albedo.py` to reproduce the derived assets. Open the attribution at the bottom of the demo and choose **Sources** for the source organizations, per-layer licenses and attribution.

Run `EARTH_PREVIEW_URL=http://localhost:8014 node scripts/check-earth-photomesh.cts` to exercise a 150 m approach in Helsinki and Luxembourg on Chromium and Firefox WebGL 1. The check reads the rendered survey stencil while children arrive, compares it with displayed elevation, and verifies that disabling the source clears the stencil and exposes native elevation again.

### Replaying orbit-to-ground flights

`scripts/check-earth-navigation.cts` replays four fixed 40-second camera paths. They cover the Garibaldi ridge, Campus Point, Manhattan and the international date line. Each path includes a direction change and a return to a previous view. The output directory contains the per-frame intervals, completed transfer bytes by source, renderer identity, errors, a final screenshot and an optional recording.

```sh
EARTH_PREVIEW_URL=http://localhost:8014 \
EARTH_FLIGHT_ROUTE=mountain EARTH_FLIGHT_GPU=integrated EARTH_FLIGHT_DPR=2 \
EARTH_FLIGHT_NETWORK=constrained EARTH_RECORD_VIDEO=0 \
node scripts/check-earth-navigation.cts /tmp/earth-ridge-flight
```

Use `mountain`, `coast`, `city` or `dateline` for the long routes. Use `descent` for a 13-second test with two rapid 128× approaches to Mount Rainier and immediate reversals. Use `city-descent` to repeat the same motion over Midtown at solar noon and inspect `centerBuildingFade` at 4.67 and 9.67 seconds. Zero includes frames with no central building tile. The value is tile opacity before the distance fade, so it is meaningful near the bottom. Compare the frame-level `meanMissingLevels` in `navigation.json` against `distance`. Weight by `matchedSamples` and check that it covers a useful fraction of `feedbackSamples`. Frames with no matches report null. The routes now start with a shared camera pose so the demo's opening flight stays off.

The overnight discrete-GPU runs used DPR 1 and the integrated-GPU runs used DPR 2. The constrained profile applies 4 Mbps download bandwidth and 150 ms latency. Without a persistent browser profile, each invocation starts with a cold browser cache. Keep the camera, viewport, GPU and network profile fixed for comparisons. Inspect the [matched-camera recordings](/plots/earth-flight-comparison.mp4) alongside the [per-run measurements and build identifiers](/plots/earth-flight-measurements.json).

The 19 November 2026 run collected 164 cold flights across six builds on the RTX 5070 Ti and the Ryzen integrated Radeon. In the equal-weight route and hardware comparison, the normal-network p95 frame interval went from 121.9 to 24.7 ms and transfer from 115.0 to 35.0 MB per 40-second flight. On the 4 Mbps profile, p95 went from 37.0 to 22.4 ms while transfer increased from 8.7 to 16.6 MB. Completed terrain payloads accounted for 1.8 and 9.1 MB respectively on the constrained profile. The results file retains the overlapping integrated-GPU diagnostic and identifies the isolated repeat used in the summary.

The visual regression checks include [survey coverage during a close approach](/plots/earth-photomesh-refinement.jpg), [regional cloud structure](/plots/earth-regional-clouds.jpg), [terrain lighting during mesh replacement](/plots/earth-terrain-transition.mp4), and [elevation agreement along four surveyed transects](/plots/earth-elevation-profiles.png). The latter compares data products with USGS 3DEP samples. Some products share source surveys.

## TypeScript

Run `yarn typecheck` from the root before building. CI checks the workspace in strict mode. Webpack handles browser output, including the JavaScript embed used by the site. Node strips types from the CommonJS scripts in `scripts/*.cts` directly. Keep explicit extensions on imports executed by Node and use `import type` for erased dependencies. The JavaScript config files forward to TypeScript so existing tool discovery still works.

Strict mode permits explicit `any`. `yarn test:maps` checks every file in the root TypeScript project for those annotations, including tests and declarations. Values from untyped dependencies and JSON still need validation at the point of use.

`yarn lint:earth` rejects unsafe calls, assignments, member access, arguments and returns in Earth renderer sources. Keep network responses typed as `unknown` until validated.

## Manual benchmark

A same-origin host can listen on its iframe for `earth-benchmark-ready`, then dispatch a
`CustomEvent("earth-benchmark", {detail: accept})` on the iframe window. For an existing
scene dispatch directly. The callback receives a one-use function. Call it at the end
of the sample or on cancellation to release the measurement hooks. The profiler rejects
overlapping sessions and also cleans up when the map is disposed. It does no networking.

`map.earth.performance.startBenchmark(isStarting)` is the underlying API. Frame intervals
use completed draws. GPU samples use the existing asynchronous timer queries and can be
absent. Cloud volume and resolve costs refer to executions of those passes, which can
be skipped when reusing history or drawing orbital coverage directly. Texture bytes
estimate submitted pixels. Link readiness is the first observed completion at frame
cadence when parallel shader compilation is available. The example adds first globe
and settled imagery times measured from the iframe navigation.

After the opening finishes, the full viewer also accepts `earth-benchmark-flight`.
Its callback receives `(finish, advance)`. Disable iframe input and call
`advance(elapsedMs)` from zero through 10,000 ms using a single monotonic clock.
Call `finish()` even on cancellation to restore the camera, then restore input.
If the viewer cannot start the flight it leaves the callback uncalled.

The profiler tracks the main scene target at draw completion. Scale durations
are relative to the drawing buffer and exclude time before the first completed
draw. Without GPU timings, navigation probes a lower resolution using successive
Earth draws. It requires a slow median and a lower quartile of at least 20 ms
before reducing resolution. It rolls back a reduction that fails to improve median frame
interval by more than 10 percent. A stationary view uses full resolution.
