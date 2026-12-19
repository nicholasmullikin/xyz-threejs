// Build from the local capture archive. Emit to stdout so validation precedes publication.
const fs: typeof import("node:fs") = require("node:fs")
const assert: typeof import("node:assert/strict") = require("node:assert/strict")
const {arrivalDetail} = require("../lib/earth-browser.cts")
const sharp: typeof import("sharp") = require("sharp")
const {catalog, questions}: {catalog: Record<string, string[][]>; questions: Record<string, [string,string]>} = require("./catalog.cts")
const dir = process.argv[2]
const source = fs.readFileSync(dir + "/original.html", "utf8")
const cut = (start: string, end: string) => {
    const a = source.indexOf(start), b = source.indexOf(end, a)
    assert(a >= 0 && b > a, start)
    return source.slice(a, b)
}
const google = cut('<script>\nconst film=', '</script>').replace("if(play)film.play()", "if(play&&!film.closest('section').hidden)film.play()")
const sections = source.slice(source.indexOf('<section id="helsinki"'))
    .replace(google + "</script>", "")
    .replace("<h2>Zoom during", '</section><section id="cloud-load"><h2>Zoom during')
    .replace("<h2>Manhattan · shadows", '</section><section id="occlusion" class="still"><h2>Manhattan · shadows')
    .replaceAll('<a href="#scene">Return to motion comparisons</a>', "")
    .replace('<a href="#daylight">Haze and water</a><a href="#routes">Repeat flights</a>', "")
    .replaceAll('preload="metadata"', 'preload="none"')
