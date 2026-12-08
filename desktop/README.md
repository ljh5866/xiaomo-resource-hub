# 碧翠丝资源 · 桌面端

> Windows 桌面程序：粘贴网盘分享链接 → 浏览目录 → 登录网盘后本机直连取链 → 分片并发下载。
> **账号与收藏与网站（`ttals.com`）互通**：同一个邮箱、同一套密码、同一份收藏；
> 网站本身只多了一组 `/api/desktop/*` 接口，页面与现有登录方式零改动。

| 项 | 值 |
|---|---|
| 名字 | 碧翠丝资源 |
| 形态 | Windows 桌面（Electron 33 + React 19 + TypeScript + Vite） |
| 体积 | 目录约 300 MB（Electron 运行时占大头）；业务代码 ~265 KB |
| 账号 | **网站账号**（`users` 表同一条记录），Bearer token，30 天有效 |
| 本机数据 | `%APPDATA%\碧翠丝资源\store.json`：登录令牌、设置、网盘登录态、任务记录 |
| 目前支持 | 夸克网盘（解析 + 免转存取链 + 下载） |
| 目录 | `D:\小莫资源站\desktop` |

## 1. 为什么是 Electron，不是 Tauri

上一版用 Tauri 2 做过，卡在一个绕不过去的点上：

- 夸克取直链需要 httpOnly 的 `__pus` cookie（浏览器里 `document.cookie` 读不到）。
- Tauri/WebView2 的 cookie 只存在加密的 WebView2 profile 里（v20 加密），**读不出来**。
- 就算把直链拿到手，CDN 还要求带同一个 cookie，否则 `412`。

Electron 的解法是**根本不读 cookie**：`net.request({ session })` 直接用登录窗口那条 session 发请求，
cookie 由 Chromium 网络栈自动附加。于是取直链、下载都成了普通 HTTP 请求。

代价是体积（300 MB vs 3 MB）。下载器不能下载就没有意义，这笔换得值。

## 2. 账号与数据互通（本版新增）

```
桌面端 ──Bearer token──▶ https://ttals.com/api/desktop/*
                              │
                              └─ 复用 users / favorites 两张表（与网页同一份数据）
```

| 能力 | 说明 |
|---|---|
| 登录 | 邮箱 + 密码，或邮箱验证码（6 位，与网站同一套 `email_codes`） |
| 注册 | 邮箱验证码 + 密码（规则同网站：≥8 位、含字母与数字），注册后网页端可直接登录 |
| 资料 | 昵称、角色、头像、注册时间都来自网站 |
| 收藏 | 双向同步：网页收藏的桌面能看，桌面取消的网页也没了 |
| 改密码 | 改的是网站密码；会 bump `token_version`，桌面拿到新令牌继续用，其它设备被踢下线 |
| 令牌 | HMAC-SHA256（`AUTH_SECRET`）+ `users.token_version` 校验；改密码/后台 revoke 立刻失效 |

接口清单（都在网站侧，`src/app/api/desktop/`）：

| 方法 | 路径 | 作用 |
|---|---|---|
| POST | `/api/desktop/login` | 密码登录 → `{ token, user }` |
| POST | `/api/desktop/code` | 发送验证码（`purpose=register\|login`） |
| POST | `/api/desktop/login-code` | 验证码登录 → `{ token, user }` |
| POST | `/api/desktop/register` | 验证码注册 → `{ token, user }` |
| GET | `/api/desktop/me` | 当前账号 |
| POST | `/api/desktop/password` | 改密码 → 新 token |
| POST | `/api/desktop/logout` | 客户端丢弃 token（服务端无状态） |
| GET/POST | `/api/desktop/favorites` | 收藏列表 / 切换收藏 |

> 安全边界：只有非浏览器客户端会带 `Authorization: Bearer`；不返回任何 CORS 头，
> 所以网页 JS 拿不到这些接口（CSRF 面为零）。速率限制沿用网站那套进程内滑动窗口。

## 3. 功能

