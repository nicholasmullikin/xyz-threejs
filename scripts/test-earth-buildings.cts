const { test } = (require("node:test") as typeof import("node:test")),
  assert: typeof import("node:assert/strict") = require("node:assert/strict"),
  path = (require("node:path") as typeof import("node:path"))
const {
  source,
  sourceRequire: requireMap,
  load,
} = require("./lib/earth-source.cts")
const { coords } = load("buildings")
const tileCoordinates = (load("building-coordinates") as typeof import("../@xyzmaps/harp-earth/src/building-coordinates.ts"))
async function fixture(features: { id?: number; hidden?: boolean; unlit?: boolean; colour?: string | boolean; rings: number[][][] }[], height = 20, bottom = 5) {
  const { default: Pbf } = await import(requireMap.resolve("pbf"))
  const p = new Pbf()
  p.writeMessage(
    3,
    (_: null, layer: import("pbf").default) => {
      layer.writeStringField(1, "building")
      layer.writeVarintField(15, 2)
      layer.writeVarintField(5, 4096)
      for (const f of features)
        layer.writeMessage(
          2,
          (f: typeof features[number], feature: import("pbf").default) => {
            feature.writeVarintField(1, f.id || 1)
            feature.writeVarintField(3, 3)
            feature.writePackedVarint(2, [
              0,
              0,
              1,
              1,
              ...(f.hidden ? [2, 2] : []),
              ...(f.colour ? [3, 3] : []),
              ...(f.unlit ? [4, 4] : []),
            ])
            let x = 0,
              y = 0
            const commands = []
      for (const ring of f.rings) {
              commands.push(9)
            const delta = (a: number, b: number) => {
                const dx = a - x,
                  dy = b! - y
                commands.push((dx << 1) ^ (dx >> 31), (dy << 1) ^ (dy >> 31))
                x = a
                y = b
              }
              delta(ring[0][0], ring[0][1])
              commands.push(((ring.length - 1) << 3) | 2)
              for (const point of ring.slice(1)) delta(point[0], point[1])
              commands.push(15)
            }
            feature.writePackedVarint(4, commands)
          },
          f,
        )
      for (const key of [
        "render_height",
        "render_min_height",
        "hide_3d",
        "colour",
        "lit",
      ])
        layer.writeStringField(3, key)
      layer.writeMessage(4, (_: null, v: import("pbf").default) => v.writeDoubleField(3, height), null)
      layer.writeMessage(4, (_: null, v: import("pbf").default) => v.writeDoubleField(3, bottom), null)
      layer.writeMessage(4, (_: null, v: import("pbf").default) => v.writeBooleanField(7, true), null)
      layer.writeMessage(4, (_: null, v: import("pbf").default) => v.writeStringField(1,
        typeof features[0]?.colour === "string" ? features[0].colour : "#3972ab"), null)
      layer.writeMessage(4, (_: null, v: import("pbf").default) => v.writeBooleanField(7, false), null)
    },
    null,
  )
  return p.finish().slice().buffer
}
async function decode(buffer: ArrayBuffer) {
  const { buildTile } = await import(
    (require("node:url") as typeof import("node:url")).pathToFileURL(
      path.join(source, "building-geometry.ts"),
    ).href
  )
  return buildTile(buffer, 14, 4824, 6157)
}
test("outdoor lots follow campuses and businesses, excluding chargers and closed or underground sites", async () => {
  const { default: Pbf } = await import(requireMap.resolve("pbf"))
  const tile = new Pbf()
  tile.writeMessage(3, (_: null, layer: import("pbf").default) => {
    layer.writeStringField(1, "poi")
    layer.writeVarintField(15, 2)
    layer.writeVarintField(5, 4096)
    for (const key of ["class","lit","parking","indoor","access","subclass"]) layer.writeStringField(3,key)
    for (const v of ["parking","fast_food","fuel","no","underground","yes","charging_station"])
      layer.writeMessage(4, (_: null, value: import("pbf").default) => value.writeStringField(1,v), null)
    for (const [x, ...tags] of [
      [512,0,0], [530,0,1], [1024,0,0], [1536,0,2], [1780,0,2,5,6], [2048,0,2,1,3],
      [2560,0,0,2,4], [2564,0,1], [3072,0,2,3,5], [3584,0,2,4,3]
    ]) layer.writeMessage(2, (_: null, feature: import("pbf").default) => {
      feature.writeVarintField(3,1)
      feature.writePackedVarint(2,tags)
      feature.writePackedVarint(4,[9,2*x,2048])
    },null)
  },null)
  // A campus covers the otherwise isolated parking POI at (1024,1024).
  tile.writeMessage(3, (_: null, layer: import("pbf").default) => {
    layer.writeStringField(1,"landuse")
    layer.writeVarintField(15,2)
    layer.writeVarintField(5,4096)
    layer.writeStringField(3,"class")
    layer.writeMessage(4, (_: null, v: import("pbf").default) => v.writeStringField(1,"school"),null)
    layer.writeMessage(2, (_: null, feature: import("pbf").default) => {
      feature.writeVarintField(3,3)
      feature.writePackedVarint(2,[0,0])
      feature.writePackedVarint(4,[9,1792,1792,26,512,0,0,512,511,0,15])
    },null)
  },null)
  assert.deepEqual((await decode(tile.finish().buffer)).sitePoles,new Uint16Array([8192,16384,2,16384,16384,2,24576,16384,2]))
})
test("shop signs use the exterior wall, reject courtyards and share occupied slots", async () => {
  const { default: Pbf } = await import(requireMap.resolve("pbf"))
  const rings = [
    [[480,920],[736,920],[736,1128],[480,1128]],
    [[500,952],[500,1096],[675,1096],[675,952]],
  ]
  async function signs(xs: number[], unlit = false) {
    const pois = new Pbf()
    pois.writeMessage(3, (_: null, layer: import("pbf").default) => {
      layer.writeStringField(1, "poi")
      layer.writeVarintField(15, 2)
      layer.writeVarintField(5, 4096)
      layer.writeStringField(3, "class")
      layer.writeMessage(4, (_: null, value: import("pbf").default) => value.writeStringField(1,"cafe"), null)
      for (const x of xs) layer.writeMessage(2, (_: null, f: import("pbf").default) => {
        f.writeVarintField(3, 1)
        f.writePackedVarint(2, [0,0])
        f.writePackedVarint(4, [9,2*x,2048])
      }, null)
    }, null)
    const building = await fixture([{ rings, unlit }], 7, 0)
    const data = Buffer.concat([new Uint8Array(building), pois.finish()])
    const { chunks } = await decode(new Uint8Array(data).buffer)
    const lights: Uint16Array = chunks[0].fixtures || new Uint16Array()
    if(unlit) assert.equal(lights.length, 0)
    return lights.filter((value,i) => i%4===2 && value%256===255).length
  }
  const count = await signs([490,730])
  assert.ok(count > 0)
  assert.equal(await signs([490,490,730,730]),count)
  assert.equal(await signs([507,476]),0)
  assert.equal(await signs([490,730],true),0)
})

