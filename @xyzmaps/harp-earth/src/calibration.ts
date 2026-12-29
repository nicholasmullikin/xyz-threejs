import { GeoCoordinates, sphereProjection } from "@xyzmaps/harp-geoutils";
import { MapViewUtils } from "@xyzmaps/harp-mapview";
import { Vector3 } from "three";
import { R } from "./math";
import { EarthLens, lensProjection, sensorHeight } from "./lens";

export interface PhotoPose {
    target: { latitude: number; longitude: number; altitude?: number };
    distance: number;
    heading: number;
    tilt: number;
}

/** World position in ECEF metres, photo position in CSS pixels from the top left. */
export interface Landmark {
    world: Vector3;
    x: number;
    y: number;
}

const rad = Math.PI / 180;
const wrap = (degrees: number) => ((degrees + 180) % 360 + 360) % 360 - 180;
const clamp = (x: number, a: number, b: number) => Math.max(a, Math.min(b, x));

// Solve the damped normal equations for at most eight camera parameters.
function solve(rows: number[][]) {
    for (let i = 0; i < rows.length; i++) {
        let pivot = i;
        for (let j = i + 1; j < rows.length; j++)
            if (Math.abs(rows[j][i]) > Math.abs(rows[pivot][i])) pivot = j;
        [rows[i], rows[pivot]] = [rows[pivot], rows[i]];
        const divisor = rows[i][i];
        if (Math.abs(divisor) < 1e-12) return;
        for (let j = i; j <= rows.length; j++) rows[i][j] /= divisor;
        for (const row of rows) {
            if (row === rows[i]) continue;
            const factor = row[i];
            for (let j = i; j <= rows.length; j++) row[j] -= factor * rows[i][j];
        }
    }
    return rows.map(row => row[rows.length]);
}

export function calibrateCamera(
    pose: PhotoPose, lens: EarthLens, marks: readonly Landmark[], width: number, height: number,
    optics: "fixed" | "focal" | "radial" = "focal"
) {
    if (lens.format === "iss") optics = "fixed";
    const minimum = optics === "radial" ? 8 : 5;
    if (marks.length < minimum || marks.length > 32 || !(width > 0 && height > 0)) return;
    // Reject coincident or nearly collinear photo picks before fitting.
    const mx = marks.reduce((s, p) => s + p.x, 0) / marks.length;
    const my = marks.reduce((s, p) => s + p.y, 0) / marks.length;
    let xx = 0, yy = 0, xy = 0;
    for (const { x, y } of marks) {
        xx += (x - mx) ** 2;
        yy += (y - my) ** 2;
        xy += (x - mx) * (y - my);
    }
    if (!(Math.sqrt(xx * yy - xy * xy) > width * height * marks.length * 0.002)) return;

    // Tilt as a 2D vector avoids the heading/roll singularity when looking straight down.
    const scale = Math.min(1, pose.distance / R);
    const heading = pose.heading * rad;
    const start = [0, 0, 0, pose.tilt * rad * Math.sin(heading), pose.tilt * rad * Math.cos(heading),
        (lens.roll ?? 0) * rad - heading];
    if (optics !== "fixed") start.push(0);
    if (optics === "radial" && lens.format !== "iss") start.push(lens.radial ?? 0);

    function evaluate(p: number[]) {
        const tilt = Math.min(89, Math.hypot(p[3], p[4]) / rad);
        const heading = tilt < 1e-7 ? pose.heading : Math.atan2(p[3], p[4]) / rad;
        const distance = clamp(pose.distance * Math.exp(p[2]), 20, 40000000);
        const target = new GeoCoordinates(
            clamp(pose.target.latitude + p[0] * scale / rad, -85, 85),
            wrap(pose.target.longitude + p[1] * scale / (rad * Math.cos(pose.target.latitude * rad))),
            pose.target.altitude ?? 0
        );
        const eye = MapViewUtils.getCameraPositionFromTargetCoordinates(target, distance, -heading, tilt, sphereProjection);
        const rotation = MapViewUtils.getCameraRotationAtTarget(sphereProjection, target, -heading, tilt).invert();
        const roll = wrap(p[5] / rad + heading);
        const fitted: EarthLens = lens.format === "iss" ? { ...lens, roll } : {
            ...lens, roll, focalMm: clamp(lens.focalMm * Math.exp(p[6] ?? 0), 8, 1200),
            radial: clamp(p[7] ?? lens.radial ?? 0, -0.18, 0.18)
        };
        const projection = lensProjection(fitted, width / height);
        const residuals: number[] = [];
        const local = new Vector3();
        for (const { world, x, y } of marks) {
            local.subVectors(world, eye).applyQuaternion(rotation);
            if (local.z >= 0) return;
            const [u, v] = projection.project(-local.x / local.z, -local.y / local.z);
            residuals.push((1 + u) * width / 2 - x, (1 - v) * height / 2 - y);
        }
        // Soft L1 loss reduces the influence of a misplaced landmark.
        const cost = residuals.reduce((s, r) => s + Math.hypot(4, r) - 4, 0);
        if (!Number.isFinite(cost)) return;
        return { pose: { target, heading, tilt, distance }, lens: fitted, residuals, cost, eye };
    }

    let p = start, best = evaluate(p), damping = 0.001;
    if (!best) return;
    const initialCost = best.cost;
    for (let step = 0; step < 60; step++) {
        const r = best.residuals;
        const jacobian: number[][] = [];
        for (let i = 0; i < p.length; i++) {
            const probe = p.slice();
            const delta = p[i] > start[i] || (i === 2 && pose.distance >= 40000000) ? -1e-6 : 1e-6;
            probe[i] += delta;
            const next = evaluate(probe);
            if (!next) return;
            jacobian.push(next.residuals.map((v, j) => (v - r[j]) / delta));
        }
        const weights = r.map(v => 1 / Math.hypot(4, v));
        const delta = solve(jacobian.map((column, i) => {
            const dot = (b: number[]) => column.reduce((s, v, j) => s + v * b[j] * weights[j], 0);
            const row = jacobian.map(dot);
            row[i] += damping * (1 + row[i]) + 1;
            row.push(-dot(r) - (p[i] - start[i]));
            return row;
        }));
        if (!delta || Math.max(...delta.map(Math.abs)) < 1e-8) break;
        const candidate = p.map((v, i) => v + delta[i]);
        const next = evaluate(candidate);
        if (next && next.cost < best.cost) {
            p = candidate;
            best = next;
            damping = Math.max(1e-9, damping / 3);
        } else damping *= 10;
    }
    // Subpixel noise at nadir can exchange 180° of heading for 180° of roll.
    if (best.pose.tilt < 1) {
        const vertical = evaluate([p[0], p[1], p[2], 0, 0, ...p.slice(5)]);
        if (vertical && vertical.cost < best.cost + marks.length * 0.06) best = vertical;
    }
    const errors = marks.map((_, i) => Math.hypot(best.residuals[i * 2], best.residuals[i * 2 + 1]));
    const rms = Math.sqrt(errors.reduce((s, n) => s + n * n, 0) / marks.length);
    if (rms > Math.max(8, 0.02 * Math.min(width, height)) || (best.cost >= initialCost && rms > 1) ||
        best.eye.length() <= R || marks.some(({ world }) => world.dot(best.eye) < world.lengthSq() - R * 10)) return;
    return { pose: best.pose, lens: best.lens, rms, errors, eye: sphereProjection.unprojectPoint(best.eye) };
}

