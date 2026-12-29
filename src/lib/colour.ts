/** Small OKLCH toolkit for turning artwork into an accent that is always readable. No dependencies; usable anywhere. */
type Lch = { l: number; c: number; h: number };
const lin = (v: number) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
const gam = (v: number) => (v <= 0.0031308 ? v * 12.92 : 1.055 * v ** (1 / 2.4) - 0.055);

export function toLch(r: number, g: number, b: number): Lch {
  const [R, G, B] = [lin(r / 255), lin(g / 255), lin(b / 255)];
  const l = Math.cbrt(0.4122214708 * R + 0.5363325363 * G + 0.0514459929 * B), m = Math.cbrt(0.2119034982 * R + 0.6806995451 * G + 0.1073969566 * B), s = Math.cbrt(0.0883024619 * R + 0.2817188376 * G + 0.6299787005 * B);
  const L = 0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s, a = 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s, q = 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s;
  return { l: L, c: Math.hypot(a, q), h: ((Math.atan2(q, a) * 180) / Math.PI + 360) % 360 };
}
function toRgb({ l, c, h }: Lch): [number, number, number] {
  const a = c * Math.cos((h * Math.PI) / 180), b = c * Math.sin((h * Math.PI) / 180);
  const x = (l + 0.3963377774 * a + 0.2158037573 * b) ** 3, y = (l - 0.1055613458 * a - 0.0638541728 * b) ** 3, z = (l - 0.0894841775 * a - 1.291485548 * b) ** 3;
  return [4.0767416621 * x - 3.3077115913 * y + 0.2309699292 * z, -1.2684380046 * x + 2.6097574011 * y - 0.3413193965 * z, -0.0041960863 * x - 0.7034186147 * y + 1.707614701 * z];
}
export function toHex(colour: Lch): string {
  let c = colour.c;
  // Reduce colourfulness until the colour exists on an ordinary screen.
  while (c > 0 && toRgb({ ...colour, c }).some((v) => v < -0.001 || v > 1.001)) c -= 0.005;
  return `#${toRgb({ ...colour, c: Math.max(0, c) }).map((v) => Math.round(Math.min(1, Math.max(0, gam(Math.max(0, v)))) * 255).toString(16).padStart(2, "0")).join("")}`;
}
export const parseHex = (hex: string) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)) as [number, number, number];
export const luminance = (hex: string) => { const [r, g, b] = parseHex(hex).map((v) => lin(v / 255)); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
export const contrast = (a: string, b: string) => { const [x, y] = [luminance(a), luminance(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05); };

/** The most characteristic colourful hue in an image, as a hex colour. */
export function accentFrom(pixels: Uint8Array, channels: number): string {
  const bins = Array.from({ length: 24 }, () => ({ weight: 0, l: 0, c: 0, x: 0, y: 0 }));
  for (let i = 0; i + 2 < pixels.length; i += channels) {
    const p = toLch(pixels[i], pixels[i + 1], pixels[i + 2]);
    if (p.l < 0.2 || p.l > 0.96 || p.c < 0.035) continue;
    const w = p.c * p.c * (1 - Math.abs(p.l - 0.65)), bin = bins[Math.floor(p.h / 15) % 24];
    bin.weight += w; bin.l += p.l * w; bin.c += p.c * w; bin.x += Math.cos((p.h * Math.PI) / 180) * w; bin.y += Math.sin((p.h * Math.PI) / 180) * w;
  }
  const best = bins.reduce((a, b) => (b.weight > a.weight ? b : a));
  if (best.weight === 0) return "#a9b0b5";
  return toHex({ l: best.l / best.weight, c: best.c / best.weight, h: ((Math.atan2(best.y, best.x) * 180) / Math.PI + 360) % 360 });
}

/** The darkest and lightest surfaces an accent is placed on. Must match globals.css. */
export const SURFACES = { ground: "#141516", raised: "#25272a" };
export type Accent = { accent: string; ink: string; deep: string };

/** Keeps the hue, and moves lightness until text in the accent is readable on every surface (4.5:1 or better). */
export function accessibleAccent(hex: string): Accent {
  const base = toLch(...parseHex(/^#[0-9a-f]{6}$/i.test(hex) ? hex : "#7fbfae"));
  const c = Math.min(base.c, 0.15);
  let l = Math.max(0.72, Math.min(0.86, base.l)), accent = toHex({ l, c, h: base.h });
  while (contrast(accent, SURFACES.raised) < 5.2 && l < 0.97) accent = toHex({ l: (l += 0.01), c, h: base.h });
  return { accent, ink: contrast(accent, "#141516") >= 4.5 ? "#141516" : "#ffffff", deep: toHex({ l: 0.32, c: Math.min(c, 0.08), h: base.h }) };
}