test("venue lights stay on the matching footprint and leave courtyard walls and height data intact", async()=>{
  const { default: Pbf } = await import(requireMap.resolve("pbf"))
  const tile = new Pbf()
  tile.writeMessage(3, (_: null, layer: import("pbf").default) => {
    layer.writeStringField(1, "poi")
    layer.writeVarintField(15, 2)
    layer.writeVarintField(5, 4096)
    layer.writeStringField(3,"subclass")
    for(const v of ["hotel","nightclub"])
      layer.writeMessage(4, (_: null, value: import("pbf").default) => value.writeStringField(1,v), null)
    for(const [x,kind] of [[300,0],[322,1],[1700,0]]) layer.writeMessage(2, (_: null, f: import("pbf").default) => {
      f.writeVarintField(3,1)
      f.writePackedVarint(2,[0,kind])
      f.writePackedVarint(4,[9,2*x,1200])
    },null)
  },null)
  const ring=(x:number,r:number)=>[[x-r,600-r],[x+r,600-r],[x+r,600+r],[x-r,600+r]]
  const buffer=await fixture([{rings:[ring(500,300),ring(500,100).reverse(),ring(1700,300),ring(1700,100).reverse()]}],42,0)
  const data=Buffer.concat([new Uint8Array(buffer),tile.finish()])
  const {chunks}=await decode(new Uint8Array(data).buffer)
  const {facadeData,uv}=chunks[0]
  let count=0
  for(let i=0;i<uv.length;i+=2){
    const info=facadeData[i+1]
    if(uv[i+1]<0)continue
    assert.equal(info%16384,uv[i+1]===0?420:0)
    assert.equal(info>>14,count++<16?2:0)
  }
  assert.equal(count,64)
})
test("building colors preserve named and abbreviated OSM colors", async () => {
  const ring = [[500, 500], [3500, 500], [3500, 3500], [500, 3500]]
  for (const [colour, expected] of [
    ["lightgrey", [211, 211, 211]], [" WHITE ", [255, 255, 255]],
    ["#3aF", [51, 170, 255]], ["black", [0, 0, 0]],
    ["red", [153, 51, 51]],
  ] as const) {
    const result = await decode(await fixture([{ rings: [ring], colour }]))
    assert.deepEqual(Array.from(result.chunks[0].color.slice(0, 3)), expected)
  }
  const { parseBuildingColor } = await import((require("node:url") as typeof import("node:url")).pathToFileURL(
    path.join(source, "building-geometry.ts"),
  ).href)
  assert.equal(parseBuildingColor("not-a-color"), undefined)
  assert.equal(parseBuildingColor("constructor"), undefined)
})
test("worker extrudes real heights, preserves courtyards, and omits hidden outlines", async () => {
  const ring = [
      [500, 500],
      [3500, 500],
      [3500, 3500],
      [500, 3500],
    ],
    hole = [
      [1500, 1500],
      [1500, 2500],
      [2500, 2500],
      [2500, 1500],
    ]
  const result = await decode(
    await fixture([
      { rings: [ring, hole], colour: true },
      { id: 2, rings: [ring], hidden: true },
    ]),
  )
  assert.equal(result.count, 1)
  let min = Infinity,
    max = -Infinity,
    roofArea = 0
  for (const chunk of result.chunks) {
    assert.deepEqual(Array.from(chunk.color.slice(0, 3)), [0x39, 0x72, 0xab])
    assert.equal(chunk.facadeData.length, chunk.uv.length)
    for (let j = 1; j < chunk.uv.length; j += 2) {
      const height = chunk.uv[j]
      assert.equal(chunk.facadeData[j], height === 5 ? 150 : 0, "distance below roof in decimetres")
    }
    assert.ok(chunk.index instanceof Uint16Array)
    assert.ok(chunk.position.length / 3 <= 65535)
    for (let i = 0; i < chunk.position.length; i += 3) {
      const h =
        Math.hypot(...result.origin.map((v: number, j: number) => v + chunk.position[i + j])) -
        6378137
      min = Math.min(min, h)
      max = Math.max(max, h)
      assert.ok(Number.isFinite(h))
      const n = Math.hypot(...chunk.normal.slice(i, i + 3)) / 32767
      assert.ok(Math.abs(n - 1) < 1e-4)
    }
    for (let k = 0; k < chunk.index.length; k += 3) {
      const [a, b, c] = chunk.index.slice(k, k + 3)
      const vec = (from: number, to: number) =>
        [0, 1, 2].map(
          j => chunk.position[to * 3 + j] - chunk.position[from * 3 + j],
        )
      const u = vec(a, b),
        v = vec(a, c)
      const cross = [
        u[1] * v[2] - u[2] * v[1],
        u[2] * v[0] - u[0] * v[2],
        u[0] * v[1] - u[1] * v[0],
      ]
      assert.ok(
        cross.reduce((sum, x, j) => sum + x * chunk.normal[a * 3 + j], 0) > 0,
        "triangle winding matches outward normal",
      )
      if (chunk.uv[a * 2 + 1] >= 0) continue
      assert.equal(
        chunk.uv[a * 2],
        (512 * 3000) / 4096,
        "roof width survives indexing",
      )
      const p = [a, b, c].map(i =>
        Array.from<number, number>(
          chunk.tileUv.slice(i * 2, i * 2 + 2),
          tileCoordinates.unpack,
        ),
      )
      roofArea +=
        Math.abs(
          (p[1][0] - p[0][0]) * (p[2][1] - p[0][1]) -
            (p[2][0] - p[0][0]) * (p[1][1] - p[0][1]),
        ) / 2
    }
  }
  assert.ok(Math.abs(min - 5) < 0.05, `min height ${min}`)
  assert.ok(Math.abs(max - 20) < 0.05, `roof height ${max}`)
  assert.ok(
    Math.abs(roofArea - (3000 ** 2 - 1000 ** 2) / 4096 ** 2) < 1e-6,
    "courtyard has no roof",
  )
})
test("packed tile coordinates preserve shared boundaries and unusually wide footprints", () => {
  const near = [-0.25, 0, 0.25, 1, 1.25]
  const far = [-2, 0, 1, 3]
  assert.ok(tileCoordinates.pack(near) instanceof Int16Array)
  assert.ok(tileCoordinates.pack(far) instanceof Float32Array)
  for (const values of [near, far])
    assert.deepEqual(
      Array.from(tileCoordinates.pack(values), tileCoordinates.unpack),
      values,
    )
})

