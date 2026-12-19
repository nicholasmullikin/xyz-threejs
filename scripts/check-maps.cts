const { execFileSync }: typeof import("node:child_process") = require("node:child_process")
const suites = {
  browser: [
    "check-earth-opening-color",
    "check-earth-orbit-air",
    "check-earth-dynamics",
    "check-earth-visual-motion",
    "check-earth-imagery-cache",
    "check-earth-streaming",
    "check-earth-regional-color",
    "check-earth-provider-recovery",
    "check-earth-stationary",
    "check-earth-base-surface",
    "check-earth-cloud-atlas",
    "check-earth-cloud-depth",
    "check-map-continuity",
    "check-earth-terrain-budget",
    "check-earth-terrain-morph",
    "check-earth-terrain-retreat",
    "check-earth-terrain-decoding",
    "check-earth-bundled-relief",
    "check-earth-regional-shadows",
    "check-earth-comparison",
    "check-earth-layers",
    "check-earth-archives",
    "check-earth-lifecycle",
  ],
  "browser-source": [
    "check-earth-clouds",
    "check-earth-cloud-repetition",
    "check-earth-cloud-precision",
  ],
}
for (const name of suites[(process.argv[2] || "browser") as keyof typeof suites])
  execFileSync(process.execPath, [`scripts/${name}.cts`], { stdio: "inherit" })
