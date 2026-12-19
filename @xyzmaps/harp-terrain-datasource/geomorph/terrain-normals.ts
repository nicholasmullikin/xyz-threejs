// Terrain normals are area-weighted face normals in the tile's tangent space.
// Skirts use copies of the surface normals and do not contribute to its lighting.
function accumulate(positions: ArrayLike<number>, index: Uint16Array | Uint32Array, offset: number, normal: Float32Array<ArrayBuffer>, mask: number) {
    const a = 3 * index[offset],
        b = 3 * index[offset + 1],
        c = 3 * index[offset + 2];
    const x = positions[c] - positions[b],
        y = positions[c + 1] - positions[b + 1],
        z = positions[c + 2] - positions[b + 2];
    const u = positions[a] - positions[b],
        v = positions[a + 1] - positions[b + 1],
        w = positions[a + 2] - positions[b + 2];
    const nx = y * w - z * v,
        ny = z * u - x * w,
        nz = x * v - y * u;
    if (mask & 1) {
        normal[a] += nx;
        normal[a + 1] += ny;
        normal[a + 2] += nz;
    }
    if (mask & 2) {
        normal[b] += nx;
        normal[b + 1] += ny;
        normal[b + 2] += nz;
    }
    if (mask & 4) {
        normal[c] += nx;
        normal[c + 1] += ny;
        normal[c + 2] += nz;
    }
}

// Each worker and the main thread reuse one bounded accumulator for packed
// normals. A seam refresh clears and writes only the vertices in its plan.
let scratch = new Float32Array(0);
function accumulator(length: number) {
    if (scratch.length < length) scratch = new Float32Array(length);
    return scratch;
}

function normalize(normal: Float32Array, i: number, output: Float32Array | Int16Array = normal, scale = 1) {
    const x = normal[i],
        y = normal[i + 1],
        z = normal[i + 2];
    const inverse = 1 / (Math.sqrt(x * x + y * y + z * z) || 1);
    if (scale === 1) {
        output[i] = x * inverse;
        output[i + 1] = y * inverse;
        output[i + 2] = z * inverse;
    } else {
        output[i] = Math.round(x * inverse * scale);
        output[i + 1] = Math.round(y * inverse * scale);
        output[i + 2] = Math.round(z * inverse * scale);
    }
}

function surfaceNormals(positions: ArrayLike<number>, index: Uint16Array | Uint32Array, surfaceCount: number, end: number, existing?: Int16Array | Float32Array) {
    const output = existing ?? new Float32Array(positions.length);
    const packed = output instanceof Int16Array;
    const sums = packed ? accumulator(3 * surfaceCount) : output;
    if (existing) sums.fill(0, 0, 3 * surfaceCount);
    for (let i = 0; i < end; i += 3) accumulate(positions, index, i, sums, 7);
    for (let i = 0; i < 3 * surfaceCount; i += 3) normalize(sums, i, output, packed ? 32767 : 1);
    return output;
}

// One bit per half-side, following the ordered perimeter around the mesh.
function edgeMask(j: number, length: number) {
    return 1 << Math.floor(8 * j / length);
}

// Keep one immutable plan per common grid size. Equal triangle counts alone
// cannot identify alternating diagonals or the order of vertices on a seam.
const grids = new Map<number, { index: Uint16Array | Uint32Array; perimeter: number[]; plan: ReturnType<typeof buildPlan> }>();
function matches(source: ArrayLike<number>, expected: ArrayLike<number>) {
    for (let i = 0; i < expected.length; i++) if (source[i] !== expected[i]) return false;
    return true;
}
function boundaryFaces(index: Uint16Array | Uint32Array, surfaceCount: number, end: number, perimeter: number[]) {
    const cells = perimeter.length / 4;
    if (cells > 64 || (cells & (cells - 1)) || surfaceCount !== (cells + 1) ** 2 ||
        end !== 6 * cells * cells) {
        return buildPlan(index, surfaceCount, end, perimeter);
    }
    const grid = grids.get(cells);
    if (grid && matches(index, grid.index) && matches(perimeter, grid.perimeter)) return grid.plan;
    const plan = buildPlan(index, surfaceCount, end, perimeter);
    grids.set(cells, { index: index.slice(0, end), perimeter: perimeter.slice(), plan });
    return plan;
}

// When a seam moves, only the corners of triangles touching that seam change
// normal. Include every incident triangle at those corners to preserve the exact
// area weighting, including triangles one ring farther into the tile.
function buildPlan(index: Uint16Array | Uint32Array, surfaceCount: number, end: number, perimeter: number[]) {
    const edge = new Uint8Array(surfaceCount);
    for (let j = 0; j < perimeter.length; j++) edge[perimeter[j]] = edgeMask(j, perimeter.length);
    const affected = new Uint8Array(surfaceCount);
    for (let i = 0; i < end; i += 3) {
        const a = index[i],
            b = index[i + 1],
            c = index[i + 2];
        const mask = edge[a] | edge[b] | edge[c];
        affected[a] |= mask;
        affected[b] |= mask;
        affected[c] |= mask;
    }
    const vertices = [],
        faces = [],
        faceMasks = [];
    for (let i = 0; i < affected.length; i++) if (affected[i]) vertices.push(i);
    for (let i = 0; i < end; i += 3) {
        const a = affected[index[i]], b = affected[index[i + 1]], c = affected[index[i + 2]];
        if (a || b || c) {
            faces.push(i);
            faceMasks.push(a, b, c);
        }
    }
    function masks(indices: number[]) {
        const result = new Uint8Array(indices.length);
        for (let i = 0; i < indices.length; i++) result[i] = affected[indices[i]];
        return result;
    }
    return {
        vertices: surfaceCount <= 65536 ? Uint16Array.from(vertices) : Uint32Array.from(vertices),
        faces: Uint32Array.from(faces),
        faceMasks: Uint8Array.from(faceMasks),
        vertexMasks: masks(vertices),
        perimeterMasks: masks(perimeter)
    };
}

function refreshBoundaryNormals(positions: ArrayLike<number>, index: Uint16Array | Uint32Array, normals: Float32Array | Int16Array, plan: ReturnType<typeof buildPlan>, dirty = 255) {
    const { vertices, faces, faceMasks, vertexMasks } = plan;
    const sums = accumulator(3 * (1 + vertices[vertices.length - 1]));
    const scale = normals instanceof Int16Array ? 32767 : 1;
    for (let j = 0; j < vertices.length; j++) {
        if (!(vertexMasks[j] & dirty)) continue;
        const i = 3 * vertices[j];
        sums[i] = sums[i + 1] = sums[i + 2] = 0;
    }
    for (let j = 0; j < faces.length; j++) {
        const i = 3 * j;
        const mask = (faceMasks[i] & dirty ? 1 : 0) |
            (faceMasks[i + 1] & dirty ? 2 : 0) |
            (faceMasks[i + 2] & dirty ? 4 : 0);
        if (mask) accumulate(positions, index, faces[j], sums, mask);
    }
    for (let j = 0; j < vertices.length; j++)
        if (vertexMasks[j] & dirty) normalize(sums, 3 * vertices[j], normals, scale);
}
export { edgeMask, surfaceNormals, boundaryFaces, refreshBoundaryNormals };
