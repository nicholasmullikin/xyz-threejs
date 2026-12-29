import { test } from "node:test";
import assert from "node:assert/strict";
import { Vector3, PerspectiveCamera, Raycaster, Sphere, Vector2 } from "three";
import { GeoCoordinates, sphereProjection } from "@xyzmaps/harp-geoutils";
import { MapViewUtils } from "@xyzmaps/harp-mapview";
import { calibrateCamera, detectGlobe, frameGlobe } from "@xyzmaps/harp-earth/src/calibration";
import { lensProjection } from "@xyzmaps/harp-earth/src/lens";

const target = new GeoCoordinates(35, -119, 0);
const pose = { target, distance: 120000, tilt: 42, heading: 16 };
const camera = new PerspectiveCamera(40, 1.5, 1, 1e8);
const ray = new Raycaster();
const earth = new Sphere(new Vector3(), 6378137);
const lens = { format: "full", focalMm: 37, roll: 6, radial: 0.06 } as const;

test("recover a tilted camera from independently raycast landmarks", () => {
    const projection = lensProjection(lens, 1.5);
    camera.fov = projection.renderFov;
    camera.updateProjectionMatrix();
    camera.position.copy(MapViewUtils.getCameraPositionFromTargetCoordinates(target, pose.distance, -16, 42, sphereProjection));
    camera.quaternion.copy(MapViewUtils.getCameraRotationAtTarget(sphereProjection, target, -16, 42));
    camera.updateMatrixWorld();
    const marks = [60, 250, 540, 735].flatMap(y => [90, 430, 730, 1100].map(x => {
        const [u, v] = projection.uv(x / 600 - 1, 1 - y / 400);
        ray.setFromCamera(new Vector2(2 * u - 1, 2 * v - 1), camera);
        return { x, y, world: ray.ray.intersectSphere(earth, new Vector3())! };
    }));
    const start = { ...pose, target: new GeoCoordinates(35.05, -118.94), distance: 130000, tilt: 36, heading: 11 };
    const fitted = calibrateCamera(start, { format: "full", focalMm: 34 }, marks, 1200, 800, "radial");
    assert.ok(fitted && fitted.lens.format === "full");
    assert.ok(fitted.rms < 0.1, JSON.stringify(fitted));
    assert.ok(Math.abs(fitted.lens.focalMm - 37) < 0.5);
    assert.ok(Math.abs(fitted.pose.distance - 120000) < 1500);
    assert.ok(Math.abs(fitted.lens.radial! - lens.radial) < 0.002);
    assert.ok(Math.abs(fitted.lens.roll! - lens.roll) < 0.3);
    assert.equal(calibrateCamera(start, lens, marks.slice(0, 3), 1200, 800), undefined);
    assert.equal(calibrateCamera(start, lens, marks.map(m => ({...m, y: 30})), 1200, 800), undefined);
    assert.equal(calibrateCamera(start, lens, marks.map(m => ({...m, world: marks[0].world})), 1200, 800), undefined);
});

test("reject blank frames and recover globe size from a centered disc", () => {
    const data = new Uint8ClampedArray(256 * 256 * 4);
    const image = { width: 256, height: 256, data };
    assert.equal(detectGlobe(image), undefined);
    for (let y = 0; y < 256; y++) for (let x = 0; x < 256; x++) {
        const n = (y * 256 + x) * 4;
        if (Math.hypot(x - 127.5, y - 127.5) < 102) data.fill(255, n, n + 4);
    }
    const disc = detectGlobe(image);
    assert.ok(disc && Math.abs(disc.radius - 102) < 1);
    const framed = frameGlobe(disc, 256, 256, pose, lens, 1, 40000000);
    assert.ok(framed && framed.lens.format === "full");
    assert.ok(Math.abs(framed.lens.focalMm - 68.88) < 1);
});
