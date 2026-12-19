import type { DataSource, DataSourceTileList } from "@xyzmaps/harp-mapview";
import type { BufferAttribute, BufferGeometry, Mesh, Vector3 } from "three";
import type { BoundaryEdge, BoundaryLine, BoundaryNode, BoundaryRef, BoundarySegment, TerrainRecord, TerrainArray, TerrainAttribute } from "./terrain-record.ts";
import type { createTerrainTransitions } from "./terrain-transition.ts";
import { nativeEdges } from "./terrain-sample.ts";
/* Terrain boundary constraints for adjacent terrain meshes. Apache-2.0. */

// Keep the border graph between frames. A joining or leaving tile invalidates its
// edges and any finer samples that interpolate those edges, including T junctions.
function createTopology(worldWidth: number) {
    const active = new Set<TerrainRecord>(),
        nodes = new Map<string, BoundaryNode>();
    const columns = new Map<number, BoundaryLine>(),
        rows = new Map<number, BoundaryLine>();
    function line(lines: Map<number, BoundaryLine>, coordinate: number) {
        if (!lines.has(coordinate)) lines.set(coordinate, { edges: new Set<BoundaryEdge>(), nodes: new Set<BoundaryNode>() });
        return lines.get(coordinate)!;
    }
    function update(next: Set<TerrainRecord>) {
        const dirty = new Set<BoundaryNode>(),
            edgesChanged = [];
        for (const t of active) {
            if (next.has(t)) continue;
            for (const ref of t.refs!) {
                ref.node.refs.delete(ref);
                dirty.add(ref.node);
            }
            for (const edge of t.edges!) {
                edge.line.edges.delete(edge);
                edgesChanged.push(edge);
            }
            t.refs = t.edges = t.nodes = undefined;
            active.delete(t);
        }
        for (const t of next) {
            if (active.has(t)) continue;
            active.add(t);
            const n = t.width - 1,
                scale = worldWidth / t.density;
            t.nodes = new Map<number, BoundaryNode>();
            t.refs = t.perimeter.map((i, j) => {
                const logical = t.logicalPerimeter[j],
                    col = logical % t.width,
                    row = Math.floor(logical / t.width);
                const x = ((t.x * n + col) * scale) % worldWidth,
                    y = (t.y * n + row) * scale;
                const key = x + "," + y;
                let node = nodes.get(key);
                if (!node) {
                    node = { key, x, y, refs: new Set<BoundaryRef>(), density: Infinity };
                    nodes.set(key, node);
                    line(columns, x).nodes.add(node);
                    line(rows, y).nodes.add(node);
                }
                const ref = { t, i, j, node };
                node.refs.add(ref);
                t.nodes!.set(logical, node);
                dirty.add(node);
                return ref;
            });
            const x0 = t.x * n * scale,
                x1 = (t.x + 1) * n * scale;
            const y0 = t.y * n * scale,
                y1 = (t.y + 1) * n * scale;
            // Edges survive this update. Store integer layout, so each live edge
            // cannot retain the update frame and all its departed tiles.
            const edge = (vertical: boolean, at: number, start: number, end: number, offset: number, stride: number) => {
                const edgeLine = line(vertical ? columns : rows, at);
                const e = { vertical, line: edgeLine, start, end, tile: t, offset, stride };
                edgeLine.edges.add(e);
                edgesChanged.push(e);
                return e;
            };
            t.edges = [
                edge(true, x0, y0, y1, 0, t.width),
                edge(true, x1 % worldWidth, y0, y1, n, t.width),
                edge(false, y0, x0, x1, 0, 1),
                edge(false, y1, x0, x1, n * t.width, 1)
            ];
        }
        // A finer tile may have vertices inside this edge that were never
        // vertices of the arriving/departing tile itself.
        for (const edge of edgesChanged)
            for (const node of edge.line.nodes) {
                const at = edge.vertical ? node.y : node.x;
                if (
                    (at >= edge.start && at <= edge.end) ||
                    (!edge.vertical && at === 0 && edge.end === worldWidth)
                )
                    dirty.add(node);
            }
        for (const node of dirty) {
            if (node.constraint) {
                const [a, b] = node.constraint;
                a.dependents!.delete(node);
                b.dependents!.delete(node);
                node.segment!.nodes.delete(node);
                node.segment!.revision++;
                node.segment = undefined;
                node.constraint = undefined;
            }
            if (node.refs.size === 0) {
                nodes.delete(node.key);
                const col = columns.get(node.x)!,
                    row = rows.get(node.y)!;
                col.nodes.delete(node);
                row.nodes.delete(node);
                if (col.nodes.size === 0 && col.edges.size === 0) columns.delete(node.x);
                if (row.nodes.size === 0 && row.edges.size === 0) rows.delete(node.y);
                dirty.delete(node);
                continue;
            }
            node.density = Infinity;
            for (const { t } of node.refs) node.density = Math.min(node.density, t.density);
            let coarse: BoundaryEdge | undefined, p: number | undefined;
            const consider = (edges: Set<BoundaryEdge>, at: number) => {
                for (const e of edges) {
                    if (
                        e.tile.density >= node.density ||
                        (coarse && coarse.tile.density <= e.tile.density) ||
                        at < e.start ||
                        at > e.end
                    )
                        continue;
                    coarse = e;
                    p = at;
                }
            };
            consider(columns.get(node.x)!.edges, node.y);
            const horizontal = rows.get(node.y)!.edges;
            consider(horizontal, node.x);
            if (node.x === 0) consider(horizontal, worldWidth);
            if (coarse) {
                const n = coarse.tile.width - 1;
                const u = ((p! - coarse.start) / (coarse.end - coarse.start)) * n;
                const lo = Math.floor(u);
                const a = coarse.tile.nodes!.get(coarse.offset + lo * coarse.stride)!;
                const b = coarse.tile.nodes!.get(
                    coarse.offset + Math.min(n, lo + 1) * coarse.stride
                )!;
                node.constraint = [a, b, u - lo];
                const forward = coarse === coarse.tile.edges![1] || coarse === coarse.tile.edges![2];
                const start = forward ? a : b;
                const edgeIndex = [...start.refs].find(ref => ref.t === coarse!.tile)!.j;
                const segments = (coarse.segments ??= new Map<number, BoundarySegment>());
                if (!segments.has(lo))
                    segments.set(lo, {
                        tile: coarse.tile,
                        edgeIndex,
                        nodes: new Set<BoundaryNode>(),
                        revision: 0
                    });
                node.segment = segments.get(lo);
                node.edgeFraction = forward ? u - lo : 1 - (u - lo);
                node.segment!.nodes.add(node);
                node.segment!.revision++;
                (a.dependents ??= new Set<BoundaryNode>()).add(node);
                (b.dependents ??= new Set<BoundaryNode>()).add(node);
            }
        }
        return dirty;
    }
    function clear() {
        for (const t of active) t.nodes = t.refs = t.edges = undefined;
        active.clear();
    }
    return { active, update, clear, worldWidth };
}

