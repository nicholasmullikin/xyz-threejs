const { example, terrainRequire, sourceRequire: packageRequire } = require("./lib/earth-source.cts")
const test = (require("node:test") as typeof import("node:test"))
const assert: typeof import("node:assert/strict") = require("node:assert/strict")
const THREE = require("three")
const { create } = terrainRequire("./continuity.ts")
const { createTerrainGeomorph, setTerrainRetreat, sampleNativeTerrain } = packageRequire("@xyzmaps/harp-terrain-datasource/geomorph/index.ts")
const W = 64,
  N = W - 1
function tile(z: number, x: number, y: number, W = 64) {
  const N = W - 1
  const center = new THREE.Vector3(x! * 10, y! * 10, 17)
  const rotation = new THREE.Matrix4().makeRotationX(0.37)
  const frame = rotation.clone().setPosition(center),
    inverse = frame.clone().invert()
  const points = [],
    index = []
  for (let r = 0; r < W; r++)
    for (let c = 0; c < W; c++) {
      const wx = (x! + c / N) / 2 ** z,
        wy = (y! + r / N) / 2 ** z
      const v = new THREE.Vector3(
        wx * 1000,
        wy * 1000,
        30 * Math.sin(c * 0.2) + 15 * Math.cos(r * 0.3) + z * 10,
      ).applyMatrix4(inverse)
      points.push(...v.toArray())
      if (r < N && c < N) {
        const i = r * W + c
        index.push(i, i + W, i + 1, i + 1, i + W, i + W + 1)
      }
    }
  const geometry = new THREE.BufferGeometry()
  geometry.setAttribute("position", new THREE.Float32BufferAttribute(points, 3))
  geometry.setIndex(index)
  geometry.computeVertexNormals()
  const mesh = new THREE.Mesh(geometry)
  mesh.userData.terrainSurface = true
  return {
    tileKey: { level: z, column: x, row: y },
    localTangentSpace: true,
    center,
    boundingBox: { getRotationMatrix: () => rotation },
    objects: [mesh],
    frame,
  }
}
const read = (t: ReturnType<typeof tile>, i: number, field = "position") => {
  const v = new THREE.Vector3().fromBufferAttribute(
    t.objects[0].geometry.attributes[field],
    i,
  )
  return field === "position"
    ? v.applyMatrix4(t.frame)
    : v.applyMatrix3(new THREE.Matrix3().setFromMatrix4(t.frame))
}
// Independently compare every pair of adjoining borders, including endpoints.
function assertContinuous(tiles: ReturnType<typeof tile>[]) {
  let pairs = 0
  for (const a of tiles)
    for (const b of tiles) {
      const { level: z, column: x, row: y } = a.tileKey,
        { level: zz, column: xx, row: yy } = b.tileKey
      if (zz < z) continue
      const s = 2 ** (zz - z)
      let ia, ib, start
      if (xx === (x + 1) * s && yy >= y * s && yy < (y + 1) * s) {
        ia = (i: number) => i * W + N
        ib = (i: number) => i * W
        start = yy / s - y
      } else if (yy === (y + 1) * s && xx >= x * s && xx < (x + 1) * s) {
        ia = (i: number) => N * W + i
        ib = (i: number) => i
        start = xx / s - x
      } else if (
        zz > z &&
        xx + 1 === x * s &&
        yy >= y * s &&
        yy < (y + 1) * s
      ) {
        ia = (i: number) => i * W
        ib = (i: number) => i * W + N
        start = yy / s - y
      } else if (
        zz > z &&
        yy + 1 === y * s &&
        xx >= x * s &&
        xx < (x + 1) * s
      ) {
        ia = (i: number) => i
        ib = (i: number) => N * W + i
        start = xx / s - x
      } else continue
      pairs++
      for (const field of ["position", "normal"])
        for (let i = 0; i < W; i++) {
          const u = (start + i / N / s) * N,
            j = Math.floor(u)
          const expected = read(a, ia(j), field).lerp(
            read(a, ia(Math.min(j + 1, N)), field),
            u - j,
          )
          const error = expected.distanceTo(read(b, ib(i), field))
          assert.ok(
            error < (field === "position" ? 0.0002 : 0.000002),
            `${field} ${JSON.stringify(a.tileKey)} -> ${JSON.stringify(b.tileKey)} vertex ${i}: ${error}`,
          )
        }
    }
  assert.ok(pairs > 0)
}
test("adjacent dense and standard terrain share positions and normals", () => {
  const ds = {},
    reconcile = create(THREE, ds)
  for (const [coarse, fine, fraction] of [
    [tile(2, 0, 0), tile(2, 1, 0, 127), 1],
    [tile(2, 0, 0), tile(3, 2, 0, 127), 0.5],
  ] as const) {
    reconcile([
      {
        dataSource: ds,
        renderedTiles: new Map([
          [0, coarse],
          [1, fine],
        ]),
      },
    ])
    for (let row = 0; row < 127; row++) {
      const u = (row / 126) * fraction * 63,
        i = Math.floor(u)
      for (const field of ["position", "normal"]) {
        const expected = read(coarse, i * 64 + 63, field).lerp(
          read(coarse, Math.min(i + 1, 63) * 64 + 63, field),
          u - i,
        )
        assert.ok(
          expected.distanceTo(read(fine, row * 127, field)) <
            (field === "position" ? 0.0002 : 0.000002),
        )
      }
    }
  }
})

function fixture() {
  return [
    tile(1, 0, 0),
    tile(2, 2, 0),
    tile(2, 2, 1),
    tile(1, 0, 1),
    tile(3, 4, 4),
    tile(3, 4, 5),
    tile(2, 3, 1),
  ]
}
test("same level, coarse/fine in all directions, level jumps, and shared corners", () => {
  const tiles = fixture(),
    ds = {},
    reconcile = create(THREE, ds)
  const entries = [
    { dataSource: ds, renderedTiles: new Map(tiles.map((t, i) => [i, t])) },
  ]
  reconcile(entries)
  assertContinuous(tiles)
  const snapshot = tiles.map(t =>
    Array.from(t.objects[0].geometry.attributes.position.array),
  )
  reconcile(entries)
  assert.deepEqual(
    tiles.map(t => Array.from(t.objects[0].geometry.attributes.position.array)),
    snapshot,
  )
  // Eviction/reappearance must restore from the decoded originals, not accumulate edits.
  reconcile([{ dataSource: ds, renderedTiles: new Map([[0, tiles[0]]]) }])
  reconcile(entries)
  assertContinuous(tiles)
  assert.deepEqual(
    tiles.map(t => Array.from(t.objects[0].geometry.attributes.position.array)),
    snapshot,
  )
})
test("result is independent of tile traversal order", () => {
  const a = fixture(),
    b = fixture().reverse(),
    ds = {}
  create(
    THREE,
    ds,
  )([{ dataSource: ds, renderedTiles: new Map(a.map((t, i) => [i, t])) }])
  create(
    THREE,
    ds,
  )([{ dataSource: ds, renderedTiles: new Map(b.map((t, i) => [i, t])) }])
  assertContinuous(b)
  b.reverse()
  for (let i = 0; i < a.length; i++)
    for (const field of ["position", "normal"]) {
      const aa = a[i].objects[0].geometry.attributes[field].array,
        bb = b[i].objects[0].geometry.attributes[field].array
      for (let j = 0; j < aa.length; j++)
        assert.ok(Math.abs(aa[j] - bb[j]) < 0.0002)
    }
})

