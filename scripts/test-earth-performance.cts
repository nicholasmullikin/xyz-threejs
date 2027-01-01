const test = (require("node:test") as typeof import("node:test")),
  assert: typeof import("node:assert/strict") = require("node:assert/strict")
const { load } = require("./lib/earth-source.cts")
const { createQualityController, createProfiler } = load("performance")
test("baked transmittance is byte-identical to physical integration", () => {
  const { width, height, data } = (load("atmosphere-lut") as typeof import("../@xyzmaps/harp-earth/src/atmosphere-lut.ts")).generate()
  const baked = (load("atmosphere-lut.json") as typeof import("../@xyzmaps/harp-earth/src/atmosphere-lut.json"))
  assert.equal(baked.width, width)
  assert.equal(baked.height, height)
  assert.deepEqual(Buffer.from(baked.rgba, "base64"), Buffer.from(data))
})
test("the planet blocks low sunlight at sea level before it reaches high peaks", () => {
  const { width, height, data } = (load("atmosphere-lut") as typeof import("../@xyzmaps/harp-earth/src/atmosphere-lut.ts")).generate()
  const red = (km: number, degrees: number) => {
    const x = Math.round((1 + Math.sin(degrees * Math.PI / 180)) * (width - 1) / 2)
    const y = Math.round(Math.sqrt(km / 100) * (height - 1))
    return data[4 * (y * width + x)]
  }
  assert.equal(red(0, -1), 0)
  assert.ok(red(4, -1) > 0)
  assert.ok(red(8, -1) > red(4, -1))
  assert.equal(red(8, -4), 0)
})
test("higher scattering orders match the offline integration and fade on the night side", () => {
  const { root } = require("./lib/earth-source.cts")
  const direct = (load("atmosphere-lut") as typeof import("../@xyzmaps/harp-earth/src/atmosphere-lut.ts")).generate()
  const table = require(
    (require("node:path") as typeof import("node:path")).join(root, "scripts/multiple-scattering.cts"),
  ).generate(direct)
  const baked = (load("multiple-scattering.json") as typeof import("../@xyzmaps/harp-earth/src/multiple-scattering.json"))
  assert.equal(baked.width, table.width)
  assert.equal(baked.height, table.height)
  assert.deepEqual(Buffer.from(baked.rgba, "base64"), Buffer.from(table.data))
  assert.ok(table.data[4 * (table.width - 1)] > table.data[0])
})
test("quality ignores startup, reduces sustained load, recovers slowly and does not oscillate", () => {
  const q = createQualityController()
  let now = 0
  const sample = (cpuMs: number, gpuMs: number | undefined, ready = true) =>
    q.observe({ now: (now += 200), cpuMs, gpuMs, ready, active: false })
  for (let i = 0; i < 100; i++) sample(100, 100, false)
  for (let i = 0; i < 10; i++) sample(100, 100)
  assert.equal(q.level, 0)
  for (let i = 0; i < 40; i++) sample(1, 18)
  assert.ok(
    q.level > 0,
    "GPU cost can lower quality even when CPU submission is cheap",
  )
  const reduced = q.level
  for (let i = 0; i < 30; i++) sample(1, 1)
  assert.equal(
    q.level,
    reduced,
    "short headroom does not immediately raise resolution",
  )
  for (let i = 0; i < 400; i++) sample(1, 1)
  assert.equal(q.level, 0, "quality recovers after sustained headroom")
  q.suspend()
  for (let i = 0; i < 10; i++) sample(100, undefined)
  assert.equal(q.level, 0, "resume warms up again")
})
test("profiler reads only available queries, rejects disjoint data and releases resources", () => {
  const listeners = new Map(),
    canvas = new EventTarget()
  let duration = 2000000,
    available = false,
    disjoint = false,
    reads = 0,
    deleted = 0,
    created = 0
  const ext = {
    TIME_ELAPSED_EXT: 1,
    QUERY_RESULT_AVAILABLE_EXT: 2,
    QUERY_RESULT_EXT: 3,
    GPU_DISJOINT_EXT: 4,
    createQueryEXT: () => ({ id: ++created }),
    beginQueryEXT() {},
    endQueryEXT() {},
    getQueryObjectEXT(_q: unknown, type: number) {
      if (type === 2) return available
      reads++
      return duration
    },
    deleteQueryEXT() {
      deleted++
    },
  }
  const gl = {
    getExtension: () => ext,
    isContextLost: () => false,
    getParameter: () => disjoint,
  }
  const original = (..._args: unknown[]) => {}
  const renderer = {
    render: original,
    capabilities: { isWebGL2: false },
    getContext: () => gl,
  }
  const map = {
    renderer,
    canvas,
    addEventListener: (k: string, v: () => void) => listeners.set(k, v),
    removeEventListener: (k: string) => listeners.delete(k),
  }
  const p = createProfiler(map)
  const frame = () => {
    listeners.get("render")()
    renderer.render({ userData: { earthPass: "cloudVolume" } }, {})
    listeners.get("didrender")()
  }
  for (let i = 0; i < 160; i++) frame()
  assert.equal(reads, 0)
  assert.ok(created <= 24, "unavailable queries cannot grow without bound")
  available = true
  frame()
  assert.ok(p.snapshot().gpu.cloudVolume.mean === 2)
  duration = 85000000
  for (let i = 0; i < 12; i++) frame()
  assert.equal(p.gpuOverloaded, false)
  for (let i = 0; i < 6; i++) frame()
  assert.equal(p.gpuOverloaded, true)
  disjoint = true
  frame()
  assert.deepEqual(p.snapshot().gpu, {})
  p.dispose()
  assert.equal(renderer.render, original)
  assert.equal(listeners.size, 0)
  assert.equal(deleted, created)
})
test("texture budget counts decoded pixels and mip levels rather than transfer bytes", () => {
  const { estimatedBytes } = load("textures")
  assert.equal(
    estimatedBytes({
      image: { width: 4096, height: 2048 },
      generateMipmaps: false,
    }),
    32 * 1024 * 1024,
  )
  assert.equal(
    estimatedBytes({
      image: { width: 512, height: 512 },
      generateMipmaps: true,
    }),
    1398100,
  )
  assert.equal(
    estimatedBytes({ image: { width: 1, height: 1 }, generateMipmaps: true }),
    4,
  )
  assert.equal(estimatedBytes({}), 0)
})
test("cloud quality reductions bound both pixels and volume samples", () => {
  const { renderBudget } = (load("cloud-model") as typeof import("../@xyzmaps/harp-earth/src/cloud-model.ts"))
  const normal = renderBudget(1440, 900, "low", true)
  const reduced = renderBudget(1440, 900, "low", true, {
    pixels: 50000,
    steps: 16,
  })
  assert.ok(reduced.width * reduced.height <= 50000)
  assert.equal(reduced.steps, 16)
  assert.ok(
    reduced.width * reduced.height * reduced.steps <
      normal.width * normal.height * normal.steps * 0.3,
  )
  assert.equal(
    renderBudget(100, 100, "low", false, { pixels: 50000, steps: 16 }).steps,
    16,
  )
})

