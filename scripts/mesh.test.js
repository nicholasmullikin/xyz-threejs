import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import decode from "../@xyzmaps/quantized-mesh-decoder/src/index.js";

const fixture = Uint8Array.from(readFileSync(
    "@xyzmaps/quantized-mesh-decoder/src/assets/tile-opentin.terrain"
)).buffer;

test("quantized mesh rejects an impossible vertex count before allocating vertices", () => {
    const tile = fixture.slice(0), view = new DataView(tile);
    view.setUint32(88, 0xffffffff, true);
    const Native = globalThis.Uint16Array, allocations = [];
    globalThis.Uint16Array = new Proxy(Native, {
        construct(target, args) {
            if (typeof args[0] === "number") allocations.push(args[0]);
            return Reflect.construct(target, args);
        }
    });
    try {
        assert.throws(() => decode(tile), RangeError);
        assert.deepEqual(allocations, []);
    } finally {
        globalThis.Uint16Array = Native;
    }
});

test("quantized mesh validates encoded triangle indices before allocating output indices", () => {
    const tile = fixture.slice(0), view = new DataView(tile);
    const vertexCount = view.getUint32(88, true);
    const triangleCountOffset = 88 + 4 + vertexCount * 6;
    const triangleIndicesOffset = triangleCountOffset + 4;
    view.setUint16(triangleIndicesOffset, 1, true);
    const Native = globalThis.Uint16Array, allocations = [];
    globalThis.Uint16Array = new Proxy(Native, {
        construct(target, args) {
            if (typeof args[0] === "number") allocations.push(args[0]);
            return Reflect.construct(target, args);
        }
    });
    try {
        assert.throws(() => decode(tile), RangeError);
        assert.deepEqual(allocations, [vertexCount * 3]);
    } finally {
        globalThis.Uint16Array = Native;
    }
});

test("quantized mesh rejects a triangle count larger than the remaining bytes", () => {
    const tile = fixture.slice(0), view = new DataView(tile);
    const vertexCount = view.getUint32(88, true);
    view.setUint32(88 + 4 + vertexCount * 6, 0xffffffff, true);
    assert.throws(() => decode(tile), RangeError);
});

test("quantized mesh rejects edge indices outside the vertex array", () => {
    const tile = fixture.slice(0), view = new DataView(tile);
    const vertexCount = view.getUint32(88, true);
    const triangleCountOffset = 88 + 4 + vertexCount * 6;
    const westCountOffset = triangleCountOffset + 4 + view.getUint32(triangleCountOffset, true) * 6;
    view.setUint32(westCountOffset, 1, true);
    view.setUint16(westCountOffset + 4, vertexCount, true);
    assert.throws(() => decode(tile), RangeError);
});
