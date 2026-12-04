// 重新生成品牌头像：从 icon-1024（已透明）裁头肩，再把「与边缘连通的白色」清掉。
// 只清边缘连通的白 —— 裙摆、袜子、高光这些被人物包住的白必须保留。
import sharp from 'sharp';

const SRC = 'build/icon.png';
const OUT = 'src/assets/brand.png';
const CROP = { left: 250, top: 40, width: 540, height: 540 };

(async () => {
  const { data, info } = await sharp(SRC)
    .ensureAlpha()
    .extract(CROP)
    .raw()
    .toBuffer({ resolveWithObject: true });

  const { width: W, height: H } = info;
  const px = (x, y) => (y * W + x) * 4;
  const isWhite = (x, y) => {
    const i = px(x, y);
    if (data[i + 3] === 0) return true; // 已透明也当作可穿过
    return data[i] >= 238 && data[i + 1] >= 238 && data[i + 2] >= 238;
  };

  // BFS：从四边出发，只清「和边框连通」的白
  const seen = new Uint8Array(W * H);
  const queue = [];
  const push = (x, y) => {
    if (x < 0 || y < 0 || x >= W || y >= H) return;
    const k = y * W + x;
    if (seen[k]) return;
    if (!isWhite(x, y)) return;
    seen[k] = 1;
    queue.push([x, y]);
  };
  for (let x = 0; x < W; x += 1) {
    push(x, 0);
    push(x, H - 1);
  }
  for (let y = 0; y < H; y += 1) {
    push(0, y);
    push(W - 1, y);
  }
  let cleared = 0;
  while (queue.length) {
    const [x, y] = queue.pop();
    const i = px(x, y);
    if (data[i + 3] !== 0) cleared += 1;
    data[i] = 0;
    data[i + 1] = 0;
    data[i + 2] = 0;
    data[i + 3] = 0;
    push(x + 1, y);
    push(x - 1, y);
    push(x, y + 1);
    push(x, y - 1);
  }

  await sharp(data, { raw: { width: W, height: H, channels: 4 } })
    .resize(256, 256, { fit: 'cover' })
    .png({ compressionLevel: 9 })
    .toFile(OUT);

  const meta = await sharp(OUT).metadata();
  const corners = [];
  const again = await sharp(OUT).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  const at = (x, y) => {
    const i = (y * again.info.width + x) * 4;
    return [again.data[i], again.data[i + 1], again.data[i + 2], again.data[i + 3]];
  };
  for (const [x, y] of [
    [2, 2],
    [meta.width - 3, 2],
    [2, meta.height - 3],
    [meta.width - 3, meta.height - 3],
    [meta.width >> 1, meta.height - 4],
  ]) {
    corners.push(at(x, y));
  }
  console.log(`[brand] ${meta.width}x${meta.height} cleared=${cleared}px corners=${JSON.stringify(corners)}`);
})();
