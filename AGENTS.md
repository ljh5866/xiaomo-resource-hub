# 小莫资源网 · 长期记忆（AGENTS.md）

> DSH 每个新会话会自动加载本文件。这里只放**长期有效的事实与约定**；逐轮流水与临时状态见
> [`docs/27-会话记忆与当前状态.md`](docs/27-会话记忆与当前状态.md)。
> 最近一轮复盘：2026-11-28，来源会话 `session-f5abf09d`（129 轮 / 91 条用户消息，3 次上下文压缩）；
> 上一轮 `session-0785f68a`（178 轮）的完整复盘见 `docs/27`。

## 1. 项目是什么

**小莫资源网**（XiaoMo Resource Hub）— 资源下载索引站，Next.js 全栈单体，自建服务器部署。
仓库 `github.com/ljh5866/xiaomo-resource-hub`（**public**，所以仓库内不写任何密钥）。
四个分类：软件工具 `software`、热门游戏 `games`、游戏 MODS `mods`、GitHub 开源项目 `opensource`。

> **2026-11-29 起前台已改成"桌面端下载页"**：`ttals.com` 只剩 `/`、`/about`、登录与 API，
> `/c/*`、`/r/*`、`/parse/*`、`/search`、`/me*`、`/favorites`、`/submit` 等页面全部删除；
> 内容只从桌面端「资源库」（`/api/desktop/resources`）看。后台 `admin.ttals.com` 不变。

**同一个仓库里还有一个产品**：`desktop/` = **碧翠丝资源**（Windows 桌面端网盘解析/下载器）。
**账号与收藏与网站互通**（网站新增 `/api/desktop/*`，Bearer token，复用 `users`/`favorites` 表），
其余自理：不读网站数据库、不调其它网站 API。改桌面端不影响网站部署，改网站要重新部署才会让新接口上线。
详见 `desktop/README.md`。

## 2. 线上环境

| 项 | 值 |
|---|---|
| 前台 | `https://ttals.com` |
| 后台 | `https://admin.ttals.com`（子域名，Caddy 自动 HTTPS） |
| 服务器 | 阿里云香港轻量 2C2G，Ubuntu 24.04，公网 `43.103.48.5`，登录用户 `admin` |
| 应用目录 | `/var/www/xiaomo`，systemd 服务 `xiaomo`（`www-data`，仅监听 127.0.0.1:3100） |
| 健康检查 | `GET /api/health` → `{ok,app,time,db:{published},smtp,uptimeSec,memoryMB}` |
| 密钥 | 全部在服务器 `/var/www/xiaomo/.env`（SMTP 授权码、GitHub OAuth secret、AUTH_SECRET） |

**我没有 SSH 权限**：所有服务器命令由用户在自己的终端执行，我只给出可复制的命令块与预期输出。
用户机器是 Windows 11 + PowerShell 5.1。

## 3. 技术栈与硬约束（别动这些）

- Next.js **16.4.4** App Router + React 19 + TS 5.9.3 + Tailwind **v4**（`@theme inline` 令牌）；图标 `lucide-react`，禁 emoji。
- 运行时数据库 = **`node:sqlite` 的 `DatabaseSync`**，不是 better-sqlite3（后者在 Node 24 上直接崩）。
  better-sqlite3 / drizzle-kit 只用于迁移与脚本。
- 迁移 = `src/db/sql/NNN_*.sql` + `scripts/migrate.mjs`（按 `;` 切分前先剥注释）。
  **禁止 `drizzle-kit push`**：它会 DROP 掉 FTS5 影子表。
- 搜索 = SQLite FTS5 + 纯 JS 中文 2-gram 分词，bm25 权重 8:1，无结果回退 LIKE。
- 鉴权 = NextAuth v5 beta.32 Credentials；密码 `scrypt$N$salt$hash`，兼容 Supabase 迁入的 bcrypt
  （`$2a/$2b/$2y`），登录成功自动升级为 scrypt；`users.token_version` 做会话吊销；`users.status` = active/pending/banned。