左侧只有三个入口：**下载中心 / 收藏 / 设置**（+ 底部「我的」）。原来的解析、网盘、下载三块
全部收进「下载中心」这个**母分页**，用顶部的分段控件切换三个**子分页**：

```
下载中心
├─ 解析      粘贴分享链接 → 目录树 → 多选 → 下载（浏览目录不需要登录）
├─ 网盘      7 个平台卡片（目前只开夸克）；登录开独立窗口，见下方说明
└─ 下载      Range 分片并发（默认 32 / 最高 512）、重试、限速、暂停继续、重名加序号
```

**登录窗口**（`login.html`，独立 BrowserWindow）与云析同款布局：
顶部「← 夸克 登录」+ 状态条（未登录 / 已检测到登录态：昵称 + `保存登录`）+ 内嵌
`<webview partition="persist:quark">`（与主进程 `net.request` 共用 cookie）+ 底部
「自动读取本窗口登录态 / 手动粘贴 Cookie」+ 可展开的**诊断信息**（每一步探测的 HTTP / 错误码）。

探测顺序（这是修掉「扫码成功却检测不到」的关键）：

```
0. normalizeCookieDomain()                       把 host-only 的 cookie 复制到 .quark.cn
1. GET https://pan.quark.cn/                     预热：让夸克补发 __puus 等业务 cookie
2. GET https://pan.quark.cn/account/info         取昵称（网页 UA；客户端 UA 会返回 data:{}）
3. GET drive-pc.quark.cn/1/clouddrive/member     兜底：31001 = 未登录，其它 = cookie 有效
```

第 0 步是核心：webview 登录后夸克把 `__pus`/`__puus`/`b-user-id` 写成 **host-only（domain=pan.quark.cn）**，
Chromium 的 cookie jar 不会把它们发给 `drive-pc.quark.cn`，于是业务接口一律 `31001 require login [guest]`
——表现就是「页面明明登录了，检测/取链全失败」。复制到 `.quark.cn` 后子域即可共享（幂等，不会重复）。

轮询只用第 3 步（轻量），判定已登录后再跑完整探测拿昵称，避免每 2.5 秒拉一次首页。

- **下载**：Range 分片并发（默认 32，最高 512）、失败重试、限速、暂停/继续/取消、重名加序号、
  下载时阻止休眠、任务持久化；子分页上的角标显示进行中的任务数。
  传输层用 **Node 原生 `http/https`**（`keepAlive` + `maxSockets: Infinity` + `ipv4first`），
  不用 Electron 的 `net.request`——后者走 Chromium 连接池（同 host 6 条 HTTP/1.1 连接），
  高并发分片会被卡在 4~5 MB/s。每片 8 MB、异步定位写、最多 5 次重定向跟随。
  稳定性措施：**单任务连接数封顶 1024**（实测 32≈1 MB/s、512≈5、1024≈8.8；2048 会被 CDN 反压到几百 KB）、
  慢连接看门狗（15s 无数据 / 20s socket 超时即掐断重连）、严格校验 `Content-Range`、
  失败退避带抖动、速度用 1 秒窗口 + EMA 平滑（不再 KB 乱跳）。
- **断点续传**：按 1 MB 分片 + 完成位图（`<文件名>.part.json` 侧车），工作队列谁空闲谁领片；
  暂停 / 出错 / 重试都从位图接着下，已完成的片不会重下。取消或完成时自动清理侧车。
  **自适应并发**：5 秒内累计 12 次失败（503/超时/连接重置）就把并发对半砍（最低 32），
  稳定成功后按 1.5 倍缓慢爬回，任务行会显示「N 连接（原 M，已自动降级）」。
- **收藏**：网站收藏列表，可「打开网页」「取消收藏」。
- **设置**：应用设置 / 解析设置 两个子分页（历史「网络设置 → 内置代理」已整体下线，勿恢复）。
- **书库**：轻小说本地书架（详见 §4.1）。
- **我的**：账号信息、改密码、打开网站个人页、退出。