test("navigation resolution follows distinct GPU samples and restores native on stop", () => {
  const { createNavigationQuality } = require("./lib/earth-source.cts").load(
    "performance",
  )
  const oldDocument = global.document
  ;(global as Record<string, unknown>).document = { hidden: false }
  try {
    let ms = 30
    const p: {gpuSample: number; gpuFrameMs(): number; gpuOverloaded?: boolean} = { gpuSample: 0, gpuFrameMs: () => ms },
      m: {pixelRatio: number; cameraIsMoving: boolean; dynamicPixelRatio?: number} = { pixelRatio: 2, cameraIsMoving: true }
    const q = createNavigationQuality(m, p)
    for (let i = 0; i < 25; i++) q.observe(1000 + i)
    assert.equal(
      m.dynamicPixelRatio,
      undefined,
      "one timing cannot lower quality",
    )
    for (let i = 0; i < 4; i++) {
      p.gpuSample++
      q.observe(2000 + i * 100)
    }
    assert.equal(m.dynamicPixelRatio, 1.6)
    m.pixelRatio = 0.35
    q.observe(2410)
    assert.equal(m.dynamicPixelRatio, 0.35, "a small software surface is never supersampled in motion")
    m.pixelRatio = 2
    m.cameraIsMoving = false
    q.observe(2600)
    assert.equal(m.dynamicPixelRatio, undefined)
    m.cameraIsMoving = true
    ms = 4
    for (let i = 0; i < 15; i++) {
      p.gpuSample++
      q.observe(7000 + i * 100)
    }
    assert.equal(m.dynamicPixelRatio, undefined)
    ms = 85
    p.gpuOverloaded = true
    p.gpuSample++
    q.observe(11000)
    assert.equal(m.dynamicPixelRatio, 1.3, "severe recent GPU history skips a step")
  } finally {
    if (oldDocument === undefined) delete (global as Record<string, unknown>).document
    else global.document = oldDocument
  }
})