test("building tile selection wraps longitude and clamps Mercator poles", () => {
  const a = coords(40.75, -73.98),
    b = coords(40.75, 286.02)
  assert.ok(Math.abs(a[0] - b[0]) < 1e-8)
  assert.ok(a[0] >= 0 && a[0] < 16384)
  for (const lat of [-90, 90]) {
    const [x, y] = coords(lat, 180)
    assert.ok(Number.isFinite(x) && Number.isFinite(y))
    assert.ok(y >= 0 && y < 16384)
  }
})

test("an aircraft view keeps the nearby streets in the building and road windows", () => {
  const { Vector3 } = requireMap("three")
  const { buildingWindow } = load("buildings"), { cityView } = load("night-view")
  const { mercator } = load("roads")
  const rad = Math.PI / 180
  const world = (lat: number, lon: number, height: number) =>
    new Vector3(Math.cos(lat*rad)*Math.cos(lon*rad), Math.cos(lat*rad)*Math.sin(lon*rad), Math.sin(lat*rad))
      .multiplyScalar(6378137 + height)
  const camera = { position: world(33.962309, -118.301349, 563), projectionMatrix: {elements: {5: 707.443/360}} }
  const worldTarget = world(33.889929, -118.247535, 29.5)
  const projection = {unprojectPoint: (p: import("three").Vector3) => ({
    latitude: Math.asin(p.z / p.length()) / rad, longitude: Math.atan2(p.y, p.x) / rad
  })}
  const map = {camera, projection, worldTarget, target: projection.unprojectPoint(worldTarget),
    tilt: 86.817, targetDistance: camera.position.distanceTo(worldTarget), zoomLevel: 13.51}
  const city = cityView(map), box = buildingWindow(map)
  assert.ok(map.targetDistance > 9400 && city.depth > 1800 && city.depth < 2000)
  assert.ok(city.zoom > 15 && box.right - box.left <= 4 && box.bottom - box.top <= 4)
  const road = mercator(city.center.latitude, city.center.longitude, 13)
  // Intersections across the near, middle and far parts of the LAX reference.
  for (const [lat, lon] of [[33.95279,-118.29173],[33.94552,-118.30027],[33.94554,-118.27973],[33.91643,-118.30041]]) {
    const [x, y] = coords(lat, lon).map(Math.floor)
    assert.ok(x+.5 >= box.left && x+.5 < box.right && y+.5 >= box.top && y+.5 < box.bottom)
    const p = mercator(lat, lon, 13)
    assert.ok(Math.abs(p.x-road.x) <= 1 && Math.abs(p.y-road.y) <= 1)
  }
  assert.equal(cityView({...map, tilt: 0}), undefined)
  assert.equal(cityView({...map, camera: {...camera, projectionMatrix: {elements: {5: 30}}}}), undefined)
})

