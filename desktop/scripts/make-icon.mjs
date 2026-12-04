// 从角色图生成应用图标：
//  1) 原图已经是"抠过的"，但腿间有一块没抠干净的白底、脚下还有一片灰色投影
//  2) 只做两处受限洪水填充（腿间白块 / 底部灰影），其余像素一律不动（避免吃掉裙子上的白色）
import fs from 'node:fs';
import path from 'node:path';
import sharp from 'sharp';

const src = process.argv[2] || 'build/src/icon-src.bin';
const outDir = 'build';
const W = 1024;

const { data, info } = await sharp(src).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
const { width, height, channels } = info;
const buf = Buffer.from(data);
const at = (x, y) => (y * width + x) * channels;

function flood(seeds, { bounds, test, clear = true }) {
  const seen = new Uint8Array(width * height);
  const stack = seeds.slice();
  let n = 0;
  while (stack.length) {
    const [x, y] = stack.pop();
    if (x < bounds.x0 || x > bounds.x1 || y < bounds.y0 || y > bounds.y1) continue;
    const id = y * width + x;
    if (seen[id]) continue;
    const p = at(x, y);
    if (!test(p)) continue;
    seen[id] = 1;
    if (clear) buf[p + 3] = 0;
    n += 1;
    stack.push([x + 1, y], [x - 1, y], [x, y + 1], [x, y - 1]);
  }
  return n;
}

const nearWhite = (p) => {
  const r = buf[p];
  const g = buf[p + 1];
  const b = buf[p + 2];
  const min = Math.min(r, g, b);
  const max = Math.max(r, g, b);
  return min >= 246 && max - min <= 8;
};
const neutralGray = (p) => {
  const r = buf[p];
  const g = buf[p + 1];
  const b = buf[p + 2];
  const min = Math.min(r, g, b);
  const max = Math.max(r, g, b);
  const lum = 0.299 * r + 0.587 * g + 0.114 * b;
  return max - min <= 16 && lum >= 170 && lum <= 232;
};

// 1) 腿间白块：种子取该区域中心，限制在腿间范围内的近白像素
const gapSeeds = [];
for (let x = 700; x <= 830; x += 8) for (let y = 1180; y <= 1380; y += 8) gapSeeds.push([x, y]);
const gapCleared = flood(gapSeeds, {
  bounds: { x0: 640, x1: 900, y0: 1130, y1: 1430 },
  test: nearWhite,
});

// 2) 脚下灰影：投影是「包围在透明背景里的中性灰」，从贴着透明区的灰像素出发
const shadowSeeds = [];
const yBand = Math.round(height * 0.84);
for (let y = yBand; y < height - 1; y += 1) {
  for (let x = 1; x < width - 1; x += 1) {
    const p = at(x, y);
    if (buf[p + 3] === 0) continue;
    if (!neutralGray(p)) continue;
    const touchTransparent = [
      [x - 1, y],
      [x + 1, y],
      [x, y - 1],
      [x, y + 1],
    ].some(([nx, ny]) => buf[at(nx, ny) + 3] === 0);
    if (touchTransparent) shadowSeeds.push([x, y]);
  }
}
const shadowCleared = flood(shadowSeeds, {
  bounds: { x0: 0, x1: width - 1, y0: yBand, y1: height - 1 },
  test: neutralGray,
});

console.log(`[bg] 腿间白块 ${gapCleared} px · 底部投影 ${shadowCleared} px`);

// 边缘羽化：紧贴透明区域、又偏亮的像素按亮度给半透明，去掉白边
for (let y = 1; y < height - 1; y += 1) {
  for (let x = 1; x < width - 1; x += 1) {
    const p = at(x, y);
    if (buf[p + 3] === 0) continue;
    const lum = 0.299 * buf[p] + 0.587 * buf[p + 1] + 0.114 * buf[p + 2];
    if (lum < 236) continue;
    const nb = [
      [x - 1, y],
      [x + 1, y],
      [x, y - 1],
      [x, y + 1],
    ].some(([nx, ny]) => buf[at(nx, ny) + 3] === 0);
    if (!nb) continue;
    buf[p + 3] = Math.round(255 * Math.max(0, Math.min(1, (242 - lum) / 14)));
  }
}

const png = await sharp(buf, { raw: { width, height, channels } }).png().toBuffer();
const trimmed = await sharp(png).trim({ threshold: 1 }).toBuffer({ resolveWithObject: true });
const tw = trimmed.info.width;
const th = trimmed.info.height;
const side = Math.max(tw, th);
const pad = Math.round(side * 0.05);
const canvas = side + pad * 2;

const composed = await sharp({
  create: { width: canvas, height: canvas, channels: 4, background: { r: 0, g: 0, b: 0, alpha: 0 } },
})
  .composite([
    { input: trimmed.data, left: Math.round((canvas - tw) / 2), top: Math.round((canvas - th) / 2) },
  ])
  .png()
  .toBuffer();

const big = await sharp(composed)
  .resize(W, W, { fit: 'contain', background: { r: 0, g: 0, b: 0, alpha: 0 } })
  .png()
  .toBuffer();

fs.writeFileSync(path.join(outDir, 'icon.png'), big);
fs.writeFileSync(path.join(outDir, 'icon-1024.png'), big);

// 多尺寸 ICO：大尺寸用整张（人物+书法字），小尺寸用「头部特写」，否则 16/32px 会糊成一团
const fullSizes = [256, 128, 64];
const headSizes = [48, 32, 16];
const headCrop = await sharp(big)
  .extract({ left: 250, top: 40, width: 540, height: 540 })
  .png()
  .toBuffer();

const entries = [];
for (const size of fullSizes) {
  entries.push({ size, png: await sharp(big).resize(size, size).png().toBuffer() });
}
for (const size of headSizes) {
  entries.push({ size, png: await sharp(headCrop).resize(size, size).png().toBuffer() });
}
entries.sort((a, b) => b.size - a.size);

function buildIco(list) {
  const header = Buffer.alloc(6);
  header.writeUInt16LE(0, 0);
  header.writeUInt16LE(1, 2);
  header.writeUInt16LE(list.length, 4);
  let offset = 6 + 16 * list.length;
  const dir = Buffer.alloc(16 * list.length);
  list.forEach((item, i) => {
    const p = i * 16;
    dir.writeUInt8(item.size >= 256 ? 0 : item.size, p);
    dir.writeUInt8(item.size >= 256 ? 0 : item.size, p + 1);
    dir.writeUInt8(0, p + 2);
    dir.writeUInt8(0, p + 3);
    dir.writeUInt16LE(1, p + 4);
    dir.writeUInt16LE(32, p + 6);
    dir.writeUInt32LE(item.png.length, p + 8);
    dir.writeUInt32LE(offset, p + 12);
    offset += item.png.length;
  });
  return Buffer.concat([header, dir, ...list.map((x) => x.png)]);
}

fs.writeFileSync(path.join(outDir, 'icon.ico'), buildIco(entries));
console.log(`[icon] build/icon.png (1024) · build/icon.ico (${entries.map((e) => e.size).join('/')})`);

await sharp(big).flatten({ background: '#0d141b' }).png().toFile(path.join(outDir, 'icon-preview-dark.png'));
console.log('[icon] build/icon.png (1024) · build/icon.ico (256) · 预览 build/icon-preview-dark.png');
