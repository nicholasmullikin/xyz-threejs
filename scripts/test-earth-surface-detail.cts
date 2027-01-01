const test = (require("node:test") as typeof import("node:test"))
const assert: typeof import("node:assert/strict") = require("node:assert/strict")
const { load } = require("./lib/earth-source.cts")
const { waterMask, SIDE, WATER_BYTES, oceanAt } = load("water-mask")
const { expand } = load("mapped-water")
const { nearest } = load("street-lights")
const { shadowBand } = (load("cloud-shadow-cache") as typeof import("../@xyzmaps/harp-earth/src/cloud-shadow-cache.ts"))
const { bounds, sourceTiles, patchInstances, pixelsPerDegree, latitudeAt } = (load("canopy-grid") as typeof import("../@xyzmaps/harp-earth/src/canopy-grid.ts"))

test("water coverage clips outside edges, preserves islands and skips intermittent water", () => {
  const ring = (x: number, y: number, w: number, h: number) =>
    [
      [x, y],
      [x + w, y],
      [x + w, y + h],
      [x, y + h],
      [x, y],
    ].map(([x, y]) => ({ x, y }))
  const features = [
    {
      type: 3,
      properties: {},
      loadGeometry: () => [ring(-5, -8, 155, 178), ring(21, 27, 72, 35)],
    },
    {
      type: 3,
      properties: { intermittent: 1 },
      loadGeometry: () => [ring(172, 0, 40, 240)],
    },
    { type: 3, properties: {}, loadGeometry: () => [ring(235, 165, 39, 110)] },
  ]
  const piers = {
    extent: SIDE * 2,
    length: 1,
    feature: () => ({
      type: 3,
      properties: { class: "pier" },
      loadGeometry: () => [ring(6, 20, 30, 12)],
    }),
  }
  const mask = waterMask(
    {
      extent: SIDE,
      length: features.length,
      feature: (i: number) => features[i],
    },
    piers,
  )
  const out = new Uint8Array(1024 * 1024)
  expand(mask, out, 256, 512)
  for (let y = 0; y < 256; y++)
    for (let x = 0; x < 256; x++) {
      const expected =
        (x < 150 &&
          y < 170 &&
          !(x >= 3 && x < 18 && y >= 10 && y < 16) &&
          !(x >= 21 && x < 93 && y >= 27 && y < 62)) ||
        (x >= 235 && y >= 165)
      assert.equal(out[(512 + y) * 1024 + 256 + x], expected ? 255 : 0)
    }
  assert.equal(out[511 * 1024 + 256], 0)
})

test("fixture selection wraps at the date line and limits the nearest visible lights", () => {
  const n = 8192,
    y = 4000
  const records = new Map([
    [y * n + n - 1, new Uint16Array([65500, 0, 58000, 0])],
    [y * n, new Uint16Array([14, 0, 8000, 0])],
  ])
  const lamps = nearest(records, 0, y / n, 40075017, 2)
  assert.equal(lamps.length, 2)
  assert.ok(lamps[0].mx < 0.00001 && lamps[1].mx > 0.9999)
  assert.ok(lamps.every((p: { r2: number }) => p.r2 < 10))
})

test("tilting west favors lights in view across the date line without expanding the radius", () => {
  const records = new Map([
    [8191, new Uint16Array([65536 - 12000, 0, 65536 - 27000, 0])],
    [0, new Uint16Array([20, 0, 12000, 0])],
  ])
  const view = { x: -1, y: 0, sin: 0.8, cos: 0.6, height: 675, focus: 800, px: 1.5, py: 2 }
  const [west] = nearest(records, 0, 0, 40075017, 1, view)
  assert.equal(west.id, 8191)
  assert.ok(west.r2 > 890 ** 2 && west.r2 < 900 ** 2)
  assert.equal(nearest(records, 0, 0, 40075017, 1, { ...view, x: 1 })[0].index, 2)
  assert.equal(nearest(records, 0, 0, 40075017, 4, view).length, 3)
  // Exactly at capacity the last rank still defines the soft edge.
  const full = nearest(records, 0, 0, 40075017, 3, { ...view, x: 1 })
  assert.ok(full[2].rank >= full[0].rank && full[2].rank >= full[1].rank)
})

