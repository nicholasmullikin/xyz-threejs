# /// script
# dependencies = ["numpy>=2", "opencv-python-headless==5.1.0.95", "rasterio>=1.4,<2"]
# ///
"""Track peak pixels through five one-second samples on the two calibrated ISS passes."""
from pathlib import Path
import json
import runpy
import sys

import cv2 as cv
import numpy as np
import rasterio
from rasterio.windows import Window

flight = runpy.run_path(str(Path(__file__).with_name("pass.py")))
cv.setNumThreads(2)
R = 6378137
steps = (-2, -1, 1, 2)


def ground(pixels, pose):
    rays = flight["registered_rays"](pixels[:, 0] + .5, pixels[:, 1] + .5) @ pose[1:]
    p = pose[0]
    b = rays @ p
    disc = b*b - p@p + R*R
    points = p - (b + np.sqrt(np.maximum(0, disc)))[:, None] * rays
    return points, disc > 0


def screen(points, pose):
    rays = (points - pose[0]) @ pose[1:].T @ flight["ROTATION"]
    rho = np.hypot(rays[:, 0], rays[:, 1])
    t = np.arctan2(rho, rays[:, 2])
    r = t * flight["F"] * (1 + t*t*(flight["CUBIC"] + t*t*flight["QUINTIC"]))
    return flight["CENTER"] - .5 + rays[:, :2] * (r/rho)[:, None]


def land_integral(path):
    with rasterio.open(path) as source:
        assert source.shape == (10800, 21600) and np.allclose(source.bounds, [-180, -90, 180, 90])
        # 80–160° E, 0–60° N includes both passes and the surrounding sea.
        band = source.read(1, window=Window(260*60, 30*60, 80*60, 60*60), masked=True)
        assert not np.ma.getmaskarray(band).any()
    return cv.integral(np.asarray(band >= 0, dtype=np.uint8))


def classify(pixels, pose, integral, margin):
    # Near the limb a few pixels cover many kilometres. Leave mixed and uncertain boxes unclassified.
    corners = np.array([[-1,-1], [-1,1], [1,-1], [1,1]]) * margin
    pts, valid = ground((pixels[:, None] + corners).reshape(-1, 2), pose)
    x = (np.degrees(np.arctan2(pts[:, 1], pts[:, 0])) - 80) * 60
    y = (60 - np.degrees(np.arcsin(pts[:, 2] / R))) * 60
    coords = np.stack([x, y], axis=1).reshape(-1, 4, 2)
    x0, y0 = np.floor(coords.min(axis=1)).astype(int).T
    x1, y1 = np.ceil(coords.max(axis=1)).astype(int).T
    inside = valid.reshape(-1, 4).all(axis=1) & (x0 >= 0) & (y0 >= 0)
    inside &= (x1 < integral.shape[1]) & (y1 < integral.shape[0])
    x0, y0, x1, y1 = (a[inside] for a in (x0, y0, x1, y1))
    area = (x1 - x0) * (y1 - y0)
    dry = integral[y1, x1] - integral[y1, x0] - integral[y0, x1] + integral[y0, x0]
    labels = np.zeros(len(pixels), dtype=int)
    labels[inside] = np.where(dry == 0, 1, np.where(dry == area, 2, 0))
    return labels


def peak_image(frame):
    return flight["peak_mask"](cv.cvtColor(frame, cv.COLOR_BGR2GRAY).astype("f")).astype("uint8")


def images(folder, variant="registered"):
    video = cv.VideoCapture(str(folder / f"{variant}.mp4"))
    frames = []
    for i in range(120):
        for _ in range(8 if i == 0 else 15):
            if not video.grab():
                raise ValueError(f"Missing simulator frame near second {i}")
        ref = cv.imread(str(folder / f"ref{i:03}.png"))
        sim = cv.resize(video.retrieve()[1], (640, 360), interpolation=cv.INTER_AREA)
        assert ref.shape == sim.shape
        frames.append([peak_image(ref), peak_image(sim)])
    return np.array(frames)


def measure(frames, luzon, integral, margin=5):
    poses = np.array([flight["pose"](t + 7/15, luzon) for t in range(120)])
    cross = cv.getStructuringElement(cv.MORPH_CROSS, (3, 3))
    near = np.array([[cv.dilate(a, cross) for a in pair] for pair in frames])
    for t in range(2, 118):
        row = []
        for src in range(2):
            y, x = np.nonzero(frames[t, src, 86:315, 60:475])
            pixels = np.stack([x + 60, y + 86], axis=1)
            if not len(pixels):
                row.append([0] * 9)
                continue
            points, valid = ground(pixels, poses[t])
            assert np.allclose(screen(points[valid], poses[t]), pixels[valid])
            votes = np.zeros((3, len(pixels)), dtype=int)
            for dt in steps:
                projected = screen(points, poses[t + dt])
                positions = np.stack([projected, pixels, 2*pixels - projected])
                u, v = np.rint(positions).astype(int).T
                valid &= ((u > 0) & (u < 639) & (v > 0) & (v < 359)).all(axis=1)
                votes += near[t + dt, src, v.clip(0, 359), u.clip(0, 639)].T
            stable = valid & (votes[0] >= 3)
            labels = classify(pixels[stable], poses[t], integral, margin)
            row.append([int(valid.sum()), int(stable.sum()), int((valid & (votes[1] >= 3)).sum()),
                        int((valid & (votes[2] >= 3)).sum()), *np.bincount(labels, minlength=3).tolist(),
                        int((valid & (votes[0] == 4)).sum()), int(((votes[0, stable] == 4) & (labels == 1)).sum())])
        yield row


def compare_offshore(folder, luzon, land):
    def density(mask):
        crop = mask[86:314, 60:474].astype("f")
        return cv.GaussianBlur(crop, (0, 0), 9)[::6, ::6]

    result = {}
    for name in ("paired", "offshore"):
        frames = images(folder, name)
        rows = np.array(list(measure(frames, luzon, land)))
        errors = [float(np.abs(density(a) - density(b)).mean()) * 1000 for a,b in frames]
        assert rows.shape == (116, 2, 9) and len(errors) == 120
        result[name] = dict(errors=errors, averages=rows.mean(axis=0).tolist())
        print(name, np.mean(errors), rows.mean(axis=0).round(2))
    assert result["paired"]["averages"][0] == result["offshore"]["averages"][0]
    (folder / "offshore-stats.json").write_text(json.dumps(result, allow_nan=False))


if __name__ == "__main__":
    scene, folder, elevation = sys.argv[1:]
    if scene not in ("china", "luzon"):
        raise SystemExit("Expected china or luzon, capture directory and ETOPO 60s GeoTIFF")
    land = land_integral(elevation)
    if (Path(folder) / "offshore.mp4").is_file():
        compare_offshore(Path(folder), scene == "luzon", land)
    rows = list(measure(images(Path(folder)), scene == "luzon", land))
    counts = np.asarray(rows)
    assert counts.shape == (116, 2, 9)
    assert np.array_equal(counts[:, :, 1], counts[:, :, 4:7].sum(axis=2))
    assert (counts[:, :, 8] <= counts[:, :, 5]).all()
    print(scene, np.mean(rows, axis=0).round(2))
    (Path(folder) / "persistence.json").write_text(json.dumps(rows, separators=(",", ":")))
