// Refresh from Mapterhorn's published directory. No elevation imagery is downloaded.
const assert: typeof import("node:assert/strict") = require("node:assert/strict")
const fs: typeof import("node:fs") = require("node:fs")
const path: typeof import("node:path") = require("node:path")
const { PMTiles, zxyToTileId } = require("./lib/earth-source.cts").sourceRequire("pmtiles")

async function main() {
  const planet = new PMTiles("https://download.mapterhorn.com/planet.pmtiles")
  const h = await planet.getHeader()
  assert.equal(h.minZoom, 0)
  assert.equal(h.maxZoom, 12)
  assert.ok(h.etag && h.leafDirectoryLength < 64 * 1024 * 1024)
  const root = await planet.cache.getDirectory(planet.source, h.rootDirectoryOffset, h.rootDirectoryLength, h)
  const leaves = await planet.source.getBytes(h.leafDirectoryOffset, h.leafDirectoryLength, undefined, h.etag)
  assert.equal(leaves.etag, h.etag)
  assert.equal(leaves.data.byteLength, h.leafDirectoryLength)
  const local = {
    getKey: () => "leaves",
    getBytes: async (offset: number, length: number) => ({ data: leaves.data.slice(offset, offset + length) })
  }
  const present = new Uint8Array(zxyToTileId(13, 0, 0))
  for (const entry of root) {
    assert.equal(entry.runLength, 0)
    const dir = await planet.cache.getDirectory(local, entry.offset, entry.length, h)
    for (const {tileId, runLength} of dir) {
      assert.ok(runLength > 0 && tileId + runLength <= present.length)
      present.fill(1, tileId, tileId + runLength)
    }
  }
  assert.equal(present.reduce((sum, value) => sum + value, 0), h.numAddressedTiles)
  assert.equal(present[0], 1)
  // Keep only the coarse mask. Include a branch whenever any child exists,
  // even if a future release omits its overview.
  for (let i = present.length - 1; i > 0; i--) {
    if (present[i]) present[(i - 1) >>> 2] = 1
  }
  // Regional lookups use only the z6 overview. Never discard a survey-only region.
  const response = await fetch("https://download.mapterhorn.com/download_urls.json")
  assert.ok(response.ok)
  const {items} = await response.json()
  assert.ok(items.length > 1 && items.some((item: { name: string }) => item.name === "planet.pmtiles"))
  for (const {name} of items) {
    if (name === "planet.pmtiles") continue
    const match = /^6-([0-9]+)-([0-9]+)\.pmtiles$/.exec(name)!
    assert.ok(match && +match[1] < 64 && +match[2] < 64, name)
    assert.ok(present[zxyToTileId(6, +match[1], +match[2])], `Survey outside global coverage: ${name}`)
  }
  const level = 7
  const count = zxyToTileId(level + 1, 0, 0)
  const mask = Buffer.alloc(Math.ceil(count / 8))
  for (let i = 0; i < count; i++) mask[i >>> 3] |= present[i] << (i & 7)
  const dest = path.resolve(__dirname, "../@xyzmaps/harp-earth/src/world-coverage.json")
  fs.writeFileSync(dest, JSON.stringify({etag: h.etag, level, mask: mask.toString("base64")}) + "\n")
  console.log(h.numAddressedTiles, "tiles,", mask.length, "coverage bytes")
}
main().catch(error => { console.error(error); process.exitCode = 1 })
