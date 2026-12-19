// Only paired builds advertise a WebGL 1 sibling. Never retry unrelated initialization errors.
export function retryWebGL1(error: unknown) {
    if (!(error instanceof Error) || !error.message.startsWith("THREE.WebGLRenderer: Error creating WebGL context"))
        return false;
    const fallback = document.querySelector<HTMLLinkElement>('link[rel="alternate"][data-webgl1]');
    if (!fallback) return false;
    const url = new URL(fallback.href);
    if (url.origin !== location.origin) return false;
    url.search = location.search;
    url.hash = location.hash;
    location.replace(url);
    return true;
}
