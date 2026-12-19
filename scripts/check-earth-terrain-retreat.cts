// Reverse the camera over the same target and observe the shader displacement
// on persistent meshes. A pop straight to the parent yields no intermediate frames.
const assert: typeof import("node:assert/strict") = require("node:assert/strict")
const { chromium }: typeof import("playwright") = require("playwright")
const {
  installProbe,
  mapboxToken,
  browserErrors,
  reportFailure,
  previewURL,
} = require("./lib/earth-browser.cts")

// Exercise the shipped renderer with a known same-key replacement. Run in one
// browser task so remote tile arrivals cannot change the cover between samples.
function ridgeReversal() {
  const { map, THREE } = window.probe
  const source = map.visibleTileSet.dataSourceTileList.find(
    (e: { dataSource: { name: string } }) => e.dataSource.name === "terrain",
  )!.dataSource as import("@xyzmaps/harp-earth").EarthTerrainDataSource
  const key = source
    .getTilingScheme()
    .getTileKey({ latitude: 49.95, longitude: -123.04 }, 10)!
  function patch(tileKey: import("@xyzmaps/harp-geoutils").TileKey, height: number) {
    const geometry = new THREE.PlaneGeometry(2, 2, 2, 2)
    ;(geometry.attributes.position as import("three").BufferAttribute).setZ(4, height)
    const material = new THREE.ShaderMaterial({
      uniforms: {
        terrainSourceScale: { value: 0 },
        terrainNormalMix: { value: 0 },
      },
    })
    const mesh = new THREE.Mesh(geometry, material)
    mesh.userData.terrainSurface = true
    return {
      tileKey,
      center: new THREE.Vector3(),
      dataSource: source,
      objects: [mesh],
      invalidateResourceInfo() {},
      boundingBox: {
        getRotationMatrix: () => new THREE.Matrix4(),
        distanceToPoint: () => 100,
        extents: new THREE.Vector3(1, 1, 1),
      },
    }
  }
  const coarse = patch(key, 8),
    survey = patch(key, 32),
    parent = patch(key.parent(), 0)
  const entry = { tileKey: parent.tileKey }
  const selection = {
    retreats: new Map(),
    retiringMeshes: new Set(),
    mapView: { canvas: map.canvas, getCachedTile: () => parent, update() {} },
    cropTile: (k: import("@xyzmaps/harp-geoutils").TileKey) => {
      const part = patch(k, 0)
      part.objects[0].userData.terrainCropLevel = parent.tileKey.level
      return part
    },
  }
  const geometry = survey.objects[0].geometry
  let time = performance.now()
  const originalUpdate = map.earth.update
  const clock = Object.getOwnPropertyDescriptor(performance, "now")
  Object.defineProperty(performance, "now", {
    configurable: true,
    value: () => time,
  })
  map.earth.update = () => {}
  function draw(tiles: ReturnType<typeof patch>[], tracked = tiles[0]) {
    map.prepareRenderTiles!([
      {
        dataSource: source,
        renderedTiles: new Map(tiles.map((t) => [t.tileKey.mortonCode(), t])),
      } as unknown as import("@xyzmaps/harp-mapview").DataSourceTileList,
    ])
    const g = tracked.objects[0].geometry
    const scale = tracked.objects[0].material.uniforms.terrainSourceScale.value
    return (
      (g.attributes.position as import("three").BufferAttribute).getZ(4) +
      (((g.attributes.terrainSourceOffset as import("three").BufferAttribute | undefined)?.array[4] ?? 0) * scale) / 32767
    )
  }
  try {
    draw([coarse])
    let last = draw([survey])
    for (let i = 0; last < 20 && i < 90; i++) {
      time += 16
      last = draw([survey])
    }
    if (!(last >= 20 && last < 32))
      throw Error("ridge never reached mid-refinement")
    const startHeight = last
    let cover: Array<ReturnType<typeof patch> | typeof entry> = [survey],
      movingFrames = 0,
      largestStep = 0,
      firstStep
    for (let i = 0; i < 120; i++) {
      time += 16
      cover = (source["smoothRetreat"] as unknown as (this: typeof selection, entries: Array<typeof entry>, last: typeof cover, now: number) => typeof cover).call(selection, [entry], cover, time)
      const parentDrawn = cover[0] === entry
      if (parentDrawn) cover = [parent]
      if (!parentDrawn && !cover.includes(survey))
        throw Error("tracked ridge disappeared")
      const height = draw(cover as ReturnType<typeof patch>[], parentDrawn ? parent : survey)
      if (i === 0) firstStep = Math.abs(height - last)
      if (height > last + 0.002) throw Error("ridge rose during retreat")
      largestStep = Math.max(largestStep, Math.abs(height - last))
      if (Math.abs(height - last) > 0.002 && !parentDrawn) movingFrames++
      if (parentDrawn)
        return {
          firstStep,
          largestStep,
          startHeight,
          movingFrames,
          handoffStep: Math.abs(last - height),
          endHeight: height,
          bufferHeight: map.canvas.height,
        }
      if (!geometry.userData.terrainTransition?.retiring)
        throw Error("ridge left the retreat")
      last = height
    }
    throw Error("parent never took over from the retreating ridge")
  } finally {
    map.prepareRenderTiles!([])
    map.earth.update = originalUpdate
    if (clock) Object.defineProperty(performance, "now", clock)
    else Reflect.deleteProperty(performance, "now")
  }
}