- 邮箱验证码 = 6 位，`sha256(code+AUTH_SECRET)` 落库，10 分钟过期，60s 冷却，单次消费；用途 `register`/`login`。
- 登录凭证双通道：密码 or 邮箱验证码（同一个 Credentials provider，参数 `{email,password,code}`）。
- 路由分组：`src/app/(front)/*` 带前台 Header/Footer；`src/app/admin/*` 是整屏控制台；根 layout 只有 html/body/AuthProvider。
- 后台子域路由由 `src/lib/admin/route-map.ts` 的纯函数 `decideAdminRoute()` 决定（有单测）；
  `src/middleware.ts` 只是薄封装，matcher **排除 `api/`**（否则会覆盖登出的清 cookie）。
- `revalidatePath` 只能在 Server Action / Route Handler 里调；静态页在构建时就把 DB 状态烤进去了。
  首页 ISR = 60s，分类页 `force-dynamic`。
- 分享/封面图用 **sharp + 手写 SVG**，不用 `next/og`（Satori 需要打包 CJK 字体）。
- 图片存 `data/uploads/{covers,avatars}/`，通过 `/files/[...path]` 提供（根目录就是 `data/uploads`，**不要再拼一层 `uploads`**）。

## 4. 部署纪律（用户最在意的一条）

- **不要擅自"部署"**：我改代码 + 本地自检 → 给出一条命令 → 用户执行 → 用户回报结果。
- 用户明确说过「以后减少部署次数，要各方面自检完美，我确认后才端到部署」。
- 部署命令固定一条：

```bash
cd /var/www/xiaomo && sudo bash deploy/deploy.sh 2>&1 | tee /tmp/deploy.log | tail -25
```

- `deploy/deploy.sh` 自己做 7 件事：停服务 → `git pull` → 依赖（锁文件未变则跳过）→ 迁移 → build
  （OOM 时降 1024MB 重试）→ 重启 → 安装 `xiaomo-stars.timer`（每日 03:20 同步 star 基线 + Trending 周榜）。
  失败会自动把服务拉起来，日志在 `/tmp/deploy.log`。
- 运维账号权限：`deploy/fix-permissions.sh` 把 `admin` 加进 `www-data` 组，之后可以直接读写 `data/`
  （否则 `node scripts/xxx.mjs` 会 Permission denied，只能用 `sudo`）。
- Windows 侧：必须用 `pnpm.cmd` / `npm.cmd`（`.ps1` 被策略拦），`npx` 不可用，用
  `node node_modules\tsx\dist\cli.mjs <file>`。

## 5. 数据与内容现状（2026-11-28 实测）

- 线上 `GET /api/health` → `published:1025`；本地库 1043 已发布 / 1 草稿（**差 18 条未部署**）。
- 本地分类分布：games 450 · mods 313 · **software 200** · opensource 80。
- 账号：线上 34 个（33 个从 Supabase 迁入 + 1 个管理员 `adminljh@ttals.com`）；本地库只有 8 条测试账号。
- 分类筛选：`/c/mods?game=minecraft`、`/c/games?genre=galgame|horror|competitive|survival|story|management|misc`、
  `/c/opensource?gh=android-app|ios-app|desktop-app|tool-lib`（端标签**互斥**，合计等于总数）、
  `/c/opensource?hot=1`（独立视图，直接展示 GitHub 官方周榜，不叠加站内筛选）、
  `/c/software?soft=<slug>`（9 个软件分类标签）。
- `software` 那 200 条来自 **3DM 软件站**（`fetch-3dmsoft.mjs` → `import-3dmsoft.mjs`），主链接是
  `provider='direct'`（标签「直接下载」，走 `/api/soft/download` 服务端代拉，绕开 3DM 的 Referer ACL 403）。
- 内容流水线（全部在 `scripts/`，都幂等）：
  `import-touchgal.mjs`（浏览器翻页）→ `sync-touchgal-pan.mjs`（网盘链接）→ `fetch-touchgal-detail.mjs`（详情页游戏信息，本地浏览器）→
  `export-touchgal.mjs`（打 zip）→ `import-rows-json.mjs`（服务器端纯 Node 导入，浏览器无关）→ `import-touchgal-meta.mjs`（详情补丁导入）；
  `import-bbsmc.mjs`（Modrinth 中文站 API）；`mcmod-list.mjs` + `import-mcmod.mjs`（MC百科）；
  `import-github.mjs` + `sync-github-stars.mjs` + `sync-github-trending.mjs`；`translate-resources.mjs`（介绍中文化）；
  `check-pan-links.mjs` + `import-pan-check.mjs`（网盘链接存活巡检，匿名接口，不转存）；
  `set-game.mjs`、`set-github-end.mjs`、`check-dup.mjs`、`randomize-names.mjs`、`fix-tag-scope.mjs`。
