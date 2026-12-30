# 架构说明

## 一句话

一个 Node 进程 + 一堆静态文件。`server.js` 既当静态服务器，也当业务 API；数据全部落在 `data/*.json`，没有数据库、没有构建步骤、没有第三方依赖。

## 进程模型

```
浏览器（SPA）
   │  HTML / JS / CSS / 图片
   ▼
Nginx（可选，本机 443 → 127.0.0.1:3000）
   │
   ▼
server.js  ── 静态文件（STATIC_ALLOW 白名单）
           ── /verify /heartbeat      授权校验
           ── /ai /ai-image /ai-vision AI 代理（Key 只在服务端）
           ── /api/customers /api/agents 卖家 & 渠道后台
           ── data/*.json            读写落盘
```

- 单进程、无依赖：`node server.js` 直接跑，方便装在便宜的小服务器上。
- 数据落盘：JSON 文件读写，`data/` 整目录即完整备份。
- 多产品：`products/*.json` 描述各产品（名称、主题色、入口、模块）；`xhs` 为主体，`dy`/`xc` 为扩展位。

## 前端结构

零构建。`index.html` 加载一组 `defer` 脚本，按顺序执行：

| 文件 | 职责 |
|---|---|
| `js/license.js` | 激活、心跳、API 基址解析（`window.CF_API_BASE` → 默认同源）、分享码 |
| `js/app.js` | 工作台主体：路由、模块渲染、状态 |
| `js/pro-tools.js` | 专业工具（拆解、生成、诊断） |
| `js/cockpit.js` | 实况大屏 |
| `js/skills.js` | 技能库 |
| `js/upgrade.js` | 升级与授权引导 |
| `js/data.js` | 静态数据表 |
| `sw.js` | Service Worker，缓存名带版本号（`xhs-wb-v137`） |

约定：

- 版本号三处同步：`package.json.version`、`js/app.js` 的 `VERSION.app`、`/api/version`（读取前者）。
- 发版必须改 `sw.js` 缓存名，否则老客户端不更新。
- 任何站内链接走 `withSharecode()` 包装；自托管域名下分享码为空，链接保持干净。

## 授权模型

```
客户拿到激活码
   → POST /verify { code, deviceId }
   → 服务端查 data/licenses.json：档位、到期时间、绑定设备
   → 返回 token，前端写 localStorage
   → 之后每次打开 POST /heartbeat 续期/校验
```

档位：年度会员（499）、定制版（3,980）、机构/企业版（39,800，多席位）。设备变更/换机在卖家后台处理。

## 对外页面

| 页面 | 定位 | 维护要点 |
|---|---|---|
| `intro.html` | 产品说明书：是什么、8 大模块、流水线、三档价格 | 模块/价格调整时同步 |
| `partner.html` | 星火合伙人计划：三档渠道、收益表、分工、未来方向 | 渠道政策调整时同步 |
| `enterprise.html` | 企业版与品牌授权：四种买法、席位、调价规则、隐私、规划、15 问 | 调价/授权规则调整时同步 |

三页都自包含 CSS（不依赖外部），并带互相跳转的入口。

## 关于数据

`data/` 下常见文件：

| 文件 | 内容 |
|---|---|
| `licenses.json` | 授权码 → { 档位, 到期, 设备, 备注 } |
| `seller/customers.json` | 客户台账（渠道归属、成交、返点） |
| `seller/agents.json` | 渠道/代理 |
| `devices.json` | 设备绑定与心跳 |
| `ai-config.json` | AI 服务配置（服务端） |
| `backup-*.json` | 每日备份 |

都在 `.gitignore` 中，不进仓库。备份=打包 `data/`。