test("antimeridian uses one shared boundary, including coarse/fine corners", () => {
  const a = tile(2, 3, 1),
    b = tile(2, 0, 1)
  const c = tile(2, 3, 2),
    d = tile(3, 0, 4),
    e = tile(3, 0, 5)
  const ds = {},
    tiles = [a, b, c, d, e]
  create(
    THREE,
    ds,
  )([{ dataSource: ds, renderedTiles: new Map(tiles.map((t, i) => [i, t])) }])
  for (const field of ["position", "normal"]) {
    for (let i = 0; i < W; i++) {
      assert.ok(
        read(a, i * W + N, field).distanceTo(read(b, i * W, field)) < 0.0002,
      )
      for (const [fine, start] of [
        [d, 0],
        [e, 0.5],
      ] as const) {
        const u = (start + (i / N) * 0.5) * N,
          j = Math.floor(u)
        const expected = read(c, j * W + N, field).lerp(
          read(c, Math.min(j + 1, N) * W + N, field),
          u - j,
        )
        assert.ok(expected.distanceTo(read(fine, i * W, field)) < 0.0002)
      }
    }
  }
})

test("survey detail wraps at the dateline and retreats one level at a time", () => {
  const { surveyWindow } = require("./lib/earth-source.cts").load("terrain-selection")
  const focus = { latitude: 0, longitude: -180 }
  const windowAt = (distance: number, active = false) =>
    surveyWindow(focus, distance, 6378137, 15, active)
  const west = { level: 15, column: 0, row: 16384 }
  const east = { ...west, column: 32767 }
  const child = { level: 16, column: 0, row: 32768 }
  assert.equal(windowAt(1900), undefined)
  assert.equal(windowAt(2200, true), undefined)
  assert.equal(windowAt(1900, true)(west, true), true)
  assert.equal(windowAt(1900, true)(west, false), false)
  assert.equal(windowAt(1600)(east, false), true)
  assert.equal(windowAt(1600)({ ...west, column: 1 }, false), false)
  assert.equal(windowAt(1000)(child, false), false)
  assert.equal(windowAt(1000)(child, true), true)
  assert.equal(windowAt(800)(child, false), true)
})

test("every desired terrain leaf has exactly one selected ancestor at every positive budget", () => {
  const { selectTerrainTiles } = require("./lib/earth-source.cts").load(
    "terrain-selection",
  )
  const key = (code: number) => ({
    level: Math.floor(Math.log2(code) / 2),
    mortonCode: () => code,
    parent: () => key(Math.floor(code / 4)),
  })
  const leaves = [67, 64, 7, 17, 65, 22, 6, 66, 18, 23, 19].map(
    (code, distance) => ({
      tileKey: key(code),
      distance,
      offset: 0,
    }),
  )
  assert.deepEqual(selectTerrainTiles(leaves, 0), [])
  for (let limit = 1; limit <= leaves.length; limit++) {
    const selected = selectTerrainTiles(leaves, limit)
    assert.ok(selected.length <= limit)
    for (const { tileKey } of leaves) {
      const ancestors = new Set()
      for (let k = tileKey; ; k = k.parent()) {
        ancestors.add(k.mortonCode())
        if (k.level === 0) break
      }
      assert.equal(
        selected.filter((e: { tileKey: { mortonCode: () => unknown } }) => ancestors.has(e.tileKey.mortonCode())).length,
        1,
      )
    }
  }
})

test("streamed tile exchanges match a fresh stitch and leave distant meshes resident", () => {
  const coordinates: [number, number, number, number?][] = [
    [3, 2, 2],
    [4, 6, 4, 127],
    [4, 6, 5],
    [3, 3, 3],
    [2, 1, 0],
    [4, 7, 5],
    [3, 1, 3],
    [3, 0, 6],
  ]
  const meshes = coordinates.map(args => tile(...args))
  const source = {}
  const update = (fn: (entries: Array<{dataSource: object; renderedTiles: Map<number, ReturnType<typeof tile>>}>) => void, tiles: ReturnType<typeof tile>[]) =>
    fn([
      {
        dataSource: source,
        renderedTiles: new Map(tiles.map((t, i) => [i, t])),
      },
    ])
  const reconcile = create(THREE, source)
  const distant = meshes.at(-1)!.objects[0].geometry
  let versions
  for (const visible of [
    [0, 2, 3, 4, 7],
    [0, 1, 2, 3, 4, 5, 7],
    [3, 1, 5, 4, 7],
    [0, 2, 4, 6, 7],
    [5, 0, 3, 2, 4, 1, 7],
  ]) {
    const current = visible.map(i => meshes[i])
    const fresh = visible.map(i => tile(...coordinates[i]))
    update(reconcile, current)
    update(create(THREE, source), fresh)
    for (let i = 0; i < current.length; i++) {
      for (const attr of ["position", "normal"]) {
        const a = current[i].objects[0].geometry.attributes[attr].array
        const b = fresh[i].objects[0].geometry.attributes[attr].array
        for (let j = 0; j < a.length; j++) {
          assert.ok(
            Math.abs(a[j] - b[j]) < 0.0002,
            `tile ${i} ${attr} component ${j}`,
          )
        }
      }
    }
    const currentVersions = [
      distant.attributes.position.version,
      distant.attributes.normal.version,
    ]
    if (versions) assert.deepEqual(currentVersions, versions)
    versions = currentVersions
  }
})

test("cold terrain requests establish broad coverage before detail and retain a disjoint cover", () => {
  const { planTerrainTiles } = require("./lib/earth-source.cts").load(
    "terrain-selection",
  )
  const key = (code: number) => ({
    level: Math.floor(Math.log2(code) / 2),
    mortonCode: () => code,
    parent: () => key(Math.floor(code / 4)),
    changedLevelBy: (delta: number) => key(Math.floor(code * 4 ** delta)),
  })
  const start = 4 ** 15
  const desired = Array.from({ length: 80 }, (_, i) => ({
    tileKey: key(start + i),
    offset: 0,
    distance: i,
  }))
  const cache = new Map(),
    state = (k: {mortonCode(): number}) => cache.get(k.mortonCode())
  const plan = () => planTerrainTiles(desired, state, [])
  const cold = plan()
  assert.equal(cold.rendered.length, 0)
  assert.equal(cold.requests.length, 2)
  assert.ok(cold.requests.every((e: { tileKey: { level: number } }) => e.tileKey.level === 12))
  cache.set(cold.requests[0].tileKey.mortonCode(), "ready")
  const next = planTerrainTiles(
    desired, state, [], 1, undefined, undefined,
    (k: { mortonCode: () => number }) => (k.mortonCode() < start + 64 ? 1 : 0),
  )
  assert.equal(
    next.requests[0].tileKey.mortonCode(),
    cold.requests[1].tileKey.mortonCode(),
    "uncovered terrain gets the last slot even with no depth samples",
  )
  for (const e of cold.requests) cache.set(e.tileKey.mortonCode(), "ready")
  for (let step = 0; step < 20; step++) {
    const current = plan(),
      drawing = new Set(current.rendered.map((e: {tileKey: {mortonCode(): number}}) => e.tileKey.mortonCode()))
    for (const leaf of desired) {
      let k = leaf.tileKey,
        count = 0
      for (;;) {
        if (drawing.has(k.mortonCode())) count++
        if (!k.level) break
        k = k.parent()
      }
      assert.equal(
        count,
        1,
        "each visible footprint has precisely one drawn ancestor",
      )
    }
    if (current.complete) {
      assert.equal(current.rendered.length, desired.length)
      return
    }
    const pending = current.requests.filter((e: {tileKey: {mortonCode(): number}}) => state(e.tileKey) !== "ready")
    assert.ok(pending.length > 0 && pending.length <= 12)
    for (const e of pending) cache.set(e.tileKey.mortonCode(), "ready")
  }
  assert.fail("all leaves should eventually refine")
})

test("the sampled face follows displaced vertices independently of smooth lighting normals", () => {
  const { samplePosition } = terrainRequire("./terrain-sample.ts")
  const surface = {
    width: 2,
    positions: [0,0,0, 2,0,2, 0,2,0, 2,2,2],
    normals: [0,0,1, 0,0,1, 0,0,1, 0,0,1],
    normalScale: 1,
    morph: { factor: .5, delta: [0,0,2,2] }
  }
  const face = new THREE.Vector3(), normal = new Float64Array(3)
  for (const uv of [.2, .8]) {
    const hit = samplePosition(surface, uv, uv, {}, normal, face)
    assert.ok(Math.abs(hit.z - 3*uv) < 1e-6)
    assert.deepEqual(Array.from(normal), [0,0,1])
    assert.equal(face.x / face.z, -1)
    assert.equal(face.y / face.z, -.5)
  }
})

