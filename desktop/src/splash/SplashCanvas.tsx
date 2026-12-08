import { useEffect, useRef } from 'react';
import { PALETTE, TARGETS } from './outline';

type P = {
  tx: number;
  ty: number;
  x: number;
  y: number;
  vx: number;
  vy: number;
  delay: number;
  role: string;
  color: string;
  r: number;
  seed: number;
};

/**
 * 开屏动画：
 *   0.0–1.7s  粒子从四周汇聚、吸附到轮廓
 *   1.7–3.6s  呼吸起伏 + 眨眼 + 微笑
 *   3.6–5.0s  文字浮现
 *   5.0–5.8s  整体淡出 → onDone
 */
export default function SplashCanvas({ onDone, text = '碧翠丝资源' }: { onDone?: () => void; text?: string }) {
  const ref = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    const cv = ref.current;
    if (!cv) return;
    const ctx = cv.getContext('2d');
    if (!ctx) return;

    let raf = 0;
    let t0 = performance.now();
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    let W = 0;
    let H = 0;

    const resize = () => {
      W = cv.clientWidth;
      H = cv.clientHeight;
      cv.width = Math.floor(W * dpr);
      cv.height = Math.floor(H * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };
    resize();
    window.addEventListener('resize', resize);

    // 目标区域：以画布中心为基准的正方形，留出文字空间
    const box = () => {
      const s = Math.min(W * 0.62, H * 0.78);
      return { s, ox: (W - s) / 2, oy: H * 0.06 };
    };

    const parts: P[] = TARGETS.map((t, i) => {
      const side = i % 4;
      const jitter = () => (Math.random() - 0.5) * 0.06;
      const sx = side === 0 ? -0.1 : side === 1 ? 1.1 : Math.random();
      const sy = side === 2 ? -0.1 : side === 3 ? 1.1 : Math.random();
      return {
        tx: t.x + jitter() * 0.4,
        ty: t.y + jitter() * 0.4,
        x: sx,
        y: sy,
        vx: 0,
        vy: 0,
        delay: 0.15 + Math.random() * 0.55,
        role: t.role,
        color: t.color,
        r: 1.6 + Math.random() * 1.9,
        seed: Math.random() * 1000,
      };
    });

    const ease = (x: number) => 1 - Math.pow(1 - Math.min(1, Math.max(0, x)), 3);

    const draw = (now: number) => {
      const t = (now - t0) / 1000;
      ctx.clearRect(0, 0, W, H);
      ctx.fillStyle = PALETTE.bg;
      ctx.fillRect(0, 0, W, H);

      const { s, ox, oy } = box();
      // 呼吸：整体 1.5% 起伏
      const breath = 1 + Math.sin(t * 2.1) * 0.015;
      // 眨眼：每 2.6s 一次，持续 0.16s
      const blinkPhase = (t - 1.9) % 2.6;
      const blink = t > 1.9 && blinkPhase > 0 && blinkPhase < 0.16 ? 0.12 : 1;
      // 微笑：1.9s 后嘴角张开
      const smile = t > 1.9 ? Math.min(1, (t - 1.9) / 0.6) : 0;

      for (const p of parts) {
        const k = ease((t - p.delay) / 1.15);
        // 目标点（带呼吸缩放 + 眼睛/嘴巴形变）
        let tx = p.tx;
        let ty = p.ty;
        if (p.role === 'eye') {
          ty = 0.385 + (p.ty - 0.385) * blink;
        }
        if (p.role === 'mouth') {
          const open = 1 + smile * 1.6;
          ty = 0.462 + (p.ty - 0.462) * open;
          tx = 0.5 + (p.tx - 0.5) * (1 + smile * 0.5);
        }
        // 呼吸以人物中心 (0.5,0.5) 为基准
        const cx = 0.5;
        const cy = 0.52;
        tx = cx + (tx - cx) * breath;
        ty = cy + (ty - cy) * breath;

        const gx = ox + tx * s;
        const gy = oy + ty * s;

        if (k < 1) {
          // 汇聚阶段：曲线飞行 + 轻微抖动
          const wobble = Math.sin(t * 6 + p.seed) * (1 - k) * 14;
          p.x += (gx - p.x * W) * 0.06 + (wobble / W) * 0.4;
          p.y += (gy - p.y * H) * 0.06 + (wobble / H) * 0.4;
          const px = p.x * W;
          const py = p.y * H;
          ctx.globalAlpha = 0.25 + k * 0.75;
          ctx.fillStyle = PALETTE[p.color as 'pink' | 'cream' | 'rose'];
          ctx.beginPath();
          ctx.arc(px, py, p.r * (0.7 + k * 0.5), 0, Math.PI * 2);
          ctx.fill();
        } else {
          // 吸附后：轻微呼吸抖动 + 光晕
          const jx = Math.sin(t * 3 + p.seed) * 0.6;
          const jy = Math.cos(t * 2.4 + p.seed) * 0.6;
          ctx.globalAlpha = 0.9;
          ctx.fillStyle = PALETTE[p.color as 'pink' | 'cream' | 'rose'];
          ctx.shadowColor = PALETTE.glow;
          ctx.shadowBlur = 6;
          ctx.beginPath();
          ctx.arc(gx + jx, gy + jy, p.r, 0, Math.PI * 2);
          ctx.fill();
          ctx.shadowBlur = 0;
        }
      }

      // 文字：3.6s 淡入，5.0s 后随整体淡出
      const textIn = Math.min(1, Math.max(0, (t - 3.6) / 0.8));
      const fadeOut = t > 5.0 ? Math.min(1, (t - 5.0) / 0.8) : 0;
      if (textIn > 0) {
        ctx.globalAlpha = textIn * (1 - fadeOut);
        ctx.fillStyle = PALETTE.cream;
        ctx.textAlign = 'center';
        ctx.font = `600 ${Math.round(s * 0.075)}px "Segoe UI", "Microsoft YaHei", sans-serif`;
        ctx.fillText(text, W / 2, oy + s * 0.99);
        ctx.globalAlpha = textIn * 0.55 * (1 - fadeOut);
        ctx.font = `400 ${Math.round(s * 0.032)}px "Segoe UI", "Microsoft YaHei", sans-serif`;
        ctx.fillText('MANGA · NOVEL · RESOURCE', W / 2, oy + s * 1.06);
      }

      // 整体淡出
      if (fadeOut > 0) {
        ctx.globalAlpha = 1;
        ctx.fillStyle = `rgba(14,17,22,${fadeOut})`;
        ctx.fillRect(0, 0, W, H);
      }

      if (t > 5.85) {
        onDone?.();
        return;
      }
      raf = requestAnimationFrame(draw);
    };

    raf = requestAnimationFrame(draw);
    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener('resize', resize);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return <canvas ref={ref} style={{ width: '100%', height: '100%', display: 'block' }} />;
}
