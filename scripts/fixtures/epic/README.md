# Earth photo comparison

In the WebGL 2 viewer, open **Camera → Compare photographs**. Choose a region and drag the split or use the slider’s arrow, Home and End keys. The left side shows a reprojected photograph, and the right side renders Earth at the observation time with simulated weather. Done or Escape restores the previous view. The timestamp on each EPIC view links to the original NASA JPEG.

The [catalog](../../../@xyzmaps/harp-examples/src/earth/epic.json) drives both the comparison and the offline regression test. The build projects the originals with the same `align` function as the test and compresses the results as WebP. The browser requests only the selected view. To add a reference, verify the measured disc and UTC metadata, inspect the comparison report and record a reviewed error baseline in `scripts/check-earth-nasa.cts`.

Run `yarn build:earth` and `yarn test:maps:nasa` from the repository root. Open `/tmp/earth-nasa/index.html` in a browser. Pass an output directory to retain a separate run. By default Playwright serves the renderer from `dist/earth/`. Set `EARTH_PREVIEW_URL` to use a running preview instead. Other origins are blocked.

The original natural-color JPEGs are from NASA EPIC aboard NOAA's DSCOVR spacecraft. The [NASA EPIC API](https://epic.gsfc.nasa.gov/about/api) supplies the UTC observation time, centroid and satellite positions. Distance is the length of the J2000 position vector in kilometers. The image identifier differs from the observation time.

- [Africa, 09:31:58 UTC](https://epic.gsfc.nasa.gov/archive/natural/2015/10/31/jpg/epic_1b_20151031093647.jpg)
- [Americas, 16:44:10 UTC](https://epic.gsfc.nasa.gov/archive/natural/2015/10/31/jpg/epic_1b_20151031164859.jpg)
- [Asia, 2015/10/31 02:19:47 UTC](https://epic.gsfc.nasa.gov/archive/natural/2015/10/31/jpg/epic_1b_20151031022436.jpg)
- [Indian, 2016/03/20 07:43:54 UTC](https://epic.gsfc.nasa.gov/archive/natural/2016/03/20/jpg/epic_1b_20160320074842.jpg)
- [Pacific, 2023/06/21 20:56:42 UTC](https://epic.gsfc.nasa.gov/archive/natural/2023/06/21/jpg/epic_1b_20230621210132.jpg)
- [Europe, 2023/06/21 10:02:08 UTC](https://epic.gsfc.nasa.gov/archive/natural/2023/06/21/jpg/epic_1b_20230621100657.jpg)

The test fixes the date, solar hour and cloud clock. It uses a fixed distance of 40,000 km and reproduces the 18° field of view through the full-frame lens at 12 / tan(9°) mm. The square canvas crops the 36 × 24 mm sensor to 24 × 24 mm. The capture waits for the target surface texture and a GPU readback before copying the frame. The reference is resampled onto the viewer's spherical projection using a measured center of (542, 542) and a radius of 433 pixels for the three October 2015 images. The March 2016 disc measures (541, 539) with radius 411 px and the two June 2023 discs measure (543, 538) with radius 414 px. Check the disc geometry before adding other frames. The renderer capture is unmodified. After each capture, the test loads the original photo through Camera, checks the automatically fitted radius against the measured limb within six pixels, matches exposure and undoes the change. Space and the last 2% of the projected radius are excluded.

Mean absolute error averages absolute RGB channel differences in 8-bit display values. The regression check compares 36×36 block means to reduce sensitivity to individual clouds. It allows five points above the orbital scattering baseline per scene and requires a brightness standard deviation above ten to catch blank or flat frames. These are initial engineering tolerances. The report also gives signed channel offsets and weighted display brightness offsets inside 50% of the radius and between 85% and 98%. These differences include photographic processing, approximate alignment and simulated weather. They do not measure physical radiance.

## External night photos

The [astronaut photo catalog](../../../@xyzmaps/harp-examples/src/earth/astronauts.json) contains identifiers and camera registration data. The viewer requests a single JPEG from [NASA Gateway to Astronaut Photography of Earth](https://eol.jsc.nasa.gov/) when selected. The timestamp is the original camera time, interpreted as UTC. The original photos and control point files stay outside the deployment.

Registration uses the [Cities at Night collaboration, Data Release 0](https://doi.org/10.5281/zenodo.7686421) control points. Apply the local affine fit from the city study to each frame in the research archive (including Santiago, ISS030-E-238183, centered at −33.465°, −70.66°). The inverse matrix maps original JPEG pixels to east and south meters in CSS order. Keep at least six control points, median residual ≤180 m and 70% within 400 m. Use a centered 854 × 480 footprint of 28 km or 22 km width that fits the image. Missing matrices indicate photo-only entries. The reported error measures the landmark fit, excluding terrain relief and differences in the present-day map.

[Denis Efremov’s Moscow balloon photo on AirPano](https://www.airpano.com/360photo/Stratosphere-night/) uses the estimated 800 × 554 camera from the flight study. The time approximates night over Moscow. The original loads directly from AirPano. The gallery loads no movie frames.