test("navigation without GPU timers keeps a lower resolution only when frame delivery improves", () => {
  const { createFrameCadence } = require("./lib/earth-source.cts").load("frame-cadence")
  const control = createFrameCadence()
  let t = 0, level = 0
  const sample = (count: number, delta: number) => {
    for (let i = 0; i < count; i++) level = control.observe((t += delta), delta, level, 3)
  }
  sample(16, 33)
  assert.equal(level, 1)
  sample(20, 33)
  assert.equal(level, 0, "constant refresh or CPU bottleneck restores native resolution")
  sample(150, 33)
  assert.equal(level, 0, "cooldown prevents repeated trials")
  level = control.reset(level)
  sample(16, 40)
  assert.equal(level, 0, "short gestures retain the failed trial cooldown")
  t += 7000
  sample(8, 40)
  assert.equal(level, 1)
  sample(28, 23)
  assert.equal(level, 1, "faster delivery preserves the improvement")
})


test("short runs of missed presentation slots do not blur an otherwise fast view", () => {
  const { createFrameCadence } = load("frame-cadence") as typeof import("../@xyzmaps/harp-earth/src/frame-cadence.ts")
  const cadence = createFrameCadence()
  let now = 0, level = 0
  for (let i = 0; i < 64; i++) {
    const ms = i % 3 ? 28 : 16
    level = cadence.observe(now += ms, ms, level, 3)
    assert.equal(level, 0)
  }
  for (let i = 0; i < 16; i++) level = cadence.observe(now += 28, 28, level, 3)
  assert.equal(level, 1, "a sustained slowdown still scales down")
})

test("navigation recovers native resolution when the next target fits the GPU budget", t => {
  const { createNavigationQuality } = load("performance")
  const original = Object.getOwnPropertyDescriptor(globalThis, "document")
  Object.defineProperty(globalThis, "document", {configurable: true, value: {hidden:false}})
  t.after(() => {
    if (original) Object.defineProperty(globalThis, "document", original)
    else Reflect.deleteProperty(globalThis, "document")
  })
  let ms = 28
  const profiler = {gpuSample: 0, gpuFrameMs: () => ms}
  const map = {pixelRatio: 1, cameraIsMoving: true, dynamicPixelRatio: undefined}
  const quality = createNavigationQuality(map, profiler)
  const draw = () => quality.observe(150 * ++profiler.gpuSample)
  for (let i = 0; i < 3; i++) draw()
  assert.equal(map.dynamicPixelRatio, 0.8)
  ms = 12
  for (let i = 0; i < 20; i++) draw()
  assert.equal(map.dynamicPixelRatio, 0.8, "12 ms at 80% projects to 18.75 ms")
  ms = 10
  for (let i = 0; i < 12; i++) draw()
  assert.equal(map.dynamicPixelRatio, undefined)
})

