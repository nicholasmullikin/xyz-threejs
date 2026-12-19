function record(value: unknown) {
    if (!value || typeof value !== "object" || Array.isArray(value))
        throw Error("Invalid legacy survey object");
    return value as Record<string, unknown>;
}
function list(value: unknown): unknown[] {
    if (!Array.isArray(value)) throw Error("Invalid legacy survey array");
    return value;
}
function uint(value: unknown) {
    if (typeof value !== "number" || !Number.isSafeInteger(value) || value < 0)
        throw Error("Invalid legacy survey integer");
    return value;
}
function text(value: unknown) {
    if (typeof value !== "string") throw Error("Invalid legacy survey string");
    return value;
}
function vector(value: unknown, size: number) {
    const values = list(value);
    if (values.length !== size || !values.every(v => typeof v === "number" && Number.isFinite(v)))
        throw Error("Invalid legacy survey vector");
    return values;
}
// Some national photomesh archives predate glTF 2. Their JPEGs, floats
// and indices are already usable. Translate the static scene description,
// preserving the original binary payload and georeferenced RTC origin.
function upgradePhotoGlb(buffer: ArrayBuffer) {
    const header = new DataView(buffer);
    if (buffer.byteLength < 8 || header.getUint32(0, true) !== 0x46546c67 || header.getUint32(4, true) !== 1) return buffer;
    if (buffer.byteLength < 20) throw Error("Truncated legacy survey header");
    const jsonLength = header.getUint32(12, true),
        offset = 20 + jsonLength;
    if (offset > buffer.byteLength) throw Error("Truncated legacy survey JSON");
    const parsed: unknown = JSON.parse(
        new TextDecoder().decode(new Uint8Array(buffer, 20, jsonLength)).replace(/\0+$/, "")
    );
    const old = record(parsed);
    const ids: Record<string, Map<string, number>> = {},
        entries: Record<string, [string, Record<string, unknown>][]> = {};
    for (const key of [
        "buffers",
        "bufferViews",
        "accessors",
        "images",
        "textures",
        "materials",
        "meshes",
        "nodes",
        "scenes",
        "samplers"
    ]) {
        entries[key] = Object.entries(record(old[key] ?? {})).map(([id, entry]) => [id, record(entry)]);
        ids[key] = new Map(entries[key].map(([id], i) => [id, i]));
    }
    const ref = (type: string, id: unknown) => {
        const index = ids[type].get(text(id));
        if (index === undefined) throw Error("Missing survey " + type + " reference");
        return index;
    };
    const map = <T>(key: string, fn: (entry: Record<string, unknown>) => T) =>
        entries[key].map(([, entry]) => fn(entry));
    if (entries.buffers.length !== 1 || header.getUint32(16, true) !== 0)
        throw Error("Unsupported legacy photomesh buffer");
    const binLength = uint(entries.buffers[0][1].byteLength);
    if (binLength > buffer.byteLength - offset) throw Error("Truncated legacy survey buffer");
    const bin = new Uint8Array(buffer, offset, binLength);
    const v: Record<string, unknown> & {extensionsUsed: string[]; bufferViews: {byteStride?: number; buffer: number; byteLength: number}[]} = {
        bufferViews: [],
        asset: { version: "2.0" },
        extensionsUsed: ["KHR_materials_unlit"],
        buffers: [{ byteLength: bin.length }]
    };
    const rtc = old.extensions === undefined ? undefined : record(old.extensions).CESIUM_RTC;
    if (rtc !== undefined) {
        const origin = record(rtc);
        vector(origin.center, 3);
        v.extensions = { CESIUM_RTC: origin };
        v.extensionsUsed.push("CESIUM_RTC");
    }
    v.bufferViews = map("bufferViews", b => {
        const byteOffset = uint(b.byteOffset ?? 0), byteLength = uint(b.byteLength);
        if (byteOffset + byteLength > bin.length) throw Error("Invalid legacy survey buffer view");
        return { buffer: ref("buffers", b.buffer), byteOffset, byteLength };
    });
    const widths: Record<string, number> = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4 },
        bytes: Record<number, number> = { 5120: 1, 5121: 1, 5122: 2, 5123: 2, 5125: 4, 5126: 4 };
    v.accessors = map("accessors", (a) => {
        const { byteStride, bufferView, ...rest } = a,
            i = ref("bufferViews", bufferView);
        const type = text(a.type);
        const width = Object.hasOwn(widths, type) ? widths[type] : undefined, size = bytes[uint(a.componentType)];
        if (!width || !size) throw Error("Unsupported legacy survey accessor");
        const stride = uint(byteStride ?? 0);
        const count = uint(a.count), byteOffset = uint(a.byteOffset ?? 0);
        const view = v.bufferViews[i];
        if (stride && stride < width * size) throw Error("Invalid legacy survey stride");
        if (byteOffset + (count ? (count - 1) * (stride || width * size) + width * size : 0) > view.byteLength)
            throw Error("Invalid legacy survey accessor range");
        if (stride && stride !== width * size)
            view.byteStride = stride;
        return { ...rest, bufferView: i };
    });
    v.images = map("images", (image) => {
        const embedded = record(record(image.extensions).KHR_binary_glTF);
        return { bufferView: ref("bufferViews", embedded.bufferView), mimeType: text(embedded.mimeType) };
    });
    v.samplers = map("samplers", (s) => s);
    v.textures = map("textures", (t) => ({
        source: ref("images", t.source),
        ...(t.sampler !== undefined ? { sampler: ref("samplers", t.sampler) } : {})
    }));
    v.materials = map("materials", (m) => {
        const color = m.values === undefined ? undefined : record(m.values).diffuse;
        const pbr =
            typeof color === "string"
                ? { baseColorTexture: { index: ref("textures", color) } }
                : { baseColorFactor: Array.isArray(color) ? vector(color, 4) : [1, 1, 1, 1] };
        return {
            extensions: { KHR_materials_unlit: {} },
            pbrMetallicRoughness: { ...pbr, metallicFactor: 0, roughnessFactor: 1 }
        };
    });
    v.meshes = map("meshes", (m) => ({
        primitives: list(m.primitives).map(value => {
            const p = record(value);
            return {
                mode: uint(p.mode ?? 4),
                indices: ref("accessors", p.indices),
                material: ref("materials", p.material),
                attributes: Object.fromEntries(
                    Object.entries(record(p.attributes))
                        .filter(([sem]) =>
                            ["POSITION", "NORMAL", "TEXCOORD_0", "COLOR_0"].includes(sem)
                        )
                        .map(([k, id]) => [k, ref("accessors", id)])
                )
            };
        })
    }));
    v.nodes = map("nodes", (node) => {
        const meshes = node.meshes === undefined ? [] : list(node.meshes),
            children = node.children === undefined ? [] : list(node.children);
        if (meshes.length > 1) throw Error("Unsupported multi-mesh legacy survey node");
        const result: Record<string, unknown> = {};
        if (node.name !== undefined) result.name = text(node.name);
        for (const [key, size] of [["matrix", 16], ["rotation", 4], ["translation", 3], ["scale", 3]] as const)
            if (node[key] !== undefined) result[key] = vector(node[key], size);
        if (children.length) result.children = children.map(id => ref("nodes", id));
        if (meshes.length) result.mesh = ref("meshes", meshes[0]);
        return result;
    });
    v.scenes = map("scenes", (s) => ({ nodes: list(s.nodes).map(id => ref("nodes", id)) }));
    v.scene = ref("scenes", old.scene);
    const json = new TextEncoder().encode(JSON.stringify(v)),
        aligned = (n: number) => Math.ceil(n / 4) * 4;
    const jl = aligned(json.length),
        bl = aligned(bin.length),
        data = new Uint8Array(28 + jl + bl),
        out = new DataView(data.buffer);
    for (const [i, value] of [
        [0, 0x46546c67],
        [4, 2],
        [8, data.length],
        [12, jl],
        [16, 0x4e4f534a],
        [20 + jl, bl],
        [24 + jl, 0x004e4942]
    ])
        out.setUint32(i, value, true);
    data.fill(32, 20, 20 + jl);
    data.set(json, 20);
    data.set(bin, 28 + jl);
    return data.buffer;
}
export { upgradePhotoGlb };
