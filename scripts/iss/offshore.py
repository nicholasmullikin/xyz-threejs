# /// script
# dependencies = ["numpy>=2", "opencv-python-headless==5.1.0.95", "rasterio>=1.4,<2"]
# ///
"""Extract bright offshore candidates from one rectangular set of GIBS EPSG:4326 1km/6 tiles."""
import json
from pathlib import Path
import sys

import cv2 as cv
import numpy as np
import rasterio
from rasterio.windows import Window


def peaks(image):
    # The high end of the display stretch separates compact peaks from noisy moonlit water.
    bright = cv.GaussianBlur(np.maximum(0, image.astype('f') - 230), (5, 5), .85)
    prominence = bright - cv.GaussianBlur(bright, (0, 0), 5.)
    maxima = bright == cv.dilate(bright, np.ones((5, 5), 'uint8'))
    y, x = np.nonzero((image >= 246) & maxima & (prominence > 3))
    weight = .35 + .65 * np.clip((prominence[y, x] - 3) / 16.2, 0, 1)
    return y, x, weight


def extract(folder, elevation):
    tiles = [tuple(map(int, p.stem.split('-'))) for p in folder.glob('*.png')]
    rows, cols = zip(*tiles)
    top, left = min(rows), min(cols)
    assert 0 <= top <= max(rows) < 40 and 0 <= left <= max(cols) < 80
    image = np.empty(((max(rows)-top+1)*512, (max(cols)-left+1)*512), 'uint8')
    for row in range(top, max(rows)+1):
        for col in range(left, max(cols)+1):
            path = folder / f'{row}-{col}.png'
            tile = cv.imread(str(path), cv.IMREAD_GRAYSCALE)
            if tile is None or tile.shape != (512, 512):
                raise ValueError(path)
            j, i = (row-top)*512, (col-left)*512
            image[j:j+512, i:i+512] = tile
    y, x, weight = peaks(image)
    u, v = (x + .5) * 4.5/512, (y + .5) * 4.5/512
    with rasterio.open(elevation) as source:
        assert source.shape == (10800,21600) and np.allclose(source.bounds, [-180,-90,180,90])
        window = Window(left*270-5, top*270-5, (max(cols)-left+1)*270+10, (max(rows)-top+1)*270+10)
        heights = source.read(1, window=window, masked=True, boundless=True)
    land = (heights >= 0).filled(True).astype('uint8')
    excluded = cv.dilate(land, np.ones((11,11), 'uint8'))
    keep = excluded[(v*60).astype(int)+5, (u*60).astype(int)+5] == 0
    lon, lat = left*4.5-180+u, 90-top*4.5-v
    return np.stack([lon.round(5), lat.round(5), weight.astype(float).round(3)], axis=1)[keep]


if __name__ == '__main__':
    test = np.zeros((64,64), 'uint8')
    test[30,30] = 254
    test[10,10] = 240
    y,x,w = peaks(test)
    assert y.tolist() == x.tolist() == [30] and 0 < w[0] <= 1
    samples = extract(Path(sys.argv[1]), sys.argv[2])
    print(json.dumps(samples.tolist(), separators=(',', ':'), allow_nan=False))