test("cropped terrain retains the parent's triangulation below the native grid spacing", () => {
  const { cropParentSurface, parentPatchLayout } =
    terrainRequire("../raster/terrain-parent.ts")
  const { samplePosition } = terrainRequire("./terrain-sample.ts")
  const matrix = new THREE.Matrix4()
  const frame = {
    position: new THREE.Vector3(),
    xAxis: new THREE.Vector3(1, 0, 0),
    yAxis: new THREE.Vector3(0, 1, 0),
    zAxis: new THREE.Vector3(0, 0, 1),
  }
  const width = 9,
    p = new Float32Array(width * width * 3)
  for (let row = 0; row < width; row++)
    for (let col = 0; col < width; col++) {
      const i = 3 * (row * width + col)
      p[i] = col
      p[i + 1] = row
      p[i + 2] = ((col * row + 5 * col + 3 * row) % 7) * 16
    }
  for (const diagonal of [-1, 0, 1]) {
    const parent = {
      level: 3,
      row: 2,
      column: 4,
      width,
      positions: p,
      normals: Int16Array.from(p, (value, i) => Math.round(10000 * Math.sin(i + value))),
      normalScale: 1 / 32767,
      morph: {
        delta: new Int16Array(width * width),
        factor: 0,
        normalDelta: Int8Array.from(p, (_, i) => (i % 43) - 21),
        normalFactor: 1 / 127,
      },
      diagonal,
      matrix: matrix.elements,
    }
    const litParent = {
      ...parent,
      positions: Float32Array.from(parent.normals, (n, j) =>
        n * parent.normalScale + parent.morph.normalFactor * parent.morph.normalDelta[j]),
      morph: undefined,
    }
    for (const gap of [1, 2, 3, 4])
      for (const offset of [
        [0, 1],
        [1, 0],
        [1, 1],
      ]) {
        const scale = 2 ** gap,
          [x, y] = offset
        const child = {
          level: 3 + gap,
          row: parent.row * scale + y,
          column: parent.column * scale + x,
        }
        const layout = parentPatchLayout(parent, child)
        const { positions, normals } = cropParentSurface(
          parent,
          child,
          frame,
          layout.width,
          6378137,
          layout.skirtVertices,
        )
        const n = layout.width - 1
        for (let i = 0; i < n * n * 6; i += 3) {
          const tri = layout.index.subarray(i, i + 3),
            weights = [0.17, 0.31, 0.52]
          const u = weights.reduce(
            (sum, w, j) => sum + (w * (tri[j] % layout.width)) / n,
            0,
          )
          const v = weights.reduce(
            (sum, w, j) => sum + (w * Math.floor(tri[j] / layout.width)) / n,
            0,
          )
          const expected = samplePosition(
            parent,
            (x + u) / scale,
            (y + v) / scale,
            {},
          ).z
          const drawn = weights.reduce(
            (sum, w, j) => sum + w * positions[3 * tri[j] + 2],
            0,
          )
          const picked = samplePosition({ ...layout, positions }, u, v, {}).z
          assert.ok(Math.abs(drawn - expected) < 0.0001)
          assert.ok(Math.abs(picked - drawn) < 0.0001)
          // Evaluate the shader's mixed vertex normals on the original triangle.
          const lighting = samplePosition(litParent, (x + u) / scale, (y + v) / scale, {})
          for (const [axis, field] of ["x", "y", "z"].entries()) {
            const shade = weights.reduce((sum, w, j) => sum + w * normals[3 * tri[j] + axis] / 32767, 0)
            assert.ok(Math.abs(shade - lighting[field]) < 0.00002)
          }
        }
      }
  }
})

test("failed child DEM inherits the ancestor triangle in the child's tangent frame", () => {
  const { cropParentSurface } = terrainRequire("../raster/terrain-parent.ts")
  const matrix = new THREE.Matrix4()
    .makeRotationX(0.3)
    .setPosition(6378137, 100, 30)
  const p = new Float32Array([0, 0, 0, 100, 0, 25, 0, 100, 50, 100, 100, 125])
  const frame = {
    position: { x: 6378130, y: 95, z: 29 },
    xAxis: { x: 1, y: 0, z: 0 },
    yAxis: { x: 0, y: 1, z: 0 },
    zAxis: { x: 0, y: 0, z: 1 },
  }
  const parent = {
    positions: p,
    width: 2,
    matrix: matrix.elements,
    level: 4,
    column: 7,
    row: 2,
  }
  for (const dy of [0, 1])
    for (const dx of [0, 1]) {
      const child = { level: 5, column: 14 + dx, row: 4 + dy }
      const { positions } = cropParentSurface(parent, child, frame, 5, 6378137)
      for (let y = 0; y < 5; y++)
        for (let x = 0; x < 5; x++) {
          const u = (dx + x / 4) / 2,
            v = (dy + y / 4) / 2
          const z =
            u + v <= 1
              ? 25 * u + 50 * v
              : 125 * (u + v - 1) + 25 * (1 - v) + 50 * (1 - u)
          const expected = new THREE.Vector3(100 * u, 100 * v, z)
            .applyMatrix4(matrix)
            .sub(frame.position)
          const actual = new THREE.Vector3().fromArray(
            positions,
            3 * (5 * y + x),
          )
          assert.ok(expected.distanceTo(actual) < 0.00001)
        }
    }
})

test("terrain fetch cancellation interrupts retry backoff and HTTP 404 needs no pixel decode", async () => {
  const { fetchTerrain } = require("./lib/earth-source.cts").load("math")
  const oldFetch = global.fetch
  const key = { level: 12, row: 3, column: 4 },
    controller = new AbortController()
  let requests = 0
  try {
    ;(global as Record<string, unknown>).fetch = async () => {
      requests++
      return { ok: false, status: 503 }
    }
    const response = fetchTerrain(key, "test", controller.signal)
    await new Promise(resolve => setTimeout(resolve, 10))
    controller.abort()
    await assert.rejects(response, { name: "AbortError" })
    assert.equal(requests, 1)
    ;(global as Record<string, unknown>).fetch = async () => ({ ok: false, status: 404 })
    assert.deepEqual(await fetchTerrain(key, "test"), {
      kind: "empty-ocean-dem",
    })
  } finally {
    global.fetch = oldFetch
  }
})

test("camera motion defers new DEM work without reducing resident detail, then resumes after a stop", () => {
  const { createTerrainStream } = require("./lib/earth-source.cts").load(
    "terrain-stream",
  )
  const stream = createTerrainStream()
  const camera = new THREE.PerspectiveCamera(42, 1.5, 1, 1e6)
  const map = {
    camera,
    canvas: { clientHeight: 720 },
    targetDistance: 1000,
    update() {},
  }
  const key = (code: number) => ({
    level: Math.floor(Math.log2(code) / 2),
    mortonCode: () => code,
    parent: () => key(Math.floor(code / 4)),
    changedLevelBy: (delta: number) => key(Math.floor(code * 4 ** delta)),
  })
  const start = 4 ** 15
  const desired = [0, 1, 2, 3, 256, 257, 258, 259, 260, 261, 262, 263].map(
    i => ({
      tileKey: key(start + i),
      offset: 0,
      distance: i,
      area: 0.3,
    }),
  )
  const ready = new Set([
    start,
    start + 1,
    start + 2,
    start + 3,
    Math.floor((start + 256) / 64),
  ])
  const state = (k: { mortonCode: () => number }) => (ready.has(k.mortonCode()) ? "ready" : undefined)
  try {
    const before = stream.update(map, desired, state, [], 0)
    camera.position.x = 200
    const moving = stream.update(map, desired, state, [], 16)
    const settled = stream.update(map, desired, state, [], 230)
    const keys = (v: {rendered: Array<{tileKey: {mortonCode(): number}}>}) => v.rendered.map((e: {tileKey: {mortonCode(): number}}) => e.tileKey.mortonCode()).sort()
    assert.deepEqual(keys(moving), keys(before))
    assert.ok(moving.rendered.some((t: { tileKey: { level: number } }) => t.tileKey.level === 15))
    assert.ok(moving.requests.length < before.requests.length)
    assert.deepEqual(keys(settled), keys(before))
    assert.equal(settled.requests.length, before.requests.length)
  } finally {
    stream.dispose()
  }
})

