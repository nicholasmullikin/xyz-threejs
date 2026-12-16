# /// script
# dependencies = ["numpy>=2", "opencv-python-headless==5.1.0.95"]
# ///
"""Reproduce the fitted Pearl River Delta and Philippine night passes."""
import json
from pathlib import Path
import sys

import cv2 as cv
import numpy as np

cv.setNumThreads(3)
RAD = np.pi / 180
FPS = 15
SECONDS = 120
# Seven-frame visual fit in a 640 × 360 frame. The time scale absorbs film retiming.
PHASE, NODE, YAW, TILT, ROLL = np.array([
    150.96118198, -53.00304811, -37.39321296, 45.23020048, .47689882
]) * RAD
FOCAL, K, ALTITUDE, RATE = 265.02529313, .21358012, 392418.991, 1.19026056


def pose(seconds, luzon=False):
    # Both fits use 4260 s as the orbital epoch. Only phase, node and rate vary.
    phase, node, rate = (151.023019 * RAD, -53.1411922 * RAD, 1.20035397) if luzon else (PHASE, NODE, RATE)
    dt = (seconds + (100 if luzon else -70)) * rate
    a = phase + dt * 2 * np.pi / 5550
    b = node - dt * 2 * np.pi / 86164
    i = 51.64 * RAD
    east = np.array([np.cos(b), np.sin(b), 0])
    cross = np.array([-np.sin(b) * np.cos(i), np.cos(b) * np.cos(i), np.sin(i)])
    up = east * np.cos(a) + cross * np.sin(a)
    travel = cross * np.cos(a) - east * np.sin(a)
    forward = travel * np.cos(YAW) + np.cross(travel, up) * np.sin(YAW)
    right = np.cross(forward, up)
    down = -up * np.sin(TILT) - forward * np.cos(TILT)
    view = forward * np.sin(TILT) - up * np.cos(TILT)
    axes = np.array([right * np.cos(ROLL) + down * np.sin(ROLL),
                     down * np.cos(ROLL) - right * np.sin(ROLL), view])
    assert np.allclose(axes @ axes.T, np.eye(3)) and np.linalg.det(axes) > 0
    return [(up * (6378137 + ALTITUDE)).tolist(), *axes.tolist()]


def lens():
    # Invert the fitted lens radius f θ (1 + k θ²).
    y, x = np.mgrid[0:720, 0:1280]
    x = (x + .5) / 2 - 320
    y = (y + .5) / 2 - 180
    radius = np.hypot(x, y) / FOCAL
    angle = radius
    for _ in range(20):
        angle = radius / (1 + K * angle * angle)
    assert np.max(np.abs(angle * (1 + K * angle**2) - radius)) < 1e-5
    return x, y, radius, angle


def horizon(folder):
    # Fixed camera attitude gives the same tangent height in both passes.
    x, y, radius, angle = lens()
    position, right, down, forward = np.array(pose(0))
    scale = np.sin(angle) / (FOCAL * radius)
    along = np.dot(position, forward) * np.cos(angle) + scale * (
        np.dot(position, right) * x + np.dot(position, down) * y)
    height = cv.resize(np.sqrt(position @ position - along**2) / 1000 - 6378.137,
                       (640, 360), interpolation=cv.INTER_AREA)[:140, 100:540]
    masks = [(height >= h) & (height < h + 10) for h in range(0, 120, 10)]
    for name in ("ref", "noband", "band"):
        images = []
        for i in range(0, 120, 5):
            path = folder / f"ref{i:03}.png" if name == "ref" else folder / name / f"{i//5}.png"
            frame = cv.imread(str(path))
            assert frame.shape == (360, 640, 3)
            images.append(frame[:140, 100:540, ::-1])
        image = np.median(images, axis=0)
        profile = np.array([np.median(image[m], axis=0) for m in masks])
        profile -= profile[-2:].mean(axis=0)
        assert np.isfinite(profile).all()
        if name == "ref":
            reference = profile
        else:
            print(name, np.mean(abs(profile - reference)))


# Shared lens calibration from alternating 10-second blocks over China.
CENTER = np.array([320 - 2.002603, 180 - 12.372085])
F, CUBIC, QUINTIC = FOCAL + 4.442065, K - 20.659630 / FOCAL, 13.714175 / FOCAL
ROTATION, _ = cv.Rodrigues(np.array([13.640945, -1.329954, 1.270012]) / FOCAL)


def registered_rays(u, v):
    x, y = u - CENTER[0], v - CENTER[1]
    f, k, h = F, CUBIC, QUINTIC
    radius = np.hypot(x, y)
    angle = radius / f
    for _ in range(6):
        a2 = angle**2
        angle -= (angle * (1 + a2 * (k + h*a2)) - radius/f) / (1 + a2 * (3*k + 5*h*a2))
    assert np.all(abs(angle * (1 + k*angle**2 + h*angle**4) - radius/f) < 1e-8)
    scale = np.sin(angle) / radius
    return np.stack([x*scale, y*scale, np.cos(angle)], axis=-1) @ ROTATION.T


def registered_coordinates():
    y, x = np.mgrid[0:720, 0:1280]
    rays = registered_rays((x + .5) / 2, (y + .5) / 2)
    assert rays[:, :, 2].min() > 0
    return 540 * rays[:, :, 0] / rays[:, :, 2], 540 * rays[:, :, 1] / rays[:, :, 2]


