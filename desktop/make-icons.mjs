// 生成碧翠丝资源应用图标（纯几何 SVG → PNG → ICO），无外部字体依赖。
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire('D:/小莫资源站/package.json');
const sharp = require('sharp');

const outDir = 'D:/小莫资源站/desktop/src-tauri/icons';
fs.mkdirSync(outDir, { recursive: true });

const svg = (size) => `
<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 512 512">
  <defs>
    <linearGradient id="bg" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0%" stop-color="#0b3d33"/>
      <stop offset="55%" stop-color="#0f6b52"/>
      <stop offset="100%" stop-color="#1fae7c"/>
    </linearGradient>
    <linearGradient id="leaf" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0%" stop-color="#eafff6"/>
      <stop offset="100%" stop-color="#9df3cd"/>
    </linearGradient>
  </defs>
  <rect x="0" y="0" width="512" height="512" rx="112" fill="url(#bg)"/>
  <circle cx="256" cy="212" r="150" fill="#0a2c26" opacity="0.35"/>
  <path d="M256 96c58 0 104 46 104 104 0 26-9 50-25 68l-79 118-79-118a104 104 0 0 1-25-68c0-58 46-104 104-104z"
        fill="url(#leaf)" opacity="0.16"/>
  <path d="M256 118c46 0 84 37 84 84 0 21-8 41-21 55l-63 94-63-94a83 83 0 0 1-21-55c0-47 38-84 84-84z"
        fill="none" stroke="#d8fff0" stroke-width="10" opacity="0.55"/>
  <path d="M256 168v128" stroke="#f2fffa" stroke-width="26" stroke-linecap="round"/>
  <path d="M196 250l60 62 60-62" fill="none" stroke="#f2fffa" stroke-width="26" stroke-linecap="round" stroke-linejoin="round"/>
  <rect x="150" y="360" width="212" height="20" rx="10" fill="#f2fffa" opacity="0.9"/>
  <rect x="150" y="404" width="212" height="20" rx="10" fill="#f2fffa" opacity="0.45"/>
</svg>`;

async function png(size, file) {
  await sharp(Buffer.from(svg(size))).resize(size, size).png().toFile(file);
  return fs.statSync(file).size;
}

const sizes = [
  [32, '32x32.png'],
  [128, '128x128.png'],
  [256, '128x128@2x.png'],
  [512, 'icon.png'],
];
for (const [s, name] of sizes) {
  const bytes = await png(s, path.join(outDir, name));
  console.log(`${name} ${s}px ${bytes}B`);
}

// ICO：单条目，256×256 PNG 载荷（Windows Vista+ 支持）
const png256 = await sharp(Buffer.from(svg(256))).resize(256, 256).png().toBuffer();
const header = Buffer.alloc(6);
header.writeUInt16LE(0, 0);
header.writeUInt16LE(1, 2);
header.writeUInt16LE(1, 4);
const entry = Buffer.alloc(16);
entry[0] = 0; // 256
entry[1] = 0; // 256
entry[2] = 0;
entry[3] = 0;
entry.writeUInt16LE(1, 4);
entry.writeUInt16LE(32, 6);
entry.writeUInt32LE(png256.length, 8);
entry.writeUInt32LE(22, 12);
fs.writeFileSync(path.join(outDir, 'icon.ico'), Buffer.concat([header, entry, png256]));
console.log('icon.ico', fs.statSync(path.join(outDir, 'icon.ico')).size + 'B');
