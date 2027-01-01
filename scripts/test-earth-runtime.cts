const test = (require("node:test") as typeof import("node:test")),
  assert: typeof import("node:assert/strict") = require("node:assert/strict"),
  THREE = require("three")
const { clipPlanes, transform, triangleHeight } =
  require("./lib/earth-source.cts").load("math")
const EarthAtmosphere = require("./lib/earth-source.cts").load("atmosphere")
const R = 6378137

test("near-ground frustum includes the elevated horizon independently of target distance", () => {
  const clip = clipPlanes()
  for (const height of [0, 1, 40, 1000, 5000, 20000, 300000, 30000000]) {
    const result = clip.evaluateClipPlanes({
      position: new THREE.Vector3(R + height, 0, 0),
    })
    const horizon =
      Math.sqrt(height * (2 * R + height)) + Math.sqrt(9000 * (2 * R + 9000))
    assert.ok(Number.isFinite(result.near) && result.near > 0)
    assert.ok(result.far > horizon)
    assert.ok(result.maximum >= result.far && result.far > result.near)
  }
  const a = clip.evaluateClipPlanes({
    position: new THREE.Vector3(R + 40, 0, 0),
  }).far
  const b = clip.evaluateClipPlanes({
    position: new THREE.Vector3(R + 41, 0, 0),
  }).far
  assert.ok(
    Math.abs(a - b) < 1000,
    "range changes continuously near the ground",
  )
})
test("ancestor UV windows preserve both hemispheres and image orientation", () => {
  assert.deepEqual(
    transform({ z: 3, x: 4, y: 2 }, { z: 2, x: 2, y: 1 }),
    [0.5, 0.5, 0, 0.5],
  )
  assert.deepEqual(
    transform({ z: 3, x: 5, y: 3 }, { z: 2, x: 2, y: 1 }),
    [0.5, 0.5, 0.5, 0],
  )
  assert.deepEqual(transform({ z: 4, x: 15, y: 15 }, { z: 0, x: 0, y: 0 }), [
    1 / 16,
    1 / 16,
    15 / 16,
    0,
  ])
  assert.deepEqual(transform({ z: 4, x: 0, y: 0 }, { z: 0, x: 0, y: 0 }), [
    1 / 16,
    1 / 16,
    0,
    15 / 16,
  ])
})
test("optical-depth LUT models extinction, planet shadow, and clear space", () => {
  const texture = EarthAtmosphere.makeLut(THREE),
    { data, width, height } = texture.image
  const pixel = (x: number, y: number) => [
    ...data.slice((y * width + x) * 4, (y * width + x) * 4 + 3),
  ]
  assert.deepEqual(pixel(0, 0), [0, 0, 0], "planet blocks sunlight from below")
  assert.ok(
    height >
      require("./lib/earth-source.cts").load("atmosphere-lut.json").height,
  )
  const ground = pixel(width - 1, 0),
    space = pixel(
      width - 1,
      require("./lib/earth-source.cts").load("atmosphere-lut.json").height - 1,
    )
  assert.ok(
    ground[0] > ground[2] && ground[2] > 0,
    "blue scatters more than red",
  )
  assert.ok(
    space.every(v => v >= 254),
    "near-vacuum transmits sunlight",
  )
  assert.ok(data.every(Number.isFinite))
  texture.dispose()
})

test("camera elevation follows triangle faces rather than a bilinear saddle", () => {
  assert.equal(triangleHeight(0, 0, 0, 100, 0.25, 0.25), 0)
  assert.equal(triangleHeight(0, 0, 0, 100, 0.75, 0.75), 50)
  assert.equal(triangleHeight(0, 0, 0, 100, 0.75, 0.25), 0)
})