const ramps = JSON.parse(fs.readFileSync(dir + "/../skyglow/ramp.json", "utf8"))
function fadePlot(city: string, series: number[][]) {
    assert.equal(series.length, 2)
    const peaks = series.map((values) => Math.max(...values).toFixed(3))
    const lines = series.map((values: number[], i) => {
        assert.equal(values.length, 31)
        assert(values.every((v: number) => Number.isFinite(v) && v >= 0 && v < .35))
        const points = values.map((value: number, j: number) => (40 + 15*j) + "," + (156 - 400*value)).join(" ")
        return `<polyline fill="none" stroke="${i ? "#89e5d1" : "#ffbc77"}" stroke-width="2" points="${points}"/>`
    })
    return `<div style="flex:1 1 340px;min-width:0"><h3>${city}</h3>
      <svg viewBox="0 0 510 190" width="100%" role="img" aria-label="${city} peak change fell from ${peaks[0]} to ${peaks[1]} levels">
        <path d="M40 36H490M40 96H490M40 156H490M340 12V156" stroke="#455867"/>
        <g fill="#bbcbda" font-size="13"><text x="4" y="40">0.30</text><text x="4" y="100">0.15</text>
        <text x="23" y="160">0</text><text x="40" y="178">Frame 1</text><text x="345" y="22">Fade ends</text>
        <text x="490" y="178" text-anchor="end">31</text></g>${lines.join("")}
      </svg><p>Peak change fell from ${peaks[0]} to ${peaks[1]} levels.</p></div>`
}
function arrival(folder: string) {
    const path = dir + "/../return/" + folder
    const {frames, network, shots} = JSON.parse(fs.readFileSync(path + "/navigation.json", "utf8"))
    const missing = [4.67, 9.67].map((time, i) => {
        assert(Math.abs(shots[i].t - time) < .17, folder)
        assert(fs.statSync(path + "/arrival" + i + ".png").size > 0, folder)
        const {meanMissingLevels} = arrivalDetail(frames, time)
        assert(Number.isFinite(meanMissingLevels), folder)
        return meanMissingLevels
    })
    const {transferred, canceledBodyBytes} = network.imagery
    assert(Number.isFinite(transferred) && Number.isFinite(canceledBodyBytes), folder)
    return {folder, missing, kb: Math.round(transferred / 1000), canceled: Math.round(canceledBodyBytes / 1000)}
}
const arrivals: Record<string, unknown> = {}
for (const route of ["descent", "city-descent", "chicago-descent", "tokyo-descent"]) {
    arrivals[route] = [["visbefore", "visparent"], ["check18513", "check18514"]].map(pair =>
        pair.map(prefix => arrival(prefix + "-" + route)))
}
const panels: Record<string,string> = {
    polar: fs.readFileSync(__dirname + "/polar.html", "utf8"),
    arctic: fs.readFileSync(__dirname + "/arctic.html", "utf8"),
    dateline: fs.readFileSync(__dirname + "/dateline.html", "utf8"),
    canopy: fs.readFileSync(__dirname + "/canopy.html", "utf8"),
    "return-detail": fs.readFileSync(__dirname + "/return-detail.html", "utf8").replace("/* arrivals */", () => JSON.stringify(arrivals)),
    "air-cost": fs.readFileSync(__dirname + "/air-cost.html", "utf8"),
    backdrop: fs.readFileSync(__dirname + "/backdrop.html", "utf8"),
    scene: `<section id="motion"><h2>Google Maps · camera motion</h2><nav>${cut('<select id="scene"', '</nav></header>')}</nav>
        ${cut('<video id="film"', '<section id="helsinki"')}${google}</script></section>`,
    epic: `<section id="epic"><h2>NASA EPIC · six daylight photographs</h2>
        <p>Compare the same six photographs against three lighting variants. Each report includes renders, difference images and measurements.</p>
        <nav><a href="/epic/index.html">Calibrated lighting ↗</a><a href="/epic-before/index.html">Earlier lighting ↗</a><a href="/epic-alt/index.html">Alternate lighting ↗</a></nav>
        <img width="400" src="/epic/Americas-reference.png" alt="NASA photograph of the Americas">
        <img width="400" src="/epic/Americas-render.png" alt="Calibrated Earth render of the Americas"></section>`,
    skyglow: `<section id="skyglow" class="still"><h2>City light on clouds</h2>
        <p>Left shows the same renderer with city illumination of clouds switched off. Right adds light from the night imagery beneath the clouds. Both images use twice the display brightness to reveal the difference.</p>
        <label>Location <select onchange="this.closest('section').querySelectorAll('img').forEach((img,i)=>img.src='/skyglow/'+this.value+(i?'-full':'-base')+'.png')"><option value="ny">New York</option><option value="tokyo">Tokyo</option></select></label>
        <figure style="margin-top:1rem;filter:brightness(2)"><img src="/skyglow/ny-base.png" alt="Clouds without city light"><img src="/skyglow/ny-full.png" alt="Clouds illuminated by the city"></figure>
        <input type="range" aria-label="Reveal clouds without city light" oninput="this.previousElementSibling.style.setProperty('--split',this.value+'%')">
        <p>Mean red channel increase across the original frame was 6.08 levels in New York and 2.06 in Tokyo on a 255-level scale. Repeat captures matched. Daylight, open Pacific and lights-off controls stayed unchanged.</p>
        <h3>Does the light fade smoothly?</h3>
        <p>As local night imagery arrives, the ground blends over 350 ms. The <span style="color:#ffbc77">earlier cache</span> held cloud lighting for up to 120 ms. The <span style="color:#89e5d1">revised cache</span> follows 12 steps of that fade. A final jump after the ground stopped changing disappears in both views.</p>
        <div style="display:flex;flex-wrap:wrap;gap:20px">${fadePlot("New York",ramps.ny)}${fadePlot("Tokyo",ramps.tokyo)}</div>
        <p>Each point is the mean absolute RGB change from the previous frame, measured across the entire unbrightened view on a 0–255 scale. Both runs use a fixed camera, frozen wind and 60 simulated frames per second. The effect is subtle. The smoother fade requires extra cloud draws while the light texture changes.</p></section>`
}
const standaloneCount = Object.keys(panels).length
for (const [body, id] of sections.matchAll(/<section id="([^"]+)"[^>]*>[\s\S]*?<\/section>/g)) {
    assert(!panels[id as keyof typeof panels], id)
    panels[id as keyof typeof panels] = body
}
assert.equal(Object.keys(panels).length, standaloneCount + (sections.match(/<section /g)?.length ?? 0))
const entries: { id: string; title: string; place: string; topic: string; kind: string; formats: string[]; href: string; related: string[]; question?: string }[] = []
for (const [topic, rows] of Object.entries(catalog)) {
    for (const [id, title, place, evidence, href] of rows) {
        const panel = panels[id as keyof typeof panels]
        assert(href || panel, id)
        assert(!entries.some(e => e.id === id), id)
        const formats = []
        if (panel?.includes("<iframe")) formats.push("Live demo")
        if (href || panel.includes("<video")) formats.push("Video")
        if (panel?.includes('type="range"')) formats.push("Slider")
        if (evidence === "Orbital footage" || /\.svg"|<svg |<table/.test(panel)) formats.push("Chart or table")
        if (!formats.length || id === "water") formats.push("Stills")
        entries.push({id, title, place, topic, kind: evidence || "Renderer A/B", formats, href, related: []})
    }
}
assert(Object.keys(panels).every(id => entries.some(e => e.id === id)))
const prompts: Record<string, string> = {}
for (const [question, [prompt, ids]] of Object.entries(questions)) {
    prompts[question] = prompt
    for (const id of ids.split(" ")) {
        const study = entries.find(s => s.id === id)
        assert(study && !study.question, id)
        if (!study) throw Error(`Missing study ${id}`)
        study.question = question
    }
}
for (const study of entries) assert(study.question, study.id)
// Cross-list studies only where they directly evaluate a second subject.
const related = {
    "Night lighting": ["china", "luzon"],
    "Light & atmosphere": ["epic", "skyglow"],
    "Clouds & weather": ["skyglow"],
    "Buildings & materials": ["walls-lit", "window-light", "partition", "center-block", "arrival", "reversal", "texture"],
    "Terrain & imagery": ["helsinki", "approach", "grazing", "mobile", "reuse", "dives", "return-detail"],
    "Streaming & memory": ["turn", "cloud-load", "texture", "blocks"],
    "Geometry & frame time": ["air-cost"]
}
for (const [topic, ids] of Object.entries(related)) {
    assert(Object.hasOwn(catalog, topic), topic)
    for (const id of ids) {
        const study = entries.find(s => s.id === id)
        assert(study && study.topic !== topic && !study.related.includes(topic), id)
        if (!study) throw Error(`Missing study ${id}`)
        study.related.push(topic)
    }
}
async function build() {
    const diagrams = panels.partition.match(/<svg .*?<\/svg>/gs)
    await sharp({create:{width:480,height:240,channels:3,background:"#101e2b"}})
        .composite(diagrams!.map((svg,i: number) => ({left:i*240,top:0,input:Buffer.from(svg.replace('<svg ', '<svg width="240" height="240" '))})))
        .webp().toFile(dir + "/thumbs/partition.webp")
    for (const {id} of entries) fs.accessSync(dir + "/thumbs/" + id + ".webp")
    const templates = Object.entries(panels).map(([id, panel]) => `<template id="study-${id}">${panel.replace(/<img (?![^>]*loading=)/g, '<img loading="lazy" ').replaceAll(" poster=", " data-poster=")}</template>`).join("\n")
    process.stdout.write(fs.readFileSync(__dirname + "/gallery.html","utf8")
        .replace("/* player */", () => cut(":root{", "</style>"))
        .replace("/* prompts */", () => JSON.stringify(prompts))
        .replace("/* catalog */", () => JSON.stringify(entries))
        .replace("<!-- studies -->", () => templates))
}
build().catch(error => {console.error(error); process.exitCode = 1})
