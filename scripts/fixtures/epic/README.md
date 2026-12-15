# Earth photo comparison

Run `yarn build:earth` and `yarn test:maps:nasa` from the repository root. Open `/tmp/earth-nasa/index.html` in a browser. Pass an output directory to retain a separate run. By default Playwright serves the renderer from `dist/earth/`. Set `EARTH_PREVIEW_URL` to use a running preview instead. Other origins are blocked.

The original natural-color JPEGs are from NASA EPIC aboard NOAA's DSCOVR spacecraft. [NASA metadata for October 31, 2015](https://epic.gsfc.nasa.gov/api/natural/date/2015-10-31) supplies the UTC observation time, centroid and satellite positions. Distance is the length of the J2000 position vector in kilometers. The image identifier differs from the observation time.

- [Africa, 09:31:58 UTC](https://epic.gsfc.nasa.gov/archive/natural/2015/10/31/jpg/epic_1b_20151031093647.jpg)
- [Americas, 16:44:10 UTC](https://epic.gsfc.nasa.gov/archive/natural/2015/10/31/jpg/epic_1b_20151031164859.jpg)

The test fixes the date, solar hour and cloud clock. It uses the viewer's maximum shareable distance of 40,000 km and an 18° field of view. The reference is resampled onto the viewer's spherical projection using a measured center of (542, 542) and a radius of 433 pixels for these two 1080 px JPEGs. Check the disc geometry before adding other frames. The renderer capture is unmodified. Space and the last 2% of the projected radius are excluded.

Mean absolute error averages absolute RGB channel differences in 8-bit display values. The regression check compares 36×36 block means to reduce sensitivity to individual clouds. It allows five points above the initial score per scene and requires a brightness standard deviation above ten to catch blank or flat frames. These are initial engineering tolerances. The report also gives signed channel offsets and weighted display brightness offsets inside 50% of the radius and between 85% and 98%. These differences include photographic processing, approximate alignment and simulated weather. They do not measure physical radiance.