async function verifyHandoff() {
  const { map, THREE } = window.probe
  const source = map.getDataSourceByName("terrain") as import("@xyzmaps/harp-earth").EarthTerrainDataSource
  const key = source.getTilingScheme().getTileKey(map.target, 10)!
  const tile = source.getTile(key, true)!
  const loader = tile.tileLoader! as import("@xyzmaps/harp-mapview").ITileLoader & { dataProvider: { getTile(): Promise<unknown> }; tileDecoder: { decodeTile(): Promise<unknown> } }
  type Deferred<T> = { resolve(value: T): void; reject(error: Error): void };
  const fetches: Deferred<{bytes: number}>[] = [], decodes: Deferred<ReturnType<typeof decoded>>[] = []
  const requests = <T,>(queue: Deferred<T>[]) => new Promise<T>((resolve, reject) => queue.push({ resolve, reject }))
  loader.dataProvider = { getTile: () => requests(fetches) }
  loader.tileDecoder = { decodeTile: () => requests(decodes) }
  const decoded = (tag: string) => ({
    tag,
    geometries: [{ vertexAttributes: [{ name: "position", metadata: { terrainProvider: 3 } }] }],
    techniques: [],
  })
  let pending
  const drain = () => new Promise(resolve => setTimeout(resolve, 0))
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry())
  mesh.geometry.userData.attributeMetadata = { position: { terrainProvider: 2 } }
  tile.objects.push(mesh)
  try {
    const first = tile.load()
    loader.cancel()
    pending = tile.load()
    fetches[1].resolve({ bytes: 2 })
    await drain()
    decodes[0].resolve(decoded("current"))
    await pending
    fetches[0].reject(new Error("stale fetch failed"))
    await first
    await drain()
    if ((tile.decodedTile as { tag?: string } | undefined)?.tag !== "current" || !tile.objects.includes(mesh))
      throw Error("stale fetch disturbed the accepted replacement")

    const second = tile.load()
    fetches[2].resolve({ bytes: 3 })
    await drain()
    loader.cancel()
    pending = tile.load()
    fetches[3].resolve({ bytes: 4 })
    await drain()
    decodes[2].resolve(decoded("newest"))
    await pending
    decodes[1].resolve(decoded("superseded"))
    await second
    await drain()
    if ((tile.decodedTile as { tag?: string } | undefined)?.tag !== "newest")
      throw Error("old decode overwrote the newest result")

    pending = tile.load()
    fetches[4].resolve({ bytes: 5 })
    await drain()
    decodes[3].reject(new Error("fixture decode failure"))
    await pending
    if (tile.disposed || !tile.objects.includes(mesh))
      throw Error("a failed refresh removed valid terrain")

    pending = tile.load()
    fetches[5].resolve({ bytes: 6 })
    await drain()
    tile.dispose()
    decodes[4].resolve(decoded("disposed"))
    await pending
    await drain()
    if ((tile.decodedTile as { tag?: string } | undefined)?.tag === "disposed" || tile.objects.length)
      throw Error("a disposed tile accepted a late replacement")
    const Provider = source["terrainProvider"].constructor as new (token: string) => { pack: { availability(): number }; readSurface(): Promise<{dataset: string}>; getTile(key: import("@xyzmaps/harp-geoutils").TileKey): Promise<{dataset: string}>; dispose(): void };
    const provider = new Provider("")
    let availability = 0
    const reads: Deferred<{dataset: string}>[] = []
    provider.pack = { availability: () => availability }
    provider.readSurface = () => requests(reads)
    try {
      const replacement = provider.getTile(key)
      availability = 1
      reads[0].resolve({ dataset: "superseded" })
      await drain()
      reads[1].resolve({ dataset: "survey" })
      if ((await replacement).dataset !== "survey")
        throw Error("old coverage escaped through the provider")

      const late = provider.getTile(key).then(() => false, () => true)
      provider.dispose()
      reads[2].resolve({ dataset: "disposed" })
      if (!(await late)) throw Error("a disposed provider published terrain")
    } finally {
      provider.dispose()
    }
    const visible = map.visibleTileSet
    const offscreenKey = (key.constructor as typeof import("@xyzmaps/harp-geoutils").TileKey).fromRowColumnLevel(0, 0, 16)
    const offscreen = source.getTile(offscreenKey, true)!
    offscreen.objects.push(new THREE.Mesh(new THREE.PlaneGeometry()))
    visible["m_dataSourceCache"].set(offscreenKey.mortonCode(), 0, source, offscreen)
    const queue = visible["m_taskQueue"], add = queue.add
    const { visibleTiles } = visible.dataSourceTileList.find((e: import("@xyzmaps/harp-mapview").DataSourceTileList) => e.dataSource === source)!
    const invalidate = () => map.markTilesDirty(source, (candidate) => candidate === offscreen, true)
    let refresh: import("@xyzmaps/harp-utils").Task | undefined, loads = 0, queued = 0
    queue.add = (task) => { queued++; refresh = task; return true }
    const currentRefresh = () => refresh;
    try {
      invalidate()
      if (map.peekCachedTile(source, offscreenKey) !== offscreen || currentRefresh())
        throw Error("a survey refresh evicted an offscreen mesh or fetched it early")
      visible.getTile(source, offscreenKey, 0, map.frameNumber)
      if (!currentRefresh() || currentRefresh()!.isExpired!()) throw Error("returning terrain did not queue a refresh")
      offscreen.frameNumLastRequested = -Infinity
      if (!currentRefresh()!.isExpired!()) throw Error("a deferred refresh ignored a retreat")
      refresh = undefined
      visible.getTile(source, offscreenKey, 0, map.frameNumber)
      if (!currentRefresh() || currentRefresh()!.isExpired!()) throw Error("an expired refresh could not be queued again")
      // Hold the load open while two provider changes and a frame arrive.
      for (const retreat of [false, true]) {
        const before = queued
        let finishLoad
        offscreen.load = () => new Promise(resolve => { finishLoad = resolve })
        const running = currentRefresh()!.execute()
        if (!retreat) visibleTiles.push(offscreen)
        try {
          invalidate()
          invalidate()
        } finally {
          if (!retreat) visibleTiles.pop()
        }
        visible.getTile(source, offscreenKey, 0, map.frameNumber)
        if (queued !== before) throw Error("queued a concurrent refresh")
        if (retreat) offscreen.frameNumLastRequested = -Infinity
        finishLoad!()
        await running
        if (queued !== before + Number(!retreat))
          throw Error("wrong number of follow-ups when the retained load finished")
        visible.getTile(source, offscreenKey, 0, map.frameNumber)
        if (queued !== before + 1 || currentRefresh()!.isExpired!())
          throw Error("expected exactly one follow-up on return")
      }
      const settled = queued
      offscreen.load = async () => { loads++ }
      await currentRefresh()!.execute()
      visible.getTile(source, offscreenKey, 0, map.frameNumber)
      if (queued !== settled || loads !== 1 || offscreen.disposed || !offscreen.hasGeometry)
        throw Error("the refresh did not settle with the last valid surface")
    } finally {
      queue.add = add
      visible.disposeTile(offscreen)
    }
    return true
  } finally {
    tile.dispose()
  }
}

