/**
 * 站点配置：所有会变的文案、导航、区块标题集中在这里。
 * 改文案 → 只改这个文件，不动页面组件。
 */

export const site = {
  name: "小莫资源网",
  latin: "XIAOMO INDEX",
  seal: "莫",
  tagline: "认真归档的好用资源",
  baseUrl: process.env.SITE_URL ?? "http://localhost:3100",

  seo: {
    title: "小莫资源网 · 软件、游戏与开源项目索引",
    description:
      "小莫资源网：软件工具、热门游戏、游戏 MODS、GitHub 开源项目的索引站。每条下载链接标注校验时间，失效即降权，让找资源这件事三秒结束。",
    keywords: [
      "资源下载",
      "资源站",
      "软件下载",
      "游戏下载",
      "游戏mod",
      "开源项目",
      "网盘资源",
    ],
  },

  nav: [{ href: "/about", label: "关于" }],

  footer: {
    blurb:
      "本站只做一件事：提供桌面端「碧翠丝资源」的下载。资源浏览与解析都在软件里完成，网页不再承载资源页面。",
    links: [
      { href: "/about", label: "关于" },
      { href: "/about#source", label: "来源说明" },
      { href: "/about#report", label: "联系与举报" },
    ],
    legal: "本站仅提供桌面客户端分发，不托管任何资源文件；如涉权利问题请通过「来源说明」页联系下架。",
  },

  hero: {
    eyebrow: "编号归档",
    titleLines: ["找资源，", "别再翻十个网盘。"],
    lead: "软件、游戏、MOD、开源项目，逐条编号归档。每条下载链接都标注最近校验时间——",
    leadEmphasis: "失效的会被标出来，而不是悄悄消失。",
    hotLabel: "热门：",
    hotKeywords: ["效率工具", "单机游戏", "汉化 MOD", "开源项目", "Docker", "绿色免安装"],
  },

  sections: {
    categories: { title: "按分类找", more: "查看全部", moreHref: "/updates" },
    featured: { title: "本周精选", note: "编辑策展，每周一更新" },
    latest: { title: "最新收录", note: "按上架时间", more: "查看全部", moreHref: "/updates" },
    tags: { title: "热门标签", note: "按使用次数" },
  },

  trust: {
    total: "已归档资源",
    dead: "链接死链率",
    fresh: "本周更新",
  },

  search: {
    header: "搜索资源、编号、标签…",
    hero: (n: string) => `搜索 ${n} 个资源…`,
    page: "搜索资源…",
  },

  /** 分类图标与显示顺序在 DB 里；这里只放展示层的补充配置 */
  categoryHints: {
    software: "效率工具、系统增强、开发辅助",
    template: "Excel / PPT / Word / Notion 模板",
    material: "图片、视频、音频、工程文件",
    course: "成体系课程与实操教程",
    font: "中英文字体与可变字体",
    icon: "图标库、插画包、UI 组件",
    ebook: "技术书、行业报告、手册",
  } as Record<string, string>,

  /** 首页 = 桌面端（碧翠丝资源）下载页 */
  app: {
    name: "碧翠丝资源",
    latin: "BEATRICE DESKTOP",
    version: "0.1.1",
    sizeLabel: "约 82 MB",
    platform: "Windows 10 / 11 · 64 位",
    eyebrow: "桌面端",
    titleLines: ["资源库，", "装进一个窗口。"],
    lead: "解析、取链、下载、续传，一条线走完。",
    leadEmphasis: "账号与收藏和网站互通，网页上收藏的，打开软件就在。",
    downloadLabel: "下载 Windows 版",
    /** 服务器直下（/api/app/download 读 data/downloads/ 里最新的安装包） */
    downloadHref: "/api/app/download",
    /** GitHub Release 备用下载（发布会后填资产地址） */
    githubUrl:
      "https://github.com/ljh5866/xiaomo-resource-hub/releases/download/v0.1.1/beatrice-resource-Setup-0.1.1.exe",
    githubLabel: "GitHub 下载",
    githubNote: "两个地址同一个安装包；GitHub 走境外，服务器直下走香港",
    /** 低于此版本强制更新（也用 APP_MIN_VERSION 覆盖） */
    minVersion: "0.1.0",
    /** 本次更新说明，客户端弹窗里逐条展示 */
    releaseNotes: [
      "新增资源详情页：整页查看信息、收藏与下载链接",
      "我的页拆成 下载区 / 收藏 / 账号 三个子页签",
      "下载区可直接打开文件目录、连文件一起删除",
      "头像支持点击上传（256×256）",
      "新增深色 / 浅色 / 跟随系统主题",
    ],
    secondaryLabel: "关于本站",
    secondaryHref: "/about",
    /**
     * 服务器上没有本地包时的兜底下载地址（GitHub Release 资产），
     * 也可以在服务器 .env 里用 APP_DOWNLOAD_URL 覆盖。留空则返回 404 提示。
     */
    mirrorUrl:
      "https://github.com/ljh5866/xiaomo-resource-hub/releases/download/v0.1.1/beatrice-resource-Setup-0.1.1.exe",
    downloadNote: "安装包（.exe），双击安装、可选安装目录，装完桌面和开始菜单都有快捷方式。",
    metrics: [
      { label: "下载并发", value: "1024", unit: "线程" },
      { label: "断点续传", value: "1 MB", unit: "分片" },
      { label: "账号", value: "互通", unit: "网站" },
    ],
    features: [
      {
        title: "资源库内置",
        desc: "四个分类、子标签筛选、搜索，都在软件里，点开详情直接取链。",
      },
      {
        title: "网盘解析",
        desc: "粘一条分享链接就能取直链，扫码登录在独立窗口里完成，cookie 只留在本机。",
      },
      {
        title: "1024 线程并发",
        desc: "按分片并发拉，实测 512 线程约 5 MB/s、1024 约 8.8 MB/s，还能自动降级防反压。",
      },
      {
        title: "断点续传",
        desc: "1 MB 一片 + 完成位图，暂停、重启、断网都能接着下，不从头再来。",
      },
      {
        title: "收藏同步",
        desc: "和网站同一套账号，网页上收藏的资源，软件里直接看得到。",
      },
      {
        title: "干净卸载",
        desc: "数据只落在安装目录与用户目录，卸载即走，不留常驻服务。",
      },
    ],
    steps: [
      { title: "下载安装", desc: "下载 .exe，双击安装（可以改安装目录），完成后桌面、开始菜单都有入口。" },
      { title: "登录账号", desc: "用网站的账号密码或邮箱验证码登录，收藏会立刻同步过来。" },
      { title: "粘链接或点资源", desc: "在资源库点「用解析打开」，或直接粘贴分享链接，取链后开始下载。" },
    ],
    requires: [
      { k: "系统", v: "Windows 10 / 11（64 位）" },
      { k: "磁盘", v: "安装约 250 MB，另需下载目录空间" },
      { k: "网络", v: "能访问本站与网盘即可；下载走直连" },
      { k: "账号", v: "与网站同一个账号，无需另行注册" },
    ],
    faq: [
      {
        q: "和网页版是什么关系？",
        a: "同一套账号与资源数据。网页适合搜和看，软件适合解析和下载；收藏两边实时同步。",
      },
      {
        q: "为什么包这么大？",
        a: "里面打包了 Chromium 运行时（Electron），所以压缩后约 115 MB、解压约 250 MB。换来的是不用装任何依赖，界面和网页一致。",
      },
      {
        q: "会被杀毒软件拦吗？",
        a: "安装包没有购买代码签名证书，个别杀软会对未签名程序提示。介意的话可以先看开源仓库再决定。",
      },
      {
        q: "支持哪些网盘？",
        a: "目前稳定支持夸克（含取链与下载）；百度、UC、迅雷、123 等在做，界面上会标「开发中」。",
      },
    ],
  },
} as const;

export type SiteConfig = typeof site;