/** Fit the bright limb in a downsampled RGBA photo with dark space around the planet. */
export function detectGlobe({ width, height, data }: Pick<ImageData, "width" | "height" | "data">) {
    const size = Math.min(width, height);
    if (size < 48 || data.length !== width * height * 4) return;
    const points: number[][] = [];
    for (let i = 0; i < 120; i++) {
        const dx = Math.cos(i * 3 * rad), dy = Math.sin(i * 3 * rad);
        const edge = Math.floor(Math.min(width / Math.abs(dx), height / Math.abs(dy)) / 2 - 1);
        let run = 0;
        for (let j = edge; j > 0; j--) {
            const x = Math.floor(width / 2 + j * dx), y = Math.floor(height / 2 + j * dy);
            const n = (y * width + x) * 4;
            run = data[n + 3] > 128 && data[n] + data[n + 1] + data[n + 2] > 54 ? run + 1 : 0;
            if (run === 3) {
                if (edge - j > 3) points.push([(j + 2) * dx, (j + 2) * dy]);
                break;
            }
        }
    }
    if (points.length < 105) return;
    // x² + y² = 2 cx x + 2 cy y + r² - cx² - cy²
    const rows = Array.from({ length: 3 }, () => [0, 0, 0, 0]);
    for (const [x, y] of points) {
        const v = [2 * x, 2 * y, 1, x * x + y * y];
        rows.forEach((row, i) => v.forEach((value, j) => { row[j] += v[i] * value; }));
    }
    const fit = solve(rows);
    if (!fit) return;
    const [x, y, c] = fit;
    const radius = Math.sqrt(c + x * x + y * y);
    const rms = Math.sqrt(points.reduce((s, [u, v]) => s + (Math.hypot(u - x, v - y) - radius) ** 2, 0) / points.length);
    if (!(radius > size * 0.15 && Math.hypot(x, y) < radius * 0.25 && rms < radius * 0.025)) return;
    return { x, y, radius, rms };
}

/** A silhouette determines apparent size, so hold the eye altitude and geographic region fixed. */
export function frameGlobe(disc: NonNullable<ReturnType<typeof detectGlobe>>, imageWidth: number, imageHeight: number,
    initial: PhotoPose, lens: EarthLens | undefined, aspect: number, altitude: number) {
    if (altitude < 1 || altitude > 40000001) return;
    const distance = R + Math.min(altitude, 40000000);
    const alpha = Math.asin(R / distance);
    const offset = Math.hypot(disc.x, disc.y);
    const beta = Math.asin(offset / disc.radius * Math.sin(2 * alpha)) / 2;
    const tilt = Math.asin(distance / R * Math.sin(beta));
    const roll = offset > 0.5 ? -Math.atan2(disc.x, disc.y) / rad : 0;
    const format = !lens || lens.format === "iss" ? "full" : lens.format;
    const gate = sensorHeight(format, aspect);
    const px = 2 * disc.radius / (Math.tan(beta + alpha) - Math.tan(beta - alpha));
    const focalMm = gate * px / Math.min(imageHeight, imageWidth / aspect);
    const fitted: EarthLens = { format, focalMm, roll, ev: lens?.ev };
    if (!(focalMm >= 8 && focalMm <= 1200 && tilt < 89 * rad) || lensProjection(fitted, aspect).cropped) return;
    return {
        pose: {
            target: { ...initial.target, altitude: 0 },
            heading: wrap(initial.heading + roll - (lens?.roll ?? 0)),
            distance: distance * Math.cos(beta) - R * Math.cos(tilt),
            tilt: tilt / rad
        },
        lens: fitted
    };
}
