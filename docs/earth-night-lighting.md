# Earth at night

## Renderer and data

The full-window example selects `nightDetail=facilities&nightImagery=radiance`. The viewer enables mapped OpenStreetMap lamps automatically on capable desktops. Override this with `lamps=0` or `lamps=1`. Brightness, lamp height, color, occupancy and room interiors are estimates. The embedded background and the pinned WebGL 1 renderer keep their existing paths.

The renderer builds its 2048 × 1024 overview and overlapping regional windows from the same 2012 VIIRS pages it streams for local detail. It averages the square of the encoded value, then takes the square root. This preserves isolated lights across tile boundaries in the display model. It does not recover the original uncompressed radiometry.

- The regional window fades in from zoom 4 to 5.75. The four-page local window fades in from zoom 6 to 7.75. Each has a separate loading fade. Data Saver skips the fine VIIRS requests.
- At city scale, camera depth controls exposure and projected pixel size controls filtering. Dense neighborhoods spread more street light between roads. Bright facilities retain their own colors.
- On larger WebGL 2 devices, the same selected fixtures drive the pavement lights, wall spill and a 256 × 256 single-channel street mask. Nearby lamps take over through a 1,050–3,450 m range. Areas without records retain the underlying street layer. Disabling lamps releases the mask.
- Large panes project the view into a shallow synthetic room. The effect fades by a pixel footprint of 0.13 pane widths or heights. Distant windows keep the original averaged emission. Mobile building shaders skip this calculation.

The 113 derived static files total 1,408,108 bytes. The viewer requests only the overview and relevant windows. The measured overview is 38,402 bytes, down from 55,154 bytes for the old overview. There is no new hosting service or dependency.

## Lights on approach

The camera uses the depth of the ground near the middle of the view to choose nearby street and building detail. That keeps the foreground lit even when the camera points at a distant skyline. As the viewer approaches a building, individual windows and exterior fixtures take over from regional lighting.

A fixture has a visible light source and a separate footprint on the surrounding surfaces. The pavement shader estimates reflectance from satellite imagery already in memory and falls back to a neutral material when imagery is missing. The projected light follows the displaced terrain triangle. Shadows in the daytime imagery can affect the result. Vehicle positions and occupied rooms are estimates.

Open **Environment → On the ground → Advanced layers** to inspect individual layers. Reset restores the recommended layers without moving the camera.

## December 2026 comparison

The production renderer was `931d4517`, input hash beginning `b7371bbd8669`. The preview renderer was `4a7530da`, input hash beginning `cf59fba16787`. The production manifest matched the locally replayed bundle. Both used the same WebGL 1 fallback at `37af0a4c`. Capture timing and remote tile arrivals vary.

### Regional motion

Chrome followed the same 193-frame Los Angeles Harbor path in both builds, from 700 m to 4,500 km camera distance and back. At each of 31 outbound positions with zoom at most 9, the test compares the central 808 × 496 grayscale pixels with their counterparts on the return leg. The worst frame pair averaged **1.64 levels in production and 0.24 in the preview** on a 0–255 scale. The default flight fails above the 1.25-level limit. Playback speed in the comparison movie is independent of rendering speed.

In a separate 190 km to 90 km Shenzhen camera move, the test held vector requests and recorded 36 frames around the resolution swap. The biggest step was 6.7% of the final change in Chromium and 14.8% in Firefox. The limit is 45%.

At Riyadh, a straight-down view centered on 24.6954397, 46.7283287 with a 610 m target elevation, sun hour 14.06 and clouds off was sampled at 18 distances from 21.62 to 7,800 km. These are brightness statistics for the central approximately 36 km square at 854 × 480 resolution. Contrast here is the standard deviation of display brightness.

| Camera distance | Production mean | Preview mean | Production contrast | Preview contrast |
| --- | ---: | ---: | ---: | ---: |
| 400 km | 40.8 | 54.9 | 13.7 | 19.7 |
| 650 km | 53.7 | 55.9 | 5.8 | 17.8 |
| 820 km | 57.5 | 56.6 | 4.1 | 16.1 |
| 1,300 km | 57.2 | 55.7 | 4.3 | 15.1 |

### Whole globe