test("software raster budgeting keeps unknown and hardware renderers at native resolution", () => {
  const { softwareRasterizer, softwarePixelRatio } = require("./lib/earth-source.cts").load("device-budgets")
  const make = (unmasked: string | undefined, masked = "WebKit WebGL") => ({
    RENDERER: 1,
    getParameter: (id: number) => id === 1 ? masked : unmasked,
    getExtension: () => unmasked && ({UNMASKED_RENDERER_WEBGL: 2}),
    isContextLost: () => false,
  })
  assert.equal(softwareRasterizer(make("ANGLE (Google, Vulkan (SwiftShader Device (Subzero)))")), true)
  assert.equal(softwareRasterizer(make(undefined, "llvmpipe, or similar")), true)
  assert.equal(softwareRasterizer(make("ANGLE (Intel, Mesa Intel Graphics)")), false)
  assert.equal(softwareRasterizer(make(undefined)), false)
  assert.equal(softwarePixelRatio(320, 280, 1), 1)
  assert.ok(Math.abs(3840 * 2160 * softwarePixelRatio(3840, 2160, 2) ** 2 - 150000) < 1e-6)
})

test("ground layers respect memory, pointer, GPU and network limits independently of location", () => {
  const { groundDefaults } = load("device-budgets")
  const renderer = {
    capabilities: { isWebGL2: true, maxTextures: 16 },
    getContext: () => ({ isContextLost: () => false, getParameter: () => "GPU", getExtension: () => null }),
  }
  const desktop = { deviceMemory: 8 }
  const waves = { reflection: "waves", lamps: false }
  const shared = { reflection: "shared", lamps: false }
  assert.deepEqual(groundDefaults(desktop, renderer, false), { reflection: "coastal", lamps: true })
  assert.deepEqual(groundDefaults({ deviceMemory: 4 }, renderer, false), waves)
  assert.deepEqual(groundDefaults(desktop, renderer, true), waves)
  assert.deepEqual(groundDefaults({ connection: { saveData: true } }, renderer, false), shared)
  assert.deepEqual(groundDefaults({ connection: { effectiveType: "3g" } }, renderer, false),
    { reflection: "coastal", lamps: false })
  const software = { ...renderer.getContext(), getParameter: () => "SwiftShader" }
  assert.deepEqual(groundDefaults(desktop, { ...renderer, getContext: () => software }, false), shared)
  renderer.capabilities.maxTextures = 8
  assert.deepEqual(groundDefaults(desktop, renderer, false), shared)
  renderer.capabilities = { isWebGL2: false, maxTextures: 16 }
  assert.deepEqual(groundDefaults(desktop, renderer, false), waves)
})

test("automatic page compression skips slow links and software renderers", () => {
  const { compressLocalImagery } = load("device-budgets")
  const device = { hardwareConcurrency: 4 }
  const renderer = { getContext: () => ({
    isContextLost: () => false,
    getParameter: () => "ANGLE (AMD)",
    getExtension: () => null,
  }) }
  assert.equal(compressLocalImagery(device, renderer), true)
  for (const connection of [{ saveData: true }, { effectiveType: "3g" }])
    assert.equal(compressLocalImagery({ ...device, connection }, renderer), false)
  assert.equal(compressLocalImagery({ hardwareConcurrency: 2 }, renderer), false)
  const software = { ...renderer.getContext(), getParameter: () => "SwiftShader" }
  assert.equal(compressLocalImagery(device, { getContext: () => software }), false)
})

test("one expensive GPU query cannot reduce background quality", () => {
  const quality = createQualityController()
  let now = 0
  const frames = (gpuSample: number, gpuMs: number | undefined, count = 6, cpuMs = 1) => {
    for (let i = 0; i < count; i++)
      quality.observe({ now: (now += 167), gpuSample, gpuMs, cpuMs, ready: true, active: false })
  }
  frames(1, 2, 48)
  frames(2, 35)
  frames(3, 2, 30)
  assert.equal(quality.level, 0)
  frames(4, 35, 40)
  assert.equal(quality.level, 0, "a delayed timer result must not be counted repeatedly")
  frames(5, 35)
  frames(6, 35)
  assert.equal(quality.level, 1, "sustained GPU load still lowers the budget")
  frames(7, undefined, 50, 25)
  assert.equal(quality.level, 2, "CPU pressure alone is sufficient")
})