test("disconnected footprints share their source finish but batch by location", async () => {
  const west = [[200, 100], [400, 100], [400, 300], [200, 300]]
  const east = west.map(([x, y]) => [x + 3500, y])
  const hidden = { rings: [west], hidden: true }
  const result = await decode(await fixture([
    { id: 23, rings: [east, west] },
    ...Array(119).fill(hidden),
  ]))
  assert.equal(result.count, 2)
  assert.equal(result.chunks.length, 2)
  const [left, right] = result.chunks
  assert.ok(left.baseUv[0] < 0 && right.baseUv[0] > 0)
  assert.deepEqual(left.facadeData, right.facadeData)
  assert.deepEqual(left.color, right.color)
})

test("exterior lamps follow individual ground-floor walls and their terrain revisions", async () => {
  const THREE = requireMap("three")
  const { createStyle } = load("building-material")
  const rings = Array.from({length: 24}, (_, i) => {
    const x = 100 + i * 100
    return [[x, 100], [x+48, 100], [x+48, 140], [x, 140]]
  })
  const bytes = await fixture([{ rings }], 6, 0)
  const { chunks: [chunk] } = await decode(bytes)
  const records: Uint16Array = chunk.fixtures
  assert.ok(records?.length > 4)
  assert.deepEqual(records, (await decode(bytes)).chunks[0].fixtures)
  assert.equal((await decode(await fixture([{ rings }], 6, 3))).chunks[0].fixtures, undefined)
  const geometry = new THREE.BufferGeometry()
  geometry.setAttribute("position", new THREE.BufferAttribute(chunk.position, 3))
  geometry.setAttribute("normal", new THREE.BufferAttribute(chunk.normal, 3, true))
  geometry.setAttribute("baseUv", new THREE.BufferAttribute(chunk.baseUv, 2))
  geometry.computeBoundingSphere()
  const tile = { center: new THREE.Vector3(6378137, 0, 0), tileKey: {column: 4824, row: 6157, level: 14} }
  const sunDirection = {value: new THREE.Vector3(1,0,0)}
  const lightsEnabled = {value: 1}
  const env = {localLights: true, uniforms: {lightsEnabled, nightRadiance: {value: 1}, regionalNight: {value: 1}}}
  let height = 42
  const style = createStyle(THREE, {zoomLevel: 15, renderer: {capabilities: {maxVertexTextures: 4}}, update() {}},
    { uniforms: {sunDirection} }, env, () => height)
  const mesh = new THREE.Mesh(geometry, style.create(tile))
  mesh.userData.feature = {objInfos: [{fixtures: records}]}
  const update = () => style.update(tile, mesh.material, height, mesh, false, undefined, performance.now()+900)
  update()
  assert.equal(mesh.children.length, 0)
  sunDirection.value.x = -1
  update()
  const lamps = mesh.children[0]
  const offsets = lamps.geometry.attributes.foundationHeight
  assert.equal(offsets.count, records.length / 4)
  assert.equal(lamps.material.uniforms.tileFade, mesh.material.uniforms.tileFade)
  for (let i = 0; i < records.length; i += 4) {
    const index = records[i]
    assert.ok(3*(index+1) < chunk.position.length)
    assert.equal(chunk.uv[index*2+1], 0)
    assert.equal(chunk.uv[index*2+3], 0)
    assert.equal(offsets.array[i/4], geometry.attributes.foundationHeight.array[index])
  }
  const initial = offsets.array[0]
  lightsEnabled.value = 0
  height += 10
  update()
  assert.equal(lamps.visible, false)
  lightsEnabled.value = 1
  update()
  assert.equal(mesh.children.length, 1)
  assert.equal(lamps.visible, true)
  assert.ok(offsets.array[0] > initial)
})

test("large building tiles split into WebGL1-compatible indexed chunks", async () => {
  const ring = [
    [500, 500],
    [3500, 500],
    [3500, 3500],
    [500, 3500],
  ]
  const result = await decode(
    await fixture(
      Array.from({ length: 3500 }, (_, id) => ({ id, rings: [ring] })),
    ),
  )
  assert.equal(result.count, 3500)
  assert.ok(result.chunks.length > 1)
  for (const chunk of result.chunks) {
    assert.ok(chunk.index instanceof Uint16Array)
    assert.ok(chunk.position.length / 3 <= 65535)
    for (const index of chunk.index)
      assert.ok(index < chunk.position.length / 3)
  }
})

