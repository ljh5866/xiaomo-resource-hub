import Link from "next/link";
import { Info, type LucideIcon } from "lucide-react";
import { site } from "@/content/site";
import { UserMenu } from "@/components/auth/user-menu";

/** 页头只剩 Logo + 关于 + 账号菜单：站点只做下载页，不再有站内搜索 */
const NAV_ICONS: Partial<Record<string, LucideIcon>> = {
  "/about": Info,
};

export function Logo({ size = "sm" }: { size?: "sm" | "lg" } = {}) {
  const box = size === "lg" ? "size-11 text-[19px]" : "size-8 text-[15px]";
  const title = size === "lg" ? "text-[20px]" : "text-[15px]";
  return (
    <Link href="/" className="flex items-center gap-2.5" aria-label={`${site.name} 首页`}>
      <span
        className={`grid place-items-center border border-accent bg-accent font-sans font-bold text-on-accent ${box}`}
        aria-hidden
      >
        {site.seal}
      </span>
      <span className="leading-none">
        <span className={`block font-sans font-semibold text-ink ${title}`}>{site.name}</span>
        <span className="mt-1 block font-mono text-[10px] tracking-[0.18em] text-dim">
          {site.latin}
        </span>
      </span>
    </Link>
  );
}

export function Header() {
  return (
    <header className="sticky top-0 z-30 border-b border-line bg-canvas/85 backdrop-blur-md">
      <div className="container-page flex h-16 items-center gap-4 lg:gap-8">
        <Logo />

        <nav aria-label="主导航" className="ml-auto flex items-center gap-1">
          {site.nav.map((item) => {
            const Icon = NAV_ICONS[item.href];
            return (
              <Link
                key={item.href}
                href={item.href}
                className="inline-flex min-h-11 items-center gap-1.5 px-3 text-sm text-muted transition-colors hover:text-accent"
              >
                {Icon && <Icon className="size-4" strokeWidth={1.5} aria-hidden />}
                <span className={Icon ? "hidden sm:inline" : ""}>{item.label}</span>
              </Link>
            );
          })}
          <UserMenu />
        </nav>
      </div>
    </header>
  );
}