## 4. 目录结构

```
desktop/
  electron/
    main.cjs       生命周期、窗口、IPC 注册、任务事件、自检钩子
    preload.cjs    contextBridge 白名单 API
    store.cjs      store.json（令牌/设置/网盘账号/任务）
    site.cjs       站点 API 客户端（登录、注册、收藏、改密）
    quark.cjs      夸克接口：token / detail / file-download / 转存 / 账号信息 / cookie
    dl.cjs         下载引擎：探测 → 分片并发 → 写入 → 合并 → 重名处理 → 进度事件
    selftest.cjs   自检：登录真实站点 → 逐页截图 → 真实分享解析 → 本机 Range 下载校验
  src/             React 界面（Work.tsx 母分页 + 三个子分页；书库 / 收藏 / 设置 / 我的 + 登录页）
  books/           构建期抓下来的藏书（不进 git；打包时经 extraResources 进安装目录）
```

### 4.1 书库（轻小说）

```
书库
  ├ 轻小说        在线书源：标签筛选 / 搜索 / 排序 / 点开就读（本地书架已删）
  └ 国产小说      暂定
```

- **书目索引**：`catalog/catalog.json`（构建期 `scripts/build-catalog.mjs` 从 sitemap 逐本抓书页，
  只存书名/作者/标签/文库/状态/更新时间/封面/简介，约 0.8 KB/本），打包时进 `<安装目录>/resources/catalog/`。
  客户端把「内置索引 + 打开过的书缓存 + 客户端补的书目」三路合并，标签/搜索/排序全在渲染层做，**0 请求**。
- **补书目**：界面上的「补书目」按钮 → `bs:grow(30)` 继续抓 30 本书页（约 50 秒），写 `catalog-extra.json`。
- **正文**：点开一本书才取（书页+目录 2 请求并行，缓存 24 小时）；每章 1 请求、永久缓存，读第 N 章时预取后两章。
- **搜索**：本地索引即时；「源站搜索」兜底，需要输一次 4 位图形验证码（30 分钟免验证）。
- **阅读器**：独立透明无边框窗口，目录抽屉、四套主题、字号 14–26、行距 1.5–2.4、`←/→` 翻页、`[`/`]` 切章、
  `Ctrl+Q` 关窗；进度按 `ln:<id>` 记；插图页自动跳过。
- **缓存**：`%APPDATA%/碧翠丝资源/cache/linovelib/`（`home.json` 10 分钟 / `book-*.json` 24 小时 / `ch/<id>/<cid>.txt` 永久）。
- **截图自检**：`$env:BEATRICE_SHOT_BOOKS='…\shots\cat1'; electron .` → `01-catalog / 02-tag / 03-detail / 04-reader` + `summary.json`。
- 构建期整本抓取（`fetch-library.mjs` / `fetch-wenku8.mjs` / `clean-library.mjs`）保留为可选离线备份，不再是主路径。

## 5. 开发与构建
```powershell
cd D:\小莫资源站\desktop

pnpm.cmd install --ignore-workspace     # 必须加，否则会装进网站仓库根并改写网站 lockfile
pnpm.cmd build                          # tsc --noEmit + vite build
pnpm.cmd start                          # 加载 dist 直接跑

pnpm.cmd exec electron-builder --dir --win
# → release\win-unpacked\BeatriceResource.exe
```

图标（立绘 → 应用图标）：

```powershell
pnpm.cmd icon     # build/icon.png(1024) + build/icon.ico(256/128/64/48/32/16)
pnpm.cmd pack     # 打包 + 把图标写进 exe（resedit 直接改 PE 资源）
```

`scripts/make-icon.mjs`：原图本身已抠图，只补两处遗留 —— 腿间没抠干净的白块、脚下的灰色投影；
**裙子上的白必须保留**，所以不能用「去白底」那套洪水填充。小尺寸（16/32/48）用头部特写，
大尺寸用整张立绘，避免 32px 糊成一团。
`scripts/set-exe-icon.mjs`：绕开 electron-builder 的 `signAndEditExecutable`（它要下 winCodeSign），
用 `resedit` 直接写 exe 的图标资源组。