test("survey height changes move the parapet with the roof and reverse without drift", async () => {
  const THREE = requireMap("three")
  const { createStyle } = load("building-material")
  const ring = [[500, 500], [3500, 500], [3500, 3500], [500, 3500]]
  const { chunks: [chunk] } = await decode(await fixture([{ rings: [ring] }], 6, 0))
  const geometry = new THREE.BufferGeometry()
  for (const name of ["uv", "baseUv", "tileUv", "facadeData"])
    geometry.setAttribute(name, new THREE.BufferAttribute(chunk[name], 2, name === "facadeData"))
  geometry.setIndex(new THREE.BufferAttribute(chunk.index, 1))
  geometry.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 10)
  const tile = {
    center: new THREE.Vector3(6378137, 0, 0),
    tileKey: { column: 4824, row: 6157, level: 14 },
    objects: [{ isMesh: true, geometry }],
  }
  let observation: { owner: typeof tile; revision: number; sample(x: number, y: number): { id: number; value: number } } | undefined
  const style = createStyle(
    THREE, { zoomLevel: 15, update() {} }, { uniforms: {} }, { uniforms: {} },
    () => 10, undefined, { roofSamples: () => observation },
  )
  const material = style.create(tile)
  for (const height of [12.44, 13.57, undefined]) {
    observation = height === undefined ? undefined : {
      owner: tile, revision: height,
      sample: (x: number, y: number) => ({ id: x + y * 100, value: height + 10 }),
    }
    style.update(tile, material, 1)
    const expected = height ?? 6
    assert.equal(chunk.facadeData[4 * 2 + 1], Math.round(expected * 10))
    assert.equal(chunk.facadeData[6 * 2 + 1], 0)
    assert.ok(Math.abs(chunk.uv[6 * 2 + 1] - expected) < 1e-4)
  }
})

test("building foundations use one height per footprint and refresh on local elevation changes", () => {
  const THREE = requireMap("three")
  const { createStyle } = load("building-material")
  let samples = 0,
    height = 120,
    updates = 0
  const getHeight = () => {
    samples++
    return height
  }
  const style = createStyle(
    THREE,
    { zoomLevel: 15, update: () => updates++ },
    { uniforms: {} },
    { uniforms: {} },
    getHeight,
  )
  const geometry = new THREE.BufferGeometry()
  geometry.setAttribute(
    "baseUv",
    new THREE.BufferAttribute(
      tileCoordinates.pack([
        0.1, 0.2, 0.1, 0.2, 0.1, 0.2, 0.6, 0.7, 0.6, 0.7, 0.6, 0.7,
      ]),
      2,
    ),
  )
  geometry.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 10)
  const tile = {
    center: new THREE.Vector3(6378137, 0, 0),
    tileKey: { column: 4824, row: 6157, level: 14 },
    objects: [] as { isMesh: boolean; geometry: import("three").BufferGeometry }[],
  }
  const material = style.create(tile)
  tile.objects.push({ isMesh: true, geometry })
  // An empty signature is valid when no terrain tiles are rendered.
  style.update(tile, material, "")
  assert.equal(samples, 2)
  assert.ok(Math.abs(geometry.boundingSphere.center.x - 120) < 1e-6)
  style.update(tile, material, "")
  assert.equal(samples, 2)
  height = 300
  style.update(tile, material, 1)
  assert.equal(samples, 4)
  assert.ok(Math.abs(geometry.boundingSphere.center.x - 300) < 1e-6)
  const secondGeometry = new THREE.BufferGeometry()
  secondGeometry.setAttribute(
    "baseUv",
    new THREE.BufferAttribute(tileCoordinates.pack([0.2, 0.3]), 2),
  )
  secondGeometry.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 5)
  const secondMaterial = style.create(tile)
  const secondMesh = {
    isMesh: true,
    geometry: secondGeometry,
    material: secondMaterial,
  }
  tile.objects.push(secondMesh)
  height = 500
  style.update(tile, secondMaterial, 1, secondMesh)
  assert.ok(Math.abs(secondGeometry.boundingSphere.center.x - 500) < 1e-6)
  assert.ok(Math.abs(geometry.boundingSphere.center.x - 300) < 1e-6)
  getHeight.dirtyCells = () => 1
  style.update(tile, material, 2)
  assert.equal(samples, 6)
  const foundation = geometry.attributes.foundationHeight.array
  assert.ok(foundation[0] > foundation[3])
  assert.ok(Math.abs(geometry.boundingSphere.center.x - 400) < 0.1)
  assert.ok(updates > 0)
  material.dispose()
  secondMaterial.dispose()
})