async function sweep(pose: { distance: number }) {
  const map = window.probe.map
  map.earth.environment.setClouds(false)
  const tiltTo = (tilt: number) => {
    map.lookAt({
      ...pose,
      tilt,
      distance: pose.distance * 2 ** ((tilt - 45) / 37),
    })
    map.update()
  }
  tiltTo(45)
  await new Promise(resolve => setTimeout(resolve, 3500))
  const seen = new WeakMap(),
    coarsened = new Set(),
    reversed = new Set()
  let peak = 0,
    largestStepMeters = 0,
    largestStepFraction = 0,
    worstStep,
    lastFrame = -1
  let steps = 0, emptyFrames = 0
  const scales = new Set()
  for (const end of [82, 32, 80, 32]) {
    const start = map.tilt
    const startingSteps = steps
    for (let i = 1; i <= 50; i++) {
      tiltTo(
        start +
          ((end - start) * Math.min(i, end < start ? 6 : 50)) /
            (end < start ? 6 : 50),
      )
      await new Promise(requestAnimationFrame)
      if (map.frameNumber === lastFrame) continue
      lastFrame = map.frameNumber
      scales.add(map.dynamicPixelRatio ?? map.pixelRatio)
      const cut = map.visibleTileSet.dataSourceTileList.find(
        (e: { dataSource: { name: string } }) => e.dataSource.name === "terrain",
      )
      if (!cut!.renderedTiles.size) emptyFrames++
      let retiring = 0
      for (const tile of cut!.renderedTiles.values()) {
        const mesh = tile.objects[0] as import("three").Mesh<import("three").BufferGeometry, import("three").ShaderMaterial>
        if (!mesh) continue
        const morph = mesh.geometry.userData.terrainTransition
        const previous = seen.get(mesh)
        const position = mesh.geometry.attributes.position as import("three").BufferAttribute
        const patch = mesh.geometry.userData.terrainEdgePatch
        const baseGeometry = patch?.baseGeometry ?? mesh.geometry.id ?? position
        const baseCount = patch?.baseCount ?? position.count
        const before =
          previous?.frame === lastFrame - 1 &&
          previous.baseGeometry === baseGeometry &&
          previous.baseCount === baseCount
            ? previous
            : undefined
        if (!morph && !before?.direction && !before?.retiring) {
          seen.delete(mesh)
          continue
        }
        // A redirect can move a different ridge on the same mesh. Reuse the
        // snapshot after comparing every vertex with its previous displayed height.
        const sameLayout = before && previous.position === position
        const heights = sameLayout
          ? before.heights
          : new Float64Array(position.count)
        const priorExtra =
          before && !sameLayout && before.patch && patch
            ? new Map(before.patch.vertices.map((id: string, i: number) => [id, baseCount + i]))
            : undefined
        let meters = 0,
          peakVertex = 0,
          peakMovement = 0,
          trackedMovement = 0
        for (let j = 0; j < heights.length; j++) {
          const height =
            position.getZ(j) + (morph ? morph.delta[j] * morph.factor : 0)
          const priorIndex =
            sameLayout || j < baseCount
              ? j
              : priorExtra?.get(patch.vertices[j - baseCount])
          const movement =
            before && priorIndex != null
              ? height - before.heights[priorIndex as number]
              : 0
          if (Math.abs(movement) > meters) {
            meters = Math.abs(movement)
            peakVertex = j
            peakMovement = movement
          }
          if (before && priorIndex === before.vertex) trackedMovement = movement
          heights[j] = height
        }
        let vertex = before?.vertex
        const retiringNow = !!morph?.retiring
        if (retiringNow) retiring++
        let direction = before?.direction || 0
        if (before && (retiringNow || before.retiring || direction)) {
          const field = morph ?? before.morph
          const span = (field.max - field.min) * field.scale
          // Each packed endpoint can round by half a height unit.
          const rounding = (field.scale + before.morph.scale) / 2
          if (meters > rounding + 0.001) {
            steps++
            largestStepMeters = Math.max(largestStepMeters, meters)
            const fraction = (meters - rounding) / Math.max(span, 0.001)
            if (fraction > largestStepFraction) {
              largestStepFraction = fraction
              worstStep = {
                tile: tile.tileKey && [
                  tile.tileKey.level,
                  tile.tileKey.column,
                  tile.tileKey.row,
                ],
                vertex: peakVertex,
                meters,
                span,
                positionChanged: position.version !== before.positionVersion,
                surfaceCount:
                  mesh.geometry.userData.attributeMetadata?.position
                    ?.terrainSurfaceCount,
                vertexCount: position.count,
                retiring: retiringNow,
              }
            }
            if (retiringNow) {
              vertex = peakVertex
              direction = Math.sign(peakMovement)
              coarsened.add(mesh)
            }
          }
        }
        if (
          !retiringNow &&
          direction * trackedMovement < -0.001 &&
          coarsened.has(mesh)
        )
          reversed.add(mesh)
        if (morph)
          seen.set(mesh, {
            frame: lastFrame,
            morph,
            position,
            baseGeometry,
            baseCount,
            patch,
            positionVersion: position.version,
            heights,
            vertex,
            direction,
            retiring: retiringNow,
          })
        else seen.delete(mesh)
      }
      peak = Math.max(peak, retiring)
      // Reverse while a measured tile is still retreating.
      if (end > start && steps > startingSteps) break
    }
  }
  return {
    emptyFrames,
    coarsened: coarsened.size,
    reversed: reversed.size,
    peak,
    largestStepMeters,
    largestStepFraction,
    worstStep,
    steps,
    scales: [...scales],
    drawingBuffer: [map.canvas.width, map.canvas.height],
  }
}
async function verifyDisplay(browser: import("playwright").Browser, display: string) {
  const [width, height, dpr] = display.split("x").map(Number)
  const page = await browser.newPage({
    viewport: { width, height },
    deviceScaleFactor: dpr,
  })
  await installProbe(page)
  const errors = browserErrors(page)
  const url = new URL("/harp/rendering_globe-atmosphere.html", previewURL)
  url.searchParams.set(
    "mapbox_token",
    process.env.EARTH_TEST_FIXTURE_ONLY ? "" : await mapboxToken(),
  )
  url.searchParams.set("layer", "relief")
  url.searchParams.set("view", "49.95,-123.04,1650,3500,45,330")
  await page.goto(url.href)
  await page.waitForFunction(() => window.probe?.map.earth)
  assert.ok(await page.evaluate(verifyHandoff))
  const ridge = await page.evaluate(ridgeReversal)
  console.log(display, "controlled ridge", ridge)
  assert.ok(ridge.firstStep! < 0.002 && ridge.handoffStep < 0.002)
  assert.equal(ridge.endHeight, 0)
  assert.ok(ridge.movingFrames > 1)
  const frames = Math.min(45, Math.max(6, Math.ceil(ridge.bufferHeight / 100)))
  assert.ok(ridge.largestStep <= (1.5 * ridge.startHeight) / frames + 0.002)
  if (process.env.EARTH_TEST_FIXTURE_ONLY) {
    assert.deepEqual(errors, [])
    await page.close()
    return
  }
  const results = []
  for (const [place, latitude, longitude, altitude, distance, heading] of [
    ["Garibaldi", 49.95, -123.04, 1650, 3500, 330],
    ["Campus Point", 34.406, -119.846, 8, 3500, 320],
    // Traverse the nearby cliff tiles and the wider coastal foothills.
    ["Campus cliffs", 34.406, -119.846, 8, 1300, 320],
    ["Campus foothills", 34.406, -119.846, 8, 7600, 320],
  ] as const) {
    const result = await page.evaluate(sweep, {
      target: { latitude, longitude, altitude },
      distance,
      heading,
    })
    results.push({ place, ...result })
    console.log(display, place, result)
    if (process.env.EARTH_TEST_SCREENSHOTS) {
      await page.screenshot({
        path: process.env.EARTH_TEST_SCREENSHOTS + "-" + display + "-" + place + ".jpg",
      })
    }
    // Smoothstep has a maximum slope of 1.5. Check the largest observed
    // height increment as a fraction of the full displacement range.
    const minFrames = Math.min(
      45,
      Math.max(6, Math.ceil(result.drawingBuffer[1] / 100)),
    )
    assert.equal(result.emptyFrames, 0, place + " lost terrain coverage")
    assert.ok(result.largestStepFraction <= 1.5 / minFrames + 0.0001)
    assert.ok(
      result.peak <=
        4 * Math.max(2, Math.min(5, Math.ceil(result.drawingBuffer[1] / 640))),
    )
  }
  assert.ok(
    results.some(r => r.place.startsWith("Campus") && r.steps > 0 && r.coarsened > 0),
    "No coastal mesh eased toward its parent",
  )
  assert.ok(
    results.some(r => r.reversed > 0),
    "No outgoing mesh reversed its displacement",
  )
  assert.deepEqual(errors, [])
  await page.close()
}
async function main() {
  const browser = await chromium.launch({
    args: process.env.CI && process.env.EARTH_TEST_FIXTURE_ONLY
      ? ["--use-angle=swiftshader", "--enable-unsafe-swiftshader"]
      : [
      "--enable-gpu",
      "--use-angle=vulkan",
      "--enable-features=Vulkan",
      "--use-vulkan=native",
    ],
  })
  try {
    const displays = process.env.EARTH_TEST_DISPLAY
      ? [process.env.EARTH_TEST_DISPLAY]
      : ["960x640x1", "3840x2160x1", "1920x1080x2"]
    for (const display of displays) await verifyDisplay(browser, display)
  } finally {
    await browser.close()
  }
}
module.exports = { sweep }
if (require.main === module) main().catch(reportFailure)