- **`resources.meta_json`** 存来源站结构化信息（原名/会社/发售/平台/语言/形态/别名/VNDB/Bangumi/官网），
  由 `src/lib/resource-meta.ts` 的 `parseResourceMeta` + `metaRows` 归一渲染；抓取端只写 JSON，展示端缺字段自动跳过。
- 详情页下载区**不展示 `provider='self'` 的「本站直链」**（有其它链接时隐藏，只有一条时才兜底，避免 GitHub 项目变空）。
- 数据契约：对外编号 `XM-YYYY-NNNN` 与内部 id 分离；`url_hash` 唯一；链接状态 ok/invalid/unknown/checking，
  `fail_count ≥ 3` 判 invalid；≥3 条未处理举报自动降权；IP 只存哈希。
- **一个资源只能有一条 `is_primary=1` 的链接**（列表查询用单行子查询取主链接，导入新链接前要把旧 primary 清零）。

## 5.1 站内网盘解析（前端入口已下线，别照着老文档找页面）

- **页面已随 11-29 的前台改造删除**（`/parse/{linkId}` 不存在了）；`/api/pan/*` 与 `extension/` 仍在，
  桌面端解析走自己的 `electron/quark.cjs`，两者互不影响。
- 只放行 **夸克**（`providerReady()`）；百度/UC/迅雷只有 URL 解析和「开发中」占位。
- 登录态：`user_pan_credentials` 存 AES-256-GCM（HKDF 自 `AUTH_SECRET`）加密的 cookie；
  唯一可行的获取方式是 **`extension/` 里的 MV3 扩展**一键读取 httpOnly 的 `__pus`（`POST /api/pan/bind`）。
- 下载必须经服务器中转（`/api/pan/download`），因为夸克直链签名绑定请求头，直出浏览器必 412。
- 11-27 那版 Tauri 桌面端已整体移除（`ab11da1`）；11-28 晚按新需求重做为**独立产品「碧翠丝资源」**
  （Electron，`desktop/`），账号/收藏与网站互通。

## 5.2 桌面端与网站的接口（`/api/desktop/*`）

- 令牌：`src/lib/desktop/token.ts`（HMAC-SHA256 自 `AUTH_SECRET`，30 天，payload `{uid,tv,exp}`）；
  每次请求回表比对 `users.token_version` → 改密码/后台 revoke 立刻失效。
- 注册校验抽到 `src/lib/auth/register-core.ts`，网页 server action（`register.ts`）与桌面 API 共用。
- 路由：`login` / `code` / `login-code` / `register` / `me` / `password`（改密返回新 token）/
  `logout` / `favorites`（GET 列表、POST 切换）/
  **`resources`（GET 资源库列表，支持 `category`/`q`/`offset`/`limit`）** /
  **`resource`（GET 详情 + 网盘链接，`?slug=`，公开可读）**。
- 首页已改成**桌面端下载页**（`src/app/(front)/page.tsx` + `site.app` 文案块），
  下载入口 `GET /api/app/download` 会流式返回服务器 `data/downloads/` 里最新的 `.exe|.zip`。
  **安装包不进 git、不放 public**：用 `pnpm dist` 出 NSIS（`desktop/release/beatrice-resource-Setup-x.y.z.exe`），
  `scp` 传到服务器 `data/downloads/` 即可（`deploy.sh` 会 `mkdir -p data/downloads`）。
  页面文案里的版本号/包大小要跟实际包一致，否则用户下到旧包。
- **不返回任何 CORS 头**：只有非浏览器客户端带 Bearer 能用，网页 JS 拿不到（CSRF 面为 0）。
- 桌面端默认站点 `https://ttals.com`，可在「设置 → 站点地址」改；本地联调用 `BEATRICE_SITE=http://127.0.0.1:3100`。

## 5.3 桌面端书库（轻小说：在线书源 + 书目索引，本地书架已删）

- **只有一个模式：在线书源**。本地书架（随包整本书 + 导入作品号）在 2026-12-05 删除，
  `desktop/books/` 不再随包，`extraResources` 改成 `catalog/`。
