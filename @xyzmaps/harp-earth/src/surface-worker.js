// Stage the opaque panorama on a GPU-backed canvas. Uploading the decoder's
// CPU bitmap directly can block the render thread for an entire frame.
self.onmessage = async ({ data }) => {
    let image;
    try {
        image = await createImageBitmap(data, { colorSpaceConversion: "none" });
        const canvas = new OffscreenCanvas(image.width, image.height);
        const context = canvas.getContext("2d", { alpha: false });
        context.translate(0, image.height);
        context.scale(1, -1);
        context.drawImage(image, 0, 0);
        const surface = canvas.transferToImageBitmap();
        self.postMessage(surface, [surface]);
    } catch {
        self.postMessage(null);
    } finally {
        image?.close();
    }
};
