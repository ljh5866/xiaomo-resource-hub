#!/usr/bin/env bash
# 在现有的香港服务器上开一个 Shadowsocks 出口（给桌面端「内置代理」用）
# 幂等：重复执行只会重设密码并重启服务
# 用法：sudo bash deploy/ss-server.sh [端口]
set -euo pipefail

PORT="${1:-8388}"
METHOD="aes-256-gcm"
CONF_DIR="/etc/shadowsocks-libev"
CONF="$CONF_DIR/config.json"

echo "==> 1/5 安装 shadowsocks-libev"
export DEBIAN_FRONTEND=noninteractive
apt-get update -qq
apt-get install -y -qq shadowsocks-libev >/dev/null

echo "==> 2/5 生成随机密码"
PASS="$(openssl rand -base64 24 | tr -d '/+=\n' | cut -c1-24)"
echo "    密码长度：${#PASS}"

echo "==> 3/5 写配置 $CONF（端口 $PORT / $METHOD）"
mkdir -p "$CONF_DIR"
cat > "$CONF" <<JSON
{
  "server": ["0.0.0.0", "::0"],
  "server_port": $PORT,
  "password": "$PASS",
  "method": "$METHOD",
  "mode": "tcp_and_udp",
  "timeout": 300,
  "fast_open": true,
  "no_delay": true
}
JSON
chmod 600 "$CONF"

echo "==> 4/5 启动服务"
systemctl enable shadowsocks-libev >/dev/null 2>&1 || true
systemctl restart shadowsocks-libev
sleep 1

# 防火墙（ufw 未启用就跳过）
if command -v ufw >/dev/null 2>&1 && ufw status | grep -q "Status: active"; then
  ufw allow "$PORT"/tcp >/dev/null 2>&1 || true
  ufw allow "$PORT"/udp >/dev/null 2>&1 || true
  echo "    已放行 ufw $PORT/tcp+udp"
fi

echo "==> 5/5 自检"
if ss -lntp 2>/dev/null | grep -q ":$PORT "; then
  echo "    ✓ 端口 $PORT 正在监听"
else
  echo "    ✗ 端口 $PORT 没起来，看日志：journalctl -u shadowsocks-libev -n 30 --no-pager"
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
echo "把它贴进桌面端：设置 → 网络设置 → 节点（ss:// 链接）→ 保存 → 打开「启用内置代理」"
echo ""
echo "注意：阿里云轻量控制台 → 防火墙，也要放行 TCP+UDP $PORT，否则外网连不上。"
