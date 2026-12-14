const { create } = require("./continuity");
const { createTerrainTransitions, setTerrainRetreat } = require("./terrain-transition");

function createTerrainGeomorph(three, map, source, vertexBudget, options) {
    const transition = createTerrainTransitions(three, map, vertexBudget, options);
    const reconcile = create(three, source, transition, () => map.update());
    // ProjectionType.Spherical. The radial skirts and wrap seam require a globe.
    return entries => reconcile(map.projection.type === 1 ? entries : []);
}
const { getNativeTerrainSurface, samplePosition } = require("./terrain-sample");
exports.createTerrainGeomorph = createTerrainGeomorph;
exports.setTerrainRetreat = setTerrainRetreat;
exports.sampleNativeTerrain = (geometry, u, v, out) =>
    samplePosition(getNativeTerrainSurface(geometry), u, v, out);
