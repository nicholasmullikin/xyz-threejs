import type { BufferGeometry, BufferAttribute } from "three";
import type { BoundarySegment, EdgePatch, SplitFace, TerrainRecord, TerrainAttribute } from "./terrain-record.ts";
// While an edge coarsens, its old samples need not lie on the incoming straight
// chord yet. Split only the incident face until the shared samples reach it.
const sources = new WeakMap<BufferGeometry, BufferGeometry>();
// Capture replay loads its sampler separately from the renderer. Keep the
// split-face lookup with the displayed buffer so both read the same triangles.
const sampledFaces = Symbol.for("xyzmaps.terrain.edgeFaces");
function nativeGeometry(geometry: BufferGeometry) {
    return sources.get(geometry) ?? geometry;
}

function edgeFaces(t: TerrainRecord) {
    if (t.edgeFaces) return t.edgeFaces;
    const edge = new Map<number, number>(t.perimeter.map((v: number, i: number) => [v, i]));
    const faces = new Map<number, number>(),
        index = t.geometry.index!.array;
    const end = index.length - 12 * edge.size;
    for (let i = 0; i < end; i += 3) {
        for (let j = 0; j < 3; j++) {
            const a = edge.get(index[i + j]),
                b = edge.get(index[i + ((j + 1) % 3)]);
            if (a === undefined || b === undefined) continue;
            if ((a + 1) % edge.size === b) faces.set(a, i);
            if ((b + 1) % edge.size === a) faces.set(b, i);
        }
    }
    return (t.edgeFaces = faces);
}

function releaseEdgeFaces(t: TerrainRecord) {
    if (!t.edgePatch) return;
    const patch = t.edgePatch;
    if (t.mesh.geometry === patch.geometry) t.mesh.geometry = t.geometry;
    patch.geometry.removeEventListener("dispose", patch.disposeSource);
    patch.geometry.dispose();
    t.edgePatch = undefined;
    t.tile.invalidateResourceInfo?.();
}

