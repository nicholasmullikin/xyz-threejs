# Earth extraction checks

The full viewer and blog article loaded the same interactive bundle in Chromium at
`/blog/earth/` and `/blog/fedora-43-fixes/`. The article used `backdrop=1`.
Both exposed the elevation API. The separate orbital entry also rendered.

The independent viewer and its worker built without any `harp-earth` inputs.
At camera distances of 35 km and 12 km the only reported provider was NOAA
ETOPO. Both views included an 8,173 m mesh maximum. The red channel across
a 128×128 pixel ground patch spanned 46–222 and 46–144 respectively.

## Matched runs

Before and after input hashes were
`7b46e6013d629d663287a872b0c00286fe5e3a148078ab7eceda23ae32d2ac41` and
`319dd98baa880e05762ccc1b5dcb0e647d12b0f476413016cd08ddeeb0b60b04`.
The two initial interactive scripts grew by 882 bytes combined, from
1,799,354 to 1,800,236 bytes uncompressed.

Run the site's `scripts/check-earth-extraction.cjs` once per output directory
against each build with `EARTH_PREVIEW_URL` set to the local preview origin.
These are medians of three runs per build on Chromium with Vulkan and an
NVIDIA RTX 5070 Ti. Each run started a new browser. The 1920 overhead viewer
ran first, so its startup included cold browser costs. Each view used a new
page context, local ETOPO data, fixed sunlight and shaded relief over Everest.
The blog fixture activated the iframe with rotation off. The viewer used
1920×1080 or 3840×2160 drawing buffers. The blog kept its usual 1398×786
buffer at both viewport sizes.

First measures elapsed time in the renderer document until the first observed
map frame. Ready requires terrain coverage and a summit sample above 7,500 m.
Frame measures a synchronous terrain view draw with GPU readback, taking the
median of 20 draws after five warmups. Mesh memory counts unique retained
index and vertex buffers on cached terrain tile objects. This excludes textures,
other heap allocations and driver memory. Requests include local loads and
separately counted external attempts, which received a simulated HTTP 429.
Pixel error is the median mean absolute RGB channel difference on a 0–255 scale.

| Mode | Width | Tilt | First ms | Ready ms | Frame ms | Mesh MiB | Local | External | Pixel error |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| viewer | 1920 | 0° | 505 → 522 | 769 → 779 | 0.4 → 0.4 | 1.93 → 1.93 | 13 → 13 | 7 → 7 | 0.00 |
| viewer | 1920 | 76° | 187 → 180 | 878 → 836 | 2.9 → 3.3 | 8.58 → 8.58 | 14 → 14 | 9 → 9 | 0.00 |
| viewer | 3840 | 0° | 180 → 190 | 964 → 943 | 1.2 → 1.2 | 5.95 → 5.95 | 13 → 13 | 8 → 8 | 0.00 |
| viewer | 3840 | 76° | 198 → 188 | 1048 → 976 | 1.1 → 1.1 | 7.79 → 7.78 | 13 → 13 | 7 → 7 | 0.00 |
| blog | 1920 | 0° | 172 → 186 | 824 → 837 | 0.9 → 0.9 | 1.92 → 1.92 | 13 → 13 | 7 → 7 | 0.00 |
| blog | 1920 | 76° | 173 → 171 | 2016 → 2016 | 1.6 → 1.4 | 6.38 → 6.38 | 14 → 14 | 9 → 9 | 0.00 |
| blog | 3840 | 0° | 181 → 175 | 839 → 827 | 0.8 → 0.6 | 1.92 → 1.92 | 13 → 13 | 7 → 7 | 0.00 |
| blog | 3840 | 76° | 184 → 180 | 2026 → 2019 | 2.9 → 2.9 | 7.15 → 7.15 | 14 → 14 | 9 → 9 | 0.00 |

23 of 24 paired PNGs were byte-identical. The other blog frame at 1920×1080
and 76° differed by one intensity step in 105 pixels near the bottom edge.
Request counts matched. The largest median frame increase was 0.4 ms in
the 1080p grazing viewer. Its individual runs ranged from 2.8–4.9 ms before
and 3.0–4.0 ms after. The sample is too small to establish a speed change.
Live tile latency, mobile GPUs and production CDN performance remain unmeasured.

## Review and regression checks

1. Package review found a stale horizon worker import and stale generator paths.
   The production build failed even though the unit suite passed. The corrected
   build now resolves the worker and generated inputs in their owning packages.
2. Consumer review checked both iframe modes, the separate orbital page, decoder
   registration, layer switching and disposal. The comparison test sometimes
   tilted around a coarse tile before local terrain arrived, including on the old
   build. Waiting for local tiles passed three consecutive Chromium and Firefox runs.
3. Reuse review found that valid height metadata could accompany a nearly blank
   terrain frame. The viewer uses a fixed geographic pivot and a slope shader
   with morph uniforms. The test checks actual pixel contrast at both distances.
4. Performance review found that importing the entire raster entry in the horizon
   worker also bundled parent mesh sampling. Direct imports restored its original
   6,519-byte size. The table uses the final build.
