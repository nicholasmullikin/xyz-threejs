const { test } = (require("node:test") as typeof import("node:test"))
const assert: typeof import("node:assert/strict") = require("node:assert/strict")
const { load } = require("./lib/earth-source.cts")
const { scheduleCloudWind } = load("environment")

test("wind pacing responds to GPU cost, visibility and interaction, and disposes", () => {
  const original = {
    document: globalThis.document,
    performance: globalThis.performance,
    IntersectionObserver: globalThis.IntersectionObserver,
  }
  let now = 0,
    tick: (() => void) | null = null,
    observe,
    disconnected = false,
    updates = 0,
    gpu = 1,
    active = true
  const cleanup: Array<() => void> = []
  try {
    ;(globalThis as Record<string, unknown>).performance = { now: () => now }
    ;(globalThis as Record<string, unknown>).document = { hidden: false }
    ;(globalThis as Record<string, unknown>).IntersectionObserver = class {
      constructor(callback: (entries: Array<{ target: object; isIntersecting: boolean }>) => void) {
        observe = callback
      }
      observe() {}
      disconnect() {
        disconnected = true
      }
    }
    const map = {
      canvas: {},
      frameNumber: 0,
      targetDistance: 4000000,
      cameraIsMoving: false,
      earth: { performance: { gpuFrameMs: () => gpu } },
      update() {
        updates++
        this.frameNumber++
      },
    }
    const lifetime = {
      own: (fn: () => void) => cleanup.push(fn),
      interval(fn: () => void) {
        tick = fn
        cleanup.push(() => {
          tick = null
        })
      },
    }
    scheduleCloudWind(map, lifetime, () => active)
    const run = (count: number) => {
      for (let i = 0; i < count; i++) {
        now += 50
        tick!()
      }
    }
    run(10)
    assert.equal(updates, 10, "fast GPU keeps 20 Hz wind")
    now += 3000
    run(40)
    assert.equal(updates, 12, "only two wind frames during two seconds in orbit")
    map.targetDistance = 150000
    run(20)
    assert.equal(updates, 16, "regional wind refreshes four times per second")
    map.targetDistance = 10000
    gpu = 40
    run(40)
    assert.ok(updates >= 25 && updates < 29, "slow GPU reduces autonomous frame requests")
    const slowed = updates
    map.cameraIsMoving = true
    run(4)
    assert.equal(updates, slowed + 4, "interaction is never throttled")
    observe!([{ target: map.canvas, isIntersecting: false }])
    run(4)
    assert.equal(
      updates,
      slowed + 4,
      "offscreen canvas requests no wind frames",
    )
    observe!([{ target: map.canvas, isIntersecting: true }])
    ;(document as {hidden: boolean}).hidden = true
    run(4)
    assert.equal(updates, slowed + 4, "hidden document requests no wind frames")
    ;(document as {hidden: boolean}).hidden = false
    active = false
    run(4)
    assert.equal(updates, slowed + 4, "disabled clouds request no wind frames")
    cleanup.reverse().forEach(fn => fn())
    assert.ok(disconnected)
    assert.equal(tick, null)
  } finally {
    Object.assign(globalThis, original)
  }
})

test("orbital warm-up waits for quiet frames, runs once and cancels on teardown", t => {
  const { createClouds } = load("clouds")
  const THREE = require("three") as typeof import("three")
  t.mock.timers.enable({apis:["setTimeout"]})
  const globals = globalThis as Record<string, unknown>
  const saved = { window: globals.window, document: globals.document }
  t.after(() => Object.assign(globals, saved))
  globals.window = globalThis
  globals.document = { hidden: false }
  let compiled = 0, parallel = false
  const map = {
    scene: new THREE.Scene(),
    camera: new THREE.PerspectiveCamera(),
    renderer: {
      capabilities: { isWebGL2: true },
      extensions: { has: () => parallel },
      getDrawingBufferSize: (size: import("three").Vector2) => size.set(800, 600),
      getContext: () => ({isContextLost: () => false, flush() {}}),
      compile: () => compiled++,
    },
  }
  map.camera.position.set(11000000, 0, 0)
  const create = () => createClouds(THREE, map, { uniforms: {} }, {
    cloudPreset: { value: 0 }, lightsEnabled: { value: 0 }, nightMap: {value: null},
    cloudMap: {value: null}, cloudTime: {value: 0},
  }, "")
  const clouds = create()
  clouds.update(true, true)
  t.mock.timers.tick(200)
  clouds.update(true, true)
  t.mock.timers.tick(200)
  assert.equal(compiled, 0)
  clouds.update(false, true)
  t.mock.timers.tick(300)
  assert.equal(compiled, 0)
  clouds.update(true, true)
  t.mock.timers.tick(300)
  clouds.update(true, true)
  t.mock.timers.tick(300)
  assert.equal(compiled, 1)
  clouds.dispose()
  const cancelled = create()
  cancelled.update(true, true)
  cancelled.dispose()
  t.mock.timers.tick(300)
  assert.equal(compiled, 1)
  parallel = true
  const immediate = create()
  immediate.update(true, true)
  assert.equal(compiled, 2)
  immediate.dispose()
})
