// Stage the opaque panorama on a GPU-backed canvas. Uploading the decoder's
// CPU bitmap directly can block the render thread for an entire frame.
export type SurfaceRequest = Blob;
export type SurfaceResponse = ImageBitmap | null;
self.onmessage = async ({ data }: MessageEvent<SurfaceRequest>) => {
    let image;
    try {
        image = await createImageBitmap(data, { colorSpaceConversion: "none" });
        const canvas = new OffscreenCanvas(image.width, image.height);
        const context = canvas.getContext("2d", { alpha: false });
        if (!context) throw new Error("Canvas unavailable");
        context.translate(0, image.height);
        context.scale(1, -1);
        context.drawImage(image, 0, 0);
        const surface = canvas.transferToImageBitmap();
        postMessage(surface satisfies SurfaceResponse, [surface]);
    } catch {
        postMessage(null satisfies SurfaceResponse);
    } finally {
        image?.close();
    }
};