test("a lamp at the orbit pivot keeps its slot when closer lamps enter the view", () => {
  const scale = 8192 * 65536
  const records = new Map([[0, new Uint16Array([100, 0, 300, 0, 500, 0])]])
  for (const x of [-1, 1]) {
    const view = { x, y: 0, sin: 0.8, cos: 0.6, height: 600, focus: 800, px: 1.5, py: 2 }
    const [lamp] = nearest(records, (300.5 - x * 800) / scale, 0, scale, 1, view)
    assert.equal(lamp.index, 2)
  }
})

test("cached near-ground cloud shadows stop before crossing a cloud shell", () => {
  const lat = 0,
    climate = 1.22,
    h = 1.8 * climate
  assert.deepEqual(shadowBand(8, lat, h, 10), [0, 0])
  assert.ok(shadowBand(8, lat, h - 0.25, 10)[1] < 0.25)
  assert.ok(shadowBand(8, lat, h + 0.25, 10)[0] > -0.25)
  assert.deepEqual(shadowBand(8, lat, 0, 10), [-0.65, 0.65])
})

test("canopy placement is bounded, deterministic and contained within the sampled patch", () => {
  const tile = { x: 10955, y: 26103, z: 16 },
    box = bounds(tile),
    rasters = new Map()
  for (const t of sourceTiles(box))
    rasters.set(t.x + "/" + t.y, { heights: new Uint8Array(65536).fill(16) })
  // Limiting a dense patch must not line up crowns at the same offset in each source cell.
  const dense = patchInstances(tile, box, rasters, 480, 0)
  const scale = 2 ** tile.z
  for (const axis of [0, 1]) {
    let cosine = 0, sine = 0
    for (let i = 0; i < dense.length; i += 5) {
      const degrees = axis === 0
        ? 360 * (tile.x + dense[i]) / scale
        : 84 - latitudeAt((tile.y + 1 - dense[i + 1]) / scale)
      const phase = degrees * pixelsPerDegree * 2 * Math.PI
      cosine += Math.cos(phase)
      sine += Math.sin(phase)
    }
    assert.ok(Math.hypot(cosine, sine) < 0.15 * dense.length / 5)
  }
  const first = patchInstances(tile, box, rasters, 20, 0),
    second = patchInstances(tile, box, rasters, 20, 0)
  assert.deepEqual(first, second)
  assert.equal(first.length, 100)
  for (let i = 0; i < first.length; i += 5) {
    assert.ok(
      first[i] >= 0 && first[i] < 1 && first[i + 1] >= 0 && first[i + 1] < 1,
    )
    assert.ok(first[i + 2] > 11 && first[i + 2] < 16 && first[i + 3] < 2)
  }
})

test("lunar surface orientation tracks geocentric JPL Horizons libration", () => {
  const { ephemeris, direction } = load("ephemeris"),
    { lunarOrientation } = load("lunar-orientation")
  // Horizons body 301, observer 500@399, observer quantity 14, east longitude.
  const refs = [
    ["2024-04-08T18:00Z", 1.951469, -0.437737],
    ["2025-06-21T12:00Z", -2.298946, -4.537606],
    ["2026-11-19T12:00Z", -7.146347, -2.772654],
    ["2027-12-21T00:00Z", 4.933296, 6.039597],
  ] as const
  for (const [time, lon, lat] of refs) {
    const utc = Date.parse(time),
      e = ephemeris(utc)
    const towardEarth = direction(
      { set: (...v: number[]) => v.map(n => -n) },
      e.moon,
      e.sidereal,
    )
    const axes = lunarOrientation(utc, e.sidereal, { set: (...v: number[]) => v })
    const [x, y, z] = [0, 3, 6].map(i =>
      towardEarth.reduce((dot: number, n: number, k: number) => dot + n * axes[i + k], 0),
    )
    assert.ok(Math.abs((Math.atan2(y, x) * 180) / Math.PI - lon) < 0.12, time)
    assert.ok(Math.abs((Math.asin(z) * 180) / Math.PI - lat) < 0.12, time)
  }
})

