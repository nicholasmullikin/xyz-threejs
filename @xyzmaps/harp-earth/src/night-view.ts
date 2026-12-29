import type { GeoCoordinates } from "@xyzmaps/harp-geoutils";
// Extend the 240 km road fade only for views below both 160 m per pixel
// and 160 km of vertical span. A higher display resolution alone cannot trigger it.
export function roadDetailHeight(altitudeKm: number, distanceM: number, focalPx: number, projectionY: number) {
    const metresPerPixel = distanceM / focalPx;
    const spanKm = 0.002 * distanceM / projectionY;
    return Math.min(altitudeKm, 240 * Math.max(metresPerPixel / 160, spanKm / 160));
}

// Bound the detailed light atlas by the visible ground. Rows above the limb
// contribute their far endpoint so the footprint also covers rays just below it.
function atlasForGround(samples: GeoCoordinates[], longitude: number) {
    let left = Infinity,
        right = -Infinity,
        top = Infinity,
        bottom = -Infinity;
    const center = (longitude + 180) / 360;
    for (const geo of samples) {
        let x = (geo.longitude + 180) / 360;
        x -= Math.round(x - center);
        const lat = (Math.max(-85.051128, Math.min(85.051128, geo.latitude)) * Math.PI) / 180;
        const y = (1 - Math.asinh(Math.tan(lat)) / Math.PI) / 2;
        left = Math.min(left, x);
        right = Math.max(right, x);
        top = Math.min(top, y);
        bottom = Math.max(bottom, y);
    }
    for (let z = 13; z >= 0; z--) {
        const n = 2 ** z;
        const x = Math.floor(left * n - 0.15),
            y = Math.max(0, Math.floor(top * n - 0.15));
        const width = Math.floor(right * n + 0.15) - x + 1;
        const height = Math.min(n - 1, Math.floor(bottom * n + 0.15)) - y + 1;
        if (width * height <= 36 && width <= 8 && height <= 8) return { z, x, y, width, height };
    }
}
function nightView(THREE: typeof import("../three"), map: import("@xyzmaps/harp-mapview").MapView) {
    const direction = new THREE.Vector3(),
        point = new THREE.Vector3();
    const matrix = new THREE.Matrix4(),
        projection = new THREE.Matrix4();
    let previous: { z: number; x: number; y: number; width: number; height: number; } | undefined, elevation: number;
    return () => {
        const camera = map.camera,
            target = map.target;
        const h = target.altitude || 0;
        if (
            previous &&
            matrix.equals(camera.matrixWorld) &&
            projection.equals(camera.projectionMatrix) &&
            h === elevation
        )
            return previous;
        matrix.copy(camera.matrixWorld);
        projection.copy(camera.projectionMatrix);
        elevation = h;
        const samples = [target],
            origin = camera.position,
            radius =
                origin.length() > 6378137 + h
                    ? 6378137 + h
                    : Math.min(6378137, origin.length() - 1);
        // Keep the nearby lamp footprint bounded, then widen it for the regional road mask.
        const range = Math.max(48000, 2.5 * (origin.length() - radius));
        for (const u of [-1, -0.5, 0, 0.5, 1])
            for (const v of [-1, -0.5, 0, 0.5, 1]) {
                direction.set(u, v, 0.5).unproject(camera).sub(origin).normalize();
                const b = origin.dot(direction),
                    c = (origin.length() - radius) * (origin.length() + radius);
                const discriminant = b * b - c;
                const hit =
                    discriminant >= 0 && b < 0 ? c / (-b + Math.sqrt(discriminant)) : Infinity;
                point.copy(origin).addScaledVector(direction, Math.max(0, Math.min(range, hit)));
                samples.push(map.projection.unprojectPoint(point));
            }
        previous = atlasForGround(samples, target.longitude);
        return previous;
    };
}
export { atlasForGround, nightView };
export default { nightView, roadDetailHeight };