def warp(folder, sample=False, registered=False):
    if registered:
        dx, dy = registered_coordinates()
    else:
        x, y, radius, angle = lens()
        factor = 540 * np.tan(angle) / (FOCAL * radius)
        dx, dy = x * factor, y * factor
    assert np.max(abs(dx)) < 959 and np.max(abs(dy)) < 539
    maps = cv.convertMaps((959.5 + dx).astype('f'), (539.5 + dy).astype('f'), cv.CV_16SC2)
    for i in range(SECONDS // 5 if sample else FPS * SECONDS):
        frame = cv.imread(str(folder / f"{i}.jpg"))
        assert frame.shape == (1080, 1920, 3)
        warped = cv.remap(frame, *maps, cv.INTER_LINEAR)
        if sample:
            small = cv.resize(warped, (640, 360), interpolation=cv.INTER_AREA)
            if not cv.imwrite(str(folder / f"{i}.png"), small):
                raise OSError("Could not write horizon sample")
        else:
            sys.stdout.buffer.write(warped.tobytes())


def crossing(folder):
    # Luzon crosses the native light-page boundary about 76 seconds into the pass.
    clip = cv.VideoCapture(str(folder / "combined.mp4"))
    assert clip.get(cv.CAP_PROP_FPS) == FPS
    clip.set(cv.CAP_PROP_POS_FRAMES, 72 * FPS)
    detail = []
    for _ in range(9 * FPS):
        ok, frame = clip.read()
        assert ok and frame.shape == (720, 1280, 3)
        small = cv.resize(frame, (640, 360), interpolation=cv.INTER_AREA)
        city = cv.cvtColor(small[96:330, 45:340], cv.COLOR_BGR2GRAY)
        detail.append(cv.Laplacian(city, cv.CV_32F).var())
    print("Luzon detail minimum and median", min(detail), np.median(detail))
    assert min(detail) > .75 * np.median(detail), "City detail dropped during the light page change"


def zoom(folder):
    rows = json.loads((folder / "rows.json").read_text())
    assert len(rows) == 145
    levels = []
    for i, row in enumerate(rows):
        image = cv.imread(str(folder / f"{i}.png"), cv.IMREAD_GRAYSCALE)
        h, w = image.shape
        # Approximate a fixed ground patch with fractional edge pixels.
        radius = h * .45 * 90 / row["h"]
        def weights(size):
            return np.clip(radius + .5 - abs(np.arange(size) + .5 - size / 2), 0, 1)
        levels.append(weights(h) @ (image @ weights(w)) / (4 * radius**2))
    assert np.isfinite(levels).all() and max(levels) > 10
    steps = abs(np.diff(levels))
    print("Peak step", steps.max(), "at frame", steps.argmax())


def peak_mask(crop):
    maxima = crop == cv.dilate(crop, np.ones((3, 3), "uint8"))
    prominent = crop - cv.GaussianBlur(crop, (0, 0), 1.5) > 16
    return maxima & prominent


def peak_pixels(gray):
    return int(np.count_nonzero(peak_mask(gray[86:315, 60:475])))


def measure(folder):
    def feature(a):
        return cv.GaussianBlur(np.clip(a - 10, 0, 160), (0, 0), 3)[86:315, 60:475]

    names = ["earth", "enhanced"]
    for variant in ("combined", "regional", "filtered", "registered", "paired", "offshore"):
        if not (folder / f"{variant}.mp4").is_file():
            break
        names.append(variant)
    videos = [cv.VideoCapture(str(folder / f"{name}.mp4")) for name in names]
    rows = []
    for i in range(SECONDS):
        frames = [cv.imread(str(folder / f"ref{i:03}.png"))]
        for video in videos:
            for _ in range(8 if i == 0 else FPS):
                assert video.grab()
            ok, frame = video.retrieve()
            assert ok
            frames.append(cv.resize(frame, (640, 360), interpolation=cv.INTER_AREA))
        images = [cv.cvtColor(f, cv.COLOR_BGR2GRAY).astype('f') for f in frames]
        bright = [(a > 75).astype('f') for a in images]
        # Each cell stores the count of bright pixels, discarding the source images.
        cells = [np.rint(cv.resize(a, (80, 45), interpolation=cv.INTER_AREA) * 64).astype(int)
                 for a in bright]
        rows.append(dict(area=[float(a[86:315, 60:475].mean()) for a in bright],
                         peaks=[peak_pixels(image) for image in images],
                         correlation=np.corrcoef([feature(a).ravel() for a in images])[0, 1:].tolist(),
                         cells=[[j, *c] for j, c in enumerate(np.stack(cells, axis=-1).reshape(-1, len(images)).tolist()) if any(c)]))
    (folder / "metrics.json").write_text(json.dumps(rows, allow_nan=False, separators=(',', ':')))
    for key in ("area", "correlation"):
        print(key, np.median([r[key] for r in rows], axis=0))


if __name__ == "__main__":
    operation, directory = sys.argv[1:]
    folder = Path(directory)
    if operation in ("poses", "poses-luzon", "sample", "sample-luzon"):
        folder.mkdir(exist_ok=True, parents=True)
        indices = range(SECONDS * FPS)
        if operation.startswith("sample"):
            indices = indices[FPS // 2::5 * FPS]
        poses = [pose(i / FPS, operation.endswith("-luzon")) for i in indices]
        (folder / "poses.json").write_text(json.dumps(poses))
    elif operation == "horizon":
        horizon(folder)
    elif operation in ("warp", "stills", "registered"):
        warp(folder, operation == "stills", operation == "registered")
    elif operation == "crossing":
        crossing(folder)
    elif operation == "zoom":
        zoom(folder)
    elif operation == "measure":
        measure(folder)
    else:
        raise SystemExit("Expected poses, poses-luzon, sample, sample-luzon, warp, registered, stills, horizon, crossing, zoom or measure")