test("a newly visible sibling cannot replace resident fine terrain on a turn", () => {
  const { planTerrainTiles } = require("./lib/earth-source.cts").load(
    "terrain-selection",
  )
  const key = (code: number) => ({
    level: Math.floor(Math.log2(code) / 2),
    mortonCode: () => code,
    parent: () => key(Math.floor(code / 4)),
    changedLevelBy: (delta: number) => key(Math.floor(code * 4 ** delta)),
  })
  const child = 4 ** 15
  const desired = [child, child + 1, child + 7].map(code => ({
    tileKey: key(code),
    offset: 0,
  }))
  const ancestor = Math.floor(child / 4 ** 4)
  const loaded = new Set([ancestor, child, child + 1])
  const cut = planTerrainTiles(
    desired,
    (k: { mortonCode: () => number }) => (loaded.has(k.mortonCode()) ? "ready" : undefined),
    [],
  )
  assert.equal(cut.rendered.length, 3)
  assert.deepEqual(
    cut.rendered.filter((e: {cropFrom?: {mortonCode(): number}}) => !e.cropFrom).map((e: {tileKey: {mortonCode(): number}}) => e.tileKey.mortonCode()),
    [child, child + 1],
  )
  const crop = cut.rendered.find((e: {cropFrom?: {mortonCode(): number}}) => e.cropFrom)
  assert.equal(crop.cropFrom.mortonCode(), ancestor)
  assert.equal(crop.tileKey.mortonCode(), Math.floor((child + 7) / 4))
  assert.equal(
    cut.rendered.some((e: { tileKey: { mortonCode: () => number } }) => e.tileKey.mortonCode() === ancestor),
    false,
  )
})

test("compact elevation and terrain picking use the same triangles, including edited boundary vertices", () => {
  const { makeAdaptiveTerrain } = terrainRequire("../raster/terrain-adaptive.ts")
  const { terrainTopology, samplePosition, perimeterIndex } =
    terrainRequire("./terrain-sample.ts")
  const imageWidth = 256,
    n = 128,
    heights = Float32Array.from({ length: imageWidth ** 2 }, (_, i) => {
      const x = i % imageWidth,
        y = Math.floor(i / imageWidth)
      return (
        x * 0.15 +
        y * 0.3 +
        10 * Math.exp(-((x - 24) ** 2 + (y - 46) ** 2) / 32)
      )
    })
  const key = { level: 15, column: 5475, row: 13045 }
  const frame = {
    xAxis: { x: 1, y: 0, z: 0 },
    yAxis: { x: 0, y: 1, z: 0 },
    zAxis: { x: 0, y: 0, z: 1 },
    position: { x: 0, y: 0, z: 0 },
  }
  const packed = makeAdaptiveTerrain(
    heights,
    imageWidth,
    imageWidth,
    key,
    n,
    frame,
    6378137,
    1,
  )
  const geometry = new THREE.BufferGeometry()
  geometry.setAttribute("uv", new THREE.BufferAttribute(packed.uv, 2))
  geometry.userData.attributeMetadata = {
    position: {
      terrainGridWidth: n + 1,
      terrainEdgeWidth: packed.edgeWidth,
      terrainSurfaceCount: packed.surfaceCount,
    },
  }
  const topology = terrainTopology(geometry)
  assert.equal(terrainTopology(geometry), topology)
  assert.ok(packed.surfaceCount < (n + 1) ** 2 / 2)
  const edgeSegments = packed.edgeWidth - 1
  assert.ok(edgeSegments < n)
  const triCount = (packed.index.length - 48 * edgeSegments) / 3
  const surface = { width: n + 1, positions: packed.positions, topology }
  // Simulate a seam update without rebuilding the compact topology.
  for (let j = 0; j < 4 * edgeSegments; j++) {
    const x = packed.uv[2 * j] * edgeSegments,
      y = (1 - packed.uv[2 * j + 1]) * edgeSegments
    assert.equal(perimeterIndex(x, y, edgeSegments), j)
    packed.positions[j * 3 + 2] += Math.sin(j) * 3
  }
  // Missing boundary midpoints must interpolate the two retained seam vertices.
  for (let j = 0; j < 4 * edgeSegments; j++) {
    const next = (j + 1) % (4 * edgeSegments)
    const u = (packed.uv[2 * j] + packed.uv[2 * next]) / 2
    const v = 1 - (packed.uv[2 * j + 1] + packed.uv[2 * next + 1]) / 2
    const expected = (packed.positions[3 * j + 2] + packed.positions[3 * next + 2]) / 2
    assert.ok(Math.abs(samplePosition(surface, u, v, {}).z - expected) < 1e-6)
  }
  for (let face = 0; face < triCount; face++) {
    const ids = packed.index.subarray(3 * face, 3 * face + 3)
    const weights = [0.22, 0.63, 0.15]
    const u = ids.reduce((a: number, k: number, j: number) => a + packed.uv[2 * k] * weights[j], 0)
    const v = ids.reduce(
      (a: number, k: number, j: number) => a + (1 - packed.uv[2 * k + 1]) * weights[j],
      0,
    )
    const point = samplePosition(surface, u, v, {})
    for (const [coordinate, name] of ["x", "y", "z"].entries()) {
      const expected = ids.reduce(
        (a: number, k: number, j: number) => a + packed.positions[3 * k + coordinate] * weights[j],
        0,
      )
      assert.ok(Math.abs(expected - point[name]) < 1e-6)
    }
  }
})

test("indexed spatial picking follows visible triangles after a terrain seam moves", () => {
  const { createTerrainPicker } = require("./lib/earth-source.cts").load(
    "terrain-picking",
  )
  const pick = createTerrainPicker(THREE)
  const geometry = new THREE.PlaneGeometry(16, 16, 64, 64)
  const position = geometry.attributes.position
  const mesh = new THREE.Mesh(geometry, new THREE.MeshBasicMaterial())
  mesh.rotation.x = 0.2
  mesh.position.set(4, 12, 90)
  mesh.updateMatrixWorld()
  const record = { mesh, position, matrix: mesh.matrixWorld, tile: {} }
  const probes = [
    [
      [2, -3, 5],
      [-0.3, 0.1, -1],
    ],
    [
      [-6.8, -1, 4],
      [0.1, 0.05, -1],
    ],
    [
      [9, 2, 3],
      [0, 0, -1],
    ],
    [
      [9, 0, 3],
      [-1, 0, 0],
    ],
  ]
  function verify() {
    geometry.computeBoundingBox()
    geometry.computeBoundingSphere()
    for (const [o, d] of probes) {
      const origin = new THREE.Vector3(...o).applyMatrix4(mesh.matrixWorld)
      const direction = new THREE.Vector3(...d).transformDirection(
        mesh.matrixWorld,
      )
      const raycaster = new THREE.Raycaster(origin, direction)
      const expected = raycaster.intersectObject(mesh)[0]?.point
      const result = pick(raycaster.ray, [record])
      assert.equal(!!result, !!expected)
      if (result) assert.ok(expected.distanceTo(result) < 1e-7)
    }
  }
  verify()
  for (let i = 0; i < position.count; i++)
    position.setZ(i, Math.max(0, position.getX(i) - 4))
  position.needsUpdate = true
  verify()
  mesh.material.side = THREE.DoubleSide
  verify()
})

