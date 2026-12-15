import { test } from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { withDeadline } from "../@xyzmaps/harp-earth/src/network.js";
import { createRoofCatalog } from "../@xyzmaps/harp-earth/src/roof-catalog.js";
const { PMTiles } = createRequire(import.meta.url)("pmtiles");

test("network deadline aborts a stalled response body and releases its timer", async () => {
    let aborted = false;
    await assert.rejects(withDeadline(undefined, 5, async signal => {
        await new Promise((resolve, reject) => {
            signal.addEventListener("abort", () => { aborted = true; reject(signal.reason); }, { once: true });
        });
    }));
    assert.equal(aborted, true);
});

test("roof archive reads stay bounded and queued records eventually load", async t => {
    const oldFetch = globalThis.fetch, oldLocation = globalThis.location;
    const original = PMTiles.prototype.getZxy;
    t.after(() => {
        globalThis.fetch = oldFetch;
        if (oldLocation === undefined) delete globalThis.location;
        else globalThis.location = oldLocation;
        PMTiles.prototype.getZxy = original;
    });
    globalThis.location = { href: "https://fixture.test/" };
    globalThis.fetch = async () => Response.json({ format: "ERF4", regions: ["0-0.pmtiles"] });
    let active = 0, peak = 0, completed = 0;
    PMTiles.prototype.getZxy = async () => {
        peak = Math.max(peak, ++active);
        await new Promise(resolve => setTimeout(resolve, 1));
        active--;
        completed++;
        return { data: new Uint8Array(4) };
    };
    const repairs = [];
    const catalog = createRoofCatalog(codes => repairs.push(...codes));
    t.after(() => catalog.dispose());
    const records = Array.from({ length: 20 }, (_, column) => catalog.get({
        row: 0, column: column * 4, mortonCode: () => column
    }));
    const extra = { row: 0, column: 80 };
    assert.equal(catalog.get(extra), null);
    assert.deepEqual(repairs, []);
    await Promise.all(records.map(record => record.promise));
    assert.ok(peak <= 4);
    assert.equal(completed, records.length);
    await catalog.get(extra).promise;
    assert.equal(completed, records.length + 1);
});
