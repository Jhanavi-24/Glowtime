// Generates the app icons from the Glowlog logo. Run: node scripts/generate-icons.mjs
// Outputs PNGs for the web app manifest (Android / desktop install) and the
// Apple touch icon (iPhone "Add to Home Screen").
import { mkdir, writeFile } from "node:fs/promises";
import sharp from "sharp";

const SKY = "#5a9cb5";
const DEEP = "#357590";
const SUN = "#face68";

/** The logo mark on a full-bleed gradient. `scale` shrinks the mark (maskable icons need a safe zone). */
function svg({ rounded, scale = 1 }) {
  const r = rounded ? 112 : 0;
  const s = scale;
  return `
<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512">
  <defs>
    <linearGradient id="g" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0" stop-color="${SKY}"/><stop offset="1" stop-color="${DEEP}"/>
    </linearGradient>
  </defs>
  <rect width="512" height="512" rx="${r}" fill="url(#g)"/>
  <g transform="translate(256 256) scale(${s}) translate(-256 -256)">
    <circle cx="256" cy="256" r="150" fill="none" stroke="#fff" stroke-width="44"/>
    <path d="M256 106v300" stroke="#fff" stroke-width="44" stroke-linecap="round"/>
    <circle cx="372" cy="140" r="34" fill="${SUN}"/>
  </g>
</svg>`;
}

const out = [
  ["public/icons/icon-192.png", 192, svg({ rounded: true })],
  ["public/icons/icon-512.png", 512, svg({ rounded: true })],
  ["public/icons/maskable-512.png", 512, svg({ rounded: false, scale: 0.72 })],
  ["app/apple-icon.png", 180, svg({ rounded: false, scale: 0.85 })], // iOS rounds the corners itself
  ["app/icon.png", 64, svg({ rounded: true })],
];

await mkdir("public/icons", { recursive: true });
for (const [file, size, source] of out) {
  await writeFile(file, await sharp(Buffer.from(source)).resize(size, size).png().toBuffer());
  console.log("wrote", file);
}