test("seam-only normal repair matches full area-weighted normals, including interior neighbors", () => {
  const { surfaceNormals, boundaryFaces, refreshBoundaryNormals } =
    terrainRequire("./terrain-normals.ts")
  const { perimeterIndices } = terrainRequire("./terrain-grid.ts")
  const n = 32
  const geometry = new THREE.PlaneGeometry(32, 32, n, n)
  const position = geometry.attributes.position
  for (let i = 0; i < position.count; i++)
    position.setZ(
      i,
      Math.sin(position.getX(i) / 7) * Math.cos(position.getY(i) / 9),
    )
  const index = geometry.index.array,
    edge = perimeterIndices(n + 1)
  const normal = surfaceNormals(
    position.array,
    index,
    position.count,
    index.length,
  )
  const packed = surfaceNormals(
    position.array,
    index,
    position.count,
    index.length,
    new Int16Array(normal.length),
  )
  function compare() {
    geometry.computeVertexNormals()
    const expected = geometry.attributes.normal.array
    for (let i = 0; i < normal.length; i++) {
      assert.ok(Math.abs(normal[i] - expected[i]) < 2e-7)
      assert.ok(Math.abs(packed[i] / 32767 - expected[i]) <= 0.5 / 32767 + 2e-7)
    }
  }
  compare()
  const plan = boundaryFaces(index, position.count, index.length, edge)
  assert.ok(plan.faces.length < index.length / 6)
  const again = (indices: typeof index, perimeter = edge) =>
    boundaryFaces(indices, position.count, indices.length, perimeter)
  assert.equal(again(index.slice()), plan)
  const flipped = index.slice()
  flipped.set([0, n + 1, n + 2, 0, n + 2, 1])
  assert.notDeepEqual(again(flipped).faceMasks, plan.faceMasks)
  assert.deepEqual(again(index), plan)
  assert.notDeepEqual(again(index, edge.slice().reverse()).vertexMasks, plan.vertexMasks)
  for (const mask of [255, 1, 2, 4, 8, 16, 32, 64, 128, 129, 85, 255]) {
    for (let j = 0; j < edge.length; j++) {
      if (mask & (1 << Math.floor(8 * j / edge.length))) {
        position.setZ(edge[j], position.getZ(edge[j]) + Math.cos(j))
      }
    }
    refreshBoundaryNormals(position.array, index, normal, plan, mask)
    refreshBoundaryNormals(position.array, index, packed, plan, mask)
    compare()
  }
})

test("survey detail waits for its native base and retains it while masked children load", () => {
  const { planTerrainTiles } = require("./lib/earth-source.cts").load(
    "terrain-selection",
  )
  const key = (code: number) => ({
    level: Math.floor(Math.log2(code) / 2),
    mortonCode: () => code,
    parent: () => key(Math.floor(code / 4)),
    changedLevelBy: (d: number) => key(Math.floor(code * 4 ** d)),
  })
  const desired = [{ tileKey: key(4 ** 17), offset: 0, area: 1 }]
  const cache = new Map([[4 ** 14, "ready"]])
  const plan = () =>
    planTerrainTiles(
      desired,
      (k: { mortonCode: () => number }) => cache.get(k.mortonCode()),
      [],
      12,
      undefined,
      undefined,
      undefined,
      15,
    )
  assert.equal(plan().requests[0].tileKey.level, 15)
  cache.set(4 ** 15, "ready")
  assert.equal(plan().requests[0].tileKey.level, 17)
  assert.equal(plan().retain[0].tileKey.level, 15)
})

test("survey nodata and feather samples resolve to the displayed worldwide terrain", () => {
  const { blendParentHeights } = require(example + "/terrain-blend.ts")
  const radius = 6378137
  const parent = {
    kind: "parent-terrain-surface",
    width: 2,
    positions: new Float32Array(12),
    matrix: new THREE.Matrix4().setPosition(radius + 120, 0, 0).elements,
    level: 15,
    column: 42,
    row: 24,
  }
  const heights = new Float32Array([0, 200, 240])
  const img = {
    width: 3,
    height: 1,
    data: new Uint8Array([0, 0, 0, 0, 0, 0, 0, 128, 0, 0, 0, 255]),
  }
  const range = blendParentHeights(
    heights,
    img,
    { level: 17, column: 169, row: 97 },
    parent,
    radius,
  )
  assert.equal(heights[0], 120)
  assert.ok(Math.abs(heights[1] - (120 + (80 * 128) / 255)) < 0.001)
  assert.equal(heights[2], 240)
  assert.deepEqual(range, { minHeight: 120, maxHeight: 240 })
})

test("survey blending increases monotonically with distance and elevation contrast", () => {
  const { surveyWeight } = require(example + "/terrain-blend.ts")
  for (const distance of [0, 1, 6, 12, 24, 48, 80, 144, 192]) {
    let previous = 0
    for (let delta = 0; delta <= 250; delta++) {
      const weight = surveyWeight(distance, delta, 192)
      assert.ok(weight >= 0 && weight <= 1)
      assert.ok(delta * weight >= previous - 1e-10)
      assert.equal(weight, surveyWeight(distance, -delta, 192))
      if (distance === 0) assert.equal(weight, 0)
      if (distance === 192) assert.equal(weight, 1)
      previous = delta * weight
    }
  }
  for (const delta of [0, 5, 40, 250]) {
    let previous = 0
    for (let distance = 0; distance <= 192; distance++) {
      const weight = surveyWeight(distance, delta, 192)
      assert.ok(weight >= previous)
      previous = weight
    }
  }
})

test("shared cameras validate all coordinates and terrain URLs omit embedded credentials", () => {
  const { terrainPackUrl, cameraPose } = require("./lib/earth-source.cts").load(
    "share-view",
  )
  const page = "https://example.org/blog/earth/"
  assert.equal(
    terrainPackUrl("/survey/manifest.json", page).href,
    "https://example.org/survey/manifest.json",
  )
  for (const value of [
    "javascript:foo",
    "data:,hello",
    "https://x:y@example.org/a",
    "http://example.org/pack",
  ]) {
    assert.equal(terrainPackUrl(value, page), undefined)
  }
  assert.equal(
    terrainPackUrl("/a", "http://localhost:8000/blog/earth/").href,
    "http://localhost:8000/a",
  )
  assert.equal(cameraPose("34,-119,10,250,75,-10").heading, 350)
  assert.equal(cameraPose("-5,24,-58,40000349.82,0.59,-44").distance, 40000349.82)
  assert.equal(cameraPose("34,-119,0,62500001,0,0"), undefined)
  assert.ok(cameraPose("-5,-83,-2258,40002494,0.53,-42"))
  assert.equal(cameraPose("-5,-83,-2258,2300,60,0"), undefined)
  assert.equal(cameraPose("-5,-83,-12001,40000000,0,0"), undefined)
  for (const value of [
    "",
    "34,-119,10,250,75",
    "34,,10,250,75,10",
    "86,-119,10,250,75,10",
    "34,-119,10,NaN,75,10",
    "34,-119,10,250,90,10",
  ]) {
    assert.equal(cameraPose(value), undefined)
  }
})

test("source cooldown preserves resident close branches alongside regional imagery patches", () => {
  const { regionalFallbackCut } = require("./lib/earth-source.cts").load(
    "terrain-selection",
  )
  const key = (code: number) => ({
    level: Math.floor(Math.log2(code) / 2),
    mortonCode: () => code,
    changedLevelBy: (offset: number) => key(Math.floor(code * 4 ** offset)),
  })
  const first = 4 ** 15
  const desired = [first, first + 1, first + 16, first + 17].map(n => ({
    tileKey: key(n),
    offset: 0,
  }))
  const ready = (k: { mortonCode: () => number }) => (k.mortonCode() === first ? "ready" : undefined)
  const cut = regionalFallbackCut(desired, ready, 13)
  assert.deepEqual(
    cut.map((e: {tileKey: {mortonCode(): number}}) => e.tileKey.mortonCode()),
    [first, first + 1, first / 16 + 1],
  )
})