A further pass addressed the dimming of isolated cities when the GPU averages square-root intensities in the overview mipmaps. Both terrain and fallback shaders now lift weak signals as the projected pixel size grows from 3 to 16.7 km. The correction vanishes at a signal of 0.47 and above. It adds no texture reads.

At 20,000 km, the table shows the 99.9th percentile of display brightness in the inner 95% of the apparent globe radius. Each view used the 854 × 480 camera above with a 40° vertical field of view, clouds disabled and a straight-down view. The Los Angeles Harbor target was 33.749, −118.27 with sun hour 0.4. These are comparison targets for readability, not calibrated luminance.

| Target | Production | First preview | Corrected |
| --- | ---: | ---: | ---: |
| Los Angeles Harbor | 31.2 | 21.4 | 36.3 |
| Riyadh | 34.9 | 21.3 | 36.3 |

The default browser flight also captures a separate 960 × 600 still at 20,000 km over the harbor. In the central 280 × 280 square, it requires 100–600 pixels at or above grayscale level 30. The first preview had only 38.

### City photographs

Each north-up NASA ISS crop spans 28 km except Las Vegas, which spans 14 km. The virtual camera approximates the footprint. Compare local contrast by removing seven pixels on each side of an 854 × 480 image and dividing the remainder into 30 × 30 pixel blocks. Compute brightness as 0.299 R + 0.587 G + 0.114 B. Keep the same blocks in all three images, selecting those above the median block brightness of the photograph. Report the median within-block standard deviation divided by the block mean plus 0.01, as a percentage.

| Location | ISS frame | Photo | Production | Preview |
| --- | --- | ---: | ---: | ---: |
| Las Vegas | ISS034-E-31419 | 25.4 | 52.1 | 50.6 |
| San Jose | ISS030-E-172746 | 63.8 | 45.1 | 56.7 |
| Baltimore | ISS033-E-14186 | 62.5 | 48.5 | 58.2 |
| Paris | ISS030-E-217775 | 48.5 | 41.6 | 48.8 |
| Minsk | ISS030-E-211325 | 55.1 | 48.4 | 64.9 |
| Riyadh | ISS030-E-237358 | 35.4 | 43.5 | 36.1 |
| Nagoya | ISS030-E-184149 | 54.8 | 42.4 | 51.8 |
| Athens | ISS027-E-20967 | 34.6 | 43.6 | 51.4 |

Contrast moved closer in six cities. Minsk and Athens became too contrasty. Overall exposure still varies substantially, especially in Las Vegas and Nagoya. The photos differ in exposure, era, haze and lens response. This is a tuning set, so the scores provide no independent estimate of accuracy elsewhere.

### Street and building checks

The 41-position Berlin descent reached 850 fixtures. Disabling and restoring the layer reduced the road sampler count from two to one and back. Central Riyadh returned zero fixture positions and kept procedural coverage. Additional comparisons included Paris, Amsterdam, New York and Brandenburg Gate. Requested distances below 100 m can trigger camera clearance adjustments. The window test checks for angular variation in large panes and identical output at both angles in unresolved panes. A Zürich survey tile rendered with the room shader. The Dutch survey source did not supply a visible mesh during the Amsterdam and Rotterdam checks.

At 1280 × 720 in Berlin, two warmed desktop Chrome runs per build used 850 fixtures at 1,150 m. The median of 120 forced renders including a one-pixel GPU readback was 1.9–2.2 ms for production and 2.1–2.3 ms for the preview. An earlier preview run during streaming reached 9.7 ms. These timings exclude network latency and do not measure mobile frame rate. With a simulated 2 GiB touch device, the viewer capped fixtures at 380 and used one road sampler. Data Saver suppressed all four local VIIRS requests. No Android device was connected for this pass.

### Street color follow-up

The earlier preview applied a shared amber-to-blue noise field to the ground and street lighting. The revision keeps the diffuse glow warm white and varies road light with local street intensity. Mapped lamps vary more by fixture than by district. Facility categories still have their own colors. VIIRS does not measure the color of individual lamps.

For frame 32 of the default harbor flight, resize the central 768 × 480 crop to 48 × 30 and count cells with green at least 13. The proportion of these cells with blue greater than red fell from 55 of 993 in the earlier preview to 4 of 997. This catches large blue patches in this view. It does not establish the true color of the harbor.

