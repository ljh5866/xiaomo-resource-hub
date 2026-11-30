import { ButtonLink } from "@/components/ui/button";
import { site } from "@/content/site";

export default function NotFound() {
  return (
    <div className="container-page grid place-items-center py-24">
      <div className="max-w-md text-center">
        <p className="font-mono text-[11px] tracking-[0.22em] text-dim">404 · NOT FOUND</p>
        <h1 className="mt-4 font-sans text-[32px] font-bold text-ink">这里没有页面</h1>
        <p className="mt-3 text-[14px] leading-relaxed text-muted">
          本站现在只提供桌面客户端下载，资源和详情都在软件里 —— 网页端的列表、详情、搜索已经下线。
        </p>
        <div className="mt-7 flex flex-wrap justify-center gap-3">
          <ButtonLink href="/" variant="primary">
            回下载页
          </ButtonLink>
          <ButtonLink href="/about" variant="secondary">
            关于本站
          </ButtonLink>
        </div>
        <p className="mt-6 text-[12px] text-dim">
          需要资源？下载 {site.app.name}，在软件里搜索或用编号（如 XM-2026-0417）查找。
        </p>
      </div>
    </div>
  );
}
