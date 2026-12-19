declare module "@mapbox/martini" {
    export default class Martini {
        constructor(size: number);
        createTile(terrain: Float32Array): { terrain: Float32Array; errors: Float32Array; update(): void; getMesh(maxError: number): { vertices: Uint16Array; triangles: Uint32Array } };
    }
}
