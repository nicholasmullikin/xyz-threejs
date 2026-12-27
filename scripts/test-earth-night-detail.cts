const { test } = (require("node:test") as typeof import("node:test"))
const assert: typeof import("node:assert/strict") = require("node:assert/strict")
const { load, sourceRequire } = require("./lib/earth-source.cts")
const { createNightDetail } = load("night-detail")
const THREE = sourceRequire("three")

test("night page changes preserve shared lights and reverse without a full fade", () => {
  const map = { zoomLevel: 9, target: { latitude: 12, longitude: 120 },
    renderer: { capabilities: { isWebGL2: true } }, update() {} }
  const sky = { uniforms: { sunDirection: { value: new THREE.Vector3(0, -1, 0) } } }
  const uniforms = {
    nightDetailMap: {} as {value: import("three").Texture | null}, nightPilotBlend: {}, lightsEnabled: { value: true },
    nightCenter: { value: new THREE.Vector2() }, nightDetailFade: { value: 0 },
    nightOverlap: { value: new THREE.Vector3() },
    nightRegionOverlap: { value: new THREE.Vector3() },
  }
  const status = { nightPageRequests: 0, nightPage: undefined as string | undefined }
  let resolve
  const detail = createNightDetail(THREE, map, sky, { load(url: string, done: (texture: import("three").Texture) => void) { resolve = done } }, uniforms, status)
  const tick = (t: number) => detail.update("a", t)
  const overlap = uniforms.nightOverlap.value
  ;(global as Record<string, unknown>).document = { hidden: false }
  try {
    tick(0)
    tick(170)
    const first = new THREE.Texture()
    resolve!(first)
    tick(180)
    tick(550)
    assert.equal(status.nightPage, "13-3")
    map.target.latitude = 11
    tick(560)
    tick(730)
    resolve!(new THREE.Texture())
    tick(905)
    assert.equal(overlap.z, .5)
    assert.equal(uniforms.nightDetailFade.value, 1)
    map.target.latitude = 12
    tick(1080)
    assert.equal(overlap.z, 0)
    assert.equal(uniforms.nightDetailMap.value, first)
    map.target.latitude = 11
    tick(1090)
    tick(1260)
    resolve!(new THREE.Texture())
    tick(1610)
    assert.equal(status.nightPage, "13-4")
    assert.deepEqual(overlap.toArray(), [13/16, 5/8, 1])
    assert.equal(uniforms.nightDetailFade.value, 1)
    tick(1960)
    assert.equal(overlap.z, 0)
    uniforms.lightsEnabled.value = false
    tick(2310)
    assert.equal(uniforms.nightDetailMap.value, null)
  } finally {
    detail.dispose()
    delete (global as Record<string, unknown>).document
  }
})

test("regional night tiles wrap longitude and hold the same window at the Mercator limits", () => {
  const { regionalWindow } = load("night-pilot")
  const at = (latitude: number, longitude: number, window?: {x: number; y: number}) => regionalWindow({latitude, longitude}, window)
  const first = at(0, 179.9)
  assert.deepEqual(first, {x: -2, y: 62})
  assert.equal(at(0, -179.9, first), first)
  assert.equal(at(0, 180.2, first), first)
  assert.deepEqual(at(0, -175, first), {x: 0, y: 62})
  for (const latitude of [-84.99, 84.99]) {
    const polar = at(latitude, 0)
    assert.equal(polar.y, latitude > 0 ? 0 : 124)
    assert.equal(at(latitude, 0, polar), polar)
  }
})

test("regional atlas holds old detail through a failed request and reuses overlapping tiles", () => {
  const { createNightPilot } = load("night-pilot")
  const uniforms = {
    nightRegion: { value: new THREE.Vector2() },
    nightRegionOverlap: { value: new THREE.Vector3() },
    nightPilotBlend: {}, nightDetailMap: {} as {value: import("three").Texture | null},
  }
  const status: { nightPage?: string; nightRegionPage?: string; nightRegionRequests?: number; nightRegionBytes?: number; nightPilot?: { blend: number; ready: boolean } } = {}, urls: string[] = []
  let complete, fail, disposed = 0
  const loader = { load(url: string, ok: (texture: {userData: {encodedBytes: number}; dispose(): void}) => void, _: unknown, error: () => void) {
    urls.push(url)
    complete = () => ok({userData: {encodedBytes: 20}, dispose() { disposed++ }})
    fail = error
    return () => {}
  } }
  ;(global as Record<string, unknown>).location = { search: "?nightImagery=regional" }
  ;(global as Record<string, unknown>).document = { hidden: false, createElement: () => ({
    getContext: () => ({ fillRect() {}, drawImage() {} }),
  }) }
  const pilot = createNightPilot(THREE, { update() {} }, loader, uniforms, status, () => {})
  const page = {}, target = { latitude: 0, longitude: 179.9 }
  let now = performance.now()
  const tick = (step = 64) => pilot.update(page, target, now += step)
  try {
    tick()
    for (let i = 0; i < 16; i++) {
      tick(220)
      complete!()
    }
    for (let i = 0; i < 10; i++) tick()
    assert.equal(status.nightPilot!.blend, 1)
    assert.equal(new Set(urls).size, 16)
    assert.ok(urls.every(url => /\/7\/6[2-5]\/(126|127|0|1)\.png$/.test(url)))
    const old = uniforms.nightDetailMap.value
    target.longitude = -179.9
    tick()
    assert.equal(disposed, 0)
    target.longitude = -175
    tick()
    assert.equal(disposed, 8)
    tick(220)
    fail!()
    tick()
    assert.equal(urls.length, 17)
    assert.equal(uniforms.nightDetailMap.value, old)
    for (let i = 0; i < 8; i++) {
      tick(i ? 64 : 31000)
      complete!()
    }
    for (let i = 0; i < 12; i++) {
      tick()
      assert.equal(status.nightPilot!.blend, 1)
    }
    assert.equal(urls.length, 25)
    assert.notEqual(uniforms.nightDetailMap.value, old)
    assert.equal(uniforms.nightRegionOverlap.value.z, 0)
    assert.equal(status.nightPilot!.ready, 16)
  } finally {
    pilot.dispose()
    delete (global as Record<string, unknown>).location
    delete (global as Record<string, unknown>).document
  }
  assert.equal(disposed, 24)
})

