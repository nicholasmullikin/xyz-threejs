import { textureData } from "./render-types.ts";
// One compact catalogue record per nearby cell. Store the offset to the
// star, not its footprint, so magnifying the sky never enlarges the texels.
const width = 1024, height = 512;

async function gpuStars(adapter: GPUAdapter, catalog: ArrayBuffer, signal: AbortSignal) {
    const device = await adapter.requestDevice();
    let input, output, readback;
    try {
        if (signal.aborted) throw new DOMException("Cancelled", "AbortError");
        const shader = device.createShaderModule({
            code: `
@group(0) @binding(0) var<storage,read> stars:array<vec2u>;
@group(0) @binding(1) var<storage,read_write> pixels:array<atomic<u32>>;
@compute @workgroup_size(1,4) fn main(@builtin(workgroup_id) group:vec3u,@builtin(local_invocation_id) local:vec3u){
    let record=stars[group.x];
    let uv=vec2f(f32(record.x & 65535u),f32(record.x>>16u))/65535.;
    let center=uv*vec2f(1024.,512.);
    let photo=unpack4x8unorm(record.y);
    let scale=max(.01,cos((uv.y-.5)*3.14159265));
    let y=i32(floor(center.y))-2+i32(local.y);
    if(y<0 || y>=512){return;}
    let dy=center.y-f32(y)-.5;
    let start=i32(floor(center.x-1.5/scale));let end=i32(ceil(center.x+1.5/scale));
    let tint=round(clamp((photo.r-photo.b+.28)/.71,0.,1.)*7.);
    let light=u32(round(photo.a*31.)+32.*tint);
    for(var x=start;x<end;x++){
        let dx=(center.x-f32(x)-.5)*scale;
        let r2=dx*dx+dy*dy;
        if(r2>2.25){continue;}
        let priority=u32(round(255.*photo.a/(1.+12.*r2)));
        let offset=vec2u(round(vec2f(dx,dy)*80.+128.));
        let packed=(priority<<24u)|(light<<16u)|(offset.y<<8u)|offset.x;
        atomicMax(&pixels[u32(y*1024+((x+1024)%1024))],packed);
    }
}`
        });
        const pipeline = await device.createComputePipelineAsync({
            layout: "auto",
            compute: { module: shader, entryPoint: "main" }
        });
        if (signal.aborted) throw new DOMException("Cancelled", "AbortError");
        const size = width * height * 4;
        input = device.createBuffer({
            size: catalog.byteLength,
            usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST
        });
        device.queue.writeBuffer(input, 0, catalog);
        output = device.createBuffer({
            size,
            usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_SRC
        });
        readback = device.createBuffer({
            size,
            usage: GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ
        });
        const group = device.createBindGroup({
            layout: pipeline.getBindGroupLayout(0),
            entries: [
                { binding: 0, resource: { buffer: input } },
                { binding: 1, resource: { buffer: output } }
            ]
        });
        const encoder = device.createCommandEncoder(),
            pass = encoder.beginComputePass();
        pass.setPipeline(pipeline);
        pass.setBindGroup(0, group);
        pass.dispatchWorkgroups(catalog.byteLength / 8);
        pass.end();
        encoder.copyBufferToBuffer(output, 0, readback, 0, size);
        device.queue.submit([encoder.finish()]);
        await readback.mapAsync(GPUMapMode.READ);
        if (signal.aborted) throw new DOMException("Cancelled", "AbortError");
        return new Uint8Array(readback.getMappedRange().slice(0));
    } finally {
        input?.destroy();
        output?.destroy();
        readback?.destroy();
        device.destroy();
    }
}
// WebGL-only devices build the same lookup from the same 32 KiB catalogue.
function rasterize(catalog: ArrayBuffer) {
    const cells = new Uint32Array(width * height);
    const view = new DataView(catalog);
    for (let i = 0; i < catalog.byteLength; i += 8) {
        const x = view.getUint16(i, true) * width / 65535;
        const y = view.getUint16(i + 2, true) * height / 65535;
        const scale = Math.max(.01, Math.sin(y * Math.PI / height));
        const tint = Math.round(7 * Math.min(1, Math.max(0,
            ((view.getUint8(i + 4) - view.getUint8(i + 6)) / 255 + .28) / .71)));
        const brightness = view.getUint8(i + 7);
        const light = Math.round(brightness * 31 / 255) + 32 * tint;
        for (let row = Math.max(0, Math.floor(y) - 2); row < Math.min(height, Math.floor(y) + 2); row++) {
            const dy = y - row - .5;
            for (let col = Math.floor(x - 1.5 / scale); col < x + 1.5 / scale; col++) {
                const dx = (x - col - .5) * scale;
                const r2 = dx * dx + dy * dy;
                if (r2 > 2.25) continue;
                const priority = Math.round(brightness / (1 + 12 * r2));
                const packed = (priority << 24 | light << 16 |
                    Math.round(dy * 80 + 128) << 8 | Math.round(dx * 80 + 128)) >>> 0;
                const index = row * width + (col + width) % width;
                cells[index] = Math.max(cells[index], packed);
            }
        }
    }
    return new Uint8Array(cells.buffer);
}

async function createStarAtlas(THREE: typeof import("../three"), signal: AbortSignal, allowWebGPU = true) {
    const response = await fetch("resources/earth/bright-stars.bin", { signal });
    if (!response.ok) throw Error("Star catalogue unavailable");
    const catalog = await response.arrayBuffer();
    if (!catalog.byteLength || catalog.byteLength % 8 || catalog.byteLength > 65535 * 8)
        throw Error("Invalid star catalogue");
    let pixels;
    // A backdrop can build this small catalogue between draws without opening a second device.
    if (allowWebGPU && navigator.gpu && !navigator.connection?.saveData) {
        try {
            const adapter = await navigator.gpu.requestAdapter({ powerPreference: "low-power" });
            if (adapter) pixels = await gpuStars(adapter, catalog, signal);
        } catch (error) {
            if (signal.aborted) throw error;
        }
    }
    if (signal.aborted) throw new DOMException("Cancelled", "AbortError");
    const texture = new THREE.DataTexture(pixels || rasterize(catalog), width, height, THREE.RGBAFormat);
    textureData(texture).starSource = pixels ? "webgpu" : "catalogue";
    texture.wrapS = THREE.RepeatWrapping;
    texture.needsUpdate = true;
    return texture;
}
export { createStarAtlas, rasterize };
