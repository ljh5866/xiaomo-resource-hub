// 一次性脚本：Profile 页改为「下载区 / 收藏 / 账号」，下载只保留查看/目录/删除
const fs = require('node:fs');
const p = 'src/pages/Profile.tsx';
let s = fs.readFileSync(p, 'utf8');

// props：onGoFavorites → onOpenDetail
s = s.split('onGoFavorites: () => void;').join('onOpenDetail: (slug: string) => void;');
s = s.split('  onGoFavorites,').join('  onOpenDetail,');

// 页签文案
s = s.split('<Download size={14} /> 下载').join('<Download size={14} /> 下载区');
s = s.split('<div style={{ fontWeight: 600 }}>我的下载</div>').join('<div style={{ fontWeight: 600 }}>下载区</div>');

// 收藏行点击进详情
s = s.split('onClick={onGoFavorites}').join('onClick={() => favs[0] && onOpenDetail(favs[0].slug)}');

fs.writeFileSync(p, s);
console.log('onOpenDetail:', s.includes('onOpenDetail'), '| 下载区:', s.includes('下载区'));
