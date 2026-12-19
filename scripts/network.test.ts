import { test } from "node:test";
import assert from "node:assert/strict";
import { withDeadline } from "../@xyzmaps/harp-earth/src/network.ts";
import { createRoofCatalog } from "../@xyzmaps/harp-earth/src/roof-catalog.ts";
import { PMTiles } from "pmtiles";
import { TileKey } from "@xyzmaps/harp-geoutils";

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
        if (oldLocation === undefined) Reflect.deleteProperty(globalThis, "location");
        else globalThis.location = oldLocation;
        PMTiles.prototype.getZxy = original;
    });
    Object.assign(globalThis, { location: { href: "https://fixture.test/" } });
    globalThis.fetch = async () => Response.json({ format: "ERF4", regions: ["0-0.pmtiles"] });
    let active = 0, peak = 0, completed = 0;
    PMTiles.prototype.getZxy = async () => {
        peak = Math.max(peak, ++active);
        await new Promise(resolve => setTimeout(resolve, 1));
        active--;
        completed++;
        return { data: new Uint8Array(4) };
    };
    const repairs: number[] = [];
    const catalog = createRoofCatalog(codes => { repairs.push(...codes); });
    t.after(() => catalog.dispose());
    const records = Array.from({ length: 20 }, (_, column) => catalog.get(TileKey.fromRowColumnLevel(0, column * 4, 0)));
    const extra = TileKey.fromRowColumnLevel(0, 80, 0);
    assert.equal(catalog.get(extra), null);
    assert.deepEqual(repairs, []);
    await Promise.all(records.map(record => {
        assert.ok(record);
        return record.promise;
    }));
    assert.ok(peak <= 4);
    assert.equal(completed, records.length);
    const record = catalog.get(extra);
    assert.ok(record);
    await record.promise;
    assert.equal(completed, records.length + 1);
});

test("the global terrain index skips missing branches but permits neighbors and explicit repairs", async t => {
    const { WorldTerrain } = require("../@xyzmaps/harp-earth/src/world-terrain");
    const { TileKey } = require("@xyzmaps/harp-geoutils");
    const world = new WorldTerrain(() => {});
    const requests: string[] = [];
    const fetch = globalThis.fetch;
    t.after(() => {
        globalThis.fetch = fetch;
        world.dispose();
    });
    globalThis.fetch = async url => {
        requests.push(new URL(url instanceof Request ? url.url : url).pathname);
        return new Response(new Blob(["test"]));
    };
    const ocean = TileKey.fromRowColumnLevel(56, 108, 7);
    assert.equal(await world.read(ocean, true), undefined);
    assert.equal(await world.read(TileKey.fromRowColumnLevel(113, 217, 8), true), undefined);
    assert.equal(await world.read(TileKey.fromRowColumnLevel(28 * 128, 54 * 128, 13), true), undefined);
    assert.equal(world.stats.skipped, 3);
    assert.equal(requests.length, 0);
    const coast = await world.read(TileKey.fromRowColumnLevel(58, 108, 7), true);
    assert.equal(coast.sourceLevel, 7);
    const repaired = await world.read(ocean, true, undefined, true);
    assert.equal((await world.read(ocean, true)).page, repaired.page);
    assert.deepEqual(requests, ["/6/54/29.webp", "/6/54/28.webp"]);
});

test("regional terrain skips empty Pacific archives but probes surveys and explicit repairs", async t => {
    const { WorldTerrain } = require("../@xyzmaps/harp-earth/src/world-terrain");
    const { TileKey } = require("@xyzmaps/harp-geoutils");
    const world = new WorldTerrain(() => {});
    const requests: string[] = [];
    t.after(() => world.dispose());
    t.mock.method(globalThis, "fetch", async (url: RequestInfo | URL) => {
        requests.push(new URL(url instanceof Request ? url.url : url).pathname);
        return new Response(null, { status: 404 });
    });
    const child = (x: number, y: number) => TileKey.fromRowColumnLevel(y * 256, x * 256, 14);
    const ocean = child(7, 26);
    assert.equal(world.canRefine(ocean.parent()), false);
    assert.equal(await world.read(ocean, false), undefined);
    assert.equal(world.stats.indexRequests, 0);
    assert.equal(await world.read(child(10, 25), false), undefined);
    assert.equal(await world.read(ocean, false, undefined, true), undefined);
    assert.deepEqual(requests, ["/6-10-25.pmtiles", "/6-7-26.pmtiles"]);
});