- **书目索引**：`desktop/catalog/catalog.json`（构建期 `scripts/build-catalog.mjs` 从 sitemap 逐本抓书页，
  只存 `id/title/author/tags/category/status/updated/cover/intro`，约 0.8 KB/本）。
  客户端 `source.catalog()` 合并三路：内置索引 + `cache/linovelib/book-*.json`（打开过的书）+ `catalog-extra.json`（客户端补的）。
  **标签筛选 / 搜索 / 排序全在渲染层对索引做，0 请求**；封面懒加载。
- **「补书目」按钮**：`bs:grow(30)` 继续抓 30 本书页（约 50 秒）写进 `catalog-extra.json`，重开即生效。
- **正文**：`bs:meta`（书页+目录 2 请求并行，缓存 24 小时）→ `bs:chapter`（1 请求/章，永久缓存）+ 预取后两章；
  进度键 `ln:<id>`。插图页（标题以「插图」开头或正文过短）阅读器自动跳过，最多 3 章。
- **搜索**：本地索引即时；不够用时点「源站搜索」，`/S6/` 要 4 位图形验证码（主进程带 cookie 取图，用户输一次，
  30 分钟免验证）。
- 缓存目录 `%APPDATA%/碧翠丝资源/cache/linovelib/`：`home.json`(10 分钟) / `book-<id>.json`(24 小时) / `ch/<id>/<cid>.txt`(永久) / `catalog-extra.json`。
- 验收：`BEATRICE_SHOT_BOOKS=<dir> electron .` 跑 `electron/shot-books.cjs`，出 `01-catalog / 02-tag / 03-detail / 04-reader` + `summary.json`。
- **国产小说分区（wodushu.com，2026-12-05）**：同构第二源。`catalog/cn.json`（`scripts/build-cn-catalog.mjs` 抓 8 类 × 连载/完结 列表页，
  1015 页 / 19 分钟得 **29994 本**）+ `electron/wodushu.cjs`（列表/详情/目录分页/正文/缓存）+ `cn:*` IPC +
  `src/pages/CnBooks.tsx`。阅读器 `source:'wodushu'`：目录分页自动续页、进度键 `cn:<id>`。
  **deqixss 正文 21–30 s 且 JS 注入反爬，只作离线备份候选**。
- **书库收藏（0.3.0）**：本地收藏，两个源共用一套。存在 `store.json` 的 `favs`（key = `ln:<id>` / `cn:<id>`，
  存 `source/id/title/author/cover/cat/at`），IPC 是 **`bookFav:list` / `bookFav:toggle`**——
  **不要用 `fav:*`**：那两个通道是站点资源收藏（`site.favorites/toggleFavorite`），占用会互相覆盖（已踩）。
  界面：卡片右上角星标（hover 显现）、详情页「收藏/已收藏」、第三个页签「收藏 N」列表（继续阅读 / 取消收藏），
  以及**「我的 → 收藏」里的两个子分页**（0.3.2）：`资源收藏 N`（和网站同步）/ `书库收藏 N`（本地），
  一次只显示一页，右上「刷新」同时重读两边；页签角标 = 两者数量之和。
- 已知边界：只取文字（插图跳过）、无书签/全文搜索、源站 403/限流时在线不可用。

## 5.4 桌面端漫画（拷贝漫画原生 + MangaDex，0.6.0）

- **已删**：腾讯动漫内嵌（`ComicWeb.tsx` 删除）、webview 方案；「去源站」外链也早删了 —— 全程留在软件内。
- **主源：拷贝漫画 copy4000（原生适配器）** —— `electron/copy4000.cjs`
  - 列表/搜索走 `api.copy4000.com/api/v3`（头 `platform/region/version`），实测 **共 56792 部**；
    详情/章节 API 游客态为空时退 HTML `/comic/{path_word}`；阅读页 `/comic/{path}/chapter/{id}` 取 `<img>`。
  - **网络三档**：本地代理 > **本站服务器中转** > 直连。
    中转路由 `src/app/api/comic/proxy/route.ts`（网站侧）：需要桌面 Bearer token，主机白名单
    `*.copy4000.com / *.mangafunb.fun / *.acimg.cn`，20 s 超时，透传 content-type。
    桌面端 `comicFetch()`：有代理走 `session.setProxy`；否则若开了中转且已登录，请求 `${siteBase}/api/comic/proxy?u=`；
    **中转响应必须带 `x-relay-from` 头才认**（否则视为该站未部署该接口，自动回落直连）。
    图片走直连（图床 CDN 国内可达），**中转只承担被地区限制的站点 HTML/接口**，省服务器带宽。
  - 「网络」面板里可勾「经服务器中转（无需本地代理）」，落 `store.comicRelay`（默认 true）。
  - 「账号」按钮可填源站 Token（`store.copyToken` → `Authorization: Token`），用于拿章节。
  - 章节按「第 N 話」数字升序；封面直连优先、失败退 `bimg://`（带 Referer）。
