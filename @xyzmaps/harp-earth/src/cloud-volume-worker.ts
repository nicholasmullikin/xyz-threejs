// Reproduce the offline volume exactly on a background thread. Transfer the
// typed array once, then the caller terminates this worker.
import { generateVolume } from "./cloud-noise.ts";
self.onmessage = () => {
    const data = generateVolume();
    postMessage(data, [data.buffer]);
};