test("radiance pages use the study grid and retain the same window across the date line", () => {
  const { regionalWindow } = load("night-pilot")
  const at = (latitude: number, longitude: number, previous?: { x: number; y: number }) =>
    regionalWindow({ latitude, longitude }, previous, true)
  const first = at(0, 179.99)
  assert.deepEqual(first, { x: -1, y: 39 })
  assert.equal(at(0, -179.99, first), first)
  assert.deepEqual(at(24.6954397, 46.7283287), { x: 100, y: 28 })
  assert.deepEqual(at(0, 2.25), { x: 80, y: 39 })
})

test("the radiance coverage mask matches every shipped page including empty ocean cells", () => {
  const { radianceCoverage } = load("radiance-coverage")
  const { example } = require("./lib/earth-source.cts")
  const pages = new Set(require("node:fs").readdirSync(example + "/resources/radiance"))
  assert.equal(radianceCoverage.length, 1600)
  for (let i=0; i<12800; i++) {
    const key = (i%160)+"-"+Math.floor(i/160)+".png"
    assert.equal(!!(radianceCoverage.charCodeAt(i>>>3) & (1<<(i&7))), pages.has(key), key)
  }
})

test("overview bins retain isolated lights and combine power across source seams", () => {
  const { accumulate, encodePower } = require("./build-earth-environment.cts")
  const power = new Uint32Array(3)
  accumulate(power, 3, 2, Uint8Array.of(255, 0, 60, 0, 0, 60), 3, 0, 0)
  accumulate(power, 3, 2, Uint8Array.of(80, 0, 0, 80, 0, 0), 3, 3, 0)
  assert.deepEqual([...encodePower(power, 2)], [128, 71, 0])
})

test("measured light overviews fade separately from local imagery on a round trip", () => {
  const map = { zoomLevel: 4.875, target: { latitude: 24.695, longitude: 46.728 }, update() {} }
  const sky = { uniforms: { sunDirection: { value: new THREE.Vector3(0, -1, 0) } } }
  const uniforms = {
    nightDetailMap: {}, nightPilotBlend: { value: 0 }, nightRadiance: { value: 0 },
    lightsEnabled: { value: true }, nightDetailFade: { value: 0 },
    nightCenter: { value: new THREE.Vector2() }, nightOverlap: { value: new THREE.Vector3() },
    nightRegion: { value: new THREE.Vector2() }, nightRegionOverlap: { value: new THREE.Vector3() }
  }
  const urls: string[] = []
  let finish: (() => void) | undefined
  const loader = { load(url: string, done: (t: import("three").Texture) => void) {
    urls.push(url)
    finish = () => done(new THREE.Texture())
    return () => {}
  } }
  const globals = global as Record<string, unknown>
  globals.location = { search: "?nightImagery=radiance&nightDetail=facilities" }
  globals.document = { hidden: false, createElement: () => ({
    getContext: () => ({ fillRect() {}, drawImage() {} })
  }) }
  const detail = createNightDetail(THREE, map, sky, loader, uniforms, { nightPageRequests: 0 })
  let now = 0
  function advance(zoom: number) {
    map.zoomLevel = zoom
    for (let i = 0; i < 20; i++) {
      detail.update("a", now += 64)
      finish?.()
      finish = undefined
    }
    return [uniforms.nightDetailFade.value, uniforms.nightPilotBlend.value]
  }
  try {
    assert.deepEqual(advance(4.875), [.5, 0])
    assert.deepEqual(advance(5.8), [1, 0])
    assert.deepEqual(urls, ["resources/earth/night/radiance/10-3.webp"])
    assert.deepEqual(advance(6.875), [1, .5])
    assert.equal(urls.length, 5)
    assert.deepEqual(advance(8), [1, 1])
    assert.deepEqual(advance(6.875), [1, .5])
    assert.deepEqual(advance(5), [THREE.MathUtils.smoothstep(5, 4, 5.75), 0])
    assert.deepEqual(advance(3), [0, 0])
  } finally {
    detail.dispose()
    delete globals.location
    delete globals.document
  }
})