test("indexed elevations use the finest local mesh and invalidate affected building regions", () => {
  const { createElevation } = require("./lib/earth-source.cts").load(
    "elevation",
  )
  const e = createElevation(THREE, {})
  function tile(level: number, column: number, row: number, height: number) {
    const geometry = new THREE.BufferGeometry()
    geometry.setAttribute(
      "position",
      new THREE.Float32BufferAttribute(
        Array.from({ length: 4 }, () => [height, 0, 0]).flat(),
        3,
      ),
    )
    return {
      disposed: false,
      tileKey: { level, column, row },
      objects: [new THREE.Mesh(geometry)],
      center: new THREE.Vector3(R, 0, 0),
      boundingBox: { getRotationMatrix: () => new THREE.Matrix4() },
    }
  }
  const sample = (longitude: number, latitude = 30) =>
    e.terrainHeight({ latitude, longitude })
  const rev = (x: number, y: number) => e.terrainHeight.revisionForTile(x, y, 4)
  const update = (...tiles: ReturnType<typeof tile>[]) =>
    e.update({ renderedTiles: new Map(tiles.map((t, i) => [i, t])) })
  const coarse = tile(0, 0, 0, 10),
    local = tile(2, 0, 1, 75),
    far = tile(2, 2, 2, 120)
  const surfaceNormal = new THREE.Vector3(9, 2, 4)
  update(coarse)
  assert.equal(e.terrainHeight.atMercator(.2, .41, surfaceNormal), 10)
  assert.equal(surfaceNormal.lengthSq(), 0)
  const first = rev(1, 6),
    beforeExit = rev(10, 10),
    adjacent = rev(4, 6),
    wrapped = rev(15, 6)
  assert.equal(sample(-140), 10)
  update(local)
  assert.equal(sample(-140), 75)
  assert.equal(sample(80), 10)
  assert.equal(sample(220), 75)
  for (const [a, b] of [
    [rev(1, 6), first],
    [rev(4, 6), adjacent],
    [rev(15, 6), wrapped],
  ])
    assert.notEqual(a, b)
  const distant = rev(10, 10)
  assert.notEqual(distant, beforeExit)
  const next = rev(1, 6)
  update(local, far)
  assert.equal(rev(1, 6), next)
  assert.notEqual(rev(10, 10), distant)
  local.objects[0].geometry.attributes.position.needsUpdate = true
  update(local)
  assert.notEqual(rev(1, 6), next)
  // A historical finer tile must not lift foundations above the mesh currently drawn.
  update(coarse)
  assert.equal(sample(-140), 10)
  const beforeFallback = rev(1, 6)
  update()
  assert.equal(sample(-140), 75)
  assert.notEqual(rev(1, 6), beforeFallback)
  update(local)
  assert.equal(sample(-140), 75)
  const geometry = local.objects[0].geometry
  const offsets = new THREE.BufferAttribute(new Int16Array(4), 1, true)
  geometry.setAttribute("terrainSourceOffset", offsets)
  geometry.userData.terrainTransition = { factor: 1, delta: offsets.array }
  const beforeCoverage = update(local)
  const beforeRetreat = rev(1, 6)
  offsets.array.fill(-2)
  offsets.needsUpdate = true
  const afterCoverage = update(local)
  assert.ok(afterCoverage > beforeCoverage)
  const beforeDisposal = rev(1, 6)
  assert.notEqual(beforeDisposal, beforeRetreat)
  assert.equal(update(local), afterCoverage)
  assert.equal(rev(1, 6), beforeDisposal)
  local.disposed = true
  update(far)
  assert.equal(sample(-140), 10)
  assert.notEqual(rev(1, 6), beforeDisposal)
  const key = { level: 4, column: 1, row: 6 }
  const beforeDetail = rev(1, 6)
  const nw = tile(6, 4, 24, 50), se = tile(6, 7, 27, 75)
  update(nw, se)
  const afterDetail = rev(1, 6)
  const unchanged = rev(10, 10)
  // Include the eastern and southern edges, which can be sampled from either side.
  assert.equal(e.terrainHeight.dirtyCells(key, beforeDetail), 0x8033)
  nw.objects[0].geometry.attributes.position.needsUpdate = true
  update(nw, se)
  assert.equal(rev(10, 10), unchanged)
  assert.equal(e.terrainHeight.dirtyCells(key, afterDetail), 0x33)
  assert.equal(e.terrainHeight.dirtyCells(key, beforeDetail), 0xffff)
  e.elevationProvider.clearCache()
  assert.equal(e.terrainHeight.dirtyCells(key, afterDetail), 0xffff)
  assert.equal(sample(-140), 0)
  assert.equal(sample(Infinity), 0)
  // Rebuild the scale range after clearing, then drop its last offscreen level.
  const edge = tile(16, 65535, 32768, 140)
  update(edge)
  assert.equal(e.terrainHeight.atMercator(0, 0.5), 140)
  update()
  assert.equal(e.terrainHeight.atMercator(0, 0.5), 140)
  edge.disposed = true
  update()
  assert.equal(e.terrainHeight.atMercator(0, 0.5), 0)
})