- **副源：MangaDex（API）** —— `electron/mangadex.cjs`；UA 必须非浏览器（否则 302 bot challenge），
  封面走 `bimg://` 代理；`availableTranslatedLanguage[]=zh` 实测 774 部，阅读器 34 页。
- **IPC**：`manga:list|search|detail|chapters|pages`（MangaDex）、`c4:list|search|detail|chapters|pages|proxy|token`（拷贝）。
- **实测（0.6.0 打包版）**：copy4000 列表 40 卡 / 56792 部 / 无报错；MangaDex 40 卡 / 10 章。
  **本机 IP 不在香港/外网，copy4000 的详情/章节/图片没有端到端验证** —— 需要在用户网络 + 代理下复测。

## 5.5 发版流程（每次上架都照这个走）

**铁律（2026-12-08 用户明确要求）**：**不要自作主张升版本号、不要主动 `pnpm dist` 出包**。
平时只改代码 + 自检（`tsc --noEmit`、`vite build`）；**用户说「上包 / 发版」时才** bump 版本、`pnpm dist`、给后台字段。
否则会出现「一天好几个版本」，用户明确反对。

**约定**：每发一个版本，**桌面端安装包 + admin 后台「版本」记录必须同步上架**；
后台那些字段由**用户本人填**，我负责给出准确数值（版本号、体积、更新说明、最低版本）。

1. 改代码 → `cd desktop && pnpm.cmd exec tsc --noEmit && pnpm.cmd exec vite build`
2. 改版本号（`desktop/package.json` 的 `version`，语义化；首个公开版 = `1.0.0`）
3. 打包：`pnpm.cmd dist`（产物 `desktop/release/beatrice-resource-Setup-<ver>.exe`）
4. **生成后台要填的内容**：`cd desktop && node scripts/release-info.mjs`（有更新说明文件就加 `--notes notes.txt`）
5. 用户上传安装包：
   `scp "D:\小莫资源站\desktop\release\beatrice-resource-Setup-<ver>.exe" admin@43.103.48.5:/var/www/xiaomo/data/downloads/`
6. 用户在 `admin.ttals.com` →「版本」→ 填版本号 / 更新说明 / 体积文案 / **GitHub 地址留空** → 保存 → **「设为最新」**；
   「更新策略」里的最低支持版本按需（要强制更新就填当前版本）
7. 用户部署网站（版本号兜底值在 `src/content/site.ts`）：
   `cd /var/www/xiaomo && sudo bash deploy/deploy.sh 2>&1 | tee /tmp/deploy.log | tail -25`
8. 验证：`curl -s https://ttals.com/api/app/version`（`latest` 为新版本）+
   `curl -sI https://ttals.com/api/app/download`（`content-length` = 本地 exe 字节数）

**两个数据源**：后台「版本」写库（`source:"db"`，客户端读这里）> `src/content/site.ts` 默认值（无记录时兜底）。
**未经用户审核不得改 `site.ts` 的 version / sizeLabel / releaseNotes**：那是「已发布」的兜底值，
新版本一律等用户在后台保存并「设为最新」后才算上架（用户 2026-12-08 明确要求过这道审核）。
**GitHub 下载通道已下线**：`githubUrl`/`mirrorUrl` 均为空，首页不渲染 GitHub 按钮，客户端 `update.cjs` 只认 `urls.server`。

## 5.6 频道模块（社区 + 单公共群聊，2026-12-08）

- 需求文档：会话里给的 `频道模块需求文档.md`；实现记录见 `docs/36-频道模块.md`。
- **只做桌面端**（网站仍是下载页，只提供 API）。左侧一级入口「频道」。
  `Channel.tsx` 的 `COMMUNITY_ENABLED` 当前为 `false`：**只显示群聊**（QQ 群风格，右侧成员面板、日期分隔、左右气泡），
  社区代码保留、界面隐藏；改回 `true` 即恢复双 Tab。
