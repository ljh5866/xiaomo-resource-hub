# 阿里云函数计算中继（备用方案）

Cloudflare 后台打不开、或 `workers.dev` 在国内不可达时，用这个跑在国内节点的函数做中继。

已实测背景：香港服务器访问 `www.wenku8.net` 返回 403（IP 级），而国内网络可以正常访问；
本函数部署在国内区域，出口即国内网络。

## 接口（与 Cloudflare 版一致）

| 路径 | 作用 |
|---|---|
| `/health` | 自检 |
| `/sitemap` | 书目 XML（4328 本） |
| `/book/:aid` | 书籍页（GBK） |
| `/toc/:aid` | 目录页（GBK） |
| `/chapter/:aid/:cid` | 章节页（GBK） |
| `/txt/:aid?vid=all` | 整本 TXT（GBK） |

## 部署步骤（控制台）

1. 阿里云控制台 → **函数计算 FC** → 创建函数 → **事件函数**
2. 运行时选 **Node.js 18/20**；函数名 `wenku8-relay`
3. 代码：把本目录 `index.js` 内容贴进在线编辑器（或上传 zip：`index.js` + `package.json`）
4. 入口函数填 **`index.handler`**（默认就是这个）
5. 创建 **HTTP 触发器**：方法 GET，认证方式选 **无需认证**
6. 记下触发器的公网地址，形如：

```
https://wenku8-relay-xxxxxxxx.cn-hangzhou.fcapp.run
```

## 部署后验证

```bash
curl -s https://<你的FC地址>/health
curl -s https://<你的FC地址>/sitemap | grep -c '/book/'          # 期望 4328
curl -s -o /tmp/t.txt -w '%{http_code} %{size_download}\n' 'https://<你的FC地址>/txt/1?vid=all'   # 期望 200 4185272
```

## 费用

| 项 | 免费额度（每月） |
|---|---|
| 调用次数 | 100 万次 |
| 资源使用 | 40 万 GB-秒 |
| 公网流量 | 按量（我们一天几百 MB 以内，费用极低） |

我们一天最多几千次调用、几十 GB 出站，**基本落在免费额度内**。

## 部署完给我地址

我会把服务器 `.env` 里加 `WENKU8_RELAY=<地址>`，并把抓取改走中继（`/txt/{aid}?vid=all`，1 请求/本）。
