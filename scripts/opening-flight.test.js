import assert from "node:assert/strict";
import { test } from "node:test";
import { EarthConstants } from "@xyzmaps/harp-geoutils";
import { openingFlight } from "../@xyzmaps/harp-examples/src/earth/opening-flight";
import { openingPose } from "../@xyzmaps/harp-examples/src/earth/opening-pose";

test("the live camera and sun resume the displayed preview without replaying the flight", t => {
    const preview = Object.assign(new EventTarget(), { dataset: { flightMs: "2150" } });
    const media = { matches: false };
    const browser = {
        document: { querySelector: () => preview },
        window: new EventTarget(),
        matchMedia: () => media,
        cancelAnimationFrame() {}
    };
    for (const [key, value] of Object.entries(browser)) {
        const old = globalThis[key];
        t.after(() => old === undefined ? delete globalThis[key] : globalThis[key] = old);
        globalThis[key] = value;
    }
    for (const aspect of [390 / 844, 16 / 9]) {
        let pose, hour;
        const map = { camera: { aspect, fov: 40 }, lookAt: next => { pose = next; } };
        const flight = openingFlight(map, false);
        const expected = openingPose(2150, aspect);
        assert.equal(preview.dataset.flightDone, "true");
        assert.equal(pose.distance, expected.distance * EarthConstants.EQUATORIAL_RADIUS);
        assert.ok(Math.abs(pose.tilt * Math.PI / 180 - expected.tilt) < 1e-12);
        window.dispatchEvent(new Event("wheel"));
        assert.ok(flight.advance(0, () => {}), "input before controls attach must not cancel the flight");
        const first = pose.distance;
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