- **实时用 SSE，不引入 WebSocket 进程**：`GET /api/channel/stream`，`Last-Event-ID` 当游标补拉，
  15s 心跳，客户端指数退避重连（`desktop/electron/channel.cjs`）。服务端 1s 轮询 SQLite 推新消息。
- 表：`channel_posts` / `channel_post_likes` / `channel_comments` / `channel_messages` / `channel_members` /
  `channel_group`（迁移 `017_channel.sql`）+ `users.is_official`。
  **`channel_messages.id` 自增即顺序号**；点赞靠 `(post_id,user_id)` 主键去重；删除一律软删。
- 鉴权 `src/lib/channel/viewer.ts` 的 `resolveViewer()`：**先 Bearer（桌面端）再 NextAuth 会话**，
  未登录可读列表、写操作 401。以后所有「双端共用」的 API 都照这个模式。
- 敏感词在 `src/lib/channel/sensitive.ts`，词库外置 `data/sensitive.txt`（一行一个，60s 缓存），
  命中阻断并回显命中词，不落库用户内容。
- 容量口径按 **300–500 在线 / 20 msg·s⁻¹** 设计（原文档「1 万在线」在 2C2G + SQLite 上不现实）。
- **表情包 / 图片消息（2026-12-08 加）**：`POST /api/channel/upload`（multipart，PNG/JPG/GIF/WebP ≤ 2 MB，
  MIME 白名单 + 文件头魔数双校验），存 `data/uploads/channel/<yyyyMM>/`，`/files` 直接可读；
  消息用 `type='image'` + `payload={url,w,h}`（url 只收 `/files/channel/...` 或 https）。
  桌面端：「表情」按钮选图 + **Ctrl+V 粘贴剪贴板图片**，气泡缩略 ≤240px，点击全屏预览。
- 尚未做：后台审核 UI（删帖/置顶/禁言接口已有）、举报入口、视频/文件消息（仅预留 `type/payload`）。

## 6. 关键文件

`src/content/site.ts`（全部文案/导航/SEO）· `src/app/globals.css`（唯一设计令牌源，前台亮色 + `.admin-scope` 后台灰阶）
· `src/lib/queries.ts`（列表/详情 SQL）· `src/lib/seo.ts` + `src/components/seo/json-ld.tsx`
· `src/db/schema.ts` + `src/db/sql/*` · `deploy/`（deploy.sh、Caddyfile、systemd unit/timer、fix-permissions）
· `src/lib/pan/*`（网盘解析：quark.ts 四条接口 / fast-download.ts 分片并发 / credentials.ts 加密存储 / prepared.ts 取链票据）
· `src/components/parse/parse-panel.tsx` · `extension/`（MV3 扩展，一键绑定网盘 cookie）
· `scripts/verify-all.mjs`（typecheck → 单测 → build → 临时 3101 端口 e2e → smoke → perf → 视口 → 后台审计）
· `scripts/audit-prod.mjs`（线上 36 项体检）· `docs/00`…`docs/32`（设计与实现记录）
· `desktop/`（碧翠丝资源桌面端：`electron/main.cjs` 生命周期与 IPC · `electron/site.cjs` 站点账号/收藏客户端 ·
  `electron/quark.cjs` 夸克接口 · `electron/dl.cjs` 分片下载引擎 · `electron/selftest.cjs` 无人值守自检 ·
  `src/ErrorBoundary.tsx` 全局错误边界 · `src/` React 界面）
· `src/lib/desktop/{token,auth}.ts` + `src/app/api/desktop/*`（桌面端 Bearer 令牌与账号/收藏接口）

## 7. 已经踩过的坑（别再踩）