## Display density and night photography, 28 December 2026

The comparison used a local replay of production `931d4517` and the earlier preview `a2428af8`. The 4,961 assets in that production replay matched the deployed manifest. The settings are global. No city-specific overrides, new imagery requests or extra texture samples were added.

The old exposure ramp depended on the size of a screen pixel on the ground. More pixels darkened the same street. Using the length of each viewing ray instead brightened the sides of a flat scene. Terrain and the sea-level fallback now use depth along the viewing direction. City lights build up from 2.5 to 11 km of depth and transition back to the regional layer from 30 to 90 km. Texture filtering still uses projected pixel size.

### Motion and display checks

- Compared 854 × 480 with 3416 × 1920 in Chrome at 30 poses. Paris and Riyadh each used tilts of 0°, 52° and 74° and target distances of 4, 9, 16, 32 and 60 km. The median absolute change in mean brightness relative to the smaller render fell from 13.7% in production and 16.1% in the earlier preview to 2.4%. The worst case remained 11.5% at 74° over Paris. The 99.5th percentile was less stable, with a median change of 7.7%. Repeated captures with unsettled tiles were taken again.
- The default harbor flight now compares a fixed 16 km view with a 1× and 3× drawing buffer. The central grayscale mean was 20.92 and 17.21 on the earlier preview, then 34.78 and 34.81 with the update. The check rejects a change of 12% or more. The worst regional return-frame difference was 1.66 in production, 0.53 in the earlier preview and 0.53 in this run.
- Blocked vector requests after six camera moves in each of Baltimore, Berlin, Paris and Riyadh. The median brightness gradient within five pixels of the old coverage boundary dropped from 3.59 to 0.93. The median absolute change in frame mean after release fell from 1.54 to 1.34 levels. Mean absolute **pixel** differences increased from 3.93 to 5.09 as brighter streets appeared. The unresolved region can still look blurry.
- During 38-frame pans in the same four cities, three one-third-pixel steps agreed with a one-pixel shift to within 0.04 brightness levels on average. Returning to the first pose reproduced its central pixels. A simulated 2 GiB mobile browser used one road sampler, up to 380 fixtures and zero detailed radiance requests with Data Saver.
- Swept the sun from a local vertical component of +0.07 to −0.17 in steps of 0.005 at 3.8, 21.619 and 75 km over Berlin, Riyadh and San Jose. After 3.9 seconds at the dark end, replayed the same 49 positions in reverse. Across 441 matched pairs the largest change in mean brightness was 0.11 levels, compared with 0.13 in production. The worst mean absolute pixel difference grew from 0.22 to 0.41 levels, both in Riyadh. Measurements used the central 790 × 430 pixels.

### Reference images