对接本地站点联调：

```powershell
# 网站侧
cd D:\小莫资源站; $env:EMAIL_DEV_MODE='1'; pnpm.cmd dev     # :3100

# 桌面侧（BEATRICE_SITE 覆盖站点地址）
cd desktop; $env:BEATRICE_SITE='http://127.0.0.1:3100'; .\node_modules\electron\dist\electron.exe .
```

## 6. 自检（无人值守）

```powershell
$env:BEATRICE_SHOT='D:\小莫资源站\desktop\shots\v2'
$env:BEATRICE_USERDATA="$env:TEMP\beatrice-v2"
$env:BEATRICE_SITE='http://127.0.0.1:3100'
$env:BEATRICE_TEST_USER='desktop-test@beatrice.local'
$env:BEATRICE_TEST_PASS='Test12345'
$env:BEATRICE_SHARE='https://pan.quark.cn/s/ddc63458e1b7'
.\node_modules\electron\dist\electron.exe .
```

产出：登录页 / 解析 / 网盘 / 下载 / 收藏 / 设置 / 我的 七张图 + `summary.json`（解析结果）+
`favorites.json`（站点收藏）+ `download-check.json`（12 MB 分片下载的 `status/fileSize/digestOk`）。

## 7. 已知边界（v0.2）

| 项 | 现状 |
|---|---|
| 网盘平台 | 只有夸克；其余 6 个是占位卡片 |
| 下载前置 | 必须先在「网盘」页登录夸克，否则取链返回 `31001 require login` |
| 暂停后续传 | 继续下载会重下未完成分片（分片级断点落盘未做） |
| 免转存 | 默认开：`file/download` 带分享凭证取链，不在你网盘留文件；失败可在设置里关掉走「转存 → 取链」 |
| 磁力 / ed2k | 未接（需要内置 BT 引擎） |
| 安装包 | 只出 `win-unpacked`，未签名（SmartScreen 提示"未知发布者"） |
| 离线 | 站点不可达时保留缓存的用户信息，但登录/收藏/改密会失败（本地不做离线副本） |

## 8. 与网站的关系

- **多了一组接口**：`/api/desktop/*`（`src/lib/desktop/*` + `src/app/api/desktop/*`），其余代码未动。
- 注册规则抽到 `src/lib/auth/register-core.ts`，网页的 server action 与桌面 API 共用同一份校验。
- 部署：改了网站就要跑一次 `deploy/deploy.sh`，否则线上没有这些接口，桌面端登录会 404。

## 9. 分发（网站首页就是下载页）

首页（`src/app/(front)/page.tsx` + `site.ts` 的 `app` 段）现在整页做桌面端落地页，
按钮指向 `GET /api/app/download` —— 该路由流式返回服务器 `data/downloads/` 里**最新**的 `.exe|.zip`。

打包与上传：

```powershell
cd D:\小莫资源站\desktop
node scripts/set-exe-icon.mjs            # 图标写进 exe
tar.exe -a -c -f "release\碧翠丝资源-v0.1.0-win64.zip" -C release\win-unpacked .
scp "release\碧翠丝资源-v0.1.0-win64.zip" admin@43.103.48.5:/tmp/
```

```bash
sudo mv /tmp/碧翠丝资源-v0.1.0-win64.zip /var/www/xiaomo/data/downloads/
sudo chown www-data:www-data /var/www/xiaomo/data/downloads/*.zip
curl -sI https://ttals.com/api/app/download | head -5      # 200 + content-length
```

- **安装包不进 git、不放 public/**：只躺在服务器磁盘，换版本覆盖同名文件即可（路由按 mtime 取最新）。
- NSIS 安装包（`pnpm dist`）会去 GitHub 下 `nsis-3.x`，本机代理坏掉时打不出来，所以默认发**免安装 zip**。
