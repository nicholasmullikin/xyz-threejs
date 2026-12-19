// Reproduce the offline volume exactly on a background thread. Transfer the
// typed array once, then the caller terminates this worker.
import { generateVolume } from "./cloud-noise.ts";
export type NoiseRequest = null;
export type NoiseResponse = ReturnType<typeof generateVolume>;
self.onmessage = (_event: MessageEvent<NoiseRequest>) => {
    const data = generateVolume();
    postMessage(data satisfies NoiseResponse, [data.buffer]);
};
