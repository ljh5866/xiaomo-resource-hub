const fs = require('node:fs');
const path = require('node:path');
const { BrowserWindow } = require('electron');

module.exports = async function readerShots({ win, outDir, wait, js }) {
  // 书库：等真实书源抓取完成
  await js(`document.querySelectorAll('.rail-item')[2].click(), true`);
  await wait(16000);
  const count = await js(`document.querySelectorAll('.book-card').length`);
  console.log('[books] cards=', count);
  let img = await win.webContents.capturePage();
  fs.writeFileSync(path.join(outDir, '02i-books.png'), img.toPNG());

  if (!count) return;

  await js(`(function(){document.querySelector('.book-card').click(); return true})()`);
  await wait(2500);
  const rw = BrowserWindow.getAllWindows().find((w) => w !== win && !w.isDestroyed());
  if (!rw) { console.log('[reader] 没打开'); return; }
  const rjs = (code) => rw.webContents.executeJavaScript(code, true);
  const cap = async (name) => { const i = await rw.webContents.capturePage(); fs.writeFileSync(path.join(outDir, name), i.toPNG()); console.log('[shot]', name); };

  await wait(22000);            // 等详情 + 目录
  await cap('02j-reader-info.png');

  await rjs(`(function(){var b=document.querySelector('.rd-info-foot .btn'); if(b) b.click(); return true})()`);
  await wait(12000);            // 等首章正文
  await cap('02k-reader.png');

  rw.destroy();
  await wait(500);
  await js(`document.querySelectorAll('.rail-item')[0].click(), true`);
  await wait(600);
};
