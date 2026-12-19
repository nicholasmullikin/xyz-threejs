import assert from "node:assert/strict";
import { test, type TestContext } from "node:test";
import { EarthConstants } from "@xyzmaps/harp-geoutils";
import { openingFlight } from "../@xyzmaps/harp-examples/src/earth/opening-flight";
import { openingPose } from "../@xyzmaps/harp-examples/src/earth/opening-pose";

test("the live camera and sun resume the displayed preview without replaying the flight", t => {
    const preview = Object.assign(new EventTarget(), { dataset: { flightMs: "2150" } as DOMStringMap });
    const media = { matches: false };
    const browser = {
        document: { querySelector: () => preview },
        window: new EventTarget(),
        matchMedia: () => media,
        cancelAnimationFrame() {}
    };
    for (const [key, value] of Object.entries(browser)) {
        const old = (globalThis as Record<string, unknown>)[key];
        t.after(() => old === undefined ? delete (globalThis as Record<string, unknown>)[key] : (globalThis as Record<string, unknown>)[key] = old);
        (globalThis as Record<string, unknown>)[key] = value;
    }
    for (const aspect of [390 / 844, 16 / 9]) {
        let pose!: Parameters<Parameters<typeof openingFlight>[0]["lookAt"]>[0], hour;
        const map = { camera: { aspect, fov: 40 }, lookAt: (next: Parameters<Parameters<typeof openingFlight>[0]["lookAt"]>[0]) => { pose = next; } };
        const flight = openingFlight(map, false);
        const expected = openingPose(2150, aspect);
        assert.equal(preview.dataset.flightDone, "true");
        assert.equal(pose.distance, expected.distance * EarthConstants.EQUATORIAL_RADIUS);
        assert.ok(Math.abs(pose.tilt * Math.PI / 180 - expected.tilt) < 1e-12);
        window.dispatchEvent(new Event("wheel"));
        assert.ok(flight.advance(0, () => {}), "input before controls attach must not cancel the flight");
        const first: number = pose.distance;
        flight.advance(0, value => { hour = value; });
        assert.equal(hour, flight.initialHour);
        assert.equal(first, pose.distance);
        flight.advance(60, value => { hour = value; });
        assert.ok(pose.distance < first && hour > flight.initialHour);
        media.matches = true;
        assert.equal(flight.advance(60, () => {}), false);
        assert.equal(pose.distance, openingPose(5000, aspect).distance * EarthConstants.EQUATORIAL_RADIUS);
        media.matches = false;
        const interactive = openingFlight(map, false);
        interactive.enableInput();
        window.dispatchEvent(new Event("wheel"));
        assert.equal(interactive.advance(60, () => {}), false);
    }
});

function backdropFixture(t: TestContext) {
    const { attachBackdrop } = require("../@xyzmaps/harp-examples/src/earth/demo-backdrop");
    const parent = { postMessage() {} }, events = new EventTarget();
    let next: (() => void) | undefined, delay: number | undefined;
    const browser = {
        parent, document: new EventTarget(), location: { origin: "https://fixture.test" },
        addEventListener: events.addEventListener.bind(events),
        removeEventListener: events.removeEventListener.bind(events),
        window: { setTimeout(fn: () => void, ms: number) { next = fn; delay = ms; return 1; } }
    };
    for (const [key, value] of Object.entries(browser)) {
        const old = (globalThis as Record<string, unknown>)[key];
        t.after(() => old === undefined ? delete (globalThis as Record<string, unknown>)[key] : (globalThis as Record<string, unknown>)[key] = old);
        (globalThis as Record<string, unknown>)[key] = value;
    }
    function activate(rotating = false) {
        events.dispatchEvent(Object.assign(new Event("message"), {
            source: parent, origin: location.origin,
            data: { type: "earth-background-active", active: true, rotating }
        }));
    }
    return {
        attach(map: import("@xyzmaps/harp-mapview").MapView) { attachBackdrop(map, undefined, null, null, () => false, { gpuFrameMs() {} }, () => {}); },
        activate,
        pending: () => !!next,
        tick() { const run = next!; next = undefined; run(); return delay!; }
    };
}

test("a still orbital backdrop sleeps until invalidated and coalesces asset updates", t => {
    const { attach, activate, pending, tick } = backdropFixture(t);
    let frames = 0;
    const map = Object.assign(new EventTarget(), {
        mapView: undefined, canvas: { style: {} },
        renderSync(this: EventTarget) { if (++frames === 1) this.dispatchEvent(new Event("update")); }
    });
    attach(map as unknown as import("@xyzmaps/harp-mapview").MapView);
    activate();
    tick();
    assert.ok(pending(), "an update during rendering needs one more draw");
    tick();
    assert.ok(!pending());
    map.dispatchEvent(new Event("update"));
    map.dispatchEvent(new Event("update"));
    tick();
    assert.equal(frames, 3);
    assert.ok(!pending());
    activate(true);
    assert.ok(pending(), "rotation must wake the globe");
    map.dispatchEvent(new Event("dispose"));
});

test("the ground backdrop warms its tile queue only while loading and within its frame budget", t => {
    const { attach, activate, tick } = backdropFixture(t);
    for (const loadFrames of [2, 100]) {
        let frames = 0;
        const map = Object.assign(new EventTarget(), {
            canvas: { style: {} },
            renderSync() { frames++; },
            getDataSourceByName: () => ({}),
            getDataSourceTiles: () => ({ allVisibleTileLoaded: frames >= loadFrames })
        });
        attach(map as unknown as import("@xyzmaps/harp-mapview").MapView);
        activate();
        let delay = tick();
        assert.ok(delay <= 1000 / 15);
        while (frames < Math.min(30, loadFrames)) delay = tick();
        assert.ok(delay > 300);
        map.dispatchEvent(new Event("dispose"));
    }
});

test("a timed ground reveal requests a frame after loading stops", t => {
    const { revealGround } = require("../@xyzmaps/harp-examples/src/earth/opening-ground");
    let timeout, updates = 0;
    const browser = {
        document: { createElement: () => ({ style: {}, setAttribute() {}, remove() {} }) },
        window: new EventTarget(),
        matchMedia: () => ({ matches: false }),
        setTimeout(fn: () => void) { timeout = fn; }
    };
    for (const [key, value] of Object.entries(browser)) {
        const old = (globalThis as Record<string, unknown>)[key];
        t.after(() => old === undefined ? delete (globalThis as Record<string, unknown>)[key] : (globalThis as Record<string, unknown>)[key] = old);
        (globalThis as Record<string, unknown>)[key] = value;
    }
    const target = { latitude: 34.405, longitude: -119.844 };
    const map = Object.assign(new EventTarget(), {
        canvas: { style: { opacity: "0" }, parentElement: { appendChild() {} } },
        camera: {}, projection: { unprojectPoint: () => target },
        update() {
            assert.equal(this.canvas.style.opacity, "1");
            updates++;
        }
    });
    revealGround(map, {}, { target, distance: 1409 });
    timeout!();
    assert.equal(updates, 1);
    revealGround(map, {}, { target, distance: 1409 });
    map.dispatchEvent(new Event("dispose"));
    assert.equal(updates, 1);
});