test("water masks upload only changed rectangles and fade on zoom-out without uploads", (t: import("node:test").TestContext) => {
  let now = 0
  t.mock.method(performance, "now", () => now)
  const THREE = require("./lib/earth-source.cts").sourceRequire("three")
  const { mappedWater } = load("mapped-water")
  const patches: Array<{ x: number; y: number; bytes: Uint8ClampedArray; dst: import("three").DataTexture }> = []
  const map = {
    target: { latitude: 0, longitude: 0 },
    zoomLevel: 15,
    update() {},
    renderer: {
      capabilities: { maxTextures: 16, isWebGL2: true },
      copyTextureToTexture(src: import("three").DataTexture, dst: import("three").DataTexture, region: null, offset: import("three").Vector2) {
        patches.push({
          x: offset.x,
          y: offset.y,
          bytes: new Uint8ClampedArray(src.image.data!),
          dst,
        })
      },
    },
  }
  const water = mappedWater(THREE, map),
    tiles = new Map()
  const entries = [{ dataSource: { name: "buildings" }, renderedTiles: tiles }]
  const tile = (x: number) => ({
    tileKey: { column: x, row: 8191 },
    waterMask: new Uint8Array(8192).fill(255),
  })
  try {
    tiles.set(0, tile(8191))
    water.update(entries, "a")
    const before = water.stats.uploadBytes
    tiles.set(1, tile(8192))
    water.update(entries, "a")
    assert.equal(water.stats.uploadBytes - before, 65536)
    assert.equal(patches.length, 1)
    assert.ok(patches[0].bytes.every((n: number) => n === 255))
    tiles.delete(0)
    water.update(entries, "a")
    assert.ok(patches[1].bytes.every((n: number) => n === 0))
    const { x, y, dst } = patches[1]
    assert.equal(dst.image.data![y * 1024 + x], 0)
    assert.equal(dst.image.data![patches[0].y * 1024 + patches[0].x], 255)
    now = 500
    const uniforms = {
      mappedWater: {}, waterFades: {} as { value: number[] }, waveDetail: {},
      waterPhase: { value: new THREE.Vector2() }, waterUv: { value: new THREE.Vector4() },
    }
    const uploads = water.stats.uploads
    for (const [zoom, expected] of [[15, 1], [13.55, 0.5], [13.1, 0], [14, 1]] as const) {
      map.zoomLevel = zoom
      water.update(entries, "a")
      water.bind({ defines: {}, uniforms }, { level: 14, column: 8192, row: 8191 })
      assert.equal(uniforms.waterFades.value[6], expected)
      assert.equal(water.stats.uploads, uploads)
    }
    map.zoomLevel = 15
    water.update(entries, "a")
    assert.equal(uniforms.waterFades.value[6], 1)
    tiles.set(0, tile(8191))
    tiles.delete(1)
    water.update(entries, "a")
    assert.equal(uniforms.waterFades.value[6], 0, "removed water cannot sustain a neighboring reflection")
    tiles.clear()
    water.update(entries, "a")
    assert.equal(water.stats.active, false)
  } finally {
    water.dispose()
  }
})