test("completed draws drive fallback when GPU timers stall, and returning timers cancel trials", t => {
  const { createNavigationQuality } = load("performance")
  const saved = Object.getOwnPropertyDescriptor(globalThis, "document")
  Object.defineProperty(globalThis, "document", { configurable: true, value: { hidden: false } })
  t.after(() => {
    if (saved) Object.defineProperty(globalThis, "document", saved)
    else Reflect.deleteProperty(globalThis, "document")
  })
  const map = { pixelRatio: 1, cameraIsMoving: true, dynamicPixelRatio: undefined }
  const profiler = { gpuSample: 1, gpuFrameMs: (): number | undefined => 30 }
  const nav = createNavigationQuality(map, profiler)
  nav.observe(0)
  nav.observe(1200)
  for (let i = 0; i <= 8; i++) nav.observe(1600 + 40 * i)
  assert.equal(map.dynamicPixelRatio, 0.8)
  profiler.gpuSample++
  nav.observe(1960)
  assert.equal(map.dynamicPixelRatio, undefined, "discard unfinished trial")
  profiler.gpuFrameMs = () => undefined
  for (let i = 0; i <= 8; i++) nav.observe(2000 + 40 * i)
  assert.equal(map.dynamicPixelRatio, 0.8)
  nav.observe(3000)
  assert.equal(map.dynamicPixelRatio, undefined, "a long pause interrupts the probe")
  nav.dispose()
})

test("the guided flight holds at both ends and follows elapsed time", () => {
  const { benchmarkPose } = require("../@xyzmaps/harp-examples/src/earth/benchmark-flight.ts")
  assert.deepEqual(benchmarkPose(0), benchmarkPose(1000))
  assert.equal(benchmarkPose(3000).distance, 400000)
  assert.equal(benchmarkPose(6100).target.longitude, -122.2)
  assert.equal(benchmarkPose(7900).tilt, 30)
  assert.deepEqual(benchmarkPose(9000), benchmarkPose(10000))
})

test("navigation scales a capped 4K cloud target without sacrificing settled detail", () => {
  const { renderBudget } = (load("cloud-model") as typeof import("../@xyzmaps/harp-earth/src/cloud-model.ts"))
  assert.deepEqual(renderBudget(1440, 900, "high", false, undefined, 0.5), {
    width: 720, height: 450, steps: 24, lowResolution: false
  })
  const full = renderBudget(3840, 2160, "high")
  const moving = renderBudget(3840, 2160, "high", true, undefined, 0.5)
  assert.equal(moving.steps, full.steps)
  assert.equal(moving.width, Math.floor(full.width / 2))
  assert.equal(moving.height, Math.floor(full.height / 2))
  assert.deepEqual(renderBudget(3840, 2160, "high", true, undefined, 1), full)
})

test("low-memory touch screens cap Earth pixels without upscaling or lowering desktop quality", () => {
  const { constrainedMobile, earthPixelRatio } = require("./lib/earth-source.cts").load("device-budgets")
  assert.equal(earthPixelRatio(2.8125, constrainedMobile({ deviceMemory: 2 }, true)), 1)
  assert.equal(earthPixelRatio(0.8, true), 0.8)
  assert.equal(earthPixelRatio(2, constrainedMobile({ deviceMemory: 2 }, false)), 2)
  assert.equal(earthPixelRatio(3, constrainedMobile({ deviceMemory: 8 }, true)), 3)
  assert.equal(constrainedMobile({}, true), false)
})

