# /// script
# dependencies = ["numpy>=2", "opencv-python-headless==5.1.0.95", "rasterio>=1.4,<2"]
# ///
"""Compare isolated offshore light width and short-term stability on the ISS recordings."""
import json
from pathlib import Path
import runpy
import sys

import cv2 as cv
import numpy as np

tracking = runpy.run_path(str(Path(__file__).with_name("persistence.py")))
flight = tracking["flight"]


def samples(path):
    if path.suffix == ".raw":
        if path.stat().st_size != 1800 * 360 * 640:
            raise ValueError("Expected 120 seconds of 640 × 360 gray8 at 15 fps")
        frames = np.memmap(path, mode="r", dtype=np.uint8, shape=(1800, 360, 640))
        for t in range(120):
            yield frames[t*15+5:t*15+10]
        return
    video = cv.VideoCapture(str(path))
    try:
        for t in range(120):
            for _ in range(5 if t == 0 else 10):
                if not video.grab():
                    raise ValueError(f"Missing frames near {t}s in {path}")
            chunk = []
            for _ in range(5):
                ok, frame = video.read()
                if not ok:
                    raise ValueError(f"Missing frames near {t}s in {path}")
                small = cv.resize(frame, (640, 360), interpolation=cv.INTER_AREA)
                chunk.append(cv.cvtColor(small, cv.COLOR_BGR2GRAY))
            yield chunk
    finally:
        video.release()


def measure_patch(image, pixels):
    y, x = np.indices((9, 9)) - 4
    u, v = np.rint(pixels).astype(int).T
    patch = image[v[:, None, None] + y, u[:, None, None] + x].astype(float)
    patch -= np.median(patch[:, np.hypot(x, y) >= 3.5], axis=1)[:, None, None]
    core = patch[:, 3:6, 3:6]
    peak = core.max(axis=(1, 2))
    return np.stack([peak, (core.sum(axis=(1, 2)) - peak)/8, patch[:, 2:7, 2:7].sum(axis=(1, 2))], axis=1)


def evaluate(path, luzon, land):
    tracks = []
    for t, images in enumerate(samples(path)):
        poses = np.array([flight["pose"](t + i/15, luzon) for i in range(5, 10)])
        peaks = flight["peak_mask"](images[2].astype("f")).astype("uint8")
        alone = cv.boxFilter(peaks, cv.CV_16U, (9, 9), normalize=False) == 1
        y, x = np.nonzero((peaks * alone)[86:315, 60:475])
        pixels = np.stack([x + 60, y + 86], axis=1)
        pixels = pixels[tracking["classify"](pixels, poses[2], land, 5) == 1]
        if not len(pixels):
            continue
        xyz, valid = tracking["ground"](pixels, poses[2])
        assert valid.all()
        tracks.append(np.stack([measure_patch(im, tracking["screen"](xyz, pose))
                                for im, pose in zip(images, poses)], axis=1))
    values = np.vstack(tracks)
    values = values[values[:, 2, 0] > 0]
    center, ring, total = values[:, 2].T
    change = np.abs(np.diff(values[:, :, 0], axis=1)) / center[:, None]
    return dict(count=len(center), peak=np.median(center), neighbors=np.median(ring/center),
                sum25=np.median(total), step=np.median(change),
                half=np.mean(values[:, :, 0].min(axis=1) < center/2))


if __name__ == "__main__":
    test = np.full((9, 9), 10, dtype="uint8")
    test[3:6, 3:6] = 12
    test[4, 4] = 30
    assert measure_patch(test, np.array([[4., 4.]])).tolist() == [[20, 2, 36]]
    scene, elevation, *paths = sys.argv[1:]
    if scene not in ("china", "luzon") or not paths:
        raise SystemExit("Expected china or luzon, ETOPO 60s and one or more clips")
    land = tracking["land_integral"](elevation)
    for path in paths:
        print(json.dumps(evaluate(Path(path), scene == "luzon", land), allow_nan=False), flush=True)