test("camera restores its requested offshore altitude after a coarse collision estimate refines", () => {
  const { createElevation } = require("./lib/earth-source.cts").load(
    "elevation",
  )
  const camera = new THREE.PerspectiveCamera()
  camera.position.set(R + 151, 0, 0)
  const e = createElevation(THREE, {
    camera,
    projection: { unprojectPoint: () => ({ latitude: 20, longitude: 20 }) },
    update() {},
  })
  const update = (altitude: number) => {
    const geometry = new THREE.BufferGeometry()
    geometry.setAttribute(
      "position",
      new THREE.Float32BufferAttribute(
        Array.from({ length: 4 }, () => [altitude, 0, 0]).flat(),
        3,
      ),
    )
    const tile = { disposed: false,
      tileKey: { level: 0, column: 0, row: 0 },
      center: new THREE.Vector3(R, 0, 0),
      boundingBox: { getRotationMatrix: () => new THREE.Matrix4() },
      objects: [new THREE.Mesh(geometry)],
    }
    e.update({ renderedTiles: new Map([[0, tile]]) })
  }
  update(430)
  e.protectCamera(0)
  assert.equal(camera.position.x - R, 470)
  update(0)
  for (let t = 20; t <= 2000; t += 20) e.protectCamera(t)
  assert.equal(camera.position.x - R, 151)
  update(430)
  e.protectCamera(2010)
  camera.position.setLength(R + 560)
  update(0)
  e.protectCamera(2020)
  assert.equal(camera.position.x - R, 560)
})

test("solar and lunar position and apparent diameter agree with JPL Horizons", () => {
  const { ephemeris, solarUtc, referenceLongitude } =
    require("./lib/earth-source.cts").load("ephemeris")
  // JPL observer center 500@399, apparent RA/Dec of date (deg) and diameter (arcsec).
  const samples = [
    [
      "2024-04-08T18:00Z",
      17.89266,
      7.58702,
      1915.582,
      17.57721,
      7.81487,
      1992.135,
    ],
    [
      "2025-06-21T12:00Z",
      90.40296,
      23.43783,
      1887.82,
      32.6021,
      16.85652,
      1963.569,
    ],
    [
      "2026-11-19T12:00Z",
      234.88056,
      -19.52448,
      1941.141,
      350.21828,
      -1.8809,
      1851.99,
    ],
    [
      "2027-12-21T00:00Z",
      268.76513,
      -23.43222,
      1949.997,
      184.37292,
      -6.9925,
      1909.453,
    ],
  ] as const
  const degrees = 180 / Math.PI
  for (const [date, sra, sdec, sdia, mra, mdec, mdia] of samples) {
    const { sun, moon } = ephemeris(Date.parse(date))
    const ra = (b: { ra: number }) => (b.ra * degrees + 360) % 360
    assert.ok(Math.hypot(ra(sun) - sra, sun.dec * degrees - sdec) < 0.01)
    assert.ok(Math.hypot(ra(moon) - mra, moon.dec * degrees - mdec) < 0.05)
    assert.ok(Math.abs(7200 * degrees * sun.radius - sdia) < 2)
    assert.ok(
      Math.abs(7200 * degrees * Math.asin(1737.4 / moon.distance) - mdia) < 4,
    )
    const midnight = Date.parse(date.slice(0, 10))
    const f = ephemeris(solarUtc(midnight, 12))
    const subsolarLongitude =
      (((f.sun.ra - f.sidereal) * degrees + 540) % 360) - 180
    assert.ok(
      Math.abs(subsolarLongitude - referenceLongitude) < 0.03,
      "apparent noon at slider reference",
    )
  }
})

