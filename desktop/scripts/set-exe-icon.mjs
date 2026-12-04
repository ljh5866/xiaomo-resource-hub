// 打包后把图标写进 exe（绕开 electron-builder 的 winCodeSign 依赖）
import fs from 'node:fs';
import path from 'node:path';
import * as ResEdit from 'resedit';

const exePath = process.argv[2] || 'release/win-unpacked/BeatriceResource.exe';
const icoPath = process.argv[3] || 'build/icon.ico';

if (!fs.existsSync(exePath)) {
  console.error(`[icon] 找不到 exe: ${exePath}`);
  process.exit(1);
}

const exe = ResEdit.NtExecutable.from(fs.readFileSync(exePath), { ignoreCert: true });
const res = ResEdit.NtExecutableResource.from(exe);
const iconFile = ResEdit.Data.IconFile.from(fs.readFileSync(icoPath));

// 找出已有的图标组 ID，直接替换；没有就新增
const groups = ResEdit.Resource.IconGroupEntry.fromEntries(res.entries);
const ids = groups.map((g) => g.id);
const targets = ids.length ? ids : [1];
for (const id of targets) {
  ResEdit.Resource.IconGroupEntry.replaceIconsForResource(
    res.entries,
    id,
    1033,
    iconFile.icons.map((i) => i.data),
  );
}

res.outputResource(exe);
fs.writeFileSync(exePath, Buffer.from(exe.generate()));
console.log(`[icon] 已写入 ${path.basename(exePath)}（图标组 ${targets.join(',')}，共 ${iconFile.icons.length} 张）`);
