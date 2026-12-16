# /// script
# dependencies = ["numpy>=2", "opencv-python-headless==5.1.0.95"]
# ///
"""Track light intensity at fixed surface points through four two-second ISS clips."""
import json
from pathlib import Path
import runpy
import sys

import cv2 as cv
import numpy as np

cv.setNumThreads(2)
flight = runpy.run_path(str(Path(__file__).with_name("pass.py")))
pose = flight["pose"]
clips = [(12, False), (65, False), (105, False), (76, True)]


def measure(folder, start, poses, mask_folder):
    origin, right, down, forward = poses[0]
    y, x = np.mgrid[240:935:2, 300:1540:2]
    ray = forward + right * ((x - 959.5) / 540)[..., None] + down * ((y - 539.5) / 540)[..., None]
    a = np.sum(ray * ray, axis=2)
    b = ray @ origin
    disc = b * b - a * (origin @ origin - 6378137**2)
    ground = origin + ray * ((-b - np.sqrt(np.maximum(0, disc))) / a)[..., None]
    mask = disc > 0
    intensities = []
    for index, (p, r, d, f) in enumerate(poses):
        image = cv.imread(str(folder / f"{start + index}.png"), cv.IMREAD_GRAYSCALE)
        assert image is not None and image.shape == (1080, 1920)
        local = ground - p
        scale = 540 / (local @ f)
        u, v = (local @ r) * scale + 959.5, (local @ d) * scale + 539.5
        if index == 0:
            assert np.max(np.abs(u - x)) < 1e-6 and np.max(np.abs(v - y)) < 1e-6
        mask &= (u > 5) & (u < 1914) & (v > 5) & (v < 1074)
        intensities.append(cv.remap(image, u.astype("f"), v.astype("f"), cv.INTER_CUBIC))
    points = np.stack(intensities).astype("f")
    selection = mask_folder / f"tracked-{start}.npy"
    if mask_folder == folder:
        np.save(selection, points.mean(0) > 25)
    mask &= np.load(selection)
    assert mask.sum() > 100
    delta = np.diff(points[:, mask], axis=0)
    return [int(mask.sum()), float(np.mean(abs(delta))), float(np.percentile(abs(delta), 99)),
            float(np.mean(abs(np.diff(delta, axis=0))))]


if __name__ == "__main__":
    operation, directory, *reference = sys.argv[1:]
    folder = Path(directory)
    poses = [pose(t + i / 15, luzon) for t, luzon in clips for i in range(30)]
    if operation == "peaks":
        # Reuse stills from the 24-sample horizon test.
        counts = []
        for i in range(24):
            frame = cv.imread(str(folder / f"{i}.png"))
            assert frame is not None and frame.shape == (360, 640, 3)
            counts.append(flight["peak_pixels"](cv.cvtColor(frame, cv.COLOR_BGR2GRAY).astype("f")))
        print("Median peak pixels", np.median(counts))
    elif operation == "poses":
        folder.mkdir(parents=True, exist_ok=True)
        (folder / "poses.json").write_text(json.dumps(poses))
    elif operation == "measure":
        assert np.allclose(json.loads((folder / "poses.json").read_text()), poses, rtol=0, atol=1e-6)
        mask_folder = Path(reference[0]) if reference else folder
        print(json.dumps([measure(folder, i, np.array(poses[i:i+30]), mask_folder) for i in range(0, len(poses), 30)]))
    else:
        raise SystemExit("Expected peaks, poses or measure")