test("roof material matches page selection to the available sampler budget", () => {
  const THREE = requireMap("three"), { createStyle } = load("building-material")
  for (const [isWebGL2, maxTextures, expected] of [[false, 32, 5], [true, 8, 2], [true, 16, 5], [true, 32, 9]] as const) {
    const map = { zoomLevel: 15, update() {}, renderer: { capabilities: { isWebGL2, maxTextures } } }
    let limit
    const style = createStyle(THREE, map, { uniforms: {} }, { uniforms: {}, localLights: true }, () => 0,
      (_: unknown, n: number) => { limit = n; return { details: [] } })
    const tile = { center: new THREE.Vector3(6378137, 0, 0), tileKey: { column: 0, row: 0, level: 14 }, objects: [] as import("three").Mesh<import("three").BufferGeometry, import("three").ShaderMaterial>[] }
    const material = style.create(tile)
    const mesh = new THREE.Mesh(new THREE.BufferGeometry(), material)
    tile.objects.push(mesh)
    style.update(tile, material, 1, mesh)
    mesh.onBeforeRender()
    assert.equal(limit, expected - 1)
    assert.equal(Object.keys(material.uniforms).filter(k => k.startsWith("roofMap")).length, expected)
    material.dispose()
  }
})

test("building aerial interpolation respects GPU and geometry limits", () => {
  const THREE = requireMap("three"), { createStyle } = load("building-material")
  const make = (maxVertexTextures: number, maxVaryings: number | undefined) => {
    const map = { zoomLevel: 15, update() {}, renderer: { capabilities: { maxVertexTextures, maxVaryings } } }
    const style = createStyle(THREE, map, { uniforms: {} }, { uniforms: {} }, () => 0)
    const tile = { center: new THREE.Vector3(6378137, 0, 0), tileKey: { column: 0, row: 0, level: 14 }, objects: [] as import("three").Mesh<import("three").BufferGeometry, import("three").ShaderMaterial>[] }
    const material = style.create(tile), geometry = new THREE.BufferGeometry()
    geometry.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 100)
    const mesh = new THREE.Mesh(geometry, material)
    tile.objects.push(mesh)
    style.update(tile, material, 1, mesh)
    return { mesh, material, geometry }
  }
  for (const caps of [[0, 16], [4, 9]]) {
    const { material } = make(caps[0], caps[1])
    assert.equal(material.defines.EARTH_VERTEX_AERIAL, 0)
    material.dispose()
  }
  const { mesh, material, geometry } = make(4, 10)
  assert.equal(material.defines.EARTH_VERTEX_AERIAL, 1)
  mesh.onBeforeRender()
  assert.equal(material.uniforms.aerialVertexAllowed.value, 1)
  geometry.boundingSphere.radius = 1501
  mesh.onBeforeRender()
  assert.equal(material.uniforms.aerialVertexAllowed.value, 0)
  geometry.boundingSphere = null
  mesh.onBeforeRender()
  assert.equal(material.uniforms.aerialVertexAllowed.value, 0)
  material.dispose()
})

