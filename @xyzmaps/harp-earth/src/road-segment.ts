export const SIZE = 256;
function clip(x0: number, y0: number, x1: number, y1: number) {
    const dx = x1-x0, dy = y1-y0;
    let lo = 0, hi = 1;
    for (const [p, q] of [[-dx,x0+1],[dx,SIZE-x0],[-dy,y0+1],[dy,SIZE-y0]]) {
        if (p === 0) { if (q < 0) return; continue; }
        const r = q/p;
        if (p < 0) lo = Math.max(lo,r); else hi = Math.min(hi,r);
        if (lo > hi) return;
    }
    return [x0+lo*dx,y0+lo*dy,x0+hi*dx,y0+hi*dy];
}
export function segment(mask: Uint8Array, x0: number, y0: number, x1: number, y1: number, value: number, stride=1, channel=0) {
    // Vector coordinates start on tile edges. The sampler reads texel centers.
    const c = clip(x0-.5,y0-.5,x1-.5,y1-.5);
    if (!c) return;
    const [ax,ay,bx,by] = c, dx = bx-ax, dy = by-ay;
    const steps = Math.max(1,Math.ceil(Math.max(Math.abs(dx),Math.abs(dy))*2));
    for (let i=0;i<=steps;i++) {
        const x=ax+dx*i/steps, y=ay+dy*i/steps, ix=Math.floor(x), iy=Math.floor(y), fx=x-ix, fy=y-iy;
        for (let j=0;j<2;j++) for (let k=0;k<2;k++) {
            const px=ix+k, py=iy+j;
            if (px<0 || py<0 || px>=SIZE || py>=SIZE) continue;
            const weight=(k?fx:1-fx)*(j?fy:1-fy);
            const offset=(py*SIZE+px)*stride+channel;
            mask[offset]=Math.max(mask[offset],Math.round(value*weight));
        }
    }
}
