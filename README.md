# Crazy Friday · 小红书 AI 运营工作台

> 一个给内容创作者和一人公司用的「AI 运营团队」：找爆款 → 写内容 → 做封面 → 排发布 → 看数据 → 接变现，全在浏览器里跑完。
> 前端是零构建的原生 JS 单页应用，后端是零依赖的 Node.js 单进程服务（授权校验 + AI 代理 + 数据落盘）。

当前版本：**7.12.7**（SW 缓存 `xhs-wb-v137`）

---

## 快速开始

```bash
# 需要 Node.js 20+
PORT=3000 node server.js
# 打开 http://localhost:3000
```

不需要 `npm install`（服务端只用 Node 内置模块）。首次启动会自动创建 `data/` 目录下的数据文件。

常用环境变量：

| 变量 | 默认 | 说明 |
|---|---|---|
| `PORT` | `3000` | 监听端口 |
| `HOST` | `0.0.0.0` | 监听地址；本机挂 Nginx 时设 `127.0.0.1` |
| `SELLER_SECRET` | 随机/内置 | 卖家后台口令 |

---

## 能力地图

8 大模块、52 个功能点，对外说明见 `intro.html`：

| 模块 | 做什么 |
|---|---|
| 找爆款 | 热点/选题/同赛道爆款拆解，按赛道刷 |
| 学风格 | 抄风格不抄内容：拆标题句式、开头钩子、结构模板 |
| AI 创作 | 图文、脚本、标题、正文、评论话术，一键成稿 |
| 做图 | 封面/配图生成，模板化排版，出图接图片模型 |
| 发布前质检 | 违禁词、敏感词、平台规则自查 |
| 数据与诊断 | 内容诊断、账号体检、日报/周报 |
| 变现 | 选题到转化的路径、话术、报价参考 |
| 运营管理 | 发布计划、素材库、客户/项目台账 |

配套的对外页面：

| 页面 | 用途 |
|---|---|
| `index.html` | 工作台本体（激活后使用） |
| `intro.html` | 产品说明书：是什么、有什么、多少钱 |
| `partner.html` | 星火合伙人计划（渠道政策、收益、分工） |
| `enterprise.html` | 企业版与品牌授权（多席位、独立部署、常见问题） |
| `seller.html` | 卖家后台：客户台账、授权码、渠道 |
| `agent.html` | 渠道后台：我的客户、返点记录 |
| `hub.html` / `products.html` | 多产品入口 |

---

## 目录结构

```
.
├── server.js            # Node 服务端：静态托管 + /verify /heartbeat /ai /api/*
├── index.html           # 工作台 SPA 壳
├── js/
│   ├── app.js           # 工作台主逻辑
│   ├── license.js       # 激活、心跳、API 基址、分享码
│   ├── pro-tools.js     # 专业工具
│   ├── cockpit.js       # 实况大屏
│   ├── skills.js        # 技能库
│   └── ...
├── css/styles.css
├── intro.html / partner.html / enterprise.html
├── seller.html / agent.html / hub.html / products.html
├── products/*.json      # 多产品配置（xhs / dy / xc）
├── sw.js                # Service Worker，缓存版本在这里
├── data/                # 运行数据（不入库，见下）
├── deploy/              # 自托管部署：systemd、Nginx、一键安装脚本
├── docs/                # 架构与部署说明
└── .github/workflows/   # CI：语法检查 + 敏感串扫描
```

`data/` 不入库，里面是运行态数据：`licenses.json`（授权码）、`seller/customers.json`（客户台账）、`seller/agents.json`（渠道）、`devices.json`（设备绑定）、`ai-*.json`、备份等。服务端读写都在这个目录，换机器时整目录带走即可。

---

## 服务端接口（摘）

| 接口 | 说明 |
|---|---|
| `POST /verify` | 激活码校验，返回会员档位与到期时间 |
| `POST /heartbeat` | 客户端心跳，校验设备 |
| `POST /ai` `/ai-image` `/ai-vision` | AI 代理（Key 只在服务端） |
| `GET /api/version` | 版本与 SW 缓存号 |
| `GET/POST /api/customers` | 卖家后台客户台账 |
| `GET/POST /api/agents` | 渠道后台：客户与返点 |
| `GET /api/products` | 多产品配置 |

详细说明见 [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md)，上线步骤见 [docs/DEPLOY.md](docs/DEPLOY.md)。

---

## 版本与更新

见 [CHANGELOG.md](CHANGELOG.md)。发版动作统一三步：改 `package.json` / `js/app.js` 版本号 → 改 `sw.js` 缓存号 → 提交并打 tag。

---

## 许可

Proprietary. 版权所有 © Crazy Friday，未经授权不得复制、分发或商用。