test("building updates use local revisions and sample only their own cache once per second", () => {
  const seen: unknown[][] = [],
    revisions: unknown[][] = [],
    cacheScans: unknown[] = []
  class Source {
    name: string
    enabled: boolean
    stats: Record<string, number>
    constructor() {
      this.name = "buildings"
      this.enabled = true
      this.stats = {}
    }
  }
  const { create } = load("buildings")
  const style = { update: (...args: unknown[]) => seen.push(args) }
  const map: Record<string, unknown> = {
    zoomLevel: 15,
    camera: { position: { length: () => 6378137 + 1000 } },
    update() {},
    addDataSource: () => Promise.resolve(),
    forEachCachedTile(visitor: (arg0: { memoryUsage: number; isVisible: boolean }) => void, source: unknown) {
      cacheScans.push(source)
      visitor({ memoryUsage: 100, isVisible: true })
    },
  }
  const height = () => 0
  height.revisionForTile = (...args: unknown[]) => {
    revisions.push(args)
    return args[0]
  }
  const buildings = create({}, map, height, style, new Source())
  const tile = {
    tileKey: { column: 12, row: 23, level: 14 },
    objects: [
      {
        isMesh: true,
        geometry: { boundingSphere: {} },
        material: {},
        userData: {},
      },
    ],
  }
  const entries = [
    { dataSource: buildings.source, visibleTiles: [] as unknown[], renderedTiles: new Map([[1, tile]]) },
  ]
  for (let i = 0; i < 100; i++) buildings.update(entries, "a")
  assert.equal(cacheScans.length, 1)
  assert.equal(cacheScans[0], buildings.source)
  assert.equal(buildings.stats.cacheBytes, 100)
  assert.equal(buildings.stats.visibleBytes, 100)
  assert.equal(seen.length, 100)
  assert.equal(seen[0][2], 12)
  assert.deepEqual(revisions[0], [12, 23, 14])
  const centers: [number, number][] = []
  buildings.source.warmCenter = (column: number, row: number) => centers.push([column, row])
  map.target = { latitude: 0, longitude: 0 }
  map.zoomLevel = 13
  buildings.update(entries, "a", true)
  entries[0].visibleTiles.push(tile)
  buildings.update(entries, "a", false)
  buildings.update(entries, "a", true)
  ;(map.target as { longitude: number }).longitude = 10
  buildings.update(entries, "a", true)
  map.zoomLevel = 15
  buildings.update(entries, "a", true)
  assert.deepEqual(centers, [[8191, 8191], [8191, 8191]])

  buildings.source.stationaryTileSelectionRevision = 0
  map.cameraIsMoving = true
  ;(map.target as { longitude: number }).longitude = -180
  map.zoomLevel = 13
  buildings.update(entries, "a", true, true)
  const near = buildings.source.approachFilter
  assert.ok(near({ column: 0, row: 8192 }))
  assert.equal(near({ column: 16383, row: 8192 }), false)
  assert.equal(near({ column: 1, row: 8192 }), false)
  assert.equal(centers.length, 2)
  buildings.update(entries, "a", false, true)
  assert.ok(buildings.source.approachFilter)
  map.cameraIsMoving = false
  const central = { tileKey: { column: 0, row: 8192 }, loadingFootprint: true, objects: [] as unknown[] }
  const neighbor = { tileKey: { column: 16383, row: 8192 }, loadingFootprint: true, objects: [] as unknown[] }
  entries[0].visibleTiles = [central, neighbor]
  buildings.update(entries, "a", false, true)
  assert.ok(buildings.source.approachFilter, "keep the center prioritized after arrival")
  central.loadingFootprint = false
  buildings.update(entries, "a", false, true)
  assert.equal(buildings.source.approachFilter, undefined)
  assert.equal(buildings.source.stationaryTileSelectionRevision, 2)
  map.zoomLevel = 15
  buildings.update(entries, "a")
  const touches: number[] = []
  const active = [[0, 8192], [16383, 8192], [1, 8192], [0, 8191]].map(
    ([column, row]) => ({ tileKey: { column, row }, loadingFootprint: true, objects: [] as unknown[] }),
  )
  map.visibleTileSet = {
    getCachedTile(source: unknown, key: { column: number; row: number }) {
      assert.equal(source, buildings.source)
      touches.push(key.column)
      return active.find(tile => tile.tileKey === key)
    },
  }
  entries[0].visibleTiles = active
  ;(map.target as { longitude: number }).longitude = -180
  map.zoomLevel = 14
  buildings.update(entries, "a")
  assert.deepEqual(touches.splice(0), [0, 16383])
  buildings.update([], "a")
  assert.deepEqual(touches.splice(0), [0, 16383])
  ;(map.target as { longitude: number }).longitude = 0
  buildings.update([], "a")
  ;(map.target as { longitude: number }).longitude = -180
  buildings.update([], "a")
  assert.deepEqual(touches, [])
  active[0].loadingFootprint = false
  map.zoomLevel = 13
  buildings.update(entries, "a")
  assert.deepEqual(touches.splice(0), [16383])
  buildings.setEnabled(false)
  buildings.update([], "a")
  assert.deepEqual(touches, [])
})

test("drag picking follows displaced roofs and rejects clipped or fading walls", () => {
  const THREE = requireMap("three")
  const { pickBuilding } = load("buildings")
  const center = new THREE.Vector3(6378137, 0, 0)
  const ray = new THREE.Ray(center.clone(), new THREE.Vector3(-1, 0, 0))
  ray.origin.x += 300
  const geometry = new THREE.BufferGeometry()
  geometry.setAttribute("position", new THREE.Float32BufferAttribute([50,-5,-5,50,5,-5,50,0,5], 3))
  geometry.setIndex([0,1,2])
  const tileUv = new THREE.Int16BufferAttribute(new Int16Array(6), 2)
  geometry.setAttribute("tileUv", tileUv)
  geometry.setAttribute("foundationHeight", new THREE.Uint16BufferAttribute([7000,7000,7000], 1, true))
  geometry.computeBoundingSphere()
  geometry.boundingSphere.radius += 100
  const tileFade = { value: 1 }
  const mesh = new THREE.Mesh(geometry, new THREE.ShaderMaterial({ uniforms: { tileFade } }))
  const pick = () => pickBuilding(THREE, ray, [{ center, objects: [mesh] }])
  assert.ok(Math.abs(pick().x - center.x - (50 + 7000 * 10000 / 65535 - 999.5)) < 1e-6)
  tileFade.value = 0
  assert.equal(pick(), undefined)
  tileFade.value = 1
  const edge = new THREE.Vector4(1, 0, 0, 0)
  mesh.material.uniforms.edgeGap = { value: edge }
  geometry.setAttribute("baseUv", new THREE.Int16BufferAttribute(new Int16Array(6).fill(-16384), 2))
  geometry.setAttribute("facadeData", new THREE.Uint16BufferAttribute(new Uint16Array(6), 2, true))
  assert.ok(pick())
  ray.origin.x += 2000
  assert.equal(pick(), undefined)
  edge.x = 0
  assert.ok(pick())
  tileUv.array.fill(17000)
  assert.equal(pick(), undefined)
})

test("untagged walls vary across adjacent IDs while tagged walls keep the source color", async () => {
  const rings = [[[500, 500], [3500, 500], [3500, 3500], [500, 3500]]]
  async function wall(id: number, colour?: string | undefined) {
    const { chunks: [chunk] } = await decode(await fixture([{ id, rings, colour }]))
    const vertex = chunk.uv.findIndex((v: number, i: number) => i % 2 && v >= 0) >> 1
    assert.ok(vertex >= 0)
    return Array.from(chunk.color.slice(vertex * 3, vertex * 3 + 3))
  }
  assert.notDeepEqual(await wall(1), await wall(2))
  assert.deepEqual(await wall(1, "#37a"), [51, 119, 170])
})