test("overlapping site pools conserve highlight detail and preserve the scene alpha channel", () => {
  const THREE = require("./lib/earth-source.cts").sourceRequire("three")
  const { streetLightMesh } = load("street-light-mesh")
  const map = { mapAnchors: new THREE.Group() }
  const batch = streetLightMesh(THREE, map, {}, 1, {}, "site")
  try {
    const m = map.mapAnchors.children[0].material
    assert.equal(m.blending,THREE.CustomBlending)
    assert.equal(m.blendSrc,THREE.OneFactor)
    assert.equal(m.blendDst,THREE.OneMinusSrcColorFactor)
    assert.equal(m.blendSrcAlpha,THREE.ZeroFactor)
    assert.equal(m.blendDstAlpha,THREE.OneFactor)
  } finally {
    batch.dispose()
  }
})
test("mapped lights retain the mesh and resample only invalidated terrain", () => {
  const THREE = require("./lib/earth-source.cts").sourceRequire("three")
  const { streetLightMesh } = load("street-light-mesh")
  const anchors = new THREE.Group()
  const map = {
    mapAnchors: anchors,
    projection: {
      projectPoint: (p: {altitude: number; longitude: number; latitude: number}, v: import("three").Vector3) =>
        v.set(6371000 + p.altitude, p.longitude, p.latitude),
    },
  }
  let count = 0
  let shading = false
  const handle = streetLightMesh(
    THREE,
    map,
    { atMercator: (_x: number, _y: number, normal?: import("three").Vector3) => {
      count++
      if (shading && normal) normal.set(1, -.25, .10).normalize()
      return 15
    } },
    8,
    {},
  )
  const center = { latitude: 1, longitude: 2, altitude: 0 }
  const records = [new Uint16Array(4), new Uint16Array(2)]
  const points = [0, 0, 1].map((id, i) => ({
    mx: 0.5 + i / 5000,
    my: 0.5,
    id,
    record: records[id],
    index: i,
  }))
  const versions = new Map([
    [0, 3],
    [1, 2],
  ])
  try {
    handle.update(points, center, versions)
    const mesh = anchors.children[0],
      attr = mesh.geometry.getAttribute("base")
    assert.equal(count, 9)
    handle.update(points, { ...center, longitude: 2.1 }, versions)
    assert.equal(count, 9)
    versions.set(1, 3)
    handle.update(points, center, versions)
    assert.equal(count, 12)
    shading = true
    versions.set(0, 4)
    handle.update(points, center, versions)
    assert.equal(count, 14, "two changed lights need one triangle lookup each")
    const slopes = mesh.geometry.getAttribute("slopeSeed")
    assert.ok(Math.abs(slopes.getX(0) - .25) < .00001)
    assert.ok(Math.abs(slopes.getY(0) + .1) < .00001)
    assert.equal(anchors.children[0], mesh)
    assert.equal(mesh.geometry.getAttribute("base"), attr)
    assert.equal(mesh.geometry.instanceCount, 3)
  } finally {
    handle.dispose()
  }
  assert.equal(anchors.children.length, 0)
})

