// Shared by the inline globe and the live camera. Distances are in Earth radii.
function openingPose(elapsed: number, aspect: number, fov = 40) {
    const radians = Math.PI / 180;
    const vertical = Math.tan(fov * radians / 2);
    const horizontal = vertical * aspect;
    const halfView = Math.min(vertical, horizontal);
    // Fit the spherical silhouette at departure and both coasts at arrival.
    const orbit = 1 / Math.sin(Math.atan(.55 * halfView)) - 1;
    const arrival = Math.max(1700000 / vertical, 2850000 / horizontal) / 6378137;
    // Aim the upper-center ray tangent to Earth, preserving a band of sky.
    const horizon = Math.atan(.72 * vertical);
    const tangent = 1 - arrival * Math.sin(horizon);
    const tilt = Math.max(0, Math.asin(Math.max(-1, tangent)) - horizon);
    const t = Math.min(1, elapsed / 5000);
    const eased = t * t * (3 - 2 * t);
    return { distance: orbit * Math.pow(arrival / orbit, eased), tilt: tilt * eased, eased, halfView };
}
export { openingPose };
