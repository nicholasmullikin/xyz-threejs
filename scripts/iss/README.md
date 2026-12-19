# ISS night comparisons

[Seán Doran's film at 1:09:50](https://www.youtube.com/watch?v=RkEV4FljRaM&t=4190s) and [the Philippine pass at 1:12:40](https://www.youtube.com/watch?v=RkEV4FljRaM&t=4360s) are the references. Credit ISS / NASA / ESRS / Seán Doran. Keep film files outside the served directory. The user can select a local copy of the full film or an excerpt starting at 4190 s or 4360 s respectively. The YouTube player is subject to availability. The difference view needs only aggregate bright pixel counts.

## Reproduce

Use two separate verified viewer builds. The first uses the current settings. For the second apply `git apply scripts/iss/lights.patch` in a separate checkout with the same inputs before building. The experiment lowers the local night map threshold by one level. It increases the emission of bright neighborhoods and shifts them toward white at ISS heights. Neither shader tuning nor camera motion is part of the production website. Serve each build under /harp/ and set EARTH_PREVIEW_URL to its local origin for the matching capture.

Run from the monorepo with uv, FFmpeg and the project's Playwright Chromium installation. OUT below is a fresh working directory. For the Philippines use a separate OUT and replace `poses` with `poses-luzon`. For each build set NAME to earth or enhanced and run the following.

```sh
set -eo pipefail
uv run scripts/iss/pass.py poses "$OUT/$NAME"
node scripts/record-earth-iss.cts "$OUT/$NAME"
uv run scripts/iss/pass.py warp "$OUT/$NAME" | ffmpeg -loglevel error -f rawvideo -pix_fmt bgr24 -video_size 1280x720 -framerate 15 -i - -c:v libx264 -preset fast -pix_fmt yuv420p -crf 14 -movflags +faststart "$OUT/$NAME.mp4"
```

For a locally available reference excerpt of exactly 120 seconds, extract one sample per second at pixel centers and calculate metrics against the two renderings.

```sh
ffmpeg -loglevel error -i "$EXCERPT" -vf 'fps=1,scale=640:360:flags=area' -start_number 0 "$OUT/ref%03d.png"
uv run scripts/iss/pass.py measure "$OUT"
```

Serve the same index.html at /iss/ and /iss/luzon/ with the corresponding metrics.json, earth.mp4 and enhanced.mp4 in each directory. The browser derives the table from those metrics. Keep private inputs and logs outside the allowlist.

## Interpretation

A circular orbit inclined 51.64 degrees is rotated into Earth-fixed coordinates. Phase, ascending node longitude, attitude relative to orbital motion, altitude, playback scale, focal length and cubic radial distortion are fitted quantities. The calibration uses timestamps 4190, 4210, 4230, 4250, 4270, 4290 and 4310 s. It matches the horizon and the light distribution of the local NASA night mosaic with normalized grayscale correlation at successively smaller blur radii. The 1.1903 timing factor and 392.4 km effective altitude are local fit parameters. They cannot establish the ISS orbital elements, altitude or UTC. Do not extrapolate beyond this segment. The Philippine pass holds the lens, altitude, attitude and lighting fixed. Its phase, node longitude and timing are refitted every 20 s from 4360 to 4480 s as one continuous trajectory.

Playback uses a 90-degree vertical rectilinear WebGL camera and applies the fitted radial lens to simulator frames only. The scene uses a constant solar setting, procedural atmosphere and stars, no clouds, no external tiles, and no film pixels. All reference images are used only for alignment and measurement. Exposure, weather, light sources offshore, station structures, and different years of photography all affect the scores.

Compare masks in a fixed rectangular crop at x 60–474, y 86–314 on a 640 × 360 grid. A bright pixel exceeds 75/255 in grayscale. For correlation subtract 10, clip to 0–160 and apply a three-pixel sigma Gaussian blur. The chart compares 8 × 8 cells over the whole image at one-second intervals. The correlation summarizes spatial structure at a broad scale. It does not measure absolute photometry or subpixel camera accuracy.

## Separate horizon test

Use the lighting build and another build with both patches applied. For each pass use its OUT directory containing the 120 reference frames. For China use sample and for the Philippines use sample-luzon. Set NAME to noband for the lighting build and band for the combined build.

```sh
uv run scripts/iss/pass.py sample "$OUT/$NAME"
node scripts/record-earth-iss.cts "$OUT/$NAME"
uv run scripts/iss/pass.py stills "$OUT/$NAME"
# After both captures
uv run scripts/iss/pass.py horizon "$OUT"
```

The test uses 24 frames spaced five seconds apart. Take the median image, then median RGB values per 10 km tangent-height bin across the central horizon. Subtract the 100–120 km sky pedestal separately from each profile. Report mean absolute differences across all twelve bins and three channels in 8-bit display units. These low values are sensitive to codec and resampling. The fitted 72–86 km shell approximates the apparent band in the film and cannot establish physical altitude or spectrum. For airglow.png the dashboard shows the top 145 lines of the noband and band captures side by side with 5× display gain, sample 3 for China and 17 for the Philippines.

## Zoom stability

For the final angle-sensitive candidate apply `slant.patch` and `airglow.patch` to the base build instead of `lights.patch`. The original video comparison remains fixed at its published settings. Set EARTH_PREVIEW_URL to each local build in turn. Use a distinct output directory for each run.

```sh
node scripts/iss/zoom.cts "$OUT" 960 9
uv run scripts/iss/pass.py zoom "$OUT"
```

The 145-frame path looks straight down at Shenzhen, increasing the distance from 90 km by 1/32 of a zoom level per frame. Measure the maximum step in grayscale mean over a central square scaled inversely with altitude, using fractional pixel coverage. This approximates a fixed ground patch. It does not measure temporal shimmer on the surrounding terrain. Check widths 400, 960 and 1920. Hour 9 on the viewer slider gives nighttime here, and hour 21 gives daylight. These hours are relative to the viewer reference longitude. The dashboard uses the optional simulator-only /iss/ramp.mp4 clip.

## City detail

The city gallery compares the angle-adjusted build with a build that also applies `district.patch` after the angle and airglow patches. This is a simulation-only comparison. Use a 960 × 540 viewport, a fixed 2018-10-06 UTC date, cloud=off, and a 90,000 m distance with zero tilt and heading. For each view record the map canvas with and without `nightDetail=city` after the imagery settles. These runs require live imagery and, for street mode, OpenFreeMap. The gallery expects PNGs under /iss/cities/ named e.g. shenzhen-18444.png and shenzhen-18445city.png. 18444 is the previous model and 18445 denotes the settled district captures. The guarded version uses the same model on resolved imagery.

| City | Latitude | Longitude | Sun slider |
| --- | ---: | ---: | ---: |
| shenzhen | 22.62 | 114.05 | 9 |
| nyc | 40.75 | -73.98 | 22 |
| tokyo | 35.69 | 139.69 | 7 |

Inspect fine detail and brightness separately. Bright rooftops can be dark at night. Road classification does not establish that the street is illuminated.

## Combined lighting and tile crossing

For the third simulator option, apply the patches in order to a separate copy of the current source and rebuild.

```sh
git apply scripts/iss/slant.patch
git apply scripts/iss/airglow.patch
git apply scripts/iss/district.patch
```

Repeat the full capture with NAME=combined. Place combined.mp4 beside earth.mp4 and enhanced.mp4 before running measure. The dashboard adds a lighting option when metrics.json contains all four series. The mixed lighting parameters affect exposure at ISS altitude. The district term has zero weight above 260 km. Older baseline and ISS experiment recordings predate the shared night tile fix.

On the Philippine pass run `uv run scripts/iss/pass.py crossing "$OUT"`. The nine seconds starting at 72 seconds straddle the 13-3 to 13-4 night atlas transition. Laplacian variance measures edge contrast in a crop around Manila. A dip below 75% of the median fails this check. This threshold only applies to this trajectory, encoding and lighting. For the optional /iss/crossing.mp4 comparison, place the old and new nine-second crops side by side at 640 × 360 each, 15 fps.

## Motion stability and faint light response

Build the combined version first, then build a separate version with `git apply scripts/iss/faint.patch` after the other three patches. Keep the same viewer and device settings. Set EARTH_PREVIEW_URL for each build before its capture. Use a fresh BASE directory for combined and TEST for faint lights.

```sh
uv run scripts/iss/stability.py poses "$BASE"
node scripts/record-earth-iss.cts "$BASE" --lossless
uv run scripts/iss/stability.py measure "$BASE"
# Change EARTH_PREVIEW_URL to the second preview.
uv run scripts/iss/stability.py poses "$TEST"
node scripts/record-earth-iss.cts "$TEST" --lossless
uv run scripts/iss/stability.py measure "$TEST" "$BASE"
```

The four two-second clips start at 12, 65 and 105 seconds in southern China and 76 seconds in the Philippines. Reconstruct Earth points on the sphere from the first frame of each clip. Reproject those points into the next 29 frames using the same rectilinear camera as the renderer. Sample cubic grayscale before lens distortion or video compression. The first measure call writes the baseline masks for points with mean intensity above 25. Use those same masks for the second call. Each row reports point count, mean and 99th percentile absolute change between consecutive frames, then the mean absolute second difference in 8-bit display levels. The result includes pixel sampling, changes in viewing angle and local exposure.

Run `uv run scripts/iss/stability.py peaks "$STILLS"` on each folder of 24 projected stills from the horizon test. Count 3 × 3 local maximum pixels more than 16 grayscale levels above a Gaussian blur with sigma 1.5 in the same central crop as the film scores. This includes tied maxima and cannot count actual light sources. For a second time sample use pose indices 37, 112, 187 and so on every 75 frames instead of 7, 82, 157. Compare those images with reference seconds 2, 7, 12 and so on. The optional spark.mp4 on the dashboard shows combined, a rejected sharpening trial and the faint light adjustment. The middle trial added 1.2 times the difference between native and mip-biased (+2) cityExposure samples, clamped to the exposure range.

## Regional VIIRS

Use two copies of the combined build without the faint patch. For NAME=regional apply `git apply scripts/iss/one-sample.patch` before building. For NAME=filtered keep the four-sample WebGL 2 filter. WebGL 1 retains one sample. Run poses or poses-luzon as above for each and add `--regional` to the recorder command. This enables live NASA GIBS VIIRS Night Lights requests and waits for the initial atlas. All other remote requests remain blocked. Warp and encode as above. Include regional.mp4 and filtered.mp4 alongside combined.mp4 when running measure. The page discovers both extra recordings from metrics.json and reuses the same locally selected or embedded reference. Mount only the browser assets of the combined build under /iss/viewer/ for the interactive links. The viewer takes `nightImagery=regional` on any interactive camera path. The local-only mode remains `nightImagery=local`.

The working set is 16 tiles at level 7 plus the displayed atlas. The renderer keeps shared tiles and displays the previous atlas while loading. The number of downloads depends on camera travel and the time the browser spends rendering. For repeated runs, cache the PNG responses by zoom, row and column in the test harness. Do not count cache replay as network latency. For the 120-sample peak counts decode the videos at the same positions as measure, downsample to 640 × 360 and apply the peaks rule from stability.py. For regional motion checks start each two-second clip independently and wait for the corresponding atlas before recording. A single run with four camera jumps would mix streaming transients into the temporal measurements.

## Separating camera error from light error

The Ground fit experiment reprojects the same 1920 × 1080 frames as Four samples. Keep the original clip in filtered.mp4. For each pass, point FRAMES at those JPEGs and OUT at the folder containing all five earlier clips and 120 reference PNGs. Use SCENE=china or SCENE=luzon. Save the earlier metrics first if needed. The measure command rewrites metrics.json.

```sh
set -eo pipefail
uv run scripts/iss/pass.py registered "$FRAMES" | ffmpeg -nostdin -loglevel error -f rawvideo -pix_fmt bgr24 -video_size 1280x720 -framerate 15 -i - -c:v libx264 -preset fast -pix_fmt yuv420p -crf 14 -movflags +faststart "$OUT/registered.mp4"
uv run scripts/iss/pass.py measure "$OUT"
uv run scripts/iss/registration.py "$SCENE" "$OUT"
```

Serve registered.mp4 alongside filtered.mp4 and use the regenerated metrics with index.html. The additional option appears when the sixth simulator column is present. Ground fit uses a constant camera rotation, shifted principal point, revised focal length and a fifth-order radial polynomial. Each pixel maps back to a ray inside the original render. No local image deformation or change in exposure. Calibration uses seconds 0–9 of every 20-second block over China. The other China seconds and the entire Philippine pass evaluate transfer. The original orbit already used both passes.

Registration compares simulator and reference luminance after subtracting two Gaussian blurs. In each direction, search ±9 pixels around 56 × 56 patches on a 48-pixel grid. Accept textured regions with an interior correlation maximum of at least 0.5, interpolate each axis around the peak and require inverse shifts to agree within one pixel. Report only regions accepted in both simulator versions. Matches overlap, repeat the same lights and favor distinctive features. The median estimates local offset at those locations, not an independent navigation accuracy or a radiometric measurement. Use Four samples for the airglow band. The ground-oriented fit moves its peak by roughly two pixels.

## Tracking ground motion and offshore lights

Use the registered clip and reference PNGs above. Supply the same NOAA ETOPO 2022 60 arc-second surface GeoTIFF as scripts/build-earth-relief.py. The analysis reads a window covering both routes. Run once for each pass.

```sh
uv run scripts/iss/persistence.py "$SCENE" "$OUT" "$ETOPO"
```

Serve persistence.json alongside metrics.json. The optional chart compares the film to Ground fit regardless of the lighting option in the main player. Its 116 rows span seconds 2 to 117 inclusive. Each contains the film counts then the simulator counts. Columns are eligible peak pixels, persistent, stationary control, reversed control, mixed or uncertain, open water, inland, persistent with all four neighbors, and open water with all four neighbors.

Apply the peak detector to the full frame so that missing neighbors outside the central crop cannot create spurious maxima at the crop border. Select centers in the same 415 × 229 region as the brightness metrics. Invert the fitted lens, intersect each ray with the sphere and reproject through poses one and two seconds on either side. Look for a peak at the rounded prediction or its four immediate axial neighbors. Test the same centers with fixed coordinates and reversed displacement. Require valid screen coverage for every test. A match in three of four neighboring frames qualifies. Multiple local maxima in a bright cluster can satisfy a match. Counts are samples of persistent image structure, and cannot establish how many objects emitted the light.

Project a box extending five pixels in each direction around each accepted center. Classify its bounding rectangle in elevation coordinates only when all four rays meet Earth inside the study area and every cell is on the same side of sea level. Mixed cells and uncertain geometry share one category. The region near the limb has especially large uncertainty. A below-sea-level rectangle is a proxy for offshore light in these two scenes. Tiny islands, registration error, optical reflections, weather and differing source dates preclude assigning a cause to individual peaks.

## Paired historical offshore experiment

Use the same regional four-sample viewer and camera track as Ground fit. Keep the input tiles and footage in the private working directory. The recorder captures a JPEG before and after an additive WebGL points draw within the same render cycle. One draw per frame and two synchronous readbacks make these recordings unsuitable for performance timing. The experiment assumes the dark, cloud-free ISS setup. There is no day mask, shipping model or live feed.

Use NASA GIBS VIIRS_SNPP_DayNightBand, EPSG:4326 1km, matrix 6. This study used 30 tiles from October 6, 2018. Each 512-pixel tile spans 4.5 degrees. Process contiguous rectangles offline. For a larger region use overlapping blocks and trim borders after detection. Keep ETOPO as the independent coast mask. In a fresh capture directory with poses.json, use the following commands.

```sh
set -eo pipefail
tiles="$OUT/dnb"
mkdir -p "$tiles"
for row in {13..18}; do
  for col in {64..68}; do
    curl -fsSL --retry 2 "https://gibs.earthdata.nasa.gov/wmts/epsg4326/best/VIIRS_SNPP_DayNightBand/default/2018-10-06/1km/6/$row/$col.png" -o "$tiles/$row-$col.png"
  done
done
uv run scripts/iss/offshore.py "$tiles" "$ETOPO" > "$OUT/offshore.json"
node scripts/record-earth-iss.cts "$OUT" --regional --offshore
for name in paired offshore; do
  frames="$OUT"
  if [ "$name" = paired ]; then frames="$OUT/before"; fi
  uv run scripts/iss/pass.py registered "$frames" | ffmpeg -nostdin -loglevel error -f rawvideo -pix_fmt bgr24 -video_size 1280x720 -framerate 15 -i - -c:v libx264 -threads 6 -preset fast -pix_fmt yuv420p -crf 14 -movflags +faststart "$OUT/$name.mp4"
done
# Include ref000.png through ref119.png and the six preceding simulator variants from above.
uv run scripts/iss/pass.py measure "$OUT"
uv run scripts/iss/persistence.py "$SCENE" "$OUT" "$ETOPO"
```

Serve paired.mp4, offshore.mp4 and offshore-stats.json alongside the earlier clips and updated metrics. The 2,878 candidates are compact bright maxima of a display image, with an eleven-cell ETOPO exclusion window around land. The intensity function is empirical. Neither the orbital time nor the source radiance is calibrated. A distinct pixel may be noise or part of a larger source. Do not infer vessel positions or counts. Compare spatial density, persistence and pattern correlation together. Both scenes informed tuning.

### Width and motion

Offshore now uses compact highlights. To reproduce the earlier wide highlights apply scripts/iss/broad.patch in a separate checkout and repeat the paired capture there. Use the identical pose list, viewer build and source points. Each pair has its own before frame because tile availability can change between runs. The snippets below use BROAD for the earlier clip directory and OUT for the compact comparison. Keep the source film and raw samples private.

```sh
ffmpeg -nostdin -loglevel error -i "$EXCERPT" -vf 'fps=15,scale=640:360:flags=area,format=gray' -pix_fmt gray -f rawvideo "$OUT/film.raw"
uv run scripts/iss/light-profile.py "$SCENE" "$ETOPO" "$OUT/film.raw" "$BROAD/offshore.mp4" "$OUT/offshore.mp4" |
  python3 -c 'import sys,json; rows=[json.loads(s) for s in sys.stdin]; assert len(rows)==3; print(json.dumps(rows))' > "$OUT/profile.json"
if [ "$SCENE" = china ]; then x=600; y=152; t=64; else x=340; y=308; t=45; fi
ffmpeg -nostdin -loglevel error -ss "$t" -i "$BROAD/offshore.mp4" -ss "$t" -i "$OUT/offshore.mp4" -filter_complex "[0:v]crop=576:324:$x:$y[a];[1:v]crop=576:324:$x:$y[b];[a][b]hstack=inputs=2" -t 16 -c:v libx264 -threads 4 -crf 13 -pix_fmt yuv420p -movflags +faststart "$OUT/width.mp4"
ffmpeg -loglevel error -ss 8 -i "$OUT/width.mp4" -frames:v 1 -q:v 3 "$OUT/width.jpg"
```

Serve profile.json, width.jpg and width.mp4 beside the comparison. Each track uses frames 5–9 of a single second. Select peaks at frame 7 in the existing crop, excluding any other detected peak in a 9 × 9 box and any mixed or inland location. Track the ground coordinate through the five frames. At each projected point subtract the median of samples at radius 3.5 or greater in the 9 × 9 patch. Use the highest value within the central 3 × 3 for the peak. Neighbor ratio and summed brightness use the middle frame. Luminance and variation describe the encoded images, including downsampling and compression. Selection uses the middle frame and will favor brighter moments. An individual light can contribute in multiple seconds.
