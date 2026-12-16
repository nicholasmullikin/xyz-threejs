# /// script
# requires-python = ">=3.10"
# dependencies = ["opencv-python-headless==5.1.0.95", "numpy>=2"]
# ///
"""Align recordings to first mouse-down. Keep original credits visible in the film."""

import json
import subprocess
import sys
from bisect import bisect_right
from pathlib import Path

import cv2 as cv
import numpy as np

cv.setNumThreads(2)
root = Path(sys.argv[1])
align = sys.argv[2:] == ["--by-input"]
assert align or len(sys.argv) == 2, "Expected a scene directory and optional --by-input"
suffix = "-by-input" if align else ""
names = ("google", "earth")
logs = [json.loads((root / name / "capture.json").read_text()) for name in names]
assert (
    logs[0]["scene"] == logs[1]["scene"] and logs[0]["viewport"] == logs[1]["viewport"]
)
assert [x[1:] for x in logs[0]["input"]] == [x[1:] for x in logs[1]["input"]], (
    "Input mismatch"
)


def frame(k, ms):
    log = logs[k]
    i = bisect_right(log["video"], log["t0"] + ms) - 1
    assert i >= 0
    image = cv.imread(str(root / names[k] / f"{i}.jpg"))
    assert image.shape == (900, 1440, 3)
    return image, log["video"][i]


def region(image):
    # Exclude both navigation bars, the timing strip, layer controls and credits.
    return image[112:762, 135:1305]


def rgb_by_luma_quartile(crop, gray):
    # Compare shadows and highlights even when landmarks cannot be registered.
    order = gray.ravel().argsort(kind="stable")
    rgb = crop.reshape(-1, 3)[order, ::-1]
    groups = np.array_split(rgb, 4)
    means = np.array([group.mean(axis=0) for group in groups])
    average = np.average(means, axis=0, weights=list(map(len, groups)))
    assert np.allclose(average, cv.mean(crop)[:3][::-1])
    return means.round(1).tolist()


def landmarks(a, b):
    sift = cv.SIFT_create(nfeatures=2400)
    (ka, da), (kb, db) = [sift.detectAndCompute(img, None) for img in (a, b)]
    if da is None or db is None or len(db) < 2:
        return None
    pairs = [
        m
        for m, n in cv.BFMatcher().knnMatch(da, db, k=2)
        if m.distance < 0.75 * n.distance
    ]
    if len(pairs) < 10:
        return None
    src = np.float32([ka[m.queryIdx].pt for m in pairs])
    dst = np.float32([kb[m.trainIdx].pt for m in pairs])
    transform, mask = cv.findHomography(src, dst, cv.RANSAC, 4)
    if mask is None or mask.sum() < 10:
        return None
    # Report displacements before warping. Small local inlier groups can be misleading.
    keep = mask.ravel() == 1
    delta = np.linalg.norm(src[keep] - dst[keep], axis=1)
    # Compare the same Google pixels before and after alignment. Avoid
    # extrapolating a local fit to distant mountains or buildings.
    hull = cv.convexHull(src[keep])
    valid = np.zeros(a.shape[:2], np.uint8)
    cv.fillConvexPoly(valid, np.int32(hull), 255)
    size = (a.shape[1], a.shape[0])
    flags = cv.WARP_INVERSE_MAP | cv.INTER_LINEAR
    overlap = cv.warpPerspective(np.full_like(valid, 255), transform, size, flags=flags)
    valid[overlap < 255] = 0
    if not cv.countNonZero(valid):
        return None
    aligned = cv.warpPerspective(b, transform, size, flags=flags)
    return {
        "matches": int(keep.sum()),
        "median_px": round(float(np.median(delta)), 1),
        "coverage": round(cv.countNonZero(valid) / valid.size, 3),
        "local_rgb_mae": [
            round(sum(cv.mean(cv.absdiff(a, image), mask=valid)[:3]) / 3, 2)
            for image in (b, aligned)
        ],
    }


def displacement(start, end, center, *, zoom=False):
    if len(start) < 10:
        return None
    m, inliers = cv.estimateAffinePartial2D(start, end, ransacReprojThreshold=3)
    if m is None or inliers.sum() < 10:
        return None
    delta = m @ np.r_[center, 1.] - center
    result = [*np.round(delta, 2).tolist(), int(inliers.sum())]
    if zoom:
        result.append(round(float(np.linalg.norm(m[:, 0])), 4))
    return result


square = np.float32([(x, y) for x in range(4) for y in range(4)])
assert displacement(square, square * 1.5 + 3, [0, 0], zoom=True) == [3, 3, 16, 1.5]
assert displacement(square[:4], square[:4], [0, 0], zoom=True) is None


# Sample inside the crop with room for the standard 240 × 96 drag and glide.
patches = [(x, y) for y in range(210, 571, 120) for x in range(240, 961, 120)]


def pan_grid(start, end):
    grid = []
    for center in patches:
        near = np.linalg.norm(start[:, 0] - center, axis=1) < 78
        grid.append(displacement(start[near], end[near], center))
    return grid


