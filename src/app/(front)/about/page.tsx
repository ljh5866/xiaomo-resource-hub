import type { Metadata } from "next";
import Link from "next/link";
import { site } from "@/content/site";
import { buttonStyles } from "@/components/ui/button";
import { MonitorDown } from "lucide-react";

export const metadata: Metadata = {
  title: "关于",
  description: "本站只提供桌面客户端「碧翠丝资源」的下载；资源浏览与解析都在客户端内完成。",
};

export default function AboutPage() {
  return (
    <div className="container-page py-12">
      <div className="mx-auto max-w-[68ch]">
        <h1 className="font-sans text-[34px] font-bold text-ink">关于本站</h1>

        <section className="mt-8 space-y-4 text-[15px] leading-[1.9] text-ink/90">
          <p>
            这个站点现在只做一件事：<strong className="text-ink">分发桌面客户端「{site.app.name}」</strong>。
          </p>
          <p>
            资源浏览、搜索、网盘解析与下载都在客户端里完成 —— 网页不再提供资源列表与详情页，
            以免重复维护两套界面，也省掉服务器上那部分开销。
          </p>
        </section>

        <section id="source" className="mt-12 border-t border-line pt-8">
          <h2 className="font-sans text-[22px] font-semibold text-ink">资源来源</h2>
          <ul className="mt-4 space-y-3 text-[14px] leading-relaxed text-muted">
            <li>· 客户端只做索引与下载代理，不托管大文件、不破解、不二次打包。</li>
            <li>· 每条记录保留来源页面与记录日期，形成可追溯台账。</li>
            <li>· 权利人提出异议时，凭台账定位并下架。</li>
          </ul>
        </section>

        <section id="report" className="mt-12 border-t border-line pt-8">
          <h2 className="font-sans text-[22px] font-semibold text-ink">联系与举报</h2>
          <p className="mt-4 text-[14px] leading-relaxed text-muted">
            发现失效链接、侵权内容或客户端问题，请带上资源编号（形如 XM-2026-0417）与说明，
            通过站点邮箱反馈；我们按编号定位处理。
          </p>
        </section>

        <section className="mt-12 border-t border-line pt-8">
          <h2 className="font-sans text-[22px] font-semibold text-ink">下载客户端</h2>
          <p className="mt-4 text-[14px] leading-relaxed text-muted">
            {site.app.platform} · v{site.app.version} · {site.app.sizeLabel}
          </p>
          <Link href="/" className={`${buttonStyles("primary", "md")} mt-4`}>
            <MonitorDown className="size-4" strokeWidth={1.8} aria-hidden />
            回到下载页
          </Link>
        </section>
      </div>
    </div>
  );
}
