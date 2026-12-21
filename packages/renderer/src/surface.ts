export type Surface = HTMLCanvasElement | OffscreenCanvas;
export type Surface2D = CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D;

/** Creates an offscreen drawing surface (OffscreenCanvas when available). */
export function createSurface(w: number, h: number): { canvas: Surface; ctx: Surface2D } {
  if (typeof OffscreenCanvas !== 'undefined') {
    const canvas = new OffscreenCanvas(w, h);
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('2d context unavailable');
    return { canvas, ctx };
  }
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('2d context unavailable');
  return { canvas, ctx };
}
