/**
 * 开屏动画轮廓点（可单独微调）
 * ------------------------------------------------------------
 * 坐标系：归一化 0~1（x 向右、y 向下），渲染时乘以画布尺寸。
 * 每个分组是一串点；粒子上线时会吸附到这些点上。
 * 想改形状：只改这里的数字，动画代码不用动。
 */

export type Pt = { x: number; y: number };

function ellipse(cx: number, cy: number, rx: number, ry: number, n: number, from = 0, to = Math.PI * 2): Pt[] {
  const out: Pt[] = [];
  for (let i = 0; i < n; i += 1) {
    const a = from + ((to - from) * i) / n;
    out.push({ x: cx + Math.cos(a) * rx, y: cy + Math.sin(a) * ry });
  }
  return out;
}

/** 双马尾：沿一条外扩的螺旋取样 */
function twintail(side: -1 | 1, n: number): Pt[] {
  const out: Pt[] = [];
  for (let i = 0; i < n; i += 1) {
    const t = i / (n - 1);
    const r = 0.085 + t * 0.055 + Math.sin(t * Math.PI) * 0.02;
    const a = t * Math.PI * 2.1 * side;
    out.push({
      x: 0.5 + side * (0.235 + t * 0.075) + Math.cos(a) * r * 0.7,
      y: 0.30 + t * 0.30 + Math.sin(a) * r,
    });
  }
  return out;
}

/** 连衣裙外轮廓（梯形 + 裙摆波浪） */
function dress(n: number): Pt[] {
  const out: Pt[] = [];
  for (let i = 0; i < n; i += 1) {
    const t = i / (n - 1);
    const x = 0.335 + t * 0.33;
    const wave = Math.sin(t * Math.PI * 6) * 0.012;
    out.push({ x, y: 0.63 + Math.abs(t - 0.5) * -0.02 + 0.16 + wave });
  }
  for (let i = n - 1; i >= 0; i -= 1) {
    const t = i / (n - 1);
    const x = 0.335 + t * 0.33;
    out.push({ x, y: 0.63 - Math.sin(t * Math.PI) * 0.02 });
  }
  return out;
}

/** 蝴蝶结（两侧各一个，四点菱形） */
function bow(cx: number, cy: number): Pt[] {
  return [
    { x: cx - 0.055, y: cy },
    { x: cx - 0.02, y: cy - 0.035 },
    { x: cx + 0.02, y: cy - 0.035 },
    { x: cx + 0.055, y: cy },
    { x: cx + 0.02, y: cy + 0.035 },
    { x: cx - 0.02, y: cy + 0.035 },
  ];
}

export type Group = {
  /** 分组名，便于调试 */
  name: string;
  /** 粒子动画里的角色：head / hair / eye / mouth / body / deco */
  role: 'head' | 'hair' | 'eye' | 'mouth' | 'body' | 'deco';
  color: 'pink' | 'cream' | 'rose';
  points: Pt[];
};

export const OUTLINE: Group[] = [
  {
    name: '头发外轮廓',
    role: 'hair',
    color: 'cream',
    points: ellipse(0.5, 0.295, 0.205, 0.215, 120),
  },
  {
    name: '左马尾',
    role: 'hair',
    color: 'pink',
    points: twintail(-1, 90),
  },
  {
    name: '右马尾',
    role: 'hair',
    color: 'pink',
    points: twintail(1, 90),
  },
  {
    name: '脸颊',
    role: 'head',
    color: 'cream',
    points: ellipse(0.5, 0.40, 0.115, 0.115, 70, Math.PI * 0.15, Math.PI * 0.85),
  },
  {
    name: '左眼',
    role: 'eye',
    color: 'rose',
    points: ellipse(0.452, 0.385, 0.037, 0.045, 44),
  },
  {
    name: '右眼',
    role: 'eye',
    color: 'rose',
    points: ellipse(0.548, 0.385, 0.037, 0.045, 44),
  },
  {
    name: '嘴巴',
    role: 'mouth',
    color: 'rose',
    points: ellipse(0.5, 0.462, 0.026, 0.02, 26, 0, Math.PI),
  },
  {
    name: '连衣裙',
    role: 'body',
    color: 'pink',
    points: dress(56),
  },
  {
    name: '左蝴蝶结',
    role: 'deco',
    color: 'rose',
    points: bow(0.365, 0.335),
  },
  {
    name: '右蝴蝶结',
    role: 'deco',
    color: 'rose',
    points: bow(0.635, 0.335),
  },
  {
    name: '肩线',
    role: 'body',
    color: 'cream',
    points: ellipse(0.5, 0.585, 0.155, 0.035, 40, Math.PI * 0.05, Math.PI * 0.95),
  },
];

export const PALETTE = {
  pink: '#ffb6d5',
  cream: '#ffe9b8',
  rose: '#ff8fb8',
  glow: 'rgba(255,182,213,0.55)',
  bg: '#0e1116',
};

/** 展平成粒子目标（带角色与颜色） */
export const TARGETS = OUTLINE.flatMap((g) =>
  g.points.map((p) => ({ x: p.x, y: p.y, role: g.role, color: g.color })),
);
