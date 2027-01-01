import type { BufferGeometry, BufferAttribute, Vector3 } from "three";
import { edgeSample, nativeGeometry } from "./terrain-edge-faces.ts";
import { gridWidth, terrainPositionMetadata } from "./terrain-grid.ts";
// The compact mesh stores its clockwise perimeter first, followed by the
// retained interior vertices in row order. A bit per possible grid vertex
// plus one prefix sum per word locates a retained vertex without a dense map.
export interface TerrainTopology {
    mask: Uint32Array;
    rank: Uint32Array;
    edgeStep: number;
}
export interface TerrainMorph {
    delta: ArrayLike<number>;
    factor: number;
    scale: number;
    min: number;
    max: number;
    normalDelta?: ArrayLike<number>;
    normalFactor?: number;
    atParent?: boolean;
    retiring?: boolean;
}
export interface TerrainSurface {
    positions: ArrayLike<number>;
    topology?: TerrainTopology;
    width: number;
    diagonal?: number;
    nativeEdge?: ArrayLike<number>;
    native?: boolean;
    normals?: ArrayLike<number>;
    normalScale?: number;
    morph?: TerrainMorph;
}
const layouts = new WeakMap<BufferGeometry, TerrainTopology>();
const nativeEdges = new WeakMap<BufferGeometry, ArrayLike<number>>();
const axes = ["x", "y", "z"] as const;
function popcount(x: number) {
    x -= (x >>> 1) & 0x55555555;
    x = (x & 0x33333333) + ((x >>> 2) & 0x33333333);
    return (((x + (x >>> 4)) & 0x0f0f0f0f) * 0x01010101) >>> 24;
}
function terrainTopology(geometry: BufferGeometry) {
    const meta = terrainPositionMetadata(geometry);
    if (!meta?.terrainSurfaceCount || !meta.terrainGridWidth) return;
    let topology = layouts.get(geometry);
    if (topology) return topology;
    const width = meta.terrainGridWidth,
        n = width - 1;
    const edgeSegments = (meta.terrainEdgeWidth ?? width) - 1;
    const uv = geometry.attributes.uv as BufferAttribute;
    const mask = new Uint32Array(Math.ceil((width * width) / 32));
    for (let i = 4 * edgeSegments; i < meta.terrainSurfaceCount; i++) {
        const x = Math.round(n * uv.getX(i)),
            y = Math.round(n * (1 - uv.getY(i)));
        const code = y * width + x;
        mask[code >>> 5] |= 1 << (code & 31);
    }
    const rank = new Uint32Array(mask.length);
    let total = 4 * edgeSegments;
    for (let word = 0; word < mask.length; word++) {
        rank[word] = total;
        total += popcount(mask[word]);
    }
    topology = { mask, rank, edgeStep: n / edgeSegments };
    layouts.set(geometry, topology);
    return topology;
}
function perimeterIndex(x: number, y: number, n: number) {
    if (y === 0) return x;
    if (x === n) return n + y;
    if (y === n) return 3 * n - x;
    if (x === 0) return 4 * n - y;
    return -1;
}
function compactVertex(topology: TerrainTopology, x: number, y: number, n: number) {
    const edge = perimeterIndex(x, y, n);
    if (edge !== -1) return edge % topology.edgeStep ? -1 : edge / topology.edgeStep;
    const code = y * (n + 1) + x,
        word = code >>> 5,
        bit = 1 << (code & 31),
        bits = topology.mask[word];
    if (!(bits & bit)) return -1;
    return topology.rank[word] + popcount(bits & (bit - 1));
}
// Sample the same three vertex normals and optional transition as the vertex shader.
function sampleNormal(surface: TerrainSurface, a: number, b: number, c: number, wa: number, wb: number, wc: number, out: number[] | Float64Array) {
    const normals = surface.normals, scale = surface.normalScale;
    const morph = surface.morph, factor = morph?.normalFactor;
    const delta = morph?.normalDelta;
    for (let axis = 0; axis < 3; axis++) {
        const i = a + axis, j = b + axis, k = c + axis;
        const native = (normals![i] * wa + normals![j] * wb + normals![k] * wc) * scale!;
        out[axis] = factor ? native + (delta![i] * wa + delta![j] * wb + delta![k] * wc) * factor : native;
    }
}
function sourceOffset(surface: TerrainSurface, vertex: number) {
    const edge = surface.nativeEdge;
    if (!edge) return -1;
    if (surface.topology) return vertex * 3 < edge.length ? vertex * 3 : -1;
    const width = surface.width;
    return 3 * perimeterIndex(vertex % width, Math.floor(vertex / width), width - 1);
}
/** Read an original vertex when the displayed perimeter has been stitched. */
function readNativeVertex(surface: TerrainSurface, index: number, out: Vector3) {
    const edge = sourceOffset(surface, index);
    return edge < 0 ? out.fromArray(surface.positions, index * 3) : out.fromArray(surface.nativeEdge!, edge);
}
function getNativeTerrainSurface(geometry: BufferGeometry): TerrainSurface {
    geometry = nativeGeometry(geometry);
    return {
        positions: (geometry.attributes.position as BufferAttribute).array,
        topology: terrainTopology(geometry),
        width: gridWidth(geometry),
        diagonal: terrainPositionMetadata(geometry)?.terrainDiagonal,
        nativeEdge: nativeEdges.get(geometry),
        native: true
    };
}
// The optional face vector follows the displaced triangle. At a retained
// vertex or an unstitched native edge there is no unique displayed face.
function samplePosition<T extends { x: number; y: number; z: number }>(
    surface: TerrainSurface, u: number, v: number, out: T, normal?: Float64Array | number[],
    face?: Pick<Vector3, "x" | "y" | "z">
) {
    if (face) face.x = face.y = face.z = 0;
    const n = surface.width - 1,
        p = surface.positions,
        topology = surface.topology;
    const x = Math.min(n, Math.max(0, u * n)),
        y = Math.min(n, Math.max(0, v * n));
    let a, b, c, wa, wb, wc;
    if (topology) {
        // Dyadic parent crops frequently land exactly on a retained grid vertex.
        if (Number.isInteger(x) && Number.isInteger(y)) {
            const vertex = compactVertex(topology, x, y, n);
            if (vertex >= 0) {
                const edge = sourceOffset(surface, vertex);
                const values = edge < 0 ? p : surface.nativeEdge!;
                const index = edge < 0 ? vertex * 3 : edge;
                out.x = values[index];
                out.y = values[index + 1];
                out.z =
                    values[index + 2] +
                    (surface.morph ? surface.morph.factor * surface.morph.delta[vertex] : 0);
                if (normal) sampleNormal(surface, index, index, index, 1, 0, 0, normal);
                return out;
            }
        }
        // MARTINI's two right triangles bisect their hypotenuse recursively.
        // A retained midpoint identifies a split on either side of a diamond.
        let ax = 0,
            ay = 0,
            bx = n,
            by = n,
            cx = n,
            cy = 0;
        if (y > x) {
            ax = n;
            ay = n;
            bx = 0;
            by = 0;
            cx = 0;
            cy = n;
        }
        while (Math.abs(ax - cx) + Math.abs(ay - cy) > 1) {
            const mx = (ax + bx) >> 1,
                my = (ay + by) >> 1;
            // Only the final triangle needs vertex indices. Test intermediate splits by bit.
            const edge = perimeterIndex(mx, my, n);
            if (edge >= 0) {
                if (edge % topology.edgeStep) break;
            } else {
                const code = my * surface.width + mx;
                if (!(topology.mask[code >>> 5] & (1 << (code & 31)))) break;
            }
            const dx = mx - cx,
                dy = my - cy;
            if ((dx * (y - cy) - dy * (x - cx)) * (dx * (ay - cy) - dy * (ax - cx)) >= 0) {
                bx = ax;
                by = ay;
                ax = cx;
                ay = cy;
            } else {
                ax = bx;
                ay = by;
                bx = cx;
                by = cy;
            }
            cx = mx;
            cy = my;
        }
        a = compactVertex(topology, ax, ay, n);
        b = compactVertex(topology, bx, by, n);
        c = compactVertex(topology, cx, cy, n);
        const det = (bx - ax) * (cy - ay) - (by - ay) * (cx - ax);
        wb = ((x - ax) * (cy - ay) - (y - ay) * (cx - ax)) / det;
        wc = ((bx - ax) * (y - ay) - (by - ay) * (x - ax)) / det;
        wa = 1 - wb - wc;
    } else {
        const col = Math.min(n - 1, Math.floor(x)),
            row = Math.min(n - 1, Math.floor(y)),
            fx = x - col,
            fy = y - row;
        const tl = row * surface.width + col;
        const diagonal = surface.diagonal;
        if (diagonal && ((col + row) % 2 === 0) === diagonal > 0) {
            a = tl;
            c = tl + surface.width + 1;
            if (fy >= fx) {
                b = tl + surface.width;
                wa = 1 - fy;
                wb = fy - fx;
                wc = fx;
            } else {
                b = tl + 1;
                wa = 1 - fx;
                wb = fx - fy;
                wc = fy;
            }
        } else {
            b = tl + 1;
            c = tl + surface.width;
            const lower = fx + fy > 1;
            a = lower ? c + 1 : tl;
            wa = lower ? fx + fy - 1 : 1 - fx - fy;
            wb = lower ? 1 - fy : fx;
            wc = lower ? 1 - fx : fy;
        }
    }
    const morph = surface.morph;
    const patch = !surface.native && edgeSample(p,a,b,c,wa,wb,wc);
    if (patch) [a,b,c,wa,wb,wc]=patch;
    const dz = morph
        ? morph.factor * (morph.delta[a] * wa + morph.delta[b] * wb + morph.delta[c] * wc)
        : 0;
    if (surface.nativeEdge) {
        const ea = sourceOffset(surface, a), eb = sourceOffset(surface, b), ec = sourceOffset(surface, c);
        for (let axis = 0; axis < 3; axis++) {
            const va = ea < 0 ? p[a * 3 + axis] : surface.nativeEdge[ea + axis];
            const vb = eb < 0 ? p[b * 3 + axis] : surface.nativeEdge[eb + axis];
            const vc = ec < 0 ? p[c * 3 + axis] : surface.nativeEdge[ec + axis];
            out[axes[axis]] = va * wa + vb * wb + vc * wc;
        }
        return out;
    }
    if (face) {
        const i = a*3, j = b*3, k = c*3;
        const bx = p[j]-p[i], by = p[j+1]-p[i+1], cx = p[k]-p[i], cy = p[k+1]-p[i+1];
        const bz = p[j+2]-p[i+2] + (morph ? morph.factor*(morph.delta[b]-morph.delta[a]) : 0);
        const cz = p[k+2]-p[i+2] + (morph ? morph.factor*(morph.delta[c]-morph.delta[a]) : 0);
        face.x = by*cz-bz*cy;
        face.y = bz*cx-bx*cz;
        face.z = bx*cy-by*cx;
    }
    a *= 3;
    b *= 3;
    c *= 3;
    if (normal) sampleNormal(surface, a, b, c, wa, wb, wc, normal);
    out.x = p[a] * wa + p[b] * wb + p[c] * wc;
    out.y = p[a + 1] * wa + p[b + 1] * wb + p[c + 1] * wc;
    out.z = p[a + 2] * wa + p[b + 2] * wb + p[c + 2] * wc + dz;
    return out;
}
/**
 * Borrow the current displacement field for sampling the displayed surface.
 * The transition owner updates it in place each frame. An absent field means native heights.
 * @param {import("three").BufferGeometry | undefined} geometry
 * @returns {Readonly<{delta: Int16Array | Float32Array, factor: number, scale: number, min: number, max: number,
 * normalDelta?: Int8Array, normalFactor?: number, atParent?: boolean, retiring?: boolean}> | undefined}
 */
function getTerrainMorph(geometry: BufferGeometry | undefined) {
    return geometry?.userData?.terrainTransition as TerrainMorph | undefined;
}
export { terrainTopology, perimeterIndex, samplePosition, getTerrainMorph, getNativeTerrainSurface, readNativeVertex, nativeEdges };
