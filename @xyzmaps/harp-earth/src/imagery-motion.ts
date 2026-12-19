import type { Matrix4 } from "three";
import type { EarthTerrainDataSource } from "./terrain-data-source";
import type { CoverageSample } from "./imagery-coverage";

/** Motion in viewport heights / second at the actual visible DEM surface.
 * Camera translation alone treats an orbit around a fixed target as a pan.
 * Reprojecting a handful of feedback samples includes translation, rotation,
 * changing FOV and the much faster apparent motion of nearby terrain.
 */
function screenVelocity(samples: readonly CoverageSample[], previousClipFromEye: Matrix4, projection: Matrix4, aspect: number, milliseconds: number) {
    if (!samples.length || milliseconds <= 0 || milliseconds > 650) return 0;
    const m = previousClipFromEye.elements,
        p = projection.elements,
        speeds = [];
    const step = Math.max(1, Math.floor(samples.length / 24));
    for (let i = 0; i < samples.length; i += step) {
        const s = samples[i],
            z = -s.depth;
        const x = ((s.ndcX + p[8]) * s.depth) / p[0],
            y = ((s.ndcY + p[9]) * s.depth) / p[5];
        const w = m[3] * x + m[7] * y + m[11] * z + m[15];
        if (w <= 0) {
            speeds.push(8);
            continue;
        }
        const ox = (m[0] * x + m[4] * y + m[8] * z + m[12]) / w;
        const oy = (m[1] * x + m[5] * y + m[9] * z + m[13]) / w;
        speeds.push(
            Math.min(8, (500 * Math.hypot((ox - s.ndcX) * aspect, oy - s.ndcY)) / milliseconds)
        );
    }
    speeds.sort((a, b) => a - b);
    return speeds[Math.floor(speeds.length * 0.6)];
}

// During a fast descent the mesh can trail the camera by several levels.
// One native parent near the center can cover many of the incoming meshes.
function approachPage(samples: readonly CoverageSample[], zoom: number, previousZoom: number, source: EarthTerrainDataSource) {
    // One ordinary wheel tick advances at most 0.32 levels.
    if (!(zoom >= 8 && zoom < 19 && zoom - previousZoom > 0.35)) return;
    let center, nearest = 1;
    for (const sample of samples) {
        const d = sample.ndcX ** 2 + sample.ndcY ** 2;
        if (d < nearest) {
            nearest = d;
            center = sample;
        }
    }
    if (!center || source.isOpenOcean?.(center.tile.tileKey)) return;
    // Slow transfers can span multiple zoom levels. Aim ahead at a stable target.
    if (source.terrainHealth?.constrained) {
        const z = Math.min(18, 2 * Math.ceil(zoom / 2));
        const key = source.getTilingScheme().getTileKey(source.mapView.target, z);
        if (key) return { z, x: key.column, y: key.row };
    }
    const z = Math.floor(zoom) - 1;
    return { z, x: Math.floor(center.mx * 2 ** z), y: Math.floor(center.my * 2 ** z) };
}

export { screenVelocity, approachPage };