function invalidate(dirty: Set<BoundaryNode>, field: "world" | "normal") {
    // Set iteration visits entries appended during traversal.
    for (const node of dirty) {
        node[field] = undefined;
        if (node.dependents) for (const child of node.dependents) dirty.add(child);
    }
}

import { nativeGeometry, patchEdgeFaces, releaseEdgeFaces } from "./terrain-edge-faces.ts";
import { edgeMask, surfaceNormals, boundaryFaces, refreshBoundaryNormals } from "./terrain-normals.ts";
import { perimeterIndices, gridWidth, prepareTerrainGrid } from "./terrain-grid.ts";

function saveVertices(attribute: TerrainAttribute, vertices: ArrayLike<number>) {
    const { array } = attribute;
    const saved = new (array.constructor as new (length: number) => TerrainArray)(3 * vertices.length);
    for (let j = 0; j < vertices.length; j++) {
        const i = 3 * vertices[j];
        saved[3 * j] = array[i];
        saved[3 * j + 1] = array[i + 1];
        saved[3 * j + 2] = array[i + 2];
    }
    return { saved, restore() {
        for (let j = 0; j < vertices.length; j++) {
            const i = 3 * vertices[j];
            array[i] = saved[3 * j];
            array[i + 1] = saved[3 * j + 1];
            array[i + 2] = saved[3 * j + 2];
        }
        attribute.needsUpdate = true;
    } };
}

