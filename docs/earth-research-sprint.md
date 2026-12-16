# Earth graphics research · 16–18 December 2026

Run for 48 hours from 05:27 UTC on 16 December. Finish by 05:27 UTC on 18 December (00:27 in New York). Aim for an integrated, navigable result in every area. Spend the time on graphics and performance. Keep the blog a lightweight consumer of the same renderer.

## Work and evidence

Use these hours as a guide. Test each candidate against the same cameras. Keep changes that improve the picture or reduce cost without a visible regression elsewhere. Record rejected experiments here before moving on. Preserve useful failures as fixtures.

| Hours | Work | Check before accepting |
| --- | --- | --- |
| 0–4 | Reproduce the build, record performance and isolate experiments in the example. Trace the cost of inherited map features. | Clean asset comparison, unit tests, viewer and background frame captures. Check that lighter builds still work independently. |
| 4–10 | Improve light transport, atmospheric exposure and surface materials. Test orbital and ground views together. | NASA EPIC, sunrise, sunset, ground shadows, snow and preview handoff. |
| 10–16 | Improve terrain and imagery streaming under motion, including cancellation and camera reversal. | Orbit to coast, mountain flyover, low grazing views, 1080p and 4K. Count requests, retained geometry and frame time. |
| 16–22 | Refine cloud structure, self-shadowing, temporal stability and weather across altitude. | Static and moving camera pairs above, below and through clouds. Check the horizon and forecast fallback. |
| 22–27 | Improve ocean response to wind, reflections and shore detail across distance. | Matched coastal and open-water flights. Check glint, wave repetition and the land boundary. |
| 27–33 | Reconstruct building and vegetation detail using geographic data. Test transitions to surveys and photomeshes. | Inspect more than one region, include incomplete coverage and measure resource use. |
| 33–38 | Connect city glow, streets, windows and surrounding nighttime light. | Travel from orbit to street and back over a coast and inland. Check brightness continuity, cloud response and unlit land. |
| 38–43 | Test modern browser GPU techniques and adaptive resource budgets. Reduce unnecessary core dependencies. | Compare startup and interactive cost, preserve WebGL and reduced-capability paths. Distinguish emulation from device results. |
| 43–48 | Review integrated flights, compare images and timings, repeat failed checks and document outstanding experiments. | Inspect desktop and mobile layouts, blog handoff, pause/resume, terrain-only viewer and packaged site. |

The [previous terrain checklist](earth-terrain-todo.md) records work already done. Follow [renderer instructions](earth-renderer.md) for build and verification. Keep candidate builds in separate directories and leave the installed site intact during experiments.

## Baseline

Local renderer revision `3cf89b11`. Reports and screenshots live under `dist/research/3cf89b11/` and are regenerated locally. The production coverage profile was measured separately at `3659fd47`.

- `yarn verify:earth` verified 1,708 inputs and reproduced 1,351 assets in an empty output directory. Webpack still reports size warnings.
- `yarn test:maps` passed 135 Node and 30 bundled tests.
- `node scripts/check-earth-nasa.cjs dist/research/3cf89b11/epic` compares two fixed views with [aligned NASA photographs](../scripts/fixtures/epic/README.md). The block means measure color differences. Weather, camera response and source imagery differ.

## Orbital scattering experiment

Only change accumulated atmospheric scatter. Keep extinction, surface light and the display curve fixed unless specified. Smaller 36-pixel block error is better.

| Scattering gain | Display multiplier | Africa | Americas |
| --- | --- | ---: | ---: |
| 8 (original) | 1 | 58.81 | 57.15 |
| 2 | 1 | 37.35 | 34.71 |
| 1 | 1 | 38.98 | 37.41 |
| 1.5 | 0.72 | 37.22 | 38.08 |
| 1 | 0.60 | 42.09 | 45.46 |

A gain of 2 reduced excess blue in both images. The central Americas were already 17 brightness levels below the reference at this setting. Lowering global exposure made that worse. Test the reduced scattering only above the atmosphere, including the transition into the full viewer. The two EPIC frames constrain this experiment but provide no independent accuracy estimate.

The first candidate uses a smooth transition from gain 8 at 100 km to gain 2 at 1,400 km, shared by the atmosphere cache and directly integrated rays. Its compiled viewer reproduced the gain-2 results. The NASA regression baselines now use those values with the previous five-point tolerance. Both test suites passed again, and the controlled ridge reversal recorded no height step at handoff.

The local comparison image `comparison.jpg` shows reference, original and candidate from left to right. The offline US fly-in ended with matching camera positions and tilt. The candidate restored contrast over land. Offline playback below 300 km is limited by the fallback imagery. Check the inline opening globe against the live handoff before importing the renderer.

## Terrain baseline

The extraction check ran all eight combinations of viewer/background, overhead/76° tilt and 1080p/4K viewport using bundled relief and Chromium with Vulkan on an RTX 5070 Ti. Individual timings and frames are in `terrain/`. These are single observations with external requests deliberately blocked.

Two issues to reproduce in the streaming pass. Cross-shaped artifacts appear in shaded relief around Everest even in the overhead view. The grazing background fixture took about 9.5 s to reach terrain readiness versus 0.9–1.1 s in the full viewer. Verify scheduling and the fixture's definition of readiness before attributing the difference to rendering cost.

## First integrated pass

### Opening globe

Refit the inline preview's sky, surface and limb colors against first-frame GPU pixels across desktop and phone aspect ratios, three seasons and elapsed times from 0 to 2,280 ms. The six exploratory comparisons went from a mean absolute RGB difference of 41 to 6 (including cropped pixels). The permanent browser test uses the actual iframe, ignores cropped pixels and checks that the host's time is retained. The first December case failed with the old preview at 27.1 and passed at 3.1. See `preview-comparison.png` for the old preview, adjusted preview and live view.

### Bundled relief and scheduling

The old fallback sampler clamped each tile to its outermost pixel centre. The final half pixel had zero slope, producing bright crosses in hillshade. The adaptive grid now samples both boundaries from the padded DEM and interpolates heights monotonically where the mesh resolves individual raster cells. A test passes a ramp through the real triangulator and checks for overshoot around a ridge. The matched Everest views in `terrain-comparison.jpg` show the old and new overhead and low-angle captures. The coarse DEM still limits detail. This change applies to bundled terrain. Other providers retain their existing pixel convention.

The shared-view backdrop previously advanced its tile queue at the idle cadence even on the first draw. With a terrain source present, use the flight cadence for at most 30 frames or until the selection is loaded. The orbital blog continues to defer terrain until Explore. Results below compare `terrain/` and `fast-results/` using the same extraction fixture. They describe the shared ground camera with rotation off, not a normal blog visit.

| Background viewport and tilt | Original readiness | Candidate readiness |
| --- | ---: | ---: |
| 1920 × 1080, 0° | 3,461 ms | 801 ms |
| 1920 × 1080, 76° | 9,465 ms | 1,331 ms |
| 3840 × 2160, 0° | 3,500 ms | 805 ms |
| 3840 × 2160, 76° | 9,455 ms | 1,531 ms |

The 4K grazing backdrop used a larger drawing buffer after the change (1398 × 786 vs 1115 × 627), and the timed frame rose from 9.7 to 11.2 ms. Cached mesh bytes changed between −4.1% and +6.3% across all eight views. Frames include transition work. Repeat samples after the same number of settled frames before drawing conclusions about steady-state speed.

### Fault recovery

Repeated corrupt regional WebP responses sometimes produced a flat sea-level tile while the coarse parent mesh was still missing. The renderer can now resample the level-3 page directly and reports its actual source level. The recovery check explicitly blocks external sources on each new page and verifies the displayed source changes from bundled level 3 to 4. The direct page can reach 5,131 m where the parent triangle yielded 3,877 m. The global tour now waits for active morphs to finish before measuring heights. Six alternating failure runs and three complete tours passed. The final tours measured 8,049 m at Everest, −1 to 0 m over the Pacific, −102 m in Death Valley and 3,240 m in Greenland.

The local integrated build is in `dist/research/3cf89b11/repair`. It includes uncommitted source changes and is for comparison only. The deployed site remains unchanged.

## Optional map labels

Earth and the standalone terrain viewer have empty label themes. Their browser builds set `HARP_FEATURE_LABELS` to false. Other MapView builds retain label placement, glyphs and overlays by default. The terrain profile skips POI and label preparation, and tiles allocate their text cache on demand. Use the normal build for any theme with labels.

Compared with `repair/`, integrated build `labels/c/` includes the orbit correction below as well. These are actual generated bytes and Node gzip sizes.

| Script | Previous | Current | Previous gzip | Current gzip |
| --- | ---: | ---: | ---: | ---: |
| Interactive map chunk | 636,667 | 525,463 | 172,246 | 143,397 |
| Separate background entry | 739,594 | 627,144 | 212,152 | 184,029 |
| Opening viewer entry | 63,377 | 63,377 | 22,209 | 22,209 |
| Shared code | 695,910 | 695,910 | 188,023 | 188,023 |

These scripts are loaded on different paths. Do not sum their savings per visit. The standalone background entry and the interactive map both included the placement code. The opening viewer still loads navigation on demand. A control build drew the seven glyphs of “MapView” from FiraGO, hid them, and restored them. See `labels/true.png` and `labels/false.png`. Terrain-only rendered Everest twice with labels disabled. Some text helpers remain in the bundle. Further trimming needs a new measurement.

## Comparing the Earth demo with Google Maps

Keep local comparison footage in `dist/research/`. Do not bundle recordings with the viewer. The experiment uses the normal Google Maps site in a fresh Chromium session with satellite imagery, Globe view enabled and labels off. It records composed browser frames including attribution. It does not need a Google Platform key. For the Earth pass, supply `MAPBOX_TOKEN` in the environment and point `EARTH_PREVIEW_URL` at the preview origin serving the build under `/harp/`. Use a new directory for each run.

```sh
node scripts/record-earth-motion.cjs --debug coast google
dir=dist/research/$(date +%s)
for scene in coast city peak park; do
  node scripts/record-earth-motion.cjs "$dir" "$scene" google &&
  node scripts/record-earth-motion.cjs "$dir" "$scene" earth &&
  uv run scripts/diff-earth-motion.py "$dir/$scene"
done
uv run scripts/diff-earth-motion.py "$dir/city" --by-input
```

In the interactive session, F8 shows or hides the local diagnostics. Close the window to exit. The strip reads input events, URL coordinates, resource completions and browser animation callback cadence. Maps updates its URL after a move. That readout lags the picture and its coordinates in a tilted view describe a different point than our target. No private renderer counters are exposed. The English UI and 1440 × 900 test viewport are assumptions. A consent screen, renamed control or lack of Globe support can stop a recording.

**Method.** The first Maps view supplies a north-up center and the rounded ground span. A 35° vertical field of view sets Earth's initial range. Our sky uses local noon with clouds off. Replay a 288 px upward Ctrl-drag, pan by 240 × 96 px, wheel in twice and reverse twice. Retain both native input streams and their timestamps. Reject different input sequences. Video time zero in the strip corresponds to the first mouse-down, 0.6 seconds into the movie.

**Output.** FFmpeg and OpenCV produce an 11.4 s comparison video. The first two heatmaps show absolute frame-to-frame luminance changes. The third shows absolute color differences. Controls and credits are excluded from measurements. The normal film uses elapsed time. The optional input-aligned film retimes Earth between corresponding delivered events. Use the normal film to investigate pauses. The alternate film helps isolate spatial errors.

`frames.json` rows contain milliseconds, RGB mean absolute error and the two frame-change magnitudes. `summary.json` contains timing skew, browser callback intervals, resource counts, brightness, edge strength and robust feature matches at five stops. Edge strength is the mean absolute clipped Laplacian of display luminance and can reward noise. The landmark statistic uses SIFT correspondences and a RANSAC homography to reject outliers. Reported offsets precede warping. Coverage measures the convex hull of those matches within the crop. A null result means too few reliable matches. Differences in seasons, geometry, source photography and tone mapping make absolute color error unsuitable as a single quality score.

### What we know about Google's renderer

The live Maps page successfully created 2D, WebGL and WebGL 2 contexts in this browser. That observation cannot identify which context draws each layer. [Google Maps Help](https://support.google.com/maps/answer/3096703?hl=en) documents hardware and browser requirements. [The Maps JavaScript API](https://developers.google.com/maps/documentation/javascript/vector-map) describes client-side WebGL vector tiles. [WebGL Overlay View](https://developers.google.com/maps/documentation/javascript/reference/webgl) shares the vector basemap context and its depth information. [Photorealistic 3D Tiles](https://developers.google.com/maps/documentation/tile/3d-tiles) provide high-resolution imagery draped over real-world meshes. [Google Earth's web port](https://web.dev/case-studies/earth-webassembly) describes C++ compiled to WebAssembly with threads. These are separate products. They do not establish the consumer Maps site's internal mesh format, scheduler, tile budgets, LOD thresholds, shader code or use of WebAssembly.

### Camera findings

The initial browser silently converted the shared oblique link to a flat map. The fixture switches on Globe view through the UI, waits for the 3D button and verifies that a tilt appears in the URL. For the same 288 px drag Google came to rest at 49.11° over Campus Point, 48.86° over Midtown and 46.89° over Rainier. Earth previously stopped at 28.8° everywhere. Separate 600 and 1080 px high Google windows gave 49.9° for 200 px and 30.02° for 216 px. The Earth example now uses 150° per viewport height for mouse orbit, leaving the shared control default and touch settings alone.

Under `competitors/`, v1 contains the original recordings, v2 replays against those recordings after changing sensitivity and v3 also fixes the pivot. The Rainier fixture's initial elevation was corrected from 2,300 to 4,350 m in v2. Compare v2 against v3 to isolate the pivot change. With a 48° tilt, the center had moved from 46.85° to 46.82303°. The shared orbit utility now picks the rendered terrain and falls back to the reference surface. The target stays at 46.85° and −121.76°. A regression test failed before the fix, then passed for center, off-center and missing terrain. A real right drag of 20% of viewport height gave 30° and less than one pixel of drift at both 600 and 900 px. Tests of wheel zoom, interruption and repeated reversals also passed.

| Scene after tilt | RGB error v1 | RGB error v2 | RGB error v3 | Remaining issue |
| --- | ---: | ---: | ---: | --- |
| Campus Point | 45.11 | 39.39 | 39.23 | Water is darker and less turquoise. Matched landmarks moved from 34.0 to 4.2 px median offset, with v3 inliers covering 19% of the crop. Pan and zoom still diverge. |
| Midtown Manhattan | 50.00 | 52.69 | 52.85 | The closer tilt exposes overly bright blue façades and missing surface detail. No reliable tilted feature match. |
| Mount Rainier | 79.33 | 80.97 | 53.21 | The peak stays centered. Haze and snow coverage differ. No reliable feature match. |

The v3 Manhattan drag took 1,749 ms in Earth versus 1,219 ms in Maps. Without recording, timings were 1,220 and 1,217 ms for Earth and 1,209 ms for Maps. Treat the 533 ms maximum input skew in the v3 video as capture interference. The 16.8 ms browser p95 callback intervals missed it entirely. Resource counts include UI, scripts and images across the whole page. They cannot be compared as terrain tile counts.

The fourth pass recorded both viewers again, requesting every second compositor frame to reduce capture overhead. Maximum input skew fell to 219.2 ms in Midtown, 96.8 ms on the coast and 13.8 ms on Rainier. Campus Point yielded 100 inliers and 4.1 px median displacement at the tilt stop. RGB errors at that stop were 52.68, 39.23 and 53.21 respectively. All 15 local player selections loaded and stepped by one frame in Chrome. Open `dist/research/3cf89b11/competitors/index.html` to compare all passes. The player is a local report, independent of the two reusable scripts. The Maps recordings include Google and imagery-provider attribution.

The integrated `labels/c/` build passed type checking, lint, all 169 unit tests, the terrain gesture sweep, the offline smoke test, the opening handoff, both NASA fixtures and the bundled terrain checks. The reduced MapView profile leaves the initial globe entry the same size. The separate background build also shrank. No website or production bundle was updated.

## Aerial perspective and coastal water

### Haze

Rainier's slopes had a strong blue cast even at local noon without clouds. The original sky gain of 8 applied equally to ground rays. Changing all downward rays to 2 increased contrast, but made the overhead image too warm. A fixed 4 left a noticeable veil on the Alps. The integrated shader interpolates using the ray angle at the end of the atmospheric segment and loss of green transmission. Grazing and sky rays retain the sky exposure. Thick downward paths approach 2. This is a photographic exposure approximation. The extinction coefficients, light integrations and phase functions stay the same. The same expression applies in the lookup generator and the exact path.

Eight fixed camera checks are in `air/`. Compare `result.jpg` for Rainier, the horizon and the Alps. For the tilted Rainier view the standard deviation of luminance increased from 38.4 to 50.6. Error against the Google capture went from 53.6 to 45.6. The overhead error rose from 44.3 to 45.0. Midtown improved from 53.0 to 49.6. The standalone coast deteriorated from 38.6 to 43.6. These are stills with separate tile loads, so small differences have limited significance. A tile boundary was also visible in the 700 km US capture. Investigate imagery continuity separately. Both NASA block errors stayed at 37.35 and 34.71. Four orbital Firefox background comparisons against the preceding build had zero pixel differences. All opening handoff checks passed.

### Water

A test setup discrepancy matters here. Original recordings v1–v4 used the unconfigured demo. The full-window website actually requests automatic reflection selection. The recorder now uses the example's embed helper so future changes to those defaults reach the test. V5 uses the new atmosphere and automatic reflections. V6 changes coastal water and keeps the same camera, atmosphere and v4 Google footage. The test machine selected the coastal shader. Avoid attributing the v4 to v5 coastal difference exclusively to the atmospheric change.

The water mask correctly covered both the lagoon and the sea. The previous capped photographic luminance left the ocean dark. Explored four variants on top of the compiled material in `water/`. A threshold on the absolute color differences amplified streaks. Normalizing the color difference produced harsh edges in kelp and aggressively brightened grazing views. The integrated choice uses a saturating response to the amount by which both green and blue exceed red. It attenuates at grazing angles and in shadow. It preserves the old response at night, in neutral foam and in brown water. This is a shallow-water appearance heuristic. It does not estimate bathymetry. No new textures, network sources or rendering passes.

| Campus Point RGB error | Before water adjustment | After |
| --- | ---: | ---: |
| Overhead | 50.64 | 22.78 |
| Tilt | 52.62 | 25.57 |
| Pan | 52.27 | 33.47 |
| Zoom in | 51.39 | 40.34 |
| Zoom out | 52.43 | 33.78 |

The independent still comparison used a fixed water mask and gave 56.3 to 23.1 mean RGB error inside that mask. Inspect `water/comparison.jpg` and `water/grazing.jpg` for Campus Point, Zürich, Waikiki, the lagoon and dusk. The reef still looks a little uniform. The player selects v6 for the coast and v5 for the two land scenes. All 24 selections played and advanced a frame in Chrome. Input skew reached 203 ms for the new coast recording.

The shoreline effect now fades between zoom 14 and 13.1 before releasing its atlas. A deterministic test advances past the loading fade, samples full, half and zero strength, then reverses without another upload. The 169 unit tests, type checking, lint and ocean repetition checks passed on the integrated build at `water/build/`.

The original water reflection harness could return a successful result while showing the opening flight. Start directly at the requested pose, then check the camera range before measuring. The desert case used a 430 m target under terrain measured at 1,336 m. The collision system correctly moved the camera, invalidating that fixture. The revised target uses the measured ground height.
The corrected Firefox WebGL 1 run settled on the coast, the dry control and the moonlit ocean with no failed shader programs. The p95 wall interval was 33–34 ms at 800 × 500. The moonlight is faint. See `water/firefox.jpg` and `water/ff3/`.

## Façades and sun orientation

See `city/pairs.jpg` for Midtown and Chicago, and `city/night.jpg` for nearby panes by day and night. Each left column is the water build. In the right column the sun contributes directly only on sun-facing surfaces, the daytime ambient and glass diffuse terms are smaller and the shader integrates a pixel's coverage across repeating windows. The two window axes fade independently with distance. No new geometry, texture or data source is required.

In a fixed tilt crop the original gave 49.4 RGB error. Adjusting illumination alone gave 45.1. Darker glass and independent pane axes gave 43.1. Integrating over the pixel gave 42.8. The compiled viewer in `city/build` uses the last variant. Motion replay against the same v4 Google recording follows.

| Midtown stop | v5 RGB error | v7 RGB error |
| --- | ---: | ---: |
| Overhead | 37.09 | 36.28 |
| Tilt | 49.06 | 42.60 |
| Pan | 50.59 | 44.84 |
| Zoom in | 50.68 | 45.64 |
| Zoom out | 50.93 | 45.16 |

Tilt luminance fell from 124.4 to 110.7 against 92.9. The overhead view now undershoots by 7.2 and its edge strength fell from 26.91 to 23.89. Zoomed edge strength rose from 20.30 to 33.53 against 43.39. Matching was unreliable at all five stops. The towers still have uniform color and many roofs are blurry. Revisit imagery refinement before further exposure adjustments.

Input skew peaked at 287 ms. Callback p95 stayed at 16.8 ms but intervals above 33 ms increased from two to six in this recording. The captures also differ in resource completions (75 and 102). Repeat with a warm cache before drawing performance conclusions. The night fixture now opens at the intended pose and verifies range. Firefox WebGL 1 passed with 9,630 bright pixels and 3,580 transitions. The 169 tests, lint and type checks passed.

## Measuring replay cost without recording overhead

Run `node scripts/record-earth-motion.cjs "$dir" city earth --profile` against either build. Provide the same Google reference in `$dir/city/google` for scale. This path reuses the recorded movement script, omits the overlay and compositor capture, runs once to warm up, then repeats three times on the same page. The profile lives beside the Earth footage in `earth/profile.json`. The engine profiler samples every sixth frame and holds up to 60 samples. Browser callback intervals cover the entire move. Hardware timers are optional.

| Midtown | Resource completions | Callback intervals over 33 ms | CPU frame p95 (ms) | GPU frame median (ms) |
| --- | --- | --- | --- | --- |
| Water build, three repeats | 49 / 30 / 39 | 36 / 27 / 31 | 33.5 / 25.2 / 30.4 | 0.56 / 0.57 / 0.60 |
| Façade build, three repeats | 59 / 44 / 37 | 35 / 35 / 28 | 39.7 / 35.2 / 26.5 | 0.56 / 0.64 / 0.58 |

Results are in `city/profile-old` and `city/profile-new`. Both first runs completed 70 resources with only six and four slow callbacks. Repeating the path does not eliminate resource churn. In a separate CPU sample (`city/trace.json`), an 11 s repeat completed 15 Mapbox and 11 Mapterhorn resources. About 2.03 s of the main thread were spent updating building foundations, including 1.80 s querying elevation. Terrain continuity accounted for another 1.05 s.

## Removing tree rows caused by the instance budget

The same hash that ranked which trees survived thinning was also used for their east-west placement. A dense patch therefore kept crowns at almost identical offsets in successive raster cells. Species and height also predicted the north-south offset. Use independent deterministic jitter within each measured cell. The instance limits, texture budget and height source stay the same.

In `forest/distribution.cjs`, measure the magnitude of the mean unit vector formed by the fractional coordinate in each source cell. One indicates that all retained instances sit at the same offset, zero indicates no first harmonic. Three dense patches at two budgets had east-west values 0.949–1.000 before and 0.007–0.072 after. North-south fell from 0.373–0.407 to 0.019–0.071. The regression test fails on the original worker and passes on the new one.

In `forest/comparison.jpg` and `forest/comparison2.jpg`, compare Central Park obliquely and overhead, Olympic National Park and the Goleta coast. Each completed nine patches with zero reported failures. At normal scale the improvement is subtle. Crown edges still alias, the underlying aerial image contains shadows, and a 10 m raster cannot resolve every rooftop or shoreline. Keep canopy opt-in with `canopy=1`.

## Avoiding repeated foundation samples

Rejected a test that compared the bounds of whole building batches to changed terrain records. Only 185,243 out of 20,270,826 potential checks were avoided when handling buffered footprints conservatively. Even ignoring the buffer protection only avoided 7%. The experiment is archived in `foundations/`.

The next experiment tracks a 4 × 4 mask of changed subregions on each existing watched tile. For one contiguous revision, reuse packed heights for footprints in unaffected cells. Recompute on missed revisions, survey changes, buffered footprints and ambiguous boundaries. The conservative bounding sphere still accounts for reused heights. The cache has no new per-building buffers.

The first trial in `blocks/` appeared fast, but a browser check that resampled every reuse found 10,334 disagreements over the 0.077 m quantization tolerance, reaching 9.12 m. Leaving the draw set while remaining in the cache can switch a visible coarse sample to a finer cached fallback. Invalidate the departing record too. With that change, all 8,227,689 reuses in the next instrumented run were within tolerance.

The independently built `exit/build` repeated the check with zero discrepancies across 8,154,271 reuses out of 20,684,910 potential queries (39.4%). This count includes loading, camera reset and two traversals. See `exit/validation.log`. The extra verification queries were disabled for performance timing. In `exit/city/earth/profile.json` the repeat runs had 37 / 22 / 23 callback intervals over 33 ms, 31 / 18 / 15 resource completions and 42.4 / 33.0 / 29.4 ms sampled CPU p95. The worst tail remains a problem.

A second CPU sampling trace (`exit/trace.json`, with source locations in `exit/top.txt`) attributed 1.22 s of the 11.07 s repeat to foundations, down from 2.03 s. That includes 1.02 s querying elevation, down from 1.80 s. The new trace had 15 Mapbox and 14 Mapterhorn resource completions, close to the earlier 15 and 11. This is a measured reduction in sampled CPU time for that path. It does not establish a 40% overall frame-rate improvement. Terrain continuity still consumed 1.11 s. Check seam updates and boundary normal recomputation next.

The v8 recording used the integrated build. At the overhead and tilt stops, the measurement crops matched v7 exactly. After pan, zoom and return, mean per-channel differences from v7 were 3.33, 6.27 and 3.38, with small pose differences. See `competitors/city-change.jpg` for v7, v8 and amplified differences. Against Google the zoom error rose slightly from 45.64 to 45.88. The recording had eight slow callbacks compared with six previously, so lower CPU time has yet to consistently translate into better recorded motion. Input skew was 166.5 ms.

## Selective terrain seam repair

The previous renderer repaired all four borders when a single edge vertex moved. The new boundary plan records which of eight perimeter segments can affect each vertex. It still includes every incident triangle at those vertices. Untouched normals keep their previous stitched values. Skirt vertices move only on affected segments.

- `seams/bench.cjs` replays seven neighbor configurations for 44 frames each on 65 × 65 and 129 × 129 grids, including adding, refining, dropping and restoring the east neighbor. Both full-buffer hashes match the previous implementation for all frames, including skirts. Timings omit the first frame of each change. In four alternating measurements, mean update times on the larger grid fell from 0.37–0.42 ms to 0.14–0.15 ms. The cached masks add 7,576 bytes on a regular 129 × 129 mesh, with no additional GPU buffers.
- A repeated 11-second Midtown profile attributed 451 ms to continuity, down from 1,105 ms. The Mapterhorn resource count also fell from 14 to 1. The isolated test is the more controlled comparison.
- Local player v9 uses the new Mount Rainier recording. The v5 and v9 captures both completed 146 resources with no browser callback intervals over 33 ms. Input skew peaked at 12.3 ms on v9. RGB errors against Google differed by 0.02 or less at every stop. See `competitors/peak-change.jpg`. The overhead and tilt crops match exactly.
- The live retreat and reversal test passed at 960 × 640, 3840 × 2160 and 1920 × 1080 at device ratio 2. The last two draw at 3840 × 2160. Reviewing the screenshots exposed a separate elevation artifact in Garibaldi, also present on the preceding build.

## Garibaldi Lake stripes

The live sweep showed a diagonal grid across the hillside. Reproduced independently in `seams/before-960x640x1-Garibaldi.jpg` and at a stationary view of 49.95, −123.04, altitude 1650 m, range 2743 m, tilt 32°, heading 330°. The drawn tiles reported provider 1. The unmodified Terrain-RGB source for 15/5184/11120 has repeated rows and columns with a pitch of about 6.5 pixels. Over 80% of neighboring heights in each direction match exactly. See `stripe/slopes.jpg` for raw slopes at zooms 12–15.

The adaptive globe decoder checks 256 × 256 Terrain-RGB pages from z12 for a strong common frequency in row and column slopes. Clipping the influence of extreme slopes limits false positives on isolated cliffs. A separable box average covers the detected period with fractional endpoints. It runs in the terrain worker before adaptive triangulation, leaving the fetch path and page budget unchanged. Survey, Terrarium, bundled and parent mesh inputs bypass it.

- `stripe/comparison.jpg` and the local viewer's Garibaldi slider compare the same settled camera. Across the nine inspected meshes, index count divided by three fell from 128,820 to 41,674. The strongest periodic component of mean row slope above 1/16 cycles per pixel fell from 0.669 to 0.028 at z15, normalized to the sum of absolute slopes.
- In `stripe/measure.txt`, the ten extra z15 controls at Campus Point, Rainier, Yosemite, Grand Canyon, Rio, Cape Town, the Andes, Norway, the Alps and the Himalayas were unchanged. The z12 parent stayed unchanged. The z15 sample's 95th percentile absolute height change was 3.42 m and the maximum was 9.58 m. The largest observed change was 13.92 m on z13. These are differences from repeated source heights. No independent elevation survey establishes absolute accuracy. Repeated man-made structures are a possible false positive.
- The independent build `relief/build` passed the three live display configurations at Garibaldi and Campus Point. The largest observed single-frame displacement fraction was 3.02% or less. The controlled ridge test also passed. See `relief/retreat.log` and `relief/live.jpg`. All 170 tests, type checking and lint passed. The local viewer served both full-resolution images and the slider worked with keyboard input on a 390-pixel Chrome viewport.

## Cloud cover during the orbital descent

On the automatic historic weather setting, the volumetric renderer applied a second contrast curve to the weather map and then reduced density to 65% at high altitude. Thin cloud bands disappeared during the move from the shell to the volume. The shared Earth shader now eases out the extra contrast and estimates the optical depth required from the low deck after accounting for upper layers. The thickness and structure factors are approximations. No extra samples or network requests. Forecast and explicit cloud types retain their old attenuation.

Under `cloud/`, compare `final.jpg` from left to right (shell, previous volume, revised volume). The six fixed cameras in `poses.cjs` force each representation separately using the same weather time and fallback imagery. In `results.txt` the 40 × 24 block luminance error between representations fell from 6.15 to 2.70 over the US, 16.55 to 6.53 over the South Pacific, 6.73 to 2.94 near Hawaii and 2.04 to 1.62 at dusk. Outside the normal transition range the high control improved from 9.93 to 3.56 and the low control worsened slightly from 0.97 to 1.00. The storm's high-frequency residual fell from 7.23 to 4.63. The softer bands retain more cloud between bright cores.

The GPU descent regression in `check-earth-clouds.cjs` now compares 16,384 equal-area columns at 1,900 km to shell opacity at nadir. Chromium correlation rose from 0.753 to 0.937 and mean opacity bias went from −8.60 to −0.84 percentage points. Simpler corrections failed the existing near-to-far coverage constraint. The full-disc NASA EPIC block errors remained 37.35 and 34.71. These tests check continuity, not weather accuracy for the dates of the photographs.

In the local gallery's South Pacific video, 144 matching poses descend from 2,969 to 631 km with fixed weather, 10° of yaw and increasing tilt. The same altitude sequence was checked for exact equality. The frame-average luma range narrowed from 15.63 to 5.19 levels. The maximum single-step change in that average fell from 0.357 to 0.214. Mean absolute pixel change increased from 4.10 to 4.49 as more moving cloud remained visible, so this does not establish reduced shimmer. See `cloud/movie.cjs`, `motion.jpg`, `path.py` and `motion.txt`. Playback is fixed at 24 fps. All 170 tests, type checking and lint passed.

The cloud suite passed in Chromium WebGL 2, Firefox WebGL 1 and Chromium WebGL 1 with depth textures disabled. The two Chromium fallback checks used SwiftShader. The separate motion recording used Vulkan on the desktop GPU.

## Remaining camera displacement

In v6 at Campus Point the matched median landmark offset goes from 1 px overhead to 4.1 after tilt, 20 after pan, 31.5 after zoom and 19.6 on return. Two wheel ticks reduce Google's reported altitude to 603/920 and our target distance to 923/1405. Midtown gives 1117/1701 and 1703/2591. The ratios agree to within 0.2 percentage points at these two nearly flat targets. The Google URL updates late and its oblique latitude and altitude describe a different point than our center target and slant distance. Do not subtract those poses directly. The change in longitude for the pan at fixed heading is more informative. The 240 px horizontal component moved Google by 0.0028361°, 0.0046873° and 0.0456841° at coast, city and peak respectively. Earth moved 0.00264°, 0.00433° and 0.04262°. Investigate the release velocity and additional motion after release before changing the wheel multiplier.

## Frame-independent pan inertia

With the same 240 × 96 px drag, optical flow on the central patch of Campus Point settled at 289.6 px horizontally for Google and 266.4 px for Earth after 900 ms. In the last 100 ms of the drag the two had almost identical displacement (209.7 and 210.6 px). This points to inertia following the drag. The corresponding patch on Manhattan does not support a single reliable transform because of parallax.

MapControls previously averaged input offsets with zeroes from render callbacks, then used that average as a per-frame step. It also requested more renders while the pointer was held. The new implementation uses signed translation or angular velocity, smoothed over 100 ms of pointer input. Only a release starts the animation. The integral of cubic velocity decay gives each frame's motion, including when a single frame spans the entire animation. New gestures stop the previous one. The non-inertial background stays non-inertial.

In `pan/sample.cjs` a 1,200 ms drag over the Pacific at 48° tilt was repeated with four different input rates using the same 1,440 × 900 viewport. Values below are horizontal displacement of the original geographic target in CSS pixels after settling. The renderer update rate was uncontrolled in this browser test. The bundled unit test independently varies input time and render cadence on flat and globe cameras.

| Input events per second | Old | Revised |
| --- | ---: | ---: |
| 20 | 300.4 | 291.3 |
| 40 | 270.7 | 291.5 |
| 80 | 263.9 | 292.1 |
| 120 | 254.6 | 292.3 |

The gallery retains v10, which overshot the reference on the coast (301.8 px). The integrated v11 discounts velocity when the pointer stops before release (279.2 px in this recording). The automated mouse-up arrived 25 ms after the last movement. At 100 ms of holding still, there is no glide. In v11 the coastal landmark median decreased from 20 to 10.9 px after panning and from 31.5 to 15.8 px after zooming. Rainier went from 14.5 to 9.4 px after panning. Manhattan still lacks reliable cross-renderer landmark matches. The recordings use earlier versions of the renderer for the old controls. Use the paired Pacific runs for the isolated effect.

The 390 × 844, DPR 2 Chromium touch replay in `pan/touch.cjs` covered a flick, touch cancellation, release after holding still and interruption by a second touch. All three stop cases held position between the early and late samples. These were emulated gestures. The comparison page played the three locations in their previous, v10, v11 and input-aligned v11 versions. See `pan/compare.jpg` for the settled views. The revised independent build, 170 unit tests, type check and lint passed.

The live terrain gesture suite passed in Chromium and Firefox WebGL 1, including reversals and interrupted zoom. Both recorded zero maximum center-ray miss in the off-center reversal check.

## Night lights while terrain streams

In the 97-frame Los Angeles Harbor pullback the night street grid ended in a hard diagonal at roughly zoom 11. Replacing only the sea-level fallback with red painted exactly the blurred region. After 4.2 s at rest that region was fully covered by streamed terrain. See `night/test.jpg` and the local gallery's night video. These tests use the opt-in `nightDetail=city` preset.

The fallback shader now reuses the resident regional light textures, including road contrast and the optional VIIRS detail window. The shared shader is in `harp-earth/src/night-emission.js`. The sky borrows the road texture until it is replaced or disabled. No second download, texture allocation or render pass. Limited devices keep the original fallback. Chromium and Firefox WebGL 1 linked the fallback with 7 fragment samplers under advertised 8/9 limits and 9 under 12/16/32 limits in the test scene.

For a controlled check, disable color and depth writes on the terrain meshes after the tiles settle. Compare fallback and complete render at the identical 56.125 km range, 44.5° tilt and 35° heading. The first trial shared the atlases but projected roads at sea level. Phoenix streets visibly shifted. On the final build the missing road surface uses the elevation of the map target (331 m in Phoenix and 180 m in Chicago). This approximation assumes a locally level city and is weakest on steep slopes. It only affects the temporary road lookup. The remaining exposure difference reflects differences in base imagery.

| Mean absolute luma error | Original | Shared textures | With target elevation |
| --- | ---: | ---: | ---: |
| LA Harbor | 16.70 | 6.88 | 6.88 |
| Phoenix | 11.01 | 10.24 | 5.42 |
| Chicago | 10.16 | 8.62 | 6.03 |

See `night/compare.cjs`, `pairs.py`, `raised-pairs.txt` and `raised.jpg` (original fallback, adjusted fallback, complete terrain). High-pass correlation against complete terrain in Phoenix improved from −0.166 with sea-level roads to 0.779. In Chicago it improved from 0.127 to 0.868. The LA pilot's geographic coverage and requests are unchanged. The improvements outside LA use existing bundled light pages and the street atlas.

The standalone renderer from `night/raised` uses input hash `76ce14cb44f783349e2ac266a7c3c6dcb91ed9d7a976efdb6c47322832a5891d`. The 97-frame run reached orbit and disabled the local lights. The final gallery comparison is under `competitors/night.mp4`. The scene scripts under `night/` use `EARTH_PREVIEW_URL`, read the Mapbox credential from the process environment, and take the output folder as the first argument. Serve each build at `/harp/` and run them from the repository root. The experiment directories 18298, 18299 and 18300 correspond to `pan/build2`, `night/build` and `night/raised`.

The Manhattan ground test now skips the opening animation, waits for actual tile readiness and verifies its native render width. The previous test read the upscaled 475 px SwiftShader rendering as a 1280 px image. Ground luminance deviation was 3.995 before and after the shader change and failed the native-resolution threshold of 5 on both. At 1280 px it measured 5.1 in Chromium Vulkan and 5.2 in Firefox WebGL 1, with 0.00% saturated pixels on both. The runtime software limit remains unchanged and its softer ground remains a constraint. The 17-angle highlight check measured a maximum spread of two channel levels. The full suite of 170 unit tests, type check and lint passed.

## Regional satellite transitions

The integrated build in `day/build` fixes a missed update. If a sharper image became resident during another fade, the renderer could finish the fade and then skip the frame that should have started its replacement. Keep the transition active until the destination matches demand. The staged Firefox cache check failed on `night/raised` and passed on this build. The final unit run passed 170 tests, type checking and lint.

At 1440 × 900, fly from Manhattan to Campus Point at dusk and then to 37° N, 105° W at 700 km range and 32° tilt. In `day/monitor.log` only 84% of sampled screen locations reached the requested zoom, even seven seconds after settling. In `day/fixed.log` all three samples reached 100%. Both had empty queues, no pending requests and no failures. The respective runs requested 129 and 127 pages. This does not imply the 4K budget can deliver every requested level.

The separate color boundary exists in the original satellite imagery. In `day/levels.log`, the Colorado sample changed from RGB (165,129,73) at z7 to (131,114,60) at z8. Utah and Australia changed too. Extending a neighboring image into the tile produced streaks. The overlapping parent approach in `day/color4.patch` reduced the Colorado join's contrast relative to nearby terrain from 1.49 to 1.03 at 700 km. Run `day/seam.py` against `day/checks/usa.png` and `day/color4-shots/usa.png` with the comparison Python environment. This diagnostic compares blurred rows 15 pixels apart near the known join and only applies to this camera.

Keep that patch experimental. The eleven-stop sweep from 850 to 300 km in `day/sweep4` showed the correction dropping at 400 km and returning at 350 km. The 4K comparison in `day/comp3.jpg` also rejects a bonus for z8 coverage. US target coverage rose from 40% to 52%, but mean missing levels in the Alps increased from 0.55 to 0.59 and Australia retained a band. Next test continuous color weighting across both base and detail pages while measuring changes along a moving path. Avoid changing the global allocator based on one imagery provider.

## Cold graphics startup and orbit-only cloud work

The site uses the shared example in an iframe with `backdrop=1`. The older `earth-background.html` is a different entry point. Capture the first draw and the switch to Explore on the shared example before generalizing background measurements.

In `start/cold.log`, six fresh Chromium processes on the desktop NVIDIA Vulkan backend spent 260–433 ms inside the first 224 × 224 canvas putImageData call. The sphere computation itself completed around 10–13 ms into navigation. The three runs with willReadFrequently still spent 262–282 ms uploading. No change to the 2D context. Instead, preload the required orbit scripts from the generated head and keep their execution after the initial paint. Their names come from the same entry file list used to launch the renderer.

The mobile-sized tests in `start/network.cjs` use fresh Chromium processes, local compressed assets, a 390 × 844 viewport at DPR 3, 80 ms simulated latency, 500,000 bytes/s downstream and 250,000 upstream. Times are milliseconds since **iframe** navigation. The initial sphere is inline and the live reveal is the removal of that sphere by the renderer. The page hosting the iframe already exists. These figures exclude loading Gatsby and are not device benchmarks.

| Variant | First paint | Live reveal |
| --- | --- | --- |
| Original | 272, 216 | 827, 762 |
| Preload entry scripts | 208, 216 | 558, 557 |
| Also preload cloud and night textures | 216, 224 | 922, 922 |
| Rebuilt script-only preload | 352, 220, 232 | 557, 557, 561 |
| Rebuilt plus deferred noise | 308, 200, 212 | 556, 557, 560 |

The extra images competed with the scripts. Do not include them in the initial preload. The three logs are `network.log`, `actual.log` and `deferred.log`. Run the scratch Express server with `node "$OUT/start/serve.cjs"`, then `node "$OUT/start/network.cjs" base scripts cloud cloud scripts base`. For a new build serve compressed files under /harp and set PORT when running the latter script with argument harp.

The orbit shader at 2,600 km altitude and above uses historical coverage alone for the default weather. It can draw before the 3D noise volume exists. Defer noise preparation until the blog enters Explore. All other entries still start noise immediately. The volume path and custom presets still require valid noise. On Firefox WebGL 1 this avoided a 495 KiB WebP atlas. Chromium WebGL 2 avoided a worker and a 64³ RGBA volume. Each browser started one noise resource on takeover and reached noiseReady. Settled 390 × 844 DPR 1 captures, fixed date, no rotation, had mean absolute errors of 0.00045 and 0.00011 display levels on Firefox and Chromium. See `start/cloud.cjs` and `cloud.log` (18307 before, 18308 after). Motion and wind continue during capture.

The integrated `start/defer` build passed the site's asset verifier, 170 tests, lint, type checking and the opening handoff browser test. That test checks the orbit preload list against the executed entries, one request per entry, and deferred initialization across Explore. Its color errors were 3.10, 3.98 and 3.30. No change was made to the consumer.

At 1440 × 900 the settled camera altitude was 4,260 km. Both browsers retained clouds without the noise volume and initialized that volume exactly once on Explore. The corresponding mean absolute errors were 0.00109 and 0.00036 levels (see `start/wide.jpg`). Both sampler sweeps completed 20 linked-program checks apiece. The legacy pause test first targeted a closed port. With EARTH_BACKGROUND_URL pointing at this preview, both browsers survived the simulated 35 s pause. The Firefox sky test measured a 16 px solar disk versus 15.10 predicted and confirmed Earth occlusion. The arrival sky in the comparison still shows oversized, fuzzy stars. Review star angular size and motion across aspect ratios separately.

## Star projection and WebGPU

The original star atlas had a fixed angular blur. Enlarging a patch of sky enlarged its stars. The replacement stores a subcell position, tint and brightness near each catalogue star. It reconstructs an approximately Gaussian spot using the angle subtended by each screen pixel. Atmosphere, exposure, lunar occultation and terrain depth still apply. The catalogue fades up over 450 ms. Before it arrives the main sky has no synthetic constellations. A failed download or the legacy lightweight sky uses the procedural fallback. The old WebP remains in the asset tree for older bundles.

The WebGPU compute shader and WebGL-only JavaScript builder share the same 32,448 byte catalogue. The final texture uses 2 MiB at 1024 × 512, RGBA8 with nearest filtering and no mip chain. The previous WebGPU texture used 4 MiB before mipmaps. This is WebGPU preparation followed by WebGL drawing. No extra draw pass or texture unit is required.

Under `dist/research/3cf89b11/stars`, run `node "$OUT/stars/measure.cjs" 18310 stellar2-shots` from the repo root with OUT pointing to the research directory. The fixture isolates the actual sky material from the viewer in a render target, fixes sidereal orientation and points away from Earth with a 40° vertical field of view. Use the Python environment under competitors to run `stats.py`, `compare.py` and `motion.py` from stars with arguments `original stellar2-shots`. The first candidate `stellar1-shots` lacked the brightness adjustment and arrival fade. The second candidate is integrated. In the ordinary and polar views, the two browser paths differed by at most four channel levels after settling.

| Sky patch | Original median diameter | Revised median diameter |
| --- | ---: | ---: |
| 960 × 540 | 5.9 px | 3.0 px |
| 390 × 844 | 8.6 px | 3.2 px |
| 1920 × 1080 | 11.7 px | 3.4 px |
| Near celestial pole, 960 × 540 | 5.5 px | 3.0 px |

Diameter means a circle of equivalent area above grayscale 15. The motion fixture advances 0.25 center pixels per frame for 17 frames. Measure squared display luminance within a six-pixel aperture following the projected rotation. The median ratio of temporal standard deviation to mean fell from 2.77% to 0.67% on the WebGPU path. The 90th percentile fell from 4.51% to 1.01%. The samples are independently selected isolated stars (90 versus 82) and exclude crowded groups. The broader fixed-box statistic in stats.py is sensitive to neighbors entering and leaving the box. The local gallery at /#stars shows a separate pair of integrated blog captures and a slowed version of the test sequence.

Limits and next steps:

- A cell can encode one star. At 62 of 4,056 catalogue centers the selected position differs by over 0.03 cells, including two of the 349 stars with encoded brightness above 60. This approximation merges some close pairs. Preserve the binary catalogue if higher angular resolution is needed.
- In `check.cjs` simulated device failure switched to the JS builder without downloading twice. Blocking the binary selected procedural stars. Under `timing.cjs` the first nonzero star frame arrived at 978 ms on cold WebGPU, 616–617 ms on three subsequent loads, and 579–584 ms in four simulated device failures. These measure arrival, including the intentional 500 ms wait. Evaluate CPU and frame cost before selecting a different background default.
- Chromium Vulkan and Firefox WebGL 1 both completed mobile-sized and wide backdrop transitions into Explore. Solar diameter and occlusion, all three opening handoffs, 40 sampler checks, 171 unit tests, TypeScript, lint and consumer asset verification passed. The local build is `stars/stellar2` with input hash `0d37e2fd020e84af62550f1b632e3e00e61a43c5327ac728f2a64867d0b05968`.

## Frame cost during the opening flight

Evidence under `dist/research/3cf89b11/device`. Chromium on desktop NVIDIA Vulkan at 390 × 844 and DPR 3, fresh processes, local server. CPU slowdown leaves GPU speed alone. These measurements cannot predict phone thermals or network latency.

### Blog background

- In 12 launches (`profile.cjs`, `cold.jsonl`, three per configuration), the median interval from receiving the star catalogue to observing the atlas attached fell from 48 to 13.8 ms at normal speed and 53.2 to 10.8 ms at 4× slowdown using JS. No callback gap exceeded 25 ms in the following 1.15 s. The background now skips requesting another GPU device for these 32 KiB. The full viewer keeps WebGPU with JS fallback. The comparable viewer pause persisted with both builders.
- A stale GPU timing sample used to count as many slow draws. In `pulse.cjs` the injected 35 ms reading on sample 14 reduced the 1440 × 900 background buffer from 1326 × 829 to 1200 × 750 at frame 93. Requiring three distinct over-budget GPU results preserved the original size through this spike. Sustained overload starting at sample 19 still reduced resolution on sample 21. CPU pressure can still trigger a reduction independently. See `pulse1.log`, `pulse2.log` and `pulse.jpg`.

### Global panorama

The 4K surface upload tied up the main thread for 60–63 ms in throttled traces. Staging on a main-thread canvas still cost about 35 ms. Moving decode and vertical flip to a worker helped, but terminating it invalidated the transferred bitmap on a second upload in Chromium. Keep a page-owned canvas copy before termination. A failed or blocked worker falls back to normal decoding.

Run `python camera.py` in the evidence directory for the 12 alternating viewer launches in `camera.jsonl`. Medians of three per configuration on adaptive1 and transfer2, in ms. The upload interval runs from asset response end to return from WebGL submission. GPU completion can occur later.

| CPU | Frame gap containing upload | Response to submission | Worst gap through 110 ms after submission |
| --- | --- | --- | --- |
| Native | 23.6 → 16.4 | 111.5 → 124.3 | 29.4 → 23.7 |
| 4× slowdown | 84.9 → 24.0 | 364.7 → 298.0 | 94.3 → 66.4 |

At 1440 × 900 the Chrome GPU process peaked at 197 → 257 MiB and settled at 188 → 220 MiB in two samples per build (`vram.log`). Limit staging to the standalone opening, built-in 4096 surface, reported memory ≥8 GiB and no Save-Data. Slow connections may pay extra for the worker request. Ground shader linking and terrain boundary work still cause separate pauses around 40 and 30 ms under slowdown.

Final local build `device/transfer3` input `d2212f6b17011ece6eba56b536957db6f3ff7fbb9182569d3e29c72dcec47fc7`. Normal and blocked worker texture readbacks matched byte for byte on Chromium Vulkan, SwiftShader and Firefox WebGL 1 (fallback). The date-line check previously compared moving cameras during the opening. Cancel the flight and assert longitude before both samples. In both browsers on adaptive1 and transfer3 the maximum channel error was one over 10,080 pixels. Wide blog launches in both browsers skipped the staging worker and loaded cloud noise only on entering Explore. Paused startup, base surface, opening color, 172 tests, lint, typecheck and the site's asset verifier passed.

## Separating camera offset from appearance

`diff-earth-motion.py` now reports `landmarks.local_rgb_mae` at each stop. The pair is mean absolute RGB error before and after a planar warp from the existing SIFT/RANSAC fit. Both scores use the same Google pixels inside the matched convex hull with valid interpolation support. Coverage is that fraction of the measurement area. The footage itself stays unwarped. Resampling can blur features and a planar fit can absorb geometric errors. Treat this as a diagnostic, especially on steep terrain.

Reprocessed all three v11 pairs in `alignment/`. A synthetic 20 px translation with +15 on every channel recovered 20.0 px and 15.0 residual. A featureless frame gave no match. See `check.py` and `pairs.py` in that directory.

| Campus Point | Median offset | Area | Raw → aligned error / 255 |
| --- | ---: | ---: | ---: |
| Overhead | 0.9 px | 21% | 28.10 → 26.99 |
| Tilt | 4.1 px | 19% | 34.27 → 27.59 |
| Pan | 10.9 px | 37% | 39.85 → 29.47 |
| Zoom | 15.8 px | 41% | 39.32 → 30.83 |
| Return | 11.1 px | 35% | 40.71 → 29.22 |

The lagoon is darker and vegetation browner even after alignment. Compare photographs and acquisition dates before changing global exposure. Rainier only registered on pan and return (16 and 18 matches), with error around 39 after alignment. Midtown had no reliable fit at any stop. Its moving comparison still works, but assessing building parallax will need independent ground control points.

## Terrain work during the opening and rapid zoom reversal

Local fixtures in `seams/`. A second throttled Chromium CPU trace in `device/auto-4-18315-view-trace.json` showed both boundary plan construction and restoration of tile attributes inside a 21.6 ms task. Shader activation was a separate 47.5 ms task. Both the opening and wheel reversals frequently use regular 65 × 65 and 33 × 33 meshes.

- Keep one boundary plan for each power-of-two cell count per side up to 64. Check every surface index and perimeter vertex before reuse. An alternate diagonal, vertex order or adaptive cut must still give the same masks as an uncached calculation. The plan holds no tile objects, positions or normals. `exact.cjs` checked 24 layouts and found 81,773 bytes of typed arrays for seven populated regular grid slots with 16-bit indices, excluding JS objects and perimeter arrays.
- Gather mask bytes directly for irregular meshes. Restore saved vertices with three scalar copies to avoid constructing hundreds of temporary array views on each tile eviction. `restore.cjs` checks original bytes for 768 scattered vertices in Float32 and Int16 buffers.
- Run `python compare.py pairs.jsonl second.jsonl` for three launches of each version. `zoom.cjs` times calls at the actual seam repair site in the served bundle. NVIDIA Vulkan, desktop Chromium, 1280 × 800, CPU slowdown 4×. Six wheel events in each direction repeated twice after the opening. These are accumulated CPU durations over each phase, not individual frame savings.

| Median plan construction time | Original | Regular grid reuse | Reuse and direct gathers |
| --- | ---: | ---: | ---: |
| Opening | 36.2 ms | 21.5 ms | 21.8 ms |
| Zoom reversals | 44.9 ms | 41.6 ms | 31.7 ms |

The final version reused 95 of 108 plans in the median opening and 115 of 229 on reversal. Live Garibaldi and Campus Point sweep in `grid2-retreat.log` passed at 960 × 640, 3840 × 2160 and 1920 × 1080 DPR 2. The largest single-frame step was 3.02% of the measured displacement range or less. Garibaldi exercised reversals on all displays. Campus Point had no retreat at the smallest size and reversed only on native 4K. Inspected `review2.jpg` and `review4k.jpg`. Build `device/grid2` input `216df72bcea664ebe3ba9d4d035b30d6e988fb407949646e5e293563949ba9bf`.

One instrumented grid2 run had a 2,020 ms render gap early in the first zoom. The measured plan calls in that interval totaled 0.2 ms. Cause unresolved. `repeat.cjs` then ran six new browser processes in alternating order with no bundle instrumentation, recording browser callbacks and long tasks from wheel onset until 350 ms after the last wheel event. All received 24 wheel events. No two-second gap recurred. Median 95th percentile callback spacing was 20.5 → 18.0 ms. Median total excess over 25 ms was 46 → 45 ms. Both versions produced one 51 ms long task across three zoom sequences. This supports a reduction in CPU work, with no clear reduction in the worst pauses. See `repeat.py repeat.jsonl`. `verified.log` includes four byte-exact grid hashes (two per implementation), restore timings, 172 passing tests and consumer verification. Typecheck, lint and diff checks also passed.

## First terrain program

A 47.5 ms render task in the throttled trace included program setup. Instrumenting individual WebGL calls in `link/cold.cjs` put the blocking active-uniform query at 6.4–7.1 ms over three fresh launches. The rest of that task also included JavaScript and tile preparation. Avoid attributing the entire gap to the driver.

The first candidate (`device/prime1`) compiled a terrain material while its base tiles were still loading. It linked twice on all six instrumented launches. Comparing Three.js program cache keys in `link/key.jsonl` revealed that the empty mesh used to prepare the program lacked a directional light supplied by the example theme. The Earth shaders already provide their own light including the survey materials. The second candidate (`device/prime2`) supplies a minimal inline theme. Keep the lighted theme file available for the terrain-only demo and existing site importers.

The warmup only runs after receiving the global water mask during an orbital handoff, with at least 5 ms reported idle time and no terrain material yet allocated. It uses the real first material and sampler budget. Idle time estimates can be wrong and compilation is synchronous in this Three.js version. Direct ground links, the passive blog background and browsers without idle callbacks keep their usual paths.

Under `link/`, `compare.cjs` and `compare.py ab2.jsonl` record three fresh browsers per build and CPU setting. Portrait Chromium Vulkan 390 × 844, DPR 3, live imagery. One terrain link in all 12 runs. Median gaps between browser callbacks in ms.

| CPU | Gap containing first terrain draw | Worst gap from 20 ms before Earth ready to 150 ms after draw | Earth ready to draw |
| --- | ---: | ---: | ---: |
| Native | 16.7 → 16.7 | 16.8 → 19.0 | 151.5 → 144.6 |
| 4× slowdown | 36.5 → 28.8 | 36.6 → 28.9 | 187.5 → 203.7 |

These measurements show a tradeoff with live tile timing and a small increase in the native worst gap. The initial WebGL globe is already visible before this measurement window. The regression in `check-earth-base-surface.cjs` supplies an idle interval and checks the actual shared program object. It caught the extra link on prime1. Retested Helsinki and Luxembourg in Chromium Vulkan and Firefox WebGL 1. The rendered survey stencil covered 98–100% of the sampled region at startup and 100% during the approach, with zero elevation mismatches in 50 samples per run. Disabling surveys cleared all four masks. `photomesh.jpg` shows Helsinki's unresolved coarse appearance during streaming.

**Decision after broader replay.** Keep precompilation experimental. In 32 further launches with no WebGL method instrumentation, median worst callback gap in the first 550 ms after the ready event was 39.1 → 39.4 ms on throttled desktop and 34.3 → 38.8 ms on throttled portrait. Native desktop was 16.8 → 17.7 ms. Native portrait varied with incoming tile work. The two full-size configurations do not support making the early compilation default. Use `python peak.py clean-final.jsonl phone-final.jsonl` in `link/` to replay the measurements. The experiment is preserved in `prime2.js`, `prime2-check.cjs` and `device/prime2`.

Retained the self-contained Earth theme, removing the runtime theme request and scene-light dependency from the reusable viewer. The standalone terrain example still consumes the lighted theme. Release candidate `device/minimal` has input `0407ba461d783f50171b30e2f6c7977db83f329142e5d643b9e3a7ad72d73274`. No shader timing improvement is assumed from that change.

## Survey texture and geometry arrival

The city coverage test is insensitive to coarse models replacing flat ground. In `surveys/settle.cjs`, start the timer with first visible survey content at the same 960 × 660 Helsinki pose. Use the center 440 × 375 crop and compare its grayscale values with the settled 35 s capture. Mean absolute error was 16.0 at one second, 8.9 at three, 5.9 at five and 5.0 at eight. The crop matched from 12 seconds onward. Mean absolute Laplacian rose from 12.4 to 25.1. This measure responds to edges and noise, and cannot distinguish texture from geometric refinement. The 155 MiB survey cache filled by 18 s, with 32.4 MiB transferred. Inspect `stream.jpg` and `prime2.jsonl`. Test earlier refinement under the same cache and transfer limits.

In the first Helsinki comparison, `surveys/ab.cjs` varied the two progressive thresholds from 1,900 and 5,200 ms to 550 and 2,200 ms in a local browser override. The earlier settings reduced center error at 8 s from 5.9 to 0.4 against each run's own 18 s frame. However the 5 s Laplacian fell from 21.1 to 19.3 and fewer meshes were visible. The faster run also received 22.8 MiB versus 17.9 MiB by 8 s. See `change.jpg`, with control on top. The result is confounded by throughput. Repeat with matched asset timing before making a renderer change.

The minimal build passed both panorama modes with no runtime theme fetch, the opening color and blocked-worker tests, date-line checks in Chromium and Firefox, 172 tests, typecheck, lint and site verification. See `link/minimal.log`.

## Advancing survey detail with available capacity

The fixed schedule needlessly stalled the Helsinki view on faster connections. At 9 MiB/s it transferred 13.4 MiB by three seconds, stayed at 13.4 through five seconds and then resumed. The renderer now advances the screen-space error target when outstanding downloads plus parses fit in one download batch. The previous 1.9 and 5.2 second deadlines remain upper bounds for the two quality transitions once a mesh is visible. Keep the source's existing cache, transfer and concurrency limits and avoid moving the target back when the next level fills the queue. This only affects continuous survey meshes.

Under `surveys/`, `matrix.cjs` replays cached responses with 55 ms latency and one shared serialized transfer schedule per browser. One fixed camera, 960 × 660 Chromium Vulkan, 16 June daylight. The rate applies only to the survey provider. Re-run `uv run --with opencv-python-headless==5.1.0.95 python totals.py reg1 batch1 reg3b batch3 reg9 batch9` for the six integrated views. Each had zero local survey-cache misses. Use the same 18 s control frame (`reg3-hel/18.png`) across all rates. Error is mean absolute grayscale difference on a 0–255 scale over the central 440 × 375 pixels, with a separate peripheral rectangle excluding controls and center. The reference is a settled view, not ground truth.

| Rate and time since first mesh | Center before → after | Periphery before → after | Survey MiB received before → after |
| --- | ---: | ---: | ---: |
| 1 MiB/s · 8 s | 8.5 → 8.5 | 10.1 → 10.1 | 8.5 → 8.5 |
| 1 MiB/s · 18 s | 0.7 → 0.7 | 4.0 → 4.0 | 18.8 → 18.8 |
| 3 MiB/s · 5 s | 5.9 → 5.8 | 6.7 → 7.1 | 13.4 → 15.3 |
| 3 MiB/s · 8 s | 5.0 → 0.6 | 4.3 → 2.9 | 21.2 → 24.4 |
| 9 MiB/s · 3 s | 6.5 → 0.6 | 7.1 → 2.9 | 13.4 → 23.5 |
| 9 MiB/s · 18 s | 0.2 → 0.2 | 0.1 → 0.1 | 32.4 → 32.4 |

Rejected shortening the timers alone (`fastlow`). It exposed incomplete city blocks at 1 MiB/s. Removing the deadlines altogether (`queue1`) left center error at 5.8 after 18 seconds. The combined policy advances downloads sooner, which could cost more for visitors who leave early. At 3 MiB/s the 5 s center Laplacian fell from 21.1 to 19.3 before improving from 21.5 to 24.5 at 8 s. Both 3 and 9 MiB/s runs ended with 32.4 MiB transferred and 155 MiB of survey cache. Inspect all 36 frames via the local comparison viewer's Helsinki divider. `competitors/test-hel.cjs` exercised all combinations.

On Luxembourg the first frame containing the center district varied. `early.cjs` recorded the actual error target at every update. The two baseline runs switched from 50 to 23 at 1,915 and 1,919 ms and both revised runs switched at 1,917 and 1,928 ms. One baseline run already had central survey geometry at 600 ms. The others filled the center between 1 and 1.3 s, before the first target change. No timing improvement established there. A late HTTP handler in the first Luxembourg replay attempted to finish after browser close. Repeated after waiting for pending route handlers. The repeat had a cache miss and is excluded from the timing table.

The live `scripts/check-earth-photomesh.cjs` runs on `device/batch1` (input `7932e19edb9edd7d0bef837ea1c84ed2a27e6dbf88e77194c5232656c6109d3b`) passed in Chromium Vulkan and Firefox WebGL 1, with at least 99.46% initial stencil coverage in the sample area and 100% at all 12 approach checks per city. Both layers disabled cleanly. Each browser and city had zero mismatches in 50 elevation samples. The 173 tests, TypeScript, lint and consumer verification passed. See `surveys/{chromium,firefox,check}.log`.

To repeat an integrated capture on a new port, run from the monorepo root with the local site environment available. The replay overrides only the old experiment port 18320. Use a new run name. Check for misses before comparing timings. The local HTTP cache, images and local gallery are excluded from site builds.

```sh
OUT=$PWD/dist/research/3cf89b11
node --env-file=../site/.env.development "$OUT/surveys/matrix.cjs" 18321 repeat9 hel 9 > "$OUT/surveys/repeat9.jsonl"
(cd "$OUT/surveys" && uv run --with opencv-python-headless==5.1.0.95 python totals.py reg9 repeat9)
```

### Six orbital photo comparisons

The local gallery links to the NASA comparison at http://127.0.0.1:18285/epic/index.html. Run `EARTH_PREVIEW_URL=http://127.0.0.1:18323 node scripts/check-earth-nasa.cjs /tmp/orbit` to reproduce it. See [fixture sources and disc measurements](../scripts/fixtures/epic/README.md). The four additional JPEGs are test inputs only. Their baselines come from the batch1 viewer before the lighting change. The early Asia observation requires the previous solar day at the reference longitude. The fixture verifies reconstructed UTC to one second.

| 36 px block RGB error | Before | Revised |
| --- | ---: | ---: |
| Africa | 37.35 | 34.48 |
| Americas | 34.71 | 31.49 |
| Asia | 32.09 | 28.14 |
| Indian Ocean | 36.98 | 33.61 |
| Pacific | 30.81 | 27.72 |
| Europe | 33.84 | 30.22 |

All six previously averaged too much blue. Tested reducing added haze chroma, increasing thin cloud coverage and reducing grazing cloud light separately and together. Linear cloud coverage improved both original views but increased the error over Asia, Europe and the Indian Ocean compared with changing lighting alone. Retained smoothstep coverage. The integrated version preserves linear haze luminance and fades the chroma adjustment away at the limb, on the dark side and below 100 km. Orbital clouds receive less grazing light. These are visual calibrations. The timing and location of storms are unrelated to the photographs. Sahara brightness, central Pacific darkness and seasonal cloud distribution remain visible differences.

The mean block error fell from 34.30 to 30.94. The previous inline preview had a 6.59 level handoff error late in the flight with the new shader. Tested two color offsets against the live frame and retained the smaller one. See `limb/` under the research directory for the before and after metrics, shader trials and captures.

### Orbital descent and Explore during delayed navigation

[Motion and startup evidence](http://127.0.0.1:18285/#lighting) in the local gallery. Replayed 144 South Pacific viewpoints on batch1 and orbital2 with identical measured altitudes. The largest change in frame-average brightness was 0.214 and 0.213 levels respectively. The total range went from 5.19 to 4.79. The mean absolute pixel change fell slightly from 4.49 to 4.44. This last measure includes camera motion. The sequence is a visual continuity check at fixed poses, independent of rendering speed. See `limb/movie.cjs`, `limb/motion.py`, `limb/motion.txt` and `limb/frames.jpg`.

In the active blog demo, five queued zoom commands can take OrbitView to 2,000 km before earth-map has arrived. Below 2,600 km the cloud system hid every mesh when noise was unavailable. Verified that failure on orbital2 using the new delayed-navigation assertion in `scripts/check-earth-opening-color.cjs`. Keep the historical coverage shell while above the cloud deck in regional mode. Other presets and low-altitude views still require their volume. Releasing the navigation request starts exactly one noise load, after which the test requires a visible volume contribution.

Preview http://127.0.0.1:18324/harp/rendering_globe-atmosphere.html is device/shell1, input `2aca9f7ae631076dcf1bafcf80c605af66a70181a606bc34ed4bdfd68d936ce1`. See `limb/slow.cjs` and `limb/direct.cjs` for Chromium Vulkan and forced WebGL 1 without depth textures. Both use the coverage shell at 2,000 km and switch to volume after release. All three SwiftShader opening checks passed with handoff errors 3.16, 4.18 and 3.36. Consumer import verification, 140 Node tests, 34 bundled tests, typecheck and lint passed. The full descent above predates this pending-load fix and starts with noise already available.

### Follow-up on cloud startup and regional imagery

Firefox with WebGL 2 disabled passed the held-navigation zoom at 2,000 km. See `limb/ff.cjs`, `ff-pending.png` and `ff-ready.png`. The shell weight was one while waiting and zero after the queued commands carried through to 644 km. Physical mobile testing remains open.

#### Reusing the base image budget

The base page planner counted intermediate parents that no longer supplied any visible mesh. In a four-slot example with the root reserved, it assigned three meshes levels 3, 3 and 0 despite having room for 3, 3 and 3. The first attempted fix counted direct users only. This lost a useful shared parent for lower-demand meshes in some synthetic cases. The accepted change counts the assigned pages after all meshes have taken the sharpest available imagery, then spends released slots. Each selection removes a candidate and each additional round requires a released slot. The root remains reserved. Added two unit tests covering both outcomes.

Run `node slots.cjs` in `day/tone/` to compare 2,800 seeded synthetic inputs against the baseline. No page budget breaches, no mesh lost resolution and 862 plans reduced weighted missing levels. Median selection cost went from 0.136 to 0.150 ms and p95 from 0.271 to 0.325 ms. See `slots2.txt`. This measures the JS function alone.

| Chromium Vulkan 3840 × 2160 | Sampled area meeting demand before | After | Mean levels missing before | After |
| --- | ---: | ---: | ---: | ---: |
| Colorado | 40% | 47% | 0.708 | 0.604 |
| Central Australia | 45% | 49% | 0.679 | 0.604 |
| Alps | 53% | 60% | 0.554 | 0.479 |

All three locations plus Utah remained at 100% at 1440 × 900. The 4K sequence went from 192 requests and 8.00 MB of encoded pages to 208 and 8.39 MB. The smaller sequence went from 121 and 4.72 MB to 118 and 4.62 MB. No reported page failures. Counts are cumulative, from one live run each, and include initial loading. Reproduce with `PORT=18328 bash "$OUT/day/large.sh" repeat usa aus alps` and `quick.sh` with a different output tag plus utah. Read the stored results with `python tone/read.py baseline slots2` from the day directory. Compare `uhd-baseline` and `uhd-slots2`. Working preview http://127.0.0.1:18328/harp/rendering_globe-atmosphere.html is device/slots2, input `63700a2cbcac89de79c3b59b745d4779049a68a09f96357396b3f4846735c01b`. Consumer verification, 142 Node and 34 bundled tests, type checking and lint passed.

#### Satellite color experiments, separate from the planner change

[Eleven settled frames](http://127.0.0.1:18285/#levels) from 850 to 300 km at 32° tilt and 35° vertical FOV. Compare shell1 to tone6. In `day/tone/measure.py`, intersect each pixel with a sphere, move back along the view axis to sample the more distant frame, and blur the signed RGB residual to isolate broad changes. Use the same central crop for every pair. Terrain relief, season, texture detail and haze can affect the result. This measures changes between settled views, independent of transfer timing.

| Variant | Average absolute change | Largest mean change | Largest 95th percentile |
| --- | ---: | ---: | ---: |
| Untreated | 1.79 | 5.19 | 25.87 |
| Earlier parent correction | 3.59 | 8.13 | 26.08 |
| Match base and detail at z8 | 1.49 | 2.64 | 8.75 |
| Same, reverse loading order | 1.51 | 3.09 | 11.40 |
| Match both at z8 and z9 | 1.31 | 1.66 | 4.86 |
| Same, reverse loading order | 1.31 | 1.66 | 4.86 |

See `day/tone/final.log`, `v5.patch`, `v6.patch`, `v6.jpg` and local tone6 preview on port 18326. The experimental shader carries the overlapping parent's tint through both material paths and blends out by projected page size. Its provider-specific parent requests use spare detail slots. Retain as an experiment. At 4K the correction can disengage where too many distinct parent textures are required. Isolated blocks in Australia and a peripheral band over the US still need work. The next comparison should combine the accepted planner with a correction that does not depend on obtaining all those parent pages. Check bandwidth and moving-camera stability before promoting it.

### 4K satellite continuity with the existing texture slots

[Central Australia comparison](http://127.0.0.1:18285/#australia) and [integrated viewer](http://127.0.0.1:18332/harp/rendering_globe-atmosphere.html). Input `a816835d221c6eefcb8abb6119efe733b9657962f012ed88ddebd497b26b9a6f`, build `device/edge3`. The gallery shows slots2 and edge3 captured at 3840 × 2160 and scaled to 1920 × 1080 for display.

**Planner.** In one 4K capture z7/109/73 served only z8/219/147. All neighboring meshes were sharper. Depending on the previously retained pages, the same pose could also appear clean. If one page supplies a single mesh after shared pages are assigned, spend that slot on the requested descendant. Keep sharper shared pages if already selected. Two equal siblings in the unit fixture both reach level 3 with three slots including the reserved root, while two slots still share their level 2 parent.

Replayed 16 combinations of captured planner inputs and retention/order on four regional views. In 2,800 synthetic comparisons against slots2, 619 had lower weighted missing levels and no mesh lost detail. Median JS time went from 0.147 to 0.150 ms and p95 from 0.320 to 0.326 ms. See `day/neighbors/bench.cjs`, `result.log`, `replay.cjs` and `replay.txt`. The root and image count limits stay the same. Actual bytes can vary because the selected addresses change.

**Color.** The earlier tone6 method needed additional parent images. The new shader uses the two textures already bound on either side of a z7/z8 satellite join. A broad area average at matching geographic scales provides only the color difference, capped at 0.09 per channel. The local image keeps its own detail. Each side fades as its dominant source changes. Other sources, compact pages and WebGL 1 devices lacking explicit texture LOD retain the original path. Early trials using fine edge samples copied visible streaks. The first shader-injection trial also altered an unrelated shadow function. Discarded those frames and added explicit program-link checks to subsequent comparisons.

Measured in `day/neighbors/integrated/aus-{off,on}.png`, using the same settled camera and loaded pages and changing only the shader weight. Across a curved 1,420 px section of the upper join, mean absolute RGB difference 12 pixels either side fell from 9.94 to 5.00. The ratio of horizontal to vertical detail stayed at 0.67. See `seam.py`. This measure is specific to the Australian camera. A faint broad band remains. Inspected the US West Coast, Greece, Utah, Colorado and Alps too. The test over ice had no eligible joins.

**Motion.** `day/neighbors/path.cjs` covers 81 4K poses across Australia with a 3° pan, range 900 to 630 km, 12° heading change and reversal. The two slots2 trials made 112–113 requests and averaged 45.1–45.3% at target during movement. The integrated run made 113 requests, averaged 44.9% and reached 59% after settling. It had 77 source-level changes across tracked meshes, against 83–85 previously. Two isolated lower-level observations remained in 1,011 comparisons against four same-level neighbors. These were variable across runs. No claim of higher moving coverage or complete continuity. See `read.py`, `old1`, `old2`, `new1`, `new2` and `edge3`.

**Verification.** `EARTH_PREVIEW_URL=http://127.0.0.1:18332 node scripts/check-earth-regional-color.cjs` runs on synthetic rasters without a token. This browser-suite regression measured a 30-level red difference with a 10.09 maximum change over 16 pixels. The previous single build failed at 29.97. Chromium and Firefox WebGL 1 passed the 8, 9, 12, 16 and 32 sampler-limit checks. The Firefox imagery cache check, consumer import verification, 143 Node tests, 34 bundled tests, type checking, lint and whitespace checks passed.

## 09:16 UTC · give uncovered terrain a first mesh

The previous Australia run measured imagery on rendered geometry. A gray wedge wasn't included in that denominator. When the camera turned, the missing mesh collected no depth samples. Its first request fell from position 15 to 58 while the renderer kept refining covered ground. The queue had a special exemption for missing terrain during fast movement, but earlier requests could consume every slot before reaching that exemption.

In `harp-earth/src/terrain-selection.js`, put uncovered requests ahead of refinements, retaining descending benefit within each group. Preserve a priority opening request even if the candidate already exists. Pending downloads, credit refill and concurrency limits are unchanged. A one-slot test giving the missing area zero visibility failed on the previous queue and passes now.

**Replay.** Run `allocator/live.cjs` with a fresh output name, a token and EARTH_PREVIEW_URL pointing to the chosen build. See `allocator/test.sh` for order. The path moves from 130° E to 133° E at 26° S, 900 to 630 km range, heading 0 to 12°, 40° tilt, 3840 × 2160. Hold after step 40 and then reverse. The earlier instrumented run found z6/56/37 entered demand at step 12. Both unmodified edge3 passes (oldA and oldB) had no geometry there through step 40. Both cover1 passes (newA and newB) drew it by step 16. Inspected steps 20, 40 and the hold in both pairs. See `allocator/result.jpg`, `result2.jpg` and the [4K slider](http://127.0.0.1:18285/#turn). The corner can still be empty for the first few poses of newly exposed ground. The test counts sampled poses, not elapsed time.

Final imagery request counts were 100 and 113 before, 103 and 104 after. Final imagery at target was 52% before and 51% after. No general sharpness improvement inferred. Lending all 12 detail slots to base imagery in a separate trial increased processed bytes by roughly half and failed to resolve the underlying missing ground. Left that experiment out. Build cover1 input `9504211c8498a28dad4c831127f22e0b37b627bff2ccf1f231ac36ec90154bce` passed import verification, opening color and terrain retreat.

## 09:18 UTC · motion comparison pass 12

Replayed the three paths with cover1 against the same Google captures as v11. Inspect `competitors/v12/{coast,city,peak}/compare-by-input.mp4` alongside the elapsed-time videos. The local gallery loaded all six in Chromium. Maximum input skew was 29.7, 49.4 and 13.9 ms respectively. Callback interval p95 was 16.7–16.8 ms for both viewers. Manhattan had two Earth callback intervals over 33.5 ms. Callback rate cannot measure GPU presentation time.

| Zoom stop | Mean luma Google / Earth | Edge score Google / Earth | Observation |
| --- | --- | --- | --- |
| Campus Point | 129.6 / 105.1 | 16.93 / 10.58 | Dark lagoon and offshore band. Of 78 matches over 41% of the crop, median offset was 9.8 px versus 15.9 in v11. Local color error fell from 37.49 to 30.84 after alignment. |
| Manhattan | 95.1 / 108.4 | 43.39 / 32.56 | Large flat, cool façades. Geometry and appearance differences prevented reliable matching. |
| Rainier | 137.4 / 141.2 | 42.09 / 12.87 | Softer rock and snow textures, more haze. No reliable zoom match. Return offset 10.3 px over just 13% of the crop. |

No causal claim for the cross-version offsets. Timing, imagery acquisition date, season and camera differences affect these scores. The visible Rainier gap warrants an imagery resolution and haze isolation run before adding contrast.

The terrain budget test previously followed the automatic flight while issuing its own poses. With an explicit start view the ridge check exercises the actual camera. The previous demotion check reported key 1234841429 absent on software rendering even though keys 4939365716–4939365719 covered it. The test now recognizes a complete quartet at sufficient source resolution during retreat. Ground-ray and overlapping geometry checks remain independent.

## 09:31 UTC · Rainier filter, opening handoff and comparison pass 13

**Isolation.** At the 14.3 km Rainier zoom stop, the original settled 1440 × 900 PNG scored 12.43 mean absolute luminance Laplacian, 14.90 with atmospheric attenuation and haze removed, 14.87 showing raw albedo and 17.80 with base mip filtering effectively disabled. The Google recording showed different snow cover and a much higher 42.09. Increasing the requested imagery level by one increased requests from 123 to 183 and encoded image data from 5.00 to 7.37 MB for 12.44 → 12.39. Rejected. Higher demand also lowered the fraction of samples meeting the new target. See `rain/study.cjs`, `measure.py`, `baseline` and `bias{0,.5,1}`.

**Choice.** Use a modest −0.32 mip bias for loaded satellite pages and detail overlays, ramped from 750 m to 2 km range, fading back out from 24 to 90 km. Same page requests, sampler count and texture taps. No adjustment for cartography or open coverage with alpha. At the same pose with the same bound pages the fixed Rainier region scored 12.41 → 14.93 and mean brightness changed 141.94 → 142.00. The 99th percentile of absolute second differences across quarter-pixel steps rose from 7 to 8 levels versus 10 with −0.7. A two-tap unsharp mask increased white clipping and cost another sample. Left both stronger variants out. This horizontal jitter probe only moves terrain vertices and is suitable for bare mountain slopes. It cannot assess building or water motion. See `rain/sample.cjs`, `real.cjs`, `metrics.py`, `matched` and the [slider](http://127.0.0.1:18285/#rainier).

**Independent check.** `check-earth-photo-quality.cjs` now includes Rainier and compares the existing native trilinear atlas with a separate 4 × 4 subpixel integration over that atlas. The 16 taps run only in the measurement shader. This estimates pixel area coverage for the given DEM and source. It cannot verify the DEM or recover detail absent from the photographs. The old reference favors its own trilinear kernel. Retain both results. Use a shared view URL in both the photo and motion fixtures so the opening flight cannot replace test poses. This fixed a run showing North America during the summit test. No thresholds changed.

| Site | Native SSIM before → after | Supersampled SSIM before → after |
| --- | --- | --- |
| Rainier | .9888 → .9854 | .9701 → .9759 |
| Manhattan | .7911 → .7911 | .7878 → .7878 |
| Campus Point | .9474 → .9468 | .9486 → .9483 |
| Garibaldi | .9678 → .9881 | .9532 → .9739 |

Garibaldi also loaded different pages. The within-run filter sweep there measured .9532 → .9588 against the supersampled reference. All runs and scripts under `rain/`. See `before.log`, `after.log`, `super.log` and `path1/report.json`. Build filter1 passed the five motion paths, regional color and Chromium and Firefox WebGL 1 sampler checks at 8, 9, 12, 16 and 32 units.

**Opening defect.** The first v13 coast pass reported 100% imagery at target while the opening globe covered the loaded terrain. Reproduced in one of three independent browser loads. The timeout set opacity to one at 2.96 s, then the renderer stayed on frame 84. The preview removal listener needed another render. Request that frame on reveal except when disposing. A bundled test previously observed zero refreshes and now observes one. All three new browser launches removed the preview, and the new recording shows the lagoon before input. Preserve the invalid pass in `rain/coast-stale` and compare `idle-{old,new}.log`. The recorder now waits for handoff. Build reveal1 input `7624040758f33916cca0a9b8e5e649fea360de709f04a3c647722d4fd6620fb0` passed import verification, 143 Node tests, 35 bundled tests, type checking, lint and whitespace checks.

**Comparison.** v13 keeps the same Google captures as v12. Peak and city use filter1, coast uses reveal1. Earth pose rows append a full six-coordinate share view and imagery feedback. Each summary stop uses the last available telemetry at or before the chosen frame and reports sample age. Reprocessing the older v12 peak pair gave an identical summary. Tested all 30 gallery stops in Chromium. Zoom edge scores for Google / Earth were 42.09 / 15.41 at Rainier, 43.39 / 33.38 in Manhattan and 16.93 / 10.82 at Campus Point. Corresponding Earth imagery samples at target were 100%, 72% and 98%. Maximum gesture timing differences were 14.7, 116.4 and 64.0 ms. Tabulate motion and alignment separately. Manhattan had no pending requests despite missing target resolution. Investigate allocation versus occlusion by buildings before increasing its budgets.

## 09:40 UTC · Manhattan occlusion, roofs and comparison pass 14

**What was visible.** At the v13 city zoom stop (1440 × 900, 35° vertical FOV, 1.70 km range, 48° tilt), diagnostic colors in the normal terrain and building shaders gave 15.3% exposed terrain, 30.4% roofs and 52.7% walls. The rest includes controls. These are approximate RGB shares of one render. See `streets/mask/zoom.png`. A direct load and a moving approach did not settle at the same time. In `streets/trace/zoom.json` only 10 distinct base images and all 12 detail images were planned, because the geometry was still mostly at z15. By +2.8 s, 35 base and 11 detail pages were sufficient for 100% coverage. Intersecting the motion trace with the separate reference mask put 56 of the 101 deficient samples behind walls, 24 behind roofs and 21 over visible ground. Those classifications are approximate since timing changes the final camera position.

**Discarded allocator change.** Held subdivision to z15 and tried 12, 16, 20 and 24 detail pages inside the same 50 planned slots. See `streets/lock.cjs`, `cap*/zoom.json`, `inspectplan.py`, `edges.py`. Reported target coverage was 72, 82, 91 and 96%. The end points cost 40 versus 52 image requests and 2.15 versus 2.71 MB encoded. Edge scores on the interior of the roof mask barely changed (10.44 → 10.59). Raising the detail limit also had variable benefit in transit because the terrain could refine while imagery was still arriving. Left the allocation unchanged. A separate attempt to introduce cached intermediate parents into roof draws failed to settle in 90 s. Excluded it.

**What changed.** The building shader could only project four detailed pages per building tile, even where its visible roofs overlapped many resident pages. `building-material.js` now requests up to eight of them on WebGL 2 with at least 32 fragment texture units. Retain the base slot and reserved units, request only the usable number on limited devices and keep the default of four details for other consumers. The surface lookup caches its result by tile and limit. No additional imagery requests, new texture allocations, data services or changes to the website are required. Nominal texture unit count indicates capacity only. Compare actual GPU costs separately.

**Result.** In the integrated test the same camera on simulated 16 and 32 unit budgets requested 69 images in both runs. The measured ground / roof / wall edge scores changed from 23.15 / 15.76 / 36.78 to 23.17 / 20.84 / 36.78. These are interior pixels of the diagnostic mask after one pixel of erosion. The linked programs used 6, 9 and 13 active 2D samplers with 8, 16 and 32 reported units. The 12-detail prototype increased roof edge strength further to 23.07, at the cost of a larger shader. Leave that variant experimental. See `streets/check{8,16,32}`, `spot.py`, `performance.py` and [the roof slider](http://127.0.0.1:18285/#roofs). The 32-unit setting exposes cached source artifacts too, including shadows and oblique views of neighboring structures.

**Telemetry.** During the previous 160 ms planning interval, a sample could reference a mesh that had already retired. Such samples used to count as misses for coverage and exact hits for mean level deficit. A frame in `trace/1000.json` reported 6% at target with mean deficit only .0028. Both measures now use matched samples, and the recorder retains matched and total counts. Check the fraction before interpreting the score. At one v14 frame only 5 of 360 were matched. These metrics still describe terrain imagery, including ground behind buildings. No runtime GPU readback.

**Integration.** `device/roofs1` input `386f5e64fd42d5ed89d6c27604f836c18863c0753ab485a0d96da1105b7b87ef` passed consumer verification, 145 Node and 35 bundled tests, type checking, lint and whitespace checks. Replayed Manhattan against the same Google video. v14 raised the zoom-stop edge score from 33.38 to 37.34 (reference 43.39). No reliable landmark fit and up to 152 ms of input skew. Reviewed the two coverage masks and fixed crops. Verified all 30 stop selections with the updated gallery. Coast and peak still use v13.

**Without recording.** `streets/profile` ran the 11 s city input sequence once to warm up, then three more times per build. See `profile-read.py` and `profile1833{5,6}/city/earth/profile.json`. Callback p95 was 16.8 ms in all six measured runs. Intervals over 33 ms were 19 / 11 / 10 before and 22 / 12 / 10 after. CPU frame p95 was 23.6 / 23.1 / 20.1 ms before and 26.6 / 21.5 / 20.3 ms after. GPU medians ranged from .58 to .61 ms before and .55 to .56 ms after. One GPU p95 reached 9.21 ms after versus 4.60 ms maximum before. Resource completions and thermal state varied. These runs do not prove the added slots are free. Recheck the tail during sustained movement and investigate the CPU cost of sorting and binding building materials.

## Measuring the image under the pointer

`scripts/diff-earth-motion.py` now follows up to 180 corners within 110 CSS px of the drag origin in each recording. Lucas–Kanade tracks must return within one pixel on a backward pass. A robust similarity fit with at least ten inliers estimates travel at the original pointer. Tracking ends early if support drops. The new `pan` block records release time and rows of elapsed milliseconds, horizontal and vertical offset and inlier count. Both playback modes use original capture timestamps for this graph.

| Recording | Google Maps travel | Earth travel | Last inlier counts |
| --- | ---: | ---: | ---: |
| v13 Rainier | 316 px | 316 px | 44 / 37 |
| v13 Campus Point | 311 px | 304 px | 46 / 43 |
| v14 Manhattan | 252 px | 322 px | 29 / 21 |

Gesture length 258.5 px, final sample about 1.07 s after release. A separate v1 Google recording reached about 260 px in Manhattan. See `walls/track.jpg` for the camera crops. Tall buildings occupy the initial central patch, including the Empire State Building. The tracked group can switch between roofs and street features. The graph measures local apparent motion and includes parallax and capture jitter. It cannot establish camera travel or input latency on its own. A global sensitivity reduction would worsen the other two comparisons. Try a matched set of drags starting over a building, intersection and open plaza before changing the pivot height.

`walls/self.py` recovered a synthetic 225 × 90 px translation within 0.5 px and returned no tracks on a blank image. The full v14 city replay in `walls/replay` reproduced the enriched summary. `competitors/pan.cjs` exercised all 30 gallery stops and decoded the shadow slider.

## Local sunlight and wall tests

Daylight tests used 1440 × 900 cameras and fixed sun hours in `walls/test.cjs`. Darkening every lower floor made Chicago and Paris too dark. The glass experiment raised Manhattan wall edge strength from 36.82 to 39.77 but left the repeated grid. Neither experiment shipped. Testing with the optional local shadow pass exposed speckles across sunlit walls and stripes on angled surfaces.

The first fix interpolates camera-relative meters and subtracts the cached shadow origin on the CPU every update. This preserves submeter motion during throttled redraws. Reflections use the water plane as their local origin and account for the eye offset. The second fix adjusts the comparison depth at each of the four shadow samples using the receiving plane in light space. No larger texture or additional samples. Grazing slopes are bounded. The shadow pass remains opt-in.

`walls/mask.cjs` rendered visibility directly into the building material. `walls/integrated.py` compared absolute grayscale Laplacian on a common mask of partially lit wall pixels for the first two builds, excluding two pixels near silhouette boundaries. Lower values mean less high-frequency variation, including some real shadow detail. These are diagnostic values on a fixed sample, not a perceptual score.

| Camera | Pixels | Original | Relative meters | With plane correction |
| --- | ---: | ---: | ---: | ---: |
| Midtown | 110275 | 78.08 | 79.46 | 20.99 |
| Nearby wall | 86515 | 45.40 | 11.40 | 7.72 |
| Chicago | 201889 | 18.85 | 16.70 | 17.61 |
| Paris | 60811 | 63.43 | 51.82 | 23.13 |

The second step helped least in Chicago. Average wall visibility rose by up to 14 of 255 across the two steps. Check near-contact shadows for excess light at grazing angles. `walls/sl.png` shows the stripe correction and `competitors/shadow-pair.png` the street-level change. The gallery includes a full slider. Regional shadows passed in Chromium and Firefox WebGL 1 with zero GL errors. The intermediate build also passed open ocean, waterfront and orbital water checks.

Full-color wall medians shifted by 0–1 display levels across all four views. See `walls/other.jpg`. The 0.125 m rebase test covers an atlas reuse without a redraw. `device/shade3` input `7e5a64689f19a98970dbc0f1801f0d1848498be71a66b26c5d5c6fac513d51c8` passed consumer verification, 145 Node tests, 35 bundled tests, type checks, lint and whitespace checks.

Manhattan without screen capture, one warm-up then three timed runs. `walls/profile18336` is the original shader with shadows, `profile18338-off` the intermediate build without shadows, `profile18339b` the completed repeat with both corrections and shadows. The first attempt stopped with SIGTERM after one measured pass and is excluded. All three complete sets had callback p95 of 16.7–16.8 ms. Median GPU frame times across the three runs were 0.61–0.75 ms originally, 0.56–0.60 ms with shadows off and 0.63–0.84 ms corrected. Intervals longer than 33 ms numbered 17/11/11, 18/15/10 and 25/12/11 respectively. The first measured pass of the new shader completed 38 resources and had CPU p95 of 29.8 ms. The next two completed 19 and 20 resources and had CPU p95 of 20.4 and 23.3 ms. The comparison does not isolate the cost from streaming. Leave the pass optional.

Zürich quay at the original hour activated planar reflections alone. At local noon the final build ran both effects with 63 shadow casters and 79 reflection casters, 18 reflection draws and zero GL errors. See `walls/noon`.

## Grabbing an elevated surface

The Manhattan discrepancy reproduced on a tall façade but largely disappeared in a plaza. The original controls sampled the terrain under the building on each move. An optional `ElevationProvider.getPanAltitude` now lets the Earth viewer anchor one mouse or single-finger drag to a building at pointer-down. It projects subsequent positions onto that altitude. Terrain, zoom and multi-touch keep their existing paths. Only resident visible building triangles count. The picker applies packed foundation and observed roof offsets, clips buffered geometry and checks terrain occlusion. It skips fading tiles below half strength, distances beyond the 8 km fade start and surfaces at or above the eye. Survey meshes have separate picking behavior.

`grab/capture.cjs` reran the 240 × 96 px drag with four more starting points. Each row below shows approximate westward displacement using the change in longitude before the first wheel event, scaled by 84,333 m per degree at this latitude. Google exposes an eye position after tilt while Earth exposes a target. The constant heading and tilt make changes in longitude useful. These are input comparisons, not surveyed distances.

| Starting pixel | Google Maps | Ground pick | Building pick |
| --- | ---: | ---: | ---: |
| Tower center (720,450) | 395 m | 471 m | 402 m |
| Tower (732,458) | 335 m | 469 m | 401 m |
| Plaza (824,326) | 482 m | 496 m | 499 m |
| Street block (653,444) | 482 m | 486 m | 477 m |
| Arena (360,456) | 518 m | 527 m | 509 m |

See `grab/distances.py` and `grab/revised.py` for the raw positions. The additional four rows use the first optimized build. The integrated v15 replay repeated the center result. At the pan stop, mean absolute RGB difference dropped from 45.45 to 43.25. Tracked local travel went from 322 to 269 px against 252 px. Maximum input skew was 100.4 ms. The post-pan crop in `grab/after.jpg` shows Google, v14 and v15. The gallery exposes both paths with the same Google recording. Its 45 stop checks passed.

The second tower capture has a 149 ms Google frame gap around release. The independent patch at (480,445) traveled 177 px horizontally at the last pre-release sample versus 180 px in Earth near release. Final values were 181 and 223 px, so the difference here is mainly during glide. Compare `grab/fixed.txt` to the other three offsets. Keep global pan sensitivity unchanged.

A direct triangle scan needed 11–19 ms in the desktop benchmark. Rejecting faces on the same side of the Earth-center plane through the pointer ray cut repeated picks to 1.4–2.7 ms. Two cold picks still took about 13 ms. See `grab/pick2.log` and `grab/pick4.log`. The optimized and direct picks matched at all six test sites. The synthetic touchscreen test `grab/finger.cjs` projected the 283.63 m wall point at six positions within a pixel of the finger. This was desktop Chromium touch emulation. The original cancellation, interruption, hold and glide checks passed.

Retest at (732,458) in `grab/replica` with a fresh Google session and the same revised Earth recording. Google moved 407.5 m west, with 34 ms between the release-adjacent frames. Horizontal movement at the independent patch was 182/180 px near release and 225/223 px after glide (Google/Earth). At the pointer it was 209/205 and 256/269 px. Both runs remain on disk. The first capture's gap coincides with a shortened glide and cannot establish its cause.

`device/grab4` input `41212573e4b076e594bdd036d57f4a9022bc545a86b25c422dbef7d52e9f402c` passed 146 Node and 35 bundled tests, type checking, lint, whitespace checks, and the consumer verifier. Chromium and Firefox WebGL 1 passed the gesture suite including the new 300 m synthetic roof anchor with exactly one pick. Logs are in `grab/{chromium,firefox,tests}.log`.

## Daylight windows and finishes

`glass/` contains the fixed camera studies. Original imagery comes from `trial/*0.png`, the compiled candidate from `build3/*0.png`. Keep the hardware, 1440 × 900 viewport, 35° vertical field, noon and cloud settings fixed. The seven poses include Midtown at two scales, Chicago, Paris, Tokyo and two changes of sun hour. `glass.cjs` and `tune.cjs` varied the glass, sill, blind and height contributions in a single settled scene. An initial blind contribution was reduced twice by the glass term. Blinds now contribute to the diffuse response under the same lighting as the wall. The sunlit side therefore responds to cloud and local shadows. Both the daylight and lamp paths compute shade position from the same stable room and wing.

In the first compiled pass, missing color tags received a finish based on a truncated window seed. Paris took on an excessive red tone. Use the source feature ID before seed packing and a less saturated palette. Keep known colors and roof tints. Untagged materials remain estimates, with no new sampler, network request, geometry or per-vertex storage. The existing fallback index when a source ID is missing cannot guarantee identical finishes across separately encoded tiles.

`block.cjs` varied grouped bays and sky exposure. The strongest effect improved the color metric but produced visible patches near the camera. Fade the grouping in as individual windows become unresolved and fade it out at the scale of whole blocks. `glass2` was rejected because a conflicting GLSL variable prevented building shaders from linking. Chromium logged warnings even though scene statistics showed loaded buildings. The shared browser probe now treats that warning as a failure. Replaying `diagnose.log` reported one deduplicated error.

### Matched Manhattan replay

The comparison gallery's daylight sliders use uncompressed fixed crops. The v16 film uses the integrated viewer. Compare v15 with v16 against the same Google capture. The table gives mean absolute color error in display levels. Maximum delivered input skew was 100.4 ms before and 33.1 ms after. There is insufficient landmark support for pixel registration.

| Stop | v15 | v16 |
| --- | ---: | ---: |
| Overhead | 36.56 | 35.64 |
| Tilt | 42.77 | 37.61 |
| Pan | 43.25 | 38.67 |
| Zoom | 45.47 | 40.61 |
| Return | 43.62 | 39.15 |

Inspect `match.jpg` in Google / previous / current order. At tilt, the mean luminance fell from 111.0 to 100.9 versus 92.9 for Google. Absolute edge strength fell from 28.68 to 26.87 versus 52.77. The Laplacian divided by the image standard deviation rose from 0.767 to 0.806 at tilt and fell from 0.924 to 0.917 at zoom. The fixed masked tilt shot gained wall detail (13.31 to 14.28), but shaded Chicago lost detail (26.32 to 20.36). Do not interpret the lower color error as equal visual quality. Revisit shadowed glass and indirect light. See `contrast.py`, `contrast.txt`, `others.jpg`, `street3.png` and `tilt3.png`.

### Stability and nighttime checks

`motion.cjs` offsets building clip coordinates in quarter-pixel steps along each axis. `temporal.py` compares luminance inside a fixed, eroded wall mask. A one-pixel translation matched the shifted original within 0.09 mean levels in all cases. In the tilted Manhattan shot the mean absolute vertical second difference rose from 0.72 to 0.97, with p99 unchanged at 10. Horizontal p99 fell from 25 to 21. At street level and in Chicago, p99 was unchanged or lower on both axes. This tests spatial sampling only. Check actual pan and zoom films as well. The lamp view changed by 0.17 levels on average with p95 of 1. The count above luminance threshold (mean channel >140) changed from 24,951 to 24,946 wall pixels. At dawn, average channel change was 1.05. See `levels.py` and `temporal.txt`.

`glass/reject.cjs` also exercised the actual broken build in Chromium. Despite reporting 26,605 loaded buildings, it failed the revised probe as expected. The broken preview was stopped. `device/glass3` input `46cdaeeb490df73cafe4f924c7e051191ca64eab2aedf00929e9a874950d8a7b` passed 148 Node tests, 35 bundled tests, type checking, lint, consumer verification and whitespace checks. The WebGL 1 close-up measured 9,629 bright pixels and 3,580 transitions. Gallery checks exercised 60 stop selections and decoded the added sliders. Terrain sampler checks across 8–32 units passed in both browsers. The sampler fixture disables buildings and provides separate terrain regression coverage.

With screencasting off, one warm-up and three 11 s movement runs per build (`glass/profile18343` and `profile18346`). Callback p95 was 16.7–16.8 ms before, 16.8 ms after. GPU medians 0.575 / 0.568 / 0.575 ms became 0.614 / 0.569 / 0.608 ms. CPU frame p95 was 24.9 / 24.3 / 28.5 ms before and 35.0 / 20.3 / 20.5 ms after. Slow callback counts were 20 / 9 / 10 and 24 / 13 / 5. Fewer assets completed late during the second set. These are desktop observations, not a mobile budget.

The optional local shadow pass reduced tilt RGB error from 38.01 to 36.49 on the still. In `bounce.cjs`, a warmer approximation to reflected ground light lowered it to 36.08 but had little effect on dark Chicago façades. Kept this experiment separate. See `bounce.jpg` and `withshadows.jpg`. Try using a local sky visibility estimate before increasing ambient brightness globally.

Chromium and Firefox WebGL 1 maintained full measured survey coverage through the Helsinki and Luxembourg approaches and reported zero elevation mismatches in 50 sampled positions per scene per browser. Disabling each survey cleared its coverage. See `glass/survey.log`.

### 10:26 UTC · Estimating sky visibility from nearby buildings

Rejected for the default viewer. Local experiment in `skyline/` under the run directory. The worker rasterizes the same building outlines to a 256² height field, samples the horizon in three directions at the top and bottom of each wall and interpolates visibility. The field consumes 128 KiB during decoding. The extra normalized vertex channel costs 4.74% more geometry storage. Near tile boundaries the estimate fades toward open sky because adjacent tiles can arrive later. It cannot detect an obstruction across a tile boundary reliably.

Run `node bench.mjs ./original ./fast` and `node compare.mjs ./fast` in that directory. Six real z14 tiles cover Manhattan, Tokyo, Paris, Chicago, Helsinki and Campus Point. The four-distance version produced identical original geometry attributes and water coverage. Average absolute obstruction difference against eight distances was 0.014–0.029, with isolated wall errors as high as 0.786 on a scale of 0–1. Median worker decode rose from 57.21 to 68.44 ms in Manhattan and from 130.10 to 149.61 ms in Tokyo. See `bench1.log`, `bench2.log` and `coverage.log`.

In Chromium, `study2.cjs` used the isolated skyline1 build. Compare `ambient/` passes 0 (existing), 1 (indirect light only), 2 (also changes paint and glass), 3 (height proxy), 4 (visibility diagnostic) and 5 (fixed 75% visibility). Pass 1 changed pixels inside wall masks by 2.28–3.46 levels on average across five day views, zero in the night view. See `levels.log`. Against the v15 Google tilt crop, RGB error fell from 38.00 to 37.77. A fixed value scored 37.82. Pass 2 reached 37.51 but changed sunlit paint as well. Inspected the tilted blocks, street and Chicago crops. The modest shading change and large worst-case wall errors do not justify the extra streaming cost. The gallery has a street slider at `/#skyline`. Restored and compared the entire renderer source against the pre-experiment copy.

### 10:33 UTC · Sunlight on high slopes after sunset

Accepted the fourth variant in the integrated viewer. Six shaders used the atmosphere's altitude-aware direct light and then faded it a second time with a horizon at sea level. The transmittance table already handles Earth's shadow. At −1.12° of solar elevation the stored red transmittance is 0/255 at sea level, 42/255 near 4.3 km and 83/255 near 8.2 km. The second fade discarded most of the peak illumination. Removing it alone warmed entire blocks of terrain, including the slopes facing away from the sun.

Replaced the fixed photographic fill at grazing angles with a gradual return to the surface's actual incidence. Flat surfaces still use the existing daytime exposure when the sun is high. Terrain, the fallback globe, reflected terrain, distant ocean and survey geometry share the response. The building shader uses its existing wall incidence. The lookup itself, network requests and sampler count are unchanged. The inverse filmic response of satellite imagery now fades toward diffuse reflectance earlier in the evening. This avoids white snow holding the midday exposure at dusk.

**Comparison.** In the local run directory, `alpenglow/day.cjs` computes apparent solar times for December 16, 2026 with the renderer's ephemeris. The baseline and final builds have 96 stills each at 1440 × 900, with 12 angles from +10° to −10° in three directions on Rainier, three on Everest, one Manhattan street grid and one California coast. Clouds are off. Run from the repository root with `node --env-file=../site/.env.development "$OUT/alpenglow/day.cjs" 18352 repeat peak everest front face west sunny city coast`. In the alpenglow directory, run `uv run measure.py repeat`. The mask selects pixels with all channels above 225 in the corresponding baseline +10° crop. It is a brightness proxy and includes some pale rock. No matching time-lapse photograph was used. Camera safety adjustments change the achieved distance from the requested one on Everest.

| Clear sky over Rainier at 0°, northwest view | Mean RGB on 37,990 pale pixels | Standard deviation of mean channel |
| --- | --- | --- |
| Previous | 193, 187, 188 | 22.4 |
| Remove second horizon fade | 217, 194, 189 | 20.7 |
| Suppress all highlight recovery until sunrise | 165, 130, 123 | 4.5 |
| Gentler exposure ramp | 197, 167, 161 | 16.0 |
| Revised ramp and directional lighting | 162, 158, 160 | 16.7 |

The second variant flattened the snow. In the final version, warm ridges stand out against blue-gray shaded faces. At −2° in the northeast Everest view, the pale mask changed from 103, 107, 110 to 99, 87, 89. At −10° both averaged 17, 19, 20. Snow contrast at twilight is still lower than the baseline. Check the interactive slider at `/#glow`. The gallery exercised all 48 pairs and 60 motion stops. Planetary occlusion cannot account for a neighboring ridge blocking the sun. That needs terrain shadows.

**Verification.** Build `device/glow4` input `4cbefbaf43280973e702c21c1cdff12452947dd89e4c7beb25fef31b772246d7`. Passed 149 Node and 35 bundled tests, type checking, lint and consumer verification. The integrated city shader highlight test passed in Chromium and Firefox WebGL 1 with a maximum channel spread of 2/255 across 17 sun angles. Added a sunset white-patch constraint and an altitude-dependent occlusion check. Blog opening mean color errors were 3.18, 4.21 and 3.36 across the three software-rendered viewport and season fixtures. Inspected separate coastal water captures for lake dusk, ocean sunset and orbit in `alpenglow/water/`.

Helsinki and Luxembourg survey geometry passed the stencil and elevation checks in Chromium and Firefox. Both had full measured coverage through the 12 approach samples, zero mismatches out of 50 elevations each and zero coverage after disabling. These cases test integration and visibility. They do not establish physically correct exposure of the survey photographs.

### 10:37 UTC · Removing a flash as local shadows switch off

The local pass borrows the night-light sampler. It switches off below a solar elevation of about 2° or above 3,600 m relative to the terrain. Those limits caused a discontinuity as every shadow vanished at once. Kept the resource limits. The strength now tapers between solar direction cosines 0.065 and 0.035 and over the last 600 m below that ceiling. The same factor covers the distant terrain field and the local depth test, including the early return outside the local atlas. Both fades use one scalar uniform. The daylight path with shadows disabled pays no new shader cost.

**Matched switch test.** In `alpenglow/switch.cjs`, enable shadows at the Manhattan pose and bisect the simulated hour using the actual camera radial direction. Compare one simulated second before and one second after the threshold. Both runs went from 171 casters to zero. `uv run steps.py` compares a fixed 1,170 × 662 crop. In `hard` the p99 mean absolute channel difference was 25 levels, with 67,657 pixels above eight. In `soft` p99 was 0.33, with zero above eight. Overall mean change fell from 1.971 to 0.023. Both images after the switch had a mean of 43.10. See the 8× difference images at `/#shadows`. The fade can make deep shadows lighter several minutes before sunset.

Build `device/glow5` input `cb8a1580310531ce899f842d654fc3f00aa329ef8fa5c520f44b36d7ae62632d` passed unit tests, type checking, lint and consumer verification. The shadow test checks the half-strength points and release on both axes. Both cutoffs were also measured in Chromium. The Yosemite regional shadow check changed 69,156 of 299,200 pixels in Chromium and 69,542 in Firefox WebGL 1. Both reported zero GL errors and 18,102 bytes of regional data.

**Altitude.** In `alpenglow/altitude.cjs`, bisect the actual switch in the overhead Manhattan scene with a 15° sun. The two builds released all 113 casters at the same range, 3,597.06 m from the target. In images separated by 20 cm of camera motion, mean absolute RGB change fell from 9.479 to 0.331. Pixels changing by more than eight levels fell from 384,170 to 6,616. Some difference is expected from the moving camera. See `height.py` and `altitude.jpg`.

**Timing.** Tested the standard city path without recording, one warm-up and three measured passes per build. The original and glow4 runs had 23 / 14 / 8 and 34 / 17 / 18 callback intervals over 33 ms. Repeated in reverse order with glow5 and original. This time the builds completed nearly identical resource counts (48 / 8 / 2 compared to 48 / 7 / 1). Slow interval counts were 34 / 22 / 18 compared to 32 / 20 / 17. Both reported p95 callback intervals of 33.3 / 16.8 / 16.8 ms. Median sampled GPU times were 0.617 / 0.657 / 0.578 ms compared to 0.588 / 0.613 / 0.583 ms. Sampled CPU p95 was 32.8 / 21.7 / 34.2 ms compared to 52.7 / 35.3 / 39.0 ms. These samples are noisy and the renderer stores just the last 60 timings. No speedup established. This path exercises the normal viewer, with optional local shadows off. See `profile`, `perf.cjs`, `retest` and `retest.cjs` in `alpenglow/`.

### 10:48 UTC · Finding the stalls during the Midtown zoom

The `--profile` mode of `scripts/record-earth-motion.cjs` now retains the browser's full callback timeline without recording video. Existing output fields stay available. For each run, `timeline.inputs` holds actual input times and gesture names. Each row in `timeline.intervals` contains the interval's end time, elapsed milliseconds and pending imagery count. The `completions` array holds resource end times without URLs. Times are relative to the start of each run. The script checks all six gestures. These intervals describe browser callbacks, not displayed frames. The renderer still keeps its bounded sample buffer.

Before this change, the last measured zoom-in had 14 callback gaps over 33 ms with no completed resources or pending imagery. A separate CPU sample of the motion attributed 1,392 ms to foundation updates in the 11 s flight. Of that time, 1,168 ms included the terrain height query. The renderer repeatedly searched all the way to z0 for buildings outside the active view even when every cached terrain tile was at a much higher level.

**Accepted changes.** During existing terrain cache cleanup, retain the smallest and largest available Mercator scales, including offscreen fallbacks. Start lookups at the finest scale and halve it each step. Stop at the coarsest available scale. Reuse the scale of the most recently sampled tile. During triangular mesh descent, check only the membership bit or perimeter stride. Compute the compact vertex indices of the final triangle. Both changes preserve terrain edits and morph offsets.

Local evidence in `cadence/`, with commands in `readme`. The 500,000 elevation checks in `lookup.cjs` matched the previous implementation exactly. Median time for 100,000 queries on a visible z16 grid changed from 10.72 to 6.04 ms. When only offscreen cached tiles were available it went from 90.23 to 9.80 ms. In `tri.cjs`, 400,000 samples of four compact meshes matched all three position components exactly. Median time for the rough 128-cell case fell from 14.78 to 13.42 ms. See `tri2.log` for the four variants. Added checks for an antimeridian tile, cache disposal and edited edge midpoints. A second CPU profile with bounded lookup alone attributed 823 ms to terrain height queries. A browser trace includes variable network and geometry load.

| 11 s Midtown runs in execution order | Callback gaps over 33 ms | Resource completions | Sampled CPU frame p95, ms |
| --- | --- | --- | --- |
| Previous viewer | 34 / 21 / 17 | 48 / 8 / 1 | 34.2 / 38.6 / 35.9 |
| Bounded search | 9 / 3 / 3 | 28 / 7 / 3 | 27.5 / 15.0 / 14.0 |
| Bounded search repeated | 14 / 12 / 13 | 15 / 5 / 2 | 29.8 / 34.4 / 18.9 |
| Previous viewer repeated | 37 / 21 / 18 | 48 / 12 / 6 | 36.9 / 23.8 / 21.4 |
| Both changes | 10 / 5 / 5 | 42 / 27 / 28 | 23.6 / 16.6 / 17.6 |

All five groups used a warm-up and three measured flights. All long gaps occurred during zoom or reversal. In the final group only one of the 20 gaps had imagery pending at its end. The repeated baseline and bounded runs provide stronger evidence than comparing only the fastest and slowest runs. The separate triangle optimization has isolated timing evidence. The observed flight-to-flight variance exceeds that effect. See `/#cadence` for the chart.

Build `device/fastsplit` input `6149e4fd1d2616687dba2f0fefa0184477482af084bdd2ad79fc3e5c3f867596` passed 149 Node and 35 bundled tests, type checks, lint, whitespace and site consumer verification. The v17 movie uses the same captured Maps input reference. The first tilt crop differed from v16 by 0.003 RGB levels on average. After pan, zoom and return the changes were 4.48, 6.90 and 7.41. Visual review of `stops.jpg` shows a small shift in framing. The pan tracker measured 282 px compared with 271 in v16 and 252 in Maps. Input skew reached 38.6 ms. This run did not improve camera matching. The recording itself had two callback gaps above 33 ms versus one in v16. Keep measurements without screencasting separate. Investigate the repeatable time spike at 6.16 s next.

The 960 × 640, 3840 × 2160 and 1920 × 1080 at device ratio 2 retreat checks passed. The controlled ridge had zero measured handoff jumps in all three. Garibaldi exercised four, one and one reversals respectively. Campus Point loaded in each size but produced no coarsening events, so that view supplies visual coverage only. The updated gallery played 60 video stops and decoded 48 sunset pairs and the callback chart.

### Local survey refinement · Midtown zoom

A CPU trace of the second wheel event showed a simultaneous change from 25 to 55 to 65 terrain tiles when the camera crossed 1,800 m. Building count stayed at 35,515 and no imagery was pending. The longest render took 66.8 ms. Much of the burst went into terrain continuity and recomputing building foundations. See `spike/base/city`.

- Limiting refinement to two parents each frame increased long gaps from 20 to 37 in the traced flight. The chosen set oscillated. Reverted.
- Measuring range from the camera reduced the worst zoom render to 15.3 ms but increased cumulative CPU render time during the pan from 281 to 639 ms. It changed the settled Garibaldi camera. Rejected.
- Centering the refinement window on the foreground focus or target kept pan work at 272 ms and bounded the longest zoom render to 23.4 ms. The tile sequence at the crossing became 25, 31, 37. These figures are from single instrumented runs. See `spike/compare.cjs` and `spike/budget.cjs`.

The integrated version reuses the previous split set even when the cut fits the budget. Each parent tests range to its nearest point in local Mercator meters around the focus. Enter at 1,800 m, leave at 2,200 m and halve the radii at the next finer level. This is an approximation for nearby patches. It deliberately spends less detail on distant slopes. Tests cover the antimeridian, adjacent tiles and retreat thresholds.

| 11-second Midtown flight | Gaps over 33 ms | CPU frame p95 in ms | Median GPU frame in ms |
| --- | --- | --- | --- |
| Previous version | 10 / 5 / 5 | 23.6 / 16.6 / 17.6 | 0.586 / 0.553 / 0.602 |
| Local survey | 0 / 0 / 0 | 8.0 / 9.6 / 8.0 | 0.563 / 0.563 / 0.554 |

The first warm-up for local survey had one long gap. Measurements used the same desktop, input path and unrecorded profile as above. Browser callback timing cannot establish display presentation or performance on a phone. See `cadence/selective` and the last three rows of `/#cadence`.

Build `device/selective` input `d1a051bfe46008f6be0a58dc943c835bf5e45bb0b8c5ecb1488c08718a4db37f` passed 150 Node and 35 bundled tests, type checks, lint, whitespace and site import verification. The v18 city recording reused the v14 Google capture. Both recorded flights had zero callback gaps over 33 ms. Maximum input skew was 17.6 ms. After the pan our tracked image features moved 271 px versus 252 px in Maps. At peak zoom the fraction of samples reaching the requested imagery level fell from 83% to 78% while edge strength held at 33.78 versus 33.76. Google measured 43.39. See `spike/mid.jpg` and `spike/stops.jpg`. Keep investigating the imagery loss independently of terrain. The local gallery passed all 60 video stops and 48 sunset pairs.

The controlled ridge completed the transition without a measured handoff jump at 960 × 640, 3840 × 2160 and 1920 × 1080 at device ratio 2. Garibaldi exercised five, one and one reversals respectively. Campus Point again had no coarsening events. See `spike/retreat.log`.

### Color diagnosis from the three matched recordings

Run `uv run tones.py` in `spike/`. Each value below is the median across five stops, using the same center crop as the video comparison. Luminance is measured in 8-bit display levels. Values are Google followed by Earth.

| Scene | Darkest decile boundary | Median | Brightest decile boundary |
| --- | --- | --- | --- |
| Midtown | 46 → 59 | 86 → 98 | 148 → 149 |
| Campus Point | 83 → 61 | 117 → 97 | 181 → 164 |
| Rainier | 48 → 84 | 122 → 123 | 245 → 230 |

In oblique city views the blue channel averaged 11–17 levels higher while red stayed within one level. Coastal blue ran 27–35 levels lower. A global color or exposure shift would move these in opposite directions relative to the reference. Investigate shadow contrast, façade tint and coastal scattering separately. Different capture seasons, illumination and geometry preclude treating Maps as calibrated ground truth.

### Drawing cached photos after zoom-out

The 83% → 78% comparison at 7.2 seconds was timing sensitive. In both movies the sampler began asking for finer images after movement stopped at about 6.67 seconds. v17 matched only 334 of 360 samples at the zoom stop. v18 matched 360 then 191 a tenth of a second later. In a separate unrecorded hold (`resident/trace0`) the old build already had 100% coverage to the nearest percent. The shortfall persisted on zoom-out, where it measured 92% even after a long hold.

**Accepted.** The imagery planner now counts free slots after selecting distinct base images and reserving the root. The resident pass can draw already decoded photos in those slots. The request pass, cache size, fade and per-mesh texture limits stay unchanged. The number of actual loads can still vary with timing and eviction. This is in the Earth package, shared by its consumers.

At the v18 stop coordinates on the desktop, both versions planned 12 detail requests after zoom-out. The previous viewer drew 12 images over 24 base pages. The new one drew 18 over the same 24. Coverage rose from 92% to 100% for 360 samples. The cache held 98.2 and 96.8 MB respectively. In the separate mask render we measured mean absolute luminance Laplacian on interior pixels. Ground rose from 14.08 to 14.95, roofs from 22.95 to 23.20, walls held at 15.14. Only 1.84% of full-frame pixels changed by more than five levels averaged over RGB. See [zoom-out detail](http://127.0.0.1:18285/#reuse), `resident/paired`, `results.py` and `return.jpg`. This diagnostic fixture injects probes into these two builds and depends on their minified names.

The v19 city movie used the same v14 Maps footage. Coverage after returning was 98%, with 360 matched samples and edge strength 25.73 versus 25.44. Peak zoom measured 100% this time. The held test was already at 100% at that point in both versions. Avoid attributing the entire peak difference to cache reuse. Maximum input skew was 17.3 ms. All three unrecorded flights under `cadence/reuse` had zero callback gaps over 33 ms with CPU frame p95 of 7.9, 8.1 and 7.5 ms. The warm-up had one gap.

**Low memory.** Emulated 412 × 880, DPR 2 and 2 GiB of reported memory on the desktop GPU. After two zoom cycles both versions had 58% at zoom and 31% on return. Each used 32,505,824 bytes of the 32 MiB raster cache. No spare slots. Replaying these two sample sets in `resident/budget.cjs` with ten detail slots out of sixteen raised modeled coverage to 70% and 52% but increased mean missing levels from 0.48 to 0.59 and 0.79 to 0.89, ignoring unsampled meshes. Keep the current split. Check independent texture compression and the cost of the fallback reserve on actual low-memory devices.

Build `device/reuse` input `66e0715bcd44b899817692feb9f3a37e7d60894a6981384baaceeb359cdb6f03` passed 152 Node tests and 35 bundled tests, types, lint, whitespace and the website's build verifier. Gallery checks decoded both slider images, moved the control, visited 60 video stops and checked 48 sunset pairs.

### Local texture compression on the 32 MiB tier

**Rationale.** The previous 2 GiB emulation had no free slots. Swapping the balance of coarse and fine pages hurt the worst regions. Tested the existing BC7 and ETC2 worker, which constructs a native compressed mip chain from the ordinary satellite response. This changes what stays in memory. It can increase network use because more detailed images fit.

Run `EARTH_PHOTO_MEMORY_GIB=2 EARTH_PREVIEW_URL=http://127.0.0.1:18362 node --env-file=../site/.env.development scripts/check-earth-photo-quality.cjs <new-output-directory>` and compare with `EARTH_PHOTO_CACHE=off`. The fixture now requests cloud-free startup, waits for the opening surface to disappear and canvas opacity to reach one, and checks coverage samples against the current meshes. Earlier runs exposed the opening globe and a partly faded frame at Garibaldi. Both failed the 2,000 reference pixel minimum. The threshold stays unchanged.

**Controlled comparison.** See `codec/gate.cjs`, `gate-amd.cjs` and the [local comparison slider](http://127.0.0.1:18285/#mobile). Chromium at 412 × 880 with DPR 2 and reported 2 GiB. Load the city, look at the v18 zoom stop and return, repeat. Wait for terrain and imagery then hold for 1.1 s each time. Numbers below are settled sample coverage. MB counts encoded imagery over all stops through the given point. These runs are on desktop CPUs. They do not measure phone heat or battery use.

| NVIDIA Vulkan run | Zoom 1 | Return 1 | Zoom 2 | Return 2 | First zoom MB | Total MB | Last cache MB |
| --- | --- | --- | --- | --- | --- | --- | --- |
| Off | 53% | 31% | 58% | 31% | 1.56 | 2.73 | 32.51 |
| 36 equivalent pages | 80% | 63% | 80% | 62% | 2.22 | 2.82 | 23.77 |
| 48 equivalent pages | 80% | 83% | 85% | 85% | 2.20 | 2.80 | 25.52 |
| Explicit BC7 | 80% | 79% | 85% | 87% | 2.30 | 2.86 | 27.70 |

The 48-page setting limits the budget calculation. The cache itself stays at 32 MiB. After reserving fallback and fade capacity, the planner can target up to 25 base and eight detail pages before rebalancing. The AMD integrated GPU exposed both codecs and reproduced the 80/83/85/85% automatic sequence. Explicit ETC2 reached 87% on the last return there. The NVIDIA driver exposed BC7 only. Explicit ETC2 on that driver fell back to ordinary imagery. Both codecs passed the separate native mip upload and CPU snapshot tests in Chromium and Firefox WebGL 1 with zero GL errors. See `codec/pages.log`.

| Supersampled reference SSIM | Off | 36 pages | 48 pages |
| --- | --- | --- | --- |
| Rainier | .950 | .950 | .950 |
| Manhattan | .327 | .327 | .816 |
| Campus Point | .935 | .966 | .952 |
| Garibaldi | .939 | .938 | .944 |

See `codec/native-repeat-off`, `native-repeat-capped`, `native-double` and their logs. The 48-page setting bought the Manhattan improvement at a real cost. The four separate cold views downloaded about 6.82 MB combined versus 5.05 MB with compression off. The street suite at the smaller 36-page limit improved Zurich and slightly lowered Manhattan. Texture compression is lossy even when all requested resolution levels fit. Desktop results do not establish the best automatic policy for actual phones.

**Integration.** The 48-page candidate only selects compression automatically on the 32 MiB tier with at least four logical processors, hardware rendering, no data-saver flag and either a reported 4g equivalent link or no effective type. Reported effective type is a speed category and cannot establish whether data is metered. Automatic use excludes the backdrop, alternative imagery sources and satellite levels below 13. The worker starts on demand. Use `texture_cache=off` to bypass, including through the embed. Explicit codec options keep their own existing behavior.

**Repeated navigation.** A 1440 × 900 city path with reported 2 GiB in `cadence/lowplain` and `cadence/lowdouble` had zero browser callback gaps over 33 ms across all six measured flights. Both warm-ups had one gap. CPU frame p95 went from 7.7/7.8/7.9 ms to 8.1/8.2/7.6 ms. Resource completions went from 49/44/43 to 37/42/42. See `cadence/low.py`. An interrupted first attempt at lowdouble has a separate partial log and is excluded. The phone-sized NVIDIA run needed 1.56 s to settle the first compressed zoom versus 0.66 s for uncompressed in one pair. The integrated GPU needed 1.46 s both ways. Settling time depends on fetches and has high variance. Budget for a higher first-load cost even when navigation is smooth.

The recording command accepts the same `EARTH_PHOTO_MEMORY_GIB` and `EARTH_PHOTO_CACHE` as the native-photo check. To rerun, use fresh output directories with the same Google capture linked at `city/google` in each. Set `EARTH_PREVIEW_URL` to the serving origin. Browser counters reset between flights. The imagery byte and compressed-page counters accumulate across the warm-up and repeated flights.

```sh
EARTH_PHOTO_MEMORY_GIB=2 EARTH_PHOTO_CACHE=off node scripts/record-earth-motion.cjs "$plain" city earth --profile
EARTH_PHOTO_MEMORY_GIB=2 node scripts/record-earth-motion.cjs "$candidate" city earth --profile
```

**Checks and remaining risks.** The integrated 48-page build `device/doublecache` has input hash `eec8e0db60ff392754aeca492e95ee253e83e0c5c49081909a531e5de84e6a84`. Tests passed for 154 Node cases, 35 bundled cases, types, lint, whitespace and site import. `codec/skip.cjs` observed no compression worker in orbital, 8 GiB, explicit off, save-data, 3g and two-core runs. Simulating a 503 on the encoder returned ordinary pages with zero imagery failures. The positive case started one worker and compressed 12 pages. The gallery check moved the small-cache slider and exercised 60 playback stops and 48 sunset pairs.

Repeating the native reference test through the shared settings in `codec/latest` yielded .950, .623, .959 and .938 supersampled SSIM respectively. The Manhattan difference is large enough to investigate. The first and second capped-at-48 runs both improved substantially over the .327 baseline. In `codec/repeated.jpg`, a visibly soft section remains on the repeat even though the measured mean missing levels were just .016. Diagnose the mismatch between terrain feedback and actual pixel resolution before drawing conclusions about full coverage. Keep the 48-page cap provisional pending real mobile checks.

### Steep camera angles · raster demand and worker concurrency

The Manhattan reference covers a patch in front of the target at 75° tilt. The level 17 meshes were often displaying level 14–15 imagery at the far side of the patch. In one trace all 58 feedback samples inside the reference had at least their requested level, yet the farthest row still sampled level 15. Direct inspection of the same footprint across source levels 14–17 shows a pronounced change in color and sharpness between 15 and 16 for these two blocks. See `feedback/source.cjs`, `49259.png`, `49260.png` and `read.py`. Source resolution varies geographically. A full coverage score means the planner's estimated demand is satisfied. It cannot measure source focus, contrast or agreement with a different mosaic.

**Experiments.** The shader's texture filtering allows up to 8× anisotropy. Previously the planner used at most 2× in settled close views. In the same 2 GiB landscape suite, 4× over all levels raised Manhattan supersampled SSIM to .874 but 8× lowered it to .649 and raised Campus Point imagery to 2.80 MB. Averaging page bytes across the whole cache also produced a poor Manhattan result of .327 in one trial. See `feedback/a4`, `a8`, `mean2-0`, and the `trial*`, `base*`, `limit*` reports. Browser routing probes used for these runs depend on the doublecache build's compiled names.

**Integrated change.** Use up to 4× for the base photo on a tilted surface. Stop the sharper estimate at the mesh's own image level and leave the 2× criterion for additional subregions. This changes demand by at most one zoom level and leaves the moving-camera estimate unchanged. The `feedback/scale.cjs` sweep checked 127,744 rotated and scaled footprints. On the automatically compressed low-memory path at zoom 13 and above, limit pending loads to the worker's four jobs. Bursts of eight could bypass the queue and consume the cache with ordinary RGBA pages. The same worker still serves explicit codec tests.

**Matched comparison.** The photo fixture now renders the four passes into the same canvas at one timestamp within one browser task. This removes opportunities for camera callbacks and terrain transitions between screenshots. Use `feedback/table.py` for the synchronized old/new pairs. The [interactive slider](http://127.0.0.1:18285/#grazing) also includes the supersampled reference. Scores are structural similarity within the native mask at 960 × 720. They measure satellite albedo only.

| Scene | Desktop previous → current | 2 GiB previous → current | Desktop imagery MB previous → current |
| --- | --- | --- | --- |
| Rainier | .976 → .976 | .957 → .950 | 1.78 → 1.82 |
| Manhattan | .788 → .924 | .816 → .874 | 2.31 → 2.55 |
| Campus Point | .948 → .970 | .946 → .968 | 2.21 → 2.55 |
| Garibaldi | .974 → .974 | .938 → .938 | 2.71 → 2.44 |

Six separate street stops matched to four decimal places on desktop. Changes stayed below .001 in the low-memory runs. Cold-load order still varies. In particular the Rainier loss on the small tier merits another pass. A zoom cycle repeated twice on the phone layout retained the 80/83/85/85% coverage sequence on NVIDIA and AMD. Final cache use fell from 25.52 to 23.07 MB and 32.16 to 20.27 MB respectively. The worker encoded 53 pages on each. NVIDIA transferred 2.90 MB versus 2.80 MB previously. AMD transferred 2.80 versus 2.84 MB. See `codec/grazing-gate*.log`.

Build `device/grazing` input `cd7ed688829f5dae7dbe32626a911446ef0e6c5c4e836fb871c5371037ca786f` passed 154 Node and 35 bundled tests, types, lint, whitespace and site verification. The gallery checked the new slider, 60 video stops and 48 sunset pairs. In `cadence/grazing`, repeated low-memory 1440 × 900 city flights had CPU frame p95 of 8.6, 7.0 and 7.4 ms, with zero callback gaps over 33 ms. Warm-up had one gap. Total encoded imagery through warm-up and three flights was 3.64 MB versus 11.61 in `cadence/lowfinal`. The former compressed only four additional images after warm-up versus 101 previously. Recheck cache turnover on different routes before generalizing from this one path.

### Keeping coarse and fine terrain images together

The Rainier route stayed above zoom 13, yet six level 11 images and twelve level 12 images occupied 25.2 MB of the 32 MiB cache at the end of a repeat. The viewer compressed imagery according to the image level while choosing the request budget according to the camera. Oblique views often use coarse imagery near the horizon. Changing the worker check to the camera zoom keeps those images compact too. The planner can also spend unused detail slots on sampled base meshes within the same total budget, reserving space for the root. Both changes target automatic compression on the small tier.

**Isolated probes.** Run `python flow.py diag z12diag alldiag` in `routes/`. The repeat movement loaded 65 images with the previous cutoff, 54 when including level 12 and 6 when including all eligible levels at close camera range. Mean coverage at the requested resolution was 56%, 80% and 81%. The probes sample asynchronously, one warm pass per configuration. Compression alone left the Rainier photo score near .949. Lending detail slots alone raised it to .975, but requested 39 images versus 33 at baseline. The combination kept the improvement. These exploratory runs use intercepted bundles and differ from the integrated profiles.

**Integrated build.** `device/fallback`, input `1f9da7a25f1494e4390d6b42a7eceac2b5defdc49e9c75a9576ba1a106b0bae2`. At 960 × 720 with 2 GiB reported memory, supersampled satellite similarity in `codec/native-sync-grazing` and `routes/verified` was .950 → .975 on Rainier, .938 → .973 on Garibaldi, .874 → .874 in Manhattan and .968 → .968 at Campus Point. Garibaldi used 1.62 MB versus 1.46 MB. The [ridge slider and repeat profiles](http://127.0.0.1:18285/#routes) show the upper slope and three routes.

The motion profiler now checks resident byte totals by level and counts Mapbox satellite resource entries during each movement. It discards URLs to avoid recording credentials. Encoded bytes include startup, camera resets and settle times. They count imagery processed by Earth, including browser cache hits. The per-level load counts exclude settle times. Reproduce using `bash "$OUT/routes/run" another/18364/peak another/18364/coast another/18364/city` with the built viewer on port 18364 and OUT set to the absolute research directory.

| Route, 1440 × 900 | Previous MB → new MB across all four flights | Warm satellite loads during gestures | Warm CPU frame p95, ms | Warm callback gaps over 33 ms |
| --- | --- | --- | --- | --- |
| Rainier | 14.04 → 6.26 | 12, 13, 13 | 6.5, 6.4, 8.9 | 0 |
| Campus Point | 4.20 → 4.86 | 41, 44, 47 | 4.5, 3.7, 3.3 | 0 |
| Manhattan | 3.64 → 3.66 | 12, 0, 1 | 8.2, 7.0, 8.4 | 0 |

Manhattan had one callback gap above 33 ms on startup. The coast used 1.24 MB on its first flight versus 1.45 previously but got progressively more expensive on repeat. These are single sequences on a desktop GPU using a simulated memory tier. Run `python stats.py` and `python graph.py` under `routes/` to review. The integrated build passed 155 Node and 35 bundled tests, types, lint, whitespace and site import verification.

**Color follow-up.** Run `uv run distribution.py` in `routes/`. Each image is split into three horizontal strips, then into four groups by luminance within each strip. In the middle strip the median tilted-view blue difference from Maps was +28 levels for the darkest quarter of Midtown, −49 on the coast and +55 on Rainier. The brightest quarter measured −4, −17 and −20 respectively. These are distributions within each image, not tracked surface points. The result motivates separate shadow, haze and water experiments.

### Small coastal images

The 8,000 byte cutoff was a poor predictor of uniform color. Small photos containing subtle water variations skipped the worker, failed exact uniform detection and occupied a full 1.4 MB each. The warm coastal flight in `routes/t8000` ended with 18 of these large textures in cache. Compare the experimental thresholds with `python sizes.py` in `routes/`. With the cutoff at 8,000, 4,000, 2,000 and zero bytes, warm image loads were 44, 36, 3 and 2 respectively. Mean coverage at the target resolution went from 87% to 91%. These probes changed the uniform screening threshold as well, so they could lose the efficient one-pixel water representation.

**Integrated follow-up.** Build `device/inlets`, input `e954adee15ea0488dd43a07a9c9ef3ae86f516dfc0ca29321bd611166786f5c8`. Keep the inexpensive path for small images before the worker starts. Once active, feed it small images too. Use the same exact RGBA check in both threads and let solid colors reach the existing one-pixel path. Skip the canvas readback for compressed textures. The browser check in `routes/solid.cjs` sent three 512 × 512 PNGs under 8 KB to each of the built BC7 and ETC2 workers. Solid blue and a transparent pixel returned bitmaps. Adding a single bright pixel returned a compressed chain, 349,552 bytes in BC7 or 174,776 in ETC2. All four low-memory landscape scores held to three decimal places in `routes/inlets-photo`.

The integrated Campus Point profile used 1.22 MB on startup and 1.27 MB cumulatively across four flights, down from 4.86 MB on fallback and 4.20 MB on grazing. Warm movements loaded 2, 0 and 1 satellite images. Cache use settled at 21 MiB. CPU frame p95 was 3.6, 3.6 and 3.3 ms. No interval exceeded 33 ms. Only the coastal sequence was profiled again after the small-image follow-up. See the pink line in the gallery and `routes/inlets/coast/earth/profile.json`.

The final run passed 156 Node and 35 bundled tests, type checks, lint, site import and whitespace checks. The orbit, desktop, opt-out, data saver, slow connection and two-core checks avoided the worker. Missing WASM fell back to ordinary textures. The eligible close view compressed 22 images. Device memory was emulated. Recheck on mobile hardware before inferring battery impact.

**Other routes on inlets.** Ran the remaining two profiles and extended the [chart](http://127.0.0.1:18285/#routes). The cumulative totals were 3.67 MB in Manhattan and 6.61 MB at Rainier, versus 3.66 and 6.26 on fallback. Warm satellite loads were 3 / 0 / 1 and 14 / 13 / 21 respectively. In Manhattan there was one gap over 33 ms on startup. None of the six warm movements had one. The mountain difference of 0.35 MB appears mostly on the last pass. The small-image change is primarily useful on the coast. See `routes/inlets` and `routes/inspect-inlets.py`.

### Daylight at street, city and mountain scales

The [haze and color sliders](http://127.0.0.1:18285/#daylight) use fixed camera crops. Evidence is in `lightmix/`. The Google frames come from the existing Maps recordings at 2.4 seconds after the first input. The captures have different seasons, building geometry, camera paths and light directions. Color error in these crops is a diagnostic, not a physical measurement of reflectance.

**Separating the causes.** `variants.cjs` injected switches for haze, glass and ambient lighting into the building shader on the inlets build. At the same camera it also isolated roofs, lit walls and shaded walls. Run `uv run analyze.py probe`. In the 2.58 km tilted Midtown view the shaded-wall sample was small (1,258 pixels). Disabling haze reduced mean RGB by 7, 13 and 26 levels. Removing reflected window light reduced them by 12, 12 and 10. In Chicago, 642,098 shaded wall pixels showed reductions of 3, 7 and 14 versus 7, 8 and 7 respectively. At street level haze contributed only one blue level. Avoid recoloring every window.

**Distance response.** The extinction-based gain approached the sky multiplier of eight at short distances. Tested a distance-only taper, a milder taper and lower extinction threshold across ten poses in `light.cjs`. That older fixture omitted automatic water reflections. Compare the site configuration separately using `site.cjs` and `uv run site.py`. At Campus Point the old fixture had mean absolute RGB error of 43.9 versus 25.3 with the correct viewer settings before changing the shader. Reducing nearby haze without retuning the water raised this to 29.7 in one trial.

The chosen treatment keeps the surface gain for short daylight paths into the ground. It uses the existing angular weight and fades to the previous equation between 3 and 18 km from the eye. It leaves orbital views, distant mountains, horizontal sightlines and night unchanged. The 1440 × 900 tilted Midtown still improved from 38.1 to 37.4 mean absolute RGB error. The darkest quarter's blue excess dropped from 32 to 18 levels. Brightest-quarter blue was already 7 levels low and is now 15 low. The 18.7 km summit crop stayed at 45.6. Atmospheric gain remains an artistic approximation. The reference snow cover still differs substantially.

**Water trials.** With the site's automatic reflections, `water.cjs` and `curve.cjs` tried five blue-green responses. Constant stronger backscatter improved Campus Point but raised mean blue at Waikiki from 173 to 194. Instead use less additional light in already-bright photographs. The compiled result averaged 173 at Waikiki and 121 versus 108 in Zürich. This uses source color as a proxy for water clarity. It does not estimate depth or sediment concentration.

Inspection of the first build found a rectangular lagoon artifact. In `lightmix/inspect.cjs`, bypass lighting and sample the source. A four-level variation in dark water changed the sign of the blue-green excess, triggering a 32-level step after relighting. In `edge.cjs`, the four smooth, relative, narrow and rational treatments produced maximum steps of 5, 13, 20 and 26 levels at that edge. The earlier inlets build measured 16. Keep the first treatment, a smooth weight between .004 and .019 in linear color. It costs no extra texture fetch and is continuous as the image changes. Run `uv run check.py` inside `lightmix/` to assert both the fixed edge and the errors against the Maps still. The water-mask error fell from 23.10 to 16.66. The stronger rejected treatment had scored 14.81 despite the visible artifact. The edge check covers one known region. Other weakly saturated water may lose color.

**Three matched flights.** The latest [gallery](http://127.0.0.1:18285/) uses v21. The selector also retains the earlier city v19 and terrain v13 films. V20 is the rejected lagoon version. The profiler now records mean RGB per brightness quartile for each renderer in `summary.json` and `summary-by-input.json`. Sort cropped pixels stably by luma within each image. Check that weighting the four groups recovers the full-crop RGB mean. This separates highlight and shadow differences without assuming point correspondence. Both versions of the film showed the same errors to two decimals at these settled stops. The pictures differ during transitions.

| Mean absolute RGB error, earlier → v21 | Overhead | Tilt | Pan | Zoom in | Return |
| --- | --- | --- | --- | --- | --- |
| Midtown | 35.68 → 36.77 | 37.69 → 37.02 | 38.51 → 37.98 | 40.96 → 41.29 | 39.09 → 38.53 |
| Campus Point | 22.81 → 17.95 | 25.75 → 21.09 | 31.93 → 30.91 | 37.88 → 39.26 | 32.20 → 31.43 |
| Rainier | 44.84 → 44.84 | 45.11 → 45.10 | 41.83 → 42.32 | 41.83 → 41.55 | 42.27 → 42.75 |

Earlier films predate several changes to imagery selection and camera movement. Do not attribute every difference to lighting. Maximum measured input skew was 31.0, 18.3 and 20.6 ms respectively. All three recorded Earth flights had zero animation callback intervals above 33 ms, with p95 at 16.7–16.8 ms. The desktop run gives no estimate of mobile battery use.

**Verification.** `device/chroma` input `04c828ca6baad989d296618c5a84e1139a067f864d3bf7022e0af0288c95f3ee` passed 156 Node and 35 bundled tests, types, lint, whitespace and site import verification. Firefox WebGL 1 settled at the coast, moonlit ocean and inlet with zero failed programs. `competitors/daylight.cjs` checked four new sliders, 75 video stops across five versions or alignments and 48 sunset pairs. The v21 pan measurements were 313 versus Google's 316 pixels at Rainier, 307 versus 311 at Campus Point and 273 versus 252 in Midtown. Check the remaining city offset independently of the color improvements.

### Mountain contrast and snow detail

See the [eight views at three solar dates](http://127.0.0.1:18285/#landscapes). The camera and satellite source stay fixed. Changing the solar date does not change the snowline. Files are under `relief/`. Run `uv run final.py` there to verify the two build hashes and the 48 settled frames before measuring. Run `uv run measure.py 18367-12 18369-12` to compare the Rainier crops against Google. The camera nearest the summit in this still test uses a rounded target height. Use the films to assess navigation.

**Isolation.** `probe.cjs` inserts a temporary terrain diagnostic in the browser. Each pass renders at the same instant within a browser task. In `layers/`, forcing direct integration in place of the atmospheric lookup changed the tilted summit error from 45.6 to 45.5. Removing extinction and airlight brought it to 43.5. Drawing only the unlit source photo scored 39.4. It also revealed how much more snow the photograph in Maps contained. The earlier probing scripts initially selected port 18365 despite an environment override. Treat those runs as exploratory only. The measured before/after runs below assert the served manifest hashes against the intended builds.

**Shading.** The fixed northwest relief term was scaling a display-referred photograph before inverting the filmic curve. A small lighting change near white could therefore yield a large radiance change. Move relief after the inverse, reduce its strength in satellite mode and retain the full cartographic control. Add a bounded brightness adjustment to compensate for contrast lost in distant imagery. Daylight weighting rises smoothly over 3–18 km and falls over 45–130 km. Reduce added atmospheric light using that weight and the existing downward angle factor. A uniform reduction made the distant horizon unnaturally sharp. No new texture fetch, GPU pass, incoming data or service is required. The adjustment is an empirical display choice.

**Highlight guard.** Initial trials in `06/` made the bright Icelandic glacier region look uniformly white. Counting only pixels with all channels at 255 missed partial saturation. Direct RGB checks on the first compiled build found 72.7% of the bright glacier mask had at least one saturated channel in June versus 58.9% previously. A source-color fade helped Iceland but still clipped 26% of the closer June Rainier mask. Compared three smooth shoulders in `k06` and `k12`. The final shader scales all three channels together above a peak linear radiance of 4, approaching 6.4 before display clipping at approximately 7.24. A lower threshold softened bright detail.

The mask is computed from unlit imagery above 217 luma. If fewer than 3% of the pixels qualify, skip the saturation test. For each remaining image `final.py` asserts fewer than 0.1% of the selected pixels reach 255 in any channel. Across the June glacier, the earlier build hit the limit on 58.9% of the mask and alpine on 0.0% rounded to two decimals. On the June Rainier zoom the same measure went from 38.1% to 0.0%. Mean brightness there changed from 246.9 to 246.3 and mean absolute Laplacian from 9.2 to 8.9. This small loss of edge strength in the brightest pixels warrants another look if more detailed snow imagery becomes available. Unclipped output cannot recover texture lost in a source image.

**Replaying the date.** The renderer sets local noon relative to the current UTC day. `record-earth-motion.cjs` now pins the default Earth calendar date to December 16, 2026 and validates solar declination against the ephemeris. It records `solarDate` in Earth captures and profiles. A failed experiment with Playwright's fixed clock set `performance.timeOrigin` to −1. This broke the check that the CDP video brackets all measured inputs. The recorder now overrides only zero-argument Date construction in the Earth page, leaving animation callbacks, elapsed times and Google unchanged. `diff-earth-motion.py` adds `percent_at_255_rgb` at every stop. Those percentages include JPEG quantization. The lossless images measured above are preferable for diagnosing clipping.

**Integrated film.** V24 uses the alpine build. V21 is still selectable in the [player](http://127.0.0.1:18285/). V23 is the intermediate build and v22 is the incomplete clock experiment. The average of the five stop errors at Rainier went from 43.31 to 37.92. At the pan stop, edge strength rose from 12.98 to 14.97 compared to Google's 39.93. The smaller error does not mean this matches Google's spatial detail.

| Stop | Earlier Rainier | Alpine Rainier | Earlier Midtown | Alpine Midtown | Earlier coast | Alpine coast |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Overhead | 44.84 | 43.06 | 36.77 | 36.53 | 17.95 | 17.97 |
| Tilt | 45.10 | 40.43 | 37.02 | 37.02 | 21.09 | 21.11 |
| Pan | 42.32 | 34.27 | 37.98 | 38.42 | 30.91 | 31.01 |
| Zoom in | 41.55 | 36.98 | 41.29 | 41.62 | 39.26 | 39.40 |
| Return | 42.75 | 34.85 | 38.53 | 39.07 | 31.43 | 31.53 |

Across these recordings, the average error in Manhattan increased by 0.21 and on the coast by 0.08. All three new recordings had zero animation callback gaps over 33 ms and a p95 of 16.7–16.8 ms. The largest difference in event timing was 35.2 ms in the coast film. Camera motion, asynchronous streaming and lighting can all affect the comparison.

**Final checks.** Alpine input `7cfd0e5043c8e479490650202f793fb87c8466725af7f8c5802864825e9efcd9` passed 156 Node and 35 bundled tests, type checking, lint, site import verification and whitespace checks. The WebGL 1 program checks covered 8–32 texture units. Four Firefox background poses produced zero pixel differences against the chroma build. `competitors/landscape.cjs` checked 90 playback stops across three routes and six version/alignment choices, four daylight image pairs, 24 landscape pairs and 48 sunset pairs. `relief/ramp.py` checked 66 strictly increasing grayscale responses with 65,537 input levels each, including unchanged radiance below the shoulder. That analytic check is separate from the compiled shader checks on the actual scenes.

**Unrecorded Rainier performance.** Run `python perf.py` in `relief/`. The matching profile directories are `routes/control` (chroma) and `routes/mountain` (alpine). Both used a 1440 × 900 desktop browser reporting 2 GiB of device memory. Each did one startup and three warm flights. Taking the median of each warm-run statistic, CPU frame median stayed at 2.1 ms, CPU p95 went from 6.7 to 6.3 ms, GPU median went from 1.218 to 1.311 ms, and GPU p95 went from 3.949 to 4.175 ms. Both ended at 31.75 MiB of cached image data and recorded zero callback gaps over 33 ms. Imagery processed was 6.49 versus 6.43 MB. The GPU increase is a cost to watch. These short runs have overlapping timing distributions and do not establish a stable percentage slowdown.

### 32 km atmospheric transition · 12:15 UTC

The full viewer caches finite-distance scattering below 32 km, out to 192 km. Its elevation samples clustered around the local horizontal even when distant terrain lay several degrees below it. The result was a set of colored bands when the viewer switched to direct integration. At 31,999 m I rendered the same terrain twice in one animation tick, forcing direct integration for the control. At dawn over Rainier the 155–192 km band averaged 5.0 RGB levels of error and 6.96% of its pixels exceeded eight. The same test looking straight down averaged just 0.36 across the full frame.

I tried blending both paths through the last 3 km of altitude and 36 km of distance. This nearly removed error at the boundary but ran both shaders' calculations in that band. The accepted alternative keeps the existing 128 × 384 texture and redistributes the elevation samples around the estimated direction to sea level at each distance. The first version reduced distant dawn error to 0.60 with a maximum of 2. The final version shares the height from the most recent atlas update between the writer and reader so a small move cannot shift just one. Survey shading now respects the same range limit as terrain.

**Repeatable check.** Run `node scripts/check-earth-visual-motion.cjs OUTPUT_DIR` against each preview. The new haze flight crosses 32 km twice. Mean absolute channel change at each crossing fell from 1.140 and 1.146 to 0.205 and 0.211 at 864 × 576. The previous build failed only this check. The candidate passed all six routes. The camera altitude in each frame verifies both crossings.

Separate 1440 × 900 December flights used 24 poses five metres apart per view. Values below measure the change across the boundary, including camera motion. RGB units are on a 0–255 scale. The percentages count pixels whose mean channel change exceeded three.

| View | Clear before | Clear after | Pixels above three before → after | Cumulus after |
| --- | ---: | ---: | ---: | ---: |
| Pacific | 1.417 | 0.273 | 20.641% → 0.001% | 0.192 |
| Rainier dawn | 0.707 | 0.226 | 5.118% → 0.023% | 0.123 |
| Rainier slope | 0.600 | 0.439 | 0.505% → 0.430% | 0.340 |

The nimbostratus preset obscured nearly all terrain, so I repeated the cloudy pass with broken cumulus. At dawn those clouds still showed rows of similar domes. Keep `aerial/airshift-fly-9/dawn/11.png` for the cloud pass. The local [transition video](http://127.0.0.1:18285/#haze) pairs both Earth builds with 16× frame differences. It plays the individual captures forward and backward at 10 fps. The separate automated test actually flew both ways. Evidence under `aerial/` includes trial shaders, flight frames, reports and the video generator.

Build `airshift` input `623b5a5dd00fe1701af9900883f9f689bba540874989afdf86a89cd763145032` passed import verification, 156 Node and 35 bundled tests, type checking, lint and Firefox sampler checks. All four Firefox WebGL 1 orbital background comparisons matched the preceding build exactly.

Warm peak replay with the same 2 GiB memory override (`routes/airshift` versus `routes/mountain`) recorded no gaps over 33 ms in either build and the same 31.75 MiB image cache. The median of three CPU p95 times changed from 6.3 to 6.4 ms. GPU p95 changed from 4.175 to 3.370 ms, with a 1.26–4.56 ms spread across candidate runs. Video processing overlapped part of the replay. The timing variation precludes a speedup claim.

### Cloud silhouettes · 12:24 UTC

The 32 km dawn flight exposed a second problem. Each forced cumulus cloud used the same nearest-cell field for its width and height, producing a row of similar domes. Inspect the [11 matched views](http://127.0.0.1:18285/#billows) or the local captures under `aerial/{airshift,cumuli}-fly-9` and `towers/{airshift,banks}-live`.

**Cumulus.** Trial shaders are in `towers/tests.json` and `next.json`. The first pass reduced the repeated pattern but raised mean column opacity at 80 km from 0.405 to 0.505. The accepted version (`scattered`) mixes the existing broad moisture, nearest-cell and smaller lobe channels with different weights for the outline and tower height. It needs no new texture reads. The low-cost shadow approximation uses the same footprint and advection height. This changes preset 9 and cumulus selected by the forecast, leaving storm towers alone. The four-location GPU probe at 80 km measured 0.415 opacity and the share of columns above half opacity stayed at 43.3%. At 10 km the share fell from 36.8% to 34.7%.

The permanent `scripts/check-earth-cloud-repetition.cjs` fixture now also checks cumulus opacity and correlation with individual nearest-cell seeds. At 3 km, correlation fell from 0.744 to 0.375 on both Chromium and Firefox WebGL 1. Correlation is a measure of dependence on one noise field, not a realism score. In the December flights, the revised 32 km crossing changed by 0.123, 0.193 and 0.373 levels for dawn, water and slope respectively. The low camera looking through clouds still shows wavy bands in `towers/airshift2/low-scattered.png`.

**Automatic historical layer.** A separate shader uses the coverage raster and interpolates columns along the camera ray. I compared three alternate silhouettes and then isolated the effect of the footprint in eight regions. For broken decks the accepted shader fades the small lobes as the projected pixel footprint grows. Solid fronts and the global coverage raster stay intact. Six 32-frame pans at 0.03° per frame measured 0.181 → 0.184 levels of mean red-channel deviation from the mean of neighboring frames and 1.975 → 2.010 levels of horizontal detail at 720 × 450. The smoother alternative without the small lobes lost about 5% of that detail. See `towers/{pan.cjs,cumuli-pan.log,quantify.py}`. These tests include expected camera motion.

Build `banks` input `cb70d70ae1f654004d5de3aeedcaabda67308eb36d8325973ff225ee9b78aeb7` passed 156 Node and 35 bundled tests, lint, type checking, import verification, the six-route motion test, and cloud checks in Chromium Vulkan, Firefox WebGL 1 and Chromium without depth textures. Across three automatic descent comparisons the lowest correlation was 0.824 and the largest mean opacity change was 0.032. These are renderer tests. No live forecast accuracy or physical phone performance is inferred.

### Resolving cloud columns during a pan · 12:29 UTC

A South Pacific crop exposed a second sampling problem. At 142 km range the automatic layer interpolated weather samples roughly 2 km apart. Compare `towers/compare.jpg` clockwise from the upper left for 2 km, 1.45 km, direct and 1 km. The direct reference evaluates density at the ray marcher samples, so it still has finite resolution. Across eight regions the 2 km, 1.45 km and 1 km variants differed from it by 2.229, 1.408 and 0.941 mean grayscale levels. A 1 km branch for high quality produced the predicted result in the integrated viewer. Average GPU time over four oblique views increased from 2.233 to 2.314 ms.

A test without the interpolation code was slightly faster than the denser cache. The previous transition computed the cached approximation as well as direct density below 110 km and blended the two. Direct evaluation avoids that duplicate work on high quality. The first implementation chose between paths at runtime. The accepted implementation lets the shader compiler remove the column cache for the 64-step regional shader. It retains the low and balanced versions, the capped background path, the orbital merge and the regional lighting correction. Enabling high quality from another quality can compile a different program.

Three runs of the packaged renderer used identical 100-frame yaw paths at 1440 × 900. Values are median cloud-volume GPU milliseconds on a desktop RTX 5070 Ti, with 16–17 timer samples per cell. Other checks were running during some recordings.

| Scene | 2 km columns | Runtime choice | Compiled choice |
| --- | ---: | ---: | ---: |
| South Pacific, 260 km range, 77° | 2.060 | 2.318 | 1.978 |
| South Pacific, 72 km overhead | 3.711 | 2.879 | 2.429 |
| South Pacific, 940 km | 1.353 | 1.486 | 1.061 |
| South Pacific, 142 km | 2.314 | 2.679 | 2.335 |
| California, 142 km | 2.240 | 2.561 | 2.233 |
| Hawaii, 142 km | 2.275 | 2.569 | 2.253 |

Evidence in `towers/` includes `spacing.json`, `error.py`, `quality.py` and the three `*-cost.log` files. The six yaw tests with the direct shader measured 0.182 levels of temporal deviation versus 0.184 with the 2 km cache. Detail rose from 2.010 to 2.059. A US startup pose did not settle at its requested range, so I excluded it from timing results.

The accepted `cloudfast` build has input hash `cc19ace5c13b7488e100f4f5104fd8ac5ee2e5b3f7be20ede94efed1cb8bdf9d`. Its eight automatic captures matched the direct experiment exactly in grayscale and now supply the right side of the dashboard. I checked all 22 image loads and keyboard control in Chromium. The preset captures use the earlier `cumuli` build. Only the automatic layer changed afterward.

I found the pan test was setting a fixed pose inside its helper. It now runs and verifies two distinct cameras and step counts. The map can retarget to loaded bathymetry, so the check accepts 0.1° of variation. Translating the render viewport three physical pixels and comparing the same rays gave RMS opacity errors of 0.030 (Chromium) and 0.023 (Firefox WebGL 1) over the high-quality South Pacific scene. Balanced North Atlantic errors were 0.064 and 0.195 levels respectively. This isolates screen-locked artifacts. It does not cover changing angle or altitude, which the separate yaw and boundary tests exercise.

`towers/fast.log` and `fast-verify.log` record the three cloud configurations, local depth comparison, six integrated motion routes, all 191 unit tests, type check, lint and site import verification. Four Firefox WebGL 1 blog views matched the pre-cloud-change build pixel for pixel. The new path still needs integrated and mobile GPU timing and a closer look at the low-altitude bands noted above.

## Dec 16 · Cumulus self-shadowing and 4K navigation

Build `device/airfinal` input `24bed5405b274b6a5166de49ebc18bdfbbfe297a21321ca4ffb6b48274ddb6ec`. Local comparison at http://127.0.0.1:18285/#rims. The earlier cloudfast shader sampled sunlight at two weighted positions. Across gaps in broken cumulus, those positions move through empty space. Even 16 probes at those positions left contour bands. Integrating six sunward probes at each occupied ray step reduced the problem but cost too much for the main viewer. Use that variant as a numerical reference only. Its extinction is approximate.

The revised cumulus preset uses the local density already accumulated along the ray and shorter shadow probes. It fades the correction with distance and viewing angle. The automatic weather and blog paths keep their existing cost. Grayscale mean absolute differences to the expensive version on 960 × 600 frames follow. Inspect the actual images as smoothness alone can reduce this error.

| Camera | Previous | Built |
| --- | ---: | ---: |
| Pacific high | 6.68 | 4.62 |
| Pacific low | 8.66 | 4.70 |
| Deck | 11.97 | 4.75 |
| Close | 5.38 | 3.39 |
| Open ocean | 3.39 | 2.81 |
| Below | 2.23 | 2.04 |
| Rainier | 3.07 | 2.51 |
| Dawn | 2.37 | 2.37 |

Evidence in `rims/{cloudfast-chosen,airfinal-built,cloudfast-volume}`, `final.jpg`, `uv run final.py built` and eight gallery pairs. Faint contours remain. A diagonal boundary over open water deserves a separate cloud-off test.

### Integrated graphics

Chromium gl-egl on the integrated Radeon, 3840 × 2160, 0.075° yaw per animation callback, automatic clouds. The overhead Pacific view uses 72 km camera range. The second view uses 142 km with 48° tilt. A separate diagnostic forcing readback at 1440 × 900 took roughly 128 ms for high clouds overhead, 72 ms balanced, 31 ms low and 19 ms off. Readback measures whole frames and adds synchronization cost.

The old 90-callback overhead replay spent 13.16 s in motion with a 10.76 s gap. Scaling alone still left a 12 s gap. The full viewer now polls WebGL 2 fences without blocking and limits outstanding scheduled draws to two. Latest camera state wins. Synchronous rendering, WebGL 1 and blog scheduling bypass this. Scene resolution scales cloud pixels after the cap. Missing GPU results fall back to cadence and three severe recent GPU readings let the controller downshift sooner. The direct no-depth path also computes its ray footprint at the scaled size.

| Callbacks | View | Earlier queue limit only¹ | Revised draws | Revised moving time | Longest interval |
| ---: | --- | ---: | ---: | ---: | ---: |
| 90 | Overhead | 9 | 18 | 1.745 s | 210 ms |
| 90 | Tilt | 8 | 17 | 1.738 s | 263 ms |
| 330 | Overhead | 53 | 78 | 5.546 s | 211 ms |
| 330 | Tilt | 66 | 67 | 5.606 s | 262 ms |

¹ The bounded build already included scaled targets and waited for fresh slow timings. The final build also uses recent results. Moving draw counts come from didrender, not display presentation. All four restored the 997 px cloud target at rest. Integrated 4K still falls short of 30 fps. See `rims/{matched,real,scales.py}`. Exclude the concurrent cloudfast tilt and navscale-fence runs.

158 Node and 35 bundled tests, type checks, lint, site import verification and motion checks passed. Context loss cleared two fences, rendering resumed for twelve draws and disposal released both outstanding fences. The two lifecycle cycles left no intervals, controls or geometries. Four blog views had zero channel differences from cloudfast. No physical phone measurement.

## Dec 16 · Repeated Maps comparison after frame scheduling changes

Chromium Vulkan, Firefox WebGL 1 and the no-depth variant passed the cloud checks. The three Maps replays intentionally turn clouds off. Use the eight separate lighting comparisons for that layer.

The latest gallery selection at http://127.0.0.1:18285/ uses `competitors/v25` and the same Maps recordings as v24. Each of the three new Earth movies has elapsed-time and event-aligned comparisons. The browser test loaded all six new movies, the previous three and all five inspection stops. The eight pairs in the separate cloud slider decoded with alternating left reference and keyboard operation.

The new `max_capture_gap_ms` statistic uses delivered drag boundaries and the two wheel pairs through 400 ms after the second event in each pair. Include only the part of an interval inside the gesture. Both films report original timing. Older summaries measured tilt over a nominal 1200 ms and excluded boundary gaps. The recorder requests every second frame, and a static picture may generate no frame. These numbers cannot establish GPU throughput, display refresh or input latency.

| View | Longest tilt interval | Pan | Zoom | Reverse | Tracked travel, px | Worst input skew |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Campus Point | 63 / 121 | 81 / 39 | 37 / 39 | 40 / 35 | 311 / 302 | 18 ms |
| Manhattan | 76 / 66 | 70 / 36 | 38 / 36 | 39 / 51 | 252 / 273 | 47 ms |
| Rainier | 93 / 68 | 55 / 36 | 38 / 42 | 38 / 47 | 316 / 315 | 14 ms |

Pairs are Google / Earth in ms except travel. Browser callback p95 stayed at 16.7–16.8 ms throughout. Photos in `v25/poses.jpg` and mid-pan frames in `v25/frames.jpg`. At Campus Point, the aerial source has strong dark patches just offshore. Water in the lagoon is nearly black. At Manhattan the tan and blue walls are conspicuous. Three of five city stops lack enough inliers to compare geometry. Rainier's tracked motion is close, with different snow and forest coverage. Avoid globally adjusting drag sensitivity to match one track.

The Earth-only `--profile` path now retains `timeline.draws` in milliseconds relative to the same origin as inputs and callbacks. This records the end of map rendering on the CPU. GPU completion and display presentation can lag behind.

**Checking the 121 ms coastal gap.** Replayed the 1200 ms tilt without recording in Chromium Vulkan. The first run produced 70 draws with a 45.5 ms maximum gap. All nine warm trials produced 71. Alternating the fence limit in pairs gave median worst intervals of 29.7 ms on (four runs) and 30.2 ms off (five). A separate complete profile produced 70 tilt draws with a 42.8 ms maximum in its first pass and 71 draws with 28.9–29.5 ms maxima in its next three. The 121 ms interval in the film did not reproduce in CPU submission times. Keep the capture and investigate compositor timing if it recurs. See `v25/{tilt.json,drawstats.py,coast/earth/profile.json}`.

## Dec 16 · Daylight in dark water and progressive tile fades

Build `device/shoalfade` input `23de227512f018cabf8dad7396d1915c2064388ed4838261e490dd512dd7f72e`. Inspect [twelve local pairs](http://127.0.0.1:18285/#water), [elapsed-time film](http://127.0.0.1:18285/v27/coast/compare.mp4) and [aligned film](http://127.0.0.1:18285/v27/coast/compare-by-input.mp4). Keep these captures local. The still pairs compare airfinal and shoal. The final coast film adds the fade correction.

The mapped shoreline correctly included the dark UCSB lagoon. A shader probe found green aerial pixels with too little blue to trigger the existing clear-water term. Kelp and acquisition seams were visible in source photos too. The trials in `lagoon/options.json` included a thresholded blend that introduced a second dark band and an additive shelf treatment that overbrightened clear offshore water. Keep a diffuse daylight contribution in dark, weakly blue mapped water. Fade it away for warm sediment, bright photographs and high blue-green excess. The terrain shader uses existing samples and sun attenuation. No new network input or texture lookup. This is approximate scattering, without measured turbidity or bathymetry.

On the mask interior the mean absolute color error to the Google still dropped from 16.46 to 11.43 per channel. The known compressed lagoon boundary peaked at four levels versus five. The open-water patch changed by one red level. A 120 × 100 px central patch on the Mississippi stayed at RGB (105,95,81) and on the Thames at (89,88,78). Dubai showed a large change from nearly black to light blue. Verify it against a photograph before assuming local accuracy. Evidence in `lagoon/{view.jpg,diag.jpg,measure.py,still.py,dubai.jpg}`. The Dubai camera was corrected after the first trial. Use only base and built for that pair.

**Transition defect.** Confidence in the shoreline used the mask multiplied by temporal and zoom fades. Lighting switched on late because confidence rises between .75 and 1. The shader now takes confidence from spatial coverage and applies fading once to the final radiance. Sweep the existing uniforms over 20 equal time steps on settled cameras with `lagoon/fade.cjs`. Peak absolute mean frame changes on the 144 × 90 downsample follow.

| Camera | Previous | Revised |
| --- | ---: | ---: |
| Campus Point | 12.40 | 3.30 |
| Dubai | 10.73 | 2.91 |
| Lagoon close | 3.24 | 1.05 |
| Waikiki | 8.45 | 2.24 |

The new green and sediment cases run with `node scripts/check-earth-water-reflections.cjs OUTPUT coastal chromium 960x620 green,sediment`. The old shader failed with green RGB (40,57,41). Color alone passed that check and failed the fade check with blue 43,45,115 at start, midpoint and finish. The final build measured 43,84,115. Chromium Vulkan and Firefox WebGL 1 passed both checks and the coast camera. Chromium also passed moon and shoreline ablation. The six motion routes, 158 Node tests, 35 bundled tests, types, lint, whitespace, build manifest and consumer verification passed.

**Same Google footage, fresh Earth capture.** See `competitors/v27/zoom.jpg` for the closest stop. Mean absolute RGB differences over the measurement region and after registration inside each landmark hull follow. Maximum input timing difference was 16.9 ms in v27. Colored lighting and camera offsets both contribute to the results.

| Stop | v25 | v27 | Registered v25 | Registered v27 |
| --- | ---: | ---: | ---: | ---: |
| Overhead | 17.95 | 14.68 | 31.14 | 24.86 |
| Tilt | 21.12 | 17.22 | 33.86 | 26.15 |
| Pan | 30.86 | 25.88 | 35.12 | 28.96 |
| Zoom | 38.86 | 32.46 | 35.45 | 27.49 |
| Return | 31.40 | 26.20 | 34.97 | 29.16 |

Remaining differences include green lagoon tint, kelp, more visible photographic seams and dry land color. Don't infer water depth or coast geometry from the color metric.

## Dec 16 · Daylight façades under motion

Build `device/facade` input `d08183348d10c13cbd6fccd7be919106b25ec6f3c06b1b19ff49526885d9ba99`. Compare [eight pairs](http://127.0.0.1:18285/#materials), [elapsed](http://127.0.0.1:18285/v28/city/compare.mp4) and [input aligned](http://127.0.0.1:18285/v28/city/compare-by-input.mp4). The gallery retains v25. Local evidence is in `bays/` and `competitors/v28/`. Manhattan's most frequent glass tint in the first tilt was RGB 90,129,160. Glazed walls covered 19% and other walls 35% in the measurement crop. The palette alone cannot explain all of the appearance. See `uv run stats.py tilt city street` and the family, tint and illumination probes in `layers/`.

**Trials.** The first treatment combined horizontal bands and vertical piers. It raised edge strength but made an artificial grid. A vertical-only treatment with variable spacing kept the openings distinct. Filter the projected width with the intersection of a pixel and the nearest pier, then subtract its mean coverage. The term goes to zero before the footprint can overlap two piers. `python angle.py` checked 28 width and spacing combinations. Diffuse fill reduces the saturation of painted walls and downward glass reflections take a warmer tint. Existing tagged colors, lights, geometry, grouping and textures supply the inputs. This approximates nearby materials without sampling actual neighboring façades. Compare `diag.jpg`, `pier.jpg`, `palette.jpg`, `result.jpg` and `control.jpg`. The matched midnight pair was pixel identical.

**Filtering.** A one-pixel filter initially increased the close Manhattan temporal second difference from 3.13 to 3.55 levels. Widening only the piers to 1.6 pixels yielded 3.40 and softened distant detail. Tried 1.2 and 1.4 for the full pane filter. At 1.4, horizontal edge contrast dropped below baseline in both elevated Manhattan views. The integrated shader uses 1.2 in daylight and tapers the pier contribution as individual interiors come into focus. Night keeps the original footprint.

`python motion.py oldpan newpan softpan aa12 aa14 finalpan` compares 37 poses at 0.012° heading increments. The table shows median absolute second differences in the green channel for a central 960 × 576 region, fraction over 40 levels and mean absolute horizontal neighbor difference. The raw statistic includes true image motion and occlusion. It cannot isolate shimmer.

| Camera | Second difference before / after | Above 40 before / after | Edge before / after |
| --- | ---: | ---: | ---: |
| Midtown tilt | 1.164 / 1.157 | 0.181% / 0.180% | 9.79 / 10.55 |
| Approach | 0.975 / 0.937 | 0.106% / 0.106% | 13.02 / 13.61 |
| Close | 3.129 / 3.069 | 2.433% / 1.844% | 6.52 / 7.34 |
| Chicago | 0.742 / 0.744 | 0.053% / 0.056% | 8.54 / 9.92 |

The permanent visual motion check measures a smaller turn without downsampling. The building route measured 0.148% above 40. The 3% limit guards against widespread instability. Chromium motion tests and Firefox WebGL 1 night windows passed (9,637 bright pixels and 3,588 transitions), as did 158 Node and 35 bundled tests, lint, type checks, whitespace and site import verification.

**Maps replay.** v25 to v28 RGB error at overhead, tilt, pan, zoom and return changed from 36.55 / 37.02 / 37.98 / 41.26 / 38.60 to 36.41 / 36.78 / 37.59 / 40.80 / 38.20. These are small changes. Worst input skew was 32.1 ms and the longest recorded tilt gap increased from 65.7 ms to 81.1 ms. The initial tilt still lacked enough landmarks for reliable registration. In fixed shots the mean absolute red-blue channel difference fell from 21.0 to 16.4, with 15.8 in the reference. The close city still lost some fine contrast. Façade textures and geometric detail in the reference remain much richer.

**Screencast-free check.** Replayed the same route on the previous shoalfade build and the façade build. `bays/timings.py` uses one warmup and three measured passes in each fresh browser. The first candidate process exited with SIGTERM after two measured passes. Excluded it and repeated the full group. All six completed passes had 504 scheduled map draws, 71 draws while tilting and zero animation callback intervals over 33 ms. Maximum intervals between tilt draws were 29.8 / 29.6 / 30.4 ms before and 29.9 / 29.8 / 30.6 ms after. Median of the per-run GPU frame medians increased from 0.562 to 0.585 ms on the NVIDIA desktop. CPU frame p95 medians rose from 7.2 to 7.8 ms. Resource arrivals differed slightly. Treat these as renderer observations, with no guarantee of the same cost on mobile.

Only the detailed viewer bundle changed for the façade shader. Gzip on the earth-detail bundle increased from 115,418 to 115,794 bytes. The background bundle was byte-identical. Four fixed no-cloud blog views in Firefox WebGL 1 had zero channel differences. The local dashboard decoded eight material pairs and exercised five stops across all nine selected recordings. The earlier coastal footage remains available.

## Dec 16 · Coastal terrain reversal coverage

Garibaldi could satisfy the old live check alone. The 3.5 km Campus Point sweep recorded no coarsening at any display size. A 960 × 640 scan over the same point tested starting camera ranges of 700, 1300, 3500, 7600 and 16000 m. In that run only 1300 and 7600 m caught movement back toward the original finer terrain. See `cutback/scan.log` and `cutback/sweep.jpg`. This observation depends on the loaded tile cut. A zero count by itself does not imply a rendering defect.

Added the 1300 and 7600 m approaches to `scripts/check-earth-terrain-retreat.cjs` while retaining the previous cameras. Each display now requires measured coastal coarsening. The reversal assertion covers the whole set of cameras. The live sweep also fails if the visible terrain tile set empties during the flight. It cannot detect every local hole. The synthetic test in `scripts/test-harp-continuity.cjs` drops a single frame of coverage and still catches a 30 m jump on the second vertex.

Both full runs passed. With the stricter assertion, the cliff camera measured 12 / 14 / 14 coarsening meshes and 0 / 8 / 8 reversals at 960 × 640, native 3840 × 2160, and 1920 × 1080 with device ratio 2. The foothills measured 4 / 2 / 1 and 1 / 0 / 0 respectively. None of the twelve sweeps had an empty terrain set. The synthetic ridge handoff reported zero discontinuity on all three displays. See `cutback/repeat.log`, `cutback/hidpi.jpg` and `cutback/retest.log` (158 Node and 35 bundled tests passed). Terrain rendering itself was unchanged in this test pass.

## Dec 16 · Parapets and Maps replay 29

The Manhattan camera 320 m from the target exposed window strips touching the roof, including small groups of suspended lights at midnight. `caps/clip.jpg` shows six renderings. Snapping wall coordinates to whole floors moved every window and could slope rows along a gable. Rejected. Removing the entire last row sometimes left a blank storey. Chose a filtered cap with light coping and a darker band below. `caps/output.jpg` compares day and night. This is a material treatment and does not change silhouettes.

The worker stores decimetres below the eave alongside the building seed. A wall base uses the height of the corner directly above, including in courtyards and elevated parts. This costs two additional bytes per decoded vertex. The same vertex attribute slot works on WebGL 1. A nominal flat roof corrected by a survey also changes the wall depth. The test changes the roof twice, then drops the survey and checks that the original values return. Filtering the two bands by their finite width limits their influence when they are smaller than one pixel.

`device/coping` input `d662f4780197fdacc8b91c60f72e0f6f44c222a276dc54ee54e7fe6fa1c06535` passed the consumer check, 159 Node and 35 bundled tests, types, lint and whitespace checks. The integrated motion fixture passed and the WebGL 1 night test measured 9,299 bright pixels and 3,476 transitions. The four Firefox background captures matched exactly. Eight independent view pairs in `caps/build0` and `caps/build1` are available in the local dashboard under Roof edges. The keyboard control and image dimensions passed in Chromium.

For four slow turns in 0.012° steps, `bays/motion.py finalpan edgepan` reports the median fraction with an absolute second difference above 40 in green. Street went from 1.8443% to 1.7851%. Tilt, approach and Chicago rose slightly from 0.1798%, 0.1062%, 0.0557% to 0.1807%, 0.1083%, 0.0561%. The metric includes motion across real edges. These small differences give little evidence of a general change in shimmer.

Reused the v25 Google recording. v29 against v28 color error at the five stops went from 36.41 / 36.78 / 37.59 / 40.80 / 38.20 to 36.47 / 36.79 / 37.37 / 40.46 / 37.90. Maximum input skew was 33.2 ms. The local image track ended at 280 px versus Google's 252 px. Framing and streaming variation are large relative to this small material edit. The dashboard exercised five stops in nine choices of scene and playback, including the two v29 movies.

### Mapped roof coverage

The eight default cameras all reported zero shaped roofs because Mapped architecture is off by default. With `roofs=1`, the corresponding Manhattan tilt / approach / close views reported 558 / 517 / 465, Paris 996, Tokyo 135 and Chicago 44. These counters cover rendered tiles including geometry outside the viewport. They count generated shapes, excluding flat roofs with only color tags. All three Manhattan views together used four mapped-building responses totaling 145,622 bytes of declared content length on the local preview. Visiting Paris, Tokyo and Chicago in sequence brought the cumulative totals to 14 and 337,390. Page resource timing gave zero for these requests, so used the browser's response events in `caps/net.cjs`. See `caps/build4.log`. Keeping this as a separate layer for now.

## Dec 16 · Measuring pan parallax

The single patch under the pointer can switch between groups of buildings moving at different speeds. In the v29 Manhattan replay, the historical trace gave a 28 px difference. Following a denser set of corners within 55 px gave 265.3 px of travel against 261.9 px. At 110 px with the denser sample, the values were 271.9 and 250.0. Changing the measurement window alone can easily obscure a real improvement. See `parallax/grid.py` and `parallax/v29.log`.

The normal diff now saves a second measurement in `pan_grid`. Track up to 3,500 additional corners, share the optical flow pass with the original trace and fit local motion at 28 positions in the part of the image with room for the drag. Each 78 px radius requires ten inliers. Compare the two 2D displacement vectors at each point about one second after release, excluding incomplete tracks. The distance between the vectors also accounts for direction. Featureless patches are unknown. These fits compare movements at corresponding screen positions. They do not guarantee that both viewers followed the same surface.

| Replay | Median vector difference | Patches with reliable fits |
| --- | ---: | ---: |
| Manhattan v14, ground grab | 48.94 px | 28/28 |
| Manhattan v25 | 5.27 px | 28/28 |
| Manhattan v29 | 4.18 px | 28/28 |
| Campus Point v25 | 3.03 px | 16/28 |
| Campus Point v27 | 4.39 px | 16/28 |
| Rainier v25 | 4.87 px | 28/28 |

The earlier ground grab discrepancy is large across the field. The residual in v29 varies by position. The largest differences are 14.4 and 15.5 px around the park and neighboring towers in `parallax/mismatch.jpg`. The patches contain several different elevations and strongly dissimilar texture. Neither justifies changing global sensitivity.

`parallax/check.py` recovered a synthetic 225 × 90 px translation within 0.5 px at all 28 locations and the pointer, then tested a featureless frame. `parallax/recheck.py` verified the original pointer traces were identical across the six replays. A complete v29 regeneration produced byte-identical video and frame samples, with equal parsed summary data after the new fields were included. `parallax/player.cjs` checked all 28 cells and playback at five stops for nine selections, including time and input alignment. The heatmap is local to the comparison page.

In `parallax/radii.log`, changing only the patch radius from 78 to 65 px changed the signed travel differences at (840,330) and (960,330) from −14.1 and −15.3 px to +4.3 and +3.1 px. The neighboring control at (720,330) changed from −0.1 to +4.0 px. This sensitivity is a reason to inspect the distribution and retain the original films.

## Dec 16 · Soft canopy edges

The close forest had a hard cutoff at 30% sprite coverage. Turning on hardware alpha-to-coverage reduced flashes but left a noisy pattern when the transparent canvas was composited. Preserving destination alpha removed the worst noise. Ordinary blending in the opaque draw order caused black edges where terrain had yet to draw. See `leaves/parkv.png`, `edge.png`, `a.jpg` and `softedge.png`.

Chose a smooth opacity curve over opaque terrain, discarding very faint fragments and keeping depth writes. This works with and without native multisampling. Overlapping tree cards still use approximate visibility within each instanced patch. On smooth green ground with tall measured crowns, imagery contrast alone no longer rejects most trees. That increased the fraction of the Olympic view differing by over eight levels from the layer-off control from 18.38% to 19.76%. The same measure at Bryant Park stayed at 7.13%. Rejected widening crowns 38% or 85% because the near view stretched visibly. See `leaves/broad`, `wide.jpg` and `fraction.py`.

The five 1440 × 900 slow turns used 13 camera poses separated by 0.012°. Median share of the central crop with green second differences above 40, percent, from `leaves/metrics.py` on the original threshold in `preserve/*0` and the integrated candidate in `build2`.

| View | Earlier | Revised |
| --- | ---: | ---: |
| Central Park | 0.1557 | 0.0139 |
| Overhead park | 0.0877 | 0.0101 |
| Olympic | 0.1783 | 0.0033 |
| Goleta | 0.1275 | 0.0499 |
| Bryant Park | 0.1821 | 0.1591 |

There was a tradeoff in fine detail. Mean horizontal green difference fell from 4.79 to 4.24 in Central Park. Foliage appeared less jagged. Firefox WebGL 1 measured 0.0130% at Central Park and 0.0033% at Olympic. Chromium with zero native samples measured 0.0208% and 0.0033%. The first Central Park visit had 7,261 instances in nine loaded patches, seven canopy-related responses with 270,946 declared bytes. These are resident counts, not a count of trees visible after clipping. The 1.7 km high city approach can load patches before their 1.1 km draw range. This layer remains opt-in.

The live motion test now exercises the canopy, requires a visible change when removed and checks a native-resolution turn. It failed at 0.2375% in `leaves/prior` before the fix. In `lake/motion` it measured 0.0301% and removing the layer changed the image by 13.05 levels. The UI under test includes the same terrain, imagery and buildings as the main demo.

**Cost.** Independent process timings varied widely. In `leaves/paired.cjs` the original and updated canopy shaders and blend modes alternate within one page over 120-draw turns. Discarded one warmup per variant. Four measured turns per variant and scene, 20 GPU samples per turn, no resolution reductions. Median elapsed time per draw was 16 ms in both versions. Median of GPU frame medians went from 0.293 to 1.538 ms in Central Park and 0.598 to 1.079 ms in Olympic. GPU results clustered at very different speeds even for repeated runs of the same shader. Treat the increase as a potential cost. See `leaves/paired.py` and `buildmatched`. No mobile GPU timing yet.

## Dec 16 · Central Park recording and LiDAR imagery handoff

Added `park` to the recording harness. This route sets `canopy=1` and waits for all nine patches and over 1,000 instances. Maps settled at 407 m vertical span, giving the Earth camera a starting range of 636.835 m. The local dashboard serves both alignments of v30 (original canopy), v31 (updated canopy) and v32 (LiDAR fix) using one fresh Maps recording. See `leaves/stops.jpg` and `leaves/park.jpg`. The former two versions showed dark squares at tilt that survived both zoom moves. A direct link to the tilted position missed the problem.

**Isolation.** The lake outlines were correct. Disabling water or recompiling the native terrain material made the problem disappear. However, drawing only the native terrain in `lake/draw.cjs` showed clean imagery. The bad draws came from the separate LiDAR meshes with render order −12. `lake/other.jpg` and `lake/onoff.jpg` show the controls. When the survey changed its imagery source, it replaced its whole uniform table. The installed Three renderer can reuse the program and the original table for the same material. Updating the table in place preserves the renderer reference while changing the live source. Remove obsolete bindings and clear references when a patch loses its source. No added network requests, shader recompilation step or extra draw pass.

**Checks.** The LiDAR unit test now changes source and drops coverage before rebinding. It failed before the change and passes with it. The browser recording also checks linked survey patches at the end of the park gesture. Repeating the full gesture against v31 found six stale imagery bindings. Against v32 all six linked patches agreed with their current source. The exact count depends on survey availability. Inspect `lidarBindings.linked` before interpreting a zero. See `lake/check18392/result.log` and `lake/check18393/park/earth/capture.json`.

In a separate identical tilt with trees hidden, toggling water changed 72.32% of pixels by more than 20 in at least one channel before the fix and 3.33% afterward. The resulting differences concentrate on the lakes. In the complete comparison, v31 to v32 RGB error dropped from 39.66 to 32.20 at tilt, 41.71 to 35.20 at pan and 39.88 to 33.97 at zoom. Overhead shifted from 35.21 to 35.15. Motion at the pointer ended at 300 px versus 298 px for Google. Across 28 tracked patches the median vector difference was still 10.81 px, with 36 ms worst input skew. The field of view, season, canopy structure and lighting differ. At tilt the reference mean luminance was 95.5 versus 73.2 in v32.

`device/rebound` input `e59c8de3a23ac652f1d17ccc1dfbf3bddb19d24ce5f1cddd3f1315444a607b28` passed the site importer, 159 Node and 35 bundled tests, type checking, lint, whitespace and the seven-route motion fixture. Coastal LiDAR picking measured 165 hits in each of Chromium and Firefox WebGL 1 with no camera shift. Four fixed Firefox background images matched the pre-canopy build exactly. All five dashboard stops worked for six park playback options and a switch back to Manhattan.

## Dec 16 · Canopy GPU budget

In `grove/verify.cjs`, replay seven settled views with just the active tree meshes in a 1440 × 900 render target. The comparison reads every RGBA pixel and repeats the original at the end as a control. Skipping the first atlas lookup at full blend and rejecting entire cards outside the frustum preserved every channel. The largest saving in `buildcheck` was only 1.3 µs per isolated draw pass, from 46.8 to 45.5 µs in Central Park. One near view went from 21.5 to 21.6 µs. Tightening the bounding rectangles also changed 128–7,045 pixels depending on angle. Keep the existing shader. The extra code and edge risk are hard to justify even with thousands of trees outside the viewport.

## Dec 16 · Measuring the wheel response from both videos

`scripts/diff-earth-motion.py` now reports `wheel.google` and `wheel.earth`, each with `in` and `out`. Each row records milliseconds from the first delivered tick, horizontal and vertical motion of the cursor anchor in pixels, inlier count and magnification. The scale is the length of the first column of the fitted similarity transform. Track points within 110 px of the initial pointer independently for each pair. A second click or a missing interval can distort elapsed-time playback. The graph uses each recording's original timestamps even during input-aligned playback.

| Two ticks | Maps in | Earth in | Maps out | Earth out |
| --- | ---: | ---: | ---: | ---: |
| v25 Rainier | 1.470 | 1.471 | .665 | .651 |
| v27 Campus Point | 1.519 | 1.535 | .664 | .658 |
| v29 Midtown | 1.527 | 1.569 | .649 | .643 |
| v32 Central Park | 1.526 | 1.533 | .652 | .648 |

Each outward scale is relative to its own zoomed frame. All 16 tracks retained 68 or more inliers at the end. Near the coast the measured magnification went from 1.517 at 441 ms to 1.519 at 472 ms for Maps and 1.517 at 423 ms to 1.534 at 457 ms for Earth. A difference in frame change at a single video time therefore does not establish that the Earth camera is easing too slowly. Leave wheel sensitivity alone. Midtown has both the largest zoom-in discrepancy and 28 px more pan travel. Investigate depth and camera anchoring there.

Reprocessed all four existing recording pairs into `scale/v*/`. Verified the pan results remained identical before adding wheel data to both local playback modes. `scale/player.cjs` checks the eight combinations at all five stops in Chromium. The chart shows the first 700 ms and reports endpoints only after at least one second from the first tick.

## Dec 16 · Pan travel through multiple depths

The earlier v29 Midtown figure of 252 versus 280 px came from a local similarity fit. At the endpoint it used 29 of 178 tracks in Maps and 28 of 178 in Earth. In Maps the inferred horizontal travel even fell from 216.57 to 210.45 px over 66 ms of forward motion. A consensus can switch between different depth layers during a drag.

Keep the original fit for analysis. Each pan now also includes `travel` rows with elapsed milliseconds, the 25th, 50th and 75th percentiles of distance from each feature's original location and the count of surviving forward/backward tracks. The local gallery displays this median and spread for the four current routes. This is the apparent travel of nearby features, not a measurement of the world point under the mouse. Older runs retain their labeled fits.

| Recording | Maps median px | Earth median px | Median vector difference across 28 fitted patches, px |
| --- | ---: | ---: | ---: |
| v29 Midtown | 263.21 | 278.59 | 4.18 |
| v27 Campus Point | 303.30 | 299.88 | 4.39 |
| v25 Rainier | 291.81 | 283.20 | 4.87 |
| v32 Central Park | 299.11 | 307.76 | 10.81 |

In Midtown the closest frames to release give 221.14 and 229.94 px, with samples about 21 ms after and 15 ms before release respectively. At 1.499 s from drag start they give 249.81 and 265.70 px. The final middle halves overlap at 249–280 and 260–288 px. Do not tune global glide from these numbers. See `flow/travel.txt` and `flow/city.png`. All eight gallery combinations passed the five stops. The full input-aligned Midtown rerun in `flow/city` reproduced the updated summary exactly, including original fits and wheel measures.

## Dec 16 · Small satellite filtering change and the Mont Blanc source switch

In `acutance/`, inspect `pairs.png` for the four test crops at −0.32 and −0.40. `probe.cjs` first tested a second mip lookup and a bounded local contrast boost. It introduced black flecks in canyon shadows because a negative channel reached a fractional power. This only affected the injected trial. `motion.cjs` clamped the input and repeated the test with five horizontal positions a quarter pixel apart. At Rainier the corrected two-sample variant labeled low lifted edge strength from 16.62 to 21.41 but increased p99 absolute second differences from 8 to 10. In the canyon it went from 11 to 14. Other two-sample variants gave up much of the edge gain. Reject them.

`filter.cjs` and `filter.py` compared −0.32 to −0.52 in steps of 0.04. Accept **−0.36** for the existing mid-distance window on satellite base and detail pages. The four crops retained p99 values of 8 / 6 / 11 / 11 at Rainier, Olympic, Grand Canyon and the Alps. Mean absolute second differences rose by 0.015–0.053 display levels. At −0.40 the canyon p99 rose to 12. The accepted change adds no sampling or new tile requests by design. Actual network counts vary with load timing. The small improvement does not eliminate the difference in detail seen in the Google video.

**Integrated comparison.** `all18393.log` and `all18394.log` with `report.py`. Same visible mask size in each pair. SSIM closer to one indicates a closer match. The native reference uses the hardware filtering this change moves away from. Prefer the 16-sample integration for measuring pixel coverage.

| View | Native before → after | 16-sample before → after |
| --- | --- | --- |
| Rainier | .98541 → .98474 | .97592 → .97684 |
| Grand Canyon | .98987 → .98800 | .97845 → .98087 |
| Mont Blanc | .98049 → .97912 | .98073 → .98118 |
| Manhattan | .92229 → .92205 | .92396 → .92380 |
| Campus Point | .96789 → .96783 | .97019 → .97021 |
| Garibaldi | .98808 → .98551 | .97388 → .97739 |

**Source mismatch.** In the same Mont Blanc pose, the original build scored .518 against level 15, .816 against level 14 and .981 against level 13. The masks cover different areas. Inspect `z15.png` and `z14.png` for different photography of the valley, shadow placement and the glacier. Track this as a real risk when crossing levels in motion. Added the level 13 comparison and Grand Canyon to the repeatable landscape suite. A separate Olympic pilot timed out waiting for a detail overlay. The page already covered the requested level with zero detail bindings. The diagnostic rerun dropped that requirement for those extra poses only. The shared fixture still requires detail coverage.

`device/acutance` input `fd82427eda99431505bf7ef0229353496ebc63535e4d225c6f638c376c0d3012` passed the site verifier, 159 Node and 35 bundled tests, type checks, lint, whitespace, seven-route visual motion and all six photo comparisons in Chromium and Firefox WebGL 1. In `built.log` and `check.py` all ten June and December captures settled. All eight qualifying bright masks had zero pixels reaching 255 in any channel.

## Dec 16 · Keep visible detail when motion begins

[Inspect the four crops](http://127.0.0.1:18285/#hold). Two independent mechanisms made the terrain lose contrast at the start of a drag or zoom. Both fixes live in `harp-earth/src/imagery-refinement.js`. The original, fade-only and integrated builds are `device/acutance`, `device/retire` and `device/retain`. Evidence under `withdraw/`. Both new unit cases failed before the corresponding change.

1. A settled tile skips unnecessary rebinds. When the next plan retired a detail overlay, the elapsed time included the idle period before that decision. After 280 ms of inactivity a completely visible page could disappear instantly. Track the target per overlay. Advance alpha only over intervals where that target stays unchanged, including reversals. Actual slot loss still requires immediate eviction.
2. Movement alone lowered the assumed texture filtering from up to 4× to 1×. Keep the same projected footprint during close movement where detail remains enabled, at zoom 13 and up. Existing speed-based request throttling, texture slots and cache budgets still apply. This leaves the cheaper regional and orbital motion policy unchanged.

**Actual zoom and return.** `start.cjs` dispatches wheel events after settling at 960 × 720 and records shader uniforms after draws. Peak distance was 1.23369× initial throughout. In the first moving frame summed detail opacity dropped from 9 to 3 at Mont Blanc, 9 to 5 at Grand Canyon and 6 to 4 at Rainier. Both revisions kept the full initial amount at these sites. The largest one-frame decrease across the integrated flights was 0.461, 0.524 and 0.388 respectively. Opacity sums count bindings, not covered pixels.

**Fixed camera.** `freeze.cjs` changes only the movement flag for 680 ms. `verify.py` compares the initial image with a frame about 480 ms into that interval. The fade-only change smooths the transition but still ends up blurry. With both changes no channel changed in the central 760 × 512 crop in the three mountain scenes. Nine Midtown pixels changed by one display level. Before the changes 2.30%, 2.74%, 3.80% and 11.24% of those regions respectively moved by more than ten in at least one channel. The gallery uses selected 320 × 230 crops from those images. Chromium verified the local image and jump link.

**Cost.** `repeat.cjs` with reported memory of 8 GiB, separate 960 × 720 pages per route, three 101-step zoom, orbit and pan reversals each. Integrated first, then fade-only. These are single runs of each sequence. Do not infer a frame-time speedup. The 133.5 ms gap in the integrated city run was at the start of the second pass after an intentional pause. Exclude the first draw of each pass for within-pass timing.

| Scene | Mean visible detail bindings, fade only → both | Extra encoded MB during motion and settling, fade only → both | Draw interval p95 ms, fade only → both |
| --- | ---: | ---: | ---: |
| Mont Blanc | 1.90 → 3.41 | .184 → .314 | 21.1 → 20.9 |
| Rainier | 2.61 → 5.44 | .820 → 1.237 | 21.0 → 20.8 |
| Midtown | 2.33 → 3.73 | .345 → .165 | 20.6 → 20.8 |

In an earlier 2 GiB desktop emulation with two passes per route, the integrated peak imagery cache remained under 32 MiB. Concurrent browser activity makes its timing inconclusive. `cut.cjs` tested blocking more new detail requests while moving. Intercepting requests changed browser caching, so reject that comparison. Keep monitoring the increased mountain traffic. The mismatched photos across provider levels 13 and 14 still differ.

Integrated input `a8489497c853a6af23ac4830c738d14c70157e055e614701e1cce46691993aa1` passed 161 Node and 35 bundled tests, type checking, lint, whitespace, site import verification, Firefox WebGL 1 cache checks and seven visual motion routes. Terrain reversal at 960 × 640, native 4K and 1080p at DPR 2 had no empty frames in 12 flights. Controlled ridge handoffs had zero height steps.

### Keep up with a seven-level dive · December 16

[Drag across three descents](http://127.0.0.1:18285/#approach). The camera sometimes reached Rainier while only a regional image was available. Recording whether pages contributed to a visible sample showed little opportunity to cut downloads on the return. Over two fast round trips, just 35 kB of 1.55 MB on Rainier, 12 kB of 767 kB on the coast and none of 2.48 MB in Midtown went unused by this measure. This checks CPU sampling, not final pixel visibility. See `usage/18396-8-f`.

Reducing the general motion penalty in the test server cost up to 1.15 MB instead of 767 kB on the coast and still left a peak deficit around five levels. Shorter fades by themselves cannot sharpen a missing page. The integrated version (`device/ahead` vs `device/retain`) requests one native parent around the closest sample to screen center when the camera gains more than 0.35 levels between plans at speed. It uses the normal queue and skips open sea, alternate sources, disabled prefetch and data saver. For jumps of two or more levels during that approach only, shorten the transition from 380 to 160 ms. Preserve its timing over mesh changes.

**Median of three runs per build.** First two columns of numbers measure missing levels averaged over matched samples on approach and over eight draws around the closest point. Lower is better. Encoded image sizes cover the complete round trip after initial settling. These exclude geometry and buildings.

| Route | Approach | Closest | Matched on approach | Imagery kB | Draw p95 ms |
| --- | --- | --- | --- | --- | --- |
| Rainier | 2.14 → 1.39 | 4.50 → 1.86 | 80 → 81% | 570 → 675 | 18.8 → 18.6 |
| Campus Point | 2.53 → 1.79 | 2.75 → 1.73 | 75 → 82% | 560 → 469 | 20.1 → 20.5 |
| Midtown | 2.71 → 1.87 | 2.71 → 1.72 | 91 → 87% | 1,012 → 1,302 | 23.7 → 23.1 |

`usage/final.cjs`, `table.py` and `shots.py`. Fresh 960 × 720 Chromium pages, 201 animation steps, 128× approach and immediate reversal. Six captures during each run affect timings. Order A B A B B A per scene. Shared in-memory replay of successful imagery and elevation requests with 55 ms delay and a shared 3 MiB/s transfer rate. First misses also pay live network time. These small samples do not establish a frame rate change. Gallery uses runs 2 and 3 (zero-based), step 85 for Rainier and Midtown and step 100 for the coast. Ridge and shoreline details resolve earlier. Building fades add visible screen dots in both city runs and confound edge metrics.

**Independent check.** Added `descent` to the navigation script. The flight, navigation and streaming checks start at the requested camera to avoid the opening US animation. The previous streaming test timed out at 90 seconds. Starting directly at Campus Point passed the induced 404, fallback and ocean checks with 8 peak pending requests and 35 intermediate fade observations. In `usage/route18396` and `route18398`, live Chromium with video, the matched deficit on the first timed approach fell from 2.56 to 1.79 levels and on the repeat from 1.08 to 0.94. First-pass sample coverage dropped from 89% to 83%. Both runs had two intervals over 50 ms, no imagery failures and 6 vs 11 failed elevation requests. The network trace does not distinguish cancellations from other failures. Compare by recorded route time since video recording starts before the page is ready.

Input `5a27d26594350a5ce52a0316abee12d53bd99468ab7d9a179f84f8d6eaff3aa1` passed the site importer verification. 162 Node tests, 35 bundled tests, type checking, lint and whitespace checks passed. Browser evidence in `usage/flight-result`, `usage/motion`, `usage/cache.log` and `usage/stream2.log`. Checked the gallery split and keyboard control in Chrome. Pending follow-up on screen-space building stipple during arrival.

Default weather obscured the final three Garibaldi poses in the 8 s flight. Repeated separately with clouds off and sun hour 13.6 in `usage/clear.cjs`. The 3 s views in `usage/clear-check.jpg` show lake, slopes and ridge through the turn and return. Keep the cloudy run to revisit low-level visibility.

### Remove the dotted fade on arriving buildings · December 16

[Compare halfway frames](http://127.0.0.1:18285/#walls). Evidence in `stipple/`. The pattern seen in the previous Midtown and Campus Point dives came from the building fragment shader rejecting screen pixels. Holding the camera and tile set still at half opacity reproduces it. Shortening and staggering each building's fade left noisy patches and sudden arrivals. Simple alpha blending showed several layers of walls through each other.

**Integrated in harp-earth.** While the tile arrives or crosses the 8–13 km visibility band, draw its nearest faces to depth first, then blend the front surfaces once over the photograph. The child draw shares geometry and the existing vertex displacement and clipping. No scene copy or new texture. Opaque nearby buildings skip the second draw. The reflection target still needs its alpha channel to encode distance and retains its existing coverage pattern.

The initial implementation covered only 11 of 85 Midtown meshes because chunks share materials. The next covered all 85 but the tile height bounds include mountains even in Manhattan and kept the extra draw active after settling. Use each chunk's actual foundation-adjusted bounding sphere. Collect the shared queue decision across the frame. The test exercises two chunks with a common material on opposite sides of the transition.

**Halfway error.** Average the RGB screenshots with buildings completely absent and fully present. Measure mean absolute difference against that target in the central 1,140 × 660 region where any channel differs by over 25 between endpoints. This measures fidelity to an image blend, not realism. `depth.cjs` tests variants at the same camera. `fixed.cjs` holds only the arrival time constant on the integrated build. See `depth.py` and `fixed.py`.

| 1440 × 900 scene | Original dots | Alpha only | Integrated depth and alpha |
| --- | ---: | ---: | ---: |
| Midtown overhead | 26.37 | 8.35 | 0.31 |
| Midtown street | 35.57 | 15.13 | 0.26 |
| Midtown night | 47.00 | 3.15 | 0.25 |
| Chicago | 42.42 | 13.96 | 0.26 |

Firefox forced to WebGL 1 reproduced 0.31 in Midtown with no measurable change on returning to full visibility. The existing nighttime window check found 9,299 bright pixels and 3,476 transitions.

**Cost.** `cost.cjs` and `costs.py`, one 245-draw sequence per condition per build on the desktop RTX 5070 Ti. About 40 GPU time queries per sequence. Forcing all visible buildings to half opacity increases Midtown draw calls from 101 to 167 overhead and 155 to 210 on the street. Median GPU time went from 0.648 to 0.756 ms and from 0.993 to 1.170 ms. Cycling opacity gave similar medians, with street GPU p95 increasing from 1.13 to 1.74 ms. The settled views returned to 101 and 155 draws. Draw interval p95 was 17 ms across these runs. Measure on a physical phone before extrapolating. Multiple partially overlapping buildings can still change visibility when a previously missing foreground chunk first appears.

`device/veil4` input `d0f2e9570777e8cd3df7bc455d7e7c9acd870c0183d1cf549a86a81a13a0f31f` passed site importer verification, 163 Node and 35 bundled tests, type checking, lint and whitespace checks. The combined browser command exited 143 after printing a successful motion result. An independent repeat of all seven routes exited zero (`stipple/motion2`). Checked real Midtown and Campus Point descents and reversals (`stipple/zooms.jpg`, `usage/veil4`). Dots no longer stand out, but the city remains visibly translucent over the photograph during fast dives. The local comparison slider passed keyboard and decoding checks.

### Give the city center time to load · December 16

[Compare the closest points of three dives](http://127.0.0.1:18285/#arrival). Local evidence in `arrival/`. In `t0/city.json`, geometry at the target reached the scene just 184 ms before reversal. With an 850 ms fade it was 21% visible. Shortening every fade to 300 or 480 ms did not guarantee arrival. A single speculative central tile created a rectangular block of towers surrounded by flat streets (`early.png`). Four neighboring tiles appeared more naturally, but reversing at 20 km wasted 1.53 MB in both trials.

The integrated version `device/queue` waits until mixed LOD actually selects building tiles. On a rapid descent, the near edge can reach z14 first. The preceding imagery plan signals the approach. Keep the first 2 × 2 group nearest the target warm in the existing tile cache at full-screen fetch priority during that interval, before zoom 14.5. No new provider, worker or per-host slots. The building material chooses 380 ms on arrival during a fast dive and 850 ms otherwise. Freeze that choice through reversals. Ordinary wheel ticks, data saver, alternate imagery and disabled prefetch retain the previous policy.

**Rejected options.** Waiting for the near edge without adjusting queue priority (`device/edge`) averaged 53% central opacity in Midtown and 54% in Tokyo. Predicting the range 150 ms ahead (`device/predict`) also helped and avoided downloads at the tested 20 km reversal. It can still trigger downloads before the first ordinary request when the camera stops abruptly. The queue version was simpler and avoided that exposure.

**Comparisons.** Two live Chromium passes per build per route at 960 × 720. 201 steps, 128× zoom and immediate reversal. Same camera, two image captures per run, fresh pages, real network and provider caches. `repeat.cjs`, `report.py`, `repeat2` and `repeat3` vs `queue1` and `queue2`. Second queue run terminated after writing all three cities. The missing early reversal was run separately. Gallery uses the first of each pair. Values are averages of two runs. Central opacity measures a tile uniform before the distance fade, not whole-screen coverage. Negative time indicates 90% opacity before the closest approach.

| Route | Central opacity at bottom | Time to 90% relative to bottom | OpenFreeMap MB | Draw interval p95 ms |
| --- | --- | --- | --- | --- |
| Midtown | 25.6 → 97.6% | +558 → −27 ms | 4.17 → 4.17 | 28.9 → 23.9 |
| Chicago | 42.3 → 97.0% | +421 → −115 ms | 2.16 → 2.16 | 27.5 → 24.4 |
| Tokyo | 10.5 → 100% | +704 → −103 ms | 5.80 → 5.80 | 41.9 → 36.1 |
| Midtown reversal at 20 km | No buildings | — | 0 → 0 | 20.8 → 21.0 |

These small samples do not establish a speedup. The stricter trigger avoids speculative work before normal building selection, but once active, interrupted zooms may still fetch unnecessary center tiles. A 640-step slow Midtown pass (`finalslow`) used only 850 ms fades and the largest increase between consecutive center samples was 0.033. The satellite layer deserves a follow-up. Less imagery transferred on the city runs. The unweighted reported deficit over steps 90–110 went from 0.93 to 1.55 levels in Midtown and 0.76 to 1.54 in Chicago. It stayed around 1.24 in Tokyo. This estimate includes draws without feedback and may overstate or understate the change. Check coverage and roof texture detail independently.

**Timed video.** Added `city-descent` to the navigation fixture using the two Rainier dive timings. Hold the sun at Midtown solar noon. `day18408` and `day18412` contain original WebM and telemetry. At the first bottom the baseline central tile was 5% opaque, the revised 82%, reaching 90% 34 ms later. Both were fully opaque on the warm return. Matched imagery deficit within ±170 ms changed from 1.17 to 1.19 levels on the first dive and from 0.81 to 0.79 on the second. Moving p95 22.5 → 22.7 ms, three intervals over 50 ms each. The darker earlier run (`nav18408`, `nav18412`) gave 3 → 100%. Independent live timing varies. `align.py` tracked corners in each daylight video. Both changed from expansion to contraction around frame 119 at 25 fps. The dashboard presents frames 75–162 at half speed, earlier on the left. Chrome playback, dimensions and keyboard slider control passed.

Input `f62cfd4c1b60cb05864b23213384d8e548cb4f0ef01ba777982dceb8db638439` passed importer verification, 164 Node and 36 bundled tests, lint and type checking. Replayed Rainier after sharing the descent route generator. Physical phone performance, network-constrained descents and the impact of roof texture lag remain open.

### Keep roofs in focus through terrain fades

A rapid descent showed a sharp roof briefly reverting to a blur. The shared surface lookup treated a newly cached parent as fully visible until terrain bound it, then followed the terrain's fade from nearly zero. A child might already be in memory for several hundred milliseconds before its first use. A roof can overlap several terrain meshes, each with its own clock.

Roof images now blend over 200 ms from cache arrival. Keep the lower resolution image underneath during the fade and request draws until it ends, including on idle terrain. Canopies only need a single image. Reuse the existing texture slots and cache. No new imagery requests. Evidence under `dist/research/3cf89b11/rooflag` with builds in sibling `device` directory.

- Rejected `borrow`. An ancestor could fade in over an empty surface.
- Rejected `layer`. Allowing every cached image to compete with visible images softened roofs. Switching the lookup in place with identical textures near Madison Square Garden changed 13,738 pixels by more than 8 in some channel in an 800 × 590 crop. Edge response on those pixels fell from 31.98 to 20.56.
- Kept `slots`. Reserve capacity for visible terrain images before filling spare slots from cache. When visible images alone exceed capacity, retain the existing ranking by sampled screen coverage and resolution gain.

**Descent.** Fresh pages at 960 × 720, 101 steps to 128× magnification, then hold. Compare `hold18412` with `hold18416` via `stat.py`. Read texture weights at the target on the first mesh of the central building tile. These are shader inputs. They don't measure final pixel coverage. Largest decrease compares only levels bound in successive draws.

| View | Finest level | Largest weight decrease | First observation of finest level relative to bottom, ms | From that draw to 50% weight, ms |
| --- | --- | --- | --- | --- |
| Midtown | 15 | .99 → 0 | −58 → 65 | 91 → 99 |
| Chicago | 16 | .99 → 0 | 84 → 201 | 296 → 85 |
| Tokyo | 16 | .96 → 0 | 184 → 347 | 278 → 78 |
| Manhattan street | 18 | .14 → 0 | 82 → 579 | 226 → 58 |

Arrival was later on all four runs with live networking. The street reached half strength 329 ms later overall despite less delay after arrival. Investigate streaming separately before claiming any end-to-end speedup.

**Fixed cameras.** Hold satellite responses at level 15 and above for 4.3 seconds, then release 100 ms into capture. Sample a central 480 × 300 rectangle at most once per 29 ms. Use pixels whose mean absolute RGB change between first and last images exceeds 18, including some ground. Measure time after release to first reach 10% of the initial error against each run's own final image. `check.py gate18412 gate18416` gives Midtown 341 → 289 ms, Tokyo 346 → 314 ms and Chicago 272 → 457 ms. Chicago's largest step fell from 30 to 10.9 RGB levels and Tokyo's from 22 to 6.2, while Midtown went from 5.1 to 6.2. Images on the local dashboard show these first runs. The Chicago target started at level 13 vs 11. Holding the higher levels does not equalize the lower ones.

The street's z18 request first appeared in the queue at +31 ms, in flight at +325 ms and resident at +579 ms. The control was +0, +50 and +82 ms. Both queue wait and in-flight time increased. All four locations took longer between first demand and first in-flight observation (`delivery.py`). Check request pressure with controlled delivery and interleaved runs before changing limits.

For the settled check, alternate control → candidate → control in one page per view, keeping the same downloads. `compare.py pairs fair2` found zero pixels over the threshold in Midtown, Madison Square Garden, Chicago and the street view, and one pixel in Tokyo. Three warm unrecorded passes following the recorded Maps city input after one warmup each gave callback p95 16.7–16.8 ms and no intervals over 33 ms on either build. CPU medians 2.5–2.6 → 2.4–2.7 ms, GPU medians 0.590–0.605 → 0.596–0.609 ms. These figures describe one desktop, not mobile performance.

Build input `55e0b6fc9580274251bdcfd3abf9a4ba6cd7fd44b069aa8b85d4ecedca807da9` passed site importer verification, 166 Node and 36 bundled tests, lint, type checks, WebGL 1 night windows and imagery cache checks. Chrome loaded the comparison slider and verified keyboard control.

Two more Chicago runs per build, revised first then control, each starting at level 13. Times to 10% error were 239 → 187 ms and 273 → 207 ms. Across all three pairs the median fell from 272 to 207 ms and the median largest step from 29.1 to 16.9 levels. Keep the slow first pair visible as a reminder of arrival variance.

**Midtown replay 33.** Reused the Maps recording from pass 4. Fresh Earth recording, 280 captured frames. Checked the regular and input-aligned 1920-wide films in the dashboard with Chrome seeking and frame stepping. Maximum event timing skew was 66.7 ms. At the zoom stop the circular arena and surrounding streets line up reasonably well (14 inliers, median offset 6.3 px, previously 8.2). The Empire State Building's surroundings still look more uniform in Earth. Google shows more structures on roofs, deeper variations of façade detail and different shadows. Mean luminance at zoom was 95.1 Google vs 97.1 Earth, edge response 43.39 vs 33.60. Overhead the gap is larger, 55.01 vs 26.29. Strong edges alone can also be noise. No reliable landmark fit on the tilt or pan stops. Callback p95 16.7 vs 16.8 ms with no intervals over 33 ms in either recording, which does not establish GPU cost parity. This replay includes all changes since pass 29 and cannot isolate roof blending.

Visual motion assertions passed on all seven routes. The first suite exited 143 after reporting success. A separate replay completed with exit 0.

## Dec 16 · Image request slots at the end of a descent

The camera's moving flag stayed on for about 330 ms after a 128× zoom stopped. During a street descent, one foreground download was in flight and seven more were queued at +162 ms with six slots empty. In that case the cap of one fine request while moving serialized useful work. The established speed estimate already reduces source level by two during rapid motion and by one for moderate motion. Use it to distinguish a fast pan from the tail of a zoom.

In `harp-earth/src/imagery-motion.js`, allow a second detail request while moving if no base image is queued and motion bias is below two. Keep the single-request cap while moving faster or waiting for coverage. The overall limit and the idle policy are unchanged. This neither cancels a second job already in flight when coverage demand returns nor increases the memory budget. The orbital and data saver paths already disable this refinement.

**Controlled trial.** Local evidence in `dist/research/3cf89b11/demand`. Instrumented the four 960 × 720 descents above. At each draw, record queued, in-flight and resident pages, including which contain the target. Route all Mapbox satellite responses through a 100 ms delay and serve a single 26,287-byte JPEG, retaining actual geometry and the rest of the network. This controls image payload and minimum delay only. Never compare the resulting synthetic pixels for appearance. Live trials below disable interception.

`totals.py` computes the arithmetic mean across four cameras for each pass. Times in ms. Demand to in-flight is the interval between first seeing the final target level desired and first seeing that level pending. Residence relative to bottom can be negative. Missing levels measures the fade-weighted shortfall from the target imagery resolution across matched terrain samples, interpolated in time over the first and second half-second after reaching bottom. Lower is better. Transfer includes initial imagery. Trials in execution order.

| Trial | Demand to in-flight | Residence | First half | Second half | Satellite MB |
| --- | ---: | ---: | ---: | ---: | ---: |
| Control | 295 | 522 | 1.29 | .51 | 1.71 |
| Three while bias zero | 228 | 333 | 1.55 | .38 | 1.66 |
| Second if spare | 122 | 233 | .88 | .27 | 1.76 |
| Control repeat | 285 | 473 | 1.49 | .50 | 1.68 |
| Second if spare, rebuilt | 165 | 351 | 1.12 | .38 | 1.76 |

Rejected the three-slot trial because first-half detail was worse in Chicago and Midtown despite earlier center arrival. The two-slot variant spends about 4% more controlled imagery bytes. The provisional variants changed the compiled scheduling expression in the browser. The rebuilt variant ran the actual source change.

**Live images.** Ran both orders, four views each. `live18417` followed by `live18416`, then `repeat18416` followed by `repeat18417`. The first pair favored the control by 281 ms to residency, the reverse-order pair favored the candidate by 68 ms. In the first pair the median interval between first observing an in-flight Chicago page and readiness changed from 17 ms control to 94 ms candidate, compared with 12 vs 25 ms in the repeat. This measure includes image processing and has draw interval uncertainty. Mean first-half error changed from .64 to .99 then .66 to .69. Inspected `review.png` and `repeat.png` around 250 ms. The first Chicago and Tokyo roof crops were softer with two slots. Both were much closer in the repeat, with the Chicago roof garden still a little softer. No consistent live speedup established.

The source build input `9f1c40d43270e011ac9a4b8dc0c4e8976dd1ee2db0acf86dc97b9601c1caa2bc` passed the site importer verification, 167 Node tests, 36 bundled tests, lint and type checking.

**Decision · retain the existing default.** The spare slot candidate remains a local experiment with tests in `demand/spare.patch` and a separate runnable build. Ran `scripts/check-earth-navigation.cjs` with `EARTH_FLIGHT_ROUTE=city-descent EARTH_FLIGHT_NETWORK=constrained EARTH_RECORD_VIDEO=1` at 500,000 bytes/s down, 150 ms latency. Both `nav18416` and `nav18417` failed the existing central building assertion. One OpenFreeMap request completed per run, with just 2.4 KB transferred on completed requests and 12 failures. Imagery requests started 36 → 44, finished 25 → 27, failed 11 → 17. Sample-weighted shortfall within 170 ms of each bottom was 5.62 → 5.79 then 2.05 → 2.14. Moving p95 was 19.1 → 18.9 ms with zero gaps above 50 ms. Inspected both videos near each reversal (`constrained.png`). Both were very blurry on the first approach and showed satellite views with no visible extrusions on the return. These recordings include startup delay, so use the visible reversals instead of assuming the recording begins at route time zero.

The failure count alone cannot distinguish canceled downloads from network errors. The navigation fixture now also reports the canceled subset and observed encoded response body bytes on canceled transfers. These are lower bounds, excluding headers and bytes already sent but not reported by the browser. The completed transfer counter retains its original meaning.

With the new instrumentation on build 18416, `bytes18416` reproduced the constrained failure. All 48 failed requests were cancellations. Already received at least 238,373 bytes across ten imagery cancellations, 657,128 bytes across 26 elevation cancellations and 372,069 bytes across 12 building cancellations. Total 1,267,570 bytes. Peak center building opacity zero. Normal-speed `ordinary18416` passed with peak opacity one, no imagery cancellations, four elevation cancellations with no reported body bytes, one building cancellation with 83,902 bytes. Default source passed 166 Node and 36 bundled tests and lint after reverting the candidate. Next test whether the same center tiles are repeatedly abandoned and fetched again on the immediate return. Preserve cancellation on genuine departures.

## Dec 16 · Buildings on the return journey

Replayed two 128× zooms into Midtown under Chromium network emulation at 500,000 bytes/s with 150 ms latency. `dist/research/3cf89b11/return` contains the local probe, separate videos and request timelines by provider path without credentials. `info.py` looks for a later request to the same path after cancellation. In baseline build 18416 all six canceled OpenFreeMap tiles from the first approach were requested again. The central tile (14/4824/6157) was in flight for 1,115 ms then 1,318 ms without finishing. Five canceled imagery requests and twelve canceled elevation requests were retried too, with 159 KB and 630 KB respectively observed before cancellation. Chrome reported zero body bytes on the six first-pass building cancellations, so this is evidence of repeated work, not a byte savings claim. In a normal speed run the center file was 404 KB.

**Trials.** Measured at the second closest approach using `compare.py`. Total completed OpenFreeMap transfer over the flight includes the source metadata. Negative time means 90% central tile opacity before the closest point. The first approach remained flat for every throttled run.

| Midtown build | Completed building MB | Center opacity at return | Time to 90% | Observation |
| --- | ---: | ---: | ---: | --- |
| Baseline | .002 | 0 | never | Satellite only |
| One tile | .41 | 1 | −268 ms | Obvious rectangular island |
| Last visible group | .71 | 0 | never | Center row left the view before the near row |
| Four independent tiles | 1.53 | .79 | +50 ms | Much of the skyline still fading |
| Two along longitude | .83 | 1 | −249 ms | Useful for this heading |
| Two nearest | .83 | 1 | −250 ms | Center and closest adjacent tile, no fixed heading |

**Implementation.** During withdrawal, track loading building tiles on either side of the nearest tile edge. Extend their existing cache access up to four seconds after they leave the selection while the target remains close. Use the normal visible tile set's cache-only lookup so this logic cannot start an absent tile. Respect longitude wrapping, the layer toggle and browser data saving. Keep the original four simultaneous transfers and normal cache eviction after the grace period. No global change to harp's cancellation or the site's background.

**Validation.** Build 18422, input `8583b911cf3608eb01a81c23ca2454638b9c18562c40f081c871d5bbca1cbcb0`. The dashboard's Slow connection section shows Midtown at half speed. Optical flow changed from expansion to contraction between frames 331 and 332 in both recordings. Inspected frames at both approaches and verified Chrome playback, slider and keyboard controls. Baseline failed the central buildings assertion in every throttled city. All revised runs passed. Central opacity is a shader uniform on a mesh, not measured viewport coverage.

| Second approach | First time at 90% vs closest point | Moving p95 ms | Shortfall in imagery levels near bottom | Completed building MB after |
| --- | ---: | ---: | ---: | ---: |
| Midtown | −250 ms | 18.6 → 19.0 | 1.95 → 1.94 | .83 |
| Chicago | −316 ms | 20.1 → 19.7 | 1.90 → 1.88 | .56 |
| Tokyo night | −334 ms | 18.6 → 18.6 | 2.48 → 2.93 | .82 |
| Tokyo daylight | −333 ms | 18.6 → 18.4 | 3.14 → 3.23 | .81 |

The city variants change the descent tuple to 41.883, −87.632, 184, 2100 and 35.692, 139.696, 36, 2100. Tokyo uses 19.21 for daylight. Normal-speed Midtown was fully opaque on return and about 90% at first arrival vs 100% before, both transferring 4.17 MB of building data. Moving p95 21.8 → 22.0 ms. One pair each with live downloads, no claim of performance gain. Site importer verification, lint, type checking, 166 Node and 36 bundled tests passed. The building lifecycle fixture exercises wrapping, leaving the location, queued vs active selection and turning the layer off.

**Remaining issues.** No relief for the first slow-link descent. Some neighboring blocks remain flat in all three locations. Sharp edges are especially apparent in Chicago and Tokyo. Retaining tiles can cost extra data if the camera never comes back. Throttled first-pass results are the priority for later bandwidth experiments. Check actual transfer completion before broadening retention.

## Dec 16 · Soften the edge of partial building coverage

On the slow return, the nearest two loaded tiles left an obvious rectangular block. The new effect applies only against a visible neighbor that is still loading or arriving more slowly. The loaded side compares its arrival progress with the tile to the west, north, east and south using the same draw timestamp. The four weights go to the existing building shader. Fully loaded neighbors have zero gap, as do equal arrival times. A tile outside selection does not independently make an edge fade.

**Trials.** Local evidence in `dist/research/3cf89b11/edgeb`. First tried a smooth 24% strip per fragment (`m18423`). It softened the boundary but made towers transparent. Then used the footprint center and existing façade seed, staggering whole buildings over the nearest 18% of a tile. Mix out the effect within 1.5 km of the camera, fully off within 500 m. Keep the color pass, depth mask and drag picking consistent. No changes to requests, derived building geometry or geographic coverage. The initial staggered version left a gap of .00294 after the last Chicago arrival because it compared the current tile's fade with its neighbor's previous frame. Sharing the draw timestamp fixed the extra depth pass.

**Controlled comparisons.** `measure.cjs` holds every other z14 building response while keeping the same actual scene and textures. At 960 × 720, switch edge weights off, on, suppress the building color for a ground reference, then switch off once more. Within the central crop (remove 70 pixels from both sides, 68 above and 60 below), the two control images matched exactly. Compare only pixels with mean absolute RGB difference above 30 between the solid and ground references. The following percentages come from `ratio.py m18423 final`. An intermediate pixel is at least 5 mean RGB levels from both references. This proxy includes changes to occlusion and cannot measure literal transparency. The widths also differ between trials.

| View | Intermediate, smooth strip | Intermediate, staggered | Near solid, staggered | Near ground, staggered |
| --- | ---: | ---: | ---: | ---: |
| Midtown | 41.4% | 13.5% | 66.6% | 19.9% |
| Chicago | 49.1% | 17.7% | 68.0% | 14.3% |
| Tokyo | 47.9% | 12.8% | 68.3% | 18.9% |

After releasing the requests, observed edge weights returned to zero in all three scenes. The local dashboard shows the off/on pairs. Residual issues include abrupt changes when a new neighbor first enters selection, incomplete city blocks, and approximate visibility around overlapping walls. The effect does not reconstruct missing buildings.

**Integrated return.** The 500 KB/s replay (`return/edgeblend`) still reached 90% opacity on the center tile 249 ms before the second bottom and still missed buildings on the first. Compare `return/closest` at −250 ms. OpenFreeMap completed 0.83 MB on both runs. Imagery shortfall at the first bottom was 4.94 → 5.62 and on return 1.94 → 1.95. Moving p95 19.0 → 19.2 ms. These are separate live runs. No improvement to first loading established.

The local build name `fringe` collided with an earlier temporary canopy experiment. The new build replaced that generated directory before the preview service rejected the reused name. Stopped port 18391, gave the current bundle its own `edgeblend` directory on port 18425 and added a collision check to the local build helper. The prior measurements, images and selected canopy implementation remain available.

**Verification.** Input `f22f98be9478a61c51a22421a05a267b353941b3c25542f4770a75b2398e6867` passed site importer verification. All 167 Node and 36 bundled tests, lint, type checks, seven visual motion routes and Firefox WebGL 1 night windows passed. The extra tests cover a wrapped neighbor, depth masking on the exact completion frame, and nearby vs distant picking. Chrome loaded the new dashboard panel and exercised the slider by keyboard.

**Cost during arrival.** `cost.cjs` alternates edge weights on/off while neighboring responses are held, keeping the terrain, building geometry, shader and camera fixed. Four sets of 60 draws per variant. Discard the first of each. `report.py` reports the median of each set's median frame time in milliseconds. The off mode bypasses the edge-related depth draw when no other fade needs it. Chicago 44 → 48 draw calls, GPU 1.083 → 1.165 and CPU .5 → .5. Tokyo 59 → 66 calls, GPU 1.035 → 1.503 and CPU .6 → .7. These figures describe a deliberately incomplete view on the desktop GPU. GPU clocks and sampling can vary substantially. Next optimization candidate is to skip the extra draw on chunks whose footprints cannot touch the affected edge.

Midtown's first withheld-response test overlapped the end of a separate motion replay. Repeated both in isolation. `costSolo` gave 46 → 62 calls, GPU 1.066 → 1.011 ms with p95 1.421 → 1.920 ms and CPU .5 → .5. For the recorded Maps gesture replay, compare `profile18422` with `profileSolo18425`. One warmup then three runs each, no video recording. Browser callback p95 16.7–16.8 ms in both, no intervals over 33 ms. CPU medians 2.3–2.5 → 2.3–2.6 ms, CPU p95 7.0–8.0 → 7.7–9.4 ms, GPU medians .602–.617 → .601–.616 ms. There is no evidence of a steady-state speedup.

## Dec 16 · Group disconnected buildings by footprint

**Finding.** The first attempt at skipping the depth pass for batches away from a missing tile edge saved zero draws. The decoder used a feature's first vertex to assign a spatial cell. Many map features combine disconnected polygons. This scattered individual batches over most of a dense city tile and inflated the bounding spheres used for view culling. The median radius across 16 batches of Midtown 14/4824/6157 was 1,018 m. After assigning each polygon by the center already used for foundation sampling, it was 370 m. The dashboard diagrams are rectangles around sampled footprint centers in normalized tile coordinates. The renderer uses the full geometry's bounding spheres.

**Implementation.** In the worker, split outer rings while retaining their holes before grouping. Keep the feature index for color and window seeds. Keep groups from the same feature in a cell together. In the renderer, record which of the four possible fade strips contain footprint centers during the existing one-time scan for unique foundations. Skip the extra depth pass for groups unaffected by any fade. Preserve that pass for tile arrival, distance fade and uncertain geometry. Navigation reports now include renderer draw calls and submitted triangles per sample.

**Correctness.** Local `dist/research/3cf89b11/cull/equality.cjs` compared two versions of the decoder on the same four live OpenFreeMap tiles, 14/4824/6157, 14/4825/6157, 14/4203/6089 and 14/14549/6451. Compared sorted SHA-256 digests of each ordered triangle's per-vertex attributes. All 355,891 triangles matched. This covers ordinary untagged decoding, not every optional roof source. The regression fixture uses disconnected east and west footprints sharing a single feature. The depth test also checks that replacing the center attribute invalidates the cached coverage.

**Separate the two effects.** In `checked`, hold back the neighboring responses and switch the depth optimization off/on/off inside one scene. Midtown 62 → 58 draws and 234,534 → 217,839 triangles, street 99 → 97 and 489,404 → 481,217. No savings in Chicago and Tokyo at those camera angles. Maximum pixel delta 1/255 on each channel, within the variation seen in the restored controls. The check uses ordinary screenshots and cannot exclude issues at every possible angle.

**Fully loaded.** `full.py full18425 full18427`, 960 × 720 with clouds off, fresh pages. Whole scene counts. Last column counts pixels differing by more than eight in any channel. Independent runs can also differ in tile arrival, shadows and provider data.

| View | Draw calls | Submitted triangles | Reduction | Changed pixels |
| --- | ---: | ---: | ---: | ---: |
| Midtown | 91 → 74 | 612,165 → 463,873 | 24.2% | 8 |
| Chicago | 58 → 56 | 206,208 → 178,941 | 13.2% | 11 |
| Tokyo | 116 → 103 | 1,902,059 → 1,621,694 | 14.7% | 0 |
| Madison Square Garden | 85 → 63 | 583,938 → 392,660 | 32.8% | 0 |
| Street | 137 → 107 | 852,844 → 666,389 | 21.9% | 0 |

**Motion.** One `city-descent` per build. Near the closest point of the warm second approach (±170 ms), mean submitted triangles 772,765 → 663,150 and calls 92.2 → 78.3. The center was fully opaque both times. Over the entire flight, moving interval p95 went from 21.8 to 22.9 ms with three intervals above 50 ms in both. This is a geometry reduction. It does not establish a frame-time gain.

**Cell density experiment.** Modified only the decoder's grid size in the browser for separate 4 × 4 and 6 × 6 runs, then ran the actual adaptive 1/2/4 selection. Keep adaptive. Tokyo submitted 1,621,694 / 1,069,910 / 922,440 triangles (adaptive / 4 / 6). Draw calls rose 103 / 125 / 181, median CPU time .8 / 1.1 / 1.3 ms and GPU medians .644 / .497 / .485 ms. At street level, 6 × 6 saved only 9.5% of triangles while increasing calls 107 → 165. The 4 × 4 street run had a GPU outlier (1.987 ms vs .534 adaptive and .506 at 6). Timings are medians of three stationary 60-draw sets after one warmup set, separate browser runs, not a mobile performance estimate. See `sizes.cjs` and `stats.py`.

**Verification.** Build 18427 input `9ff830e52c06778eb6db2a3fadd7e27fe1f38a375f1c0911a7f1a19b99423b9f` passed the importer, 168 Node and 36 bundled tests, lint and type checks. Verified the bounds diagram opens via the dashboard and shows 16 groups per side.

Firefox WebGL 1 night-window checks and all seven motion routes passed on the integrated build.

### Rapid reversals · reusing incoming satellite imagery

Evidence in `dist/research/3cf89b11/demjobs`. Run `bash "$OUT/demjobs/run" PORT NAME constrained descent` and repeat with `city-descent`. Chromium at 960 × 720, CDP 500,000 bytes/s down, 150 ms latency. Two 128× dives to the same target five seconds apart. Separate live runs with cold browser contexts, no control over CDN timing. The navigation check now records the source elevation level on the tile containing the target, including cropped parents, and requires a drawn target at each reversal. This is the mesh source, not its instantaneous blend weight. The imagery metric below measures something different, the sample-weighted missing image zoom levels within 170 ms of each reversal. Lower is better.

**Rejected terrain experiments.** Baseline 18427 Midtown canceled 28 elevation downloads. CDP observed 534 kB of body chunks before cancellation, including 395 kB on paths requested again. Canceled body counts are lower bounds. Build 18428 gave one pending request aged ≥350 ms another 400 ms to finish. Cancellations dropped to 24 and 363 kB, but the target was only z8 and z10 at closest approach vs z10 and z13. Build 18429 admitted one new transfer at a time in fast motion on constrained links. That cut observed canceled bytes to 291 kB in Midtown and 258 kB on Rainier but the first mountain imagery deficit rose from 6.65 to 7.39. Build 18430 stepped four elevation levels at once on constrained links instead of three. On Rainier the second dive showed z6 instead of z9. Restored both terrain files. The cancellation problem remains open.

**Keep the resident imagery change.** Already downloaded approach pages used to be ignored when the moving camera suppressed child requests below z13. Separate draw eligibility from network eligibility for cached satellite pages from z8 to z13. Reuse the existing selection and fade code, with the same budget and sampler restrictions. No change to the orbital shader, open imagery or the website. The fixture in `scripts/test-earth-imagery.cjs` checks drawing four cached children during motion with zero planned requests, then switching modes.

| Flight | Earlier 18427 | Trial 18431 | Rebuilt 18432 | Moving interval p95, earlier → rebuilt |
| --- | --- | --- | --- | --- |
| Rainier, first / return | 6.65 / 2.38 | 4.30 / 1.46 | 4.42 / 1.45 | 18.6 → 18.7 ms |
| Midtown, first / return | 5.76 / 2.36 | 5.42 / 2.16 | 5.73 / 1.94 | 19.2 → 19.3 ms |

Reviewed `peakfinal.jpg`, `cityfinal.jpg`, seven motion routes and the earlier trials. The first Rainier view now contains recognizable snow. Midtown starts blurry either way. Its second pass has more satellite detail but the mesh under the target at the closest frame was z10 vs z13 earlier and z13 in the trial. Do not infer a geometry or speed gain. Completed satellite traffic was 1.29 → 1.21 MB at Rainier and 0.78 → 0.82 MB in Midtown. Watch the effect of cache pinning and variable network timing on constrained devices.

The dashboard at `/#dives` has 10-second before/after films from `video.sh`, synced at the second turnaround with `frames.py` (25 fps optical flow estimate). Verified playback over tailnet HTTPS. Build 18432 input `2b47823f967f6304ef1e67e270ec96bedabfe9538a828bb420e65cf25ec968cc` passed the website importer, 168 Node and 36 bundled tests, lint, type checks and visual motion checks. Recheck on real mobile hardware.

### Predicting approach imagery on slow links · December 16

[Watch the four paired flights](http://127.0.0.1:18285/#stride). Evidence under `dist/research/3cf89b11/stride`. The camera crosses seven levels in 1.67 seconds. In control Midtown, z10 came in at 8485 ms on the network clock, z11 was canceled, and the z12 target started at 8093 and finished at 9552 ms, after the reversal. On build 18436 z12 began at 7595, finished at 8410 and the street grid became visible before retreat.

**Decision.** On rapid descent when the terrain source already measures constrained transfers, ask for the next even imagery level at the map target, capped at 18. Reuse the same tile across plans as long as its address stays valid. Keep the nearest visible sample as fallback when projection fails, and on ordinary links. Preserve the existing wheel threshold, open-ocean, data-saver, alternate-source and prefetch checks. This changes one existing request, adds no network slots and keeps the imagery shader and terrain cover unchanged. Check the normalized target via the existing tiling scheme. The camera target may differ from the center of the visible terrain at grazing angles.

**Experiments.** Builds 18433 and 18434 rounded the sample-based level down in pairs or to the nearest multiple of three. A coarse mesh sometimes placed successive samples on opposite sides of a tile boundary, e.g. two different z12 pages on the same Midtown approach. The latter variant still had 5.65 levels missing. Build 18435 aimed at the target and rounded to the nearest even level on slow connections. 18436 rounded up in pairs and showed clearer streets. 18437 rounded up in threes, giving the sharpest first view in Midtown (2.67) but hurting both Rainier passes (5.90 and 1.87) and the Midtown return (2.55). Exclude it.

**Replay.** Use `EARTH_PREVIEW_URL=http://127.0.0.1:18438 EARTH_FLIGHT_NETWORK=constrained EARTH_FLIGHT_ROUTE=tokyo-descent EARTH_RECORD_VIDEO=1 node --env-file=../site/.env.development scripts/check-earth-navigation.cjs OUTPUT` from the map repo. Routes are `city-descent`, `descent`, `chicago-descent`, `tokyo-descent`. The fixture reports sample-weighted missing imagery levels over ±170 ms at 4.67 and 9.67 s. These numbers are resolution deficits, not perceptual scores. Live Chromium runs, 960 × 720, 150 ms latency, 500 kB/s. The prototype baseline for Chicago and Tokyo used the same tuples and sun via a local copy of the city route. Compare one recording per configuration and a separate final verification run.

| Scene | Earlier 18432 first / return | Film 18436 first / return | Verification 18438 first / return | Moving p95 ms earlier → verification |
| --- | --- | --- | --- | --- |
| Midtown | 5.73 / 1.94 | 4.55 / 2.01 | 4.55 / 1.95 | 19.3 → 19.2 |
| Rainier | 4.42 / 1.45 | 1.80 / 1.70 | 1.80 / 1.64 | 18.7 → 18.4 |
| Chicago | 3.99 / 2.02 | 3.54 / 1.46 | 2.86 / 2.04 | 19.6 → 19.3 |
| Tokyo | 5.21 / 2.45 | 3.58 / 1.96 | 3.20 / 2.28 | 18.9 → 18.5 |

Verified the street grid and snowfield in the paired frames. Films are aligned at the second reversal. Return quality varied, with a consistent small regression on Rainier. No speed claim. Completed imagery transfers decreased in these runs but canceled imagery body bytes can rise, notably 228 → 311 kB in the Midtown films. The first pass still has missing buildings, tint differences and local transitions between sharp and blurry imagery. Further work should look at geographic coverage and the first visible building payload.

Build 18438 input `fc9f7ad27e27748baf7cfa6b8f4f14a21b6f25b54dfdcec1fe65b0001d05f8dd` passed importer verification, 168 Node and 36 bundled tests, lint and type checks. Verified all four dashboard clips through HTTPS playback with `stride/verify.cjs`.

### City footprints on reversal · December 16

In `dist/research/3cf89b11/footprints`, traced the OpenFreeMap body stream and individual vector layers. The building layer ended after 124753 of 691094 decoded bytes in Midtown, 37970 of 535115 in Chicago and 167241 of 671599 in Tokyo on the provider's December 14 planet version. The later water and transportation layers supply the coastal mask. Do not discard them. Locally simulated early prefix completion for just the measured tiles using their known byte boundaries. No production dependency on layer ordering or those lengths. Even prewarming the center before normal selection, early delivery helped Chicago but lost Midtown imagery sharpness and missed the first Tokyo reversal. Excluded this prototype.

Build 18439 limits new footprint selection during a rapid approach when the terrain provider reports slow transfers, reusing the existing two closest blocks at a tile edge. Keep resident and pending neighboring tiles. Release on camera stop or 900 ms after the last rapid approach signal. The cache revision changes at both boundaries. Paired constrained 128× double dives, compared to 18438. Canceled OpenFreeMap transfers went from 6 / 10 / 12 to zero for Midtown / Chicago / Tokyo respectively, avoiding at least 372 / 446 / 411 kB of discarded body data in these runs. This is specific to buildings. Satellite usage can increase. Center reached full opacity by the second reversal, with no buildings on the first. See `summarize.py` and `focus.jpg`.

An extra Manhattan fixture held at the bottom instead of returning. The filter released at 4.99 s and additional requests started, but neither build completed the central block in this 13 s test. Both failed the original repeated-dive central block assertion. Two blocks appeared at 8.16 and 12.1 s with the change vs one at 10.73 s before. Investigate the interaction with sustained imagery demand at rest. Unit and bundle checks passed (168 + 37), lint, type checks and whitespace passed.

### ISS · matched night pass

[Interactive comparison](http://127.0.0.1:18285/iss/) and [reproduction instructions](../scripts/iss/README.md). Source is [Orbit · Uncut](https://www.youtube.com/watch?v=RkEV4FljRaM&t=4190s) by Seán Doran, ISS / NASA / ESRS. Focus on the continuous 1:09:50–1:11:50 segment. Working files in `dist/research/3cf89b11/iss` include the initial projection model `fit.py`, rejected brightness maximization `align.py`, and final coarse-to-fine normalized registration `direct.py`. The ETH orbital database query for this date returned no records. Seven observations at 20-second intervals constrain a single smooth orbit and fixed lens. The remastered film clock differs from the modeled orbit. The resulting path is a visual reconstruction, not historical telemetry.

**Inputs.** Baseline 18438. Isolated experiment 18440 input `8dc744ce3379d6dc27a0acd971c5dffe16acdd506f7d9b191200d48b954b19e7`. Restored both shader and night selection files after building. Fit with the 640 × 360 preview, then independently sampled the 3840 × 2160 reference at half-second centers of each second. Confirmed the 4K excerpt aligns with the long preview within one frame of that convention at three sample points. Rendered 1800 frames per version at 1920 × 1080, followed by fitted lens projection and 1280 × 720 encoding at 15 fps. Simulation frame order is deterministic. Timing of texture streaming can vary. No changes to the website.

| Median of 120 samples | Film | Baseline | Experiment |
| --- | ---: | ---: | ---: |
| Bright pixel fraction | 3.71% | 0.23% | 3.45% |
| Smoothed light correlation | 1 | .894 | .927 |

At six intermediate samples ten seconds away from the alignment anchors, median correlation was .894 → .923. Residual global phase-correlation translations on those samples in the experimental rendering were 0.40–0.99 pixels at 640 × 360. They measure a global shift and cannot bound local landmark errors. Brightness was tuned for this scene, so broader validation is needed before changing defaults. Visible discrepancies include diffuse cores, absent offshore lights, different sky glow, clouds, star field and spacecraft occlusions.

**Browser checks.** Both films and the analytical heatmap passed over tailnet HTTPS. The YouTube API initialized here but playback stalled. The local file picker was exercised with the 4K excerpt at three seeks. The original synchronization failed once at 273 ms offset. After making the reference the master, observed absolute offsets were 21, 18 and 8 ms two seconds after each seek. Independent playback and the difference chart worked after the YouTube timeout. Original footage and provider metadata are excluded from the server allowlist.

### Philippine transfer test · December 16

[Philippines](https://fedora.tailb4d960.ts.net:8448/iss/luzon/) uses [1:12:40–1:14:40](https://www.youtube.com/watch?v=RkEV4FljRaM&t=4360s) from the same film. Kept both renderer builds, night lighting, lens, attitude, nominal altitude, crop and threshold fixed. Refit only phase, node and playback factor on seven samples of the preview version. A local 4K excerpt matched the preview to within one frame at six sampled times. No separate weather, exposure or source-year correction. A geographic transfer check with the same camera and editing style cannot validate other orbits or other cameras.

Median bright coverage over 120 samples was 0.207% film, 0.000% baseline, 0.219% experiment. Median absolute per-frame error fell from 0.206 to 0.036 percentage points. Smoothed spatial correlation rose from .856 to .870 (.852 to .866 at six intermediate times). Both metrics improved on all 120 pairs. Visual review showed the core near Manila too bright on departure. The last 40 seconds have 0.361% bright coverage against 0.310% in the reference. More offshore points and flashes in the film. Browser playback tested on both pages, including three local 4K seeks each, variant switch and difference view. Philippine offsets 6, 11, 5 ms two seconds after seek. The reference excerpt and download logs returned HTTP 404 over the tailnet. Evidence in `dist/research/3cf89b11/iss/luzon`.

### Night airglow · December 16

Compared 24 matched poses per pass, with the station lighting held fixed, in builds 18440, 18441 and 18442. First shell looked like a thick orange rim and increased the Philippine error in the exploratory fit. Narrowed the apparent layer to 72–86 km and reduced the intensity. The final reproducible OpenCV measurement in scripts/iss/pass.py uses the fitted lens at pixel centers and reports sky-subtracted mean absolute profile error in 8-bit RGB units. China 2.99 → 0.76, Philippines 2.83 → 0.97. Evidence in iss/audit and iss/luzon/audit under the sprint output. Visual check at 5× gain on both passes, with simulator-only stills on both tailnet pages. No extra texture or ray march. This is an isolated patch, tuned on both profiles. Historical emissions, effects on the blog and temporal stability far from the planet remain unverified. No production defaults changed.

### Shenzhen exposure through zoom · December 16

Tested 145 poses from 90 to 2036 km in 1/32 zoom increments at nadir. Evidence under `dist/research/3cf89b11/ramp`. [Three-way zoom](https://fedora.tailb4d960.ts.net:8448/iss/ramp.mp4) replays the outbound frames in reverse for the second half, 24 fps, with a central 540 × 540 crop from each 960-wide canvas. Chromium verified both pages can play and seek to 4.3 s. The first altitude window made the lights fade far too fast at about 838 km. The second curve kept cores too white when looking down. The third preserves the oblique boost and reduces it at nadir. This approximates the change in apparent light concentration at grazing angles. No claim of calibrated radiance.

| Max grayscale step on fixed patch | 400 wide | 960 wide | 1920 wide |
| --- | ---: | ---: | ---: |
| 18442 ISS fit + airglow | 8.71 | 8.22 | 8.19 |
| 18443 smoother gain | 2.55 | 2.92 | 2.27 |
| 18444 angle adjustment | 1.14 | 1.26 | 0.93 |

The 18438 baseline at 960 measured 0.55 with much dimmer lights. Final values above use fractional crop coverage. The integer crop overestimated peak change. A rebuilt 400-wide capture using scripts/iss/zoom.cjs reproduced the result. Candidate 18444 input 6c99f378830cc607346a53cac2cd2550031f9a2c0493ad5d52629e4d003f24ff is reproducible with slant.patch + airglow.patch. The intermediate zoom.patch lives in the research output. On 24 oblique frames per scene, China correlation .929 → .934 and bright fraction 3.445% → 3.145%, trading a little brightness for structure. Philippines .871 → .872 and 0.213% → 0.206%. This check uses stills and crops before smoothing, so compare within this set. Earlier clips and website unchanged. The crop is still blurry below 200 km. Scaling emission alone cannot recover missing spatial detail.

A first sparse daylight check had one frame with a 0.674 level mean difference. The full 145-frame baseline / candidate / baseline repeat at hour 21 had a maximum mean absolute difference of 0.015 between the first two and 0.029 between baselines, with zero at the earlier outlier. No repeatable daylight regression. Firefox WebGL 1 background sun occlusion and diameter test passed (16 px vs expected 15.1). Two runs each in ABBA order, 1.20 M pixels, no context losses. Moving with clouds, median completed frame 0.76 / 0.80 ms baseline and 0.78 / 0.68 ms candidate, within run variation. Desktop measurements only. No test on physical mobile hardware and no basis yet for promoting these settings to production.

### District light detail and street arrival · December 16

At 90 km the default nadir captures used daytime imagery and a broad light estimate. The opt-in city path already had 516, 914 and 458 street features on the Shenzhen, New York and Tokyo passes, with 15, 20 and 15 vector tile requests respectively. The alternative uses the resolved photographic tone, color and road mask with no new sources or texture reads. The first attempt made bright roofs solid white. A second made all major roads glow gold regardless of the surrounding area. Favor the third local contrast curve, where line intensity and warmth depend on the neighborhood. Live WebGL captures in `dist/research/3cf89b11/nocturne`, with shader sweeps t/u/v, controls and per-host response counts. See the city selector on the [ISS page](https://fedora.tailb4d960.ts.net:8448/iss/). Checked both pages on desktop and mobile widths including all twelve images. These are matched renderer views and cannot validate real light placement.

| City mode | Mean grayscale | 99th percentile | Mean absolute detail |
| --- | ---: | ---: | ---: |
| Shenzhen | 33.47 → 30.72 | 78 → 142 | 2.77 → 8.32 |
| New York | 34.71 → 28.49 | 81 → 143 | 3.08 → 7.68 |
| Tokyo | 33.08 → 27.78 | 75 → 133 | 3.33 → 9.23 |

Detail is absolute residual against sigma-2 Gaussian blur. A higher value can include aliasing and does not prove realism. Unchanged vector counts, no failures. No street requests with city mode off. Build 18445 reduced the light during missing imagery from 45 to 21 levels and increased peak change on the offline 960-wide path from 1.26 to 2.63. Rejected for streaming. Build 18447, input eca23fb2492eb34f844f059760c8d9e0e50d49ce341db763b818b9248dc442e0, fades that treatment with the photo blend and suppresses it on the globe fallback. Restored the original offline values and 1.26 peak while producing byte-identical settled street images. Saved as scripts/iss/district.patch, following slant and airglow. Keep experimental while checking motion and photo bias.

The integrated renderer (18446) independently fades the first road atlas over 350 ms, with a 50 ms step cap. Sky fallback and terrain share the value. An existing atlas remains visible during pan replacement. No atlas-to-atlas crossfade at resolution changes yet. Verified intermediate fade and completion on Chromium and Firefox WebGL 1 on both integrated and trial builds. The native night page browser check was unintentionally flying to the US at startup instead of stopping over New York, confirmed from the pose trace. Start with an explicit New York daytime pose. Both browsers passed the New York, dateline and daylight release assertions, each requesting two pages. Map tests 168 Node and 37 bundled passed, Earth lint and typecheck passed.

### Street resolution changes · December 16

[Slowed 90 km comparison](https://fedora.tailb4d960.ts.net:8448/iss/#street-transition). Hold OpenFreeMap requests while the camera and terrain settle, then measure the mask swap in isolation at Shenzhen. The upper row shows 1.6× display brightness, the lower row the absolute change from the first frame at 9× gain, played at 12 fps. Both research pages decoded and sought the film over HTTPS. Controls 18446, first transition 18448, final 18449 input f00f121b590a9876841a6f302eb625f007993613265077491fc5706b91e787b9. Integrated in harp-earth's optional street path. No website deployment.

| Camera stopped at | Pixels changing by >5 levels | Peak mean step before | Peak mean step after |
| --- | ---: | ---: | ---: |
| Chromium 190 km, z10→9 | 11,672 | 7.13 | 0.50 |
| Chromium 90 km, z9→10 | 51,886 | 8.78 | 0.66 |
| Firefox WebGL 1, 4.2 km, z13→14 | 91,481 | 20.37 | 3.41 |

Each step is measured on pixels above the threshold between the settled endpoints. Endpoint differences between builds were at most one 8-bit level in each channel on those three paths. Firefox's original 90 km view had *zero* changing pixels. Its non-mipmapped road atlas returned the line itself when estimating surrounding road density. Subtracting it removed regional roads. The WebGL 1 path now keeps half strength. 27,417 pixels changed at 90 km, peak step 1.17 vs 7.36 mean endpoint distance. No such fallback for WebGL 2.

Stack the prior mask under the current one if zoom changes and the pair fits the GPU texture dimension limit. Store both geographic transforms, taking the short path across the dateline. Blend light contributions over 350 ms at constant sampler count. The previous GPU texture is disposed immediately. Only the current rows are copied on the next change. This costs extra upload bytes and retains the second region until the next atlas or teardown. The 5 × 7 tile pair holds 2.19 MiB before mipmaps. Oversized pairs retain the immediate swap. No new tile sources. Same-level pans continue to reuse their geographic alignment.

The first motion fixture started in the wrong direction and incorrectly assumed a fixed atlas size. Corrected it to wait for the requested zoom and an actual fade. Over four quick 90↔190 km crossings, z10 → 9 → 10 → 9 → 10, the request counter stayed at 40 from the first coarse arrival through all reversals. Peak mask width × height 1280 × 2048. Evidence under `dist/research/3cf89b11/switch`, including motion.json in 18449chmotion. Separate live regression fixture `node scripts/check-earth-road-transition.cjs` uses EARTH_PREVIEW_URL and the usual live imagery token. In the repeat, largest steps accounted for 8.1% and 14.3% of endpoint change in Chromium and Firefox. Tests cover interrupted fades, reuse, disposal and row ownership. All 168 Node and 37 bundled checks, lint and typecheck passed.

### Skyline arrival on constrained connections · December 16

[Matched descent clips](https://fedora.tailb4d960.ts.net:8448/#center-block) show the previous scheduler on the left and the new one on the right. The first Manhattan footprint got headers quickly but its 403 kB competed with terrain, imagery and neighbors. The z13 parent in each test city had a merged feature with no usable heights. Keep z14. During a rapid constrained descent prioritize the central footprint, limiting concurrent imagery requests to four while respecting lower provider limits. Let existing downloads finish. Release on completion, after 900 ms of continued movement without approach or at most 6.5 s after approach while stopped. Three slots delayed image refinement and five slowed the skyline.

| Single recorded run | Center 90% opacity, seconds | First mean imagery deficit below 0.2 levels, seconds | Moving p95 interval, ms |
| --- | --- | --- | --- |
| Midtown | 9.47 → 4.94 | 4.87 → 4.67 | 20.5 → 19.9 |
| Chicago | 6.69 → 3.07 | 3.95 → 4.00 | 19.0 → 19.4 |
| Tokyo | 10.09 → 6.09 | 5.64 → 6.61 | 20.4 → 18.9 |

Measured after the stop at 4.67 s. Neighboring towers can still arrive in obvious groups. The Tokyo imagery delay is visible even though time-weighted average missing levels over the first 8.33 s improved in all three runs. On the separate Manhattan double descent building traffic fell from 828 to 407 kB. Unthrottled Manhattan completed 21 building requests without errors. Some runs shared the GPU. Treat timings as indicative. Videos use approximate optical flow alignment and the table uses renderer timestamps.

Reproduce from the map workspace with a local viewer origin in EARTH_PREVIEW_URL. Repeat for chicago-descent and tokyo-descent. Omit EARTH_FLIGHT_HOLD for reversal checks. Evidence under dist/research/3cf89b11/footprints includes baseline-*, final-*, reverse-*, report.py and strip.py.

```sh
EARTH_FLIGHT_ROUTE=city-descent EARTH_FLIGHT_NETWORK=constrained EARTH_FLIGHT_HOLD=1 EARTH_RECORD_VIDEO=1 \
  node --env-file=../site/.env.development scripts/check-earth-navigation.cjs /tmp/earth-midtown-hold
```

### ISS combined lighting and native night map continuity · December 16

Replayed all 1,800 poses on each path with slant, airglow and district applied in order. Build 18454 input db32a1d9. The district term is inactive at orbit height. China stays on page 13-3. The [Manila crossing](https://fedora.tailb4d960.ts.net:8448/iss/luzon/#crossing) switches from 13-3 to 13-4 at about 76 s. Inspection revealed a brief collapse of fine lights in both experimental runs. The loader lowered the entire native page to zero before installing the next. Their shared 1024 × 512 pixels differed by only 0.144 red channel codes on average. During the swap, fade toward the spatial intersection of the two page masks, then expand. This retains the existing sampler count and lets an interrupted transition reverse. The shared fix is in harp-earth. The lighting patches remain isolated.

Replayed the nine-second crossing from 72 s on both builds, then all 1,800 Luzon poses on 18455 input e8ce3dae. In the full encoded runs, minimum / median Laplacian variance in the city crop went from 3.43 / 91.93 to 89.64 / 93.60. The new crossing check failed on the earlier recording and passed on the new one. This is a measure of local edge contrast on the matched path. No inference about real absolute brightness. See scripts/iss/README.md and dist/research/3cf89b11/integrated.

| Median absolute bright area error (percentage points) / spatial correlation | Baseline | First ISS experiment | Combined |
| --- | --- | --- | --- |
| [China](https://fedora.tailb4d960.ts.net:8448/iss/) | 3.185 / .894 | .469 / .927 | .571 / .933 |
| [Philippines](https://fedora.tailb4d960.ts.net:8448/iss/luzon/) | .206 / .856 | .036 / .870 | .031 / .872 |

The combined model darkens China too much in the middle 40 s. Both simulator versions still show smooth white patches where the film resolves many small lights, and miss scattered offshore lights. Keep both options. Browser verified the three versions, seek and playback, synchronized difference correlation at 70 s, the crossing video and page widths 320, 390 and 1360 on both Tailscale pages. The reference excerpt remains private. Default build 18456 passed Chromium and Firefox WebGL 1 night checks including dateline and daytime release. Live LA pilot loaded four tiles and recovered from re-entry with no additional request. Partial failure and local-only checks passed. Unit tests 169 + 37, lint and typecheck passed.

### ISS faint lights and temporal sampling · December 16

[Motion clips on the tailnet](https://fedora.tailb4d960.ts.net:8448/iss/#spark). Evaluated 38 settings including control in dist/research/3cf89b11/spark. Kept the source maps fixed except for four offline prefilter trials. Methods included mip-biased local contrast, anisotropy, a coarse-map residual, sharpening the source before mip generation and a low-signal exposure curve. The latter retains one texture lookup. The curve in scripts/iss/faint.patch is experimental. Input be7a753a on port 18457. See scripts/iss/README.md for replay. No production changes.

| Median local peak pixels in 24 samples | Film | Combined | Sharpening c | Faint lights |
| --- | ---: | ---: | ---: | ---: |
| Southern China | 1199 | 357 | 555 | 416 |
| Luzon | 286 | 57 | 96 | 72 |

A separate 24-frame sample per pass shifted by two seconds yielded 355.5 → 423.5 and 55 → 73.5, still far from 1183 and 289.5 in the film. China spatial correlation changed .9333 → .9360 and absolute bright area error .584 → .602 percentage points. Luzon correlation .8713 → .8692 and error .030 → .025 pp. The reference has offshore light and weather missing from the simulation. The halos around strong sources remain too smooth.

| Mean absolute grayscale change at fixed ground points | Combined | Sharpening c | Faint lights |
| --- | ---: | ---: | ---: |
| China 12 s | 1.82 | 3.74 | 1.66 |
| China 65 s | 1.54 | 2.69 | 1.41 |
| China 105 s | 1.32 | 2.12 | 1.19 |
| Luzon 76 s | 2.18 | 4.04 | 2.05 |

Use the same 7,122 / 10,079 / 10,599 / 1,018 baseline points per clip. All tests use lossless 1920 × 1080 captures for motion. Reject strong sharpening despite gains in the stills. The milder version partly trades peak intensity for stability. Next investigate higher source resolution with bounded downloads before further contrast work.

### Higher resolution night imagery · December 16

[Interactive China](https://fedora.tailb4d960.ts.net:8448/iss/viewer/rendering_globe-atmosphere.html?nightImagery=regional&cloud=off&sun=9&view=22.6,113.8,0,560000,42,0) and [Manila](https://fedora.tailb4d960.ts.net:8448/iss/viewer/rendering_globe-atmosphere.html?nightImagery=regional&cloud=off&sun=9&view=14.6,121,0,560000,42,0). Choose NASA detail on either matched ISS page. Kept the new path opt-in. Default LA pilot and local-only modes remain available. The moving region excludes |latitude| ≥ 85° and respects Save-Data. No new sampler or hosting dependency for the website. Direct GIBS availability matters to the live experiment. Peak resident decoded tile content is 16 × 256² RGBA pixels (4 MiB) plus one packed 1024 × 2048 canvas and its single-channel GPU texture. Temporary repack copies, mipmaps, browser caching and other layers add overhead. No total traffic cap across arbitrary travel.

Eight initial shader variants in dist/research/3cf89b11/viirs. A straight replacement cut the apparent bright area of southern China roughly in half. Selected an empirical 0.395 exponent on the composited signal. The unfiltered version showed excess flicker. Compared mip biases 0, +0.45 and +0.9 using the same baseline points. Chose +0.9 for the regional sampler alone. Discarded intermediate build 18462 because it also changed LA filtering. Checked the compiled shader strings on final 18464 (combined patches, input f793ec0b) and 18463 (normal, input 354f2873). The intermediate build’s manifest was calculated while its inputs were changing and must not be used. Reproduction in scripts/iss/README.md. Supporting capture harnesses, local NASA response cache, logs, peaks.py, checkfinal.cjs and comparison sheets under viirs.

| Full 120-sample median | China | Philippines |
| --- | ---: | ---: |
| Peak pixels, film | 1181 | 290 |
| Combined | 344.5 | 55.5 |
| Regional unfiltered | 710.5 | 126 |
| Regional filtered | 572 | 89 |
| Spatial correlation, combined → filtered | .9331 → .9369 | .8724 → .8776 |
| Absolute bright area error, percentage points | .571 → .363 | .031 → .037 |
| Tile requests / encoded bytes | 23 / 600836 | 30 / 189395 |

Across four independent 30-frame sequences the mean change at baseline points was 3.53 / 3.34 / 3.09 / 3.97 unfiltered, 2.01 / 1.89 / 1.78 / 1.79 filtered, 1.82 / 1.54 / 1.32 / 2.18 combined. Residual temporal variation over China and excess glow in bright cores justify keeping the experiment separate. The first live Chinese interactive view requested 16 PNGs, 405265 bytes. Full recordings reused local responses, so their byte totals are payload sizes. No timing claims for live service. Verified 171 Node tests and 37 bundled tests, typecheck, lint, Chromium and Firefox base page checks, synthetic failed-tile recovery, atlas reuse, date line and polar limits.

Interactive Manila loaded 16 live tiles (92572 bytes, no VIIRS failures). Mapterhorn /6/54/28.webp returned HTTP 404 twice. The viewer continued to render and accept zoom input. Verified switching between all four recordings and matching correlation at 70 s on both Tailscale pages.

### Missing terrain over ocean · December 16

Traced the live Manila error to 6/54/28.webp. Its 512-pixel parent at 5/27/14 has a constant sea-level quadrant and all four direct children return 404. Read the [Mapterhorn planet archive](https://mapterhorn.com/data-access/) directories, ETag fa356a37f6efbb757fe00d1767bddf01-2650. The archive contains 13,485,266 addressed tiles through z12. None have an absent ancestor. The exact mask had 1,799 maximal absent branches but added 5,189 gzipped bytes to the optional open terrain chunk. The accepted coarse mask through z7 adds 1,273 bytes gzipped (9,491 → 10,764). Enumerating all 22,369,621 possible tile positions through z12 found 8,791,119 of 8,884,355 absent positions skippable and zero present positions skipped. This is snapshot coverage, not a guarantee about future archive versions. The mask changes the fetch decision only. Existing terrain and imagery refinement, regional lookup, baseline fallback and explicit repair remain available.

| Scripted descent and return | Before responses / 404s | Coarse mask responses / 404s |
| --- | ---: | ---: |
| Pacific | 34 / 28 | 6 / 0 |
| Atlantic | 40 / 35 | 5 / 0 |
| Manila | 28 / 1 | 27 / 0 |
| Hawaii | 33 / 3 | 32 / 0 |
| Canaries | 26 / 0 | 26 / 0 |
| Nepal | 29 / 0 | 29 / 0 |

Every path saw the same set of successful terrain URLs. Counts include duplicates. Five stops over water, four elsewhere. At 46 km camera distance, ocean and Nepal frames were pixel-identical and mean absolute differences for all other frames were below 0.001 display levels per channel. The Atlantic view was mostly dark. These checks establish request savings and visual continuity for the recorded views. They do not measure latency on user hardware.

Evidence in dist/research/3cf89b11/missing including flight.cjs, ocean.cjs, report.py, water.py, responses and matched screenshots. Builds 18463 control, 18465 full, 18466 compact, 18468 final with warning-free JSON import and byte-identical open terrain bundle, input 38dc88f6. Verified 171 Node and 38 bundled tests, lint, typecheck, and live simulated damage and repair for Terrain-RGB and z14 Mapterhorn. Only pre-existing webpack size warnings remain. Updated the Tailscale ISS research viewer to build 18467 with the same mask and verified both interactive views with no failed responses. Refresh instructions in docs/earth-renderer.md. No production deployment.

### Cold preview upload · December 16

In blog/probe.cjs on build 18468, fresh local Chromium with Vulkan spent 201 ms (390 × 844, DPR 3, 4× CPU slowdown) and 257 ms (1440 × 900) inside the first 224-pixel canvas putImageData. Painting the pixels before upload took 37 and 5 ms. The willReadFrequently hint in blog/cpu.cjs still saw 302 and 261 ms uploads. Dropped that idea. The default headless GPU configuration timed out waiting for WebGL readiness. This iframe fixture omits the site's own preview and runs on desktop hardware. It cannot predict real mobile load time. No shipping change.

### Reusing the host globe · December 16

Mounted the verified renderer under /harp ahead of the existing Gatsby public tree over local HTTP. The first canvas upload was expensive only on the host. React hydration and the iframe often repeated the same CPU projection, while the subsequent pixel uploads were under a millisecond. The host and iframe share the generated opening script. On the first iframe paint only, copy the matching host canvas for a default sunrise with identical elapsed time, viewport, UTC day and canvas dimensions. Leave host hydration alone. Older hosts, standalone demos, fixed sun, shared cameras and mismatched frames still compute their own projection.

Three alternating fresh Chromium Vulkan runs per route and size. Median milliseconds from iframe navigation to the end of the first canvas write. Phone-sized runs emulate 390 × 844 at DPR 3 with 4× CPU slowdown on a desktop GPU. Desktop is 1440 × 900 at DPR 1.

| Route | Before | Reuse |
| --- | ---: | ---: |
| Phone homepage | 35 | 26 |
| Phone /blog/earth/ | 38 | 29 |
| Desktop homepage | 10 | 6 |
| Desktop /blog/earth/ | 10 | 7 |

The homepage WebGL ready message barely changed (203 → 205 ms phone, 72 → 71 desktop, measured from iframe navigation). No claim of faster GPU startup. The first host upload and hydration are still candidates. The homepage cards cover most of the small globe on mobile during departure. Left website styles intact.

Verified build 18469 input 9e1aacb9 against the site importer without installing it. Chromium and Firefox gave zero different RGBA bytes for the matching 1700 ms pose. Fixed sun, shared view and a portrait viewport all redrew independent nonempty images. A 960 → 930 width-only change also redrew but the projection remained identical because height constrained the globe. Added missing, matched and invalidated host cases to scripts/check-earth-opening-color.cjs. Mean per-channel differences from the first live globe were 3.18, 4.21 and 3.36. Firefox WebGL 1 and Chromium WebGL 2 both deferred cloud noise until Explore. Typecheck, lint, 171 Node and 38 bundled tests passed. Evidence under dist/research/3cf89b11/blog in ab.cjs, final.log, report.py, handoff.jpg, match.cjs, match.log, color.log and wide.log. No production or Tailscale change.

### Live forecast cloud banks · December 16

[Six matched views](https://fedora.tailb4d960.ts.net:8448/#forecast) and [interactive forecast](https://fedora.tailb4d960.ts.net:8448/forecast/viewer/rendering_globe-atmosphere.html?view=39,-97,0,2000000,18,0&sun=10.99&cloud=forecast). Added cloud=forecast to the example and the host URL allowlist. No change to default historical coverage or the website installation.

The 12 UTC NOAA GFS run valid at 18 UTC on December 16 exposed dark rounded holes, sharp internal rims and flat shelves over the central US. The noise field selected discrete cloud genera across a 1-degree forecast map. At altitude, a tiny weather change could swap the entire vertical density profile. Preserved this local model below 55 km. From 55 to 115 km blend in wind-stretched, band-limited columns using separate low, middle and high fractions. Self-shadow probes follow the same blend. Resolved patterns within a forecast grid cell are illustrative. No claims about the accuracy of the simulated local wind or position of individual clouds.

A first optical model was too uniform over the Atlantic and the US. Reduced background extinction and exposed more gaps. Direct evaluation of the second variant cost more than the original on the bank. Reused the existing cached column integration to bound work at distance. Median cloud GPU times in milliseconds from 12–13 timer queries during each 75-frame heading sweep at 1200 × 760, NVIDIA Chromium Vulkan, 64 steps, 780-pixel cloud buffer width. Compare builds 18469 and 18470. These are single sequences, not hardware-independent estimates.

| Altitude | Original | Direct trial | Cached |
| --- | ---: | ---: | ---: |
| 8816 km | .831 | .614 | .644 |
| 1925 km | .589 | .776 | .738 |
| 127 km | 2.162 | 2.417 | 1.228 |
| 25.6 km | 2.149 | 2.294 | 2.156 |

Accepted the 0.15 ms regression at 1925 km for the visible improvement. A separate descent test caught an undefined macro outside the cloud renderer. Provided a default for shared shader users and rechecked water reflections at cloudbank. Build 18472 passed cloud checks on Chromium WebGL 2, Firefox WebGL 1 and Chromium without depth textures. Added a synthetic four-region forecast gradient check. A finer sweep around 55 km showed an abrupt change in step refinement. Blending that refinement with the same weight reduced mean absolute green-channel change across a 20 m step from .545 to .088 display levels on ascent and .639 to .152 on descent. This measures the central 400 × 250 pixels over one US bank. Other angles and the cost of first program compilation are open.

Final build 18473 c04ef5c0 passed the crossing sweep, importer verification, typecheck, lint, whitespace and 172 Node plus 38 bundled tests. Viewed the gallery on the tailnet and decoded all twelve images. Both Chromium and Firefox recovered after simulated HTTP 503s for two consecutive GFS inventories while historical coverage was held back. Both showed the 2048-pixel fallback, then loaded a live 512-pixel forecast after reselecting it and reused it across another preset switch. One inventory and three byte ranges supplied the live data. No full forecast file, production site change or new hosting service. Live weather may differ from the recorded comparison.

Reproduction and evidence under dist/research/3cf89b11/weather. Run live.cjs PORT base against the old renderer, linked.cjs PORT revised on the current one, bench.cjs PORT NAME for GPU timing, sweep.cjs PORT NAME for crossing and fallback.cjs VIEWER_HTML_URL for failure injection. The fixed stills require the same NOAA run. Other files include the shader trials, before and after images, add.py, gallery.cjs and check2.log. Repeated the full cloud matrix on 18473 after the final adjustment. All three paths passed (check3.log). Also verified the actual forecast with depth textures disabled (nodepth.cjs). The tailnet serves only the paired images and allowlisted browser assets.

**Repeatability and hard edges.** The archive in weather/run.json pins all four NOAA responses by URL, Range and SHA-256. Payload total 239650 bytes. The decoded RGBA SHA-256 is c4ccf51f50e8f6aa08ae908a563a54a2fa815200aa9ba429f7233a6e3290795d. Use replay.cjs 18473 replay for the same weather after the model run expires. This serves the earlier bytes to the worker for measurement only. The worker timestamp in a replay is the current time slot. Do not use this as a live forecast. Mean absolute RGB differences between replay and live capture were below .0012 display levels in all six 1000 × 600 crops. Kept raw files off the tailnet.

In gradient.cjs, compared local genus selection with cached density for a constant 209/255 input in all three channels. Four regions, four height bands per region, at 480 km. Fraction of three-pixel samples with absolute second difference above 80 dropped from .826% to .020% in Chromium and .823% to .019% in Firefox. Average adjacent contrast in cloudy areas increased from 2.89 to 5.87 in both. The cloudy fraction of these samples also changed from .747 to .918, so this is a check for loss of detail and hard contours, not a calibration of physical coverage.

### Through the forecast layers · December 16

[Six descent films](https://fedora.tailb4d960.ts.net:8448/#weather-flight), original left and revised right. Same archived NOAA bytes as the regional comparison above. Each ocean path descends from 210.78 km to 108 m with tilt 24° → 78° and heading −30° → 18°. Matched all 181 camera altitudes within 1 mm. The Central US ground height varied by up to 4.16 m late in the approach so the encoded comparison stops after the 158 matching frames. Each source is 800 × 480 at 15 displayed frames/s. Readback and JPEG encoding are part of capture and the videos do not represent interactive frame times. These runs have no imagery token. Some water-only Mapterhorn archive requests returned 404, including 6-7-26.pmtiles.

The new regional deck revealed an older problem below 55 km. At 2 seconds over the Pacific a curved boundary separated a sheet of stratus from broken cells. Continuous genus crossfades fixed the contour but evaluating two genera per layer was expensive. The first trial paused for 2.97 s at a program switch. A dynamic loop trial took 5.97 ms on the low-deck GPU test. Chose continuous profiles that share noise between overlapping low and middle decks. Variable ice, thin cirrus, rising cells and deep convection contribute separately. Skip procedural noise in empty height intervals. Keep the same forecast program through the descent, fading its cached columns out. On the first Nebraska pass, synchronous draw plus readback at 53.9 km took 15 ms on the control and 2.5 ms on the revision. A separate 229 ms stall at 4.78 km is unresolved. This measurement includes GPU synchronization and does not establish compile or display latency in isolation.

| 75-frame heading sweep | Old median cloud GPU ms | Paired genera | Shared sheets and early exits |
| --- | ---: | ---: | ---: |
| Low Pacific | 3.17 | 3.55 | 2.79 |
| Nebraska | 3.52 | 4.54 | 2.96 |
| Middle | 1.93 | 2.54 | 2.10 |
| Storm | 2.80 | 4.31 | 3.89 |
| Ice | 3.62 | 5.36 | 4.43 |

Single runs on desktop Vulkan, not mobile. Last timings from build 18475 with the revised forecast and original water. The extra cost remains a concern in storms and ice clouds. The forecast is opt-in. The maximum change in frame-average green over the storm at frames 26–79 dropped from 18.1 to 7.0 levels. Some decks still flatten out inside the cloud.

The precision fixture waited for cloud-volume history on a starting orbit that never rendered volume. Start at its existing ridge. The old color heuristic counted 55,345 warm pixels as leaked terrain on the control and 55,455 on the trial. Inject diagnostic green at the final cloud output, preserving the sampled opacity and depth test. Zero leaks on the revision. A 160-step reference could match balanced adaptive sampling exactly. Switching to 251 made the comparison independent. Temporal ridge error 0.80, forecast opacity RMS 3.16, cached regional opacity RMS 12.04. Added a separate check for discontinuities in local forecast density. Chromium, Firefox WebGL 1 and no-depth cloud suites passed on 18476.

Evidence under dist/research/3cf89b11/weather. Use fly.cjs PORT TAG, stats.py TAG, sheet.sh TAG, cost.cjs PORT TAG, precision4.log, check4.log and films.sh. The latter expects flight and flightnew. Tests for the earlier variants used candidate.cjs with seams, loop and strata. Refer to the original source snapshots for those injections.

### Pacific reflection boundary · December 16

Reproduced with clouds off at view 29,-136,0,1700,68,9 and sun 13.59. Disabling water removed the edge. The sparse mask had nine resident pages and ten positive fades. Clear stale fades on replacement and limit the blend near edges to the minimum available neighbor fade, including corners. No extra texture or draw. A fixed 0.38 tile width dulled nearby reflections. A derivative-based width left dashes offshore. Keep the distance variant, 0.006 to 0.45 tile widths over 0.6 to 2 km.

| Build | Median / p95 edge step | Campus Point mean blue / horizontal contrast |
| --- | ---: | ---: |
| 18473 original | 26 / 29 | 66.57 / 0.973 |
| 18476 fixed | 8 / 10 | 53.54 / 0.535 |
| 18477 derivative | 20 / 72 | — |
| 18478 distance | 7 / 8 | 66.56 / 0.974 |

In weather/rim.cjs the edge step is each column's largest adjacent vertical green change in x 425–684, y 60–169 of the 800 × 480 static capture. The separate live coastal check in coasts.cjs uses x 250–649 and y 300–459 at 800 × 500. See coastmatch.jpg and endquick.jpg. On the low flight frame 145 went from 26 / 29 to 3 / 4. Frame 180 includes the horizon and went from 79 / 97 to 41 / 46. A broad dark band remains. Investigate the Pacific 6-7-26.pmtiles 404 separately.

[Flight gallery](https://fedora.tailb4d960.ts.net:8448/#weather-flight) uses endfilms.sh with flight and flightend. Five pairs use all 181 frames, Nebraska ends after 158 matched frames before terrain diverges. Final viewer 18478 input 4b710f0f. Verified all six movie lengths, playback and seeking, served HTML equality, forced NOAA failure and recovery in Chromium and Firefox, and a Firefox low flight. See playsfinal.log, tailfinal.log and ffend.log. Passed 172 Node and 38 bundled tests, typecheck, lint and site import verification. Tailnet preview only.

### Empty regional archives · December 16

The Pacific error came from the independent survey directory. Checked all 458 Mapterhorn regional archives against the existing global z6 overview. All are present. The generator now asserts that invariant on refresh, so no extra coverage data ships. The reader skips 1,561 empty regions before opening a directory, still allowing explicit repair. A newly surveyed region outside the current snapshot needs a refresh for automatic discovery.

Compared 18478 and 18480 (5ec9bc84) via missing/deep.cjs, a 1700 → 650 → 1700 m flight. Regional directory 404s fell from one to zero on each of the Pacific and Atlantic passes. Campus Point and Hawaii retained five and four successful range responses respectively and both still reached z16 terrain. Screenshot review in missing/deep.jpg showed near-black Atlantic and dark Campus lighting at sun=18 in both builds. Repeat in daylight before drawing visual conclusions. Generator, clean output build, 172 Node and 39 bundled tests, lint, types, site import verification and whitespace passed. This build is local.

### Daylight terrain and open imagery · December 16

Repeated 18478 and 18480 in daylight. In missing/ run noon.cjs and atlantic.cjs from the repo root with either port. Use the latter for the Atlantic because sun=12.5 corresponds to dusk there. Both coasts have a blue or green wash in the token-free overview. It persists on both sides of the survey change. At 650 m the mapped lagoon is visible separately. Choosing WorldCover resolves the coast in both Campus Point and Maui. A rectangular offshore color change remains near the Maui horizon. Default imagery selection is unchanged to avoid extra requests and preserve the overview-only mode.

[Compare the Campus Point imagery](https://fedora.tailb4d960.ts.net:8448/#shore) at 650 and 1,700 m. Same terrain configuration, two different source dates. Across a trail patch in the near frame the average absolute horizontal / vertical luminance steps were 0.61 / 2.00 (WorldCover) and 4.67 / 10.71 (NAIP). At the beach 1.00 / 3.69 and 3.61 / 8.90. More detail also appears in open water, including static whitecaps. This metric measures contrast, not elevation accuracy. See missing/paths.py and study.jpg. Next isolate the hard edge between offshore NAIP detail and adjacent open water on the 1,700 m pass.

Planetary Computer rejected NAIP z9 and z10 in the original pass, explicitly citing minimum 11. Seasonal Sentinel-2 rejected z8 and returned 200 at z9. The shared source metadata and tile URL checks now use these minimum levels. 18481 (9acc1310) reached z18 on Campus Point with 64 successful tile responses and one successful mosaic registration, no errors. The prior run had 3 HTTP 400s in 92 responses. WorldCover returned 38 and 26 successful responses respectively at Campus Point and Maui. Live request totals vary with timing. Run missing/naip.cjs and esa.cjs with the build port.

173 Node and 39 bundled tests, lint, types, whitespace, clean output build and site import verification passed. Tailscale forecast viewer serves 18481. Checked both slider poses, decoded image dimensions, split, and viewer link responses at desktop Chromium and phone-width Firefox. Checked forecast outage recovery again in both browsers. Evidence in missing/checkshore.cjs, shore-*.jpg and zoomtail.log.

### Offshore sun glitter · December 16

[Campus Point turn](https://fedora.tailb4d960.ts.net:8448/#glitter), 18481 → 18483 (1f5f1246). Evidence under dist/research/3cf89b11/surf. In shots.cjs the boundary persists with reflection bypassed, in the photo-only shader and within individual z17 NAIP source tiles (sheet.jpg). Both sides of the edge had full mapped water coverage. Tests of increasing mip bias from 1.5 through 4.5 in biasrun.cjs reduced the variation but softened foam and exposed a dotted grid (sweep.jpg). Rejected.

The NAIP experiment uses only existing water polygons and spare space in the wave texture. Two sweeps of a 128 × 128 grid estimate distance to land or missing data in two-metre units, using city-block distance. An extra 16 KiB per partial mask change, no extra sampler. A warm Node microbenchmark of the scans alone took 0.049 ms median, 0.054 ms p95 over 1,000 iterations at 64 m spacing. No GPU timing inference. Suppress baked glint away from land and near sea level during daylight. Keep the existing reflected sky. Tried three water colors in shorerun.cjs and three strengths of ripples in ripplerun.cjs. The darkest trial made a sharp contrast with the near-shore area. The strongest ripples looked grainy. Picked the middle ripple setting in the simple model only. The full coastal shader retains its existing wind response.

| Campus Point samples at 1100 × 700 | Original red standard deviation | Final |
| --- | ---: | ---: |
| Smooth strip | 0.6 | 1.1 |
| Glitter strip | 16.1 | 1.9 |
| Breaking waves | 30.5 | 30.9 |
| Kelp | 8.2 | 9.0 |

See stats.py and campus1848{1,3}-orig.png. Ran sweep.sh at Campus Point, Laguna Beach and Lake Tahoe for two headings and return. Observed similar lake color at Tahoe and fewer stationary white flecks at Laguna Beach. Timing-dependent tile arrivals remain in live comparisons. Reused local imagery where available. movie.cjs captured 91 frames per build moving from 1,700 to 1,050 m and back with a 26° heading change. Measured target distance agreed at every sample. frames.py measured median frame-to-frame absolute luminance change of 9.87 → 1.45 in a fixed offshore crop. Water also darkened (frame means 68–77 → 53–56), so this is a visual diagnostic affected by motion and tone. The lighter underwater colors and bright reefs of other regions need more coverage. The sea-level heuristic can include low inland lakes and the grid may miss narrow land features. No changes to other imagery sources.

Verified clean output, consumer import, 174 Node and 39 bundled tests, typecheck, lint, whitespace, Firefox WebGL 1, Chromium default and coastal captures. The initial H.264 recording gave Firefox a media error on seek. Re-encoded from the frames at 15 fps and 1760 × 560 with Main profile, no B-frames, two references and a 15-frame GOP. Playback and seek passed twice on both browsers through tailnet HTTPS (check.cjs). The forecast viewer serves this build. NOAA fallback and recovery passed again. No production publication.

### Ocean classification and shallow banks · December 16

[Key West, Lake Pontchartrain and Campus Point](https://fedora.tailb4d960.ts.net:8448/#shoals) on build 18485 (da8b2f08). The 18483 altitude test recolored a near-sea-level lake. OpenFreeMap has water class information even in the same tile as the Pacific, a lagoon and pools. Store 32 × 32 bits of ocean coverage after the 256 × 256 water bits, an extra 128 bytes per water tile in the decoder. The prior bytes still control all water reflections. Intersect both masks for the NAIP distance field. No extra request or texture. The 18484 class-only trial recovered the lake but still darkened the Keys. Of three parameter sweeps in surf/color.cjs choose .11–.26 excess cyan in linear photo RGB for retaining wide turquoise banks. The lower threshold let a little more glare through at Campus Point, the higher one darkened the channel edges. This is a color heuristic. Reef detail under turbid water can still be lost. The diagonal source exposure change in Florida remains.

Evidence in dist/research/3cf89b11/wet. list.cjs downloaded 12 z14 samples (11 unique tiles, Campus and Pacific share one) from OpenFreeMap 20261214_190122_pt. verify.cjs compared every coarse center against the old full-resolution rasterizer on just ocean features. All 12,288 tests agreed and the original water masks were byte-identical. Run check.sh PORT default from the repo root with OUT set. compare.py from wet compares two headings and a return, same projection with local NAIP responses, clouds disabled. In the initial crops, mean absolute channel difference from the unfiltered 18481 render fell from 67.59 to 0.028 at Pontchartrain and 57.93 to 0.079 at Key West. This checks preservation of the photo, not measured water depth. Campus glare red-channel deviation was 16.09 unfiltered, 1.92 on 18483 and 1.93 on 18485.

Checked Firefox WebGL 1 and Chromium default and Chromium coastal at Key West. Coastal still shows more reflected sky. Verified 175 Node and 39 bundled tests, types, lint, whitespace, standalone build and site import. Tailscale forecast viewer now serves 18485. All three dashboard pairs, sliders, link targets, and forecast failure and recovery passed on Chromium and Firefox. No production changes.

### Mapped street lamps and roofs · December 16

Both Tailscale viewers had a host allowlist that omitted the PMTiles archives. Added the two exact resource patterns to the local server. The new browser check requests a tilted Paris night view through the supplied renderer URL and requires HTTP 206 archive responses plus actual roof and lamp instances. Final runs received 12 range responses on the forecast viewer and 13 on the ISS viewer. Earlier paired captures (roofmatch/paired.log) showed 996 shaped roofs in loaded Paris tiles, 2269 in Zurich, 537 in Midtown, 135 in Tokyo and 1522 in Berlin. These counts include offscreen geometry.

[Street lamp comparison](https://fedora.tailb4d960.ts.net:8448/#fixtures). In dist/research/3cf89b11/roofmatch run lamps.cjs PORT paris berlin zurich midtown from the repo root. Compare old.log (18485), focus.log (18486, prioritize the ground near the view target), cone.log (18487, estimate the ground frustum from target and camera coordinates) and view.log (18488, use heading and tilt directly). Keep camera-relative distance for the 1770 m query radius. Penalize lamps outside the approximate view when ranking excess fixtures. This allows for terrain relief. The light mesh and budgets of 850 and 380 are unchanged. The renderer still refreshes the mesh at most once every 220 ms.

| Pose | Original projected | Focus | 18488 | Original → 18488 pixels brightened |
| --- | ---: | ---: | ---: | ---: |
| Paris tilted | 36 | 576 | 571 | 1413 → 12230 |
| Paris reverse | 97 | 583 | 548 | 3067 → 8528 |
| Paris street | 102 | 274 | 356 | — |
| Paris higher | 0 | 711 | 523 | 0 → 7450 |
| Berlin tilted | 242 | 541 | 603 | 9056 → 12614 |
| Berlin street | 175 | 253 | 470 | — |
| Berlin reverse | 121 | 486 | 564 | 8102 → 12750 |

Projection ignores occlusion. pixels.py 18485 18486 18488 counts red differences above 10 between screenshots with the lamp mesh enabled and disabled at 1100 × 700. Build 18488 retains more nearby lamps in steep views and brightens more pixels than focus in all six Paris and Berlin pairs. Paris tilted coverage grew from 5 to 49 of 77 cells of 100 × 100 pixels. Straight-down counts held in both cities. Zurich and Midtown projection counts were unchanged. Midtown's initial screenshots include other changes in both directions, so exclude them from pixel conclusions. Lamp-only gallery pairs amplify the positive difference by five. Full scenes show twice display brightness.

bench.cjs alternates the two selectors in Node on synthetic records. Median per selection across 200 measured calls rose from 0.386 to 0.398 ms at 3000 points and 1.890 to 1.925 ms at 12000. These exclude mesh updates, streaming and GPU costs. Build 18488 (f80965ac) verified against the site importer. 176 Node and 39 bundled tests passed, plus lint, types, and gallery controls for all four pairs and both modes in Chromium and Firefox. Both browsers recovered from simulated NOAA failure to the 18 UTC run. Forecast preview initially used 18488. ISS stays pinned.

### Street lamp continuity · December 16

The 18488 process exited with SIGTERM after writing 24 rows. A clean repeat in roofmatch/repeat returned zero and matched every row. pan.cjs sweeps 60 degrees in one-degree increments at nominal 70 ms intervals. Track seed membership changes inside the central 85% of each axis within 1400 m, ignoring occlusion. Pressure on the selection boundary caused 145 changes during the Paris turn with up to 15 in one step. Increased the squared distance penalty from 6 to 48 (18489, 590640a8). That gave 112 changes with a peak of 14 and raised the minimum central count from 405 to 550. Both Berlin passes held at zero changes. The focus candidate had only 60 changes in Paris but a lower minimum central count of 478 and much worse street coverage. Movement still needs visual evaluation at larger turn rates.

Kept 18489. Paris start, reverse, street and higher projected 729, 762, 558 and 721 fixtures. Berlin gave 765, 701, 669 and 781. In the first Paris pose, 12804 pixels brightened across 56 of 77 cells. All six Paris and Berlin pixel comparisons matched or exceeded 18488. See rim.log, transfer.log, panrim.log, panberlin.log and rimbench.log. Median synthetic selection at 3000 records took 0.403 ms versus 0.395 for the original. Published the revised fixtures slider and forecast viewer to the private gallery. Rechecked all four slider views in both browsers, 13 archive ranges, forecast recovery, build identity, site verification, 176 Node plus 39 bundled tests, lint, types and whitespace.

### Holding lamps through a camera orbit · December 16

Kept 18490 (80b83aff) in the [live gallery](https://fedora.tailb4d960.ts.net:8448/#fixtures). In roofmatch/ run simulate.cjs and capped.cjs against the Paris and Berlin mapped catalogues from 18489. The uncapped pivot looked stable but cost a quarter of the distance-weighted light in the high Paris view. Limit the pivot distance to 1000 m where the shader starts fading, and weight the offscreen penalty eight times more. The query, mesh size and scheduling remain unchanged.

| Paris turn | Previous total / peak changes | Pivot total / peak changes |
| --- | ---: | ---: |
| 960 m, 60 degrees | 112 / 14 | 10 / 2 |
| 960 m, 240 degrees | 761 / 70 | 75 / 10 |
| 1400 m, 240 degrees | 607 / 106 | 403 / 54 |

pan.cjs, fast.cjs and far.cjs count additions and removals using fixture seeds in the central 85% of each viewport axis within 1400 m. Single 61-pose runs, approximate 70 or 80 ms between inputs. Counts vary with mesh timing. These track potential pops before occlusion. The higher view remains less stable. At 960 m in Paris 837 of 850 selected lights project into frame, with 13074 brightened pixels versus 12804. At 1400 m, pixel coverage slipped from 7824 to 7656 with the same 40 occupied grid cells. Berlin pixel counts held across the three pairs. Both return poses matched the opening counts. See pivot.log, pivotpan.log, fast.log, far.log, pixels.py and pivotbench.log.

Checked a new orbit regression test, 177 Node plus 39 bundled tests, types, lint, git whitespace, clean output build and site import verification. Verified the gallery HTML against the built viewer, ten archive range responses, both browser sliders, and forecast recovery in Chromium and Firefox. Full and isolated images now use 18490 on the revised side.

### Street glow at close range · December 16

[Berlin and Paris descent](https://fedora.tailb4d960.ts.net:8448/#streets). In dist/research/3cf89b11/handoff run sweep.cjs PORT CITY city TILT RANGES... from the repository root. The Paris baseline sampled 14 ranges from 3200 down to 150 m with a 54° tilt. Separate synchronous renders hide the lamp mesh, then regional sprites, then zero the mask scale. metrics.py reports red-channel sums of the successive differences inside x 30–899 and y 55–509 at 960 × 540. The last difference estimates road contribution assuming a dark atlas corner. The estimates describe the rendered composition, not physical illuminance. Gallery images use twice display brightness on both sides.

There was overlap as mapped lamps came in. The road mask was still illuminating whole avenues at 250 m. An additional half-texel error shifted the light away from the mapped lines. A synthetic vector road at row 512/4096 failed the equal-row test before centering the rasterizer and passed after. Tested alignment on its own (18491, 6715ac12). Build 18492 (90351284) additionally attenuates the regional road contribution from 1.65 km down to 200 m using the distance to each surface point, including in the fallback path. A small residual carries through when mapped fixtures are scarce. This is a visual approximation. No new texture reads or tile sources.

| Camera | Original road red sum / 1000 | Revised | Original → revised lamp red sum / 1000 |
| --- | ---: | ---: | ---: |
| Paris 500 m | 1432 | 517 | 178 → 178 |
| Berlin overhead 900 m | 3179 | 2234 | 298 → 298 |
| Berlin overhead 500 m | 4326 | 1719 | 376 → 377 |
| Berlin overhead 250 m | 7125 | 1775 | 907 → 908 |

Paris at 3200 m gave the same masked reading (1596) on 18491 and 18492. Reviewed full captures, ground, and lamp contributions. The glow still has limited spatial detail at intersections. The city path remains optional. The private gallery serves 18492, with the five camera pairs and live Berlin layers verified. Chromium and Firefox recovered forecast rendering after simulated failure.

The legacy browser roads test timed out. debug.log showed that the opening fly-in had returned the camera to Kansas at a range of 17386 km. Loading directly in Manhattan also exposed the former daylight setting falling into winter twilight. Use local solar noon and midnight in the viewer's reference longitude and wait for full road fade. Both Chromium and Firefox WebGL 1 passed the full day, night, pan, disposal test with 2219 mapped features. The separate Shenzhen 190 → 90 km resolution check had peak transition fractions 0.076 and 0.142 respectively (limit 0.45). Verified 177 Node and 39 bundled tests, build, importer, lint, types and whitespace.

### Mapped lamps illuminating lower façades · December 16

[Four matched views](https://fedora.tailb4d960.ts.net:8448/#walls-lit). Kept 18495 (4d625094) as a city-mode experiment for WebGL 2 with 16 or more texture units and raster budget above 48 MiB. The lamp selector supplies one 256² RGBA8 texture using a snapped Mercator grid. Four channels accumulate light from the cardinal directions out to 22 m. Lower façades project the net direction onto their normal and attenuate by height and range. One additional sampler. Same fixture count, fetches and update cadence. No extra scene pass or timer. The map ignores intervening geometry, terrain height differences and light transport into the water pass. Opposing lights can cancel.

In dist/research/3cf89b11/spill, wall.cjs PORT CITY city 65 500 300 150 90 captures the same view with the field, with a zeroed texture and with the original values restored. compare.py compares red changes over five levels and the maximum restored-frame difference. First build 18493 let oblique lamps light backfaces and overexposed the colonnade. 18494 reduced the gain and projected the net incident direction. Berlin at 90 m went from 17.51 added mean red to 6.85. Midtown at 150 and 90 m had no detectable change. Available mapped fixtures were sparse near the target. The final build additionally gates the shader and texture behind city mode. Berlin 90 and 150 m affected 97269 and 39769 pixels. Paris 300 and 500 m affected 13138 and 10951. Restored frames differed by at most one channel level in all four.

timing.cjs fills an artificial dense 850-light grid. Median raster time over 150 updates was 0.55 ms at 3.15 m spacing and 1.11 ms at 2.2 m, excluding upload. Discard perf.cjs results because nested GPU queries caused GL error 1282. cost.cjs uses the engine profiler with 25 GPU samples per pass over Berlin. Baseline 18492 GPU medians were 0.23 and 1.57 ms, candidate 18494 1.46 and 1.60 ms. No reliable GPU delta. Disabling lamps cleared the texture and left no GL error.

178 Node and 39 bundled tests, lint, types, clean output and importer verified. The new test covers wrap, orientation, saturation, reuse and disposal. Checked Firefox WebGL 1 city and Chromium default with lamps active and the field absent. Both gallery layouts decoded all pairs. Verified forecast viewer HTML against 18495, live Berlin field, and NOAA fallback and recovery in both browsers.

### Filling sparse lamp coverage on avenues · December 16

[Façade comparison, Eighth Avenue](https://fedora.tailb4d960.ts.net:8448/#walls-lit). In dist/research/3cf89b11/avenue use sample.cjs to inspect the OpenFreeMap tiles. Midtown's center was unclassified by the regional land-use grid. The 90 m Midtown test also framed an upper floor rather than the street. Retained this case as a negative control. Added a second pose centered along the mapped avenue (40.754092, -73.992072, heading 29°, tilt 81°).

18496 used the active atlas and failed at this steep angle because the wide ground coverage requested z11. 18497 looked up the already cached z13 road masks instead. No additional network, draw calls or GPU texture allocations. The source mask excludes tunnels, bridges, marked unlit and unpaved roads. The light field only affects extruded walls. The effect estimates broad bounce from a road, and adds to any mapped lamps. It cannot identify specific real fixtures.

time.cjs repeats a single mask over neighboring tiles for 30 measured CPU updates without lamp positions, texture upload or drawing. Projecting a Manhattan road mask at latitude 84° is a synthetic stress case. 18497 took 85.7 ms median there and 1.22 ms at its actual latitude. Fixed-footprint maxima reduced this to 3.25 ms and 1.21 ms. A precomputed kernel cost 3.78 and 1.27 ms. Grouping road samples by their weighted centers within eight field texels took 1.25 and 0.50 ms respectively. Chose this variant for 18498 (0355dca7). See time.log, bound.log, kernel.log and centroid.log.

street.cjs PORT avenue city 81 240 120 60 compares synchronous renders with the field on, cleared, and restored. At 120 m the old z13-atlas-only variant changed zero pixels. The chosen build brightened 7469 red-channel pixels by more than five levels with a maximum increase of 19. On Tailscale the same view matched those counts and restored without a single channel change. In wall.cjs at 65° the original Midtown view still had no measurable change at 90 m. Inspected Paris, Berlin, Chicago and Central Park controls. The park image showed faint changes confined to distant buildings. The z11 road glow on the ground itself still looks overly broad at grazing angles.

179 Node and 39 bundled tests, types, lint, whitespace, independent build and site verification passed. Added a regression check for the fallback with a single cached road texel and no mapped lamps. Served 18498 in the forecast viewer. Rechecked gallery controls for five poses in Chromium and Firefox, Firefox WebGL 1 city mode and Chromium default with the field absent.

### Nearby street detail during a tilt · December 16

[Compare Berlin, Paris and Eighth Avenue](https://fedora.tailb4d960.ts.net:8448/#near-streets). On the avenue at 240 m range the city road plan falls from z13 at 69° tilt to z11 at 73°. A uniform brown wash replaced the nearby road pattern. At 81° this also lit much of the open space in Berlin and Paris.

Accepted in experimental city mode on 18500 (streetfocus, input 6e5a6409). Pack the nine already requested z13 masks below the regional atlas when the target is within 8 km and the hardware permits. Use them in the foreground, fading at the patch boundary and between 1 and 4 km along the view ray. Reuse the new z13 map on reversal. Skip regional reads inside the fully covered core and avoid sampling the same z13 mask twice after the reverse fade. No new sampler, requests or draw calls. Adds 1280 × 768 single-channel texels in these views (0.94 MiB before mipmaps). A tall transition atlas can exceed a 2048 texture limit, in which case only regional lighting is available. Test coverage includes the date line and limited texture height.

Evidence under dist/research/3cf89b11/nearroad. From the project root, run node "$OUT/nearroad/tilt.cjs" 18500 avenue for the 60, 69, 73, 81, 73, 69, 60° sequence. The region changed twice, with 29 requests by the first 73° and no more on reversal. These are settled shots 1.2 s apart, not a continuous motion score. The separate Shenzhen 36-frame regional swap check peaked at .0754 in Chromium and .1423 in Firefox WebGL 1 against a .45 limit.

Run node "$OUT/nearroad/open.cjs" 18500 berlin city 81 240 (also paris and avenue). Each pose has a synchronous full, local-disabled and restored capture. Inspect open.jpg and run python3 metric.py 18500open*81 in the evidence folder. The gallery doubles display brightness only. Original token-free captures had flat ground. Repeated with Mapbox and then public imagery. In the open imagery runs the red channel in the central foreground crop x435–524 y390–524 changed as follows.

| Scene | Imagery | Mean before → after | Standard deviation before → after |
| --- | --- | ---: | ---: |
| Berlin | TrueDOP | 13.73 → 6.97 | 1.41 → 1.20 |
| Paris | ESA WorldCover | 20.11 → 14.41 | 9.31 → 9.43 |
| Manhattan | USDA NAIP | 25.19 → 25.98 | 1.26 → 2.37 |

The before and restored full frames agreed to within one channel level across all 12 original poses at 60, 120, 240 and 500 m. Visually the pools of light now separate along the avenue and dark areas return between roads. Road masks remain approximate, especially at street level. These pixel measures describe contrast, not photometric accuracy.

Passed 180 Node and 39 bundled tests, lint, types, whitespace, isolated build, consumer verification, both browser road checks, forecast fallback and recovery, and mapped archives. The Tailscale viewer matched the verified HTML. The gallery passed Chromium and narrow Firefox checks for all three cities. Live Berlin loaded 40 successful imagery responses and reproduced the local crop metrics. ISS remains pinned to its calibrated build.

### Window emission from the street to the skyline · December 16

[Manhattan, Chicago and Berlin](https://fedora.tailb4d960.ts.net:8448/#window-light). Both survey and footprint buildings use facade-night.js. Previously a footprint spanning many rooms multiplied the estimated light by a single random room colour. At dusk the far-field office intensity was .281, compared to about .155 for the mean of rooms with their shades. The sky-facing and street-facing walls appeared unnaturally bright at distance.

Reproduce estimates with mean.py in dist/research/3cf89b11/panes. It samples 350,000 deterministic wing, floor and room triples per case with three occupancy thresholds. Fit the warm residential and cool office averages separately. Use the same threshold offset for each building at all distances. Keep visible floors when only horizontal detail disappears. Limit extra detail to groups large enough to cover several pixels. No new attributes, network requests, uniforms, textures or additional draws. No change to daylight shading.

- 18500 baseline. The new Firefox WebGL 1 check in scripts/check-earth-building-night.cjs failed on this version. For constant seed and sun the unresolved residential evening green channel spanned 36–66.
- 18501 average only. Stable colour but uniform tower sides. 18502 added floor bands for oblique views. 18503 added larger suites but a prominent checkerboard remained in crops (patch.png).
- 18504 panerooms input 24b4fb03. Kept smaller staggered groups with filtered edges (patch2.png). In the GPU test, 16,384 sampled rooms per band had green means 15.61, 37.49, 9.22 and 28.03. Fully unresolved samples were constant 16, 36, 11 and 32 respectively. This is an aggregate check, not a city-specific occupancy survey. The Firefox close-up had 11,376 bright pixels and 4,300 horizontal transitions.

view.cjs compares old, new and restored shaders synchronously for each pose. At 240, 1200, 3200 and 5500 m for Manhattan (evening and midnight), Chicago and Berlin, the restored frames differed by at most one channel level. The gallery isolates building shading without high-resolution satellite requests. Compare move.cjs 18504 avenue 20 and movement.py move18504avenue20. For 25 headings 0.018° apart, the central skyline crop x140–799 y60–269 produced the following mean absolute second temporal differences in display levels.

| Distance | RGB mean before → after | Red minus blue before → after |
| --- | --- | --- |
| 1200 m | 1.131 → .873 | 1.039 → .812 |
| 3200 m | .980 → .700 | 1.039 → .721 |

These measures include edges moving through pixels and the change in exposure. They cannot isolate shimmer. The broader tower light is visibly dimmer and the repeated facade patterns remain apparent at some angles. The film in the gallery shows the first path forward and backward. It is an offline comparison, independent of live frame cadence.

Exposure control matters. normalized.py scales each crop sequence to mean 40 first. At 1200 m brightness variation increased 1.034 → 1.077 and red-blue .950 → 1.002. At 3200 m brightness improved 1.192 → 1.033 and red-blue 1.264 → 1.064. Keep the variant for its colour and distance continuity, and track the 1200 m regression. The static test establishes elimination of fully unresolved room colour noise. The moving results do not establish that every zoom is more stable.

Two short Chromium Vulkan timing runs per build for a 960 × 540 Midtown turn at 2200 m gave GPU medians of .638/.638 ms before and .651/.655 ms after. The longer runs had medians of 2.469 and .624 ms respectively. Sample variance is too large to infer a speedup. No physical phone run. Independent build and consumer verification, 180 Node and 39 bundled tests, lint, typecheck and whitespace passed. Chromium and Firefox played the gallery video, selected all four views and recovered from forecast loss. Tailscale Manhattan reproduced the local capture to one channel level. Production unchanged.

### Exposure-matched follow-up · December 16

Replayed 18502 with floor groups alone. At 1200 m normalized brightness and colour variation were 1.008 and .897. This is the most stable of the tested variants, but the row.png crop shows multiple towers with solid, blank sides. Retain it as a control. On 18505 (panesoft, 46446bc7), reduce the maximum modulation and taper across the whole room group. This avoids the harsh square boundaries visible in 18503. The transition from resolved to averaged light still depends on the viewing angle.

| Mean exposure 40 | 18500 brightness / colour | 18504 | 18505 |
| --- | --- | --- | --- |
| 1200 m | 1.034 / .950 | 1.077 / 1.002 | 1.042 / .963 |
| 3200 m | 1.192 / 1.264 | 1.030 / 1.057 | 1.030 / 1.057 |

Choose 18505 for the gallery and working tree. At 1200 m the mean colour variation is 1.4% above baseline and the 95th percentile fell from 5.487 to 4.932. At 3200 m the mean decreased by 16.4%. These are movement proxies on two camera paths, not a general measure of realism. Reviewed close and distant crops in three cities. The WebGL 1 pane check passed with 11,375 bright pixels and 4,298 transitions. Both test suites (180 and 39), lint, types, whitespace, isolated build and site verification passed. Replaced the gallery frames and motion clip and verified controls and playback in Chromium and Firefox.

The 18505 Tailscale rendering matched the local Manhattan frame to within one channel level. The 60 GPU samples for the 2200 m turn had median 1.917 ms and p95 3.722 ms, within the wide spread of earlier runs. No conclusion on speedup.

### Resolving smaller orbital lights · December 16

Compare NASA detail and Four samples over [southern China](https://fedora.tailb4d960.ts.net:8448/iss/) or [Luzon](https://fedora.tailb4d960.ts.net:8448/iss/luzon/). Use Light difference or the film and change the simulator while paused. Reproduction in scripts/iss/README.md. The four-sample filter only runs in WebGL 2 with regional imagery selected. The ordinary viewer and blog stay on their current default sources.

Evidence in dist/research/3cf89b11/native8. A direct NASA VIIRS z8 source comparison shows more structure than z7. For the same 4 × 4 z7 areas, 8 × 8 z8 increased the payload from 405265 to 1193069 bytes in China and 85505 to 246131 in Luzon. With the existing +.9 mip bias, changing only the source in fixed coverage windows gave 555.5 → 548.5 and 82 → 80 peaks in the 24-sample test. Relaxing the bias to +.45 restored more lights but worsened ground-point stability on all four clips. Discard the initial z-prefixed runs because they used ordinary exposure. Use the matched b and n runs on the ISS exposure build instead.

Tried a sharper single sample, a major-axis kernel, a cross, and four corners at different radii. Retained four taps offset by ±.47 of the two projected pixel axes, with gradients scaled by 1.28 for the common mip selection. WebGL 1 keeps the earlier single lookup. Bounded to the existing atlas with no additional requests. The integrated build returned the same total tile counts and bytes as the earlier live-window recordings. Shader timings on the 1920 × 1080 Chromium Vulkan camera replay were .383 and .376 ms median GPU frame time for one sample versus .377 and .379 for four, 60 timer samples per run. No measurable change on this GPU. Other hardware could be bandwidth limited.

Recorded both 1800-frame passes with the moving atlas on 18506 (ISS build bc613ec4) and encoded at 1280 × 720. The old recordings predate other renderer changes. The isolated fixed-window experiments above control those differences. Full results over 120 paired samples per pass follow.

| Location | Peak pixels film / prior / four taps | Spatial correlation prior → four taps | Bright area error pp prior → four taps |
| --- | --- | --- | --- |
| China | 1181 / 572 / 642 | .93690 → .93668 | .3630 → .3657 |
| Luzon | 290 / 89 / 103.5 | .87758 → .87861 | .0374 → .0384 |

On the original tracked ground points mean absolute grayscale change fell from 2.007 / 1.890 / 1.779 to 1.917 / 1.715 / 1.560 over China. Luzon regressed from 1.791 to 1.840. Small lights remain underrepresented, and bright cores still merge. The peak count includes plateaus and codec noise, so it cannot be interpreted as a count of settlements. The comparison now computes the same statistic for each recording, alongside brightness and correlation.

Verified the ordinary standalone build 18507 (cb18b2f3), site importer, 180 Node and 39 bundled tests, lint, types, and patch order including the one-sample control. Repaired stale road-call context in the ISS patches. Live, partial outage, local and regional cases passed in Chromium. Firefox WebGL 1 loaded the 16-tile region over China. Verified both Tailscale recordings at 70 seconds across every option and 1360, 390 and 320 px layouts. The live ISS preview uses 18506. The general research preview remains on the window-light build.

### Dec 16 · 19:47 UTC · Comparison library and city light on clouds

[Research gallery](https://fedora.tailb4d960.ts.net:8448/) groups 56 studies across nine topics. Each study has a primary topic, an evidence label and one or more media formats. Search includes study notes and camera options. The original fragments remain available. Separate the sunset difference test from local shadow precision, and orbital light calibration from the slow-download cloud fallback. ISS links go to their existing players. Preview tiles are for navigation only. Night previews may use increased brightness. Judge exposure in the study itself.

The archive lives under dist/research/3cf89b11. Keep catalog/original.html, the local capture files, catalog/thumbs, and competitors/serve.cjs together. The archive contains local-only comparison footage. Rebuild the index from the monorepo root using the following commands after adding a study and its matching preview. The builder validates IDs and requires a preview for each entry.

```sh
out=dist/research/3cf89b11
node scripts/research/build.cjs "$out/catalog" > "$out/catalog/new.html" &&
  mv "$out/catalog/new.html" "$out/competitors/index.html"
node scripts/research/check.cjs https://fedora.tailb4d960.ts.net:8448/
```

Verified the Tailscale index against the generated file, 56 preview paths, five reference pages and four skyglow images. Chromium at 1440 and Firefox at 320 passed filter, history, preview-only network, panel and 42 divider checks. Chromium played Google Maps, NOAA flight, night ascent and window motion. No physical phone run.

[City light on clouds](https://fedora.tailb4d960.ts.net:8448/#skyglow) uses the existing night imagery in the WebGL2 cloud pass. The viewer serves cloudspill build 18510 (2ac2b34e). The ISS player retains its measured build. Earlier trials lit too much of the cloud top. The revised response limits illumination there. Same-build uniform toggle in skyglow/same18510 gave mean red changes of +6.08 in New York and +2.06 in Tokyo, exact repeat captures and unchanged daylight, Pacific and lights-off controls. Chicago and Carolina had nonzero repeat differences and are excluded from the gallery. The displayed pair uses 2× brightness on both sides. This is a visual approximation. The test establishes a controlled change, not photometric accuracy. Cloud reuse checks passed in Chromium and Firefox WebGL1 fallback. Coastal cloud, overcast and moon smoke runs are in skyglow/water.log.

### Dec 16 · 19:53 UTC · Following the local night fade

A stationary camera held cloud radiance for 120 ms while the underlying city page faded over 350 ms. On lights re-enable, skyglow/trace.cjs observed just 3 cloud targets over 22 intermediate samples in New York and Tokyo. Build 18511 (glowfade, ae1052c0) follows 12 fade and overlap intervals, preserving the shader's exact weights, normal settled reuse and the reflection probe's 180 ms rate limit. Both cities showed 12 intermediate targets. Moving views already redraw each frame.

Reproduce from the repo root with OUT pointing to dist/research/3cf89b11. With cloudspill on 18510 and glowfade on 18511, run the following sequentially.

```sh
for port in 18510 18511; do
  node "$OUT/skyglow/trace.cjs" "$port" gpu ny tokyo
  node "$OUT/skyglow/ramp.cjs" "$port" gpu ny tokyo
done
(cd "$OUT/skyglow" && python3 ramp.py && python3 ramp-data.py)
```

The [gallery plots](https://fedora.tailb4d960.ts.net:8448/#skyglow) use ramp.json. The ramp holds wind and camera fixed and drives the uniform over 21 frame intervals at 60 Hz, then records ten further frames. New York peak frame-to-frame absolute RGB mean fell from 0.3009 to 0.1568 levels. Tokyo fell from 0.2585 to 0.2281. The last delayed change after the fade disappeared in both cities. Endpoints differed by at most one level in New York and matched in Tokyo. Tokyo's maximum single-pixel difference was unchanged. This is a small correction for stationary views.

Cost tradeoff is nine additional cloud updates in the measured fade. On the RTX 5070 Ti the separate 18510 skyglow/cost.cjs alternating uniform test measured roughly 0.44 ms for the volume pass in New York and 0.70 ms in Tokyo at 679 px cloud width during 1920 × 1080 camera turns. These are per-pass timings. They do not measure full-resolution mobile cost. Chicago and orbital runs varied too much to infer a timing delta. The 18511 build passed the site importer verifier, 181 Node tests, 39 bundled tests, cloud reuse in Chromium and Firefox WebGL1, and both gallery checks. The Tailscale viewer now serves this candidate.

### Dec 16 · Idle blog background

[Live fly-in and rotation test](https://fedora.tailb4d960.ts.net:8448/#backdrop) is the 57th study. Compare the actual local homepage against two standalone renderer builds with `node "$OUT/blog/idle.cjs" glowfade` and `node "$OUT/blog/idle.cjs" orbitrest`. The fixture serves the Earth assets ahead of the local site output without overwriting either build. It starts with the saved Rotate Earth preference off, waits 6.8 seconds, captures twice three seconds apart, pauses, resumes with rotation enabled, switches rotation off and resizes. Frame counts include screenshot time.

| Layout | Previous frames | Revised frames | Frames in 1.3 s after resume |
| --- | ---: | ---: | ---: |
| 1440 × 900 | 81 → 91 | 78 → 78 | 8 |
| 390 × 844 at DPR 3 | 82 → 92 | 78 → 78 | 8 |

On the old still camera the faint cloud drift changed at most two display levels in three seconds. The candidate freezes the orbital animation once rotation and the opening flight have stopped, until an asset, resize, camera or visibility change requests a frame. With no rotation the two candidate host screenshots differed by at most one level. Settled baseline versus candidate at the first capture differed by at most two levels on desktop and one on the phone layout. Rotation remains enabled by default. The detailed MapView continues drawing for terrain refinement. Desktop Chromium with Vulkan and mobile emulation only. This measures avoided work, not battery power.

OrbitView now emits the existing update event before handoff and forwards updates to its owner afterward. The example coalesces requests and honors updates made inside a draw. The opening color fixture holds back the orbit cloud coverage image until the globe sleeps, verifies it wakes and displays coverage, then resumes rotation. Build 18512 (orbitrest, 89719584) passed importer verification, typecheck, lint, 181 Node and 40 bundled tests. Opening handoff RGB errors were 3.18, 4.21 and 3.36 on a 255 scale. The standalone legacy background also passed its long paused startup test on the previous build. Its timer is separate from the actual blog embed. The research gallery exposes the new test under Geometry & frame time and Live demo.

### Dec 16 · Rotating backdrop atmospheric integration

[Atmospheric error and timing study](https://fedora.tailb4d960.ts.net:8448/#air-cost), [live background](https://fedora.tailb4d960.ts.net:8448/#backdrop). The Tailscale viewer serves thinair (18513, input 09d39686). The ordinary full viewer keeps its 24-step sky path. Only embedded backgrounds looking at ground from above 1,400 km use 14 samples. Earlier generic 12-step integration caused differences of up to 17 display levels at the horizon. Keep 24 samples on rays that miss Earth. Quadratic sample spacing concentrates intervals near the ground. Shifting their midpoints toward the denser end by 0.14 of the shortest interval reduces integration bias. The coefficient is empirical. The day, ocean and sunset training views also appear in the gallery. No new textures, downloads or render targets.

Tested 8–16 steps, quadratic and cubic spacing, unadjusted midpoints and two offsets in spin/trial.cjs and alt.cjs. At 12 corrected steps the polar and night errors exceeded the 24-step baseline. Picked 14 to preserve the margin. Compared seven views including clear and cloudy North America, the polar region, full disk, night, Pacific and dusk. On both Chromium layouts and Firefox WebGL1 the 14-step build was closer to a 64-step numerical reference on average in each view. The original and old-control images matched exactly for the gallery comparisons. The 64-step result tests this integrator only. It does not establish agreement with photography.

The browser suite now runs scripts/check-earth-orbit-air.cjs. At a fixed December date, replay the 76 US fly-in poses and 48 rotation poses at four longitudes using the same textures, sky and camera for all three shaders per pose. Mean absolute RGB errors relative to 64 steps fell from 0.01389 to 0.00687 levels at 960 × 540 and 0.01105 to 0.00491 at 390 × 844. Across both paths peak per-channel difference relative to the old build was 2/255. For the desktop only, compare the GPU timer results in spin/times.log and spin/repeat.log. Eight 100-draw rotating passes per variant, order reversed on repeat. Median of run medians in milliseconds on an RTX 5070 Ti with Chromium Vulkan, 1320 × 810.

| View | 24 steps | 14 ground, 24 sky |
| --- | ---: | ---: |
| USA | 0.2143 | 0.1692 |
| Dusk | 0.2265 | 0.1829 |
| Night | 0.2973 | 0.1797 |

Night had high variance. Measures scene drawing only. Four local launches per build per layout in spin/start.jsonl. Median background ready time 340 → 334 ms at desktop, 456 → 438 ms at 390 × 844 DPR 3 with 4× CPU slowdown. Overlapping ranges and no consistent first-draw savings. No claim of faster startup or phone battery savings. Opening handoff errors 3.17, 4.21 and 3.38 levels. Standalone build, importer verification, typecheck, lint, 181 Node and 40 bundled tests passed. All 24 comparison assets served over the tailnet. Desktop Chromium and narrow Firefox passed 58 cards and 43 sliders. Live fly-in settled and resumed on rotation.

```sh
EARTH_PREVIEW_URL=http://127.0.0.1:18513 node scripts/check-earth-orbit-air.cjs
node "$OUT/spin/validate.cjs" 18513 frames base old reference twelve
node "$OUT/spin/validate.cjs" 18513 cost base old
```

### Dec 16 · 20:18 UTC · Repeat descent on a constrained connection

[Gallery study 59](https://fedora.tailb4d960.ts.net:8448/#return-detail) lets the reader select a route, stop and trial pair. The gallery builder reads the raw navigation reports, checks that each still is within 170 ms of the stop, and shares the sample-weighted resolution measurement with the flight test. Two separate downloads per build and route, reversing the build order for the second pair. Chromium network emulation at 500 kB/s and 150 ms latency. Separate trials without PNG readback for timing.

When the predicted tile at z12 or above was already resident, the candidate requested its parent in the existing slot. On the first four flights without readback the return deficit fell on every route. Delaying until z14 missed a Rainier improvement, fetching a child cost more, and searching neighbors produced an uneven Chicago return. The second round exposed the cost of the parent approach.

| Mean per captured flight, 8 per build | Earlier | Parent |
| --- | ---: | ---: |
| First dive, missing levels | 2.79 | 2.83 |
| Return, missing levels | 1.89 | 1.75 |
| Completed imagery kB | 1107 | 1120 |
| Observed canceled body kB | 133 | 196 |

The second Chicago return shows more detail beyond the towers. Rainier and Tokyo regressed on the second return. Blurry foreground and rectangular boundaries remain in Manhattan. No frame rate claim. Retain thinair as the default. Revisit if the skipped parent can finish before cancellation without competing with visible pages.

Under dist/research/3cf89b11/return, surroundings.patch preserves the candidate and test, approach-*.js stores each alternative, and reversal-run records the timing protocol. With thinair on 18513 and siblings on 18514, use the following command from the repo root with OUT set to the absolute archive path and a fresh destination. Repeat for descent, chicago-descent and tokyo-descent. Captures stay local.

```sh
EARTH_FLIGHT_NETWORK=constrained EARTH_PREVIEW_URL=http://127.0.0.1:18514 EARTH_FLIGHT_ROUTE=city-descent EARTH_FLIGHT_STILLS=1 node --env-file=../site/.env.development scripts/check-earth-navigation.cjs "$OUT/return/fresh-city-descent"
```

The local return/run helper was overwritten and reconstructed from runchicago using trace.cjs. Its original bytes could not be verified. Existing flight data was preserved.

### Dec 16 · 20:29 UTC · Canopy contrast and stability

[Study 60](https://fedora.tailb4d960.ts.net:8448/#canopy) adds Vegetation to the gallery. The Google park flight in competitors/v32 shows a leafy canopy while our source over Central Park shows leafless branches. In the Amazon the tree layer also obscured much of the shading in the underlying aerial image. Use the existing broadleaf classification to moderate brown tint in daylight. Preserve large-scale light variation when mipmaps average the baked normals by gently shading the sprite perimeter. Soften the opacity curve and lower fine-scale luminance contrast. No new requests, textures or geometry. The layer remains opt-in.

Compared uniform tint, direct lighting, curved normals, radial shading, texture bias, leaf contrast and edge opacity in crowns. The bright version crownlight passed the seven-route motion suite but raised Central Park flashes from 0.0208% to 0.0561% in a tighter view. Adopted choose.cjs variant 6 in crownsoft, input b4b2c00bc52b845cb7428bb9b5745cd94e17cdde51a141e00741caa1d59200ae. All 1714 inputs matched the working source. The website importer verified the output without modifying the site.

| Slow turn · green second differences over 40 | Chromium before → after | Firefox WebGL 1 before → after | Median GPU ms before → after |
| --- | ---: | ---: | ---: |
| Central Park | 0.0208% → 0.0212% | 0.0203% → 0.0210% | .04854 → .04864 |
| Amazon | 0.0033% → 0.0025% | 0.0033% → 0.0025% | .02255 → .02268 |
| Olympic | 0.0033% → 0.0014% | 0.0033% → 0.0014% | .01405 → .01414 |

Full-scene timings varied too widely for attribution. GPU values isolate tree meshes at 1440 × 900 in 32 alternating batches per shader, four draws per batch. Small differences are within run variability. Turn measurements use the median of 11 second differences across 13 poses spaced 0.012° apart, cropped to the middle 960 × 576 pixels. At Olympic, green horizontal contrast declined from 3.56 to 3.31 in Chromium. The integrated motion suite passed with 0.0169% full-frame canopy fluctuations.

In eight stills we compared earlier, removed and revised canopy on one scene, repeating the revised frame exactly to reject changing ground. Measured where earlier and removed differ by over 4 in any RGB channel. The average absolute green difference four vertical pixels apart rose from 8.7 to 10.2 in the Amazon, short of the underlying 15.3. The park tilted view went from 8.7 to 10.0. Gaps between modeled trees still expose winter imagery. Trees do not reproduce actual individual crowns or seasons.

Use the archive path in OUT with crownsoft on port 18519. Supply fresh output directory names starting with build. Scripts read the local provider credential without recording it.

```sh
for trial in turn webgl1 gpu; do
  node --env-file=../site/.env.development "$OUT/crowns/$trial.cjs" 18519 "buildrepeat$trial" park amazon olympic
done
node --env-file=../site/.env.development "$OUT/crowns/capture.cjs" 18519 buildrepeat amazon lake park near olympic coast sunset dark
EARTH_PREVIEW_URL=http://127.0.0.1:18519 node --env-file=../site/.env.development scripts/check-earth-visual-motion.cjs "$OUT/crowns/repeat-motion"
```

### Dec 16 · 20:36 UTC · Orbital texture transfer

[Live background and startup measurements](https://fedora.tailb4d960.ts.net:8448/#backdrop). The mobile orbital fixture loaded the shared and interactive entry scripts. No canopy, tree sprites, street or terrain engine downloads appeared during passive viewing. Opening-color CI now checks for unexpected detail downloads, a duplicate cloud request and orbital imagery above 100 KiB.

The payload/run.cjs experiment preloaded global lights and clouds. Even low priority delayed the shared JS transfer. The mobile ready signal slipped from 681–713 ms to 1072–1077 ms. Drop the preloads. Instead reduce WebP quality only on the 1024 × 512 coverage texture from 80 to 60. Comparing crownsoft and skyweight found only the manifest and this asset changed. The viewer and blog both use this orbital asset. Full-resolution weather and volume assets are unchanged.

Brotli JS, fresh Chromium, desktop Vulkan, simple same-origin iframe host, no Gatsby, device emulation. Measured first didrender with surface and cloud maps at least 1024 wide and night texture bound. This measures the drawing event before display presentation. It excludes the earlier preview and does not measure full website paint.

| Layout, old → new | Ready ms | First textured draw ms | Initial JS and three texture transfers |
| --- | ---: | ---: | ---: |
| 390 × 844, DPR 3, CPU 4× slower, 500 kB/s, 150 ms, three runs each | 690 → 694 | 1334 → 1272 | 416796 → 379994 B |
| 1440 × 900, 2 MB/s, 50 ms, two runs each | 327 → 335 | 593 → 596 | 542600 → 505798 B |

The frame diff reference is a PNG from the same resampled source, before WebP encoding. Discarded the first clone test because Three shared the source object across textures and invalidated the comparison. Also discarded desktop trials with late full coverage replacement. Compare phone218519 and stable18519 in payload with small.py. Seven matched views each. Mean absolute RGB error in 8-bit levels increased from .289 to .454 on portrait and .293 to .460 on desktop. The fraction of channel differences over 10 rose from .013% to .165% on desktop. Q50 reached .310% on desktop and saved only 10490 more bytes. No claims of identical imagery. Quality 60 retained the visible cloud structures on the US and Pacific approaches.

The independent build 9ce21b0c443ef4ee14915fb035309197a583facb3ae6055dde298f87b2ba7c31 verified with the site importer. All 221 tests, lint, types, preview handoff and the tailnet gallery passed. The gallery phone replay fetched exactly 89564 bytes of cloud image data and no map or detail chunk. See payload/live.jpg. Reproduce with OUT set to the absolute capture archive and both builds present.

```sh
LOG=repeat node "$OUT/payload/draw.cjs" {base,revised,revised,base,base,revised}-390-4-500-150 {revised,base,base,revised}-1440-1-2000-50
(cd "$OUT/payload" && python3 timestamps.py repeat)
EARTH_PREVIEW_URL=http://127.0.0.1:18520 node scripts/check-earth-opening-color.cjs
```

### Dec 16 · 20:44 UTC · Camera error in the two ISS comparisons

Select Ground fit in the [Pearl River Delta](https://fedora.tailb4d960.ts.net:8448/iss/) or [Philippines](https://fedora.tailb4d960.ts.net:8448/iss/luzon/) player. Same 1800 input frames per pass from native8/full. Both lens versions use the same Four samples lighting. See scripts/iss/README.md for playback and validation.

The earlier global translation check hid opposite-signed shifts across the image. Fit a shared projection on the first 10 seconds of every 20 in China. For each textured simulator patch, estimate the location in the film by reciprocal normalized cross-correlation. Adjust three small rotation components, principal point, focal length and radial coefficients with robust residual weights. Translation alone left a median 1.98 px error on China holdout patches. Unconstrained fitting pushed 0.43% of rays outside the recorded frame. Penalizing out-of-bounds corners retained all rays. Input maps have extrema x 5.68–1914.83, y 4.04–1047.80. Aspect ratio and stronger limb constraints preserved the airglow better at the cost of ground accuracy.

| Evaluation | Matched regions | Median offset, px | P90 offset, px | Median pattern correlation |
| --- | ---: | ---: | ---: | ---: |
| China, 60 held-out seconds | 1785 | 2.44 → 1.35 | 4.24 → 2.49 | .9367 → .9626 |
| Luzon, 120 seconds | 397 | 2.18 → .82 | 2.82 → 1.34 | .8786 → .9177 |

Frame-wide correlation in the fixed crop improved on 52/60 held-out China seconds and 109/120 Philippine seconds. Inspected red/cyan residuals in registration/check.jpg. The airglow check measured the median red-channel profile over time at eleven horizontal positions. Median peak error rose from 0 to 2 px in both scenes. Keep the original for atmospheric comparisons. The new projection still misses small lights. Over all 120 samples the median peak count rose only 642 → 644 against 1181 in China and 103.5 → 105.5 against 290 on Luzon. Camera improvement accounts for much of the spatial error and little of the shortage of visible peaks.

Local evidence under dist/research/3cf89b11/registration. track.py and edge.py produced edge2.0.npy. fit.py, limb.py and limb9.py tested alternatives. measure, verify.py, summary.py and horizon.py checked clips, prior metrics, held-out offsets and airglow. The standalone registration.py repeated the offsets and checks a synthetic known translation and empty patch. Tested local and tailnet playback with YouTube blocked, pause, seeking, version switches, metric updates and width at 1360, 390 and 320 px. The embedded YouTube player was not retested. The two private clips add about 35 MiB to the lab archive. No production assets or viewer shaders changed in this pass.

### Dec 16 · 20:49 UTC · Which lights follow Earth?

New synchronized plots on the [China](https://fedora.tailb4d960.ts.net:8448/iss/#persistence) and [Luzon](https://fedora.tailb4d960.ts.net:8448/iss/luzon/#persistence) research pages compare the same 116 five-frame windows of the film and Ground fit. See scripts/iss/README.md for the algorithm and command.

| Average peak pixels per window | Persistent | Inland | Mixed or uncertain | Open water | Fixed / reverse controls |
| --- | ---: | ---: | ---: | ---: | ---: |
| China reference | 872.72 | 510.47 | 241.79 | 120.46 | 21.14 / 15.90 |
| China rendered | 494.89 | 344.41 | 142.63 | 7.85 | 14.06 / 6.89 |
| Luzon reference | 211.69 | 10.01 | 112.94 | 88.74 | 6.00 / 1.11 |
| Luzon rendered | 71.92 | 10.94 | 56.52 | 4.47 | 0.79 / 0.22 |

The open-water share of the net gap was 29.8% and 60.3%. Requiring all four adjacent frames to match gave 31.8% and 61.1%. With 3, 5, 8 and 12 pixel half-widths the open-water fractions were 31.5, 29.8, 27.5 and 23.9% in China and 72.4, 60.3, 53.7 and 48.6% in Luzon. Offshore signal remains important across margins. The sizable unresolved coastal component and overlapping tracks make these unsuitable for counting vessels. Avoid global gain changes to compensate for lights missing over water. Investigate the inland China shortfall separately from maritime coverage.

Local evidence under dist/research/3cf89b11/persist. trial.py checks different search radii and separate.py plots an initial coarse mask. ranges.py uses the native NOAA 60-second raster instead. synthetic.py distinguished a projected point from a stationary one, land from water and one missed sample from two. A synthetic case exposed an empty-array error in the lens inversion check, now fixed. test.py verified the refactored full-resolution lens maps byte for byte. Repeated the measurements. check.cjs confirmed both routes, controls, seeking, endpoints, table data and mobile widths with YouTube blocked on local and tailnet servers. Reviewed phone and desktop screenshots. The live server reads persist/index.html and the counts in registration/{china,luzon}/persistence.json. No new renderer requests or production changes.

### Dec 16 · 20:55 UTC · Research gallery classification

Each of 60 studies has one primary topic in scripts/research/catalog.cjs. The related list in build.cjs cross-lists studies that directly examine another subject. Topic counts overlap. The unfiltered index shows each study once. Evidence and format filters are independent of topic. Both ISS passes appear under Night lighting and External references, with video and chart formats. Filtered navigation follows the visible order. The builder rejects invalid cross-links.

Rebuilt the private gallery and ran scripts/research/check.cjs against the tailnet URL in Chromium at 1440 and Firefox at 320. Both passed 60 cards and 45 sliders including navigation from the last night study to the first ISS route. Checked each topic count against unique links at 1100 × 420. Filtered screenshots at catalog/filter390.jpg and filter1300.jpg. No production or blog changes.

### Dec 16 · 21:03 UTC · Historical offshore lights, experimental

[China paired recordings](https://fedora.tailb4d960.ts.net:8448/iss/#offshore) and [Philippine paired recordings](https://fedora.tailb4d960.ts.net:8448/iss/luzon/#offshore). Reproduction in scripts/iss/README.md. One WebGL draw adds 2,878 candidates from 30 NASA GIBS day/night tiles for Oct 6 2018, preprocessed into 76,186 bytes. The website and normal renderer incur no cost. No claim of individual object identification or exact source time.

| Film / control / offshore | China | Luzon |
| --- | --- | --- |
| Persistent open water peaks | 120.46 / 8.16 / 157.06 | 88.74 / 4.47 / 90.22 |
| Persistent inland peaks | 510.47 / 344.91 / 344.45 | 10.01 / 11.09 / 10.94 |
| Mean density error × 1000 | 0 / 6.973 / 6.346 | 0 / 2.236 / 1.367 |
| Seconds with lower error | 117/120 | 120/120 |
| Median pattern correlation | 1 / .962 / .952 | 1 / .918 / .913 |

Reject as a default. Density improved 9.0% and 38.9%, with excessive offshore peaks in China and lower brightness correlation on both flights. The new points appear diffuse in dense clusters and toward the limb. Next measure isolated peak size and light falloff. Test narrower highlights and reduced overlap on other imagery before integrating. Neither flight is an independent test set.

Evidence in dist/research/3cf89b11/marine. fetch.py and more.py collected Oct 4–7. trial.py, moretrial.py and low.py tested offline projected contrast detections and multiple gains. A lower threshold in faint.py lost specificity. crops.png shows bright peaks in noisy backgrounds. whites.py and whitecheck.py instead measured prominence of the high end of the display stretch. offshore.py regenerated identical candidate triples. gpu.py and gpu2.py tested WebGL sprites and exposed differing tile readiness between recordings. Paired readback prevents that confound. full.sh ran both 1,800-frame sequences against 18506 with cached regional tiles and paired.cjs. Verified the final recorder separately with live regional tiles on two frames. metrics.sh compared every preceding metric and cell and the Ground fit persistence files. Reviewed encoded.jpg at 72 s, raw residuals, regional maps, gallery section and phone layout. check.cjs passed both routes, switches, scrubbing, motion and 1360, 390 and 320 widths locally and on the tailnet with YouTube blocked. The private server reads marine/index.html and the allowlisted clips and stats. No raw research inputs exposed. Dual readbacks make the recordings unsuitable for GPU benchmarking.

### Dec 16 · 21:10 UTC · Compact highlights and orbital motion

[China width study](https://fedora.tailb4d960.ts.net:8448/iss/#profiles) and [Luzon width study](https://fedora.tailb4d960.ts.net:8448/iss/luzon/#profiles) include 16-second matched crops from both experimental recordings. The control and offshore selector now uses the second capture pair. The earlier pair is retained under marine. Each pair had its own control since tile readiness could differ between runs.

| Metric | China film / broad / compact | Luzon film / broad / compact |
| --- | --- | --- |
| Persistent water peaks | 120.46 / 157.06 / 116.09 | 88.74 / 90.22 / 93.04 |
| Neighbor brightness as % of peak | 9.2 / 46.7 / 12.9 | 8.1 / 46.0 / 11.1 |
| Sum of 5 × 5 patch above background | 63 / 212.5 / 70 | 58 / 162 / 60 |
| Median change per frame, % of center peak | 10.0 / 3.4 / 10.5 | 18.6 / 4.7 / 17.2 |
| Five-frame tracks dipping below half, % | 4.6 / 0 / 2.8 | 8.1 / 0.01 / 8.7 |

Compared with its paired control the compact version reduced density error 6.971 → 5.979 in China (115/120 seconds better) and 2.237 → 1.400 on Luzon (120/120 better). Pattern correlation 0.96177 → 0.96239 and 0.91773 → 0.92174. The latter density error is slightly worse than the broad result of 1.367. Select compact for the ISS lab. No production change. Some clusters remain very regular, peaks remain wider than the film, and greater frame variation includes sampling and compression effects. These observations on the two tuning clips give no assurance of performance on unseen regions.

Evidence in dist/research/3cf89b11/psf. profile.py and angles.py identified excess halo width and a lack of attenuation with distance. test.sh and variants.sh tried six width, brightness and angle combinations on 120 poses per pass. narrow/full.sh ran complete paired sequences with 4.25 native point size at center, weaker wings, warmer hue, angular attenuation and stronger core. See scripts/iss/light-profile.py and the README for the five-frame measurement. The 3,384 / 7,197 / 4,684 isolated samples in China and 5,652 / 7,478 / 6,441 on Luzon include repeat observations. Crops and screenshots reviewed. finalize.sh verified all previous non-offshore results. check.cjs verified local and Tailscale views, metric selection, playback, seeking and widths 1360/390/320 with YouTube blocked. Confirmed 206 responses for clip, profile and poster and 404 for reference PNG and raw film on both paths. Reproduction patch broad.patch passed git apply --check.

### Dec 16 · 21:30 UTC · Forecast ray cost and cloud discontinuities

[Gallery study 61](https://fedora.tailb4d960.ts.net:8448/#dateline) shows five matched cameras and the opacity pass. [Interactive forecast](https://fedora.tailb4d960.ts.net:8448/forecast/viewer/rendering_globe-atmosphere.html?view=-26,179.96,0,30000,21,0&cloud=forecast&sun=15) uses current weather. The study replays the earlier 18:00 UTC forecast. Pin Date.now in the isolated weather worker during replay. The previous Range-only replay eventually fell back to historical coverage when the current run changed. The new harness checks the four URLs, ranges and SHA-256 hashes.

**Sampling tests.** In dist/research/3cf89b11/steps, bench.cjs, fine.cjs, cap.cjs and capcost.cjs varied sample placement, density and refinement. More uniform spacing sometimes reduced error but moved samples deeper into expensive lower decks. Storm time rose 3.87 → 4.86 ms in perf.log. A twofold cap sped up ice and storm views but lost precision on steep low decks and increased low Pacific time. Discard the early opacity RMS comparisons with nontransparent clears in accuracy.json and fine.json. cap.json used transparent black for empty pixels. A nine-texel estimate of the highest possible cloud top in skip.glsl improved some timings but cost extra texture reads. delta.cjs found changes along the date line. Prefer the simpler fast.glsl. It starts the WebGL 2 local forecast march on the last full interval pair boundary at or above the 14 km density limit inside the shared 18 km envelope. Heights scale with climate. No re-spacing, changes to the regional column cache or new textures. fdiff.cjs found zero differing RGBA bytes at 320 × 200 in 270 renders across 15 locations, three quality levels, six angles each, isolating the skip from the seam correction.

**Seam.** Forecast and historical cloud density now use the existing wrapped panorama sampler. The previous implicit texture footprint across the date line spanned almost 360 degrees, producing a bright line through otherwise clear sky. Compared against moving the coordinate discontinuity to 0° with repeat addressing. seam.cjs and fixed.cjs checked 3.84 million pixels across five regions, six angles, high and balanced. The count differing by over two levels in any channel fell 83,465 → 107. Largest difference fell 162 → 14. Exclude the pole-centered camera from this comparison because both coordinate jumps intersect its field of view. Pole behavior needs a separate oracle. Firefox WebGL 1 showed no differences above two in a smaller, balanced two-angle sweep. The synthetic mip-zero regression in check-earth-cloud-precision.cjs failed on the original (opacity RMS 1.596) and passed on the candidate (0 on 55,328 samples).

| Median cloud GPU ms, two runs each | skyweight A / B | cap A / B |
| --- | --- | --- |
| Low Pacific | 1.702 / 1.632 | 1.312 / 1.322 |
| Nebraska | 1.954 / 1.945 | 1.595 / 1.601 |
| Middle | 2.093 / 2.091 | 1.724 / 1.730 |
| Storm | 3.880 / 3.856 | 3.524 / 3.518 |
| Ice | 4.414 / 4.417 | 4.513 / 4.507 |
| Overhead | 1.941 / 1.955 | 1.610 / 1.613 |
| Grazing | 5.269 / 5.228 | 5.256 / 5.298 |
| Near surface | 1.415 / 1.420 | 1.413 / 1.383 |

Desktop Vulkan 1200 × 760. real.cjs PORT TAG ran newA oldA oldB newB with 80 heading changes per scene and the viewer's GPU timer, 35 km low and Nebraska routes. The software cloud suite ran concurrently. These timings describe this device. Keep the change for the correctness and local gains. Watch the ~2% ice cost. Historical layer and blog frame time require separate timing. No change to default weather or mobile budget.

**Validation and hosting.** Build cap input 39cad0fe at 18591, skyweight 9ce21b0c at 18520. Discard initial candidate tests against the occupied 18520 port. Gallery control captures from crownsoft 18519 used the same forecast shader as skyweight. views.cjs, fixed.cjs, webgl1.cjs, oldA.json, newA.json and B files, prec18591.log, clouds.log, fallback.log, repeat logs, gallery-page.cjs, gallery screenshots and check-tail.cjs are under steps. Independent build, site importer verification, lint, types, 181 Node and 40 bundled tests passed. Chromium, no-depth and Firefox WebGL 1 passed after enabling the same texture extensions in standalone test materials. The cloud repetition checks passed on both engines. The Firefox gallery test now waits for currentSrc to settle before decode. Three tailnet runs passed all 61 studies and 46 sliders at Chromium 1440 and Firefox 320. Inspected the new study at phone width, the cloud-only and viewer frames, and verified the tailnet background stopped, resumed rotation and unmounted. The full viewer loaded 21:00 UTC NOAA data and the expected b77c9fa8db56 shared chunk. Private service reads device/cap. Production and site sources unchanged.

### Dec 16 · 21:38 UTC · Comparison library by research question

[Private gallery](https://fedora.tailb4d960.ts.net:8448/) groups all 61 studies once by the question being tested. Appearance 24, continuity 16, detail on arrival 11, rendering cost 6 and reference agreement 4. Topics can overlap. Method comes from the catalog instead of being inferred from the topic. Media format is independent. These groups describe the evidence available, not release status. Previous and next follow the displayed order across groups. Existing study URLs still work.

The builder rejects missing, unknown and repeated question assignments. Rebuilt from catalog/original.html, verified the served HTML byte for byte and inspected desktop and phone layouts. scripts/research/check.cjs passed on the tailnet at Chromium 1440 and Firefox 320 for all groups, reload, combined filters, navigation, 61 cards and 46 dividers. No physical phone test.

### Dec 16 · 21:51 UTC · Polar cloud filtering and a separate source artifact

[Cloud comparison](https://fedora.tailb4d960.ts.net:8448/#polar) and [ocean texture experiment](https://fedora.tailb4d960.ts.net:8448/#arctic). Replayed the same December 16 NOAA 18 UTC files with simulated June daylight in the north. The bright vertical line came from the texture footprint at converging longitudes. The diagonal wedge survived uniform weather and disabling clouds. A constant albedo removed it. The northern right edge of the source image has red values up to 137 against a row median of 7. The two problems need separate treatment.

**Viewer candidate.** The cloud sampler scales the longitude derivatives near the poles to preserve latitude detail. It transitions to unchanged sampling by 59.4° latitude. The fallback with no explicit gradients stays unchanged. Standard terrain, ocean and lunar panoramas retain their existing sampler. The historical coverage build filters along parallels in the outermost 17 rows on each end before encoding, targeting a 1 km footprint. This adds 52 bytes (361522 → 361574). The small opening texture is identical. Re-encoding also changes historical texels outside the cap. No change to the forecast source.

From the repo root set OUT to the absolute dist/research/3cf89b11 directory. Local evidence in poles. The new check-earth-cloud-precision.cjs exercise failed against cap (18591) with RMS opacity error 138.53 and passed on polar and polarfilter with zero error in the eight-pose test (54299 samples at the pole, 55328 on the date line). test.sh runs the precision suite with Chromium Vulkan. The fixture compares mipmapped sampling against base level using a single band over the South Pole. This measures sampling at a scale that resolves the source row.

**Motion study.** motion.cjs 18591 motion, measure.cjs 18592 measure and final.cjs 18593 final capture both poles in 80 × 80 patches across 10 frames at four scales. baseline.py and final.py compare to a 6 × 6 per-pixel integration of the red channel of the historical source JPEG in double precision. Pairs give spatial RMS and RMS change in error per frame, on a 0–255 scale. Lower is better.

| km per pixel | Earlier | Gradient only | Gradient and prefilter |
| ---: | ---: | ---: | ---: |
| 1 | 30.88 / 1.11 | 1.91 / 1.33 | 1.82 / 1.05 |
| 5 | 33.34 / 2.07 | 2.27 / 1.83 | 2.19 / 1.73 |
| 15 | 32.42 / 3.90 | 4.40 / 3.57 | 4.33 / 3.49 |
| 35 | 26.97 / 5.42 | 5.89 / 4.91 | 5.89 / 4.90 |

The two-tap alternative reduced errors further but added roughly 5–34% GPU time in the initial forecast sweep. Single lookup in the two forecast runs was within 0.04 ms of control except the second south view (+0.048 ms). Historical costs varied substantially between runs. In the last historical trial the US went from 0.821 to 0.848 ms and the Arctic from 1.700 to 1.757 ms. No speedup claim. Results are GPU- and scene-specific. Shell artifacts include floor, factors, aniso and original sweep reports. The paired runs histc replace the failed histb control after the old local server closed.

**Separate experiment only.** isolate.cjs and repair.cjs establish the source of the ocean wedge. fix.cjs interpolates a narrow band from the adjacent ocean and asset.cjs substitutes repaired textures in the browser. The regenerated quality-87 4K map costs 676834 vs 597484 bytes and changed unrelated color channels by up to 26. Lossless size 4912316. Keep the original files for now. Investigate repairing before the first lossy encode.

**Checks.** Build 2b8c7e90 in device/polarfilter. Site importer verification, 182 Node tests and 40 bundled tests passed. The shader build 8ee72352 passed lint, type checks and cloud rendering in Chromium, Firefox WebGL 1 and no-depth mode. Final build uses the same ae2468af4704 shared chunk with the additional historical asset filter. Rechecked precision, Chrome and Firefox repetition on the final build. Reviewed forecast and historical Arctic views, the no-cloud control and the corrected texture. Gallery media under poles with the allowlist in poles/serve.cjs. Both ISS player and production remain unchanged.

Tailscale verification passed. HTML and cloud texture matched local bytes, 63 cards and 48 sliders passed at Chromium 1440 and Firefox 320. The live viewer loaded ae2468af4704 and NOAA 21 UTC. Background remained at frame 78 while idle, advanced to 84 and changed longitude after resume, then unmounted.

### Dec 16 · 21:59 UTC · Arctic surface source repair accepted for the private viewer

[Four camera comparisons](https://fedora.tailb4d960.ts.net:8448/#arctic). This supersedes the experimental WebP repair above. The final approach adds no per-frame work, extra texture uploads or requests. The texture generator uses the original NASA worldColour.5400x2700.jpg. A fresh encode under the old settings matched all three plain RGB WebPs byte for byte. The previous relief RGB had slightly higher error relative to the JPEG. The new relief image keeps the exact original ETOPO alpha bytes.

For an intentional asset refresh run `node scripts/build-earth-surface.cjs /path/to/worldColour.5400x2700.jpg` in photoreal-map. The tool validates the source digest and elevation channel before writing. This run read the archived JPEG in ~/src/site/static/img. The standard viewer build takes the generated WebPs and has no website dependency. The emergency texture and posters are unchanged.

The repair interpolates across a narrow strip (1.5 km plus pixel rounding) along the edge of the source in the northernmost 3.6% of rows. It averages the top row to reduce radial streaks as longitude becomes undefined. The repair estimates missing color from neighbors. Fine polar detail remains limited. The codec changes some pixels elsewhere. At 4096 the non-cap RGB error against the resized source was 3.3243 before and 3.3245 after. Across the northernmost 74 rows the maximum red channel jump at 180° fell from 123 to 9. At 88.5° N, the maximum adjacent horizontal change in mean RGB in the central crop fell from 31.67 to 2.67 levels. At 87° N it fell from 7.33 to 1.00.

| Texture | Previous bytes | Revised bytes | Maximum red jump after |
| --- | ---: | ---: | ---: |
| 1024 | 55114 | 55178 | 12 |
| 2048 | 180918 | 181294 | 11 |
| 4096 | 597484 | 597156 | 9 |
| 4096 with relief | 2153332 | 2144754 | 9 |

In dist/research/3cf89b11/poles, patch.cjs tried a one-off GPU update. It required a second mip chain build and roughly 9 ms initial CPU read on Firefox. Rejected. bake.cjs, physical.cjs, row.cjs and north.cjs compared original encoding and repair widths. geo.cjs and geo-tail.cjs capture the integrated viewer. after.py reads central crops. Source was polarfilter on 18593. Candidate arctic on 18594 has input 6b4511b5. The new test in test-earth-imagery.cjs failed against the old assets and passed on all four replacements. Independent build, importer verification, 183 Node and 40 bundled tests, lint, types and base surface checks passed. Both browsers reported zero pixels above tolerance among 10080 meridian samples. Checked the actual Arctic frames in Chromium and Firefox WebGL 1.

The private service uses arctic-serve.cjs and device/arctic. Compared all four served assets byte for byte, inspected fresh remote frames, exercised gallery navigation and image decoding on both browsers (63 cards, 48 sliders) and checked the blog stopped, resumed and unmounted. Production and ISS comparison viewer unchanged.