test("fading building chunks share a depth material and skip the extra draw once opaque", () => {
  const THREE = requireMap("three"), { createStyle } = load("building-material")
  const center = new THREE.Vector3(6378137, 0, 0)
  const map = { zoomLevel: 12.8, frameNumber: 0, camera: { position: center.clone() }, update() {} }
  const style = createStyle(THREE, map, { uniforms: {} }, { uniforms: {} }, () => 0)
  const tile = {
    center,
    objects: [] as import("three").Mesh<import("three").BufferGeometry, import("three").ShaderMaterial>[],
  }
  const material = style.create(tile)
  material.userData.earthBuilding.start -= 1000
  for (let i = 0; i < 2; ++i) {
    const geometry = new THREE.BufferGeometry()
    geometry.boundingSphere = new THREE.Sphere(new THREE.Vector3(i * 200, 0, 0), 50)
    tile.objects.push(new THREE.Mesh(geometry, material))
  }
  const update = () => {
    map.frameNumber++
    for (const mesh of tile.objects) style.update(tile, material, 1, mesh)
  }
  update()
  assert.equal(material.transparent, true)
  const masks = tile.objects.map(mesh => {
    const [mask] = mesh.children as import("three").Mesh<import("three").BufferGeometry, import("three").Material>[]
    assert.equal(mask.geometry, mesh.geometry)
    assert.ok(mask.renderOrder < mesh.renderOrder)
    assert.equal(mask.material.colorWrite, false)
    assert.equal(mask.material.depthWrite, true)
    return mask
  })
  assert.equal(masks[0].material, masks[1].material)
  map.zoomLevel = 15
  update()
  assert.equal(material.transparent, false)
  assert.ok(masks.every(mask => !mask.visible))
  map.camera.position.x += 8050
  update()
  assert.equal(material.transparent, true)
  assert.equal(masks[0].visible, true)
  assert.equal(masks[1].visible, false)
  map.camera.position.x += 950
  update()
  assert.ok(masks.every(mask => mask.visible))
  assert.ok(tile.objects.every(mesh => mesh.children.length === 1))
  masks[0].material.dispose()
  material.dispose()
})

test("building edges follow missing neighbors and clear on the completion frame", () => {
  const THREE = requireMap("three")
  const { createStyle, arrival } = load("building-material")
  const map = { zoomLevel: 15, update() {}, frameNumber: 0, camera: { position: new THREE.Vector3() } }
  const style = createStyle(THREE, map, { uniforms: {} }, { uniforms: {} }, () => 0)
  const tile = { center: new THREE.Vector3(0, 0, 2000), tileKey: { column: 0, row: 2 } }
  const material = style.create(tile)
  material.userData.earthBuilding.start = 0
  const mesh = new THREE.Mesh(new THREE.BufferGeometry(), material)
  mesh.geometry.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 200)
  const neighbor = { start: 1000 }
  const frame = (now: number) => {
    map.frameNumber++
    const arrivals = new Map([[2 * 16384 + 16383, arrival(neighbor, now, true)]])
    style.update(tile, material, 0, mesh, true, arrivals, now)
    return material.uniforms.edgeGap.value.toArray()
  }
  mesh.geometry.setAttribute("baseUv", new THREE.Int16BufferAttribute([0, 0], 2))
  assert.deepEqual(frame(1000), [1, 0, 0, 0])
  assert.equal(mesh.children.length, 0, "interior chunk needs no edge depth draw")
  mesh.geometry.setAttribute("baseUv", new THREE.Int16BufferAttribute([-16000, 0], 2))
  assert.deepEqual(frame(1000), [1, 0, 0, 0])
  assert.equal(mesh.children[0].material.uniforms.edgeGap, material.uniforms.edgeGap)
  assert.deepEqual(frame(1190), [0.5, 0, 0, 0])
  assert.deepEqual(frame(1380), [0, 0, 0, 0])
  assert.equal(material.transparent, false)
  assert.equal(mesh.children[0].visible, false)
  mesh.children[0].material.dispose()
  material.dispose()
})

test("building arrival keeps its initial duration across a camera reversal", () => {
  const THREE = requireMap("three"), { createStyle } = load("building-material")
  const style = createStyle(THREE, { zoomLevel: 15, update() {} }, { uniforms: {} }, { uniforms: {} }, () => 0)
  const tile = { center: new THREE.Vector3(), objects: [] as import("three").Mesh<import("three").BufferGeometry, import("three").ShaderMaterial>[] }
  for (const approaching of [true, false]) {
    const material = style.create(tile)
    material.userData.earthBuilding.start -= 500
    style.update(tile, material, 1, undefined, approaching)
    const before = material.uniforms.tileFade.value
    assert.equal(before === 1, approaching)
    style.update(tile, material, 1, undefined, !approaching)
    assert.ok(material.uniforms.tileFade.value >= before)
    assert.equal(material.uniforms.tileFade.value === 1, approaching)
    material.dispose()
  }
})
