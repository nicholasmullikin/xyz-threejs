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

test("LiDAR worker rejects malformed footprint and hierarchy metadata", async t => {
    type Request = import("../@xyzmaps/harp-earth/src/lidar-worker.ts").LidarRequest;
    type Response = import("../@xyzmaps/harp-earth/src/lidar-worker.ts").LidarResponse;
    const worker: { onmessage?: (event: { data: Request }) => Promise<void> } = {};
    const replies: Response[] = [];
    const previous = { self: globalThis.self, postMessage: globalThis.postMessage, fetch: globalThis.fetch };
    t.after(() => {
        for (const [key, value] of Object.entries(previous)) {
            if (value === undefined) Reflect.deleteProperty(globalThis, key);
            else Object.assign(globalThis, { [key]: value });
        }
    });
    Object.assign(globalThis, { self: worker, postMessage: (reply: Response) => replies.push(reply) });
    require("../@xyzmaps/harp-earth/src/lidar-worker.ts");
    const tiles = [65536, 68000, 70000].map(x => ({ x, y: 65536, z: 17 }));
    const cells = tiles.map(tile => `${Math.floor(((tile.x + 0.5) / 2 ** tile.z - 0.5) * 360 / 5)}_-1`);
    const ring = [0, 0, 50000, 0, 50000, 50000, 0, 50000];
    let phase = 0;
    globalThis.fetch = async url => {
        const path = String(url);
        if (path.endsWith("/index.json")) return globalThis.Response.json({ cells });
        if (path.endsWith(`/${cells[phase]}.json`)) return globalThis.Response.json([
            [`survey${phase}`, 2025, 1, phase === 0 ? [[null]] : [[ring]]]
        ]);
        if (path.endsWith("/ept.json")) {
            const west = (tiles[phase].x / 2 ** 17 - 0.5) * 2 * Math.PI * 6378137;
            return globalThis.Response.json({ srs: { horizontal: 3857 }, dataType: "laszip",
                bounds: [west - 2000, -2000, -2000, west + 2000, 2000, 2000], span: 64 });
        }
        assert.match(path, /ept-hierarchy\//);
        return globalThis.Response.json(phase === 1 ? { "0-0-0-0": "5" } : {});
    };
    assert.ok(worker.onmessage);
    for (phase = 0; phase < tiles.length; phase++) {
        await worker.onmessage({ data: { id: phase, tile: tiles[phase], credit: 1e6, elevation: 0, small: true } });
        const result = replies.at(-1);
        assert.ok(result && "tile" in result);
        if (phase === 0) assert.match(result.error ?? "", /survey footprints/);
        else if (phase === 1) assert.match(result.error ?? "", /hierarchy/);
        else assert.equal(result.empty, true);
    }
});

test("raster transfer rejects an unexpected non-Blob response", async t => {
    const { rasterBlob }: typeof import("../@xyzmaps/harp-earth/src/raster-request.ts") = require("../@xyzmaps/harp-earth/src/raster-request.ts");
    const previous = globalThis.XMLHttpRequest;
    t.after(() => {
        if (previous === undefined) Reflect.deleteProperty(globalThis, "XMLHttpRequest");
        else globalThis.XMLHttpRequest = previous;
    });
    let response: unknown = { invalid: true };
    Object.assign(globalThis, { XMLHttpRequest: class {
        declare onload: () => void;
        declare onloadend: () => void;
        get response() { return response; }
        open() {}
        send() { this.onload(); this.onloadend(); }
    } });
    await assert.rejects(rasterBlob("https://fixture.test/tile", new AbortController().signal, () => {}), /Invalid raster response/);
    response = new Blob(["fixture"]);
    assert.equal(await rasterBlob("https://fixture.test/tile", new AbortController().signal, () => {}), response);
});