test("water highlights respond to the solar disk clearing a local ridge", () => {
  const { diskVisibility } = require("./lib/earth-source.cts").load(
    "water-horizon",
  )
  const light = new THREE.Vector3(0.04, 1, 0).normalize()
  assert.equal(
    diskVisibility(0.5, 0.5, 400, light, () => 400),
    1,
  )
  assert.equal(
    diskVisibility(0.5, 0.5, 400, light, () => 650),
    0,
  )
  assert.equal(
    diskVisibility(0.5, 0.5, 400, new THREE.Vector3(-1, 0, 0), () => 400),
    0,
  )
})

test("water ripples grow downwind of a surveyed shoreline", () => {
  const { SIDE, fillFetch } = require("./lib/earth-source.cts").load(
    "water-fetch",
  )
  const mask = new Uint8Array(SIDE * SIDE)
  for (let y = 0; y < SIDE; y++) mask.fill(255, y * SIDE + 8, (y + 1) * SIDE)
  const surveyed = Array(16).fill(true)
  const out = new Uint8Array(mask.length)
  fillFetch(mask, SIDE, surveyed, 10, out)
  const row = SIDE * 8
  assert.equal(out[row + 7], 0)
  assert.ok(out[row + 8] > 0 && out[row + 8] < out[row + 40])
  assert.ok(out[row + 40] < out[row + 110])
  fillFetch(mask, SIDE, Array(16).fill(false), 10, out)
  assert.ok(out.every(value => value === 255))
})