Compared clear-sky nadir views with eight registered ISS photographs and six European cities from the [SDGSAT-1 viewer](https://pmisson.users.earthengine.app/view/sdgsat-eu-visual). Paris and Athens appear in both groups. The viewer's `image` layer was resampled in Web Mercator across 28 km. The six-city median fill was 0.644 for the satellite, 0.470 in production, 0.416 in the earlier preview and 0.570 after the change. Median neighboring-block color change was 0.037, 0.093, 0.028 and 0.038 respectively. These are display values. The renderer does not use this reference imagery at runtime.

Reserved another 18 ISS locations for evaluation after choosing the settings. Each 14 km crop uses the same photograph as its 28 km counterpart. The table reports median absolute errors by location. Lower is better.

| Measure | Width | Production | Earlier preview | Updated |
| --- | ---: | ---: | ---: | ---: |
| Mean brightness | 28 km | 6.36 | 6.06 | 11.62 |
| Mean brightness | 14 km | 10.42 | 9.90 | 6.23 |
| Highlights | 28 km | 103.59 | 95.39 | 61.82 |
| Highlights | 14 km | 104.25 | 100.44 | 71.62 |
| Fill | 28 km | 0.178 | 0.163 | 0.181 |
| Fill | 14 km | 0.151 | 0.152 | 0.131 |

Measured 0.299 R + 0.587 G + 0.114 B on a 0–255 scale after trimming seven pixels from either side of each 854 × 480 frame. Highlights use the 99.5th percentile. Fill is the median ratio of median to 95th-percentile brightness inside 30 × 30 pixel blocks. The color measure is the median absolute difference in (R − B) / (R + B + 1) between adjacent blocks. Both local measures use the brighter half of the reference with block means above six in both reference and earlier preview. Excluded Ulleungdo from the local measures at both widths and Panama Canal at 14 km for insufficient shared light.

Highlight errors fell against production in 17 of 18 wide views and all 18 close views. Wide-view median layout correlation fell slightly from 0.918 to 0.913. Several cities still have too much diffuse light, including New Orleans and Prague. Differences in exposure, capture year, weather, street data and registration limit comparisons. In particular, a closer median brightness across cities can coexist with worse per-city errors.

Repeating the European comparison on blocks from 10 to 120 pixels wide moved median fill closer to the satellite at all seven sizes. At 30 pixels, changing to the viewer’s quality-filtered layer changed the reference neighbor difference from 0.037 to 0.061. The renderer scored 0.038 on the second mask as well. Small improvements in a single color score are sensitive to which layer we use.

### Rendering cost and orbital frames

On a desktop RTX 5070 Ti in Chrome at 1280 × 720, six rounds rotated the order of three builds over Berlin. Each sampled 120 forced renders after 60 warmups, including a one-pixel readback for timing. Median times in milliseconds varied in both directions. The previews made the same number of draws. These numbers exclude streaming and do not predict phone performance.

| Camera distance | Production | Earlier preview | Updated lighting | Draws |
| --- | ---: | ---: | ---: | ---: |
| 1.15 km | 2.30 | 2.35 | 2.05 | 73 |
| 9 km | 2.60 | 2.20 | 2.50 | 179 |
| 21.6 km | 3.00 | 3.25 | 2.80 | 52 |
| 60 km | 3.70 | 3.85 | 3.15 | 25 |
| 400 km | 4.55 | 3.40 | 4.25 | 18 |
| 12,000 km | 3.10 | 3.75 | 3.50 | 30 |

A separate test caught partially black frames when the camera stopped in the embedded full viewer. The failure reproduced with the production shaders, all visible tiles loaded, antialiasing enabled and Chrome running ANGLE over OpenGL. A forced redraw corrected the image. The WebGL 2 scheduler now calls `flush()` after inserting each frame fence so the GPU receives pending work before the viewer goes idle. It still polls with zero timeout. The synchronous background and viewers with queue limiting disabled bypass this path.

To reproduce, center the 854 × 480 frame at 52.516° N, 13.383° E with a 38 m target height, sun 12.631, lamps on, clouds off, zero tilt and heading. After a warmup at 20,000 km, cycle through 30,000, 27,000, 29,500 and 21,000 km. Compare the screenshot 850 ms after each move with one taken after an extra draw. Sum RGB separately over columns 322–405 and 406–531 in rows 153–326. Flag a difference if the two absolute changes sum to over 1,500. In a 48-stop run, production and the lighting update without the scheduler fix each flagged 16 frames. Adding the flush to each build flagged none. In a further test of the compiled fix, 11 of 180 stops flagged before the change and zero after. All 11 occurred in that small Berlin view. The other four cases covered Riyadh, San Jose, Nagoya and tilted Berlin at up to 2562 × 1440. The exact cause in the graphics stack remains uncertain.

The scheduler comparison used four runs per build with 300 update requests at each of 1.15, 21.619, 400 and 27,000 km. Both logged 4,768 completed frame intervals, no skips and a median of 16.7 ms in every case on this machine. Repeating all 55 stills used for the photo study after this change gave a maximum per-image mean absolute difference below 0.001 of one channel level.

## City contrast experiment

The preview study compares production 931d4517, the earlier preview 978ee2ff and two changes to the same road shader. The high contrast build has input hash beginning `886751fd`. To reproduce it from 978ee2ff, change the city detail gain in `@xyzmaps/harp-earth/src/night-emission.ts` from `.29-.18*urban+.74*smoothstep(.21,.81,source)` to `.15-.17*urban+2.32*smoothstep(.16,.66,source)`. Gentle changes just the original .74 to 1.55, tested with a WebGL 2 shader override. Both keep the existing camera depth envelope, atlas reads and hosting requirements. The release uses Gentle. High contrast remains an experiment.

Five sweeps covered 380 settings and 7,410 retained frames including controls, using 19 camera views. These explored street and facility cores, satellite intensity, surrounding street density, local contrast and tint. We used the same 18 ISS check locations as the previous study. The widths share photographs and these locations have been seen in earlier experiments. Treat the differences as regression evidence.

Each cell reports the median absolute difference from the reference in 0–255 display levels. Matched highlights multiply each render's RGB channels by the reference mean divided by the render mean, cap at 255, then take the 99.5th percentile of brightness.

| Reference and measure | Production | Previous preview | Gentle | High contrast |
| --- | ---: | ---: | ---: | ---: |
| ISS 14 km highlights | 104.25 | 71.62 | 64.05 | 44.19 |
| ISS 14 km matched highlights | 38.12 | 36.66 | 33.76 | 24.32 |
| ISS 28 km highlights | 103.59 | 61.82 | 53.58 | 48.67 |
| ISS 28 km matched highlights | 32.57 | 34.49 | 30.64 | 35.50 |
| SDGSAT-1 image layer matched highlights | 23.46 | 25.43 | 18.67 | 31.49 |
| SDGSAT-1 filtered layer matched highlights | 27.90 | 42.76 | 37.00 | 22.35 |

Gentle gave the most consistent results against the previous preview. Unadjusted highlights moved closer to the photograph at 16 of 18 locations at each width. After matching exposure this held for 12 locations at 28 km and nine at 14 km. Layout correlations dipped from 0.913 to 0.912 at 28 km and from 0.858 to 0.849 at 14 km. The median fill between lights was 0.644 for the six satellite references, 0.570 for the earlier preview, 0.542 for Gentle and 0.444 for high contrast. The two satellite layers rank the treatments differently.

For high contrast, the 30-pose display test gave a median 2.2% change in mean brightness and 9.1% in highlights. Four 38-frame pans had a mean pixel error below 0.04 levels for a one-pixel shift. One forced redraw at 32 km over Riyadh produced a black rectangle. The repeat was complete. We repeated the unstable captures before scoring. Ordinary stops at 28.7, 32 and 33.6 km showed no comparable loss across 120 stops each in the previous and high contrast builds. The test flags 30-pixel blocks that drop below one tenth of their typical brightness when the typical value exceeds 14.

The Gentle build’s compiled input hash begins `ae898469`. The shader override and nine settled compiled captures agreed to within 0.001 level of mean absolute channel difference per image. The default 193-frame flight had a worst regional return difference of 0.30, compared with 0.62 in a repeat of the previous preview. This check is sensitive to streaming. The street atlas transition peaked at 6.8% in Chromium and 13.3% in Firefox. Four 38-frame pans returned to the starting pixels and averaged less than 0.04 levels of error after a one-pixel shift. At 16 km over Paris and Riyadh, four comparisons between 854 × 480 and 3416 × 1920 gave a median 0.8% change in mean brightness. Highlights still varied by about 16% at 74°.

One forced redraw in New Orleans also showed a dark rectangle. A second draw and a fresh capture were complete. The same check found no lost blocks over 120 ordinary camera stops in New Orleans with Gentle. The December 29 study reproduced a similar failure on immediate canvas export.

## December 29 source study

The baseline is production revision `04f412f3`, input hash `745eb4d2fe7f64c02870dc950ee03f82ebb9bf90d9d49ef3fac37f7fefe8f074`. All 5,082 local asset digests matched the deployed manifest. The private working set is in `dist/night-study-1229`. Keep the original photographs, flight recordings, credentials and GeoTIFFs out of the example bundle.

### Where additional data helps

We registered [Cities at Night release 0](https://zenodo.org/records/7686421) images to a local north-up plane. Each accepted crop has at least six ground controls, a median residual of at most 180 m, at least 70% of controls within 400 m and sufficient light to measure. There were 221 usable photos. We fitted on 161, reserved 49 areas at least 75 km from every training view and one another, and excluded 11 nearby repeats.

We sampled [VIIRS annual lights](https://zenodo.org/records/17294744), [JRC built area](https://registry.opendata.aws/ghs-built-s/), [building height](https://registry.opendata.aws/ghs-built-h/), population, land and building volume. We applied the raster scale metadata before comparing years. In these files the multiplier changes from 1 to 10 in 2022. The model uses square roots of light, area and volume, logarithms of population and height, and untransformed land area. For each scene we averaged cells before transformation and standardized each field separately. A ridge fit with penalty 0.03 gave each scene equal weight. The comparison measures spatial correlation within each photo, so it cannot estimate exposure.

| Source | Median r at 100 m | 500 m | 1 km |
| --- | ---: | ---: | ---: |
| 2012 lights | 0.705 | 0.854 | 0.904 |
| 2024 lights | 0.650 | 0.778 | 0.839 |
| 2012 lights with population | 0.708 | 0.853 | 0.900 |
| 2012 lights with urban form | 0.741 | 0.869 | 0.917 |

Urban form improved correlation in 35 of 49 areas on the 100 m grid. The alignment error can exceed that cell width. The satellite observations are coarser than the grid, and the historical photos favor earlier light maps. Use modern imagery as an independent check before selecting a vintage. These scores describe offline predictors. The live renderer still needs separate testing.

The OpenFreeMap sample contained 951 z12 and 2,030 z14 tiles. None of the 847,940 motorway, trunk, primary, secondary, tertiary or minor line features had a `lit` attribute. These counts include repeated and clipped geometry. In the raw OSM extracts, 1,753 of 2,565 primary ways in Minsk had `lit=yes`, compared with 35 of 9,277 in Iowa. Missing tags give no direct evidence of darkness.

### Baseline checks

After recapturing the baseline, the 193-frame harbor flight had a worst paired regional difference of 0.183 gray levels. In Riyadh the median gray was 65 in the renderer and 38 in the photo, with p99.5 of 160 and 109. In Fargo the direction reversed, with medians of 6 and 32. A single global brightness correction would hurt at least one of those views.

Eight Swiss views were independently checked against the winter 2023–24 [Weber and Ginzler SDGSAT-1 GLI mosaic](https://www.envidat.ch/metadata/sdgsat-1-night-time-lights-mosaic-for-switzerland), derived from CBAS imagery. The private evaluation compares display gray to the square root of mean RGB radiance, excluding cells with fewer than three observations in any band. After recapture, median spatial correlations were 0.840 at 200 m, 0.902 at 500 m and 0.940 at 1 km. The preview matched these values to three decimals. This check measures layout only. Retain the source attribution and redistribution terms with the data.

### December 29 preview

The preview used revision `3478a8f8` plus the changes to `atmosphere.ts`, `night-emission.ts` and `terrain-shaders.ts` in `@xyzmaps/harp-earth/src`. The private study saved this diff as `light6.patch`. The input hash begins `f1d56c311692`. The example and the pinned WebGL 1 fallback use the same assets as before. No new imagery, requests or texture samples are needed for the lighting change.

Immediate exports after a synchronous draw showed intermittent dark rectangles on Chrome with ANGLE OpenGL. In Riyadh, six of ten exports were affected. The shared browser capture helper now flushes queued WebGL commands before export. Ten consecutive exports per city agreed in six cities on this machine. The production frame loop is unchanged. For the 71 paired views we used ANGLE Vulkan, checked six fixed-camera draws for stability and required the road atlas to finish loading.

The measured-light path now raises exposure earlier on approach, compensates for oblique viewing angles and moves unresolved highlights toward warm white from orbit. Both the terrain and the underlying globe use the same response. At city scale, dense street lighting has a warmer tint. A trial that also blurred street cores raised median detail error from 1.02 to 1.51 in the 49 separate areas, so the preview retains the previous street filter.

On 22 development photographs, median absolute tint error fell from 13.86 to 11.07. On the 49 geographically separate views it fell from 9.72 to 9.27, improving on 36. Median highlight error stayed at 57 gray levels and detail error stayed near 1.02. These areas informed the decision to drop extra smoothing, so they are no longer a blind test. Riyadh remains too bright. The 30 × 17 layout correlation changed very little.

During the 193-frame Los Angeles round trip, peak mean return-frame error at regional zooms was 0.451 levels versus 0.183 in production, within the 1.25 limit. At frame 70 (419 km range), p99.5 rose from 45 to 154. The 20,000 km check counted 243 highlight pixels in both builds. Mean harbor brightness at 1× and 3× was 34.86 and 34.88. With six consecutive PNG exports, the zoom test also checks that fewer than 0.2% of pixels move by more than 16 gray levels.

The two builds replayed 597 matched camera poses. The table reports median absolute error against the reference for each metric, production → preview. Highlights use p99.5 on a 0–255 scale. Tint is the brightness-weighted blue minus red difference normalized by RGB total, scaled by 100. Detail is mean absolute difference from a Gaussian-blurred image. Layout measures total variation of normalized light in a smoothed 16 × 8 grid. Lower errors are better. Cameras are approximate and adjacent video frames are correlated.

| Reference | Frames | Highlights | Tint | Detail | Layout |
| --- | ---: | ---: | ---: | ---: | ---: |
| ISS over China | 120 | 167.1 → 63.0 | 14.1 → 3.9 | 4.01 → 2.75 | 0.164 → 0.139 |
| ISS over Luzon | 120 | 30.6 → 22.0 | 7.8 → 1.9 | 0.71 → 0.52 | 0.208 → 0.206 |
| Los Angeles approach | 356 | 139.0 → 113.9 | 14.8 → 21.2 | 8.99 → 7.02 | 0.298 → 0.272 |
| Moscow | 1 | 107 → 107 | 6.4 → 1.6 | 16.75 → 16.65 | 0.130 → 0.123 |

The Los Angeles approach is still too dark and became more amber. A separate test of brighter, more neutral street cores on every tenth frame lowered tint error from 21.2 to 16.7 but worsened layout from 0.266 to 0.280. The test stayed out of the preview. At street scale the existing pane and lamp models are unchanged.

A separate fixed-camera experiment repacked the same fine light tiles into 1,024-pixel windows covering 18° and 9° instead of 45°. The narrower windows preserved more detail along the coast southeast of Los Angeles. Tokyo changed little. This experiment stays out of the viewer pending checks of page churn, transfer size and crossfades during a pan.

### December 29 low-altitude follow-up

The reference build is `7a059348` (site 1.13.0). The low-altitude change uses the existing measured light field to shade roofs, strengthens windows as they become smaller than a pixel and reduces the amber cast of urban streets below 10 km. Roof shading adds a night-map lookup with local refinement on the lit side of the night mask. The street change applies to both the terrain and the underlying globe. It introduces no new files or network requests in the viewer.

Median absolute errors over the same 356 Los Angeles frames with mapped lamps enabled follow. The last column measures the difference in spatial distribution. These are display-space comparisons with an approximate camera path, so they describe this approach only.

| Version | Median gray | Highlights | Coverage | Tint | Detail | Layout |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| 1.13.0 | 18.5 | 113.9 | 14.7 | 21.2 | 7.02 | 0.272 |
| More neutral | 11.0 | 86.0 | 11.8 | 12.8 | 4.84 | 0.248 |
| Selected | 11.0 | 90.4 | 12.1 | 15.3 | 4.89 | 0.249 |

The more neutral trial scored better on this flight but lost warm street colors and clipped more bright pixels in dense cities. With mapped lamps off, every fourth frame (89 pairs) gave highlight error 114 → 91 and tint error 21.2 → 15.2 for the selected version. The approach still lacks the brightest pools of light in the footage.

Chrome with ANGLE OpenGL on the Linux NVIDIA test machine occasionally lost ground lighting for one frame during rapid zooms in both the reference and the candidate. The effect was visible even with normal browser screenshots. The fixed-frame export check alone cannot detect it.

## Repeat the browser checks

Serve a paired build and set the preview URL and public Mapbox token as described in [Earth renderer](earth-renderer.md). The motion threshold applies to the default camera, sun and step count. Leave the camera overrides unset for regression testing.

```sh
export EARTH_USE_CHROME=1 EARTH_NIGHT_RADIANCE=1
node scripts/check-earth-lifecycle.cts /tmp/night-lifecycle
node scripts/check-earth-night-zoom.cts /tmp/night-flight
node scripts/check-earth-road-transition.cts /tmp/night-roads
node scripts/check-earth-building-night.cts
EARTH_NIGHT_RADIANCE=0 node scripts/check-earth-building-night.cts
node scripts/check-earth-archives.cts
node scripts/check-earth-pair.cts
```