function saveTerrain(geometry: BufferGeometry, perimeter: number[], surfaceCount: number, metadata?: { terrainGridWidth?: number; terrainSurfaceNormals?: number }) {
    const bounds = geometry.boundingBox?.clone() ?? null;
    const sphere = geometry.boundingSphere?.clone() ?? null;
    let restoreBuffers: () => void, saveBoundaryNormals: ((vertices: ArrayLike<number>) => void) | undefined;
    if (metadata?.terrainGridWidth) {
        const { position, normal } = geometry.attributes;
        const skirts = Array.from({ length: 2 * perimeter.length }, (_, i) => surfaceCount + i);
        const positions = saveVertices(position as TerrainAttribute, [...perimeter, ...skirts]);
        nativeEdges.set(geometry, positions.saved.subarray(0, 3 * perimeter.length));
        let restoreNormal, restoreBoundaryNormals: () => void;
        if (normal && metadata.terrainSurfaceNormals) {
            restoreNormal = saveVertices(normal as TerrainAttribute, [...perimeter, ...skirts]).restore;
            saveBoundaryNormals = (vertices) => {
                restoreBoundaryNormals = saveVertices(normal as TerrainAttribute, vertices).restore;
            };
        } else if (normal) {
            const saved = (normal as TerrainAttribute).array.slice();
            restoreNormal = () => {
                (normal as TerrainAttribute).array.set(saved);
                normal.needsUpdate = true;
            };
        } else {
            restoreNormal = () => geometry.deleteAttribute("normal");
        }
        restoreBuffers = () => {
            positions.restore();
            restoreBoundaryNormals?.();
            restoreNormal();
        };
    } else {
        const attributes = { ...geometry.attributes };
        nativeEdges.set(geometry, saveVertices(attributes.position as TerrainAttribute, perimeter).saved);
        const index = geometry.index;
        const groupCount = geometry.groups[0]?.count;
        const attributeMetadata = geometry.userData.attributeMetadata;
        restoreBuffers = () => {
            geometry.dispose();
            geometry.attributes = attributes;
            geometry.setIndex(index);
            if (geometry.groups[0]) geometry.groups[0].count = groupCount!;
            if (attributeMetadata) geometry.userData.attributeMetadata = attributeMetadata;
            else delete geometry.userData.attributeMetadata;
        };
    }
    return {
        saveBoundaryNormals,
        restore() {
            nativeEdges.delete(geometry);
            restoreBuffers();
            geometry.boundingBox = bounds;
            geometry.boundingSphere = sphere;
        }
    };
}