def travel_quartiles(start, end):
    # Nearby roofs and streets can move at different speeds in the same frame.
    distances = np.linalg.norm((end - start)[:, 0], axis=1)
    return np.percentile(distances, [25, 50, 75]).round(2).tolist()


line = np.zeros((5, 1, 2))
assert travel_quartiles(line, np.arange(5)[:, None, None] * [[[3, 4]]]) == [5, 10, 15]


def track(k, down, up, *, zoom=False):
    """Track features near the pointer and, for pans, across the viewport."""
    log = logs[k]
    center = np.float32(down[2:4])
    a, t = frame(k, down[0] - log["t0"])
    prev = cv.cvtColor(a, cv.COLOR_BGR2GRAY)
    mask = np.zeros_like(prev)
    cv.circle(mask, tuple(center.astype(int)), 110, 255, -1)
    local = cv.goodFeaturesToTrack(prev, 180, 0.01, 8, mask=mask)
    wide = None
    if not zoom:
        mask.fill(0)
        mask[137:590, 150:990] = 255
        wide = cv.goodFeaturesToTrack(prev, 3500, 0.005, 6, mask=mask)
    empty = np.empty((0, 1, 2), np.float32)
    if local is None:
        local = empty
    start = points = np.concatenate((local, empty if wide is None else wide))
    count = len(local)
    last = t
    rows = []
    travel = []
    for index, stamp in enumerate(log["video"]):
        if stamp <= t or stamp > up[0] + 1080:
            continue
        if len(points) < 10:
            break
        current = cv.imread(str(root / names[k] / f"{index}.jpg"), cv.IMREAD_GRAYSCALE)
        new, good, _ = cv.calcOpticalFlowPyrLK(prev, current, points, None)
        back, ok, _ = cv.calcOpticalFlowPyrLK(current, prev, new, None)
        # Discard occlusions and tracks that drift when followed back.
        error = np.linalg.norm(back - points, axis=2).ravel()
        keep = (good & ok).ravel().astype(bool) & (error < 1)
        count = int(keep[:count].sum())
        start, points, prev = start[keep], new[keep], current
        last = stamp
        if not zoom and count >= 10:
            travel.append([
                round(stamp - down[0], 1),
                *travel_quartiles(start[:count], points[:count]),
                count,
            ])
        delta = displacement(start[:count], points[:count], center, zoom=zoom)
        if delta:
            rows.append([round(stamp - down[0], 1), *delta])
    if zoom:
        return {"second_tick_ms": round(up[0] - down[0], 1), "track": rows}
    # Do not compare a mid-drag frame with a settled endpoint.
    grid = pan_grid(start[count:], points[count:]) if last >= up[0] + 980 else []
    return {"release_ms": round(up[0] - down[0], 1), "track": rows, "travel": travel, "grid": grid}


def compare_grids(a, b):
    errors = [
        round(float(np.linalg.norm(np.subtract(g[:2], e[:2]))), 2) if g and e else None
        for g, e in zip(a, b)
    ]
    valid = [x for x in errors if x is not None]
    return {
        "centers": patches,
        "error_px": errors,
        "valid": len(valid),
        "median_px": round(float(np.median(valid)), 2) if valid else None,
    }


# Direction matters even when both drags have the same length.
assert compare_grids([[3, 4, 12], None], [[3, -4, 14], None])["median_px"] == 8
assert compare_grids([], [])["median_px"] is None


def capture_gap(video, start, end):
    # Include stalls that cross a gesture boundary, clipped to the gesture.
    stamps = video[(video > start) & (video < end)]
    return round(float(np.diff(np.r_[start, stamps, end]).max()), 1)


assert capture_gap(np.array([0, 20, 110]), 10, 100) == 80
assert capture_gap(np.array([]), 10, 100) == 90


def metrics(log):
    raf = np.array(log["frames"]) - log["t0"]
    intervals = np.diff(raf[(raf >= 0) & (raf < 11000)])
    video = np.array(log["video"]) - log["t0"]
    gestures = [t - log["t0"] for t, kind, *_ in log["input"] if kind != "mousemove"]
    down, up, pan, release, zoom, zoom2, back, back2 = gestures
    # Include 400 ms of easing after the last wheel event in each pair.
    gaps = {
        "tilt": capture_gap(video, down, up),
        "pan": capture_gap(video, pan, release),
        "zoom": capture_gap(video, zoom, zoom2 + 400),
        "return": capture_gap(video, back, back2 + 400),
    }
    return {
        "tilt_capture_gap_ms": gaps["tilt"],
        "max_capture_gap_ms": gaps,
        "raf_p95_ms": round(float(np.percentile(intervals, 95)), 1),
        "raf_over_33ms": int((intervals > 33.5).sum()),
        "resources_completed": log["poses"][-1][2] - log["poses"][0][2],
    }


def label(img, x, y, message):
    cv.putText(
        img,
        message,
        (x, y),
        cv.FONT_HERSHEY_SIMPLEX,
        0.62,
        (236, 232, 220),
        1,
        cv.LINE_AA,
    )