test("retreat can prepare a missing native parent without replacing the resident draw cut", () => {
  const { createTerrainStream } = require("./lib/earth-source.cts").load(
    "terrain-stream",
  )
  function key(level: number, column: number, row: number) {
    return {
      level,
      column,
      row,
      mortonCode: () => 4 ** level + row * 2 ** level + column,
      parent: () => key(level - 1, Math.floor(column / 2), Math.floor(row / 2)),
    }
  }
  const camera = new THREE.PerspectiveCamera(45, 1, 1, 1e7)
  camera.position.set(6379137, 0, 0)
  const map = {
    camera,
    canvas: { clientHeight: 720 },
    targetDistance: 900,
    target: { latitude: 0, longitude: 0 },
    update() {},
  }
  const leaf = key(15, 16384, 16384)
  const desired = [{ tileKey: leaf, offset: 0, distance: 0, area: 1 }]
  const previous = [{ tileKey: leaf, hasGeometry: true }]
  const stream = createTerrainStream()
  const state = (tile: { level: number }) => (tile.level === 15 ? "ready" : undefined)
  const first = stream.update(map, desired, state, previous, 0)
  assert.equal(first.complete, true)
  camera.position.y += 25
  const pan = stream.update(map, desired, state, previous, 50)
  assert.deepEqual(pan.requests, desired)
  map.targetDistance = 1250
  camera.position.x += 300
  const retreat = stream.update(map, desired, state, previous, 100)
  assert.equal(retreat.requests[0].tileKey.level, 14)
  assert.equal(retreat.requests.length, 2)
  assert.deepEqual(retreat.rendered, desired)
  const paused = stream.update(map, desired, state, previous, 115, false)
  assert.deepEqual(paused.requests, desired)
  assert.equal(paused.complete, true)
  stream.dispose()
})

test("intermediate terrain preserves its shared boundary within the surface triangle budget", () => {
  const { makeAdaptiveTerrain } = terrainRequire("../raster/terrain-adaptive.ts")
  const size = 256
  const heights = Float32Array.from({ length: size * size }, (_, i) => {
    const x = i % size,
      y = Math.floor(i / size)
    return 1200 * Math.sin(x * 0.61) * Math.cos(y * 0.53) + 90 * Math.sin(x + y)
  })
  const frame = {
    xAxis: { x: 0, y: 1, z: 0 },
    yAxis: { x: 0, y: 0, z: 1 },
    zAxis: { x: 1, y: 0, z: 0 },
    position: { x: 6378137, y: 0, z: 0 },
  }
  for (const level of [8, 11, 13]) {
    const mid = 2 ** (level - 1)
    const mesh = makeAdaptiveTerrain(
      heights,
      size,
      size,
      { level, column: mid, row: mid },
      128,
      frame,
      6378137,
      1,
    )
    const edge = 4 * (mesh.edgeWidth - 1)
    const faces = (mesh.index.length - 12 * edge) / 3
    assert.equal(mesh.edgeWidth, 65)
    assert.ok(
      faces > 4500 && faces <= 5800,
      `z${level} emitted ${faces} triangles`,
    )
    const boundary = new Set()
    for (let i = 0; i < edge; i++)
      boundary.add(mesh.uv[2 * i] + "," + mesh.uv[2 * i + 1])
    for (let i = 0; i <= 64; i++) {
      const t = i / 64
      for (const [u, v] of [
        [0, t],
        [1, t],
        [t, 0],
        [t, 1],
      ])
        assert.ok(boundary.has(u + "," + v))
    }
  }
})

test("regional sunlight follows distant relief, Earth curvature and the date line", () => {
  const { horizonRegion, horizonField, covers, encodeHorizon } =
    require("./lib/earth-source.cts").load("terrain-horizon")
  const angle = (6 * Math.PI) / 180
  // At the equator and longitude zero, +Y is east and +X is up.
  const region = horizonRegion(0, 0, {
    x: Math.sin(angle),
    y: Math.cos(angle),
    z: 0,
  })
  const meters = 2 * Math.PI * 6378137
  const heights = horizonField(region, (x: number) => {
    const distance = (x - region.x) * meters
    return distance >= 8600 && distance <= 12200 ? 2400 : 0
  })
  const center = heights[(heights.length - 1) / 2]
  assert.ok(
    center > 1200 && center < 1500,
    "an eastern ridge blocks low sunlight",
  )
  const flat = horizonField(region, () => 0)[0]
  assert.ok(
    Math.abs(flat - (-2300 * Math.tan(angle) - 2300 ** 2 / (2 * 6378137))) <
      0.01,
  )
  const packed = encodeHorizon(new Float32Array([flat, center]))
  const decoded = ((packed[4] * 256 + packed[5]) / 65535) * 12000 - 2000
  assert.ok(Math.abs(decoded - center) < 0.1)
  assert.equal(
    covers({ ...region, x: 0 }, { level: 13, column: 8191, row: 4096 }),
    true,
  )
  assert.equal(horizonRegion(0, 0, { x: 1, y: 0, z: 0 }), undefined)
})

test("repeated terrain samples recover a smooth slope without rounding isolated cliffs", () => {
  const { removeRasterSteps } = terrainRequire("../raster/terrain-steps.ts")
  const size = 256
  const grid = (f: (x: number, y: number) => number) => Float32Array.from({ length: size * size }, (_, i) =>
    f(i % size, Math.floor(i / size)))
  const repeated = grid((x: number, y: number) => 4 * (Math.floor(x / 4) + Math.floor(y / 4)))
  removeRasterSteps(repeated, size)
  for (let y = 2; y < size - 2; y++) {
    for (let x = 2; x < size - 2; x++) {
      assert.equal(repeated[y * size + x], x + y - 3)
    }
  }
  for (const heights of [
    grid(() => 1469),
    grid((x: number, y: number) => Math.floor(x / 4) + y),
    grid((x: number, y: number) => 0.1 * (x + y) + (x > 92 && y > 128 ? 600 : 0)),
  ]) {
    const original = heights.slice()
    removeRasterSteps(heights, size)
    assert.deepEqual(heights, original)
  }
})

test("adaptive lighting follows the source slope on a rotated globe tile", () => {
  const { makeAdaptiveTerrain } = terrainRequire("../raster/terrain-adaptive.ts")
  const key = { level: 14, column: 14229, row: 4563 }
  const radius = 6378137, imageSize = 64, segments = 32
  const localFrame = {
    xAxis: { x: 0, y: 1, z: 0 },
    yAxis: { x: 0, y: 0, z: 1 },
    zAxis: { x: 1, y: 0, z: 0 },
    position: { x: 0, y: 0, z: 0 },
  }
  const growsEast = 0.3, growsSouth = 0.2
  const heights = Float32Array.from({ length: imageSize ** 2 }, (_, i) =>
    (i % imageSize) * growsEast + Math.floor(i / imageSize) * growsSouth)
  const mesh = makeAdaptiveTerrain(heights, imageSize, imageSize, key, segments, localFrame, radius, 3)
  let checked = 0
  for (let i = 0; i < mesh.surfaceCount; i++) {
    const u = mesh.uv[2 * i], v = 1 - mesh.uv[2 * i + 1]
    if (Math.min(u, 1 - u, v, 1 - v) <= 1 / segments) continue
    const lon = (2 * (key.column + u) / 2 ** key.level - 1) * Math.PI
    const lat = Math.atan(Math.sinh(Math.PI * (1 - 2 * (key.row + v) / 2 ** key.level)))
    const meters = 2 * Math.PI * radius * Math.cos(lat) / (2 ** key.level * imageSize)
    const east = -3 * growsEast / meters, north = 3 * growsSouth / meters
    const scale = Math.hypot(1, east, north)
    const horizontal = Math.cos(lat) - north * Math.sin(lat)
    const expected = [
      horizontal * Math.sin(lon) + east * Math.cos(lon),
      Math.sin(lat) + north * Math.cos(lat),
      horizontal * Math.cos(lon) - east * Math.sin(lon),
    ]
    for (let j = 0; j < 3; j++) assert.ok(
      Math.abs(mesh.normals[3 * i + j] / 32767 - expected[j] / scale) < 0.00003,
    )
    checked++
  }
  assert.ok(checked > 15)
})

