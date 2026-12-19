import type { MapView, Tile } from "@xyzmaps/harp-mapview";
import type { BufferAttribute, BufferGeometry, Material, Mesh, ShaderMaterial } from "three";
import type { TerrainRecord, TerrainRetreat, TerrainSource, TerrainArray, TerrainAttribute } from "./terrain-record.ts";
import type { TerrainSurface } from "./terrain-sample.ts";
// The opaque child borrows the shape of the terrain that occupied its footprint.
// The native positions and reconciled shared perimeter stay available for exact
// final rendering. A signed vertex offset supplies the temporary interior shape.
import { samplePosition, terrainTopology } from "./terrain-sample.ts";
import { nativeGeometry } from "./terrain-edge-faces.ts";
import { gridWidth, terrainPositionMetadata } from "./terrain-grid.ts";

interface TransitionTask {
    scale: number;
    sourceGeometry?: BufferGeometry;
    redirect?: {
        from: Float32Array;
        to: TerrainArray;
        fromNormals?: Int8Array;
        toNormals?: TerrainArray;
        lastRemaining?: number;
    };
    phase: number;
    time: number;
    duration: number;
    maxStep: number;
}
const tileId = (level: number, column: number, row: number) => 4 ** level + row * 2 ** level + column;
const retreatTargets = new WeakMap<Mesh, TerrainRetreat>();
const probes = [0.15, 0.5, 0.85];
function setTerrainRetreat(mesh: Mesh<BufferGeometry, Material | Material[]>, target?: TerrainRetreat) {
    if (target) retreatTargets.set(mesh, target);
    else retreatTargets.delete(mesh);
}
function createTerrainTransitions(THREE: Pick<typeof import("three"), "BufferGeometry" | "Box3" | "BufferAttribute" | "Matrix3" | "Matrix4" | "Sphere" | "Vector3">, map: MapView, vertexBudget: number, options?: { canStart?: () => boolean; onBudgetExceeded?: (mesh: Mesh) => void; }) {
    const active = new Map<TerrainRecord, TransitionTask>(),
        point = { x: 0, y: 0, z: 0 },
        sourceNormal = new Float64Array(3);
    let previous = new Map<number, TerrainRecord>();
    function surface(tile: TerrainSource): TerrainSurface {
        const source: TerrainSurface = (tile.transitionSurface ??= {
            positions: tile.position.array,
            normals: (tile.geometry.attributes.normal as BufferAttribute | undefined)?.array,
            normalScale: (tile.geometry.attributes.normal as BufferAttribute | undefined)?.array instanceof Int16Array ? 1 / 32767 : 1,
            topology: terrainTopology(tile.geometry),
            diagonal: terrainPositionMetadata(tile.geometry)?.terrainDiagonal,
            width: gridWidth(tile.geometry)
        });
        source.morph = tile.geometry.userData.terrainTransition;
        return source;
    }
    function ancestorHeight(tile: TerrainRecord, ancestor: TerrainSource) {
        const from = ancestor.matrix.elements,
            to = tile.matrix.elements;
        const x = to[8],
            y = to[9],
            z = to[10];
        const a = x * from[0] + y * from[1] + z * from[2];
        const b = x * from[4] + y * from[5] + z * from[6];
        const c = x * from[8] + y * from[9] + z * from[10];
        const offset = (from[12] - to[12]) * x + (from[13] - to[13]) * y + (from[14] - to[14]) * z;
        const scale = 2 ** (ancestor.z - tile.z);
        const left = tile.x * scale - ancestor.x,
            top = tile.y * scale - ancestor.y;
        const src = surface(ancestor);
        const rotation = new THREE.Matrix3()
            .setFromMatrix4(ancestor.matrix)
            .premultiply(tile.inverseRotation).elements;
        return (u: number, v: number, normal?: Float64Array | number[]) => {
            samplePosition(src, left + u * scale, top + v * scale, point, normal);
            if (normal) {
                const nx = normal[0], ny = normal[1], nz = normal[2];
                normal[0] = rotation[0] * nx + rotation[3] * ny + rotation[6] * nz;
                normal[1] = rotation[1] * nx + rotation[4] * ny + rotation[7] * nz;
                normal[2] = rotation[2] * nx + rotation[5] * ny + rotation[8] * nz;
            }
            return a * point.x + b * point.y + c * point.z + offset;
        };
    }
    const retreatSources = new WeakMap<BufferGeometry, TerrainSource>();
    function retreatSurface(parent: Tile) {
        const mesh = parent.objects[0] as Mesh | undefined;
        if (!mesh?.geometry?.attributes.position) return;
        let record = retreatSources.get(mesh.geometry);
        if (!record) {
            const key = parent.tileKey;
            record = {
                z: key.level, x: key.column, y: key.row,
                geometry: mesh.geometry, position: mesh.geometry.attributes.position as TerrainAttribute,
                matrix: parent.boundingBox.getRotationMatrix().setPosition(parent.center)
            };
            retreatSources.set(mesh.geometry, record);
        }
        return record;
    }
    function candidate(tile: TerrainRecord, retreat: Tile | undefined, interrupted: boolean | undefined) {
        if (
            options?.canStart?.() === false ||
            tile.z < 9 ||
            tile.surfaceCount > vertexBudget ||
            !(tile.mesh.material as ShaderMaterial).uniforms?.terrainSourceScale
        )
            return;
        let { z, x, y } = tile;
        let ancestor: TerrainSource | undefined;
        if (retreat) ancestor = retreatSurface(retreat);
        while (!retreat && z >= 0) {
            ancestor = previous.get(tileId(z, x, y));
            if (ancestor) break;
            z--;
            x = Math.floor(x / 2);
            y = Math.floor(y / 2);
        }
        if (!ancestor || ancestor === tile) return;
        const height = ancestorHeight(tile, ancestor),
            src = surface(tile);
        const near = Math.max(20, tile.tile.boundingBox.distanceToPoint(map.camera.position));
        // Match the native drawing buffer used by the terrain selector, including
        // display scaling. The temporary navigation render target can change mid-blend.
        const heightPx = map.canvas.height || map.canvas.clientHeight;
        const focal = (heightPx * map.camera.projectionMatrix.elements[5]) / 2;
        let max = 0;
        for (const v of probes)
            for (const u of probes) {
                const prior = height(u, v);
                max = Math.max(max, Math.abs(prior - samplePosition(src, u, v, point).z));
            }
        // Probe the actual high and low interior vertices as well. A narrow ridge
        // can pass between all nine regular samples yet move the skyline.
        if (!tile.reliefExtrema) {
            const uv = tile.geometry.attributes.uv as BufferAttribute;
            let low = Infinity, high = -Infinity, bottom = -1, top = -1;
            for (let i = 0; i < tile.surfaceCount; i++) {
                const z = tile.position.getZ(i);
                if (z >= low && z <= high) continue;
                const u = uv.getX(i), v = uv.getY(i);
                if (u <= 0 || u >= 1 || v <= 0 || v >= 1) continue;
                if (z < low) { low = z; bottom = i; }
                if (z > high) { high = z; top = i; }
            }
            tile.reliefExtrema = bottom < 0 ? [] : [bottom, top];
        }
        for (const i of tile.reliefExtrema) {
            const uv = tile.geometry.attributes.uv as BufferAttribute;
            max = Math.max(max, Math.abs(height(uv.getX(i), 1 - uv.getY(i)) - tile.position.getZ(i)));
        }
        const pixels = (max * focal) / near;
        if (!interrupted && !(pixels >= 0.7)) return;
        const extent =
            (tile.tile.boundingBox.extents.length() * focal) / (near * heightPx);
        return {
            tile, height, pixels, retreat, sourceGeometry: nativeGeometry(ancestor.geometry), interrupted,
            hasNormals: !!surface(ancestor).normals,
            priority: pixels * Math.max(0.05, Math.min(2, extent))
        };
    }
    function start({ tile, height, pixels, retreat, hasNormals, sourceGeometry, interrupted }: NonNullable<ReturnType<typeof candidate>>, now: number) {
        const g = tile.geometry,
            uv = g.attributes.uv as BufferAttribute;
        const values = tile.position.array,
            cells = gridWidth(g) - 1;
        const offsets = new Float32Array(tile.surfaceCount);
        const native = surface(tile);
        const shade = hasNormals && native.normals && (tile.mesh.material as ShaderMaterial).uniforms.terrainNormalMix;
        let normalAttribute = g.attributes.terrainSourceNormal;
        if (shade && (!normalAttribute || normalAttribute.count !== tile.position.count)) {
            normalAttribute = new THREE.BufferAttribute(new Int8Array(3 * tile.position.count), 3, true);
            g.setAttribute("terrainSourceNormal", normalAttribute);
            tile.tile.invalidateResourceInfo();
        }
        const normalDelta = shade ? (normalAttribute as TerrainAttribute).array : undefined;
        // Only a redirect to a different surface needs two displacement fields.
        const prior = interrupted && g.userData.terrainTransition;
        const from = prior && Float32Array.from(prior.delta as ArrayLike<number>, n => n * prior.factor);
        const fromNormals = prior && normalDelta && Int8Array.from(normalDelta as ArrayLike<number>,
            n => Math.round(n * (prior.normalFactor || 0) * 63.5));
        // Boundary and skirt entries remain zero, matching the reconciled native seams.
        let amplitude = 0;
        for (let i = 0; i < offsets.length; i++) {
            const u = Math.round(cells * uv.getX(i)) / cells,
                v = Math.round(cells * (1 - uv.getY(i))) / cells;
            // The seam graph already reconciled the exact shared edge, including
            // mixed levels and neighbors that refine at different times.
            const edge = Math.min(1, 64 * Math.min(u, v, 1 - u, 1 - v));
            if (edge <= 0) continue;
            offsets[i] = edge * (height(u, v, shade ? sourceNormal : undefined) - values[3 * i + 2]);
            if (normalDelta) {
                // Signed unit normals differ by at most two on each axis.
                for (let axis = 0; axis < 3; axis++) {
                    const index = 3 * i + axis;
                    const difference = sourceNormal[axis] - native.normals![index] * native.normalScale!;
                    normalDelta[index] = Math.max(-127, Math.min(127, Math.round(difference * edge * 63.5)));
                }
            }
            amplitude = Math.max(amplitude, Math.abs(offsets[i]), from ? Math.abs(from[i]) : 0);
        }
        if (!(amplitude > 0) && !prior) return;
        let attribute = g.attributes.terrainSourceOffset;
        if (!attribute || attribute.count !== tile.position.count) {
            attribute = new THREE.BufferAttribute(new Int16Array(tile.position.count), 1, true);
            g.setAttribute("terrainSourceOffset", attribute);
            tile.tile.invalidateResourceInfo();
        }
        const scale = (amplitude || 1) / 32767;
        const delta = (attribute as TerrainAttribute).array;
        let min = 0,
            max = 0;
        for (let i = 0; i < offsets.length; i++) {
            const n = Math.round(offsets[i] / scale);
            delta[i] = n;
            const old = from ? Math.round(from[i] / scale) : n;
            min = Math.min(min, n, old);
            max = Math.max(max, n, old);
        }
        attribute.needsUpdate = true;
        if (normalDelta) normalAttribute.needsUpdate = true;
        g.userData.terrainTransition = { delta, min, max, scale, factor: scale, normalDelta, normalFactor: 0 };
        const redirect = from && {
            from, to: delta.slice(), fromNormals, toNormals: normalDelta?.slice()
        };
        active.set(tile, { scale, sourceGeometry, redirect, phase: retreat ? 0 : 1, time: now,
            duration: retreat ? 300 : Math.min(450, 170 + pixels * 2),
            // Limit progress per rendered frame. A late frame at 4K can otherwise
            // move a near ridge through most of the blend in one presentation.
            maxStep: 1 / Math.min(45, Math.max(6, Math.ceil((map.canvas.height || map.canvas.clientHeight) / 100), Math.ceil(pixels / 2))) });
    }
    return function transition(tiles: TerrainRecord[], same: boolean, now = performance.now()) {
        // The draw cover may stay identical when a downgrade begins or reverses.
        const changedDirection = tiles.some((t) => t.retreat !== retreatTargets.get(t.mesh));
        if (same && !active.size && !changedDirection) return;
        if (!same || changedDirection) {
            const next = new Map<number, TerrainRecord>(),
                candidates = [];
            // Outgoing surfaces still supply the starting shape, but only
            // transitions in the new draw list spend this frame's budget.
            let activeVertices = 0;
            for (const t of tiles) {
                const id = tileId(t.z, t.x, t.y);
                next.set(id, t);
                const retreat = retreatTargets.get(t.mesh);
                const changed = t.retreat !== retreat;
                t.retreat = retreat;
                const task = active.get(t);
                if (task) activeVertices += t.surfaceCount;
                const parentGeometry = (retreat?.parent.objects[0] as Mesh | undefined)?.geometry;
                const redirected = task && changed && retreat && task.sourceGeometry !== (parentGeometry && nativeGeometry(parentGeometry));
                if (task && !redirected) {
                    if (changed && !retreat && task.redirect) {
                        // The live attributes already hold the displayed offsets; fade them to native.
                        task.redirect = undefined;
                        task.sourceGeometry = undefined;
                        task.phase = 1;
                        task.time = now;
                    }
                    continue;
                }
                if (previous.get(id) === t && !(changed && retreat)) continue;
                const pick = candidate(t, retreat?.parent, !!redirected);
                if (pick) candidates.push(pick);
            }
            candidates.sort((a, b) => b.priority - a.priority);
            for (const c of candidates) {
                if (!c.interrupted && activeVertices + c.tile.surfaceCount > vertexBudget) {
                    options?.onBudgetExceeded?.(c.tile.mesh);
                    continue;
                }
                start(c, now);
                if (!c.interrupted && active.has(c.tile)) activeVertices += c.tile.surfaceCount;
            }
            previous = next;
        }
        for (const [t, task] of active) {
            const visible = previous.get(tileId(t.z, t.x, t.y)) === t;
            const retreat = visible && retreatTargets.get(t.mesh);
            const since = retreat ? Math.max(task.time, retreat.start) : task.time;
            const step = Math.min(task.maxStep, Math.max(0, now - since) / (retreat ? 300 : task.duration));
            task.time = now;
            task.phase = visible ? Math.max(0, Math.min(1, task.phase + (retreat ? step : -step))) : 0;
            const remaining = task.phase * task.phase * (3 - 2 * task.phase);
            const blend = task.redirect;
            const weight = blend && visible ? 1 : remaining;
            const factor = weight * task.scale;
            const morph = t.geometry.userData.terrainTransition;
            if (blend && visible && blend.lastRemaining !== remaining) {
                blend.lastRemaining = remaining;
                for (let i = 0; i < t.surfaceCount; i++) {
                    const a = blend.from[i] / task.scale;
                    morph.delta[i] = Math.round(a + remaining * (blend.to[i] - a));
                }
                t.geometry.attributes.terrainSourceOffset.needsUpdate = true;
                if (blend.fromNormals) {
                    for (let i = 0; i < blend.fromNormals.length; i++) {
                        const a = blend.fromNormals[i];
                        morph.normalDelta[i] = Math.round(a + remaining * (blend.toNormals![i] - a));
                    }
                    t.geometry.attributes.terrainSourceNormal.needsUpdate = true;
                }
            }
            morph.retiring = !!retreat;
            morph.atParent = !!retreat && task.phase === 1;
            if (morph.normalDelta) {
                (t.mesh.material as ShaderMaterial).uniforms.terrainNormalMix.value = 2 * weight;
                morph.normalFactor = 2 * weight / 127;
            }
            (t.mesh.material as ShaderMaterial).uniforms.terrainSourceScale.value = 32767 * factor;
            t.geometry.userData.terrainTransition.factor = factor;
            if (task.phase === 0 && !retreat) {
                t.retreat = undefined;
                delete t.geometry.userData.terrainTransition;
                if (t.transitionSurface) t.transitionSurface.morph = undefined;
                active.delete(t);
            }
        }
        if (active.size) map.update();
    };
}
export { createTerrainTransitions, setTerrainRetreat };
