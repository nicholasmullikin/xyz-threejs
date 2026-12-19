// Sample the same triangulation and shader displacement as picking. Use a fixed
// geographic patch so a moving camera cannot masquerade as a changing surface.
import { getTerrainMorph, terrainTopology, samplePosition } from "@xyzmaps/harp-terrain-datasource/geomorph/terrain-sample.ts";
import { gridWidth } from "@xyzmaps/harp-terrain-datasource/geomorph/terrain-grid.ts";
import type { Tile } from "@xyzmaps/harp-mapview";
import type { TileKey } from "@xyzmaps/harp-geoutils";
import type { Mesh, BufferGeometry } from "three";
export type Coordinates = { z: number; x: number; y: number };
export type CoordinateLike = Coordinates | TileKey | { tileKey: TileKey };
const side = 17;
function coordinates(item: CoordinateLike) {
    const k = "tileKey" in item ? item.tileKey : item;
    return "level" in k ? { z: k.level, x: k.column, y: k.row } : { z: k.z, x: k.x, y: k.y };
}
function contains(item: CoordinateLike, x: number, y: number) {
    const k = coordinates(item),
        n = 2 ** k.z;
    return Math.floor(x * n) === k.x && Math.floor(y * n) === k.y;
}
function sourceLevel(tile: Tile) {
    return (
        (tile.objects[0] as Mesh<BufferGeometry> | undefined)?.geometry.userData.attributeMetadata?.position?.terrainSourceLevel ??
        tile.objects[0]?.userData.terrainCropLevel ??
        tile.tileKey.level
    );
}
function indexTiles(tiles: Tile[], bySource = false) {
    const sorted = [...tiles].filter(t => !t.disposed && (t.objects[0] as Mesh<BufferGeometry> | undefined)?.geometry?.attributes.uv);
    sorted.sort(
        (a, b) => (bySource && sourceLevel(b) - sourceLevel(a)) || b.tileKey.level - a.tileKey.level
    );
    return sorted;
}
function samplePatch(THREE: typeof import("@xyzmaps/harp-earth/three"), key: { z: number; x: number; y: number; }, sorted: Tile[], native = false) {
    const records = new Map(),
        out = new Float64Array(side * side * 3);
    out.fill(NaN);
    const temp = new THREE.Vector3(),
        n = 2 ** key.z;
    for (let j = 0; j < side; j++)
        for (let i = 0; i < side; i++) {
            const x = (key.x + Math.min(1 - 1e-8, i / (side - 1))) / n;
            const y = (key.y + Math.min(1 - 1e-8, j / (side - 1))) / n;
            const tile = sorted.find((t) => contains(t, x, y));
            if (!tile) continue;
            let record = records.get(tile);
            if (!record) {
                const g = (tile.objects[0] as Mesh<BufferGeometry>).geometry;
                record = {
                    positions: (g.attributes.position as import("three").BufferAttribute).array,
                    width: gridWidth(g),
                    topology: terrainTopology(g),
                    diagonal: g.userData.attributeMetadata?.position?.terrainDiagonal,
                    matrix: tile.boundingBox.getRotationMatrix().setPosition(tile.center),
                    morph: native ? undefined : getTerrainMorph(g)
                };
                records.set(tile, record);
            }
            const k = tile.tileKey,
                scale = 2 ** k.level;
            samplePosition(record, x * scale - k.column, y * scale - k.row, temp);
            temp.applyMatrix4(record.matrix).toArray(out, (j * side + i) * 3);
        }
    return out;
}
function projectPatch(THREE: typeof import("@xyzmaps/harp-earth/three"), map: import("@xyzmaps/harp-mapview").MapView, grid: Float64Array<ArrayBuffer>) {
    const p = new THREE.Vector3(),
        w = map.canvas.width,
        h = map.canvas.height;
    const screen = [];
    for (let i = 0; i < grid.length; i += 3) {
        p.fromArray(grid, i).project(map.camera);
        screen.push(
            Number.isFinite(p.x) && p.z >= -1 && p.z <= 1
                ? [((1 + p.x) * w) / 2, ((1 - p.y) * h) / 2]
                : null
        );
    }
    return screen;
}
function outline(screen: (number[] | null)[], w: number, h: number) {
    const envelope = new Float64Array(256).fill(Infinity);
    function edge(a: number[] | null, b: number[] | null) {
        if (!a || !b) return;
        if (b[0] < a[0]) [a, b] = [b, a];
        const scale = w / envelope.length;
        for (
            let i = Math.max(0, Math.ceil(a[0] / scale - 0.5));
            i <= Math.min(255, Math.floor(b[0] / scale - 0.5));
            i++
        ) {
            const y =
                a[1] + ((b[1] - a[1]) * ((i + 0.5) * scale - a[0])) / Math.max(1e-9, b[0] - a[0]);
            if (y >= 0 && y < h) envelope[i] = Math.min(envelope[i], y);
        }
    }
    for (let j = 0; j < side; j++)
        for (let i = 0; i < side; i++) {
            const k = j * side + i;
            if (i) edge(screen[k - 1], screen[k]);
            if (j) edge(screen[k - side], screen[k]);
        }
    return envelope;
}
function difference(a: Float64Array<ArrayBuffer>, b: Float64Array<ArrayBuffer>) {
    let max = null;
    for (let i = 0; i < a.length; i++)
        if (Number.isFinite(a[i]) && Number.isFinite(b[i]))
            max = Math.max(max ?? 0, Math.abs(a[i] - b[i]));
    return max;
}
export {
    coordinates,
    contains,
    sourceLevel,
    indexTiles,
    samplePatch,
    projectPatch,
    outline,
    difference,
    side
};
