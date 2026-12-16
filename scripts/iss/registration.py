# /// script
# dependencies = ["numpy>=2", "opencv-python-headless==5.1.0.95"]
# ///
"""Measure residual ground displacement at matched lights on held-out seconds."""
from pathlib import Path
import sys

import cv2 as cv
import numpy as np

cv.setNumThreads(2)


def lights(frame):
    gray = cv.cvtColor(frame, cv.COLOR_BGR2GRAY).astype("f")
    image = np.clip(gray - 10, 0, 160)
    return cv.GaussianBlur(image, (0, 0), 1.1) - cv.GaussianBlur(image, (0, 0), 6)


def offset(a, b, x, y):
    radius, search = 28, 9
    template = a[y-radius:y+radius, x-radius:x+radius]
    if template.std() < 4:
        return
    limit = radius + search
    scores = cv.matchTemplate(b[y-limit:y+limit, x-limit:x+limit], template, cv.TM_CCOEFF_NORMED)
    _, score, _, (u, v) = cv.minMaxLoc(scores)
    if score < .5 or min(u, v) == 0 or max(u, v) == 2 * search:
        return

    def peak(left, center, right):
        return .5 * (left - right) / (left + right - 2 * center) if left + right < 2 * center else 0

    return np.array([u - search + peak(*scores[v, u-1:u+2]),
                     v - search + peak(*scores[v-1:v+2, u])])


def distance(a, b, x, y):
    forward = offset(a, b, x, y)
    reverse = offset(b, a, x, y)
    if forward is not None and reverse is not None and np.linalg.norm(forward + reverse) < 1:
        return np.linalg.norm(forward)


def compare(folder, china):
    videos = [cv.VideoCapture(str(folder / name)) for name in ("filtered.mp4", "registered.mp4")]
    errors = []
    for i in range(120):
        for video in videos:
            for _ in range(8 if i == 0 else 15):
                if not video.grab():
                    raise ValueError(f"Missing simulator frame near second {i}")
        if china and i % 20 < 10:
            continue
        ref = lights(cv.imread(str(folder / f"ref{i:03}.png")))
        views = [lights(cv.resize(v.retrieve()[1], (640, 360), interpolation=cv.INTER_AREA)) for v in videos]
        for y in range(112, 312, 48):
            for x in range(82, 566, 48):
                pair = [distance(image, ref, x, y) for image in views]
                if None not in pair:
                    errors.append(pair)
    if not errors:
        raise ValueError("No matched patches")
    print(len(errors), "pairs, median and 90th percentile in pixels")
    print(np.percentile(errors, [50, 90], axis=0))


if __name__ == "__main__":
    scene, directory = sys.argv[1:]
    if scene not in ("china", "luzon"):
        raise SystemExit("Expected china or luzon followed by the capture directory")
    # A known shift tests direction and subpixel fitting. Empty sky must fail.
    a = np.random.default_rng(13).uniform(0, 100, (96, 96)).astype("f")
    assert np.allclose(offset(a, np.roll(a, (2, -3), (0, 1)), 48, 48), [-3, 2], atol=.1)
    assert offset(a * 0, a, 48, 48) is None
    compare(Path(directory), scene == "china")