1. `better-sqlite3` 在 Node 24 崩 → 换 `node:sqlite`。
2. `drizzle-kit push` 删 FTS5 影子表 → 只用显式 SQL 迁移。
3. 登出"没反应" → middleware 在 `/api/*` 重写 cookie；`__Secure-` 前缀必须带 `Secure` 才删得掉。
4. 头像不显示 → URL 多拼一层 `uploads`；顶部还读 JWT 旧快照，要读库。
5. 部署后样式错乱/CSS 500 → 构建时服务还在跑，`.next` 混了；deploy 会先停服务再删 `server/static`。
6. 服务器缺 `unzip` → 用 `python3 -c "import zipfile;..."`；`scp` 必须在 Windows 本机跑（服务器上会把 `D:` 当主机名）。
7. 分类页与首页计数不一致 → ISR 缓存；后台顶栏有「刷新缓存」按钮，或等 60s。
8. 资源卡片翻倍 → 一个资源多条 `is_primary=1`，列表 JOIN 乘行；查询层 + 数据层都要治。
9. `pnpm.cmd` / 非 ASCII 路径 / `node -e @"..."@` 会破坏中文和反引号 → 用 write/edit 工具或
   `@'...'@ | Out-File -Encoding UTF8 x.mjs` 写脚本再跑。
   **改中文文件绝不能用 PowerShell 的 `ReadAllText/WriteAllText`、`-replace | Set-Content`**（会写坏 UTF-8，
   实测三次；最后一次把 `desktop/electron/main.cjs` 整份中文写废，只能重写文件）。只能用 `edit` / `write` 工具。
   **同一个坑的第二种表现**：`Set-Content` 给 `package.json` 加了 UTF-8 BOM，Vite 读 PostCSS 配置时
   `JSON.parse` 直接报 `Unexpected token '\uFEFF'`，`vite build` 失败 → 只能改用 `node -e "fs.writeFileSync(...,s.slice(1))"` 去掉 BOM。
10. **夸克直链只能服务端中转**：CDN 签名绑定 `content-disposition` / `x-oss-traffic-limit` 等请求头，
    原样丢给浏览器/IDM 必 `412` 或 `SignatureDoesNotMatch`。
11. 夸克错误码：`31001 require login [guest]` = 没带登录态；`23018 download file size limit` = 游客/非会员
    单文件限制（≈50MB），要 `file/download` + 分享凭证 + 账号态 cookie 才过；`50051 st invalid` = stoken 过期，
    必须用真提取码重新换票（不能拿空码兜底）。
12. Windows `Compress-Archive` 会把条目名写成**反斜杠**，Linux 解压出一个名字里带 `\` 的文件 → 传服务器用
    `tar -czf`；`Caddyfile` 必须**纯 ASCII**（中文注释会让 Caddy 报 `unrecognized directive`）。
13. 读 DSH 会话日志：`session.v4.jsonl.zstd` 是**多帧拼接**，`zstdDecompressSync` 只解第一帧（只得到头 189 字节）；
    要按 magic `0xFD2FB528` + 帧头/块头自己扫帧，再逐帧解压拼起来。
14. **Electron `net.request` 给 `http://` 目标加 `Referer` 会被 Chromium 直接拦成
    `net::ERR_BLOCKED_BY_CLIENT`**（https 目标不受影响）→ 桌面端只在 https 直链上带 Referer。
15. 桌面端装依赖必须 `pnpm install --ignore-workspace`：仓库根的 `pnpm-workspace.yaml` 会把安装带到
    网站仓库，**改写 `pnpm-lock.yaml`**（实测发生过，已 `git checkout` 还原）。
16. 桌面端打包不要签名：`electron-builder` 会去 GitHub 下 `winCodeSign`（本机代理配错会失败），
    `win.signAndEditExecutable=false` + `forceCodeSigning=false` 才能出 `win-unpacked`。
17. **夸克登录态探测必须先「预热」**：只打 `pan.quark.cn/account/info` 会返回
    `{success:true,data:{},code:"OK"}`（HTTP 200 但没昵称），看起来像「扫码成功却检测不到」。
    正确顺序：先 `GET https://pan.quark.cn/`（让夸克补发 `__puus` 等业务 cookie），再查 account/info。
    `account/info` 还要用**网页 UA**（`Chrome/131`），用网盘客户端 UA 会返回 `data:{}`。
18. **夸克 webview 登录后的 cookie 是 host-only（domain=pan.quark.cn）**，Chromium 不会把它们发给
    `drive-pc.quark.cn`，也不会发给 CDN 直链域名 → 接口 `31001`、下载 `412`。
    实测 `net.request` **允许手动设 `Cookie` 头**，所以正确做法是：`session.cookies.get()` 读出全部
    `*.quark.cn` cookie 拼成 Cookie 头，**API 调用和下载请求都显式带上**（`quark.cookieHeader()`）。
    `normalizeCookieDomain()`（复制到 `.quark.cn`）只是辅助手段，不要依赖它。
    另外：夸克直链会过期，重试必须重新取链（`Downloader.resolveUrl` + `task.source`）。
