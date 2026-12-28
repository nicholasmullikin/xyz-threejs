# Earth at night

## Renderer and data

The full-window example selects `nightDetail=facilities&nightImagery=radiance`. Add `lamps=1` to use OpenStreetMap fixture positions. Brightness, lamp height, color, occupancy and room interiors are estimates. The embedded background and the pinned WebGL 1 renderer keep their existing paths.

The renderer builds its 2048 × 1024 overview and overlapping regional windows from the same 2012 VIIRS pages it streams for local detail. It averages the square of the encoded value, then takes the square root. This preserves isolated lights across tile boundaries in the display model. It does not recover the original uncompressed radiometry.

- The regional window fades in from zoom 4 to 5.75. The four-page local window fades in from zoom 6 to 7.75. Each has a separate loading fade. Data Saver skips the fine VIIRS requests.
- At city scale, projected pixel size controls how mapped streets and facilities merge. Bright neighborhoods receive more diffuse light. Less saturated neighborhoods retain higher local peaks.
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

## Repeat the browser checks

Serve a paired build and set the preview URL and public Mapbox token as described in [Earth renderer](earth-renderer.md). The motion threshold applies to the default camera, sun and step count. Leave the camera overrides unset for regression testing.

```sh
export EARTH_USE_CHROME=1 EARTH_NIGHT_RADIANCE=1
node scripts/check-earth-night-zoom.cts /tmp/night-flight
node scripts/check-earth-road-transition.cts /tmp/night-roads
node scripts/check-earth-building-night.cts
EARTH_NIGHT_RADIANCE=0 node scripts/check-earth-building-night.cts
node scripts/check-earth-pair.cts
```
