declare module "@mapbox/martini" {
    export default class Martini {
        constructor(size: number);
        createTile(terrain: Float32Array): { terrain: Float32Array; errors: Float32Array; update(): void };
    }
}
