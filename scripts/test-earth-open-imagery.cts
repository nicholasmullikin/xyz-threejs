const test = (require("node:test") as typeof import("node:test"))
const assert: typeof import("node:assert/strict") = require("node:assert/strict")
const { load } = (require("./lib/earth-source.cts") as import("./lib/earth-source.cts").EarthSource)
const { worldCoverTile } = load<typeof import("../@xyzmaps/harp-earth/src/open-imagery.ts")>("open-imagery")
test("WorldCover uses the advertised bounded Web Mercator pyramid", () => {
  const tile = worldCoverTile(12, 1205, 1540)
  assert.ok(tile)
  const url = new URL(tile)
  assert.equal(url.hostname, "wmts.terrascope.be")
  assert.equal(url.searchParams.get("LAYER"), "esa-worldcover-s2rgbnir-10m-2021-v2_tcc")
  assert.equal(url.searchParams.get("TIME"), "2021-01-01")
  assert.equal(url.searchParams.get("TILECOL"), "1205")
  assert.equal(url.searchParams.get("TILEROW"), "1540")
  assert.ok(worldCoverTile(8, 75, 96))
  assert.ok(worldCoverTile(14, 4823, 6160))
  for (const [z, x, y] of [[7, 1, 1], [15, 1, 1], [12, -1, 1], [12, 4096, 1], [12, 1, 0], [12, 1, 4095]])
    assert.equal(worldCoverTile(z, x, y), undefined)
})
test("Swissimage bounds match the published product extent and zooms", () => {
  const { swissImageTile, sources } = load<typeof import("../@xyzmaps/harp-earth/src/open-imagery.ts")>("open-imagery")
  assert.equal(sources.__proto__, undefined)
  const tile = swissImageTile(16, 34322, 22949)
  assert.ok(tile)
  assert.match(tile, /swissimage-product\/default\/current\/3857\/16\/34322\/22949\.png$/)
  assert.ok(swissImageTile(8, 134, 89))
  assert.ok(swissImageTile(20, 549152, 367184))
  assert.equal(swissImageTile(14, 8299, 5636), undefined)
  assert.equal(swissImageTile(7, 67, 44), undefined)
  assert.equal(swissImageTile(21, 1, 1), undefined)
})
test("mosaic registration rejects malformed IDs before generating tile URLs", async (t: import("node:test").TestContext) => {
  const { sources } = load<typeof import("../@xyzmaps/harp-earth/src/open-imagery.ts")>("open-imagery")
  const source = sources.naip
  assert.ok(source?.prepare)
  let result: unknown
  t.mock.method(globalThis, "fetch", async () => Response.json(result))
  for (const id of [undefined, "", "  ", 123, {}, []]) {
    result = { id }
    await assert.rejects(source.prepare(), /no mosaic/)
    assert.equal(source.tile(11, 342, 815), undefined)
  }
  result = { id: "valid/id" }
  await source.prepare()
  const tile = source.tile(11, 342, 815)
  assert.ok(tile)
  assert.match(tile, /valid%2Fid\/tiles/)
})
test("mosaic requests respect collection-specific minimum zooms", async (t: import("node:test").TestContext) => {
  const { sources } = load<typeof import("../@xyzmaps/harp-earth/src/open-imagery.ts")>("open-imagery")
  t.mock.method(globalThis, "fetch", async () => Response.json({ id: "fixture" }))
  for (const [name, min, x, y] of [["naip", 11, 342, 815], ["sentinel2", 9, 379, 214], ["sentinel2-spring", 9, 379, 214]] as const) {
    const source = sources[name]
    assert.ok(source?.prepare)
    await source.prepare()
    assert.equal(source.minZoom, min)
    assert.equal(source.tile(min - 1, x >> 1, y >> 1), undefined)
    assert.ok(source.tile(min, x, y)?.includes(`/WebMercatorQuad/${min}/${x}/${y}.png`))
  }
})
