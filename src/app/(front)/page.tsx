import Link from "next/link";
import type { Metadata } from "next";
import {
  ArrowRight,
  Check,
  Download,
  GitBranch,
  HardDriveDownload,
  Layers,
  MonitorDown,
  ShieldCheck,
  Zap,
} from "lucide-react";
import { site } from "@/content/site";
import { buttonStyles } from "@/components/ui/button";
import { JsonLd } from "@/components/seo/json-ld";
import { websiteJsonLd } from "@/lib/seo";
import { getSiteStats, listResources } from "@/lib/queries";
import { formatCount } from "@/lib/utils";

export const revalidate = 60;

const app = site.app;

export const metadata: Metadata = {
  title: `${app.name} · 桌面客户端下载`,
  description:
    "碧翠丝资源桌面端：把整站资源装进一个窗口。解析、取链、1024 线程并发下载、断点续传，账号与收藏和网站互通。",
  alternates: { canonical: "/" },
};

const FEATURE_ICONS = [Layers, GitBranch, Zap, HardDriveDownload, ShieldCheck, Download];

export default async function HomePage() {
  const [stats, latest] = await Promise.all([getSiteStats(), listResources({ limit: 5 })]);

  return (
    <>
      <JsonLd data={websiteJsonLd()} />

      {/* ───────── HERO：下载 ───────── */}
      <section className="border-b border-line">
        <div className="container-page grid items-center gap-12 py-12 lg:grid-cols-[minmax(0,1fr)_minmax(0,520px)] lg:gap-16 lg:py-16">
          <div className="animate-index-in">
            <p className="font-mono text-[11px] tracking-[0.22em] text-dim">
              {app.latin} · v{app.version}
            </p>

            <h1 className="mt-5 text-[34px] font-bold leading-[1.08] tracking-tight text-ink sm:text-[44px] lg:text-[52px]">
              {app.titleLines.map((line, i) => (
                <span key={line} className={i > 0 ? "block" : "inline"}>
                  {line}
                </span>
              ))}
            </h1>

            <p className="mt-5 max-w-xl text-[15px] leading-relaxed text-muted">
              {app.lead}
              <span className="text-ink">{app.leadEmphasis}</span>
            </p>

            <div className="mt-8 flex flex-wrap items-center gap-3">
              <a href={app.downloadHref} className={buttonStyles("primary", "lg")}>
                <MonitorDown className="size-4" strokeWidth={1.8} aria-hidden />
                {app.downloadLabel}
              </a>
              <Link href={app.secondaryHref} className={buttonStyles("secondary", "lg")}>
                网页版资源库
                <ArrowRight className="size-4" strokeWidth={1.5} aria-hidden />
              </Link>
            </div>

            <p className="mt-3 font-mono text-[11px] tracking-wide text-dim">
              v{app.version} · {app.sizeLabel} · {app.platform}
            </p>

            <dl className="mt-9 grid max-w-lg grid-cols-3 gap-px border border-line bg-line">
              {app.metrics.map((m) => (
                <div key={m.label} className="bg-surface px-4 py-4">
                  <dt className="font-mono text-[10px] tracking-[0.14em] text-dim">{m.label}</dt>
                  <dd className="mt-1.5 flex items-baseline gap-1">
                    <span className="font-mono text-[22px] font-medium leading-none text-ink">
                      {m.value}
                    </span>
                    <span className="text-[11px] text-muted">{m.unit}</span>
                  </dd>
                </div>
              ))}
            </dl>
          </div>

          {/* 应用截图：模拟一个窗口，三层叠影 */}
          <div className="relative">
            <div className="absolute inset-0 translate-x-3 translate-y-3 border border-line bg-surface-2" aria-hidden />
            <div className="relative border border-line-strong bg-surface shadow-[0_1px_0_0_rgba(0,0,0,0.04)]">
              <div className="flex h-9 items-center gap-1.5 border-b border-line bg-surface-2 px-3">
                <span className="size-2 rounded-full bg-line-strong" />
                <span className="size-2 rounded-full bg-line-strong" />
                <span className="size-2 rounded-full bg-line-strong" />
                <span className="ml-3 font-mono text-[10px] tracking-wide text-dim">
                  {app.name} — 资源库
                </span>
              </div>
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src="/app/library.webp"
                alt="碧翠丝资源 桌面端资源库界面"
                width={1600}
                height={1047}
                className="block w-full"
                loading="eager"
              />
            </div>
          </div>
        </div>
      </section>

      {/* ───────── 功能 ───────── */}
      <section className="container-page py-14">
        <SectionHead
          title="装进桌面之后"
          note={stats.total > 0 ? `${stats.total.toLocaleString("zh-CN")} 条资源，软件里是同一份数据` : "同一份数据"}
        />
        <div className="grid grid-cols-1 gap-px border border-line bg-line sm:grid-cols-2 lg:grid-cols-3">
          {app.features.map((f, i) => {
            const Icon = FEATURE_ICONS[i] ?? Layers;
            return (
              <div key={f.title} className="bg-surface p-6">
                <Icon className="size-5 text-muted" strokeWidth={1.6} aria-hidden />
                <p className="mt-4 font-sans text-[15px] font-semibold text-ink">{f.title}</p>
                <p className="mt-1.5 text-[13px] leading-relaxed text-muted">{f.desc}</p>
              </div>
            );
          })}
        </div>
      </section>

      {/* ───────── 截图 ───────── */}
      <section className="border-y border-line bg-surface">
        <div className="container-page py-14">
          <SectionHead title="界面长这样" note="深色界面，键盘可达，滚动与分页都做了实测" />
          <div className="grid gap-6 lg:grid-cols-2">
            {[
              { src: "/app/parse.webp", alt: "解析结果列表", cap: "解析：粘一条分享链接，列出目录与直链" },
              { src: "/app/downloads.webp", alt: "下载中心", cap: "下载：分片并发、实时速度、可暂停续传" },
            ].map((s) => (
              <figure key={s.src} className="border border-line bg-surface-2 p-2">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src={s.src}
                  alt={s.alt}
                  width={1600}
                  height={1047}
                  className="block w-full"
                  loading="lazy"
                />
                <figcaption className="px-2 pb-1 pt-3 font-mono text-[11px] tracking-wide text-dim">
                  {s.cap}
                </figcaption>
              </figure>
            ))}
          </div>
        </div>
      </section>

      {/* ───────── 三步 ───────── */}
      <section className="container-page py-14">
        <SectionHead title="三步开始用" note="装完就能用，不需要额外配置" />
        <ol className="grid grid-cols-1 gap-px border border-line bg-line sm:grid-cols-3">
          {app.steps.map((s, i) => (
            <li key={s.title} className="bg-surface p-6">
              <span className="font-mono text-[11px] tracking-[0.18em] text-accent">
                0{i + 1}
              </span>
              <p className="mt-3 font-sans text-[15px] font-semibold text-ink">{s.title}</p>
              <p className="mt-1.5 text-[13px] leading-relaxed text-muted">{s.desc}</p>
            </li>
          ))}
        </ol>
      </section>

      {/* ───────── 系统要求 + 下载 ───────── */}
      <section className="border-y border-line bg-surface">
        <div className="container-page grid gap-12 py-14 lg:grid-cols-[minmax(0,1fr)_minmax(0,420px)]">
          <div>
            <SectionHead title="运行环境" note="不符合的机器装上也跑不顺，先看一眼" />
            <dl className="border-t border-line">
              {app.requires.map((r) => (
                <div
                  key={r.k}
                  className="flex flex-wrap items-baseline gap-x-4 gap-y-1 border-b border-line py-3.5"
                >
                  <dt className="w-16 shrink-0 font-mono text-[11px] tracking-wide text-dim">{r.k}</dt>
                  <dd className="text-[13.5px] text-ink">{r.v}</dd>
                </div>
              ))}
            </dl>
          </div>

          <div className="flex flex-col justify-center border border-line bg-surface-2 p-7">
            <Download className="size-6 text-accent" strokeWidth={1.6} aria-hidden />
            <p className="mt-4 font-sans text-[19px] font-semibold text-ink">
              下载 {app.name} v{app.version}
            </p>
            <p className="mt-2 text-[13px] leading-relaxed text-muted">{app.downloadNote}</p>
            <a href={app.downloadHref} className={`${buttonStyles("primary", "lg")} mt-5 w-full`}>
              <MonitorDown className="size-4" strokeWidth={1.8} aria-hidden />
              {app.downloadLabel}
            </a>
            <p className="mt-3 font-mono text-[11px] tracking-wide text-dim">
              {app.sizeLabel} · {app.platform}
            </p>
            <ul className="mt-5 space-y-2 border-t border-line pt-4">
              {["账号与网站互通，无需另注册", "安装后自动检查更新提示", "卸载即走，不留常驻服务"].map((t) => (
                <li key={t} className="flex items-start gap-2 text-[12.5px] text-muted">
                  <Check className="mt-0.5 size-3.5 shrink-0 text-ok" strokeWidth={2} aria-hidden />
                  {t}
                </li>
              ))}
            </ul>
          </div>
        </div>
      </section>

      {/* ───────── FAQ ───────── */}
      <section className="container-page py-14">
        <SectionHead title="常见问题" note="装之前想知道的那几件事" />
        <div className="border-t border-line">
          {app.faq.map((f) => (
            <details key={f.q} className="group border-b border-line py-4">
              <summary className="flex cursor-pointer list-none items-center justify-between gap-4 text-[14px] font-medium text-ink">
                {f.q}
                <span className="font-mono text-dim transition-transform group-open:rotate-45">+</span>
              </summary>
              <p className="mt-2.5 max-w-3xl text-[13px] leading-relaxed text-muted">{f.a}</p>
            </details>
          ))}
        </div>
      </section>

      {/* ───────── 站内最新（次要入口） ───────── */}
      {latest.length > 0 && (
        <section className="border-t border-line">
          <div className="container-page py-12">
            <SectionHead
              title="站内最新收录"
              note={`共 ${formatCount(stats.total)} 条，索引仍按原样更新`}
              href="/updates"
              hrefLabel="查看全部"
            />
            <ul className="border-t border-line">
              {latest.map((r) => (
                <li key={r.code} className="border-b border-line">
                  <Link
                    href={`/r/${r.slug}`}
                    className="flex items-baseline gap-3 py-3 transition-colors hover:text-accent"
                  >
                    <span className="font-mono text-[11px] text-dim">{r.code}</span>
                    <span className="min-w-0 flex-1 truncate text-[13.5px] text-ink">{r.title}</span>
                    <ArrowRight className="size-3.5 shrink-0 text-dim" strokeWidth={1.5} aria-hidden />
                  </Link>
                </li>
              ))}
            </ul>
          </div>
        </section>
      )}
    </>
  );
}

function SectionHead({
  title,
  note,
  href,
  hrefLabel = "查看全部",
}: {
  title: string;
  note?: string;
  href?: string;
  hrefLabel?: string;
}) {
  return (
    <div className="mb-6 flex items-end justify-between gap-4">
      <div>
        <h2 className="font-sans text-[24px] font-semibold text-ink">{title}</h2>
        {note && <p className="mt-1 font-mono text-[11px] tracking-wide text-dim">{note}</p>}
      </div>
      {href && (
        <Link
          href={href}
          className="inline-flex min-h-11 items-center gap-1 text-[13px] text-muted transition-colors hover:text-accent"
        >
          {hrefLabel}
          <ArrowRight className="size-3.5" strokeWidth={1.5} aria-hidden />
        </Link>
      )}
    </div>
  );
}
