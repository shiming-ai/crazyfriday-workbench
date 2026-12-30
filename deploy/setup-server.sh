#!/usr/bin/env bash
# ============================================================
# Crazy Friday · 小红书AI运营工作台 —— 自托管一键安装
# 适用：阿里云轻量应用服务器 / ECS（Ubuntu 22.04、24.04；Debian 11、12）
#
# 用法（把域名解析到本机 IP 之后再执行）：
#   sudo bash setup-server.sh 你的域名 你的邮箱
# 例：
#   sudo bash setup-server.sh xhs.crazyfriday.cn me@example.com
# ============================================================
set -euo pipefail

DOMAIN="${1:-}"
EMAIL="${2:-}"
if [ -z "$DOMAIN" ] || [ -z "$EMAIL" ]; then
  echo "用法：sudo bash setup-server.sh 你的域名 你的邮箱"
  echo "例：  sudo bash setup-server.sh xhs.crazyfriday.cn me@example.com"
  exit 1
fi

SRC="$(cd "$(dirname "$0")" && pwd)"
APP_DIR=/opt/crazyfriday
SERVICE_USER=crazyfriday

echo "== 1/7 安装基础组件"
export DEBIAN_FRONTEND=noninteractive
apt-get update -y >/dev/null
apt-get install -y curl ca-certificates nginx rsync python3 >/dev/null

echo "== 2/7 安装 Node.js 20"
if ! command -v node >/dev/null 2>&1; then
  curl -fsSL https://deb.nodesource.com/setup_20.x | bash - >/dev/null
  apt-get install -y nodejs >/dev/null
fi
echo "   Node $(node -v)"

echo "== 3/7 复制程序到 $APP_DIR"
id -u "$SERVICE_USER" >/dev/null 2>&1 || useradd -r -M -s /usr/sbin/nologin "$SERVICE_USER"
mkdir -p "$APP_DIR"
# 兼容两种目录结构：发布包（app/ 子目录）与 git clone（仓库根即程序）
APP_SRC="$SRC/app"; [ -d "$APP_SRC" ] || APP_SRC="$SRC"
rsync -a --delete --exclude 'data/' --exclude '.git/' --exclude '.env' --exclude 'deploy/' --exclude 'docs/' --exclude '.github/' "$APP_SRC/" "$APP_DIR/"
mkdir -p "$APP_DIR/data"
if [ ! -f "$APP_DIR/data/licenses.json" ]; then
  DATA_IN="${DATA_SRC:-$APP_SRC/data}"
  if [ -f "$DATA_IN/licenses.json" ]; then
    rsync -a --exclude '.gitkeep' "$DATA_IN/" "$APP_DIR/data/"
    echo "   首次安装：已导入初始数据（授权码 / 客户台账 / 渠道）"
  else
    echo "   !! 没找到初始数据（data/licenses.json）"
    echo "      把现有 data/ 目录上传到 $APP_DIR/data 后执行 systemctl restart crazyfriday"
  fi
else
  echo "   检测到已有 data/，保留线上数据，不覆盖"
fi
# 把台账里残留的旧平台域名换成新域名（幂等，重复执行也没问题）
if command -v python3 >/dev/null 2>&1 && [ -f "$SRC/migrate-data-links.py" ]; then
  python3 "$SRC/migrate-data-links.py" "https://$DOMAIN" --app "$APP_DIR" || true
fi
chown -R "$SERVICE_USER:$SERVICE_USER" "$APP_DIR"

echo "== 4/7 写入 systemd 服务并启动"
sed "s#__APP_DIR__#$APP_DIR#g" "$SRC/crazyfriday.service" > /etc/systemd/system/crazyfriday.service
systemctl daemon-reload
systemctl enable crazyfriday >/dev/null 2>&1 || true
systemctl restart crazyfriday
sleep 2
if ! systemctl is-active --quiet crazyfriday; then
  echo "!! 服务没起来，看日志：journalctl -u crazyfriday -n 60 --no-pager"
  exit 1
fi
echo "   本机 3000 端口自检：$(curl -s -o /dev/null -w '%{http_code}' http://127.0.0.1:3000/api/version)"

echo "== 5/7 配置 Nginx 反向代理（$DOMAIN）"
sed "s/__DOMAIN__/$DOMAIN/g" "$SRC/nginx-crazyfriday.conf" > /etc/nginx/sites-available/crazyfriday
ln -sf /etc/nginx/sites-available/crazyfriday /etc/nginx/sites-enabled/crazyfriday
rm -f /etc/nginx/sites-enabled/default
nginx -t
systemctl reload nginx

echo "== 6/7 申请 HTTPS 证书（Let's Encrypt，免费，自动续期）"
apt-get install -y certbot python3-certbot-nginx >/dev/null
certbot --nginx -d "$DOMAIN" --email "$EMAIL" --agree-tos --no-eff-email --redirect -n

echo "== 7/7 最终自检"
echo "   本机  : $(curl -s -o /dev/null -w '%{http_code}' http://127.0.0.1:3000/api/version)"
echo "   HTTPS : $(curl -s -o /dev/null -w '%{http_code}' https://$DOMAIN/api/version)"
echo
echo "✅ 完成：https://$DOMAIN/"
echo "   工作台 https://$DOMAIN/   卖家后台 https://$DOMAIN/seller.html"
