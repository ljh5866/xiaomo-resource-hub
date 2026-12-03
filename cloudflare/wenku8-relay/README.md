# wenku8 中继（Cloudflare Worker）

用途：服务器（香港阿里云）访问 wenku8 被 403，客户端直连又被限速。让请求从 Cloudflare 边缘发出，
顺便用边缘缓存把重复请求挡掉。

只做转发，**不解码、不改内容**：返回的是源站原始字节（GBK），调用方自己按 GBK 解码。

## 接口

| 方法 | 路径 | 说明 | 缓存 |
|---|---|---|---|
| GET | `/wk8/health` | 自检 | — |
| GET | `/wk8/sitemap` | 全站书目 XML（4328 本） | 1 天 |
| GET | `/wk8/book/:aid` | 书籍页 HTML | 6 小时 |
| GET | `/wk8/toc/:aid` | 目录页 HTML | 6 小时 |
| GET | `/wk8/chapter/:aid/:cid` | 章节页 HTML | 7 天 |
| GET | `/wk8/txt/:aid?vid=all` | 整本 TXT（`vid=N` 为单卷） | 7 天 |

全部带 `access-control-allow-origin: *`，浏览器里也能直接取。

## 部署（3 步）

```bash
cd cloudflare/wenku8-relay
npx wrangler login          # 浏览器里授权一次
npx wrangler deploy         # 输出 https://wenku8-relay.<账号>.workers.dev
```

绑自定义域：控制台 → Workers & Pages → `wenku8-relay` → Settings → Triggers →
Custom Domains → Add → 填 `relay.ttals.com`（域名已在 Cloudflare 则自动加 CNAME）。

## 部署后验证

```bash
# 1) 自检
curl -s https://relay.ttals.com/wk8/health

# 2) 书目（应含 4328 个 /book/ 链接）
curl -s https://relay.ttals.com/wk8/sitemap | grep -c '/book/'

# 3) 书籍页（GBK，能搜到书名）
curl -s https://relay.ttals.com/wk8/book/1 | iconv -f gbk -t utf-8 | grep -o '<title>[^<]*'

# 4) 整本正文（4MB 左右，第二次应命中缓存）
curl -s -o /tmp/t.txt -w '%{http_code} %{size_download} %{time_total}\n' \
  'https://relay.ttals.com/wk8/txt/1?vid=all'

# 5) 缓存命中（响应头 x-relay-cache: HIT）
curl -sI 'https://relay.ttals.com/wk8/txt/1?vid=all' | grep -i x-relay-cache
```

## 成本

| 项 | 免费额度 | 我们的用量 |
|---|---|---|
| 请求数 | 10 万/天 | 每天几千 |
| CPU | 10ms/请求 | 转发远低于此 |
| 出站 | 不计费 | — |
| 边缘缓存（Cache API） | 免费 | 本书正文命中后不回源 |

结论：**$0**。除非以后要做整库持久缓存，才考虑 R2（10GB 免费）。

## 接入我们的系统（下一步）

Worker 验证通过后：

1. 服务器 `.env` 加 `WENKU8_RELAY=https://relay.ttals.com`
2. 服务端抓取改为 `fetch(process.env.WENKU8_RELAY + '/wk8/txt/' + aid + '?vid=all')`，其余解析不变
3. 后台书库页恢复「导入作品号」按钮（服务端走中继，1 请求/本）

## 备注

- 源站若返回 429/503，Worker 会重试 3 次（间隔 0.6/1.2/1.8s），仍失败返回 502 + 原因
- 路径与参数都做了白名单校验，避免被当成开放代理
- 不建议把该 Worker 公开宣传，请求量过大时会被源站针对