test("explicit elevation separates the displayed mesh from the accepted source", () => {
  const { createElevation } = require("./lib/earth-source.cts").load("elevation")
  const { createTerrainPicker } = require("./lib/earth-source.cts").load("terrain-picking")
  const cache = new Map()
  const source: {maxDataLevel: number; getCachedElevationTile(row: string, column: string, level: string): unknown; usesOpenBase?: boolean} = {
    maxDataLevel: 17,
    getCachedElevationTile: (row: string, column: string, level: string) => cache.get(level + "/" + column + "/" + row),
  }
  const { elevationProvider: query, update } = createElevation(THREE, {}, source)
  const level = 16, n = 2 ** level, column = n / 2, row = n / 2
  const geo = { longitude: 180 / n, latitude: Math.atan(Math.sinh(-Math.PI / n)) * 180 / Math.PI }
  const lat = geo.latitude * Math.PI / 180, lon = geo.longitude * Math.PI / 180
  const up = new THREE.Vector3(Math.cos(lat) * Math.cos(lon), Math.cos(lat) * Math.sin(lon), Math.sin(lat))
  const east = new THREE.Vector3(-Math.sin(lon), Math.cos(lon), 0)
  const matrix = new THREE.Matrix4().makeBasis(east, up.clone().cross(east), up)
  const ray = new THREE.Ray(up.clone().multiplyScalar(R + 100000), up.clone().negate())
  const pick = createTerrainPicker(THREE)
  function add(z: string | number, x: string | number, y: string | number, height: number, provider: number, metadata = {}) {
    const geometry = new THREE.PlaneGeometry(32, 32, 2, 2).translate(0, 0, height)
    geometry.userData.attributeMetadata = { position: { terrainProvider: provider, ...metadata } }
    const mesh = new THREE.Mesh(geometry)
    const tile = { disposed: false,
      tileKey: { level: z, column: x, row: y },
      objects: [mesh],
      center: up.clone().multiplyScalar(R),
      boundingBox: { getRotationMatrix: () => matrix.clone() },
    }
    cache.set(z + "/" + x + "/" + y, tile)
    return tile
  }
  const coarse = add(level, column, row, 0, 2)
  const draw = (tile?: ReturnType<typeof add>) => update({ renderedTiles: new Map(tile ? [[0, tile]] : []) })
  const height = (mode: string) => query.queryElevation(geo, mode)
  draw(coarse)
  assert.equal(query.getDisplacementMap(geo), undefined)
  assert.equal(query.sampleHeight(geo), query.getHeight(geo, level))
  assert.ok(Math.abs(height("displayed").height) < 0.001)
  assert.equal(height("displayed").sourceId, "mapterhorn")
  assert.ok(Math.abs(height("source").height) < 0.001)

  const survey = add(level, column, row, 80, 3)
  const promoted = height("source")
  assert.equal(promoted.sourceId, "regional-pack")
  assert.ok(Math.abs(promoted.height - 80) < 0.001)
  assert.notEqual(promoted.sourceRevision, height("displayed").sourceRevision)
  assert.ok(Math.abs(height("displayed").height) < 0.001)
  const { geometry } = survey.objects[0]
  const morph = { delta: new Float32Array(9).fill(-80), min: -80, max: -80, factor: 1 }
  geometry.userData.terrainTransition = morph
  const record = {
    tile: survey,
    mesh: survey.objects[0],
    position: geometry.attributes.position,
    matrix: matrix.clone().setPosition(survey.center),
  }
  const camera = new THREE.PerspectiveCamera()
  camera.position.copy(up).multiplyScalar(R + 300)
  camera.lookAt(0, 0, 0)
  for (const factor of [1, 0.7, 0.5, 0.6, 0.25, 0]) {
    morph.factor = factor
    draw(survey)
    const displayed = height("displayed")
    assert.equal(displayed.sourceRevision, promoted.sourceRevision)
    assert.deepEqual(height("source"), promoted)
    assert.ok(Math.abs(displayed.height - (pick(ray, [record]).length() - R)) < 0.001)
    assert.ok(Math.abs(displayed.height - 80 * (1 - factor)) < 0.001)
    // A fixed eye must not chase the interpolated surface and reverse tile refinement.
    assert.ok(Math.abs(query.getCameraTarget(camera).length() - R - 80) < 0.001)
  }
  const crop = add(level + 1, column * 2 + 1, row * 2 + 1, 80, 3, {
    terrainSourceLevel: level, terrainSourceRevision: promoted.sourceRevision,
  })
  draw()
  assert.equal(height("displayed"), undefined)
  assert.deepEqual(height("source"), promoted)
  survey.disposed = true
  const inherited = height("source")
  assert.equal(inherited.sourceRevision, promoted.sourceRevision)
  assert.equal(inherited.sourceLevel, promoted.sourceLevel)
  assert.ok(Math.abs(inherited.height - promoted.height) < 0.001)
  crop.disposed = true
  assert.equal(height("source"), undefined)

  // The fixture point is just southeast of (0, 0) at both zoom levels.
  add(10, 512, 512, 20, 1)
  const fine = add(14, 8192, 8192, 180, 2)
  for (const preferOpen of [false, true]) {
    source.usesOpenBase = preferOpen
    assert.equal(height("source").sourceId, "mapterhorn")
    assert.ok(Math.abs(height("source").height - 180) < 0.001)
  }
  // A cropped tile at equal native resolution uses provider preference.
  fine.objects[0].geometry.userData.attributeMetadata.position.terrainNativeSourceLevel = 10
  assert.equal(height("source").sourceId, "mapterhorn")
  source.usesOpenBase = false
  assert.equal(height("source").sourceId, "mapbox")
})

test("settled coarse terrain uses the geographic ray for both elevation modes", () => {
  const { createElevation } = require("./lib/earth-source.cts").load("elevation")
  const geometry = new THREE.PlaneGeometry(1200000, 1200000, 2, 2)
  geometry.attributes.position.setZ(4, 1600)
  const tile = { disposed: false,
    tileKey: { level: 5, column: 16, row: 16 },
    objects: [new THREE.Mesh(geometry)],
    center: new THREE.Vector3(R, 0, 0),
    boundingBox: {
      getRotationMatrix: () => new THREE.Matrix4().makeBasis(
        new THREE.Vector3(0, 1, 0), new THREE.Vector3(0, 0, 1), new THREE.Vector3(1, 0, 0),
      ),
    },
  }
  const source = {
    maxDataLevel: 5,
    getCachedElevationTile: (row: number, column: number, level: number) =>
      level === 5 && column === 16 && row === 16 ? tile : undefined,
  }
  const earth = createElevation(THREE, {}, source)
  earth.update({ renderedTiles: new Map([[0, tile]]) })
  const geo = { latitude: -3, longitude: 3.75 }
  const displayed = earth.elevationProvider.queryElevation(geo, "displayed")
  const finished = earth.elevationProvider.queryElevation(geo, "source")
  assert.ok(displayed && finished)
  assert.ok(Math.abs(displayed.height - finished.height) < 0.001)
  assert.equal(displayed.sourceRevision, finished.sourceRevision)

  earth.setSurvey({ pick() {}, masksTerrain: () => true })
  assert.equal(earth.elevationProvider.queryElevation(geo, "displayed"), undefined)
  assert.deepEqual(earth.elevationProvider.queryElevation(geo, "source"), finished)
})