function create(THREE: Pick<typeof import("three"), "BufferGeometry" | "Box3" | "BufferAttribute" | "Matrix3" | "Matrix4" | "Sphere" | "Vector3">, dataSource: DataSource, transition: ReturnType<typeof createTerrainTransitions> | undefined, requestFrame?: () => void) {
    const moving = new Map<BoundaryNode, { from: Vector3; speed?: number }>(),
        patched = new Set<TerrainRecord>();
    const records = new WeakMap<BufferGeometry, TerrainRecord>();
    let topology: ReturnType<typeof createTopology> | undefined;
    function restore(t: TerrainRecord) {
        if (records.get(t.geometry) !== t) return;
        t.restore();
        records.delete(t.geometry);
        t.tile.invalidateResourceInfo?.();
    }
    function clear() {
        moving.clear();
        for (const t of patched) releaseEdgeFaces(t);
        patched.clear();
        transition?.([], false);
        if (topology) {
            for (const t of topology.active) restore(t);
            topology.clear();
            topology = undefined;
        }
    }
    return function reconcile(entries: readonly DataSourceTileList[]) {
        const entry = entries.find((e) => e.dataSource === dataSource);
        if (!entry) return clear();
        const tiles: TerrainRecord[] = [];
        for (const tile of entry.renderedTiles.values()) {
            for (const object of tile.objects) {
                const mesh = object as Mesh;
                if (!mesh.isMesh) continue;
                const geometry = nativeGeometry(mesh.geometry);
                const metadata = geometry.userData?.attributeMetadata?.position;
                let position = geometry.attributes.position as TerrainAttribute;
                if ((!mesh.userData.terrainSurface && !metadata?.terrainGridWidth) ||
                    !geometry.index || !position?.array) continue;
                let t = records.get(geometry);
                if (!t || t.mesh !== mesh || t.position !== position) {
                    const grid = gridWidth(geometry);
                    const width = metadata?.terrainEdgeWidth ?? grid;
                    if (!Number.isInteger(width) || width < 2 || !Number.isInteger(grid) || grid < 2) continue;
                    const matrix = tile.localTangentSpace
                        ? tile.boundingBox.getRotationMatrix().clone()
                        : new THREE.Matrix4();
                    matrix.setPosition(tile.center);
                    const n = width - 1;
                    const logicalPerimeter = perimeterIndices(width);
                    const surfaceCount = metadata?.terrainSurfaceCount ?? grid * grid;
                    const perimeter = metadata?.terrainSurfaceCount
                        ? logicalPerimeter.map((_, j) => j)
                        : logicalPerimeter;
                    if (metadata?.terrainGridWidth
                        ? position.count < surfaceCount + 2 * perimeter.length || geometry.index.count < 12 * perimeter.length
                        : position.count !== surfaceCount) continue;
                    const native = saveTerrain(geometry, perimeter, surfaceCount, metadata);
                    prepareTerrainGrid(THREE, geometry, width, perimeter);
                    position = geometry.attributes.position as TerrainAttribute;
                    // Only border vertices are stitched. Keep their decoded world positions
                    // and raw surface normals so repeated exchanges never accumulate edits.
                    const original = new Float64Array(perimeter.length * 3);
                    const vector = new THREE.Vector3();
                    perimeter.forEach((idx, j) => {
                        vector
                            .fromBufferAttribute(position, idx)
                            .applyMatrix4(matrix)
                            .toArray(original, j * 3);
                    });
                    t = {
                        mesh,
                        tile,
                        geometry,
                        position,
                        width,
                        matrix,
                        original,
                        perimeter,
                        logicalPerimeter,
                        surfaceCount,
                        ...native,
                        surfaceNormals: new Float64Array(original.length),
                        inverse: matrix.clone().invert(),
                        inverseRotation: new THREE.Matrix3().setFromMatrix4(
                            matrix.clone().invert()
                        ),
                        z: tile.tileKey.level,
                        density: n * 2 ** tile.tileKey.level,
                        x: tile.tileKey.column,
                        y: tile.tileKey.row,
                        changedEdges: 0,
                        surfaceChanged: false,
                        normalChanged: false
                    };
                    records.set(geometry, t);
                }
                tiles.push(t);
            }
        }
        if (!tiles.length) return clear();
        const same =
            topology &&
            tiles.length === topology.active.size &&
            tiles.every(t => topology!.active.has(t));
        if (same && !moving.size) {
            transition?.(tiles, true);
            return;
        }
        const retained = same ? topology!.active : new Set<TerrainRecord>(topology?.active);
        // Keep a common integer lattice for mixed resolutions and all quadtree levels.
        if (!same && (!topology || tiles.some(t => topology!.worldWidth % t.density !== 0))) {
            const maxLevel = Math.max(...tiles.map(t => t.z));
            const worldWidth = Math.max(...tiles.map(t => t.width - 1)) * 2 ** maxLevel;
            topology?.clear();
            moving.clear();
            topology = createTopology(worldWidth);
        }
        for (const t of tiles) {
            t.changedEdges = 0;
            t.surfaceChanged = !t.prepared;
            t.normalChanged = !t.prepared;
        }
        const dirty = same ? new Set<BoundaryNode>() : topology!.update(new Set(tiles));
        // Seed from a mesh present on both frames. On a reversal its current
        // buffer already contains the position shared by the previous cover.
        if (requestFrame) {
            for (const node of dirty) {
                if (moving.has(node)) continue;
                for (const ref of node.refs) {
                    if (ref.t.z < 9 || !retained.has(ref.t)) continue;
                    const from = new THREE.Vector3()
                        .fromBufferAttribute(ref.t.position, ref.i)
                        .applyMatrix4(ref.t.matrix);
                    moving.set(node, { from });
                    break;
                }
            }
            for (const node of moving.keys()) {
                if (node.refs.size) dirty.add(node);
                else moving.delete(node);
            }
        }
        invalidate(dirty, "world");
        const split = new Map<TerrainRecord, Set<BoundarySegment>>();
        const vector = new THREE.Vector3();
        function resolve(node: BoundaryNode, field: "world" | "normal", read: (ref: BoundaryRef) => Vector3): Vector3 {
            if (node[field]) return node[field]!;
            let value;
            if (node.constraint) {
                const [a, b, f] = node.constraint;
                value = resolve(a, field, read)
                    .clone()
                    .lerp(resolve(b, field, read), f);
            } else {
                value = new THREE.Vector3();
                let count = 0;
                for (const ref of node.refs)
                    if (ref.t.density === node.density) {
                        value.add(read(ref));
                        count++;
                    }
                value.multiplyScalar(1 / count);
            }
            // Do not normalize interpolated normals: the fine edge must interpolate
            // the same vectors as the coarse triangle, including their lengths.
            if (field === "normal" && !node.constraint) value.normalize();
            if (field === "world" && moving.has(node)) {
                const blend = moving.get(node)!;
                const distance = blend.from.distanceTo(value);
                // Follow the same 45-frame motion budget as terrain refinement.
                // A new neighbour can change the destination during the blend.
                blend.speed = Math.max(blend.speed ?? 0, distance / 45);
                let step = blend.speed;
                for (const ref of node.refs) {
                    const morph = ref.t.geometry.userData.terrainTransition;
                    if (morph) step = Math.min(step, (morph.max - morph.min) * morph.scale / 45);
                }
                step = Math.max(0.01, step);
                if (distance <= step) moving.delete(node);
                else {
                    blend.from.lerp(value, step / distance);
                    value.copy(blend.from);
                    if (node.segment && node.edgeFraction! > 0 && node.edgeFraction! < 1) {
                        const tile = node.segment.tile;
                        if (!split.has(tile)) split.set(tile, new Set<BoundarySegment>());
                        split.get(tile)!.add(node.segment);
                    }
                }
            }
            node[field] = value;
            return value;
        }
        const differs = (attribute: BufferAttribute, i: number, v: import("three").Vector3) =>
            Math.fround(v.x) !== attribute.getX(i) ||
            Math.fround(v.y) !== attribute.getY(i) ||
            Math.fround(v.z) !== attribute.getZ(i);
        for (const node of dirty) {
            const value = resolve(node, "world", ({ t, j }) => vector.fromArray(t.original, 3 * j));
            for (const { t, i, j } of node.refs) {
                vector.copy(value).applyMatrix4(t.inverse);
                if (differs(t.position, i, vector)) {
                    t.position.setXYZ(i, vector.x, vector.y, vector.z);
                    t.changedEdges |= edgeMask(j, t.perimeter.length);
                    t.surfaceChanged = true;
                }
            }
        }
        const dirtyNormals = new Set<BoundaryNode>(dirty);
        for (const t of tiles) {
            if (!t.surfaceChanged) continue;
            t.position.needsUpdate = true;
            const index = t.geometry.index!.array as Uint16Array | Uint32Array;
            const end = index.length - 12 * t.perimeter.length;
            let normal = t.geometry.attributes.normal as BufferAttribute;
            if (
                !t.prepared &&
                (!normal || !t.geometry.userData.attributeMetadata?.position?.terrainSurfaceNormals)
            ) {
                const values = surfaceNormals(
                    t.position.array,
                    index,
                    t.surfaceCount,
                    end,
                    normal?.array as Float32Array | Int16Array | undefined
                );
                if (!normal) {
                    normal = new THREE.BufferAttribute(values, 3);
                    t.geometry.setAttribute("normal", normal);
                }
            } else if (t.changedEdges) {
                if (!t.normalPlan) {
                    t.normalPlan = boundaryFaces(index, t.surfaceCount, end, t.perimeter);
                    t.saveBoundaryNormals?.(t.normalPlan.vertices);
                }
                refreshBoundaryNormals(t.position.array, index, normal.array as Float32Array | Int16Array, t.normalPlan, t.changedEdges);
            }
            t.normalChanged = true;
            t.perimeter.forEach((i, j) => {
                if (t.prepared && !(t.normalPlan!.perimeterMasks[j] & t.changedEdges)) return;
                vector
                    .fromBufferAttribute(normal, i)
                    .transformDirection(t.matrix)
                    .toArray(t.surfaceNormals, j * 3);
                dirtyNormals.add(t.refs![j].node);
            });
        }
        invalidate(dirtyNormals, "normal");
        for (const node of dirtyNormals) {
            const value = resolve(node, "normal", ({ t, j }) =>
                vector.fromArray(t.surfaceNormals, 3 * j)
            );
            for (const { t, i } of node.refs) {
                vector.copy(value).applyMatrix3(t.inverseRotation);
                const normal = t.geometry.attributes.normal as BufferAttribute;
                const changed = normal.normalized
                    ? Math.round(32767 * vector.x) !== normal.array[3 * i] ||
                      Math.round(32767 * vector.y) !== normal.array[3 * i + 1] ||
                      Math.round(32767 * vector.z) !== normal.array[3 * i + 2]
                    : differs(normal, i, vector);
                if (changed) {
                    normal.setXYZ(i, vector.x, vector.y, vector.z);
                    t.normalChanged = true;
                }
            }
        }
        // A short radial skirt covers subpixel cracks from Float32 roundoff and
        // T-junction rasterization. It is not used to hide mismatched elevations.
        for (const t of tiles) {
            if (!t.surfaceChanged && !t.normalChanged) continue;
            if (t.normalChanged) t.geometry.attributes.normal.needsUpdate = true;
            const normal = t.geometry.attributes.normal as BufferAttribute;
            const first = t.surfaceCount;
            for (let j = 0; j < t.perimeter.length; j++) {
                const i = t.perimeter[j],
                    top = first + 2 * j;
                if (!t.prepared || (t.changedEdges & edgeMask(j, t.perimeter.length))) {
                    vector.fromBufferAttribute(t.position, i);
                    if (t.prepared) t.geometry.boundingBox!.expandByPoint(vector);
                    t.position.setXYZ(top, vector.x, vector.y, vector.z);
                    vector.applyMatrix4(t.matrix);
                    vector.multiplyScalar(1 - 10 / (vector.length() || 1)).applyMatrix4(t.inverse);
                    if (t.prepared) t.geometry.boundingBox!.expandByPoint(vector);
                    t.position.setXYZ(top + 1, vector.x, vector.y, vector.z);
                }
                vector.fromBufferAttribute(normal, i);
                normal.setXYZ(top, vector.x, vector.y, vector.z);
                normal.setXYZ(top + 1, vector.x, vector.y, vector.z);
            }
            if (t.surfaceChanged) {
                // Terrain culls by its geographic tile bounds. The enclosing local
                // sphere also covers the skirts and costs no second vertex scan.
                if (!t.prepared) t.geometry.computeBoundingBox();
                t.geometry.boundingBox!.getBoundingSphere(
                    (t.geometry.boundingSphere ??= new THREE.Sphere())
                );
            }
            t.prepared = true;
        }
        transition?.(tiles, !!same);
        for (const t of patched)
            if (!split.has(t)) {
                releaseEdgeFaces(t);
                patched.delete(t);
            }
        for (const [t, segments] of split) {
            patchEdgeFaces(THREE, t, segments);
            patched.add(t);
        }
        if (!same) {
            for (const t of retained) {
                if (!topology!.active.has(t)) restore(t);
            }
        }
        if (moving.size) requestFrame?.();
    };
}

export { create };
