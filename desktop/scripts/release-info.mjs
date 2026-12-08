#!/usr/bin/env node
/**
 * 发版信息生成器：打完包后运行，直接打印「admin 后台 → 版本」要填的字段。
 *
 *   node scripts/release-info.mjs                 # 读最近一次 exe
 *   node scripts/release-info.mjs --notes a.txt   # 用文件里的更新说明（一行一条）
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(__dirname, '..');

const pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));
const version = pkg.version;
const rel = path.join(root, 'release');
const exe = path.join(rel, `beatrice-resource-Setup-${version}.exe`);

let bytes = 0;
if (fs.existsSync(exe)) bytes = fs.statSync(exe).size;
else {
  const any = fs
    .readdirSync(rel)
    .filter((f) => f.endsWith('.exe'))
    .map((f) => ({ f, t: fs.statSync(path.join(rel, f)).mtimeMs }))
    .sort((a, b) => b.t - a.t)[0];
  if (any) bytes = fs.statSync(path.join(rel, any.f)).size;
}

const mb = bytes / 1024 / 1024;
const notesArg = process.argv.indexOf('--notes');
let notes;
if (notesArg > -1 && process.argv[notesArg + 1]) {
  notes = fs
    .readFileSync(process.argv[notesArg + 1], 'utf8')
    .split('\n')
    .map((s) => s.trim())
    .filter(Boolean);
} else {
  notes = ['（把这次更新写在这里，一行一条）'];
}

const line = '─'.repeat(56);
console.log(line);
console.log('admin 后台 → 版本  要填的内容');
console.log(line);
console.log('版本号        :', version);
console.log('体积文案      : 约 %s MB', mb.toFixed(0));
console.log('GitHub 地址   : （留空，已下线）');
console.log('最低支持版本  :', version);
console.log('实际字节数    :', bytes.toLocaleString('en-US'), `(${mb.toFixed(1)} MB)`);
console.log(line);
console.log('更新说明（一行一条）：');
for (const n of notes) console.log('  ' + n);
console.log(line);
console.log('保存后：右侧那条记录点「设为最新」。');
