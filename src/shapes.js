/*
 * Shape sources for ParticleField.
 *
 * Every source resolves to a "drawer": a function (ctx, w, h) that paints
 * the shape in black onto an offscreen canvas. Pixel alpha becomes dot
 * density when the field samples it, so the convention throughout is a
 * translucent fill (sparse interior dots) under an opaque thin stroke
 * (dense edge).
 */

export function textDrawer(text, font = 'sans-serif') {
  return (ctx, w, h) => {
    let size = h * 0.5;
    ctx.font = `500 ${size}px ${font}`;
    const maxW = w * 0.85;
    const tw = ctx.measureText(text).width;
    if (tw > maxW) {
      size *= maxW / tw;
      ctx.font = `500 ${size}px ${font}`;
    }
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.globalAlpha = 0.2;
    ctx.fillText(text, w / 2, h / 2);
    ctx.globalAlpha = 1;
    ctx.lineWidth = Math.max(3, size * 0.027);
    ctx.strokeText(text, w / 2, h / 2);
  };
}

export function loadImage(src) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error(`failed to load image: ${src}`));
    img.src = src;
  });
}

export function imageDrawer(img, scale = 0.62) {
  return (ctx, w, h) => {
    const k = Math.min((w * scale) / img.width, (h * scale) / img.height);
    const dw = img.width * k;
    const dh = img.height * k;
    ctx.drawImage(img, (w - dw) / 2, (h - dh) / 2, dw, dh);
  };
}

export async function imageLoader(src) {
  return imageDrawer(await loadImage(src));
}

export async function lucideLoader(name) {
  // pinned to the 0.x line: @latest would silently break if lucide-static
  // ever changes its published layout
  const res = await fetch(`https://unpkg.com/lucide-static@0/icons/${name}.svg`);
  if (!res.ok) throw new Error(`lucide icon "${name}" not found (${res.status})`);
  const doc = new DOMParser().parseFromString(await res.text(), 'image/svg+xml');
  const inner = doc.documentElement.innerHTML;
  // lucide is stroke-only, so fake the fill/edge density split by drawing it
  // twice: a faint pass at the icon's native fat stroke (the body) under an
  // opaque thin-stroke pass (the edge)
  const style =
    'fill="none" stroke="#000" stroke-linecap="round" stroke-linejoin="round"';
  const svg =
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" width="960" height="960">' +
    `<g ${style} stroke-width="2" opacity="0.14">${inner}</g>` +
    `<g ${style} stroke-width="0.45">${inner}</g></svg>`;
  const url = URL.createObjectURL(new Blob([svg], { type: 'image/svg+xml' }));
  try {
    return imageDrawer(await loadImage(url));
  } finally {
    URL.revokeObjectURL(url);
  }
}
