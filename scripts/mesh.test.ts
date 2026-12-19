import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import decode from "../@xyzmaps/quantized-mesh-decoder/src/index.ts";

const fixture = Uint8Array.from(readFileSync(
    "@xyzmaps/quantized-mesh-decoder/src/assets/tile-opentin.terrain"
)).buffer;

test("quantized mesh rejects an impossible vertex count before allocating vertices", () => {
    const tile = fixture.slice(0), view = new DataView(tile);
    view.setUint32(88, 0xffffffff, true);
    const Native = globalThis.Uint16Array, allocations: number[] = [];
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
    const Native = globalThis.Uint16Array, allocations: number[] = [];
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

test("bundled relief retains pixel centres, bounds and slopes through adaptive tile edges", () => {
    const { sampleRelief } = require("@xyzmaps/harp-terrain-datasource/raster/baseline-heights");
    const { makeAdaptiveTerrain } = require("@xyzmaps/harp-terrain-datasource/raster/terrain-adaptive.ts");
    const size = 16, stride = size + 2;
    const ramp = Int16Array.from({ length: stride ** 2 }, (_, i) => 8 * (i % stride) + 4 * Math.floor(i / stride));
    const frame = {
        xAxis: { x: 0, y: 1, z: 0 }, yAxis: { x: 0, y: 0, z: 1 },
        zAxis: { x: 1, y: 0, z: 0 }, position: { x: 0, y: 0, z: 0 }
    };
    const radius = 6378137;
    for (const x of [0, 1]) {
        const { width, heights } = sampleRelief(ramp, { size, scale: 2, x, y: 1 }, true);
        const key = { level: 12, row: 2048, column: 2048 + x };
        const mesh = makeAdaptiveTerrain(heights, width, width, key, 64, frame, radius, 1, true);
        for (let i = 0; i < mesh.surfaceCount; i++) {
            const u = mesh.uv[2 * i], v = 1 - mesh.uv[2 * i + 1];
            const expected = 38 + 64 * (x + u) + 32 * v;
            const altitude = Math.hypot(...mesh.positions.subarray(3 * i, 3 * i + 3)) - radius;
            assert.ok(Math.abs(altitude - expected) < 0.3, "unclamped slope up to both edges");
        }
    }
    const ridge = Int16Array.from(ramp, (_, i) => i % stride === 5 ? 110 : -20);
    const { width, heights, minHeight, maxHeight } = sampleRelief(ridge, { size, scale: 1, x: 0, y: 0 }, true);
    assert.equal(minHeight, -20);
    assert.equal(maxHeight, 110);
    assert.equal(heights[4 * width + 18], 110);
    assert.equal(heights[4 * width + 17], heights[4 * width + 19]);
    assert.ok(heights[4 * width + 17] > 110 - 130 / 4, "slope eases into the peak");
});
