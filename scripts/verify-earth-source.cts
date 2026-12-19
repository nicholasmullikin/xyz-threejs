// Check the exact source used by the site, including uncommitted local edits.
const { execFileSync }: typeof import("node:child_process") = require("node:child_process")
const { createHash }: typeof import("node:crypto") = require("node:crypto")
const fs: typeof import("node:fs") = require("node:fs")
const path: typeof import("node:path") = require("node:path")
const { root } = require("./lib/earth-source.cts")
const manifestPath = path.resolve(process.argv[2] || "dist/earth/earth-build.json")
const manifest = require(manifestPath)
const hash = (bytes: string | Buffer) => createHash("sha256").update(bytes).digest("hex")
const revision = execFileSync("git", ["rev-parse", "HEAD"], {
  cwd: root,
  encoding: "utf8",
}).trim()
if (revision !== manifest.sourceRevision)
  throw Error(`Expected renderer ${manifest.sourceRevision}, found ${revision}`)
const { inputs, inputHash, lockHash } = manifest
if (
  !inputs ||
  !lockHash ||
  inputs["yarn.lock"] !== lockHash ||
  hash(JSON.stringify(inputs)) !== inputHash
)
  throw Error("Invalid renderer input manifest")
// A staged addition can match the manifest while still missing from HEAD.
const changed = new Set(
  execFileSync("git", ["diff", "--name-only", "-z", "HEAD"], {
    cwd: root,
    encoding: "utf8",
  }).split("\0"),
)
const tracked = new Set(
  execFileSync("git", ["ls-files", "-z"], {
    cwd: root,
    encoding: "utf8",
  }).split("\0"),
)
for (const [name, expected] of Object.entries(inputs)) {
  if (
    changed.has(name) ||
    !tracked.has(name) ||
    hash(fs.readFileSync(path.join(root, name))) !== expected
  )
    throw Error("Missing or changed renderer input: " + name)
}
console.log(`Verified ${Object.keys(inputs).length} inputs at ${revision}`)

// Only the renderer knows the complete dependency graph. Build into an empty
// directory so stale chunks can't satisfy the comparison.
const output = fs.mkdtempSync(
  path.join(require("node:os").tmpdir(), "verify-earth-"),
)
try {
  execFileSync(process.execPath, ["scripts/build-earth.cts", output], {
    cwd: root,
    stdio: "inherit",
  })
  let candidate = output
  if (manifest.webgl1) {
    const legacy = process.argv[3]
    if (!legacy) throw Error("Supply the verified WebGL 1 build directory after the release manifest")
    candidate = path.join(output, "paired")
    require("./stage-earth-pair.cts").stage(output, legacy, candidate)
  }
  const rebuilt = JSON.parse(fs.readFileSync(path.join(candidate, "earth-build.json"), "utf8"))
  if (JSON.stringify(rebuilt.webgl1) !== JSON.stringify(manifest.webgl1))
    throw Error("WebGL 1 release provenance differs")
  if (rebuilt.inputHash !== inputHash)
    throw Error("Renderer input inventory differs from the pinned build")
  for (const [name, digest] of Object.entries(rebuilt.assets)) {
    if (manifest.assets[name] !== digest || hash(fs.readFileSync(path.join(path.dirname(manifestPath), name))) !== digest)
      throw Error("Rebuilt renderer differs from shipped asset: " + name)
  }
  // A rollout may also ship the previous version's hashed scripts.
  for (const name of Object.keys(manifest.assets)) {
    if (
      !Object.hasOwn(rebuilt.assets, name) &&
      !manifest.retainedAssets?.includes(name)
    )
      throw Error("Unexpected shipped renderer asset: " + name)
  }
  console.log(
    `Reproduced ${Object.keys(rebuilt.assets).length} renderer assets`,
  )
} finally {
  fs.rmSync(output, { recursive: true, force: true })
}