test("a constrained phone scales the first gesture and paces idle wind without GPU timers", t => {
  const { createNavigationQuality } = load("performance")
  const { scheduleCloudWind } = load("environment")
  const saved = Object.getOwnPropertyDescriptors(globalThis)
  for (const [key, value] of Object.entries({
    document: { hidden: false },
    navigator: { deviceMemory: 2 },
    matchMedia: () => ({ matches: true }),
  })) {
    Object.defineProperty(globalThis, key, { configurable: true, value })
    t.after(() => {
      if (saved[key]) Object.defineProperty(globalThis, key, saved[key])
      else Reflect.deleteProperty(globalThis, key)
    })
  }
  let now = 0, tick: () => void
  t.mock.method(performance, "now", () => now)
  const map = { cameraIsMoving: true, pixelRatio: 1, dynamicPixelRatio: undefined, frameNumber: 0,
    update() { this.frameNumber++ } }
  const nav = createNavigationQuality(map, { gpuSample: 1, gpuFrameMs: () => 30 })
  nav.observe(now)
  assert.equal(map.dynamicPixelRatio, 0.5)
  map.cameraIsMoving = false
  nav.observe(100)
  assert.equal(map.dynamicPixelRatio, undefined)
  scheduleCloudWind(map, { interval(fn: () => void) { tick = fn } }, () => true)
  for (now = 4000; now < 6000; now += 50) tick!()
  assert.equal(map.frameNumber, 2)
  map.cameraIsMoving = true
  tick!()
  assert.equal(map.frameNumber, 3)
})

test("benchmark distinguishes uploaded texels from allocation and compressed bytes", () => {
  const { uploadBytes } = load("benchmark") as typeof import("../@xyzmaps/harp-earth/src/benchmark.ts")
  const rgba = 0x1908, byte = 0x1401
  assert.equal(uploadBytes("texImage2D", [0,0,rgba,8,4,0,rgba,byte,null]), 0)
  assert.equal(uploadBytes("texImage2D", [0,0,rgba,rgba,byte,{width:8,height:4}]), 128)
  assert.equal(uploadBytes("texSubImage2D", [0,0,1,1,8,4,rgba,byte,new Uint8Array(128)]), 128)
  assert.equal(uploadBytes("texImage3D", [0,0,rgba,8,4,2,0,rgba,0x140b,new Uint16Array(256)]), 512)
  assert.equal(uploadBytes("compressedTexImage2D", [0,0,1,8,4,0,new Uint8Array(16)]), 16)
})
test("a manual session isolates samples and restores the context even on disposal", t => {
  let now = 0
  t.mock.method(performance, "now", () => now)
  let target: {width:number, height:number} | null = null
  const listeners = new Map()
  const upload = () => {}
  const gl = {getExtension: () => null, texImage2D: upload, drawingBufferWidth: 400, drawingBufferHeight: 260}
  const renderer = { getContext: () => gl, capabilities: {}, render() {}, getRenderTarget:()=>target,
    info:{render:{triangles:12}} }
  const matrix = {clone:()=>({equals:()=>true,copy() {}})}
  const scene = {userData:{}}
  const p = createProfiler({scene,renderer,camera:{matrixWorld:matrix},mapView:undefined,canvas:new EventTarget(),
    addEventListener:(k:string,f:()=>void)=>listeners.set(k,f),removeEventListener:()=>{}})
  const run = p.startBenchmark(()=>false)
  assert.notEqual(gl.texImage2D,upload)
  assert.equal(p.startBenchmark(()=>true),undefined)
  for(let i=0;i<3;i++){
    target = i === 1 ? {width:260,height:169} : null
    now += 20
    listeners.get("render")()
    Reflect.apply(renderer.render, renderer, [scene,{}])
    listeners.get("didrender")()
  }
  now += 10
  const result = run()
  assert.equal(result.width,400)
  assert.equal(result.minWidth,260)
  assert.equal(result.maxHeight,260)
  assert.equal(result.changes,2)
  assert.equal(result.nativeMs,30)
  assert.equal(result.scale65Ms,20)
  assert.equal(result.gpuTimer,0)
  assert.equal(result.parallelCompile,0)
  assert.equal(result.frames,3)
  assert.equal(result.triangles,12)
  assert.equal(result.gpuMs,null)
  assert.equal(result.movingMs,null)
  assert.equal(gl.texImage2D,upload)
  assert.equal(run(),undefined)
  const second = p.startBenchmark(()=>true)
  p.dispose()
  assert.equal(gl.texImage2D,upload)
  assert.equal(second(),undefined)
})
