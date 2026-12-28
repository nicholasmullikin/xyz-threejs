# Earth at night

## Renderer and data

The full-window example selects `nightDetail=facilities&nightImagery=radiance`. Add `lamps=1` to use OpenStreetMap fixture positions. Brightness, lamp height, color, occupancy and room interiors are estimates. The embedded background and the pinned WebGL 1 renderer keep their existing paths.

The renderer builds its 2048 × 1024 overview and overlapping regional windows from the same 2012 VIIRS pages it streams for local detail. It averages the square of the encoded value, then takes the square root. This preserves isolated lights across tile boundaries in the display model. It does not recover the original uncompressed radiometry.

- The regional window fades in from zoom 4 to 5.75. The four-page local window fades in from zoom 6 to 7.75. Each has a separate loading fade. Data Saver skips the fine VIIRS requests.
- At city scale, camera depth controls exposure and projected pixel size controls filtering. Dense neighborhoods spread more street light between roads. Bright facilities retain their own colors.
- On larger WebGL 2 devices, the same selected fixtures drive the pavement lights, wall spill and a 256 × 256 single-channel street mask. Nearby lamps take over through a 1,050–3,450 m range. Areas without records retain the underlying street layer. Disabling lamps releases the mask.
- Large panes project the view into a shallow synthetic room. The effect fades by a pixel footprint of 0.13 pane widths or heights. Distant windows keep the original averaged emission. Mobile building shaders skip this calculation.

The 113 derived static files total 1,408,108 bytes. The viewer requests only the overview and relevant windows. The measured overview is 38,402 bytes, down from 55,154 bytes for the old overview. There is no new hosting service or dependency.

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

One forced redraw in New Orleans also showed a dark rectangle. A second draw and a fresh capture were complete. The same check found no lost blocks over 120 ordinary camera stops in New Orleans with Gentle. The cause during forced rendering remains unresolved.

## Repeat the browser checks

Serve a paired build and set the preview URL and public Mapbox token as described in [Earth renderer](earth-renderer.md). The motion threshold applies to the default camera, sun and step count. Leave the camera overrides unset for regression testing.

```sh
export EARTH_USE_CHROME=1 EARTH_NIGHT_RADIANCE=1
node scripts/check-earth-lifecycle.cts /tmp/night-lifecycle
node scripts/check-earth-night-zoom.cts /tmp/night-flight
node scripts/check-earth-road-transition.cts /tmp/night-roads
node scripts/check-earth-building-night.cts
EARTH_NIGHT_RADIANCE=0 node scripts/check-earth-building-night.cts
node scripts/check-earth-pair.cts
```
