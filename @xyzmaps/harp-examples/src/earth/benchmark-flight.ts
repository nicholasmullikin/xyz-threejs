// Sample absolute time so slower machines skip poses without slowing the route.
export function benchmarkPose(ms: number) {
    function ease(start: number, duration: number) {
        const t = Math.max(0, Math.min(1, (ms - start) / duration));
        return t * t * (3 - 2 * t);
    }
    const zoom = ease(1000, 4000);
    const pan = ease(4800, 2600);
    const tilt = ease(6800, 2200);
    return {
        target: { latitude: 37.8 - 0.3 * pan, longitude: -122.45 + 0.5 * pan, altitude: 0 },
        distance: 4000000 * Math.pow(0.01, zoom),
        heading: 45 * tilt,
        tilt: 60 * tilt
    };
}