times = np.arange(-600, 10800, 1000 / 30)
previous = None
samples = []
report = {name: metrics(log) for name, log in zip(names, logs)}
report["pan"] = {}
report["wheel"] = {}
for k, name in enumerate(names):
    inputs = logs[k]["input"]
    down, up = [e for e in inputs if e[1] in ("mousedown", "mouseup") and not e[4]]
    report["pan"][name] = track(k, down, up)
    first, second, back, last = [e for e in inputs if e[1] == "wheel"]
    report["wheel"][name] = {
        "in": track(k, first, second, zoom=True),
        "out": track(k, back, last, zoom=True),
    }
report["pan_grid"] = compare_grids(*(report["pan"][k]["grid"] for k in names))
report["stops"] = {}
events = np.array([[e[0] - log["t0"] for e in log["input"]] for log in logs])
report["max_input_skew_ms"] = round(float(np.abs(events[0] - events[1]).max()), 1)
# Preserve real timing by default. For spatial comparisons, retime only Earth's
# playback to follow the input actually delivered to Google Maps.
earth_times = times
if align:
    earth_times = np.interp(times, *[np.r_[times[0], e, times[-1]] for e in events])
stops = {0: "overhead", 2400: "tilt", 5200: "pan", 7200: "zoom", 10400: "return"}
canvas = np.full((960, 1920, 3), (28, 20, 15), np.uint8)
command = [
    "ffmpeg",
    "-v",
    "error",
    "-y",
    "-f",
    "rawvideo",
    "-pix_fmt",
    "bgr24",
    "-s",
    "1920x960",
    "-r",
    "30",
    "-i",
    "-",
    "-c:v",
    "libx264",
    "-crf",
    "17",
    "-preset",
    "veryfast",
    "-pix_fmt",
    "yuv420p",
    "-movflags",
    "+faststart",
    str(root / f"compare{suffix}.mp4"),
]
with subprocess.Popen(command, stdin=subprocess.PIPE) as writer:
    for ms, earth_ms in zip(times, earth_times):
        images, captured = zip(frame(0, ms), frame(1, earth_ms))
        crops = [region(img) for img in images]
        gray = [cv.cvtColor(c, cv.COLOR_BGR2GRAY) for c in crops]
        diff = cv.absdiff(*crops)
        err = sum(cv.mean(diff)[:3]) / 3
        motion = [cv.absdiff(g, p) for g, p in zip(gray, previous or gray)]
        changes = [cv.mean(m)[0] for m in motion]
        samples.append([round(ms), round(err, 2), *(round(n, 3) for n in changes)])
        previous = gray
        if round(ms) in stops:
            report["stops"][stops[round(ms)]] = {
                "rgb_mae": round(err, 2),
                "luma": [round(cv.mean(g)[0], 1) for g in gray],
                # Check each channel before grayscale conversion hides partial clipping.
                "percent_at_255_rgb": {
                    name: (100 * np.mean(crop[:, :, ::-1] == 255, axis=(0, 1))).round(3).tolist()
                    for name, crop in zip(names, crops)
                },
                "rgb_by_luma_quartile": {
                    name: rgb_by_luma_quartile(crop, g)
                    for name, crop, g in zip(names, crops, gray)
                },
                "edge": [
                    round(cv.mean(cv.convertScaleAbs(cv.Laplacian(g, cv.CV_16S)))[0], 2)
                    for g in gray
                ],
                "landmarks": landmarks(*crops),
            }
            # Use the recorded frame time even when the gesture clock is retimed.
            pose = next(
                (r for r in reversed(logs[1]["poses"]) if r[0] <= captured[1]), None
            )
            if pose and len(pose) > 3:
                report["stops"][stops[round(ms)]]["earth"] = {
                    "age_ms": round(captured[1] - pose[0], 1), **pose[3]
                }
        canvas[:] = (28, 20, 15)
        for k, title in enumerate(["Google Maps", "Earth"]):
            label(
                canvas,
                20 + 960 * k,
                30,
                f"{title}    {logs[k]['scene']}    {(earth_ms if k else ms) / 1000:+.2f} s"
                + ("    aligned by input" if align else "    elapsed time"),
            )
            canvas[44:644, k * 960 : (k + 1) * 960] = cv.resize(
                images[k], (960, 600), interpolation=cv.INTER_AREA
            )
        maps = [*motion, cv.cvtColor(diff, cv.COLOR_BGR2GRAY)]
        titles = [
            f"{name} frame change   {change:.2f}"
            for name, change in zip(["Google", "Earth"], changes)
        ]
        titles.append(f"Color difference   RGB MAE {err:.1f} / 255")
        for x, value, title in zip([20, 660, 1300], maps, titles):
            label(canvas, x, 680, title)
            data = cv.resize(value, (468, 260), interpolation=cv.INTER_AREA)
            canvas[694:954, x : x + 468] = cv.applyColorMap(
                cv.convertScaleAbs(data, alpha=2), cv.COLORMAP_INFERNO
            )
        writer.stdin.write(canvas.tobytes())
    writer.stdin.close()
    assert writer.wait() == 0
(root / f"frames{suffix}.json").write_text(json.dumps(samples))
(root / f"summary{suffix}.json").write_text(json.dumps(report, indent=2))
print(root.name, report)