test("local shadows redraw changed ridges and fade before releasing their atlas", (t: import("node:test").TestContext) => {
  const THREE = require("./lib/earth-source.cts").sourceRequire("three")
  const { createShadows } = load("local-shadows")
  let time = 1000,
    draws = 0
  t.mock.method(performance, "now", () => time)
  ;(global as Record<string, unknown>).document = { hidden: false }
  t.after(() => {
    delete (global as Record<string, unknown>).document
  })
  const renderer = new Proxy(
    {
      render: () => draws++,
      getContext: () => ({ isContextLost: () => false }),
    },
    { get: (target, key) => target[key as keyof typeof target] ?? (() => {}) },
  )
  const camera = new THREE.PerspectiveCamera()
  camera.position.set(6378237, 0, 0)
  const map = {
    camera,
    renderer,
    canvas: new EventTarget(),
    projection: { unprojectPoint: () => ({ latitude: 0, longitude: 0 }) },
    update() {},
  }
  const sun = new THREE.Vector3(1, 1, 0).normalize()
  const shadows = createShadows(
    THREE,
    map,
    { uniforms: { sunDirection: { value: sun } } },
    () => 0,
    false,
  )
  t.after(() => shadows.dispose())
  const geometry = new THREE.PlaneGeometry(2, 2, 2, 2)
  const offsets = new THREE.BufferAttribute(new Int16Array(9), 1, true)
  geometry.setAttribute("terrainSourceOffset", offsets)
  geometry.userData.terrainTransition = {
    delta: offsets.array,
    factor: 0.001,
    scale: 0.001,
  }
  const mesh = new THREE.Mesh(
    geometry,
    new THREE.ShaderMaterial({
      uniforms: {
        nightMap: { value: null },
        terrainSourceScale: { value: 32.767 },
      },
    }),
  )
  const tile = {
    tileKey: { level: 12, row: 1, column: 1 },
    center: new THREE.Vector3(6378137, 0, 0),
    objects: [mesh],
  }
  const draw = () =>
    shadows.update(
      [
        {
          dataSource: { name: "terrain" },
          renderedTiles: new Map([[1, tile]]),
        },
      ],
      "a",
    )
  shadows.setEnabled(true)
  draw()
  const offset = mesh.material.uniforms.localShadowOffset.value
  const start = offset.clone()
  camera.position.x += 0.125
  draw()
  assert.equal(draws, 1)
  assert.equal(offset.x - start.x, 0.125)
  offsets.array[4] = 20000
  offsets.needsUpdate = true
  time += 16
  draw()
  assert.equal(draws, 1)
  time += 1000
  draw()
  assert.equal(draws, 2)
  geometry.attributes.position.setZ(1, 20)
  geometry.attributes.position.needsUpdate = true
  time += 16
  draw()
  assert.equal(draws, 2)
  time += 1000
  draw()
  assert.equal(draws, 3)
  time += 1000
  draw()
  assert.equal(draws, 3)
  const strength = mesh.material.uniforms.localShadowStrength
  assert.equal(strength.value, 1)
  camera.position.x = 6378137 + 3300
  draw()
  assert.equal(strength.value, 0.5)
  camera.position.x = 6378137 + 3601
  draw()
  assert.equal(shadows.stats.active, false)
  camera.position.x = 6378137 + 100
  sun.set(0.05, Math.sqrt(1 - 0.05 ** 2), 0)
  draw()
  assert.ok(Math.abs(strength.value - 0.5) < 1e-6)
  sun.set(0, 1, 0)
  draw()
  assert.equal(shadows.stats.active, false)
})

test("offshore filtering fades toward land and gaps on either side of a tile", () => {
  const { SIDE, fillOffshore } = load("water-fetch")
  const mask = new Uint8Array(SIDE * SIDE).fill(255)
  const present = Array(16).fill(new Uint8Array(WATER_BYTES + 128).fill(255))
  const distance = new Uint8Array(mask.length)
  const middle = 64 * SIDE + 64
  mask[middle] = 0
  fillOffshore(mask, SIDE, present, 64, distance)
  assert.equal(distance[middle], 0)
  for (const step of [-1, 1, -SIDE, SIDE]) {
    assert.equal(distance[middle + step], 32)
    assert.equal(distance[middle + 8 * step], 255)
  }
  present[10] = false
  fillOffshore(mask, SIDE, present, 64, distance)
  assert.equal(distance[middle + 12], 0)
  assert.equal(distance[middle + 12 - SIDE], 32)
})

test("only ocean polygons contribute offshore samples in a mixed coastal tile", () => {
  const feature = (kind: string, x0: number, x1: number) => ({
    properties: { class: kind },
    type: 3,
    loadGeometry: () => [[{x:x0,y:0},{x:x1,y:0},{x:x1,y:SIDE},{x:x0,y:SIDE}]],
  })
  const features = [feature("lake", 0, 124), feature("ocean", 124, 244)]
  const bits = waterMask({ extent: SIDE, length: 2, feature: (i: number) => features[i] })
  assert.equal(bits.byteLength, WATER_BYTES + 128)
  const pixels = new Uint8Array(SIDE * SIDE)
  expand(bits, pixels, 0, 0, SIDE)
  for (let y = 0; y < 32; y++) for (let x = 0; x < 32; x++) {
    assert.equal(pixels[(y * 8 + 4) * SIDE + x * 8 + 4], x < 30 ? 255 : 0)
    assert.equal(!!oceanAt(bits, 32 + x, 64 + y), x >= 15 && x < 30)
  }
})