test("the shared-midpoint error pyramid reproduces MARTINI's full error map for every supported width", () => {
  const { updateTerrainErrors } = terrainRequire("../raster/terrain-errors.ts")
  const pkg = terrainRequire("@mapbox/martini")
  const Martini = pkg.default ?? pkg
  for (const width of [65, 129, 257]) {
    const engine = new Martini(width)
    const errors = new Float32Array(width * width).fill(Infinity)
    const samples = Float32Array.from({ length: errors.length }, (_, i) =>
      967 * Math.sin(i / 1389) + 11 * Math.sin((i % width) * 97) + ((i * 37) % 17))
    for (const data of [samples, samples.slice().reverse(), new Float32Array(errors.length)]) {
      updateTerrainErrors(data, errors, width)
      assert.deepEqual(errors, engine.createTile(data).errors)
    }
  }
})

test("same-key terrain replacement retreats from the displayed ridge to the zoom-out parent", () => {
  const { load } = require("./lib/earth-source.cts")
  const { createTerrainTransitions } = terrainRequire("./terrain-transition.ts")
  const pick = load("terrain-picking").createTerrainPicker(THREE)
  const map = {
    canvas: { height: 720 },
    camera: new THREE.PerspectiveCamera(),
    update() {},
  }
  const transition = createTerrainTransitions(THREE, map, 1000)
  function patch(z: number, x: number, ridge: number) {
    const geometry = new THREE.PlaneGeometry(2, 2, 2, 2)
    const position = geometry.attributes.position
    position.setZ(4, ridge)
    geometry.computeVertexNormals()
    const mesh = new THREE.Mesh(
      geometry,
      new THREE.ShaderMaterial({
        uniforms: {
          terrainSourceScale: { value: 0 },
          terrainNormalMix: { value: 0 },
        },
      }),
    )
    const center = new THREE.Vector3(2 * x, 0, 0)
    const tile = {
      tileKey: { level: z, column: x, row: 0 },
      center,
      objects: [mesh],
      invalidateResourceInfo() {},
      boundingBox: {
        getRotationMatrix: () => new THREE.Matrix4(),
        distanceToPoint: () => 100,
        extents: new THREE.Vector3(1, 1, 1),
      },
    }
    return {
      z,
      x,
      y: 0,
      geometry,
      position,
      mesh,
      tile,
      surfaceCount: position.count,
      matrix: new THREE.Matrix4().setPosition(center),
      inverseRotation: new THREE.Matrix3(),
    }
  }
  const coarse = patch(10, 0, 8),
    survey = patch(10, 0, 32)
  const parent = patch(9, 0, 0),
    neighbor = patch(10, 1, 0)
  const ray = new THREE.Ray(
    new THREE.Vector3(0, 0, 100),
    new THREE.Vector3(0, 0, -1),
  )
  function drawn(t: ReturnType<typeof patch>, i: number) {
    const offset = t.geometry.attributes.terrainSourceOffset?.getX(i) ?? 0
    return (
      t.position.getZ(i) +
      offset * t.mesh.material.uniforms.terrainSourceScale.value
    )
  }
  function frame(t: ReturnType<typeof patch>, same: boolean, now: number) {
    transition([t, neighbor], same, now)
    const height = drawn(t, 4)
    assert.ok(Math.abs(pick(ray, [t]).z - height) < 0.001)
    for (const i of [2, 5, 8]) assert.equal(drawn(t, i), drawn(neighbor, i - 2))
    return height
  }
  frame(coarse, false, 0)
  assert.equal(frame(survey, false, 16), 8)
  let now = 16,
    height = 8
  while (height < 20 && now < 1000) height = frame(survey, true, (now += 16))
  assert.ok(height >= 20 && height < 32)
  setTerrainRetreat(survey.mesh, { parent: parent.tile, start: now })
  assert.ok(Math.abs(frame(survey, true, now) - height) < 0.001)
  const falling = frame(survey, true, (now += 32))
  assert.ok(falling < height)
  setTerrainRetreat(survey.mesh)
  assert.ok(Math.abs(frame(survey, true, now) - falling) < 0.001)
  height = frame(survey, true, (now += 32))
  assert.ok(height > falling)
  setTerrainRetreat(survey.mesh, { parent: parent.tile, start: now })
  assert.ok(Math.abs(frame(survey, true, now) - height) < 0.001)
  while (!survey.geometry.userData.terrainTransition?.atParent && now < 2000) {
    const next = frame(survey, true, (now += 16))
    assert.ok(
      next <= height + 0.001 && height - next < 5,
      "ridge must retreat smoothly",
    )
    height = next
  }
  assert.equal(survey.geometry.userData.terrainTransition?.atParent, true)
  setTerrainRetreat(survey.mesh)
  transition([parent], false, now + 16)
  const parentHeight = drawn(parent, 4)
  assert.equal(pick(ray, [parent]).z, parentHeight)
  assert.equal(survey.geometry.userData.terrainTransition, undefined)
  assert.ok(
    Math.abs(height - parentHeight) < 0.001,
    `retreated to ${height} m; parent is flat`,
  )
})

test("live sweep measures a 30 m jump on a second vertex, excluding skipped frames", async () => {
  const { sweep } = require("./check-earth-terrain-retreat.cts")
  const morph = {
    retiring: false,
    delta: new Int16Array([-10000, 0]),
    scale: 0.001,
    factor: 0.001,
    min: -30000,
    max: 0,
  }
  const mesh = {
    geometry: {
      id: 1,
      attributes: { position: { count: 2, getZ: () => 0 } },
      userData: { terrainTransition: morph, terrainEdgePatch: undefined as { baseGeometry: number; baseCount: number; vertices: string[] } | undefined },
    },
  }
  const map = {
    tilt: 0,
    frameNumber: 0,
    earth: { environment: { setClouds() {} } },
    lookAt(pose: { tilt: number }) {
      this.tilt = pose.tilt
    },
    update() {},
    canvas: { width: 3840, height: 2160 },
    visibleTileSet: {
      dataSourceTileList: [
        {
          dataSource: { name: "terrain" },
          renderedTiles: new Map([[1, { objects: [mesh] }]]),
        },
      ],
    },
  }
  const original = mesh.geometry
  let tick = 0
  const result = await (require("node:vm") as typeof import("node:vm")).runInNewContext(
    "(" + sweep.toString() + ")({distance:3500})",
    {
      window: { probe: { map } },
      setTimeout: (cb: () => void) => cb(),
      requestAnimationFrame(cb: () => void) {
        tick++
        map.frameNumber += tick === 2 ? 2 : 1
        const tiles = map.visibleTileSet.dataSourceTileList[0].renderedTiles
        if (tick === 6) tiles.clear()
        if (tick === 7) tiles.set(1, { objects: [mesh] })
        if (tick === 3) {
          mesh.geometry = {
            id: 2, attributes: { position: { count: 3, getZ: () => 0 } },
            userData: { terrainTransition: morph, terrainEdgePatch: {baseGeometry: 1, baseCount: 2, vertices: ["edge"]} }
          }
          morph.delta = new Int16Array(3)
        } else if (tick === 4) mesh.geometry = original
        morph.retiring = tick <= 3
        morph.delta[0] = tick === 1 ? -5000 : tick === 3 ? -10100 : -10000
        morph.delta[1] = tick === 3 ? -30000 : 0
        cb()
      },
    },
  )
  assert.equal(result.emptyFrames, 1)
  assert.equal(result.largestStepMeters, 30)
  assert.ok(result.largestStepFraction > 0.99)
  assert.equal(result.steps, 2)
  assert.equal(result.reversed, 1)
})