function patchEdgeFaces(THREE: Pick<typeof import("three"), "BufferGeometry" | "BufferAttribute" | "Box3" | "Sphere" | "Vector3">, t: TerrainRecord, segments: Set<BoundarySegment>) {
    // Keep upload buffers and triangle indices while the same samples move.
    let patch = t.edgePatch;
    if (
        !patch ||
        segments.size !== patch.segments.size ||
        [...segments].some(s => patch!.segments.get(s) !== s.revision)
    ) {
        releaseEdgeFaces(t);
        const native = t.geometry,
            geometry = new THREE.BufferGeometry();
        geometry.userData = { ...native.userData };
        // Appended vertices are outside the native grid and its skirt rows.
        geometry.userData.attributeMetadata = {
            ...native.userData.attributeMetadata,
            position: { ...native.userData.attributeMetadata.position }
        };
        const base = t.position.count,
            points: EdgePatch["points"] = [],
            byFace = new Map<number, SplitFace>();
        const index = native.index!.array as Uint16Array | Uint32Array,
            end = index.length - 12 * t.perimeter.length;
        const extra = [],
            skirt = index.slice(end);
        for (const segment of segments) {
            const e = segment.edgeIndex;
            const face = edgeFaces(t).get(e);
            if (face === undefined) continue;
            const ids = [index[face], index[face + 1], index[face + 2]];
            let f = byFace.get(face);
            if (!f) {
                f = {
                    ids,
                    triangles: [ids],
                    weights: new Map([
                        [ids[0], [0, 0]],
                        [ids[1], [1, 0]],
                        [ids[2], [0, 1]]
                    ])
                };
                byFace.set(face, f);
            }
            const start = t.perimeter[e],
                finish = t.perimeter[(e + 1) % t.perimeter.length];
            const part = f.triangles.find(tri => tri.includes(start) && tri.includes(finish))!;
            const reverse = part[(part.indexOf(start) + 1) % 3] !== finish;
            const apex = part.find(v => v !== start && v !== finish)!;
            let last = start;
            f.triangles.splice(f.triangles.indexOf(part), 1);
            for (const node of [...segment.nodes].sort((a, b) => a.edgeFraction! - b.edgeFraction!)) {
                if (node.edgeFraction! <= 0 || node.edgeFraction! >= 1) continue;
                const id = base + points.length,
                    k = node.edgeFraction!;
                points.push({ node, start, finish, k });
                const a = f.weights.get(start)!,
                    b = f.weights.get(finish)!;
                f.weights.set(id, [a[0] + k * (b[0] - a[0]), a[1] + k * (b[1] - a[1])]);
                f.triangles.push(reverse ? [id, last, apex] : [last, id, apex]);
                last = id;
            }
            f.triangles.push(reverse ? [finish, last, apex] : [last, finish, apex]);
            // The neighbour covers this segment, including all inserted samples.
            skirt.fill(start, 12 * e, 12 * (e + 1));
        }
        const lookup = new Map<number, SplitFace[]>();
        for (const f of byFace.values()) {
            const rest = f.triangles.slice(1);
            for (const tri of rest) extra.push(...tri);
            for (const id of f.ids) {
                if (!lookup.has(id)) lookup.set(id, []);
                lookup.get(id)!.push(f);
            }
        }
        const Index = base + points.length > 65535 ? Uint32Array : Uint16Array;
        const all = new Index(end + extra.length + skirt.length);
        all.set(index.subarray(0, end));
        for (const [face, f] of byFace) all.set(f.triangles[0], face);
        all.set(extra, end);
        all.set(skirt, end + extra.length);
        geometry.setIndex(new THREE.BufferAttribute(all, 1));
        sources.set(geometry, native);
        // The native buffers still belong to the tile if it is evicted mid-blend.
        const disposeSource = () => native.dispose();
        geometry.addEventListener("dispose", disposeSource);
        geometry.userData.terrainEdgePatch = {
            baseGeometry: native.id,
            baseCount: base,
            vertices: points.map(({ start, finish, k }) => start + "/" + finish + "/" + k)
        };
        patch = t.edgePatch = {
            geometry,
            points,
            lookup,
            disposeSource,
            segments: new Map([...segments].map(s => [s, s.revision])),
            versions: new Map()
        };
        t.tile.invalidateResourceInfo?.();
    }
    const { geometry, points } = patch;
    const base = t.position.count;
    for (const [name, src] of Object.entries(t.geometry.attributes) as [string, BufferAttribute][]) {
        let dst = geometry.attributes[name] as TerrainAttribute;
        if (!dst) {
            dst = new THREE.BufferAttribute(
                new (src.array.constructor as new (length: number) => Float32Array | Uint16Array | Uint32Array | Int8Array)((base + points.length) * src.itemSize),
                src.itemSize,
                src.normalized
            ) as TerrainAttribute;
            geometry.setAttribute(name, dst);
        }
        const changed = patch.versions.get(name) !== src.version;
        if (changed) {
            dst.array.set(src.array);
            patch.versions.set(name, src.version);
        }
        if (name === "position" || name === "normal") {
            if (name === "position")
                (geometry.boundingBox ??= new THREE.Box3()).copy(t.geometry.boundingBox!);
            const v = new THREE.Vector3();
            points.forEach(({ node }, i) => {
                if (name === "position") {
                    v.copy(node.world!).applyMatrix4(t.inverse);
                    geometry.boundingBox!.expandByPoint(v);
                } else {
                    v.copy(node.normal!).applyMatrix3(t.inverseRotation);
                    if (dst.normalized) v.multiplyScalar(32767);
                }
                v.toArray(dst.array, (base + i) * 3);
            });
        } else if (name === "uv" && changed) {
            points.forEach(({ start, finish, k }, i) => {
                for (let j = 0; j < 2; j++)
                    dst.array[(base + i) * 2 + j] =
                        src.array[2 * start + j] +
                        (src.array[2 * finish + j] - src.array[2 * start + j]) * k;
            });
        }
        if (changed || name === "position" || name === "normal") dst.needsUpdate = true;
    }
    ((geometry.attributes.position as BufferAttribute).array as SampledPositions)[sampledFaces] = patch.lookup;
    const morph = t.geometry.userData.terrainTransition;
    if (morph) {
        const view = geometry.userData.terrainTransition;
        if (!view || view === morph || patch.morph !== morph) {
            patch.morph = morph;
            geometry.userData.terrainTransition = {
                ...morph,
                delta: (geometry.attributes.terrainSourceOffset as BufferAttribute).array,
                normalDelta: (geometry.attributes.terrainSourceNormal as BufferAttribute | undefined)?.array
            };
        }
        const viewMorph = geometry.userData.terrainTransition;
        viewMorph.factor = morph.factor;
        viewMorph.normalFactor = morph.normalFactor;
        viewMorph.atParent = morph.atParent;
        viewMorph.retiring = morph.retiring;
    } else delete geometry.userData.terrainTransition;
    geometry.boundingBox!.getBoundingSphere((geometry.boundingSphere ??= new THREE.Sphere()));
    t.mesh.geometry = geometry;
}

// Coordinates in the unsplit face are barycentric, so the same lookup works
// for regular DEM grids and MARTINI faces, regardless of winding.
type SampledPositions = ArrayLike<number> & { [sampledFaces]?: Map<number, SplitFace[]> };
function edgeSample(positions: SampledPositions, a: number, b: number, c: number, wa: number, wb: number, wc: number) {
    const faces = positions[sampledFaces]?.get(a);
    if (!faces) return;
    for (const f of faces) {
        if (!f.ids.includes(b) || !f.ids.includes(c)) continue;
        const weight = (id: number) => (id === a ? wa : id === b ? wb : wc);
        const x = weight(f.ids[1]),
            y = weight(f.ids[2]);
        for (const tri of f.triangles) {
            const p = f.weights.get(tri[0])!,
                q = f.weights.get(tri[1])!,
                r = f.weights.get(tri[2])!;
            const u = q[0] - p[0],
                v = q[1] - p[1],
                s = r[0] - p[0],
                t = r[1] - p[1],
                det = u * t - v * s;
            const k = ((x - p[0]) * t - (y - p[1]) * s) / det,
                l = (u * (y - p[1]) - v * (x - p[0])) / det;
            if (k >= -1e-8 && l >= -1e-8 && k + l <= 1 + 1e-8) return [tri[0], tri[1], tri[2], 1 - k - l, k, l] as const;
        }
    }
}
export { nativeGeometry, releaseEdgeFaces, patchEdgeFaces, edgeSample };