test("wall lighting wraps across the dateline, tracks direction and releases the grid", () => {
  const THREE = require("./lib/earth-source.cts").sourceRequire("three")
  const spill = load("facade-spill").facadeSpill(THREE)
  const { lampField, lampUv } = spill.uniforms
  const scale = 2 ** 23
  const target = { latitude: 0, longitude: 180 }
  const points = [{ mx: 1.5 / scale, my: 0.5 - 1.5 / scale }]
  spill.fill(points, target, 3 * scale)
  const tex = lampField.value
  const sample = (i: number, j: number) => Array.from<number>(tex.image.data.slice((j*256+i)*4, (j*256+i)*4+4))
  const [east, west, north, south] = sample(127, 128)
  assert.ok(east > 0 && north > 0)
  assert.deepEqual([west, south], [0, 0])
  assert.deepEqual(sample(100, 100), [0, 0, 0, 0])
  spill.update(0, 0.5, 3 * scale, new THREE.Vector3(-1, 0, 0), 1)
  assert.deepEqual(lampUv.value.toArray(), [0.5, 0.5, 1/768, 1])
  spill.fill(Array(20).fill(points[0]), target, 3 * scale)
  assert.equal(lampField.value, tex)
  assert.deepEqual(sample(127, 128), [255, 0, 255, 0])
  spill.fill([], target, 3 * scale)
  assert.deepEqual(sample(127, 128), [0, 0, 0, 0])
  let releases = 0
  tex.addEventListener("dispose", () => releases++)
  spill.clear()
  spill.clear()
  assert.equal(releases, 1)
  assert.equal(lampField.value, null)
  assert.equal(lampUv.value.w, 0)
})

test("street glow uses cached road centers even without mapped fixtures", () => {
  const THREE = require("./lib/earth-source.cts").sourceRequire("three")
  const spill = load("facade-spill").facadeSpill(THREE)
  const mask = new Uint8Array(256 * 256)
  mask[0] = 200
  const target = { latitude: 0, longitude: 0 }
  const street = (x: number, y: number) => x === 4096 && y === 4096 ? mask : undefined
  spill.fill([], target, 3 * 2 ** 23, street)
  const { data } = spill.uniforms.lampField.value.image
  const sample = (x: number, y: number) => Array.from<number>(data.slice((y*256+x)*4, (y*256+x)*4+4))
  const [east, west, north, south] = sample(128, 128)
  assert.ok(east > 0 && south > 0)
  assert.equal(west + north, 0)
  assert.deepEqual(sample(131, 131), [0, east, south, 0])
  assert.deepEqual(sample(150, 150), [0, 0, 0, 0])
  spill.fill([], target, 3 * 2 ** 23)
  assert.ok(data.every((v: number) => v === 0))
  spill.clear()
})

test("fixture coverage follows selected lamps across the dateline and clears on empty selections", () => {
  const THREE = require("./lib/earth-source.cts").sourceRequire("three")
  const coverage = load("lamp-coverage").lampCoverage(THREE)
  const {fixtureField,fixtureUv} = coverage.uniforms
  const scale=2**21, meters=16*scale
  const point={mx:1.5/scale, my:.5-1.5/scale, weight:1}
  coverage.fill([point], 1, .5, meters)
  const data=fixtureField.value.image.data
  const index=126*256+129
  assert.equal(data[index],255)
  assert.ok(data[index+1]>data[index+2] && data[index+2]>0)
  assert.equal(data[index+3],0)
  coverage.update(0,.5,meters,new THREE.Vector3(-1,0,0),.5)
  assert.deepEqual(fixtureUv.value.toArray(),[.5,.5,1/4096,.5])
  coverage.fill([{...point,weight:.5}], 1, .5, meters)
  assert.equal(data[index],127)
  coverage.fill([{...point,mx:8/scale}], 0, .5, meters)
  assert.equal(data[index],0)
  coverage.fill([], 0, .5, meters)
  assert.equal(fixtureField.value,null)
  assert.equal(fixtureUv.value.w,0)
})
