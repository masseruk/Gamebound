import sharp from "sharp";

/** Pictures for the demonstration library, drawn from a number so that nothing is borrowed from a real game. */
function random(seed: number) { let a = seed * 2654435761 >>> 0; return () => { a = (a + 0x6d2b79f5) >>> 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
export { random };
export async function scene(seed: number, width: number, height: number, hue: number, title?: string): Promise<Buffer> {
  const r = random(seed), h2 = (hue + 30 + r() * 60) % 360, dark = r() < 0.45, sky = dark ? [`hsl(${h2} 45% 9%)`, `hsl(${hue} 50% 30%)`] : [`hsl(${h2} 45% 40%)`, `hsl(${hue} 65% 72%)`], kind = Math.floor(r() * 4), parts: string[] = [];
  const sx = width * (0.2 + r() * 0.6), sy = height * (0.2 + r() * 0.25), sr = Math.min(width, height) * (0.08 + r() * 0.14);
  if (dark) for (let i = 0; i < 90; i++) parts.push(`<circle cx="${r() * width}" cy="${r() * height * 0.6}" r="${r() * width * 0.002 + 0.4}" fill="#fff" opacity="${r()}"/>`);
  parts.push(`<circle cx="${sx}" cy="${sy}" r="${sr * 2.6}" fill="hsl(${hue} 90% 75%)" opacity=".12"/><circle cx="${sx}" cy="${sy}" r="${sr}" fill="hsl(${hue} 80% ${dark ? 82 : 92}%)"/>`);
  for (let l = 0; l < 5; l++) {
    const base = height * (0.45 + l * 0.12), light = (dark ? 26 : 50) - l * (dark ? 5 : 9), fill = `hsl(${(h2 + l * 6) % 360} ${38 + l * 3}% ${Math.max(5, light)}%)`;
    if (kind === 1 && l > 1) { for (let x = 0; x < width;) { const w = width * (0.04 + r() * 0.08), t = base - r() * height * 0.28; parts.push(`<rect x="${x}" y="${t}" width="${w * 0.92}" height="${height}" fill="${fill}"/>`); for (let k = 0; k < 7; k++) if (r() < 0.5) parts.push(`<rect x="${x + w * (0.15 + r() * 0.55)}" y="${t + r() * height * 0.25}" width="${w * 0.12}" height="${w * 0.16}" fill="hsl(${hue} 90% 72%)" opacity=".75"/>`); x += w; } continue; }
    let d = `M0 ${height}L0 ${base}`; const step = kind === 2 ? 5 : 9;
    for (let i = 1; i <= step; i++) { const x = (width * i) / step, y = base + (r() - 0.5) * height * (kind === 2 ? 0.32 : 0.12); d += kind === 2 ? `L${x} ${y}` : `Q${x - width / step / 2} ${y - height * 0.06} ${x} ${y}`; }
    parts.push(`<path d="${d}L${width} ${height}Z" fill="${fill}"/>`);
    if (kind === 3 && l > 2) for (let i = 0; i < 14; i++) { const x = r() * width, y = base + r() * height * 0.05, s = height * (0.08 + r() * 0.12); parts.push(`<path d="M${x} ${y - s}L${x + s * 0.25} ${y + s * 0.2}L${x - s * 0.25} ${y + s * 0.2}Z" fill="hsl(${h2} 40% ${Math.max(4, light - 5)}%)"/>`); }
  }
  if (!title) { const x = width * (0.3 + r() * 0.4), y = height * 0.86, s = height * 0.07; parts.push(`<circle cx="${x}" cy="${y - s}" r="${s * 0.3}" fill="#0b0c0d"/><path d="M${x - s * 0.35} ${y + s * 0.6}L${x - s * 0.2} ${y - s * 0.6}L${x + s * 0.2} ${y - s * 0.6}L${x + s * 0.35} ${y + s * 0.6}Z" fill="#0b0c0d"/>`); }
  else {
    const size = width * 0.115, lines: string[] = []; for (const w of title.split(" ")) { if (lines.length && (lines.at(-1)! + w).length < 12) lines[lines.length - 1] += ` ${w}`; else lines.push(w); }
    parts.push(`<rect y="${height * 0.55}" width="${width}" height="${height * 0.45}" fill="url(#f)"/>`);
    lines.forEach((t, i) => parts.push(`<text x="${width * 0.08}" y="${height * 0.93 - (lines.length - 1 - i) * size * 1.08}" font-family="Georgia, serif" font-weight="700" font-size="${size}" fill="#fff">${t.replace(/[<&>]/g, "")}</text>`));
  }
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}"><defs><linearGradient id="s" x2="0" y2="1"><stop stop-color="${sky[0]}"/><stop offset=".75" stop-color="${sky[1]}"/></linearGradient><linearGradient id="f" x2="0" y2="1"><stop stop-opacity="0"/><stop offset="1" stop-opacity=".75"/></linearGradient></defs><rect width="100%" height="100%" fill="url(#s)"/>${parts.join("")}</svg>`;
  return sharp(Buffer.from(svg)).jpeg({ quality: 88 }).toBuffer();
}
