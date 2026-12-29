// Share links carry only public pack URLs and a bounded numeric camera pose.
function terrainPackUrl(value: string | null, page: string | URL) {
    if (!value) return;
    try {
        const base = new URL(page),
            url = new URL(value, base);
        if (url.username || url.password) return;
        if (url.protocol === "https:" || (base.protocol === "http:" && url.protocol === "http:"))
            return url;
    } catch {
        // A malformed optional pack leaves the worldwide renderer available.
    }
}

function cameraPose(value: string | null) {
    if (!value) return;
    const parts = value.split(",");
    if (parts.length !== 6 || parts.some(p => !p.trim())) return;
    const [latitude, longitude, altitude, distance, tilt, heading] = parts.map(Number);
    if (
        ![latitude, longitude, altitude, distance, tilt, heading].every(Number.isFinite) ||
        latitude < -85 ||
        latitude > 85 ||
        longitude < -180 ||
        longitude > 180 ||
        // Ocean targets can be on the seabed. A deeper target still needs an above-water eye.
        altitude < -12000 ||
        (altitude < -500 && altitude + distance * Math.cos(tilt * Math.PI / 180) < 0) ||
        altitude > 9000 ||
        distance < 20 ||
        // Slant range can exceed the 40,000 km photo altitude. Allow the opening orbit.
        distance > 62500000 ||
        tilt < 0 ||
        tilt > 89
    )
        return;
    return {
        target: { latitude, longitude, altitude },
        distance,
        tilt,
        heading: ((heading % 360) + 360) % 360
    };
}
export { terrainPackUrl, cameraPose };