test("Garibaldi z13 ridge retains its shared profile through the z12 to z10 handoff", () => {
  const { samplePosition, terrainTopology } =
    terrainRequire("./terrain-sample.ts")
  // Five consecutive z12 edge samples in the surviving z13 tile's tangent frame.
  // The z10 crop has only the two endpoints across this interval.
  const old = [1129.65149, 1139.51294, 1155.52283, 1182.78113, 1186.08801]
  const incoming = [1122.65149, 1126.70129, 1130.7511, 1134.8009, 1138.85071]
  const profile = (row: number, samples: number[]) => {
    const u = Math.max(0, Math.min(4, (row - 16) / 2)),
      i = Math.floor(u)
    return samples[i] + (u - i) * (samples[Math.min(4, i + 1)] - samples[i])
  }
  function patch(level: number, column: number, row: number, samples: number[]) {
    const g = new THREE.PlaneGeometry(1, 1, 64, 64),
      p = g.attributes.position
    for (let i = 0; i < p.count; i++) {
      const x = (column + (i % 65) / 64) * 2 ** (13 - level) - 1296
      const y = (row + Math.floor(i / 65) / 64) * 2 ** (13 - level) - 2777
      p.setXYZ(i, x * 1000, -y * 1000, profile(y * 64, samples))
    }
    g.computeVertexNormals()
    const mesh = new THREE.Mesh(g)
    mesh.userData.terrainSurface = true
    return {
      tileKey: { level, column, row },
      center: new THREE.Vector3(),
      objects: [mesh],
    }
  }
  const fine = patch(13, 1296, 2777, old),
    medium = patch(12, 647, 1388, old),
    coarse = patch(10, 161, 347, incoming)
  const coarseGeometry = coarse.objects[0].geometry
  const picker = require("./lib/earth-source.cts")
    .load("terrain-picking")
    .createTerrainPicker(THREE)
  const ray = new THREE.Ray(
    new THREE.Vector3(0, (-1000 * 22) / 64, 2000),
    new THREE.Vector3(0, 0, -1),
  )
  function picked(tile: ReturnType<typeof patch>) {
    const mesh = tile.objects[0]
    return picker(ray, [
      {
        tile,
        mesh,
        position: mesh.geometry.attributes.position,
        matrix: new THREE.Matrix4(),
      },
    ])?.z
  }
  const ds = {},
    reconcile = createTerrainGeomorph(THREE, { projection: { type: 1 }, update() {} }, ds, 80000)
  const draw = (neighbour: ReturnType<typeof patch>) =>
    reconcile([
      {
        dataSource: ds,
        renderedTiles: new Map([
          [0, fine],
          [1, neighbour],
        ]),
      },
    ])
  function height(tile: ReturnType<typeof patch>, v: number) {
    const g = tile.objects[0].geometry,
      k = tile.tileKey
    const x = 1296 * 2 ** (k.level - 13) - k.column
    const y = (2777 + v) * 2 ** (k.level - 13) - k.row
    return samplePosition(
      {
        width: 65,
        positions: g.attributes.position.array,
        topology: terrainTopology(g),
      },
      x,
      y,
      {},
    ).z
  }
  function check(neighbour: ReturnType<typeof patch>) {
    for (let r = 16; r <= 24; r += 0.5) {
      const gap = Math.abs(height(fine, r / 64) - height(neighbour, r / 64))
      assert.ok(gap < 0.001, `edge gap at row ${r}: ${gap} m`)
    }
    return height(fine, 22 / 64)
  }
  draw(medium)
  let last = check(medium)
  assert.ok(Math.abs(last - old[3]) < 0.001)
  for (const neighbour of [coarse, medium, coarse]) {
    for (let frame = 0; frame < (neighbour === medium ? 7 : 60); frame++) {
      draw(neighbour)
      const next = check(neighbour)
      if (frame === 1 || frame === 59) {
        assert.ok(Math.abs(picked(fine) - next) < 0.001)
        assert.ok(Math.abs(picked(neighbour) - next) < 0.001)
      }
      assert.ok(
        Math.abs(next - last) < 1.2,
        `single-frame ridge movement ${next - last} m`,
      )
      last = next
    }
  }
  assert.ok(Math.abs(last - incoming[3]) < 0.001)
  const native = sampleNativeTerrain(fine.objects[0].geometry, 0, 22 / 64, new THREE.Vector3())
  assert.ok(Math.abs(native.z - old[3]) < 0.001)
  const nativePicker = require("./lib/earth-source.cts")
    .load("terrain-picking").createTerrainPicker(THREE, true)
  const nativeHit = nativePicker(ray, [{
    tile: fine, mesh: fine.objects[0], matrix: new THREE.Matrix4(),
  }])
  assert.ok(Math.abs(nativeHit.z - old[3]) < 0.001)
  assert.equal(coarse.objects[0].geometry, coarseGeometry)
})

test("the public geomorph hook skips planar maps", () => {
  const source = {}
  const root = tile(0, 0, 0, 5)
  const geometry = root.objects[0].geometry
  const before = geometry.attributes.position.array.slice()
  const reconcile = createTerrainGeomorph(
    THREE, { projection: { type: 0 }, update() {} }, source, 80000,
  )
  reconcile([{ dataSource: source, renderedTiles: new Map([[0, root]]) }])
  assert.deepEqual(geometry.attributes.position.array, before)
})

test("the public hook only edits indexed terrain and restores packed and regular meshes", () => {
  const { prepareTerrainGrid, perimeterIndices } = terrainRequire("./terrain-grid.ts")
  const source = {}
  const a = tile(5, 0, 0, 5), b = tile(5, 1, 0, 5)
  const [ag, bg] = [a, b].map(t => t.objects[0].geometry)
  prepareTerrainGrid(THREE, bg, 5, perimeterIndices(5))
  bg.userData.attributeMetadata.position.terrainSurfaceNormals = 1
  delete b.objects[0].userData.terrainSurface
  const overlay = new THREE.PlaneGeometry(1, 1, 2, 2)
  const overlayWithoutIndex = new THREE.PlaneGeometry(1, 1, 2, 3).toNonIndexed()
  for (const g of [overlay, overlayWithoutIndex]) a.objects.unshift(new THREE.Mesh(g))
  a.objects[0].userData.terrainSurface = true
  const snapshots = [ag, bg, overlay, overlayWithoutIndex].map(g => ({
    position: g.attributes.position.array.slice(),
    normal: g.attributes.normal.array.slice(),
    index: g.index?.array.slice(),
  }))
  const reconcile = createTerrainGeomorph(
    THREE, { projection: { type: 1 }, update() {} }, source, 80000,
  )
  const cover = (...tiles: ReturnType<typeof tile>[]) =>
    [{ dataSource: source, renderedTiles: new Map(tiles.map((t, i) => [i, t])) }]
  reconcile(cover(a, b))
  assert.notDeepEqual(bg.attributes.position.array, snapshots[1].position)
  assert.deepEqual(overlay.attributes.position.array, snapshots[2].position)
  assert.deepEqual(overlayWithoutIndex.attributes.position.array, snapshots[3].position)
  reconcile(cover(b))
  assert.deepEqual(ag.attributes.position.array, snapshots[0].position)
  reconcile(cover(a, b))
  reconcile([])
  for (const [i, g] of [ag, bg, overlay, overlayWithoutIndex].entries()) {
    assert.deepEqual(g.attributes.position.array, snapshots[i].position)
    assert.deepEqual(g.attributes.normal.array, snapshots[i].normal)
    assert.deepEqual(g.index?.array, snapshots[i].index)
  }
})

test("the documented package path loads in native ESM", () => {
  const { execFileSync } = (require("node:child_process") as typeof import("node:child_process"))
  const { root } = require("./lib/earth-source.cts")
  execFileSync(process.execPath, [
    "--input-type=module", "-e",
    'import { createTerrainGeomorph, setTerrainRetreat } from "@xyzmaps/harp-terrain-datasource/geomorph/index.ts";' +
      'if (typeof createTerrainGeomorph !== "function" || typeof setTerrainRetreat !== "function") process.exit(1)',
  ], { cwd: root })
})
