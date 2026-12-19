// The small thumbnail rejects most candidates. Verify every native RGBA
// texel before replacing a source image, including tiny islands and vessels.
function uniformColor(rgba: Uint8Array | Uint8ClampedArray) {
    if (!rgba.length || rgba.byteOffset % 4 || rgba.byteLength % 4) return;
    const words = new Uint32Array(rgba.buffer, rgba.byteOffset, rgba.byteLength / 4);
    const first = words[0];
    for (let i = 1; i < words.length; i++) if (words[i] !== first) return;
    return [...rgba.subarray(0, 4)];
}
export { uniformColor };
