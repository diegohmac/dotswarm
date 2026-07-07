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

/**
 * Turn inline SVG markup into a drawer. The markup is normalized to a large
 * raster size first: browsers rasterize SVG images at their intrinsic size,
 * and a 24px icon blown up to a hero section would sample as a blurry smear
 * with too little alpha to recruit dots.
 */
export async function svgLoader(markup, scale = 0.62) {
  const doc = new DOMParser().parseFromString(markup, 'image/svg+xml');
  const svg = doc.documentElement;
  if (svg.nodeName !== 'svg') throw new Error('not valid svg markup');
  const viewBox = svg.getAttribute('viewBox');
  if (viewBox) {
    const [, , vw, vh] = viewBox.split(/[\s,]+/).map(Number);
    const k = 960 / Math.max(vw, vh);
    svg.setAttribute('width', Math.round(vw * k));
    svg.setAttribute('height', Math.round(vh * k));
  }
  const url = URL.createObjectURL(
    new Blob([new XMLSerializer().serializeToString(svg)], { type: 'image/svg+xml' })
  );
  try {
    return imageDrawer(await loadImage(url), scale);
  } finally {
    URL.revokeObjectURL(url);
  }
}