19. 桌面端登录窗口用 `<webview partition="persist:quark">` 才能和主进程 `net.request` 共用 cookie；
    宿主窗口必须 `webPreferences.webviewTag: true`，且 webview 由 `document.createElement('webview')` 建
    （JSX 里没有这个标签，TS 会报错）。
20. **下载不要用 `net.request`**：它复用 Chromium 的连接池（同 host 6 条 HTTP/1.1），512 分片也只有
    ~4.3 MB/s。`dl.cjs` 已改成 Node 原生 `http/https`（keepAlive + `maxSockets: Infinity` +
    `dns.setDefaultResultOrder('ipv4first')`），显式 Cookie 头照带。
21. 桌面端下载的实测曲线（同一账号、67 MB 文件）：**32 线程≈1 MB/s、512≈5、1024≈8.8、2048 掉到几百 KB**
    → 夸克按「每条请求」限速，并发越多越快，但 2048 会触发反压，所以界面封顶 1024、默认 512。
    续传用 1 MB 分片 + `<文件名>.part.json` 位图 + 工作队列；**重试/续传必须复用 `task.file`**，
    否则 `uniquePath` 换个名字，侧车对不上就又从头下（踩过）。
22. **`preload` 少一个方法 = 整个界面白屏**（0.3.3 修）：资源库切分类调用 `window.beatrice.res.tags(...)`，
    而 `electron/preload.cjs` 的 `res` 只有 `list`/`detail`（主进程其实有 `res:tags` 却没转发），
    `useEffect` 里同步抛 `TypeError: res.tags is not a function` → React 卸载整棵树 → 纯白窗口。
    修法：补 `res.tags`，并在调用处判 `typeof api.tags === 'function'`；
    同时加了全局 **`src/ErrorBoundary.tsx`**（App 与阅读器都包住），任何渲染/副作用异常都显示错误文本 + 「重新加载」，不再白屏。
    以后加 IPC 必须 preload / types / main 三处对齐，`tsc` 抓不到 preload 侧漏项。

## 8. 还没收口的债

- **P0 安全**：`tmp-supabase-users.csv` 仍被 git 跟踪，`raw.githubusercontent.com/.../main/tmp-supabase-users.csv`
  实测 **200 / 9,570 B**（34 个邮箱 + bcrypt 哈希）。要 `git rm --cached` + `git filter-repo --invert-paths` +
  force push + `UPDATE users SET token_version = token_version + 1`，并通知用户改密。详见 `docs/28` §2。
- 软 404：`/r/<不存在>`、`/c/<不存在>` 仍返回 200（`generateMetadata` 里返回 metadata 而不是 `notFound()`）。
- `view_count` 全库 0（详情页从不累加）；4923 条链接 `status` 全是 `unknown`（巡检从未落库）。
- 百度 / UC / 迅雷 网盘解析未实现。
- `DESIGN.md` 仍是初版深色方案（历史稿）；`.gitignore` 里的中文注释被 PowerShell 写成乱码。
- **已下线（勿恢复）**：2026-11-29 桌面端曾做过「内置代理」——自带 Shadowsocks 客户端
  （`electron/ss.cjs` + `tunnel.cjs` + `proxy.cjs`）+ `deploy/ss-server.sh` 在香港服务器上开出口。
  用户被阿里云合规检测告警，要求全部删除。已执行：三个模块删除、主进程 `net:*` IPC 与 `applyProxy` 移除、
  设置页「网络设置」子页删除、下载引擎代理穿线回退、仓库脚本 `git rm`、`store.json` 启动时清除
  `ssUrl/tunnelOn/proxyOn`；服务器侧 `systemctl disable ss-hk` + 删 unit/配置 + `apt purge shadowsocks-libev`，
  实测 8388/9000 从外网 TIMEOUT。**不要再在云服务器上跑翻墙协议，也别把节点链接写进仓库（仓库是 public）。**

## 9. 协作偏好

- 全程**简体中文**；代码标识符/命令/日志保持原文。
- 每轮结尾给**自检表**（检查项 / 结果），不要只报"已完成"。
- 长任务先给结论再给证据；涉及线上时用真实 curl 结果，不猜。
- 不要把密钥、密码、授权码贴进对话或写进仓库文件；需要时让用户自己改 `.env`。