test("only visible photo triangles that write the terrain mask hide displayed elevation", () => {
  const { createSurveyTerrainMask } = require("./lib/earth-source.cts").load("survey-light")
  const camera = new THREE.PerspectiveCamera(50, 1, 0.1, 200)
  camera.position.set(1000, 2000, 3000)
  camera.updateMatrixWorld()
  const group = new THREE.Group()
  // TilesGroup stops recursive raycasts before they reach fallback children.
  group.raycast = () => false
  const material = new THREE.MeshBasicMaterial({ stencilWrite: true, stencilRef: 64 })
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(10, 10), material)
  mesh.position.z = -40
  group.add(mesh)
  group.updateMatrixWorld(true)
  const opacity = { value: 1 }, clip = { value: 100 }
  const mask = createSurveyTerrainMask(THREE, camera, group, opacity, clip, new THREE.Vector2(800, 800))
  const ground = new THREE.Vector3(1000, 2000, 2940)
  assert.equal(mask(ground), true)
  assert.equal(mask(ground.clone().setX(1016)), false)
  material.stencilWrite = false
  assert.equal(mask(ground), false)
  material.stencilWrite = true
  mesh.visible = false
  assert.equal(mask(ground), false)
  mesh.visible = true
  opacity.value = 0
  assert.equal(mask(ground), false)
  opacity.value = 1
  clip.value = 30
  assert.equal(mask(ground), false)
})

test("star lookup wraps across the meridian and retains the brightest coincident star", () => {
  const { rasterize } = require("./lib/earth-source.cts").load("star-atlas")
  const records = new ArrayBuffer(16)
  const data = new DataView(records)
  for (const i of [0, 8]) {
    data.setUint16(i, 0, true)
    data.setUint16(i + 2, 32768, true)
    data.setUint8(i + 7, i === 0 ? 255 : 64)
  }
  const atlas = rasterize(records)
  const left = 256 * 1024 * 4
  const right = left + 1023 * 4
  assert.equal(atlas.length, 2 * 1024 * 1024)
  for (const offset of [left, right]) {
    assert.equal(atlas[offset + 2] & 31, 31)
    assert.equal(atlas[offset + 1], 88)
  }
  assert.equal(atlas[left], 88)
  assert.equal(atlas[right], 168)
})

test("the browser probe catches an unlinked shader even when Chromium only warns", () => {
  const page = new ((require("node:events") as typeof import("node:events")).EventEmitter)()
  const errors = require("./lib/earth-browser.cts").browserErrors(page)
  const warning = (text: string) => page.emit("console", { type: () => "warning", text: () => text })
  const message = "WebGL: INVALID_OPERATION: useProgram: program not valid"
  warning("WebGL: GPU stall due to ReadPixels")
  warning(message)
  warning(message)
  assert.deepEqual(errors, [message])
})

test("shadow lighting overrides match the installed Three shader calls", () => {
  const { simpleLightingShadowChunk } = require("../@xyzmaps/harp-materials/lib/ShaderChunks/ShadowChunks.ts")
  for (const fn of ["RE_Direct", "RE_IndirectDiffuse", "RE_IndirectSpecular"]) {
    const args = new RegExp(fn + "_Map\\(([^)]+)\\)").exec(simpleLightingShadowChunk)![1]
    const names = args.split(",").map(arg => arg.trim().split(/\s+/).pop())
    assert.equal(new Set(names).size, names.length)
    const calls = THREE.ShaderChunk.lights_fragment_begin + THREE.ShaderChunk.lights_fragment_end
    assert.equal(names.length, new RegExp(fn + "\\s*\\(([^)]+)\\)").exec(calls)![1].split(",").length)
  }
})
