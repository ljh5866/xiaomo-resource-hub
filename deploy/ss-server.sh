#!/usr/bin/env bash
# 在现有香港服务器上开一个 Shadowsocks 出口（给桌面端「内置代理」用）
# 幂等 + 自诊断：装完先验 ss-server 二进制，起不来自动打 journald 日志
# 用法：sudo bash deploy/ss-server.sh [端口]
set -uo pipefail

PORT="${1:-8388}"
METHOD="aes-256-gcm"
CONF_DIR="/etc/shadowsocks-libev"
CONF="$CONF_DIR/config.json"

say() { printf '\033[36m==>\033[0m %s\n' "$*"; }
ok()  { printf '\033[32m    ✓ %s\033[0m\n' "$*"; }
bad() { printf '\033[31m    ✗ %s\033[0m\n' "$*"; }

say "1/5 安装 shadowsocks-libev"
export DEBIAN_FRONTEND=noninteractive
apt-get update -qq
if ! apt-get install -y shadowsocks-libev >/tmp/ss-install.log 2>&1; then
  bad "apt 安装失败，最后 15 行日志："
  tail -15 /tmp/ss-install.log
  exit 1
fi
if ! command -v ss-server >/dev/null 2>&1; then
  bad "装完没有 ss-server 可执行文件（这个发行版可能没有该包）"
  dpkg -l | grep -i shadowsocks || true
  exit 1
fi
ok "ss-server：$(command -v ss-server)（$(ss-server -h 2>&1 | head -1 || true)）"

say "2/5 生成随机密码"
PASS="$(openssl rand -base64 24 | tr -d '/+=\n' | cut -c1-24)"
ok "密码长度 ${#PASS}"

say "3/5 写配置 $CONF（端口 $PORT / $METHOD）"
mkdir -p "$CONF_DIR"
cat > "$CONF" <<JSON
{
  "server": "0.0.0.0",
  "server_port": $PORT,
  "password": "$PASS",
  "method": "$METHOD",
  "mode": "tcp_and_udp",
  "timeout": 300,
  "fast_open": false,
  "no_delay": true
}
JSON
chmod 600 "$CONF"

say "4/5 启动服务"
# 优先用发行版自带的 unit；没有就用我们自己的
UNIT=""
for u in shadowsocks-libev.service shadowsocks-libev-server@.service; do
  if systemctl list-unit-files 2>/dev/null | grep -q "^${u%%@*}"; then UNIT="$u"; break; fi
done

if [ "$UNIT" = "shadowsocks-libev.service" ]; then
  cp "$CONF" /etc/shadowsocks-libev/config.json
  systemctl enable shadowsocks-libev >/dev/null 2>&1 || true
  systemctl restart shadowsocks-libev
else
  # 自带一个最小 unit（Debian 的 unit 用 -c /etc/shadowsocks-libev/config.json）
  cat > /etc/systemd/system/ss-hk.service <<UNITEOF
[Unit]
Description=Shadowsocks HK exit (xiaomo desktop)
After=network-online.target
Wants=network-online.target

[Service]
Type=simple
ExecStart=$(command -v ss-server) -c $CONF
Restart=always
RestartSec=3
LimitNOFILE=65535

[Install]
WantedBy=multi-user.target
UNITEOF
  systemctl daemon-reload
  systemctl enable ss-hk >/dev/null 2>&1 || true
  systemctl restart ss-hk
  UNIT="ss-hk.service"
fi
sleep 2

# 防火墙（ufw 未启用就跳过）
if command -v ufw >/dev/null 2>&1 && ufw status 2>/dev/null | grep -q "Status: active"; then
  ufw allow "$PORT"/tcp >/dev/null 2>&1 || true
  ufw allow "$PORT"/udp >/dev/null 2>&1 || true
  ok "已放行 ufw $PORT/tcp+udp"
fi

say "5/5 自检"
if ss -lntp 2>/dev/null | grep -q ":$PORT "; then
  ok "端口 $PORT 正在监听（$UNIT）"
else
  bad "端口 $PORT 没起来（$UNIT）"
  echo "----- systemctl status -----"
  systemctl status "$UNIT" --no-pager -l 2>&1 | tail -12
  echo "----- journal -----"
  journalctl -u "$UNIT" -n 20 --no-pager 2>&1 | tail -20
  echo "----- 直跑试试 -----"
  timeout 3 "$(command -v ss-server)" -c "$CONF" 2>&1 | tail -10 || true
  exit 1
fi

IP="$(curl -s --max-time 5 https://api.ipify.org || echo '43.103.48.5')"
USERINFO="$(printf '%s:%s' "$METHOD" "$PASS" | base64 | tr -d '\n' | tr '+/' '-_' | tr -d '=')"
URI="ss://${USERINFO}@${IP}:${PORT}#HK-xiaomo"

echo ""
echo "==================== 复制下面这一行 ===================="
echo "$URI"
echo "========================================================"
echo ""
echo "贴进桌面端：设置 → 网络设置 → 节点 → 保存 → ⚡测试 → 打开「启用内置代理」"
echo "阿里云轻量控制台 → 防火墙，也要放行 TCP+UDP $PORT，否则外网连不上。"
