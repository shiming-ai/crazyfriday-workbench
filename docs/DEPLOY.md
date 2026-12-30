# 部署

推荐：一台 2 核 2G 的 Ubuntu 22.04 服务器 + 一个自己的域名，Nginx 反代 443 → 本机 3000，certbot 自动签 HTTPS。

## 一、准备

1. **域名解析**：`A` 记录指向服务器公网 IP（例如 `xhs.example.com`）。
2. **安全组/防火墙**：放行 `80` 和 `443`（3000 不用对外）。
3. **服务器**：Ubuntu 22.04 / 24.04 或 Debian 11+，公网可达。

## 二、安装

```bash
# 1) 拉代码
git clone https://github.com/<owner>/crazyfriday.git /root/crazyfriday
cd /root/crazyfriday

# 2) 导数据（首次）：把现有 data/ 目录放到仓库根（不被 git 管理）
#    scp -r data root@服务器:/root/crazyfriday/data

# 3) 一键安装（装 Node20、systemd 服务、Nginx、HTTPS 证书）
sudo bash deploy/setup-server.sh xhs.example.com you@example.com
```

脚本做七件事：

1. 安装 `nginx` / `rsync` / `python3` / `curl`
2. 安装 Node.js 20（没有则装）
3. 程序复制到 `/opt/crazyfriday`，`data/` 已有则保留、没有则导入
4. 写 `crazyfriday.service`（`HOST=127.0.0.1`）并启动
5. 写 Nginx 站点，反代到 `127.0.0.1:3000`
6. certbot 申请证书，自动续期，80 跳 443
7. 自检 `/api/version`

完成后：

- 工作台 `https://xhs.example.com/`
- 卖家后台 `https://xhs.example.com/seller.html`
- 渠道后台 `https://xhs.example.com/agent.html`
- 对外三页 `intro.html` / `partner.html` / `enterprise.html`

## 三、日常运维

```bash
systemctl status crazyfriday          # 看状态
journalctl -u crazyfriday -f           # 看日志
systemctl restart crazyfriday          # 重启

# 更新代码
cd /root/crazyfriday && git pull
rsync -a --delete --exclude 'data/' --exclude '.git/' --exclude 'deploy/' --exclude 'docs/' --exclude '.github/' ./ /opt/crazyfriday/ \
  && chown -R crazyfriday:crazyfriday /opt/crazyfriday \
  && systemctl restart crazyfriday

# 备份（data 目录就是全部数据）
tar -czf /root/backup-$(date +%F).tar.gz -C /opt/crazyfriday data
```

## 四、环境变量

`/etc/systemd/system/crazyfriday.service` 里可加：

```ini
Environment=HOST=127.0.0.1
Environment=PORT=3000
Environment=SELLER_SECRET=你的卖家后台口令
```

改完 `systemctl daemon-reload && systemctl restart crazyfriday`。

## 五、没有域名时的临时方案

- 用服务器 IP + `http://`（首次安装时把 `DOMAIN` 传成 IP，跳过 certbot 步骤即可）；
- 或挂 Cloudflare Tunnel 临时出公网地址。

## 六、注意

- 端口 3000 不要直接开放到公网，统一走 Nginx。
- `data/` 不要提交到仓库（已 `.gitignore`）。
- 证书续期是 certbot 自动的，`systemctl list-timers | grep certbot` 可确认。
