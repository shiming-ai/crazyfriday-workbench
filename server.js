/**
 * ============================================================
 * Crazy Friday. 小红书AI运营工作台 · 一体托管服务
 * ============================================================
 * 同时提供：① 工作台静态页面  ② 激活码云端授权 API（自托管）  ③ AI 大模型代理（DeepSeek）
 * 数据持久化到 data/licenses.json（含每日备份），/data/* 对公网隐藏。
 *
 * API 接口（与 cloud-worker.js 完全兼容，可无缝切换回 Cloudflare）：
 *   GET  /ping                              → 连通性测试
 *   POST /verify   {code, uid}              → 校验激活码（客户工作台，无需密钥）
 *   POST /heartbeat {code, uid}             → 使用统计心跳（客户工作台，无需密钥）
 *   POST /issue    {secret, code, uid, expireAt, plan} → 登记激活码（卖家后台）
 *   POST /revoke   {secret, code}           → 吊销激活码（停用客户，即时生效）
 *   POST /unrevoke {secret, code}           → 重新启用
 *   POST /usage    {secret}                 → 全部激活码使用统计（卖家后台）
 *   GET  /status   ?secret=xxx              → 码表查询
 *   POST /ai       {code, uid, prompt, system} → AI 生成（尊享版客户，服务端调 DeepSeek，Key 不落地客户端）
 *   POST /ai-config {secret, apiKey}        → 卖家配置 DeepSeek API Key
 *   GET  /ai-status ?secret=xxx             → AI 服务配置状态
 * ============================================================
 */
'use strict';
const http = require('http');
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');
const crypto = require('crypto');

const ROOT = __dirname;
const DATA_DIR = path.join(ROOT, 'data');
const DATA_FILE = path.join(DATA_DIR, 'licenses.json');
const SELLER_SECRET = process.env.SELLER_SECRET || 'Cf26xhs8!@L1c3nse';

/* V7.9.3 进程级兜底：Node 15+ 里一个没被 catch 的 Promise 异常就直接杀进程。
   后台定时任务（热点/日报/机会）里任何一次上游超时没人接，就能让十几个付费客户
   同时 502，而且没有任何提示。这里记日志、不退出，让服务继续跑。 */
process.on('unhandledRejection', function(e){
  try{ console.error('[未捕获 Promise]', (e && (e.stack || e.message)) || e); }catch(_){}
});
process.on('uncaughtException', function(e){
  try{ console.error('[未捕获异常]', (e && (e.stack || e.message)) || e); }catch(_){}
});

/* ---------- 数据层（文件持久化 + 每日备份 + 多产品隔离 V6.13） ----------
 * 默认产品 = 无 ?p 参数（即 xhs 小红书工作台，保持原行为完全不变）
 * 其他产品：?p=dy 等 → 独立数据目录 data/<产品ID>/licenses.json（物理隔离）
 */
let db = {};
const productDbs = {};
/* ===== V6.15 数据自愈层（三保险） =====
 * ① 双写：每次写库同时更新 data/safety/latest.json 实时镜像（全产品汇总）
 * ② 自愈：启动时主库文件丢失/为空 → 自动从安全镜像恢复
 * ③ 快照：每 6 小时检查生成当日全产品快照 snapshot-<date>.json，保留 30 天
 * 目的：即使线上 licenses.json 被意外清空/损坏，服务也能自己恢复或从镜像找回 */
const SAFETY_DIR = path.join(DATA_DIR, 'safety');
function collectAllData(){
  const out = {};
  try { out.xhs = JSON.parse(fs.readFileSync(DATA_FILE, 'utf8')) || {}; } catch (e) { out.xhs = {}; }
  try {
    const pdir = path.join(ROOT, 'products');
    for (const f of fs.readdirSync(pdir)) {
      if (!f.endsWith('.json')) continue;
      let cfg = null;
      try { cfg = JSON.parse(fs.readFileSync(path.join(pdir, f), 'utf8')); } catch (e) { cfg = null; }
      if (!cfg || !cfg.id || cfg.id === 'xhs') continue;
      try { out[cfg.id] = JSON.parse(fs.readFileSync(path.join(DATA_DIR, cfg.id, 'licenses.json'), 'utf8')) || {}; } catch (e) { out[cfg.id] = {}; }
    }
  } catch (e) {}
  return out;
}
function mirrorToSafety(){
  try {
    if (!fs.existsSync(SAFETY_DIR)) fs.mkdirSync(SAFETY_DIR, { recursive: true });
    fs.writeFileSync(path.join(SAFETY_DIR, 'latest.json'), JSON.stringify({ _meta: { updatedAt: new Date().toISOString() }, ...collectAllData() }));
  } catch (e) {}
}

/* ================= V6.33 设备绑定：客户换设备/清缓存后免输激活码 =================
 * 背景：激活记录只存在浏览器 localStorage，微信内置浏览器 / iOS Safari 会自动清理，
 * 导致已付费客户被踢回激活门要求重新输码 —— 这是客户投诉最集中的问题。
 * 方案：激活码首次成功校验后，把「设备指纹 → 激活码」记在服务端；
 * 之后同一设备打开链接时静默找回，用户全程无感。
 * 安全：一个指纹只绑定最近一个激活码；找回只在本地无激活记录时触发；
 * 风险等同于激活码本身（激活码本来就明文存在客户端），不引入新的泄露面。
 */
function deviceFile(p){
  const pid = (!p || p === 'xhs') ? 'xhs' : p;
  return path.join(pid === 'xhs' ? DATA_DIR : path.join(DATA_DIR, pid), 'devices.json');
}
function readDevices(p){
  try { return JSON.parse(fs.readFileSync(deviceFile(p), 'utf8')) || {}; }
  catch (e) { return {}; }
}
function writeDevices(p, obj){
  try {
    const f = deviceFile(p);
    const dir = path.dirname(f);
    if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(f + '.tmp', JSON.stringify(obj));
    fs.renameSync(f + '.tmp', f);
  } catch (e) { console.error('[devices] persist error', e); }
}
function bindDevice(p, fp, code, uid, expireAt){
  if (!fp || !code) return;
  try {
    const devs = readDevices(p);
    devs[fp] = { code, uid: uid || '', expireAt: expireAt || '', at: new Date().toISOString() };
    // 单设备只保留最近绑定，控制文件体积
    const keys = Object.keys(devs);
    if (keys.length > 5000) {
      keys.sort((a, b) => String(devs[a].at || '').localeCompare(String(devs[b].at || '')));
      keys.slice(0, keys.length - 5000).forEach(k => delete devs[k]);
    }
    writeDevices(p, devs);
  } catch (e) {}
}
function readSafetyMirror(){
  try { return JSON.parse(fs.readFileSync(path.join(SAFETY_DIR, 'latest.json'), 'utf8')) || null; }
  catch (e) { return null; }
}
function dailySnapshot(){
  try {
    if (!fs.existsSync(SAFETY_DIR)) fs.mkdirSync(SAFETY_DIR, { recursive: true });
    const snapFile = path.join(SAFETY_DIR, 'snapshot-' + todayStr() + '.json');
    if (fs.existsSync(snapFile)) return; // 当天已有快照
    fs.writeFileSync(snapFile, JSON.stringify({ _meta: { updatedAt: new Date().toISOString() }, ...collectAllData() }));
    const snaps = fs.readdirSync(SAFETY_DIR).filter(f => f.startsWith('snapshot-')).sort();
    while (snaps.length > 30) fs.unlinkSync(path.join(SAFETY_DIR, snaps.shift()));
    console.log('[safety] 当日全产品快照已生成', todayStr());
  } catch (e) {}
}
function load() {
  try { db = JSON.parse(fs.readFileSync(DATA_FILE, 'utf8')) || {}; }
  catch (e) { db = {}; }
  // 自愈①：主库为空/损坏 → 从安全镜像恢复
  if (!db || Object.keys(db).length === 0) {
    const mirror = readSafetyMirror();
    if (mirror && mirror.xhs && Object.keys(mirror.xhs).length > 0) {
      db = mirror.xhs;
      try { fs.writeFileSync(DATA_FILE, JSON.stringify(db)); } catch (e) {}
      console.log('[safety] 主库为空，已从安全镜像恢复 xhs ' + Object.keys(db).length + ' 条');
    }
  }
}
function loadProductDb(p){
  try { return JSON.parse(fs.readFileSync(path.join(DATA_DIR, p, 'licenses.json'), 'utf8')) || {}; }
  catch (e) {
    // 自愈②：产品主库缺失 → 从安全镜像恢复
    const mirror = readSafetyMirror();
    if (mirror && mirror[p] && Object.keys(mirror[p]).length > 0) {
      try {
        fs.mkdirSync(path.join(DATA_DIR, p), { recursive: true });
        fs.writeFileSync(path.join(DATA_DIR, p, 'licenses.json'), JSON.stringify(mirror[p]));
      } catch (e2) {}
      return mirror[p];
    }
    return {};
  }
}
/* V6.14 修复：productDb 只读，绝不改写全局 db。
 * 此前 `db = productDb(p)` 会把全局 db 指向其它产品对象，导致跨产品数据串写。
 * 现在返回稳定的产品缓存对象（xhs 即全局 db，其它产品独立缓存），
 * 路由层用局部变量 pdb 操作，互不污染。 */
function productDb(p){
  const pid = (!p || p === 'xhs') ? 'xhs' : p;
  if(!productDbs[pid]){
    productDbs[pid] = (pid === 'xhs') ? db : loadProductDb(pid);
    if(pid !== 'xhs') productDbs[pid].__p = pid;
  }
  return productDbs[pid];
}
function getLicIn(pdb, code){
  if(!code) return null;
  if(pdb[code]) return pdb[code];                       // 常规：key=激活码
  for(const k in pdb){                                  // 兼容：记录内 code 字段匹配
    if(k === '__p') continue;
    const v = pdb[k];
    if(v && v.code === code) return v;
  }
  return null;
}
function persistDb(pdb) {
  try {
    const p = pdb.__p || '';
    const dir = p ? path.join(DATA_DIR, p) : DATA_DIR;
    const file = p ? path.join(dir, 'licenses.json') : DATA_FILE;
    if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
    const saved = Object.assign({}, pdb); delete saved.__p;
    const today = todayStr();
    const bak = path.join(dir, 'backup-' + today + '.json');
    if (!fs.existsSync(bak)) fs.writeFileSync(bak, JSON.stringify(saved, null, 2));
    const tmp = file + '.tmp';
    fs.writeFileSync(tmp, JSON.stringify(saved));
    fs.renameSync(tmp, file);
    try { const baks = fs.readdirSync(dir).filter(f => f.startsWith('backup-')).sort(); while (baks.length > 14) fs.unlinkSync(path.join(dir, baks.shift())); } catch(e){}
    mirrorToSafety(); // V6.15 双写：每次写库同步更新实时安全镜像
  } catch (e) { console.error('[db] persist error', e); }
}
function persist(){ persistDb(db); }
function getLic(code) { return db[code] || null; }
function productConfig(p){
  try { return JSON.parse(fs.readFileSync(path.join(ROOT, 'products', (p||'xhs') + '.json'), 'utf8')) || null; }
  catch (e) { return null; }
}
function todayStr() {
  const d = new Date();
  const p = n => String(n).padStart(2, '0');
  return d.getFullYear() + '-' + p(d.getMonth() + 1) + '-' + p(d.getDate());
}
function addDaysStr(n) {
  const d = new Date(); d.setDate(d.getDate() + n);
  const p = x => String(x).padStart(2, '0');
  return d.getFullYear() + '-' + p(d.getMonth() + 1) + '-' + p(d.getDate());
}

/* ---------- AI 大模型代理（DeepSeek） ---------- */
const AI_CONFIG_FILE = path.join(DATA_DIR, 'ai-config.json');
const AI_MODEL_MAIN = 'deepseek-chat';     // V6.62 修正：只使用 DeepSeek 官方确认存在的模型名。
                                           // 此前写 'deepseek-v4-flash'（非官方模型名），一旦主模型报错会静默降级，
                                           // 用户看到的是"服务不可达"，排查困难。
const AI_MODEL_FALLBACK = 'deepseek-reasoner'; // 兜底：推理更强的模型（官方存在）
let aiCfg = {};
let balCache = { at: 0, data: null };   // V6.75 AI 余额缓存（5 分钟）
function loadAiCfg(){ try { aiCfg = JSON.parse(fs.readFileSync(AI_CONFIG_FILE, 'utf8')) || {}; } catch (e) { aiCfg = {}; } }
function saveAiCfg(){ try { if(!fs.existsSync(DATA_DIR)) fs.mkdirSync(DATA_DIR, {recursive:true}); fs.writeFileSync(AI_CONFIG_FILE, JSON.stringify(aiCfg)); } catch(e){} }
/* V6.62 多供应商支持：客户可自填不同厂商的 Key（都兼容 OpenAI 协议），各自独立 baseUrl/模型。
   provider 由前端传参（body.provider），缺省 deepseek（保持老客户 100% 不变）。 */
/* vision：该厂商的图片理解模型（用于「截图识数」）。空数组 = 该厂商不支持看图。
   V7.7 新增：智谱 GLM-4V-Flash 官方免费，一把智谱 Key 同时覆盖文本 + 视觉，
   这是「客户截个图就自动填数据」能零成本跑起来的前提。 */
const AI_PROVIDERS = {
  deepseek:  { name:'DeepSeek',        base:'https://api.deepseek.com/v1',              models:['deepseek-chat','deepseek-reasoner'], vision:[] },
  siliconflow:{ name:'硅基流动',        base:'https://api.siliconflow.cn/v1',            models:['Qwen/Qwen2.5-7B-Instruct','THUDM/glm-4-9b-chat'], vision:['Qwen/Qwen2.5-VL-72B-Instruct','Qwen/Qwen2.5-VL-7B-Instruct'] },
  dashscope: { name:'通义千问(阿里云)',  base:'https://dashscope.aliyuncs.com/compatible-mode/v1', models:['qwen-plus','qwen-turbo'], vision:['qwen-vl-plus'] },
  moonshot:  { name:'Kimi(月之暗面)',   base:'https://api.moonshot.cn/v1',              models:['moonshot-v1-8k'], vision:['moonshot-v1-8k-vision-preview'] },
  zhipu:     { name:'智谱GLM',          base:'https://open.bigmodel.cn/api/paas/v4',    models:['glm-4-flash','glm-4-air'], vision:['glm-4v-flash','glm-4.1v-thinking-flash'] },
  custom:    { name:'自定义(OpenAI兼容)',base:'',                                      models:[], vision:[] }
};
function aiProviderOf(p){ return AI_PROVIDERS[p] || AI_PROVIDERS.deepseek; }

/* ==========================================================================
   V7.4 零成本通道（免费降级链）
   --------------------------------------------------------------------------
   背景：卖家统一 Key 一旦余额为 0，全站 AI 直接瘫，卖家被迫反复充值。
   事实：智谱 GLM-4-Flash 是官方**长期免费**（100 万 token/天、128K 上下文），
         硅基流动 9B 以下模型永久免费，两家都兼容 OpenAI 协议。
   做法：主通道（DeepSeek）不可用 → 自动落到免费链 → 全挂才报错。
        客户完全无感；卖家配一次免费 Key，之后不必再充钱。
   约束：客户自填 Key 的路径**一行不改**（花他自己的钱，行为与 V6.62 一致）。
   ========================================================================== */
const MAIN_COOL_MS = 30 * 60 * 1000;   // 主通道挂了之后，多久不再优先尝试
let _mainDownAt = 0;                    // 主通道最近一次「余额不足/不可用」时间
let _freeUse = { date:'', n:0 };        // 免费通道当日调用量（给卖家看消耗）

/* 卖家配置的免费链（data/ai-config.json → freeChain） */
function freeChain(){
  const arr = Array.isArray(aiCfg.freeChain) ? aiCfg.freeChain : [];
  const out = [];
  for (const x of arr) {
    if (!x || !x.apiKey || !x.provider) continue;
    const pr = AI_PROVIDERS[x.provider] || {};
    out.push({
      name: x.name || pr.name || x.provider,
      provider: x.provider,
      key: x.apiKey,
      endpoint: aiUrlOf(x.provider, x.base || ''),
      models: [x.model || (pr.models && pr.models[0]) || AI_MODEL_MAIN],
      free: true
    });
  }
  return out;
}

/* 「平台通道可用」= 有主通道 Key，或者有免费链。
   以前所有判断都写死 aiCfg.apiKey，导致卖家只配免费链时全站仍判定"未配置"。 */
function platformAiReady(){ return !!aiCfg.apiKey || freeChain().length > 0; }

/* ==========================================================================
   V7.7 视觉通道 —— 「截个图，它自己填」
   --------------------------------------------------------------------------
   为什么单独一条链：视觉模型和文本模型不是同一批。DeepSeek 没有视觉能力，
   所以不能复用文本那条路由，否则卖家配了 DeepSeek 也照样识别不了截图。
   排序与文本一致：客户自填 Key → 只走他自己（花他的钱）；
                  平台侧 → 免费链优先，主通道兜底。
   关键事实：智谱一把 Key 同时能跑 glm-4-flash（文本，免费）和
            glm-4v-flash（视觉，官方免费），一套配置覆盖两种能力。
   ========================================================================== */
function visionRoutes(custKey, custProvider, custBase){
  const out = [];
  if (custKey) {
    const pr = aiProviderOf(custProvider);
    out.push({
      name: (pr.name || '自填') + ' · 视觉',
      key: custKey,
      endpoint: aiUrlOf(custProvider, custBase),
      models: (pr.vision && pr.vision.length) ? [pr.vision[0]] : ['Qwen/Qwen2.5-VL-72B-Instruct'],
      free: false
    });
    return out;   // 自付不兜底：绝不偷偷花卖家的钱
  }
  for (const fc of freeChain()) {
    const pr = AI_PROVIDERS[fc.provider] || {};
    if (!(pr.vision && pr.vision.length)) continue;   // 该厂商没有视觉模型，跳过
    out.push({ name: fc.name + ' · 视觉', key: fc.key, endpoint: fc.endpoint, models: [pr.vision[0]], free: true });
  }
  /* 主通道目前固定 DeepSeek（无视觉），这块留空是有意的：
     将来主通道换成带视觉能力的厂商，这里自动生效，不用再改一遍。 */
  return out;
}
function visionReady(){
  return visionRoutes('', '', '').length > 0 || freeChain().length > 0;
}

async function visionChat(imgs, prompt, routes, maxTokens, selfKey){
  let lastErr = null, triedFree = false;
  for (const rt of routes) {
    if (rt.free) triedFree = true;
    for (const mdl of rt.models) {
      try {
        const r = await fetch(rt.endpoint, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'Authorization': 'Bearer ' + rt.key },
          body: JSON.stringify({
            model: mdl,
            messages: [{
              role: 'user',
              content: [
                ...imgs.map(function(u){ return { type:'image_url', image_url:{ url: String(u) } }; }),
                { type: 'text', text: String(prompt || '') }
              ]
            }],
            max_tokens: maxTokens || 1200,
            /* 识数要「照抄」，不要发挥。温度调低，避免模型自己编数字。 */
            temperature: 0.1
          })
        });
        const j = await r.json();
        if (j.error) {
          const m = String(j.error.message || (typeof j.error === 'string' ? j.error : ''));
          if (/insufficient\s*balance|balance|余额|欠费|quota/i.test(m)) {
            lastErr = new Error(rt.free ? '免费视觉通道限流' : _balMsg(!!selfKey));
            continue;
          }
          if (/invalid\s*api\s*key|authentication|unauthorized|401|令牌|验证不正确|身份验证失败|实名|forbidden|403/i.test(m)) {
            lastErr = new Error(_authMsg(!!selfKey, m)); continue;
          }
          if (/model|not\s*found|不存在/i.test(m)) { lastErr = new Error('视觉模型不可用：' + m); continue; }
          lastErr = new Error(m || '视觉模型异常'); continue;
        }
        const text = (j.choices && j.choices[0] && j.choices[0].message && j.choices[0].message.content) || '';
        if (!text) { lastErr = new Error('视觉模型未返回内容'); continue; }
        if (rt.free) _freeTick();
        return text.trim();
      } catch (e) { lastErr = e; }
    }
  }
  throw _finalErr(lastErr, triedFree, !!selfKey);
}

function _freeTick(){
  const d = new Date().toISOString().slice(0,10);
  if (_freeUse.date !== d) _freeUse = { date: d, n: 0 };
  _freeUse.n++;
}

/* ==========================================================================
   V7.5 成本账本 + 短期缓存 + 预算闸 —— 「偶尔充一次，能用很久」
   --------------------------------------------------------------------------
   卖家原话：「别每次都是我充钱啊」「我偶尔充值点」。
   以前钱花在哪完全看不见，只能凭感觉充。真实消耗有三块：
     ① 后台自动任务：热点每 2 小时一轮（12 次/天）+ 日报/机会/锦囊，
        即使一个客户都没打开也在烧（最冤的一块）
     ② 客户每点一次 AI 写一次
     ③ 客户点「换一批」重跑同一段 prompt（重复烧）
   四招压下来，客户完全无感：
     A. 自动任务优先走免费通道（智谱 GLM-4-Flash 免费）→ 这块成本直接归零
     B. 无人访问不生成：去掉 5 分钟定时器里的自动生成，改为客户打开时才生成
     C. 短缓存：同一段 system+prompt 5 分钟内复用一次（跨客户共享，通用问题直接命中）
     D. 每日总额上限 + 余额见底自动降级 → 再也不会「钱烧完、全站瘫、客户投诉」
   红线：客户每日 30 次配额一次不减、客户自填 Key 路径不动、授权与数据不碰。
   ========================================================================== */
const AI_USAGE_FILE = path.join(DATA_DIR, 'ai-usage.json');
let aiUsage = { days: {} };
let _usageDirty = false, _usageTimer = null;
function loadAiUsage(){
  try {
    const j = JSON.parse(fs.readFileSync(AI_USAGE_FILE, 'utf8'));
    if (j && j.days && typeof j.days === 'object') aiUsage = j;
  } catch (e) { aiUsage = { days: {} }; }
}
function _saveUsageSoon(){
  _usageDirty = true;
  if (_usageTimer) return;
  _usageTimer = setTimeout(function(){
    _usageTimer = null;
    if (!_usageDirty) return;
    _usageDirty = false;
    try { if(!fs.existsSync(DATA_DIR)) fs.mkdirSync(DATA_DIR, {recursive:true}); fs.writeFileSync(AI_USAGE_FILE, JSON.stringify(aiUsage)); } catch (e) {}
  }, 2000);
  if (_usageTimer.unref) _usageTimer.unref();
}
function _dayRec(){
  const d = todayStr();
  if (!aiUsage.days[d]) aiUsage.days[d] = { total:0, main:0, free:0, cache:0, cost:0, self:0, selfCost:0, byCode:{}, byKind:{}, selfByCode:{} };
  const r = aiUsage.days[d];
  if (!r.byCode) r.byCode = {};
  if (!r.byKind) r.byKind = {};
  /* V7.6：客户自付（自填 Key）单独记账 —— 这部分不是卖家的账单，不能混进 cost */
  if (!r.selfByCode) r.selfByCode = {};
  return r;
}
/* DeepSeek 官方价（元/百万 token）：输入 2、输出 8。用于估算量级，不做账务精度 */
const AI_PRICE_IN = 2 / 1e6, AI_PRICE_OUT = 8 / 1e6;
function estCost(messages, outText){
  let inC = 0;
  try { for (const m of (messages || [])) inC += String((m && m.content) || '').length; } catch (e) {}
  const inTok = Math.ceil(inC * 0.75);
  const outTok = Math.ceil(String(outText || '').length * 0.75);
  return inTok * AI_PRICE_IN + outTok * AI_PRICE_OUT;
}
/* route: main（花钱）/ free（免费通道）/ cache（命中缓存，0 成本）
   V7.6 isSelf：客户自填 Key = 客户自己掏钱。
   → 次数照记（好让卖家知道这位客户在活跃），但**成本不进卖家账面**，
     否则卖家会看着一个虚高的数字以为自己被烧了钱。 */
function usageTick(kind, code, route, cost, isSelf){
  const r = _dayRec();
  r.total++;
  r[route] = (r[route] || 0) + 1;
  if (kind) r.byKind[kind] = (r.byKind[kind] || 0) + 1;
  if (isSelf) {
    r.self = (r.self || 0) + 1;
    r.selfCost = Math.round(((r.selfCost || 0) + (Number(cost) || 0)) * 100000) / 100000;
    if (code) r.selfByCode[code] = (r.selfByCode[code] || 0) + 1;
  } else {
    r.cost = Math.round(((r.cost || 0) + (Number(cost) || 0)) * 100000) / 100000;
    if (code) r.byCode[code] = (r.byCode[code] || 0) + 1;
  }
  const keys = Object.keys(aiUsage.days).sort();
  while (keys.length > 60) { delete aiUsage.days[keys.shift()]; }
  _saveUsageSoon();
}
/* 今日预算剩余（次数）。0 = 不限 */
function aiBudgetLeft(){
  const cap = Number(aiCfg.dailyCap || 0);
  if (!(cap > 0)) return Infinity;
  const r = aiUsage.days[todayStr()];
  return cap - (r ? Number(r.total || 0) : 0);
}
function todayUsage(){
  const r = aiUsage.days[todayStr()] || {};
  return {
    date: todayStr(),
    total: Number(r.total || 0), main: Number(r.main || 0), free: Number(r.free || 0),
    cache: Number(r.cache || 0), cost: Math.round(Number(r.cost || 0) * 10000) / 10000,
    self: Number(r.self || 0), selfCost: Math.round(Number(r.selfCost || 0) * 10000) / 10000,
    byKind: r.byKind || {}, byCode: r.byCode || {}, selfByCode: r.selfByCode || {}
  };
}

/* --- 短期缓存：同一 system+prompt 5 分钟内只认一次，第二次强制穿透 ---
   「只能命中一次」是刻意的：客户点「换一批」必须拿到新内容，
   但如果只是刷新页面/重复请求/多个客户问同一个通用问题，就不必再花一次钱。 */
const AI_CACHE_TTL = 5 * 60 * 1000;
const AI_CACHE_MAX = 400;
const aiCache = new Map();
function _cacheKey(messages, model){
  try {
    let s = String(model || '') + '|';
    for (const m of (messages || [])) s += (m && m.role) + ':' + String((m && m.content) || '').slice(0, 4000) + '\n';
    return crypto.createHash('sha1').update(s).digest('hex');
  } catch (e) { return ''; }
}
function cacheGet(k){
  if (!k) return null;
  const it = aiCache.get(k);
  if (!it) return null;
  if (Date.now() - it.at > AI_CACHE_TTL || it.used >= 1) { aiCache.delete(k); return null; }
  it.used++;
  return it.text;
}
function cacheSet(k, text){
  if (!k || !text || String(text).length < 40) return;   // 太短没复用价值
  aiCache.set(k, { at: Date.now(), text: text, used: 0 });
  if (aiCache.size > AI_CACHE_MAX) {
    const first = aiCache.keys().next().value;
    aiCache.delete(first);
  }
}
/* 余额见底自动降级：低于阈值就把免费链提到最前，客户照常能用（模型弱一点但不断服）。
   这是「再也不会因为没充钱而全站瘫」的兜底 —— 有免费链才降级，没链降级等于全挂。 */
let _lowBalOn = false;
function noteBalance(bal){
  const th = Number(aiCfg.lowBal || 5);
  if (!(th > 0)) return;
  const b = Number(bal);
  if (!isFinite(b)) return;
  if (b < th && !_lowBalOn) {
    _lowBalOn = true;
    if (freeChain().length) _mainDownAt = Date.now();
  } else if (b >= th * 2 && _lowBalOn) {
    _lowBalOn = false;
  }
}

/* 本次调用可用的通道序列：
   - 客户自填 Key → 只有他自己那一条（永不偷偷用卖家的额度）
   - 卖家统一 Key → 冷却期内：免费链在前、主通道兜底；否则主通道在前 */
function aiRoutes(selfKey, provider, customBase, key, opts){
  const pr = aiProviderOf(provider);
  const main = {
    name: pr.name || '主通道',
    key: key,
    endpoint: aiUrlOf(provider, customBase),
    models: selfKey
      ? (pr.models.length ? pr.models.slice(0,2) : [AI_MODEL_MAIN])
      : [AI_MODEL_MAIN, AI_MODEL_FALLBACK],
    free: false
  };
  if (selfKey) return [main];
  const fc = freeChain();
  // 没有主通道 Key（只配了免费链）时，别塞一条 key 为空的 main 进去白跑一轮
  const mainList = key ? [main] : [];
  const cooling = (Date.now() - _mainDownAt) < MAIN_COOL_MS;
  /* V7.5：后台自动任务（热点/日报/机会/锦囊）传 preferFree —— 这些内容模板化，
     免费模型完全够用，没必要花卖家的钱。客户主动点的交互仍走主通道（质量优先）。 */
  const preferFree = !!(opts && opts.preferFree) && !!(aiCfg.bgFree !== false);
  return (cooling || preferFree) ? fc.concat(mainList) : mainList.concat(fc);
}

/* 错误文案：平台通道绝不把锅甩给客户（V7.3 修过的坑，别退回去）
   V7.5：平台通道的文案里**不能出现「你自己/填入 Key」**——
   license.js 用「你填写/你自己」判断"是不是客户自己的 Key 出错"，
   出现这些词会让平台侧失败被误判成客户问题，于是不给兜底示例、直接红字罢工。 */
function _balMsg(selfKey){
  if (selfKey) return '你的 API Key 账户余额不足，请到对应服务商充值后重试';
  return 'AI 额度暂时用完了（明天 0 点自动恢复）。急着用，微信找我，我这边加一下。';
}
function _keyMsg(selfKey){
  if (selfKey) return '你填写的 API Key 无效或已失效，请检查后重新保存';
  return 'AI Key 无效或已失效，请检查当前填写的 API Key';
}
/* V7.10 认证类错误分诊。
   以前所有 401 都翻成一句「Key 无效或已失效」——客户不知道是没实名、
   复制少了半截、还是账户被停用，只能来微信问卖家。现在按上游原文分六类，
   每类都给一句"接下来干什么"。 */
function aiErrDiag(raw){
  const m = String(raw || '');
  if (/实名|real.?name|未完成认证|身份认证未完成/i.test(m))
    return { code:'REALNAME', what:'还差实名认证这一步（Key 本身是好的）', fix:'去服务商后台 → 右上角头像 → 实名认证，1 分钟出结果；认证完 Key 不用换，直接回来重试' };
  if (/停用|禁用|冻结|disabled|inactive|suspend/i.test(m))
    return { code:'DISABLED', what:'被停用了（换了设备或触发了风控）', fix:'回服务商后台新建一把 Key，再粘过来' };
  if (/permission|forbidden|无权|权限|403/i.test(m))
    return { code:'NOPERM', what:'没有调用这个模型的权限', fix:'在服务商后台开通该模型，或换智谱 GLM-4-Flash（免费）' };
  if (/balance|余额|欠费|insufficient|quota|额度/i.test(m))
    return { code:'BALANCE', what:'对应账户的余额或免费额度用完了', fix:'去服务商后台充值，或换智谱 GLM-4-Flash（长期免费）' };
  if (/rate|too\s*many|429|频繁|限流/i.test(m))
    return { code:'RATE', what:'刚才请求太多被限流了', fix:'等 1 分钟再试，一般自己会恢复' };
  /* 智谱用假 Key 实测返回的是 code 1000「身份验证失败。」——「Key 错了」和
     「没实名」上游给的是同一句话，分不出来。所以两句都让客户查，按概率排序。 */
  return { code:'BADKEY', what:'没通过服务商的身份验证（可能是没实名，也可能没复制全）', fix:'按顺序查两件事：① 服务商后台右上角头像 → 实名认证，是不是还没做（没做的话 Key 再新也调不通）② 回密钥页点「复制」按钮重新复制一次，别手动框选' };
}
/* 客户自填 Key 的认证失败文案：说清"哪里不对 + 下一步"，不甩一句"无效" */
function _authMsg(selfKey, raw){
  if (!selfKey) return _keyMsg(false);
  const d = aiErrDiag(raw);
  return '你填写的 API Key ' + d.what + '。' + d.fix;
}
/* 全部通道都失败时的最终文案：说人话、给出口 */
function _finalErr(lastErr, triedFree, selfKey){
  const m = lastErr ? String(lastErr.message || '') : '';
  if (triedFree && !selfKey){
    if (/余额|Balance/i.test(m))
      return new Error('AI 额度暂时用完了（明天 0 点自动恢复）。急着用，微信找我，我这边加一下。');
    /* 上游英文原文（rate limit exceeded / 429）不能直接甩给客户 */
    const why = /rate\s*limit|too\s*many|429|限流/i.test(m) ? '免费通道被限流' : '免费通道繁忙';
    return new Error('AI 助手这会儿忙不过来（' + why + '）。等几分钟再点一次，还不行就微信找我。');
  }
  return lastErr || new Error('AI 服务暂不可达，稍后再试');
}
/* 允许客户传自定义 base（仅 http(s)，防 SSRF 到内网/文件协议） */
function aiSafeBase(b){
  const s = String(b||'').trim(); if(!s) return '';
  if(!/^https?:\/\//i.test(s)) return '';
  if(/^https?:\/\/(localhost|127\.|0\.0\.0\.0|10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.|169\.254\.|\[?::1)/i.test(s)) return '';
  return s.replace(/\/$/,'');
}
function aiUrlOf(p, customBase){
  const cb = aiSafeBase(customBase);
  if(cb) return cb + (/\/chat\/completions$/.test(cb) ? '' : '/chat/completions');
  const pr = aiProviderOf(p);
  return (pr.base ? pr.base.replace(/\/$/,'') : 'https://api.deepseek.com/v1') + '/chat/completions';
}

/* 统一 AI 调用：优先指定模型，失败自动回退；返回文本或 throw。
   provider 支持多厂商；未指定时按 deepseek 处理（老行为完全一致）。 */
async function deepseekChat(messages, temp, maxTokens, apiKey, provider, customBase, opts){
  opts = opts || {};
  const kind = opts.kind || 'user';
  const code = opts.code || '';
  const key = apiKey || aiCfg.apiKey;
  const selfKey = !!apiKey && apiKey !== aiCfg.apiKey; // true = 客户自填 Key（花客户自己的钱）
  if(!key && (selfKey || !freeChain().length)) throw new Error('NO_KEY');

  /* V7.5 缓存：平台通道才能缓存（自填 Key 花客户自己的钱，不干预他的"换一批"） */
  const ck = selfKey ? '' : _cacheKey(messages, opts.model || '');
  if(ck && !opts.noCache){
    const hit = cacheGet(ck);
    if(hit){ usageTick(kind, code, 'cache', 0); return hit; }
  }

  const routes = aiRoutes(selfKey, provider, customBase, key, opts);
  let lastErr = null, triedFree = false;

  for(const rt of routes){
    if(rt.free) triedFree = true;
    for(const mdl of rt.models){
      try{
        const r = await fetch(rt.endpoint, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'Authorization': 'Bearer ' + rt.key },
          body: JSON.stringify({
            model: mdl,
            messages,
            temperature: temp || 0.8,
            max_tokens: maxTokens || 1500
          })
        });
        /* V7.10：不再假定响应一定是 JSON。有些网关 401 直接回 HTML，
           await r.json() 会抛 SyntaxError，最后客户看到的是 "Unexpected token"，
           比「Key 无效」更没用。 */
        let j = null;
        try { j = await r.json(); } catch(_e) { j = null; }
        if (!j) {
          if (r.status === 401 || r.status === 403) { lastErr = new Error(_authMsg(selfKey, '')); break; }
          lastErr = new Error('AI 服务返回 ' + r.status); continue;
        }
        if(j.error){
          const m = String(j.error.message || '');
          if(/insufficient\s*balance|balance|余额|欠费|quota/i.test(m)){
            if(rt.free){ lastErr = new Error('免费通道限流'); break; }   // 换下一条通道
            _mainDownAt = Date.now();                                    // 记冷却，免得每次白等
            lastErr = new Error(_balMsg(selfKey));
            break;
          }
          if(/invalid\s*api\s*key|authentication|unauthorized|401|令牌|验证不正确|身份验证失败|实名|forbidden|403|停用|disabled/i.test(m)){
            lastErr = new Error(_authMsg(selfKey, m)); break;
          }
          lastErr = new Error(m || 'AI 服务异常'); continue;
        }
        const text = (j.choices && j.choices[0] && j.choices[0].message && j.choices[0].message.content) || '';
        if(!text){ lastErr = new Error('AI 未返回内容'); continue; }
        if(rt.free){ _freeTick(); usageTick(kind, code, 'free', 0, false); }
        else usageTick(kind, code, 'main', estCost(messages, text), selfKey);
        if(ck && !opts.noCache) cacheSet(ck, text.trim());
        return text.trim();
      }catch(e){ lastErr = e; }
    }
  }
  throw _finalErr(lastErr, triedFree, selfKey);
}

/* V6.29 流式：逐 chunk 回调 onChunk(text)
   V7.5：加 opts（kind/code/preferFree）用于成本记账与自动任务走免费通道 */
async function deepseekStream(messages, temp, maxTokens, apiKey, onChunk, provider, customBase, opts){
  opts = opts || {};
  const kind = opts.kind || 'user';
  const code = opts.code || '';
  const key = apiKey || aiCfg.apiKey;
  const selfKey = !!apiKey && apiKey !== aiCfg.apiKey;
  if(!key && (selfKey || !freeChain().length)) throw new Error('NO_KEY');
  const routes = aiRoutes(selfKey, provider, customBase, key, opts);
  let lastErr = null, triedFree = false;

  for(const rt of routes){
    if(rt.free) triedFree = true;
    for(const mdl of rt.models){
      let got = false, acc = '';
      try{
        const r = await fetch(rt.endpoint, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'Authorization': 'Bearer ' + rt.key },
          body: JSON.stringify({
            model: mdl,
            messages,
            temperature: temp || 0.8,
            max_tokens: maxTokens || 1500,
            stream: true
          })
        });
        if(!r.body){ lastErr = new Error('无响应体'); continue; }
        // 流式下余额/Key 错误没有 body 事件，必须先读一次错误体
        if(!r.ok){
          let em = '';
          try{ const jj = await r.json(); em = (jj && jj.error && jj.error.message) || ''; }catch(_){}
          if(/insufficient\s*balance|balance|余额|欠费|quota/i.test(em)){
            if(rt.free){ lastErr = new Error('免费通道限流'); break; }
            _mainDownAt = Date.now();
            lastErr = new Error(_balMsg(selfKey));
            break;
          }
          if(/invalid\s*api\s*key|authentication|unauthorized|401|令牌|验证不正确|身份验证失败|实名|forbidden|403|停用|disabled/i.test(em) || r.status === 401 || r.status === 403){
            lastErr = new Error(_authMsg(selfKey, em)); break;
          }
          lastErr = new Error(em || ('AI 服务返回 ' + r.status)); continue;
        }
        const reader = r.body.getReader(); const dec = new TextDecoder();
        let buf = '';
        while(true){
          const {value, done} = await reader.read(); if(done) break;
          buf += dec.decode(value, {stream:true});
          let i;
          while((i = buf.indexOf('\n')) >= 0){
            const line = buf.slice(0, i).trim(); buf = buf.slice(i+1);
            if(!line.startsWith('data:')) continue;
            const payload = line.slice(5).trim();
            if(payload === '[DONE]'){
              if(rt.free){ _freeTick(); usageTick(kind, code, 'free', 0, false); }
              else usageTick(kind, code, 'main', estCost(messages, acc), selfKey);
              return;
            }
            try{
              const o = JSON.parse(payload);
              const delta = o.choices && o.choices[0] && o.choices[0].delta && o.choices[0].delta.content;
              if(delta){ got = true; acc += delta; onChunk(delta); }
            }catch(e){}
          }
        }
        // 已经吐过内容就不能再换通道了（前端会看到拼接乱码）
        if(got){
          if(rt.free){ _freeTick(); usageTick(kind, code, 'free', 0, false); }
          else usageTick(kind, code, 'main', estCost(messages, acc), selfKey);
          return;
        }
        lastErr = new Error('流式未返回内容');
      }catch(e){ lastErr = e; }
    }
  }
  throw _finalErr(lastErr, triedFree, selfKey);
}
const aiRate = new Map(); // 简单限流：每码每分钟 N 次
const aiCheckRate = new Map(); // V7.10 保存 Key 时的验证接口限流（每 IP 每分钟 8 次）
const hotForce = new Map(); // V6.63 热门「立即刷新」限流：每 IP 每分钟 3 次
let hotForceSeq = 0;        // 手动刷新递增计数（保证每次换一批新内容）
const aiDaily = new Map(); // 卖家统一 Key 模式的每日额度：code -> { date, count }
const AI_DAILY_QUOTA = 30;  // 每客户每天免费 AI 文案次数（用卖家统一 Key，客户零门槛开箱即用）
function aiDailyUsed(code){
  const t = todayStr();
  const rec = aiDaily.get(code);
  if(!rec || rec.date !== t){ aiDaily.set(code, { date: t, count: 0 }); return 0; }
  return rec.count;
}
function aiDailyInc(code){
  const t = todayStr();
  const rec = aiDaily.get(code);
  if(!rec || rec.date !== t) aiDaily.set(code, { date: t, count: 1 });
  else rec.count++;
}
/* V7.6 公费体验额度（每位客户每天几次）
 * 卖家后台可调：
 *   30  = 默认，跟老版本一致（客户零门槛，卖家兜底）
 *   100 = 配了免费通道时可以放开（不花钱）
 *   0   = 关闭公费，客户必须自己填 Key（用户量大、想彻底不掏钱时用）
 * 之所以做成配置而不是写死：卖家说「我也可以不用充，客户他自己充」，
 * 这句话得有个开关能落地，而不是靠改代码。 */
function guestQuota(){
  const v = aiCfg.guestQuota;
  if (v === undefined || v === null || v === '') return AI_DAILY_QUOTA;
  const n = Number(v);
  return (isFinite(n) && n >= 0) ? Math.floor(n) : AI_DAILY_QUOTA;
}

/* V6.48 体验版 AI 配额（演示账号也开放 AI，让客户第一次就感受到能力；但总量可控） */
const DEMO_AI_DAILY_QUOTA = 500;   // 全平台每天体验 AI 总次数上限（卖家成本可控）
const DEMO_AI_IP_DAILY   = 40;     // 同一 IP 每天最多体验次数（防刷）
const demoAi = { date:'', count:0, ips:{} };
function demoAiResetIfNewDay(){
  const t = todayStr();
  if(demoAi.date !== t){ demoAi.date = t; demoAi.count = 0; demoAi.ips = {}; }
}
function demoAiCanUse(ip){
  demoAiResetIfNewDay();
  if(demoAi.count >= DEMO_AI_DAILY_QUOTA) return { ok:false, reason:'今天体验人数较多，已用完全部体验额度。激活会员即可无限使用 👑' };
  if((demoAi.ips[ip]||0) >= DEMO_AI_IP_DAILY) return { ok:false, reason:'体验次数已达上限，激活会员即可无限使用 👑' };
  return { ok:true };
}
function demoAiMark(ip){
  demoAiResetIfNewDay();
  demoAi.count++;
  demoAi.ips[ip] = (demoAi.ips[ip]||0) + 1;
}

/* ============================================================
 * 每日热点自动生成（V6.4）
 *  - 客户打开工作台 → 拉 /hotdaily → 当天热点自动更新，无需任何手动操作
 *  - 有卖家 DeepSeek Key：AI 生成 12 条当日热点（真实感强）
 *  - 无 Key：内置规则模板按日期轮换兜底
 *  - 懒生成：请求时当天没有才生成；另加 6 小时定时兜底
 * ============================================================ */
const HOT_FILE = path.join(DATA_DIR, 'hotdaily.json');
const HOT_CATS = ['美妆','穿搭','数码','美食','旅行','健身','职场','情感','家居','学习','宠物'];
let hotDaily = null;

const HOT_TEMPLATES = [
  // —— 季节 / 节气 / 节点（按当前月份动态命中，下面 pickSeasonTemplates 会挑选）
  {title:'入秋第一波「氛围感穿搭」怎么搭？这 5 个公式直接抄', cat:'穿搭', hot:96, rising:true, brand:true, season:[9,10,11]},
  {title:'开学季文具红黑榜，这些真的别买', cat:'学习', hot:88, rising:true, brand:true, season:[8,9]},
  {title:'秋冬换季护肤清单：这一步 90% 的人做错了', cat:'美妆', hot:93, rising:true, brand:true, season:[9,10,11,12]},
  {title:'双十一提前囤货攻略：这些才是真便宜', cat:'生活', hot:95, rising:true, brand:true, season:[10,11]},
  {title:'秋冬养生茶合集：手脚冰凉的人一定要看', cat:'美食', hot:87, rising:true, brand:true, season:[10,11,12,1]},
  {title:'夏天防晒翻车图鉴：这 3 个坑千万别踩', cat:'美妆', hot:94, rising:true, brand:true, season:[6,7,8]},
  {title:'夏日续命冷饮 10 款，自己在家就能做', cat:'美食', hot:90, rising:true, brand:true, season:[6,7,8]},
  {title:'春季过敏自救指南：敏感肌必存', cat:'美妆', hot:89, rising:true, brand:true, season:[3,4,5]},
  {title:'年终总结模板合集：打工人直接抄', cat:'职场', hot:86, rising:false, brand:false, season:[12,1]},
  // —— 常青爆款池（不限季节）
  {title:'通勤早八救星｜10 分钟搞定的伪素颜妆教程', cat:'美妆', hot:94, rising:true, brand:true},
  {title:'空气炸锅 100 种吃法，懒人减脂餐天花板', cat:'美食', hot:92, rising:true, brand:true},
  {title:'办公室摸鱼学：如何在 30 分钟里高效完成一周任务', cat:'职场', hot:89, rising:false, brand:false},
  {title:'新手拍视频踩坑合集：为什么你的画面总是不清晰', cat:'数码', hot:87, rising:true, brand:true},
  {title:'独居女孩的 10㎡ 小窝改造，全部链接都在这里', cat:'家居', hot:85, rising:false, brand:true},
  {title:'铲屎官必看：猫咪 5 种行为背后的真实含义', cat:'宠物', hot:83, rising:true, brand:false},
  {title:'每天 20 分钟，腰围真的能瘦 5cm（亲测 30 天）', cat:'健身', hot:90, rising:true, brand:false},
  {title:'人均 300 的小众旅行地，周末就能出发', cat:'旅行', hot:81, rising:false, brand:true},
  {title:'职场人必存：3 个高情商拒绝话术模板', cat:'职场', hot:79, rising:false, brand:false},
  {title:'异地恋 6 年总结：维系感情的 7 个小习惯', cat:'情感', hot:76, rising:false, brand:false},
  {title:'奶茶平替配方合集，好喝不胖才是王道', cat:'美食', hot:88, rising:true, brand:true},
  {title:'敏感肌换季自救指南：成分党教你避雷', cat:'美妆', hot:86, rising:true, brand:true},
  {title:'周末宅家片单：8 部治愈系电影推荐', cat:'情感', hot:74, rising:false, brand:false},
  {title:'「早 C 晚 A」入门篇：新手第一套怎么选', cat:'美妆', hot:82, rising:false, brand:true},
  {title:'租房党必看：500 元以内的幸福感家电', cat:'家居', hot:84, rising:false, brand:true},
  {title:'新手健身第一课：别一上来就练错动作', cat:'健身', hot:80, rising:false, brand:false},
  {title:'手机摄影 5 个隐藏技巧，普通人也能拍大片', cat:'数码', hot:83, rising:true, brand:false},
  {title:'0 基础也能学会的 3 道快手菜', cat:'美食', hot:78, rising:false, brand:false},
  {title:'打工人通勤包里都装什么？实用度排名', cat:'生活', hot:77, rising:false, brand:true},
  {title:'一个人住的第 3 年，我悟出的 5 个生活真相', cat:'情感', hot:82, rising:false, brand:false},
  {title:'英语口语自学半年，我是怎么练起来的', cat:'学习', hot:79, rising:true, brand:false},
  {title:'小个子穿搭公式：显高 10cm 不是梦', cat:'穿搭', hot:91, rising:true, brand:true},
  {title:'油皮姐妹必收：全天不脱妆的定妆思路', cat:'美妆', hot:88, rising:true, brand:true},
  {title:'副业第一个月赚到 5000，我做了什么', cat:'职场', hot:92, rising:true, brand:true},
  {title:'狗子拆家怎么办？5 个训练小技巧', cat:'宠物', hot:80, rising:false, brand:false},
  {title:'国内 5 个被低估的宝藏旅行小城', cat:'旅行', hot:84, rising:true, brand:false},
  {title:'桌面改造｜从凌乱到治愈只花了 200 块', cat:'家居', hot:86, rising:true, brand:true},
  {title:'早八人 5 分钟早餐合集，好吃又省时', cat:'美食', hot:89, rising:true, brand:true},
  {title:'情绪内耗自救：3 个立刻见效的方法', cat:'情感', hot:87, rising:true, brand:false},
  {title:'读书博主不会告诉你的选书方法', cat:'学习', hot:76, rising:false, brand:false},
  {title:'女生必看：如何用 1 个月养成好体态', cat:'健身', hot:85, rising:true, brand:false},
  {title:'平价好物｜百元以内提升幸福感的小东西', cat:'生活', hot:83, rising:false, brand:true},
  {title:'第一次去健身房，这些准备一定要做', cat:'健身', hot:78, rising:false, brand:false},
  {title:'手机清理内存的 6 个冷知识', cat:'数码', hot:75, rising:false, brand:false},
  {title:'裸辞后的第 30 天，我想说点真心话', cat:'职场', hot:90, rising:true, brand:false},
  {title:'秋冬通勤穿搭：一件外套三种穿法', cat:'穿搭', hot:89, rising:true, brand:true, season:[9,10,11,12]},
  {title:'每周复盘｜普通人也能坚持的自律方法', cat:'学习', hot:81, rising:false, brand:false}
];

/* V6.63 真实「活起来」：把 KEYWORD_LIB 的词条动态组合成热点选题。
 * 这样即便没有 AI Key，每天每轮也能产出内容完全不同的一批热点，
 * 彻底解决「同一天刷新永远同一套」的问题。 */
const HOT_VERB = ['实测','亲测','保姆级','一图看懂','合集','避坑','复盘','新手向','干货','硬核'];
const HOT_FORM = ['教程','清单','测评','攻略','经验','避雷','模板','指南'];
function genHotFromKeywords(seed, count){
  if(typeof KEYWORD_LIB === 'undefined') return [];
  const cats = Object.keys(KEYWORD_LIB);
  const out = [];
  const rand = (function(seed){ return function(){ seed = (seed*1103515245 + 12345) % 2147483648; return seed / 2147483648; }; })(seed);
  const used = new Set();
  let guard = 0;
  while(out.length < count && guard++ < count * 10){
    const cat = cats[Math.floor(rand() * cats.length)];
    const words = KEYWORD_LIB[cat] || [];
    if(!words.length) continue;
    const w = words[Math.floor(rand() * words.length)];
    const form = HOT_FORM[Math.floor(rand() * HOT_FORM.length)];
    const verb = HOT_VERB[Math.floor(rand() * HOT_VERB.length)];
    const n = 3 + Math.floor(rand() * 4);
    // V6.63 口语化句式模板（避免"人均攻略 新手经验"这类生硬拼词）
    const patterns = [
      w.k + '怎么选？这份' + form + '帮你一次选对',
      verb + '｜' + w.k + ' 的 ' + n + ' 个关键点，建议收藏',
      w.k + '：' + n + ' 个常见误区，90% 的人都踩过',
      '关于' + w.k + '，看这一份' + form + '就够了',
      w.k + '新手' + form + '｜看完少走半年弯路',
      '把' + w.k + '讲明白：' + n + ' 个要点 + 1 个' + form,
      w.k + '到底值不值？' + verb + '完给你答案',
      w.k + '｜' + n + ' 天' + verb + '结果，真没想到'
    ];
    const title = patterns[Math.floor(rand() * patterns.length)];
    if(used.has(title)) continue;
    used.add(title);
    out.push({ title, cat, hot: Math.min(97, Math.max(84, (w.heat||88) - 2 + Math.floor(rand()*6))), rising: rand() > 0.5, brand: rand() > 0.55 });
  }
  return out;
}

function loadHotDaily(){
  try { hotDaily = JSON.parse(fs.readFileSync(HOT_FILE, 'utf8')) || null; } catch (e) { hotDaily = null; }
}
function loadDailyTip(){
  try { dailyTip = JSON.parse(fs.readFileSync(TIP_FILE, 'utf8')) || null; } catch (e) { dailyTip = null; }
}

function seedFor(str){
  let s = 0;
  for(let i=0;i<str.length;i++) s = (s*31 + str.charCodeAt(i)) % 1000000007;
  return s;
}

/* V6.63 「活的工作台」：把一天切成 N 轮，每轮内容都不同。
 * 轮次由 小时/轮长 决定（默认每 2 小时一轮 → 每天 12 轮，足够"一直在变"）。 */
const HOT_ROUND_HOURS = 2;
const HOT_ROUNDS_PER_DAY = 24 / HOT_ROUND_HOURS;
function hotSlotIndex(d){
  const dt = d || new Date();
  return Math.floor(dt.getHours() / HOT_ROUND_HOURS);
}
function fallbackHot(slotOverride){
  // V6.63 关键改造：种子 = 日期 + 【时段轮】(每天多轮)，这样同一天刷新也能看到变化。
  // 之前只用 todayStr() 做种子 → 一整天纹丝不动，客户觉得"死的"。
  const date = todayStr();
  const slot = (typeof slotOverride === 'number') ? slotOverride : hotSlotIndex();
  let seed = seedFor(date) + slot * 7919; // 7919 质数，避免相邻时段过于相似
  const month = new Date().getMonth() + 1;

  // 1) 先取当季模板（命中 season 的优先，保证"应季"）
  const seasonal = HOT_TEMPLATES.filter(t => !t.season || t.season.includes(month));
  const evergreen = HOT_TEMPLATES.filter(t => !t.season);

  // 2) 关键词动态生成一批（保证每天每轮都有全新标题）
  const gen = genHotFromKeywords(seed, 14);

  // 3) 合并候选池：当季模板 + 常青模板 + 动态生成
  let pool = [];
  const seen = new Set();
  [].concat(seasonal, evergreen, gen).forEach(function(t){
    if(!t || !t.title || seen.has(t.title)) return;
    seen.add(t.title); pool.push(t);
  });

  // 4) 用种子洗牌（Fisher-Yates）
  const arr = pool.map(function(t){ return Object.assign({}, t); });
  for(let i = arr.length - 1; i > 0; i--){
    seed = (seed * 1103515245 + 12345) % 2147483648;
    const j = Math.abs(seed) % (i + 1);
    const tmp = arr[i]; arr[i] = arr[j]; arr[j] = tmp;
  }

  // 5) 热度计算：动态生成的用词库热度、模板用自身热度，都保证在 72-99 区间
  const scored = arr.slice(0, 16).map(function(t, i){
    const jitter = ((seedFor(date + '#' + slot + '#' + i) % 7) - 3);
    const base = (t.hot || 82);
    return {
      title: t.title,
      cat: t.cat,
      hot: Math.min(99, Math.max(72, base + jitter)),
      rising: !!t.rising,
      brand: !!t.brand
    };
  });
  // 6) 按热度降序，取前 10（榜单必须是从高到低，之前是乱序，观感不对）
  scored.sort(function(a, b){ return b.hot - a.hot; });
  return scored.slice(0, 10);
}

async function askAiForHot(){
  if(!platformAiReady()) return null;
  try{
    const text = await deepseekChat([
      { role: 'system', content: '你是小红书热点情报分析师。只输出 JSON，不要任何解释。' },
      { role: 'user', content: '请生成今天小红书平台热度最高的 12 个爆款选题方向，要求：\n1. 每个选题要具体、有画面感、贴近 2026 年当下季节与消费热点（现在是 ' + todayStr() + ' 附近）\n2. 输出 JSON 数组，格式：[{"title":"标题，15-25字","cat":"分类","hot":95,"rising":true,"brand":false}]\n3. cat 只能从这些里选：' + HOT_CATS.join('、') + '\n4. hot 为 60-99 的整数，rising 表示是否飙升话题，brand 表示是否有带货潜力\n5. 12 条不要重复分类超过 2 次' }
    ], 0.9, 1500, undefined, undefined, undefined, { kind:'hot', preferFree:true, noCache:true });
    const m = text.match(/\[[\s\S]*\]/);
    if(!m) return null;
    const arr = JSON.parse(m[0]);
    if(!Array.isArray(arr) || !arr.length) return null;
    // V6.52 安全过滤：标题命中高危词的条目剔除，不足 6 条回退模板
    const safe = safeList(arr, ['title']);
    if(safe.length < 6) return null;
    return safe.slice(0, 12).map(x => ({
      title: String(x.title||'').trim(),
      cat: HOT_CATS.includes(x.cat) ? x.cat : '美妆',
      hot: Math.min(99, Math.max(60, parseInt(x.hot)||80)),
      rising: !!x.rising,
      brand: !!x.brand
    })).filter(x => x.title);
  }catch(e){ return null; }
}

/* V6.63 真正的"一直在变"：
 *  - 一天切 12 轮（每 2 小时一轮），每轮内容都不同（时段种子）
 *  - 手动「立即刷新」用递增轮次，保证每次都换一批
 *  - 跨日必重生成
 *  - 优先 AI 生成（有 Key 时），AI 不可用则走「当季模板 + 关键词动态组合」兜底，
 *    —— 关键是：兜底也每轮都不一样，不再是"一整天同一套"
 *  - 客户端每 30s 拉一次，服务端按轮次判断是否真生成
 */
async function ensureHotDaily(forceSlot){
  const date = todayStr();
  const now = Date.now();
  const curSlot = (typeof forceSlot === 'number') ? forceSlot : hotSlotIndex();
  const slotMatches = hotDaily && hotDaily.slot === curSlot && hotDaily.date === date;
  const lastTs = hotDaily && hotDaily.updatedAt ? new Date(hotDaily.updatedAt).getTime() : 0;
  // 换轮 或 超过轮长（兜底，防时钟异常）→ 重新生成
  const needsRefresh = !hotDaily || hotDaily.date !== date || !hotDaily.list || !hotDaily.list.length
    || !slotMatches || (now - lastTs) >= HOT_ROUND_HOURS * 60 * 60 * 1000;
  if(!needsRefresh) return hotDaily;
  let list = null, source = 'template';
  if(platformAiReady() && aiBudgetLeft() > 0){ list = await askAiForHot(); if(list && list.length) source = 'ai'; }
  if(!list || !list.length){ list = fallbackHot(curSlot); source = 'template'; }
  hotDaily = { date, slot: curSlot, roundHours: HOT_ROUND_HOURS, updatedAt: new Date().toISOString(), source, list };
  try {
    if(!fs.existsSync(DATA_DIR)) fs.mkdirSync(DATA_DIR, { recursive: true });
    fs.writeFileSync(HOT_FILE, JSON.stringify(hotDaily));
  } catch(e){}
  return hotDaily;
}

/* ============================================================
 * 每日变现日报自动生成（V6.7）
 *  - 客户打开「变现日报中心」→ 拉 /dailyreport → 当日日报自动更新
 *  - 有卖家 DeepSeek Key：AI 生成 6 大模块完整日报
 *  - 无 Key：内置规则模板兜底（每日轮换）
 * ============================================================ */
const REPORT_FILE = path.join(DATA_DIR, 'dailyreport.json');
const OPPORTUNITY_FILE = path.join(DATA_DIR, 'opportunity.json');
let currentOpportunity = null;
let dailyReport = null;

/* 变现日报内容池 + 日期种子采样（V6.17：每天内容轮换，无 AI Key 也每天不同） */
function reportPickN(arr, n){
  let s = seedFor(todayStr()) + arr.length * 31 + n;
  const copy = [...arr]; const out = [];
  while (out.length < n && copy.length) {
    s = (s * 1103515245 + 12345) % 2147483648;
    out.push(copy.splice(s % copy.length, 1)[0]);
  }
  return out;
}
const RULES_POOL = [
  '蒲公英报备商单：报备笔记需保留「合作/赞助」声明，未报备商单有清退与扣分风险（近期平台抽查趋严）。',
  '私域导流红线：评论区/正文直接留微信号、手机号、二维码判定为违规，首违限流 7 天，情节严重封号。',
  '带货笔记要求：商品植入需自然，硬广（全篇纯产品介绍+无使用场景）会被判定低质内容降低分发。',
  'AI 生成内容审核收紧：疑似 AI 批量产出的同质化笔记会被合并限流，建议每篇人工加入真实体验细节。',
  '付费专栏/课程推广需走正规报备，站外课程引流有处罚风险，建议使用平台知识付费工具。',
  '好物体验/置换笔记需标注「体验」属性，未标注的置换广告将被清退。',
  '评论区挂车权限收紧：非带货权限账号挂车会被判定违规，先开通买手资格再操作。',
  '企业号与个人号商单规则差异提醒：报备价与到手价需一致，避免低报高收被风控。'
];
const PLAYS_POOL = [
  {name:'中长视频广告分成（Vlog 激励）', gate:'1000 粉 + 近30天发布≥4 条', desc:'发布带广告分成的中长视频，按播放量结算，适合生活/记录类博主。'},
  {name:'买手带货（买手笔记）', gate:'开通买手资格即可', desc:'橱窗挂商品写真实体验，佣金 10%-40%，0 粉丝也可起步。'},
  {name:'素人置换（好物体验）', gate:'0 粉即可申请', desc:'商家寄样 + 支付几十元佣金，换一篇图文/视频体验笔记。'},
  {name:'虚拟素材售卖（RedSkill 技能）', gate:'需实名 + 技能认证', desc:'模板/预设/教程类虚拟产品，一次上架长期自动售卖。'},
  {name:'内容授权 / 转载分成', gate:'千粉以上可谈', desc:'把笔记授权给品牌或 MCN 二次使用，按篇收费或分成。'},
  {name:'直播带货试水', gate:'1000 粉 + 开通直播权限', desc:'每周 1-2 场低时长直播清货，用同款笔记商品承接。'},
  {name:'付费问答/咨询', gate:'开通付费咨询入口', desc:'把你的专业经验产品化，9.9-99 元一次按需付费。'},
  {name:'私域会员/社群', gate:'500 粉 + 高信任内容', desc:'沉淀铁粉进社群，月度会员制，适合知识/陪伴型账号。'},
  {name:'品牌图文共创', gate:'3000 粉以上', desc:'和品牌共创主题内容（非纯广告），既涨粉又变现。'},
  {name:'笔记挂链接（拼团/好物）', gate:'开通权限', desc:'低成本商品拼团模式，佣金虽低但走量。'}
];
const RISKS_POOL = [
  '硬广无使用场景被判低质限流（高发）',
  '私信自动回复含微信号被判导流（高发）',
  '报备笔记漏写「合作」声明被清退',
  '搬运/洗稿他人图文被判侵权（内容安全）',
  '同质化 AI 批量内容被合并限流',
  '评论区频繁引导「私信我」被判违规',
  '佣金链接使用不合规渠道被判定导流',
  '虚假承诺收益被举报下架'
];
const CASES_POOL = [
  {name:'素人日记型博主「@小鹿乱撞」', desc:'定位职场新人成长日记，每周 4 更。变现路径：先用 1000 粉接置换积累素材 → 3000 粉开通橱窗带货（文具/办公类，月佣金约 800）→ 5000 粉接寄拍商单（单篇 300-500）→ 1 万粉做付费咨询（9.9 元 30 分钟）。月收入构成：佣金 800 + 商单 1200 + 咨询 500 ≈ 2500 元。关键动作：每篇结尾固定引导「关注我持续更新」，评论区积极回复提升权重。'},
  {name:'干货型母婴博主「@安安妈手记」', desc:'定位育儿干货+好物测评，每周 3 更。变现路径：2000 粉开始接母婴置换 → 5000 粉开通橱窗（湿巾/绘本/辅食类，月佣金 1200）→ 8000 粉接报备商单（单篇 800-1500）。月收入约 3000 元。关键动作：笔记固定栏目化（每周一测评、周三干货），广告笔记占比控制在 20% 以内维护信任。'},
  {name:'生活方式博主「@阿甜不是糖」', desc:'定位独居女孩的生活美学，图文+短视频双更。变现路径：1500 粉接家居好物置换 → 4000 粉挂车带货（香薰/餐具/收纳，月佣金 600）→ 1 万粉接家居品牌报备（单篇 1000+）。月收入约 2600 元。关键动作：固定「10㎡ 小窝」系列强化辨识度，带货笔记都带真实使用场景。'}
];

function reportFallback(){
  const date = todayStr();
  const wd = new Date().getDay();
  const weekName = ['日','一','二','三','四','五','六'][wd];
  return {
    date, weekName, source: 'template', ver: 2,
    rules: reportPickN(RULES_POOL, 4),
    plays: reportPickN(PLAYS_POOL, 4),
    market: [
      {cat:'美妆', ad:'0.2-0.5 元/粉 或 500-1500 元/篇', comm:'彩妆 20%-40%', note:'大促前接单更划算'},
      {cat:'家居', ad:'0.15-0.3 元/粉', comm:'家居百货 15%-30%', note:'高客单家具/小家电分成更高'},
      {cat:'母婴', ad:'0.3-0.6 元/粉', comm:'母婴用品 20%-35%', note:'妈妈群体信任度高，复购强'},
      {cat:'职场/知识', ad:'0.2-0.4 元/粉', comm:'知识类高客单', note:'适合专栏/咨询变现'},
      {cat:'美食', ad:'0.15-0.35 元/粉', comm:'食品饮品 15%-30%', note:'探店/食谱类商单多'},
      {cat:'穿搭', ad:'0.2-0.45 元/粉', comm:'服饰 15%-35%', note:'换季前是接单高峰'},
      {cat:'数码', ad:'0.25-0.6 元/粉', comm:'3C 数码 10%-25%', note:'测评类单值高、频次低'},
      {cat:'健身/运动', ad:'0.2-0.5 元/粉', comm:'运动装备 15%-30%', note:'干货型账号复购与转化最好'},
      {cat:'旅行', ad:'0.2-0.45 元/粉', comm:'酒店/旅游产品 12%-25%', note:'节假日前商家投放集中'},
      {cat:'宠物', ad:'0.2-0.5 元/粉', comm:'宠物用品 20%-35%', note:'情感链接强，转化率高'},
      {cat:'情感/心理', ad:'0.15-0.3 元/粉', comm:'知识付费为主', note:'适合课程/付费社群变现'},
      {cat:'学习/教育', ad:'0.2-0.4 元/粉', comm:'教辅/课程 20%-40%', note:'家长群体复购强'},
      {cat:'个护/香氛', ad:'0.2-0.5 元/粉', comm:'个护 20%-35%', note:'颜值内容好带货'},
      {cat:'汽车/出行', ad:'0.25-0.6 元/粉', comm:'车品 10%-20%', note:'高客单，适合深度测评'}
    ],
    caseStudy: reportPickN(CASES_POOL, 1)[0],
    risks: reportPickN(RISKS_POOL, 4),
    actions: [
      {tier:'0-1000 粉', act:'今天：申请 3 个好物体验（好物体验入口→选同赛道产品→提交申请）；同时完善主页简介（一句定位+一句给粉丝的价值）。'},
      {tier:'1000-1万粉', act:'今天：开通橱窗挂 5 个同赛道高佣金商品，发布 1 篇「真实使用体验」式带货笔记（自然植入）。'},
      {tier:'1万粉+', act:'今天：整理你的数据包（粉丝/互动/赛道/案例）去蒲公英报名报备商单；同时给 3 个同赛道品牌发合作自荐。'}
    ]
  };
}

async function askAiForReport(){
  if(!platformAiReady()) return null;
  try{
    const text = await deepseekChat([
      { role: 'system', content: '你是小红书变现情报分析师。只输出 JSON，不要任何解释。字段务必符合要求。' },
      { role: 'user', content: '今天是 ' + todayStr() + '。请生成今日「小红书变现日报」，输出 JSON，结构如下：\n{\n "rules": ["当日平台变现新规通知 3-4 条（蒲公英/带货/私域导流/付费笔记/报备规则的当前状态，具体、有时效性）"],\n "plays": [{"name":"新变现玩法名","gate":"入门门槛","desc":"玩法拆解 1-2 句"}],\n "market": [{"cat":"赛道名","ad":"商单报价区间","comm":"佣金比例","note":"1 句行情提醒"}],\n "caseStudy": {"name":"案例博主名（可虚构）","desc":"账号定位+变现路径+月收入构成+关键动作"}, \n "risks": ["当日高发违规点 3-4 条 + 规避方案"],\n "actions": [{"tier":"0-1000 粉","act":"今天具体行动"}]\n}\n硬性要求：\n1. market 必须覆盖 12 个不同赛道，从以下行业池里挑选（每天轮换不同组合）：美妆、家居、母婴、职场/知识、美食、穿搭、数码、健身/运动、旅行、宠物、情感/心理、学习/教育、个护/香氛、汽车/出行、金融/理财、游戏/电竞\n2. 每个赛道给出真实感的商单报价区间、佣金比例、一句行情提醒\n3. 内容具体可落地、贴合当下小红书环境，不要编造平台官方公告细节，使用"近期/当前"等谨慎表述。' }
    ], 0.85, 2500, undefined, undefined, undefined, { kind:'report', preferFree:true, noCache:true });
    const m = text.match(/\{[\s\S]*\}/);
    if(!m) return null;
    const obj = JSON.parse(m[0]);
    if(!obj || !obj.rules || !obj.actions) return null;
    return obj;
  }catch(e){ return null; }
}

/* V6.24 真正的"10-30分钟有变化"：日报窗口设为 60 分钟（更长，避免客户频繁重渲染） */
async function ensureDailyReport(){
  const date = todayStr();
  const now = Date.now();
  const lastTs = dailyReport && dailyReport.date === date && dailyReport.updatedAt ? new Date(dailyReport.updatedAt).getTime() : 0;
  const needsRefresh = !dailyReport || dailyReport.date !== date || dailyReport.ver !== 2 || (now - lastTs) >= 30 * 60 * 1000;
  if(!needsRefresh) return dailyReport;
  let body = null, source = 'template';
  if(platformAiReady() && aiBudgetLeft() > 0){ body = await askAiForReport(); if(body) source = 'ai'; }
  if(!body) body = reportFallback();
  dailyReport = { date, weekName: '星期' + ['日','一','二','三','四','五','六'][new Date().getDay()], ver: 2, updatedAt: new Date().toISOString(), source, body };
  try {
    if(!fs.existsSync(DATA_DIR)) fs.mkdirSync(DATA_DIR, { recursive: true });
    fs.writeFileSync(REPORT_FILE, JSON.stringify(dailyReport));
  } catch(e){}
  return dailyReport;
}

/* ============================================================
 * V6.24 今日 AI 变现机会（新闻式 · 30 分钟一换 · 不限赛道）
 *  - 比日报更"轻"更"新"，更像资讯流
 *  - 5 类机会池：新平台 / 新玩法 / 新政策 / 热点变现 / 商业趋势
 *  - 30 分钟时间窗：每 30 分钟服务端重新生成（AI Key 时）或按槽位轮换
 *  - 客户端每 30s 轮询一次（同时间窗不会触发重渲染）
 * ============================================================ */
const OPP_POOL = {
  '新平台': [
    { name:'小红书创作者分成扩面', hot:94, action:'申请"创作灵感"分成权限：发布带广告分成的笔记（粉丝≥1000），分中长视频 70% 收益。账号检查路径：创作中心 → 创作权益。' },
    { name:'小红书"短剧推广"内测开放', hot:91, action:'申请"短剧挂车"内测：账号 1000 粉 + 近 30 天 ≥ 4 条笔记即可申请。佣金 30%-50%，短剧是 2026 内容变现第一风口。' },
    { name:'抖音"图文带货"流量倾斜', hot:88, action:'挂商品的真实体验图文笔记流量 ×2。0 粉可参与（橱窗开通即可），前期建议"口红/家居"高佣金品。' },
    { name:'视频号"创作者激励"加码', hot:82, action:'视频号 1000 粉 + 原创声明 → 月度流量分成。微信生态闭环做得最好的赛道。' },
    { name:'小红书"买手"门槛下调', hot:78, action:'0 粉开通买手，橱窗挂商品真人体验，佣金 10%-40%。先做同品类 20 篇测评积累权重。' }
  ],
  '新玩法': [
    { name:'AI 漫剧 / AI 短剧分成爆火', hot:96, action:'用 AI 工具（如即梦/可灵）生成单集 1-3 分钟的 AI 漫剧 → 平台分成 + 商单单条 5000+。小红书/抖音/视频号均已开放。' },
    { name:'"虚拟商品"售卖（模板/预设）', hot:87, action:'把笔记封面模板、剪辑预设、简历模板等做出来，在小红书"虚拟店铺"售卖。一次上架，长期自动售卖。' },
    { name:'小红书"群聊+课程"组合变现', hot:84, action:'用 9.9 入门群 + 199/999 进阶课组合，前期 1000 粉就够。复购率高，小红书群沉淀稳。' },
    { name:'"代运营 + 培训"双收入', hot:80, action:'已会小红书运营 → 给小品牌做"月度代运营"（3000-8000/月）+ 同时卖"陪跑课"（999-2999/人）。双重收入。' },
    { name:'"测评 + 联盟"佣金翻倍', hot:76, action:'挂联盟商品 + 真实测评视频（3 分钟以上）→ 佣金 + 视频分成。手机数码类佣金高（5-15%）。' }
  ],
  '新政策': [
    { name:'小红书"报备商单"判定升级', hot:89, action:'所有未报备商单将被降分发。已合作的品牌方走"蒲公英"报备，账号更安全、单价更稳。' },
    { name:'站外导流"宽进严管"', hot:85, action:'评论区"私我""扣 1"等小动作开始被识别。改用"主页简介"或"小红书群"做粉丝转化，更安全。' },
    { name:'"AI 生成"内容需主动标注', hot:78, action:'小红书测试"AI 标注"功能，主动标注可获额外流量倾斜；不标注被识别会被限流。' },
    { name:'"知识付费"报备简化', hot:72, action:'课程类笔记报备流程简化，单次可报备 30 天内多篇。课程博主尽快开通。' }
  ],
  '热点变现': [
    { name:'七夕/开学季节点正当时', hot:93, action:'距 8/19 七夕 6 天，做"送礼指南+爆款合集"；距 9/1 开学 12 天，做"宿舍神器+平价文具"。节点前 3-7 天发布效果最佳。' },
    { name:'换季（秋装/护肤）高 ROI', hot:88, action:'8 月底 9 月初换季，做"秋装/护肤换季"系列。外套/底妆/身体乳是爆款高发品类。' },
    { name:'平台活动日（每周三/六）', hot:75, action:'小红书"创作活动日"是每周三和周六，发布参与活动的笔记流量 ×1.5。提前准备当天发布。' },
    { name:'大促节点（双 11 预热期 9 月）', hot:71, action:'距双 11 还有 2.5 个月，现在开始做"清单类/合集类"笔记，沉淀用户心智。提前 60 天开始发更好。' }
  ],
  '商业趋势': [
    { name:'"AI 漫剧"成为 2026 内容变现第一风口', hot:95, action:'用 AI 工具 0 基础生成 1-3 分钟 AI 漫剧，单集成本 < 100 元，小红书/抖音/视频号三平台分成。小团队月入 5-10 万的赛道。' },
    { name:'"AI 数字人直播" 0 成本开播', hot:84, action:'用 D-ID / HeyGen / 即梦生成数字人形象 + 自动直播话术，0 粉丝开播挂车，24h 卖货。仅需 99 元启动成本。' },
    { name:'"小红书 IP + 粉丝群复购" 模型', hot:82, action:'靠笔记涨粉 + 小红书群沉淀老粉，复购率 30-60%。月 1 万粉稳定月入 3-5 万，比单纯接广告天花板高 5 倍。' },
    { name:'"出海内容变现" 新窗口', hot:78, action:'TikTok 小店国内卖家入驻门槛降低，美区/东南亚 1000 粉即可挂车。同样的内容能力，海外单价 ×3-5。' }
  ]
};

/* ============================================================
 * V6.56 赛道个人化情报（让客户觉得"这产品懂我的赛道"）
 *  - TRACK_PROFILES：{ 赛道名: { opp:[变现机会], know:[运营知识], fresh:[新东西] } }
 *  - 客户赛道从 ?cat= 传入；不传/不匹配 → 通用池（GENERIC_TRACK），绝不出错
 *  - 三份内容对应客户看到的三个分区：🔥变现机会 / 📚运营知识 / 🆕新东西
 *  - 每小时按赛道+时槽轮换，同赛道不同时段也不重样
 * ============================================================ */
const GENERIC_TRACK = {
  opp: [
    { name:'小红书「创作分成」开通检查', hot:93, action:'先确认「创作中心 → 创作权益」里的分成权限是否已开通（需 1000 粉 + 近 30 天 ≥4 条笔记）。开通后发布带分成的笔记才有收益。' },
    { name:'「买手资格」0 粉可开通', hot:90, action:'开通买手后在笔记里挂真实体验过的商品，佣金 10%-40%。选你自己真的在用的东西，转化率最高。' },
    { name:'「好物体验」置换接单', hot:86, action:'0 粉即可申请好物体验，商家寄样 + 少量佣金，换一篇真实体验笔记。适合冷启动阶段攒素材。' },
    { name:'「付费咨询」把你的经验产品化', hot:82, action:'开通付费咨询入口，把你的专业经验做成 9.9-99 元一次的服务，靠笔记自然引流到咨询。' },
    { name:'「蒲公英报备商单」接单流程', hot:79, action:'粉丝过千后走蒲公英报备接商单，报价按粉丝量和互动率算。先攒 3-5 篇高互动笔记，报价能高一档。' }
  ],
  know: [
    { c:'起号', t:'垂直度决定推荐池：前 20 篇只发一个方向，让平台先识别你是做什么的。' },
    { c:'选题', t:'把评论区最高频的提问直接做成下一篇选题，天然带搜索量。' },
    { c:'标题', t:'标题里放具体数字和人群标签（3 个 / 学生党 / 油皮）比形容词点击率高。' },
    { c:'封面', t:'封面只有两个任务：让人停下、让人看懂。大字 + 一个具体画面就够了。' },
    { c:'发布', t:'固定发布时段（比如每天 19:30），平台会更稳定地给你初始流量。' }
  ],
  fresh: [
    { name:'AI 生成内容要主动标注', hot:80, action:'平台在测「AI 标注」功能，主动标注可获得正常分发；疑似 AI 但不标注的会被判定低质限流。' },
    { name:'评论区导流识别收紧', hot:78, action:'评论区留微信号/手机号/二维码会被判定违规。改用主页简介引流，更安全。' },
    { name:'中长视频分成倾斜', hot:75, action:'带广告分成的中长视频（1 分钟以上）收益在提升，适合能讲清楚一件事的账号。' },
    { name:'本地/同城流量入口', hot:72, action:'带同城定位的笔记会进同城推荐池，做本地生意或探店类内容可以多吃一层流量。' }
  ]
};

const TRACK_PROFILES = {
  '美妆': {
    opp: [
      { name:'美妆「合集测评」高佣带货', hot:95, action:'做「平价替代合集」/「空瓶记」，挂 5-8 个商品。美妆彩妆类佣金 15%-35%，合集比单品转化高 2-3 倍。' },
      { name:'美妆「新品首发」商单溢价', hot:91, action:'品牌新品上市期（每年 3-4 月、9-10 月）报价上浮 30%。提前 1 个月和 PR 对接，抢首发名额。' },
      { name:'美妆「测评 + 教程」双内容模型', hot:87, action:'测评带转化、教程带收藏，两条内容互相导流。教程笔记收藏率高，能长期吃搜索流量。' },
      { name:'「小样/分装」轻量变现', hot:83, action:'做小样合集或分装测评，客单价低但决策成本也低，适合粉丝量还不高的时候跑量。' },
      { name:'「护肤咨询」知识付费', hot:79, action:'把肤质分析、护肤方案做成付费咨询（29-99 元/次），美妆赛道做知识付费的还不多，竞争小。' }
    ],
    know: [
      { c:'选品', t:'美妆带货优先选「你连续用超过 1 个月」的产品，真实感是这行最大的转化杠杆。' },
      { c:'拍摄', t:'试色/上脸镜头用自然光，色号还原度决定评论区信任度，别用滤镜拍底妆。' },
      { c:'选题', t:'「踩雷」比「种草」更容易出爆款——先说别买什么，再说买什么，信任感立起来。' },
      { c:'标题', t:'美妆标题加肤质/场景标签（油皮/黄皮/通勤/学生党）点击率明显更高。' },
      { c:'合规', t:'功效类表述别写「祛斑/美白/抗炎」等医疗宣称词，改写成「我用的感受是…」的主观描述。' }
    ],
    fresh: [
      { name:'美妆「成分党」内容仍在涨', hot:84, action:'拆解成分表比单纯种草更容易被收藏和转发，且天然规避功效宣称风险。' },
      { name:'「空瓶记/用空」形式回热', hot:80, action:'把用空的产品摆一起讲使用周期，比单篇种草更有说服力，适合做合集挂车。' },
      { name:'AI 生成试妆图需谨慎', hot:74, action:'AI 生成的试妆图必须标注，且不能用 AI 图冒充真实试色，被举报会判定虚假内容。' }
    ]
  },
  '穿搭': {
    opp: [
      { name:'穿搭「合集挂车」佣金跑量', hot:94, action:'做「一周通勤穿搭」「小个子显高 5 套」，一次挂 5-10 件。服装类佣金 10%-30%，合集笔记的客单价和转化都更好。' },
      { name:'「身材管理」精准人群变现', hot:90, action:'专做某一身材（小个子/微胖/高个/梨形），人群精准后商单报价可比泛穿搭高 40%。' },
      { name:'穿搭「陪购/搭配咨询」服务', hot:85, action:'把搭配能力做成 1v1 陪购或衣橱整理服务（199-999 元），高信任粉丝转化率极高。' },
      { name:'「平替/百元内」高转化选题', hot:82, action:'百元内穿搭合集天然高转化，适合学生党和下沉人群，带货佣金走量。' },
      { name:'「换季衣橱」季节商单', hot:78, action:'换季是服饰商单最集中的时期，提前 2-3 周准备换季内容，报价更好谈。' }
    ],
    know: [
      { c:'拍摄', t:'穿搭要拍「全身 + 局部细节 + 上身效果」，只拍全身图转化率会掉一半。' },
      { c:'选题', t:'「身材痛点 + 解决方案」是穿搭爆款公式：小个子怎么穿、微胖怎么藏肉。' },
      { c:'标签', t:'穿搭笔记必带「身高/体重/尺码参考」，评论区问尺码的问题能少一半。' },
      { c:'标题', t:'标题带具体场景（通勤/约会/面试/度假）比「好看」这种形容词有效得多。' },
      { c:'带货', t:'挂车的衣服一定要自己上身拍过，纯网图的穿搭笔记转化率极低且容易被判定低质。' }
    ],
    fresh: [
      { name:'「一衣多穿」内容效率高', hot:83, action:'一件衣服拍出 3-5 套搭法，一次拍摄产出多条内容，适合内容产能有限的个人号。' },
      { name:'「穿搭 + 生活场景」融合', hot:78, action:'纯穿搭竞争已很激烈，把穿搭放进真实生活场景（上班/带娃/旅行）更容易被推荐。' },
      { name:'AI 模特换装需标注', hot:72, action:'用 AI 生成上身效果必须标注清楚，冒充实拍会被判定虚假内容，风险很高。' }
    ]
  },
  '数码': {
    opp: [
      { name:'数码「深度测评」高单价商单', hot:94, action:'数码单条商单报价天花板高（千粉也能到几百上千），前提是能出有信息量的实测视频，别只念参数。' },
      { name:'「选购指南」长期搜索流量', hot:90, action:'「XX 预算买什么」类内容长期吃搜索流量，一篇能持续带来几个月的咨询和被收藏。' },
      { name:'数码配件「高佣挂车」', hot:86, action:'主机利润薄、配件佣金高（充电器/收纳/支架 20%-40%），用主机测评带配件转化。' },
      { name:'「避坑/劝退」内容建立权威', hot:82, action:'敢说缺点、敢劝退的数码账号信任度最高，商单报价也更硬气。' },
      { name:'「二手/捡漏」垂直变现', hot:78, action:'做二手选购和捡漏内容，人群精准且购买意愿强，可对接二手平台或自家回收。' }
    ],
    know: [
      { c:'内容', t:'数码内容必须有「对比」，没有参照物的测评等于没测，横评数据最容易被收藏。' },
      { c:'拍摄', t:'屏幕/画面细节要拍清楚，数码用户会因为一个接口或一个参数细节决定是否关注你。' },
      { c:'选题', t:'把「参数」翻译成「体验」：8 小时续航 = 上班一天不用带充电器，用户才听得懂。' },
      { c:'标题', t:'标题里放具体型号 + 具体场景（出差/剪辑/打游戏），精准流量占比会明显提升。' },
      { c:'互动', t:'评论区认真回答选购问题，数码赛道的评论区是第二内容场，能显著提高关注转化。' }
    ],
    fresh: [
      { name:'AI 硬件类内容热度上升', hot:82, action:'AI 眼镜/录音笔/AI 玩具等新品类关注度高、竞争少，早期进场容易占住关键词。' },
      { name:'「效率工具流」内容更受欢迎', hot:78, action:'讲「怎么用这套设备把活干完」比单讲硬件参数更容易涨粉，也更适合接办公类商单。' },
      { name:'实拍 vs AI 图的红线', hot:73, action:'数码产品图用 AI 生成被识别后会被判定虚假内容，实物图必须自己拍。' }
    ]
  },
  '美食': {
    opp: [
      { name:'美食「探店 + 团购」本地变现', hot:94, action:'探店笔记挂本地生活团购，佣金 5%-20%。做「同城 3 家宝藏小店」合集，比单店内容转化高。' },
      { name:'「食谱 + 厨具挂车」组合', hot:90, action:'教程里自然植入用到的锅具/调料，厨具类佣金 15%-30%，教程笔记收藏率高能长期转化。' },
      { name:'「一人食/减脂餐」精准人群', hot:86, action:'打准某一类人（独居/减脂/上班带饭），人群越窄带货越准，复购也越高。' },
      { name:'美食「预制菜/速食测评」高需求', hot:82, action:'速食测评天然带购买决策属性，客单价不高但量大，适合跑量起号。' },
      { name:'「私房/接单」服务变现', hot:77, action:'会做甜品/卤味/烘焙的可以接同城订单或卖配方，把内容流量直接转成订单。' }
    ],
    know: [
      { c:'拍摄', t:'食物要有「动图感」：拉丝、热气、切面、浇汁，静态图很难让人饿。' },
      { c:'选题', t:'「零失败」比「好吃」更有吸引力，新手最怕做失败，给确定性就有收藏。' },
      { c:'教程', t:'步骤图必须带「用量」和「火候/时间」，缺这两样教程会直接被评论区质疑。' },
      { c:'标题', t:'标题里带时间和难度（10 分钟 / 3 步 / 新手零失败）点击率明显更高。' },
      { c:'合规', t:'别写「吃了能瘦/降血糖」等功效表述，食物功效宣称属于高风险违规。' }
    ],
    fresh: [
      { name:'本地生活团购入口持续开放', hot:85, action:'同城探店挂团购的门槛在降低，做本地内容的美食号多了一条稳定收益线。' },
      { name:'「AI 菜谱图」合规提醒', hot:76, action:'用 AI 生成菜品图必须标注，且不能冒充自己做的菜——美食赛道被举报虚假内容的处罚很重。' },
      { name:'「空气炸锅/一人食小家电」联动', hot:74, action:'食谱内容带小家电挂车，是美食赛道目前转化最稳的组合之一。' }
    ]
  },
  '母婴': {
    opp: [
      { name:'母婴「用品清单」高信任带货', hot:94, action:'「0-1 岁必备清单」类内容信任度和转化极高，母婴品类佣金 10%-30%，且复购强。' },
      { name:'「育儿经验」知识付费', hot:89, action:'把育儿实操经验做成付费专栏或咨询（如辅食计划、睡眠训练），精准且复购率高。' },
      { name:'母婴「换季/月龄」节点商单', hot:85, action:'按宝宝月龄和换季推送对应刚需品（奶粉/纸尿裤/睡袋），节点性内容转化集中。' },
      { name:'「宝妈副业」人群变现', hot:81, action:'宝妈群体付费意愿强，做「宝妈在家能做的副业」内容，可对接社群或陪跑服务。' },
      { name:'「亲子探店/亲子游」本地变现', hot:77, action:'亲子场景是本地生活高客单场景，挂团购或亲子游产品佣金可观。' }
    ],
    know: [
      { c:'信任', t:'母婴赛道真实感最重要：露脸、露生活细节、甚至露手忙脚乱，比精致人设更容易被信任。' },
      { c:'选题', t:'按「月龄」做内容是最稳的框架，每个阶段都有固定的焦虑和刚需。' },
      { c:'合规', t:'千万别写医疗建议（发烧怎么办/用药），只讲自己的经历和感受，否则违规风险极高。' },
      { c:'标题', t:'标题写宝宝月龄 + 具体问题（3 个月夜醒频繁），精准妈妈一秒就知道这是给她的。' },
      { c:'带货', t:'母婴品务必自己真用过，这行用户对「没用过也推」极度敏感，翻车成本很高。' }
    ],
    fresh: [
      { name:'「辅食食谱」长期搜索红利', hot:82, action:'辅食类内容搜索量稳定且持续，一篇优质辅食笔记能带来几个月的收藏和关注。' },
      { name:'儿童健康类表述收紧', hot:79, action:'涉及儿童健康的表述审核更严，把「能治/能预防」全部改成「我家的经验是…」。' },
      { name:'「爸爸带娃」内容有差异化空间', hot:74, action:'母婴赛道几乎全是妈妈视角，爸爸视角内容稀缺，容易形成记忆点。' }
    ]
  },
  '旅行': {
    opp: [
      { name:'旅行「攻略 + 酒店/门票挂车」', hot:93, action:'行程攻略里挂酒店和门票，旅行类佣金 5%-15% 但客单价高，一单抵多单。' },
      { name:'「小众目的地」内容蓝海', hot:89, action:'热门城市已卷烂，小众目的地搜索量在涨、竞争少，更容易占住关键词。' },
      { name:'「本地周边游」高频变现', hot:85, action:'周边游决策周期短、复购高，适合和本地生活团购结合做稳定收益。' },
      { name:'旅行「定制行程/代订」服务', hot:80, action:'把攻略能力做成 1v1 行程定制（99-999 元），是旅行博主很稳的私域变现方式。' },
      { name:'「旅行好物」装备带货', hot:76, action:'行李箱/收纳/相机/转换插头等旅行装备佣金高，用真实行程带出使用场景转化最好。' }
    ],
    know: [
      { c:'内容', t:'旅行笔记的价值在「可复制」：给出交通、花费、用时，用户才会收藏。' },
      { c:'选题', t:'「人均 XXX 元」比「超美」有效一万倍，预算明确的内容点击和收藏都更高。' },
      { c:'结构', t:'攻略按「Day1/Day2」或「路线图」组织，比散文式游记更实用也更容易被搜索到。' },
      { c:'拍摄', t:'旅行封面要有地标感或反差感（人少/便宜/小众），纯风景大片在信息流里很难被点。' },
      { c:'合规', t:'别做「签证/移民」类误导内容，涉及出入境政策必须注明以官方口径为准。' }
    ],
    fresh: [
      { name:'「反向旅游/错峰」内容受欢迎', hot:81, action:'错峰、平替目的地内容关注度上升，价格敏感人群是旅行赛道最大的增量。' },
      { name:'「City Walk / 城市漫游」仍在流量池', hot:78, action:'低成本、可复制、强本地属性，适合做系列内容并挂本地餐饮团购。' },
      { name:'AI 行程规划可作为内容素材', hot:72, action:'用 AI 初排行程再实地修正，把「AI 排的 vs 实际的」做成对比内容，天然有看点。' }
    ]
  },
  '健身': {
    opp: [
      { name:'健身「训练计划」知识付费', hot:93, action:'把训练计划做成 4 周/8 周打卡营（99-599 元），健身赛道知识付费转化率在所有品类里靠前。' },
      { name:'「居家健身器械」高佣带货', hot:89, action:'弹力带/哑铃/瑜伽垫等居家器械佣金 15%-30%，用真实训练场景带出转化最稳。' },
      { name:'「减脂餐 + 代餐」组合变现', hot:85, action:'训练内容带减脂餐和代餐挂车，健身人群消费意愿强且复购高。' },
      { name:'「体型对比」内容高互动', hot:81, action:'真实的 before/after 是健身赛道最强的内容，互动率高直接推高商单报价。' },
      { name:'「私教/线上陪跑」服务变现', hot:77, action:'有认证或实战效果的可以做线上陪跑，客单价高、复购好，是健身博主的利润区。' }
    ],
    know: [
      { c:'内容', t:'健身内容的信任来自「过程」：把训练过程、出汗、偷懒后的自责都拍出来，比结果图更有说服力。' },
      { c:'选题', t:'「每天 15 分钟」比「每周 5 练」更容易让人开始，降低门槛就是提高转化。' },
      { c:'合规', t:'严禁「月瘦 20 斤」这类效果承诺，也不要做医疗/疾病相关表述，属于高风险违规。' },
      { c:'标题', t:'标题写人群 + 部位 + 时长（久坐党 / 小腹 / 10 分钟），精准度决定点击率。' },
      { c:'节奏', t:'打卡类内容建议固定周期更新（如每周一更），用户会形成追更习惯。' }
    ],
    fresh: [
      { name:'「体态改善」比「减重」需求更稳', hot:80, action:'圆肩/驼背/骨盆前倾等体态问题人群庞大且焦虑真实，内容比减肥更不容易违规。' },
      { name:'「中老年/孕产」细分有空间', hot:76, action:'这些细分人群在健身赛道内容供给少，需求却明确，容易做出差异化。' },
      { name:'AI 生成身材图风险提示', hot:72, action:'用 AI 生成身材对比图冒充真实效果，属于虚假内容，被举报会直接影响账号权重。' }
    ]
  },
  '家居': {
    opp: [
      { name:'家居「好物清单」稳定带货', hot:93, action:'「出租屋改造」「小户型收纳」类内容天然带购买清单，家居品类佣金 10%-30% 且复购稳定。' },
      { name:'「空间改造」内容强共情', hot:89, action:'改造前后对比是家居赛道最强形式，互动率高，也更容易被品牌看中做商单。' },
      { name:'家居「定制/软装」咨询变现', hot:84, action:'有设计能力的可以做软装咨询或方案定制（299-2999 元），客单价远高于带货。' },
      { name:'「清洁收纳」高频刚需', hot:80, action:'清洁用品和收纳工具是家居赛道复购最高的品类，适合做系列内容持续带。' },
      { name:'「装修避坑」内容建立权威', hot:76, action:'装修踩坑类专业性强、信任度高，容易接到装修/建材类商单。' }
    ],
    know: [
      { c:'拍摄', t:'家居内容必须干净：先清掉杂物再拍，画面越简洁越显专业，也越容易被推荐。' },
      { c:'选题', t:'「小空间」比「大平层」更有市场，多数用户面对的是小户型，共情度更高。' },
      { c:'结构', t:'好物推荐要给「解决了什么具体问题」，只讲好看很难让人下单。' },
      { c:'标题', t:'标题写面积 + 痛点（10㎡ / 没有衣柜 / 收纳爆炸），精准人群一眼对号入座。' },
      { c:'带货', t:'家居品建议拍「使用中的样子」而不是白底图，真实场景转化率高出一截。' }
    ],
    fresh: [
      { name:'「租房也能改造」需求持续上涨', hot:81, action:'可拆卸、无损安装的家居品在租房人群里需求明确，是家居赛道最容易起量的方向。' },
      { name:'「智能家居」内容关注度提升', hot:77, action:'智能音箱/灯光/扫拖机器人的联动场景内容增长快，客单价也高于普通家居品。' },
      { name:'「AI 效果图」标注要求', hot:71, action:'用 AI 生成装修效果图必须标注，不能冒充真实案例，这类虚假内容处罚偏重。' }
    ]
  },
  '职场': {
    opp: [
      { name:'职场「简历/面试」知识付费', hot:93, action:'简历优化和面试辅导是职场赛道最刚需的付费点，单次 99-499 元，需求常年稳定。' },
      { name:'「办公技能」教程长期搜索', hot:89, action:'Excel/PPT/AI 工具类内容长期吃搜索流量，可挂课程或接办公软件类商单。' },
      { name:'「副业/搞钱」人群变现', hot:85, action:'职场人群副业需求强，做副业方法类内容可对接训练营或社群，转化链清晰。' },
      { name:'「职业规划」咨询服务', hot:81, action:'做 1v1 职业咨询（199-999 元/次），专业性强、复购和转介绍都好。' },
      { name:'职场「办公好物」轻带货', hot:76, action:'人体工学椅/显示器支架/键鼠等办公好物客单价高，用真实办公场景带出转化。' }
    ],
    know: [
      { c:'内容', t:'职场内容的价值是「可立刻用」：给模板、给话术、给步骤，比讲道理涨粉快得多。' },
      { c:'选题', t:'「具体场景 + 标准答案」是最稳的结构：领导问你加班吗怎么答、离职怎么说。' },
      { c:'合规', t:'别泄露前公司内部信息、别做「教你钻空子」类内容，容易引发法律和平台风险。' },
      { c:'标题', t:'标题带身份和场景（应届生/转行/汇报/涨薪谈判），精准人群点击率显著更高。' },
      { c:'形式', t:'对话截图/文字卡片形式在职场赛道传播力强，制作成本也低，适合高频更新。' }
    ],
    fresh: [
      { name:'「AI 工具提效」内容热度高', hot:83, action:'讲清楚「用 AI 把这件事从 3 小时压到 20 分钟」比罗列工具清单更受欢迎，也更好接商单。' },
      { name:'「考公/考编/考证」人群稳定', hot:78, action:'备考人群付费意愿强、周期长，适合做资料包或陪学社群。' },
      { name:'「裁员/换赛道」内容需谨慎', hot:73, action:'涉及行业裁员等话题容易被判定制造焦虑，建议用「我自己的经历」口吻，避免绝对化表述。' }
    ]
  },
  '学习': {
    opp: [
      { name:'学习「资料包/笔记」轻变现', hot:92, action:'把整理的笔记、模板、错题集做成虚拟资料，在小红书虚拟店铺售卖，一次上架长期卖。' },
      { name:'「学习方法」课程化', hot:88, action:'番茄法/记忆法/笔记法做成体系课或打卡营（99-499 元），学习赛道知识付费接受度高。' },
      { name:'「考公考研考证」人群变现', hot:85, action:'备考人群付费意愿强，可做陪学社群、资料包、1v1 规划，周期长、复购好。' },
      { name:'「效率工具」挂车带货', hot:80, action:'文具/平板配件/学习机等客单价可观，用真实学习场景带出转化。' },
      { name:'「陪学直播」陪伴型变现', hot:75, action:'无人露脸的陪学直播门槛低，靠氛围和时长积累粉丝，后续可接课程转化。' }
    ],
    know: [
      { c:'内容', t:'学习内容的杀手锏是「可打印/可照做」，给出成品模板比讲方法论更能带来收藏。' },
      { c:'选题', t:'「我考了 X 分的方法」比「高效学习法」可信度高一档，具体成绩是最强背书。' },
      { c:'结构', t:'把长周期拆成「7 天/30 天计划」，用户才知道从哪里开始，转化路径才清楚。' },
      { c:'标题', t:'标题写身份 + 结果 + 时间（二本 / 上岸 / 90 天）比抽象形容词有效得多。' },
      { c:'合规', t:'别做「保过/包上岸」承诺，也不要做学历代办类内容，属于高压线。' }
    ],
    fresh: [
      { name:'「AI 辅助学习」内容增长快', hot:81, action:'怎么用 AI 做错题整理、概念讲解、口语练习，是当前学习赛道最容易出爆款的角度。' },
      { name:'「虚拟资料售卖」通道稳定', hot:78, action:'低价资料包客单低但决策快，适合作为第一批付费用户的入口，再引导到高价课。' },
      { name:'「陪学直播」仍是低门槛起号方式', hot:74, action:'不需要露脸和口才，靠真实学习画面就能积累粉丝，适合冷启动期。' }
    ]
  },
  '情感': {
    opp: [
      { name:'情感「咨询/倾听」服务变现', hot:91, action:'开通付费咨询或倾听服务（9.9-199 元/次），情感赛道付费意愿高、复购好。' },
      { name:'「关系沟通」课程化', hot:87, action:'把沟通技巧做成体系课或训练营（99-599 元），比单篇内容变现天花板高得多。' },
      { name:'「脱单/相亲」资料服务', hot:82, action:'做择偶标准梳理、相亲话术、形象建议等轻咨询，需求明确、转化路径短。' },
      { name:'「情绪疗愈」内容 + 好物', hot:78, action:'情绪类内容可带香薰/书籍/手账等疗愈好物，客单价不高但转化自然。' },
      { name:'「树洞/匿名投稿」社群变现', hot:74, action:'用匿名投稿做内容素材沉淀粉丝，再建社群做长期陪伴型付费。' }
    ],
    know: [
      { c:'内容', t:'情感内容的核心是「替用户说出他说不出口的话」，共鸣比讲道理有用得多。' },
      { c:'选题', t:'从「一个具体的小场景」切入（他回消息变慢了），比讨论抽象关系更容易爆。' },
      { c:'合规', t:'涉及心理问题的内容要做免责提示，严禁诊断或替代专业心理治疗，违者风险极高。' },
      { c:'标题', t:'标题用第一人称或对话口吻代入感最强，情感赛道标题的代入感直接决定点击。' },
      { c:'互动', t:'评论区认真回应用户故事，情感赛道的评论区是最重要的信任资产，别敷衍。' }
    ],
    fresh: [
      { name:'「情绪价值」类内容需求持续', hot:80, action:'用户更愿意为「被理解」停留，情绪疗愈方向的内容完播和互动都优于说教型内容。' },
      { name:'心理咨询类内容审核趋严', hot:78, action:'涉及抑郁/焦虑等话题的表述要严格谨慎，只做陪伴和经验分享，不做任何诊断性表述。' },
      { name:'「关系边界感」话题热度上升', hot:74, action:'边界感、原生家庭等话题讨论度高，但要控制情绪浓度，避免制造对立和焦虑。' }
    ]
  },
  '心理': {
    opp: [
      { name:'一对一咨询预约（主页统一说明）', hot:93, action:'内容里不出现价格和联系方式，只在主页简介用一句话说明「预约方式」，避免被判站外导流；单次咨询定价按你的受训背景与年限来，别用低价冲量，低价会筛掉真正需要长程工作的来访者。' },
      { name:'团体工作坊 / 成长小组', hot:89, action:'6-10 人的主题小组（亲密关系、原生家庭、情绪管理），一期 4-8 次，客单 1980-3980。比一对一更省时间，也更容易在小红书讲清楚「这一期解决什么问题」。' },
      { name:'家长课堂 / 亲子沟通课', hot:87, action:'家长是付费意愿最强的一群人，且不需要「承认自己有心理问题」就能下单，心理负担低。做成 2 小时线上课或 4 周训练营都行。' },
      { name:'企业 EAP / 学校与机构合作', hot:82, action:'面向 HR、学校心理老师、社区机构做讲座或年度服务。这条线单笔金额大、不依赖粉丝量，适合作为稳定收入底盘。' },
      { name:'科普专栏 / 电子手册', hot:78, action:'把已经爆过的笔记整理成一份《常见关系困境应对手册》，作为低价入口（29-99 元），同时是很好的主页「专业度证明」。' }
    ],
    know: [
      { c:'合规', t:'最硬的一条：不做诊断、不承诺疗效、不替代治疗。可以说「这在心理学上通常和……有关」，不能说「你这是XX症」。被举报时，前一种表述是科普，后一种是非法行医。' },
      { c:'合规', t:'不蹭悲剧性社会新闻做选题（自杀、伤医、家庭惨案）。这类内容流量大但伦理风险极高，平台也会限流。' },
      { c:'选题', t:'爆款结构是「一个具体场景 + 一句能直接照着说的话」。比如「妈，我们屋东西乱，您别帮着收拾了」——比讲十句「建立边界感」有用。' },
      { c:'标题', t:'第二人称提问比专业术语点击高得多。「你是不是也不敢提要求」＞「亲密关系中的自我主张」。术语留到正文里建立专业度。' },
      { c:'互动', t:'评论区不做咨询、不接个案、不隔空诊断。统一置顶一句「本内容为科普分享，不构成咨询建议，如有需要请寻求当地专业帮助」，既是伦理也是护身符。' },
      { c:'人设', t:'心理咨询师账号最值钱的不是知识量，是「稳定感」。别追热点、别用夸张标题、别卖焦虑——你的内容风格本身就是专业资质的一部分。' }
    ],
    fresh: [
      { name:'心理科普需求上升，但审核同步收紧', hot:84, action:'平台对「抑郁/焦虑/疗愈」类表述审核明显变严。稳妥做法：只描述现象和应对，不给结论、不下判断、不出现「治愈」二字。' },
      { name:'「关系句式」类内容收藏率最高', hot:82, action:'能直接抄走的一句话（怎么开口、怎么拒绝、怎么表达需求），收藏率远高于理论科普，也更容易被转发给伴侣/父母。' },
      { name:'图文清单 + 口播组合起号更快', hot:76, action:'同一主题先发图文清单（好收藏），三天后发同主题口播（好涨粉），两条互相导流，比只做一种形式快。' }
    ]
  },
  '宠物': {
    opp: [
      { name:'宠物「用品测评」高复购带货', hot:94, action:'猫粮/猫砂/驱虫是宠物赛道复购最高的品类，佣金 10%-30%，一次建立信任能长期带。' },
      { name:'「养宠知识」付费咨询', hot:88, action:'新手养宠焦虑真实，可做喂养方案、行为纠正咨询（49-299 元/次），需求明确。' },
      { name:'「宠物用品自制」差异化变现', hot:84, action:'做猫窝/零食/玩具的手作或配方教程，内容独特、容易形成记忆点，还能卖成品。' },
      { name:'「宠物寄养/上门喂养」本地服务', hot:80, action:'本地化服务客单价高、复购强，靠内容积累同城信任后接单很稳。' },
      { name:'「宠物摄影/生日照」本地变现', hot:75, action:'宠物摄影属于高情绪价值消费，同城接单定价空间大。' }
    ],
    know: [
      { c:'内容', t:'宠物内容的流量来自「真实瞬间」：抓拍、日常、翻车现场，比摆拍更容易爆。' },
      { c:'选题', t:'「猫咪行为解读」类内容长期有效，铲屎官永远想知道它在想什么。' },
      { c:'合规', t:'严禁给宠物用药建议或疾病诊断，只讲自己的经历，涉及健康一律建议就医。' },
      { c:'标题', t:'标题带宠物身份（新手铲屎官/多猫家庭/养狗 3 年）精准度明显更高。' },
      { c:'带货', t:'宠物用品一定要拍毛孩子真实吃的/用的样子，摆拍食盆的转化率很差。' }
    ],
    fresh: [
      { name:'「科学养宠」内容信任度高', hot:81, action:'讲营养配比、行为科学的内容更容易被收藏，也更容易接到正规品牌商单。' },
      { name:'宠物用品安全话题受关注', hot:77, action:'成分安全、材质安全类内容讨论度高，做「避坑」型内容天然有信任优势。' },
      { name:'「宠物友好」场景内容增长', hot:73, action:'宠物友好店铺/出行方式等内容有本地属性，适合和探店类内容结合变现。' }
    ]
  },
  '健康': {
    opp: [
      { name:'健康「作息/饮食」打卡营', hot:91, action:'把作息调整、饮食习惯做成 21 天打卡营（99-299 元），健康赛道坚持型付费复购好。' },
      { name:'「养生好物」稳健带货', hot:87, action:'花茶/养生壶/按摩仪等客单价可观，佣金 15%-30%，用真实使用场景带出转化。' },
      { name:'「体重管理」轻咨询', hot:83, action:'做饮食结构建议和体重管理陪伴（199-999 元），需求真实但要严守合规边界。' },
      { name:'「中医养生」内容 + 好物', hot:79, action:'节气养生、食补类内容长期有搜索量，可带养生食材和器材，但禁止医疗功效表述。' },
      { name:'「运动康复/体态」细分变现', hot:75, action:'久坐人群的体态和酸痛问题需求明确，可做课程或陪练服务，比泛健康更容易起量。' }
    ],
    know: [
      { c:'合规', t:'健康赛道是审核最严的品类：严禁治疗/治愈/替代药物类表述，只讲个人生活经验和感受。' },
      { c:'内容', t:'给「可执行的小习惯」比自己讲一堆理论有效，用户要的是今天能做什么。' },
      { c:'选题', t:'睡眠、久坐、护眼、颈椎是上班族最高频的四个痛点，围绕它们做系列内容最稳。' },
      { c:'标题', t:'标题带人群和场景（久坐党/熬夜党/早八人），比「养生小知识」点击率高得多。' },
      { c:'免责', t:'每条健康相关内容都建议加一句「个人经验分享，身体不适请及时就医」，保护自己。' }
    ],
    fresh: [
      { name:'「睡眠改善」内容搜索量上升', hot:80, action:'入睡困难是极普遍的问题，睡眠类内容收藏率高，适合做系列并带助眠好物。' },
      { name:'健康类内容审核持续收紧', hot:78, action:'功效、疗效类表述现在判定更快，务必把所有效果表述改写成主观体验描述。' },
      { name:'「轻养生/朋克养生」人群年轻化', hot:74, action:'年轻人养生更看重「简单不费劲」，把传统养生翻译成年轻人能执行的动作更容易传播。' }
    ]
  },
  '摄影': {
    opp: [
      { name:'摄影「修图/预设」虚拟产品', hot:92, action:'把调色预设、修图模板做成虚拟商品售卖，一次制作长期售卖，摄影赛道利润最高的一条线。' },
      { name:'「约拍/写真」本地服务', hot:88, action:'约拍和写真客单价高（399-2999 元），靠内容积累同城信任后接单稳定。' },
      { name:'「摄影教学」课程化', hot:84, action:'手机摄影/人像/旅行摄影做成系列课（99-599 元），摄影学习需求长期存在。' },
      { name:'「器材测评」商单 + 带货', hot:80, action:'相机镜头配件客单价高，摄影器材商单报价也高于平均水平。' },
      { name:'「图片授权/图库」被动收入', hot:75, action:'把优质作品授权给图库或品牌使用，属于一次拍摄多次变现的模型。' }
    ],
    know: [
      { c:'内容', t:'摄影内容要「给参数」：光圈快门 ISO 和拍摄位置，只放好看的照片带不来关注。' },
      { c:'选题', t:'「手机也能拍」比「专业器材」受众大得多，用手机拍的对比内容最容易涨粉。' },
      { c:'结构', t:'把教程拆成「原片 → 参数 → 调色 → 成片」四步，可复制性直接决定收藏率。' },
      { c:'标题', t:'标题写场景 + 效果（逆光 / 冷白皮 / 电影感）比「拍照技巧」精准且点击更高。' },
      { c:'版权', t:'别搬运他人作品，用 AI 生成的图要标注；摄影赛道对版权问题极其敏感。' }
    ],
    fresh: [
      { name:'「AI 修图/扩图」工具流内容热', hot:81, action:'讲清楚 AI 修图能省多少时间、能解决什么具体问题，比罗列工具更有说服力。' },
      { name:'「手机摄影」人群持续扩大', hot:78, action:'绝大多数用户只用手机拍照，手机摄影内容的天花板远高于专业器材内容。' },
      { name:'AI 图片标注要求', hot:73, action:'发布 AI 生成图片需要标注，用 AI 图参赛或冒充实拍会引发严重的信任和平台风险。' }
    ]
  },
  'AI工具': {
    opp: [
      { name:'「AI 工具教程」课程化变现', hot:94, action:'把 AI 工具实操做成体系课或陪跑营（199-1999 元），AI 工具赛道付费意愿是所有品类里最高的之一，需求仍在增长。' },
      { name:'「AI 提效模板」虚拟产品', hot:90, action:'把提示词、工作流、模板打包成虚拟商品售卖，边际成本为零，适合先跑量再涨价。' },
      { name:'「AI 代做」服务变现', hot:86, action:'帮客户做 AI 出图、文案、视频、PPT 等代做服务，客单价直接、交付周期短，适合快速验证。' },
      { name:'「企业 AI 培训」高单价', hot:82, action:'给中小企业做 AI 工具落地培训（按场收费），是 AI 赛道客单价最高的方向。' },
      { name:'「AI 工具测评」商单 + 联盟', hot:78, action:'AI 产品推广需求旺盛，测评类内容既有商单也有联盟佣金，且内容可复用。' }
    ],
    know: [
      { c:'内容', t:'AI 工具内容最忌讳罗列功能：只讲「解决了什么具体问题、省了多少时间」，用户才会留下来。' },
      { c:'选题', t:'「同一个任务，AI 做 vs 我做」的对比形式，是这个赛道目前最容易被转发的内容结构。' },
      { c:'结构', t:'教程要给「可直接复制的提示词」，只讲思路的内容收藏率会低一截。' },
      { c:'标题', t:'标题写具体成果（10 分钟做完 3 小时的事）比「AI 太强了」有效得多。' },
      { c:'合规', t:'别夸大 AI 能力、别推荐来源不明的工具，也别做「AI 一键生成赚钱」类诱导表述。' }
    ],
    fresh: [
      { name:'「AI + 具体职业」是最优切口', hot:85, action:'AI + 会计 / 教师 / 律师 / 电商 这类垂直结合内容竞争少、付费意愿高，比泛 AI 内容更好做。' },
      { name:'「本地/免费 AI 工具」关注度高', hot:80, action:'隐私敏感和成本敏感人群对本地部署方案兴趣上升，讲清门槛和优缺点就能带来精准粉丝。' },
      { name:'AI 生成内容合规要求', hot:77, action:'平台对 AI 生成内容的识别和标注要求在收紧，做 AI 内容的人自己要先把标注做规范。' }
    ]
  },
  '个人IP': {
    opp: [
      { name:'「个人 IP 陪跑」高客单变现', hot:93, action:'把从 0 到 1 做号的经验做成陪跑服务（999-9999 元），个人 IP 赛道客单价天花板很高。' },
      { name:'「知识付费产品化」', hot:89, action:'把经验做成课程/社群/专栏，一次沉淀长期售卖，是个人 IP 最核心的资产。' },
      { name:'「商单 + 代言」品牌合作', hot:85, action:'个人 IP 的商单溢价来自人设匹配度，报价可以比同粉丝量泛号高 30%-50%。' },
      { name:'「私域社群」长期复购', hot:81, action:'把粉丝沉淀到社群做会员制，复购率远高于单次带货或单次商单。' },
      { name:'「线下分享/企业内训」', hot:76, action:'线上 IP 转线下的客单价通常是线上的 3-10 倍，且能反哺线上影响力。' }
    ],
    know: [
      { c:'定位', t:'个人 IP 的第一步是「说清楚你是谁、帮谁解决什么」，定位模糊的账号涨粉一定慢。' },
      { c:'内容', t:'人设靠「真实细节」立住：你的经历、你的观点、你的失败，比成功案例更能建立连接。' },
      { c:'节奏', t:'个人 IP 要固定更新节奏和内容栏目，让用户形成「每周三看她更新」的期待。' },
      { c:'标题', t:'带第一人称和身份（做了 5 年运营的 / 35 岁转行的），精准人群的信任成本最低。' },
      { c:'合规', t:'不要承诺收益和结果，别做「跟我做一定赚钱」类表述，这是知识付费最大的合规雷区。' }
    ],
    fresh: [
      { name:'「一人公司 / 个人小生意」内容热', hot:84, action:'小而美的个人商业模式内容关注度在涨，讲清楚一个人怎么跑通闭环比讲宏大叙事更有市场。' },
      { name:'「IP + AI」效率组合', hot:80, action:'用 AI 辅助内容生产让个人 IP 的更新频率提上来，是当前最实用的差异化打法。' },
      { name:'知识付费合规要求明确', hot:76, action:'课程和陪跑类服务要避免任何收益承诺，明确交付边界和服务内容，能显著降低纠纷风险。' }
    ]
  },
  '三农': {
    opp: [
      { name:'三农「原产地直发」带货', hot:93, action:'产地实拍 + 直发模式信任度极高，农产品佣金 10%-25%，复购强、退货率低。' },
      { name:'「乡村生活」内容流量红利', hot:89, action:'真实的乡村日常、农忙、做饭内容完播率高，平台对三农内容有流量扶持倾向。' },
      { name:'「土特产加工/真空包装」增值', hot:85, action:'把初级农产品做成即食、礼盒、组合装，客单价能提升 2-3 倍。' },
      { name:'「农技知识」付费与商单', hot:80, action:'种植养殖技术类内容精准度高，可接农资商单或做付费答疑。' },
      { name:'「乡村旅游/采摘」本地变现', hot:75, action:'采摘园、农家乐挂团购，是三农账号很自然的本地化收入。' }
    ],
    know: [
      { c:'内容', t:'三农内容的最大优势是「真实」，不需要精致，但必须让人看到真干活、真环境、真产品。' },
      { c:'选题', t:'「从地里到餐桌」的完整链路是最能建立信任的结构，用户想知道东西从哪来。' },
      { c:'拍摄', t:'产地背景、天气、手上的泥土都是信任资产，别为了好看把场景拍得不像农村。' },
      { c:'标题', t:'标题写明产地和当季（现摘/头茬/本周下树），比「超好吃」更能带来下单。' },
      { c:'合规', t:'农产品不要做「养生/治病」功效表述，也不能用「最」等极限词，避免广告法风险。' }
    ],
    fresh: [
      { name:'「县域好物」推荐通道', hot:80, action:'各地县域好物和助农项目需求上升，加入这类项目能获得额外流量和供应链支持。' },
      { name:'「农产品溯源」内容受重视', hot:77, action:'把采摘、分拣、打包过程拍出来就是最好的信任背书，也是差异化竞争点。' },
      { name:'「新农人」人设红利', hot:74, action:'返乡、大学生种地这类人设内容天然带故事性，比纯卖货账号更容易被推荐。' }
    ]
  },
  '教育': {
    opp: [
      { name:'教育「课程 + 陪跑」体系变现', hot:93, action:'把教学能力做成体系课 + 打卡陪跑（299-2999 元），教育赛道家长付费意愿强、复购好。' },
      { name:'「学科资料」轻量变现', hot:89, action:'整理习题、笔记、学习规划做成电子资料售卖，客单低但决策快，适合做第一批付费。' },
      { name:'「升学规划咨询」高客单', hot:85, action:'志愿填报、升学路径规划属于高客单咨询（千元级），且季节性需求集中。' },
      { name:'「教育好物」带货', hot:80, action:'学习机、文具、书籍客单价可观，用真实教学场景带出转化。' },
      { name:'「家长课堂」人群变现', hot:76, action:'做「怎么陪孩子学习」类家长内容，人群精准且付费意愿高于学生本人。' }
    ],
    know: [
      { c:'合规', t:'教育赛道严禁承诺成绩提升和升学结果，也不要做「押题/保过」类表述，违规成本极高。' },
      { c:'内容', t:'给「可打印的学习材料」是教育赛道最强的引流钩子，收藏率远高于纯讲解。' },
      { c:'选题', t:'围绕「家长最焦虑的三件事」做内容：不会教、管不住、看不出进步。' },
      { c:'标题', t:'标题写年级 + 具体问题（小学三年级 / 作文写不出来），精准人群一眼识别。' },
      { c:'形式', t:'板书、手写、屏幕录制等形式天然有「在教学」的可信感，比口播更有说服力。' }
    ],
    fresh: [
      { name:'「AI 辅助教学」内容热度上升', hot:81, action:'怎么用 AI 出题、批改、讲解，是教育赛道目前最容易出爆款也最容易接到商单的方向。' },
      { name:'「双减后素质教育」细分机会', hot:77, action:'阅读、科学、编程等素质类内容政策友好，家长接受度高。' },
      { name:'教育培训类内容审核趋严', hot:75, action:'涉及学科培训的表述要格外谨慎，避免任何结果承诺和资质暗示。' }
    ]
  },
  '汽车': {
    opp: [
      { name:'汽车「用车/提车」内容商单', hot:92, action:'汽车类商单单价在所有品类里靠前，提车、用车、选车内容都能自然接入。' },
      { name:'「选车指南」长期搜索流量', hot:88, action:'「10 万预算买什么」类内容长期吃搜索流量，粉丝转化咨询的意愿也强。' },
      { name:'「车载好物」高客单带货', hot:84, action:'行车记录仪/收纳/香氛等车载用品客单价可观，佣金 15%-30%，转化稳定。' },
      { name:'「车衣/改装/保养」本地服务', hot:80, action:'本地化汽车服务客单价高，靠内容积累信任后接单或对接门店。' },
      { name:'「二手车捡漏」垂直变现', hot:76, action:'二手车选买内容人群精准、决策周期长但客单价高，可对接平台佣金。' }
    ],
    know: [
      { c:'内容', t:'汽车内容要给「对比和取舍」：同价位横向对比 + 明确说出适合谁，比单吹一台车更有说服力。' },
      { c:'拍摄', t:'车内视角、后备箱空间、后排腿部空间是用户最关心的画面，必须实拍。' },
      { c:'选题', t:'「预算 + 用途」结构最实用（15 万 / 家用代步 / 一年 1 万公里），用户能对号入座。' },
      { c:'标题', t:'标题写价格和场景（15 万 / 通勤 / 家用）比「超值好车」精准得多。' },
      { c:'合规', t:'不做「零首付/包过户」等金融类诱导表述，也不要用绝对化用语描述性能。' }
    ],
    fresh: [
      { name:'「新能源用车成本」内容需求高', hot:81, action:'充电费用、保养成本、续航实测等实际用车数据关注度高，比参数表更有说服力。' },
      { name:'「智能座舱/AI 辅助驾驶」关注上升', hot:78, action:'智能功能体验测评是当前汽车内容的流量增长点，但表述要克制、不能夸大能力。' },
      { name:'「汽车 + 出行生活」融合', hot:73, action:'自驾游、露营、通勤等场景化内容更容易跨圈触达非汽车兴趣人群。' }
    ]
  },
  '二次元': {
    opp: [
      { name:'二次元「谷子/周边」带货', hot:92, action:'周边、手办、痛包、徽章佣金 15%-40%，二次元用户复购和情感投入都极高。' },
      { name:'「插画/头像定制」服务', hot:88, action:'约稿画头像、OC 设定、角色设计（50-2000 元），技能直接变现，需求稳定。' },
      { name:'「Cos/妆造」本地与线上变现', hot:84, action:'妆造接单、约拍、道具定制都是高客单服务，靠内容积累作品集就能接单。' },
      { name:'「同人创作」内容变现', hot:80, action:'同人图文、同人曲、同人手作可走平台激励或众筹，需要注意版权边界。' },
      { name:'「二次元授课」技能付费', hot:75, action:'教画画、剪辑、妆造、日语等技能课（99-999 元），圈内付费意愿强。' }
    ],
    know: [
      { c:'内容', t:'二次元内容的核心是「作品质量」：发自己的原创作品永远比搬运和讨论更涨粉。' },
      { c:'版权', t:'同人创作要尊重原 IP 授权边界，商用需谨慎；这是二次元赛道最大的风险点。' },
      { c:'选题', t:'教程类（怎么画手、怎么贴假发）+ 成品展示的组合，涨粉效率最高。' },
      { c:'标题', t:'标题带作品名或角色名更容易被搜索到，二次元人群的搜索行为很集中。' },
      { c:'互动', t:'认真回复圈内评论、参与话题挑战，二次元社群的黏性和传播力都很强。' }
    ],
    fresh: [
      { name:'「国漫/国创」内容关注度上升', hot:80, action:'国创作品热度在涨，相关二创和解读内容有增量空间。' },
      { name:'「AI 绘画」在二次元的合规用法', hot:77, action:'AI 出图需标注且不能用于冒充他人作品或商用侵权，圈内对 AI 图敏感度高，要提前说明。' },
      { name:'「痛包/谷子收纳」小而美需求', hot:74, action:'周边收纳和展示类内容精准触达收藏玩家，带货转化稳定。' }
    ]
  },
  '创业': {
    opp: [
      { name:'「小生意实操」陪跑变现', hot:92, action:'把真实的小生意经验做成陪跑（999-9999 元），创业赛道客单价高，但必须避免任何收益承诺。' },
      { name:'「商业复盘」内容建立权威', hot:88, action:'公开自己的真实数据和踩坑过程，是最快建立专业信任的方式，也能带来高质商单。' },
      { name:'「工具 + 方法」课程化', hot:84, action:'把选址、算账、选品、招人等方法做成课程或模板包，属于轻交付高毛利产品。' },
      { name:'「创业好物/设备」带货', hot:79, action:'开店设备、办公用品、进销存工具等客单价可观，用真实经营场景带出转化。' },
      { name:'「企业号代运营」B 端收入', hot:75, action:'有运营能力的可以接中小企业内容代运营（3000-20000/月），比 C 端更稳定。' }
    ],
    know: [
      { c:'合规', t:'创业和副业内容严禁承诺收益，也不要展示高收益截图诱导，这是平台重点整治的方向。' },
      { c:'内容', t:'「真实数字」是最强说服力：成本、利润、时间投入都摊开讲，比讲理论更被信任。' },
      { c:'选题', t:'「一个人就能跑通的小生意」这类具体方向，比「创业思维」类抽象内容更受欢迎。' },
      { c:'标题', t:'标题写投入和结果（3000 元起步 / 第 3 个月回本）比「月入十万」安全也更可信。' },
      { c:'结构', t:'把完整链路拆成「选品 → 成本 → 获客 → 交付」，让人看到可执行性才会付费。' }
    ],
    fresh: [
      { name:'「一人公司/独立开发者」热度上升', hot:83, action:'小而美的个人商业模式内容增长快，低投入、可验证的路径最受欢迎。' },
      { name:'AI 助力小生意的工具流', hot:80, action:'用 AI 做文案、设计、客服、数据分析，是目前小生意降本最实际的方向。' },
      { name:'副业类内容审核持续收紧', hot:77, action:'收益承诺、引流到站外付费等表述判定变快，所有内容都要去掉绝对化收益描述。' }
    ]
  },
  '其他': null
};

/* 赛道匹配：把客户填写的赛道名归一化到上面 22 个 profile
 * 例："美妆护肤"→美妆、"AI工具"→AI工具、"个人IP"→个人IP、识别不到→'' (通用) */
const TRACK_KEYS = Object.keys(TRACK_PROFILES).filter(k => TRACK_PROFILES[k]);

/* ============================================================
 * V6.60 热搜词榜（对标新榜旗下新红「流量分析」）
 * ------------------------------------------------------------
 * 设计前提（继承 V6.57 数据诚实化铁律）：
 *   我们不接小红书官方关键词 API（没有开放接口），所以**绝不伪造"实时搜索量"**。
 *   这里做的是一份【人工整理的赛道热词库】：每个赛道几十个真实在用的搜索词，
 *   按「热度分层 + 竞争度 + 内容形态建议」组织，服务端按日期+时槽稳定轮换。
 *   客户看到的是「值得布局的词」，不是「平台实时搜索量」——页面文案如实说明。
 *   有 AI Key 时可让 AI 基于这个词库补充 3 条「当下更适合的词」。
 * ============================================================ */
const KEYWORD_LIB = {
  '美妆': [
    {k:'早C晚A',        heat:96, comp:88, type:'科普'},
    {k:'伪素颜妆',      heat:94, comp:72, type:'教程'},
    {k:'油皮粉底液',    heat:92, comp:76, type:'测评'},
    {k:'敏感肌修复',    heat:91, comp:65, type:'经验'},
    {k:'黄皮显白口红',  heat:90, comp:70, type:'清单'},
    {k:'学生党彩妆',    heat:88, comp:58, type:'清单'},
    {k:'妆容教程',      heat:87, comp:90, type:'教程'},
    {k:'护肤品成分',    heat:85, comp:62, type:'科普'},
    {k:'换季护肤',      heat:84, comp:55, type:'经验'},
    {k:'遮瑕不卡粉',    heat:82, comp:60, type:'技巧'},
    {k:'平价替代',      heat:81, comp:66, type:'清单'},
    {k:'新手化妆入门',  heat:80, comp:52, type:'教程'},
    {k:'卸妆不闷痘',    heat:78, comp:48, type:'经验'},
    {k:'眼妆教程',      heat:76, comp:74, type:'教程'},
    {k:'防晒怎么选',    heat:75, comp:50, type:'科普'}
  ],
  '穿搭': [
    {k:'通勤穿搭',      heat:95, comp:80, type:'合集'},
    {k:'小个子穿搭',    heat:94, comp:70, type:'合集'},
    {k:'秋冬穿搭',      heat:93, comp:78, type:'合集'},
    {k:'显瘦穿搭',      heat:91, comp:68, type:'技巧'},
    {k:'基本款搭配',    heat:89, comp:56, type:'公式'},
    {k:'微胖穿搭',      heat:87, comp:60, type:'合集'},
    {k:'叠穿公式',      heat:86, comp:54, type:'公式'},
    {k:'一衣多穿',      heat:85, comp:52, type:'技巧'},
    {k:'梨形身材',      heat:84, comp:58, type:'合集'},
    {k:'氛围感穿搭',    heat:82, comp:64, type:'合集'},
    {k:'约会穿搭',      heat:80, comp:56, type:'合集'},
    {k:'学生党穿搭',    heat:79, comp:50, type:'清单'},
    {k:'复古风搭配',    heat:77, comp:46, type:'合集'},
    {k:'牛仔外套',      heat:75, comp:44, type:'单品'},
    {k:'显高神器',      heat:73, comp:48, type:'清单'}
  ],
  '美食': [
    {k:'空气炸锅食谱',  heat:95, comp:72, type:'教程'},
    {k:'一人食',        heat:93, comp:62, type:'合集'},
    {k:'懒人快手菜',    heat:92, comp:66, type:'教程'},
    {k:'减脂餐',        heat:91, comp:70, type:'教程'},
    {k:'早餐食谱',      heat:89, comp:58, type:'合集'},
    {k:'周末探店',      heat:87, comp:74, type:'探店'},
    {k:'家常菜教程',    heat:86, comp:76, type:'教程'},
    {k:'甜品做法',      heat:84, comp:60, type:'教程'},
    {k:'奶茶平替',      heat:83, comp:54, type:'配方'},
    {k:'空气炸锅炸物',  heat:81, comp:52, type:'教程'},
    {k:'下饭菜',        heat:80, comp:56, type:'教程'},
    {k:'摆摊小吃',      heat:78, comp:48, type:'配方'},
    {k:'低卡零食',      heat:76, comp:50, type:'清单'},
    {k:'电饭煲食谱',    heat:74, comp:44, type:'教程'},
    {k:'早餐不重样',    heat:72, comp:46, type:'合集'}
  ],
  '职场': [
    {k:'副业推荐',      heat:94, comp:82, type:'经验'},
    {k:'职场沟通',      heat:92, comp:68, type:'技巧'},
    {k:'简历模板',      heat:90, comp:64, type:'清单'},
    {k:'面试技巧',      heat:89, comp:72, type:'经验'},
    {k:'搞钱思路',      heat:88, comp:78, type:'经验'},
    {k:'职场穿搭',      heat:85, comp:58, type:'合集'},
    {k:'时间管理',      heat:84, comp:66, type:'方法'},
    {k:'情商话术',      heat:83, comp:60, type:'技巧'},
    {k:'下班后成长',    heat:81, comp:56, type:'经验'},
    {k:'应届生求职',    heat:80, comp:62, type:'经验'},
    {k:'摸鱼学',        heat:78, comp:50, type:'经验'},
    {k:'汇报技巧',      heat:76, comp:48, type:'技巧'},
    {k:'跳槽涨薪',      heat:75, comp:54, type:'经验'},
    {k:'一人公司',      heat:73, comp:44, type:'经验'},
    {k:'自由职业',      heat:72, comp:46, type:'经验'}
  ],
  '数码': [
    {k:'AI工具推荐',    heat:96, comp:80, type:'清单'},
    {k:'效率神器',      heat:93, comp:70, type:'清单'},
    {k:'平板生产力',    heat:90, comp:64, type:'测评'},
    {k:'手机拍照技巧',  heat:88, comp:68, type:'教程'},
    {k:'剪辑教程',      heat:87, comp:74, type:'教程'},
    {k:'AI绘画',        heat:86, comp:78, type:'教程'},
    {k:'办公软件技巧',  heat:84, comp:60, type:'教程'},
    {k:'桌面布置',      heat:82, comp:52, type:'合集'},
    {k:'平价耳机',      heat:80, comp:56, type:'测评'},
    {k:'护眼显示器',    heat:78, comp:48, type:'测评'},
    {k:'AI写文案',      heat:77, comp:66, type:'教程'},
    {k:'学生党笔记本',  heat:75, comp:54, type:'清单'},
    {k:'充电好物',      heat:73, comp:44, type:'清单'},
    {k:'数码收纳',      heat:71, comp:40, type:'合集'},
    {k:'效率App',       heat:70, comp:58, type:'清单'}
  ],
  '健身': [
    {k:'居家健身',      heat:94, comp:66, type:'教程'},
    {k:'减脂食谱',      heat:92, comp:70, type:'教程'},
    {k:'瘦腰训练',      heat:90, comp:62, type:'教程'},
    {k:'马甲线',        heat:88, comp:64, type:'教程'},
    {k:'徒手训练',      heat:86, comp:54, type:'教程'},
    {k:'体态矫正',      heat:85, comp:56, type:'教程'},
    {k:'拉伸放松',      heat:83, comp:48, type:'教程'},
    {k:'新手健身计划',  heat:82, comp:52, type:'计划'},
    {k:'办公室久坐',    heat:80, comp:46, type:'教程'},
    {k:'跳绳减肥',      heat:78, comp:50, type:'经验'},
    {k:'减脂餐搭配',    heat:77, comp:54, type:'清单'},
    {k:'翘臀训练',      heat:75, comp:48, type:'教程'},
    {k:'生理期运动',    heat:73, comp:42, type:'科普'},
    {k:'健身穿搭',      heat:71, comp:40, type:'合集'},
    {k:'增肌餐',        heat:70, comp:44, type:'教程'}
  ],
  '家居': [
    {k:'租房改造',      heat:94, comp:68, type:'合集'},
    {k:'收纳技巧',      heat:92, comp:66, type:'教程'},
    {k:'小户型装修',    heat:90, comp:70, type:'合集'},
    {k:'好物开箱',      heat:88, comp:72, type:'测评'},
    {k:'ins风卧室',     heat:86, comp:58, type:'合集'},
    {k:'厨房好物',      heat:84, comp:60, type:'清单'},
    {k:'清洁神器',      heat:83, comp:56, type:'清单'},
    {k:'客厅布置',      heat:81, comp:52, type:'合集'},
    {k:'平价家居',      heat:79, comp:48, type:'清单'},
    {k:'衣柜整理',      heat:78, comp:50, type:'教程'},
    {k:'香薰推荐',      heat:76, comp:44, type:'清单'},
    {k:'租房好物',      heat:75, comp:46, type:'清单'},
    {k:'窗边书桌',      heat:73, comp:40, type:'合集'},
    {k:'氛围灯',        heat:71, comp:42, type:'清单'},
    {k:'收纳盒',        heat:70, comp:38, type:'清单'}
  ],
  '学习': [
    {k:'学习方法',      heat:93, comp:64, type:'方法'},
    {k:'笔记方法',      heat:91, comp:60, type:'方法'},
    {k:'考研经验',      heat:89, comp:68, type:'经验'},
    {k:'英语学习',      heat:88, comp:70, type:'方法'},
    {k:'时间规划',      heat:86, comp:58, type:'方法'},
    {k:'读书笔记',      heat:84, comp:54, type:'合集'},
    {k:'效率工具',      heat:83, comp:62, type:'清单'},
    {k:'考公考编',      heat:81, comp:66, type:'经验'},
    {k:'专注力',        heat:79, comp:50, type:'方法'},
    {k:'错题本',        heat:77, comp:44, type:'方法'},
    {k:'知识管理',      heat:75, comp:48, type:'方法'},
    {k:'自律打卡',      heat:73, comp:46, type:'经验'},
    {k:'背书技巧',      heat:71, comp:42, type:'方法'},
    {k:'学习搭子',      heat:70, comp:40, type:'经验'},
    {k:'文具推荐',      heat:68, comp:44, type:'清单'}
  ],
  '情感': [
    {k:'恋爱观',        heat:92, comp:74, type:'观点'},
    {k:'异地恋',        heat:89, comp:62, type:'经验'},
    {k:'分手走出来',    heat:87, comp:66, type:'经验'},
    {k:'高情商聊天',    heat:86, comp:68, type:'技巧'},
    {k:'亲密关系',      heat:84, comp:58, type:'科普'},
    {k:'结婚前必看',    heat:82, comp:60, type:'观点'},
    {k:'情绪价值',      heat:81, comp:64, type:'观点'},
    {k:'社交技巧',      heat:79, comp:56, type:'技巧'},
    {k:'自我成长',      heat:78, comp:52, type:'经验'},
    {k:'断舍离',        heat:76, comp:46, type:'经验'},
    {k:'独处生活',      heat:74, comp:44, type:'经验'},
    {k:'情绪管理',      heat:73, comp:50, type:'方法'},
    {k:'原生家庭',      heat:71, comp:48, type:'科普'},
    {k:'治愈系',        heat:70, comp:42, type:'合集'},
    {k:'内耗',          heat:69, comp:46, type:'经验'}
  ],
  '心理': [
    {k:'亲密关系',      heat:93, comp:66, type:'科普'},
    {k:'边界感',        heat:91, comp:58, type:'观点'},
    {k:'原生家庭',      heat:89, comp:62, type:'科普'},
    {k:'情绪内耗',      heat:87, comp:54, type:'经验'},
    {k:'沟通句式',      heat:86, comp:44, type:'技巧'},
    {k:'自我觉察',      heat:84, comp:48, type:'方法'},
    {k:'讨好型人格',    heat:83, comp:56, type:'科普'},
    {k:'高敏感',        heat:81, comp:46, type:'科普'},
    {k:'亲子沟通',      heat:80, comp:52, type:'技巧'},
    {k:'婚姻咨询',      heat:78, comp:58, type:'服务'},
    {k:'情绪稳定',      heat:77, comp:50, type:'方法'},
    {k:'安全感',        heat:75, comp:44, type:'科普'},
    {k:'分离焦虑',      heat:73, comp:42, type:'科普'},
    {k:'咨询师日常',    heat:71, comp:36, type:'经验'},
    {k:'停止精神内耗',  heat:70, comp:48, type:'方法'}
  ],
  '母婴': [
    {k:'育儿经验',      heat:93, comp:70, type:'经验'},
    {k:'辅食食谱',      heat:91, comp:62, type:'教程'},
    {k:'宝宝护理',      heat:89, comp:66, type:'科普'},
    {k:'孕期知识',      heat:87, comp:68, type:'科普'},
    {k:'亲子互动',      heat:85, comp:56, type:'合集'},
    {k:'绘本推荐',      heat:84, comp:54, type:'清单'},
    {k:'断奶经验',      heat:82, comp:52, type:'经验'},
    {k:'睡眠训练',      heat:80, comp:58, type:'方法'},
    {k:'母婴好物',      heat:79, comp:60, type:'清单'},
    {k:'产后修复',      heat:78, comp:56, type:'经验'},
    {k:'带娃日常',      heat:76, comp:48, type:'合集'},
    {k:'早教游戏',      heat:75, comp:50, type:'教程'},
    {k:'幼儿园准备',    heat:73, comp:44, type:'经验'},
    {k:'挑食怎么办',    heat:71, comp:46, type:'经验'},
    {k:'家庭收纳',      heat:70, comp:42, type:'教程'}
  ],
  '旅行': [
    {k:'小众旅行地',    heat:93, comp:66, type:'攻略'},
    {k:'citywalk',      heat:92, comp:70, type:'攻略'},
    {k:'周末去哪',      heat:90, comp:64, type:'合集'},
    {k:'人均攻略',      heat:88, comp:60, type:'攻略'},
    {k:'旅拍姿势',      heat:86, comp:62, type:'教程'},
    {k:'出片机位',      heat:85, comp:58, type:'攻略'},
    {k:'特种兵旅行',    heat:83, comp:56, type:'攻略'},
    {k:'民宿推荐',      heat:81, comp:54, type:'清单'},
    {k:'露营装备',      heat:79, comp:52, type:'清单'},
    {k:'高铁周边游',    heat:78, comp:50, type:'攻略'},
    {k:'避坑指南',      heat:76, comp:48, type:'经验'},
    {k:'穷游攻略',      heat:75, comp:46, type:'攻略'},
    {k:'旅行收纳',      heat:73, comp:42, type:'清单'},
    {k:'自驾路线',      heat:71, comp:44, type:'攻略'},
    {k:'拍照构图',      heat:70, comp:56, type:'教程'}
  ],
  '宠物': [
    {k:'猫咪行为',      heat:93, comp:60, type:'科普'},
    {k:'养猫经验',      heat:91, comp:62, type:'经验'},
    {k:'狗狗训练',      heat:89, comp:58, type:'教程'},
    {k:'平价猫粮',      heat:87, comp:64, type:'测评'},
    {k:'猫咪好物',      heat:85, comp:56, type:'清单'},
    {k:'铲屎官日常',    heat:84, comp:50, type:'合集'},
    {k:'猫咪生病',      heat:82, comp:54, type:'科普'},
    {k:'宠物美照',      heat:80, comp:46, type:'合集'},
    {k:'新手养宠',      heat:79, comp:52, type:'科普'},
    {k:'猫咪玩具',      heat:77, comp:44, type:'清单'},
    {k:'领养代替购买',  heat:75, comp:42, type:'观点'},
    {k:'宠物出行',      heat:73, comp:40, type:'经验'},
    {k:'猫砂测评',      heat:72, comp:46, type:'测评'},
    {k:'宠物洁癖',      heat:70, comp:38, type:'教程'},
    {k:'多猫家庭',      heat:68, comp:36, type:'经验'}
  ]
};

function keyForCategory(raw){
  const s = String(raw||'').trim();
  if(KEYWORD_LIB[s]) return s;
  for(const k of Object.keys(KEYWORD_LIB)){ if(s && s.includes(k)) return k; }
  return '';
}
/** 按 赛道 + 日期 + 时槽 稳定轮换：同一时段结果稳定，跨时段/跨天会变 */
function keywordBoard(catRaw){
  const cat = keyForCategory(catRaw);
  const pool = cat ? KEYWORD_LIB[cat] : ['美妆','穿搭','美食','职场','数码','健身','家居','学习'];
  if(!cat){
    // 未指定赛道：每个赛道取一个代表词拼成「全站热门词」（日期种子决定，当天稳定）
    const dateSeed = seedFor(todayStr());
    const picks = Object.keys(KEYWORD_LIB).map(function(c, i){
      const list = KEYWORD_LIB[c];
      const s = (dateSeed + i*7919) % 2147483648;
      // 从该赛道前 6 个词里取，避免清一色 Top1（竞争度更有区分）
      return Object.assign({cat:c}, list[s % Math.min(6, list.length)]);
    });
    return { cat:'全站', list: picks.sort((a,b)=>b.heat-a.heat), kind:'cross' };
  }
  // 时槽：每 6 小时换一档，保证"打开时有变化"但不会乱跳
  const slot = Math.floor(Date.now() / (6*3600*1000));
  const s0 = seedFor(todayStr() + '#' + cat + '#' + slot);
  // 热度分层：高/中/低各选，保证榜单结构稳定
  const sorted = pool.slice().sort((a,b)=>b.heat-a.heat);
  const band = function(arr, lo, hi){ return arr.filter(x=>x.heat>=lo && x.heat<=hi); };
  const high = band(sorted, 88, 100);
  const mid  = band(sorted, 78, 87);
  const low  = band(sorted, 60, 77);
  const rot = function(arr, n, off){
    if(!arr.length) return [];
    const s = (s0 + off*104729) % 2147483648;
    const start = s % arr.length;
    const out = [];
    for(let i=0;i<Math.min(n, arr.length);i++) out.push(arr[(start+i) % arr.length]);
    return out;
  };
  const list = rot(high, 6, 1).concat(rot(mid, 5, 2)).concat(rot(low, 3, 3));
  // V6.60 修正：分层抽取后按热度整体降序，用户看榜习惯「从高到低」
  list.sort((a,b)=>b.heat-a.heat);
  return { cat: cat, list: list, kind:'cat' };
}

/* ============ V6.61 AI 变现热点自动推送中心 ============
   需求：正式版每日 2 轮自动更新（上午 9:00 / 下午 16:00）；
        Demo 版内置上午/下午两套高质量模拟简报做预览。
   简报字段：热点等级 / 赛道匹配选题 / 笔记大纲 / 变现落地方法 / 平台风险 / 对标账号。
   诚实说明：这是按赛道人工整理的「有效打法库」，按时段轮换，非平台实时热搜。 */
const HOTPUSH_LIB = {
  '美妆': [
    { lv:'S', lvTxt:'爆发级', topic:'换季敏感肌修护', angle:'换季烂脸自救，7 天修护记录',
      outline:'① 换季烂脸的 3 个信号 → ② 停用清单（哪些先别用）→ ③ 修护三步法 → ④ 7 天实拍对比',
      money:'修护类产品佣金高（15-30%），可做「修护套装」合集带货；敏感肌人群私域复购强', risk:'避免「修复受损肌」「医学级」等医疗宣称，换成「舒缓」「维稳」',
      bench:'找 5w-20w 粉的敏感肌垂类号，看它怎么拍对比图' },
    { lv:'A', lvTxt:'高热级', topic:'早C晚A 进阶搭配', angle:'用了半年早C晚A，我的真实变化',
      outline:'① 什么是早C晚A → ② 我的搭配组合（附产品）→ ③ 踩过的坑 → ④ 给新手的简版方案',
      money:'成分党信任度高，适合做「同款测评 + 套装带货」；可延伸 39 元成分入门手册', risk:'「美白」「抗老」功效表述需谨慎，用「提亮」「维稳」替代',
      bench:'对标 1w-5w 粉的成分测评号，学它的对比排版' },
    { lv:'B', lvTxt:'潜力级', topic:'学生党平价彩妆', angle:'100 元搞定一套新手彩妆',
      outline:'① 预算分配 → ② 单品清单（附色号）→ ③ 上妆顺序 → ④ 新手避坑',
      money:'平价彩妆佣金基数大、复购高，适合种草带货；粉丝粘性强', risk:'避免「最便宜」「绝对好用」，用「性价比高」「我用着不错」',
      bench:'对标 5k-2w 的学生党美妆号' }
  ],
  '穿搭': [
    { lv:'S', lvTxt:'爆发级', topic:'换季通勤穿搭', angle:'换季不知道穿什么？5 套通勤搭配直接抄',
      outline:'① 换季穿搭痛点 → ② 5 套搭配（附身高体重）→ ③ 单品清单 → ④ 搭配公式总结',
      money:'通勤服装客单价高，同款带货佣金可观；可做搭配公式手册 39 元', risk:'避免「最显瘦」「唯一」，用「显瘦效果好」「我穿过这几套」',
      bench:'对标 1w-5w 的职场穿搭号，看它怎么标身高体重' },
    { lv:'A', lvTxt:'高热级', topic:'小个子显高公式', angle:'155 怎么穿出 165 的气场',
      outline:'① 显高 3 原则 → ② 单品选择（高腰/垂感）→ ③ 5 套实拍 → ④ 避雷清单',
      money:'小个子人群精准，垂直带货转化高', risk:'避免「增高」「秒变」，用「视觉显高」「比例优化」',
      bench:'对标小个子垂类号' },
    { lv:'B', lvTxt:'潜力级', topic:'平价替代大牌', angle:'大牌同款平替，省下 80%',
      outline:'① 大牌特点 → ② 平替单品 → ③ 对比实拍 → ④ 购买建议',
      money:'平替带货佣金高，容易被抢；适合快节奏更新', risk:'避免「一模一样」，用「风格接近」「质感相似」',
      bench:'对标平替测评号' }
  ],
  '职场': [
    { lv:'S', lvTxt:'爆发级', topic:'年中述职准备', angle:'述职报告这样写，领导当场记住你',
      outline:'① 述职 3 个误区 → ② 万能结构模板 → ③ 数据怎么呈现 → ④ 可复制模板',
      money:'述职/简历模板是刚需，19.9-99 元好卖；可延伸 1v1 辅导 199', risk:'避免泄露具体公司信息；不要承诺「必过」「保offer」',
      bench:'对标职场干货号，学它的模板呈现方式' },
    { lv:'A', lvTxt:'高热级', topic:'副业推荐清单', angle:'下班后能做的 5 个副业（附真实收入）',
      outline:'① 副业筛选标准 → ② 5 个方向（时间/门槛/收入）→ ③ 新手从哪个开始 → ④ 避坑',
      money:'副业内容涨粉快，后端可接训练营/社群变现', risk:'避免「稳赚」「躺赚」，用「我实操过的」「收益因人而异」',
      bench:'对标副业方法号' },
    { lv:'B', lvTxt:'潜力级', topic:'面试高频问题', angle:'面试被问「为什么离职」怎么答最高分',
      outline:'① 问题背后的考察点 → ② 3 个高情商答法 → ③ 反面例子 → ④ 万能话术',
      money:'求职咨询需求强，1v1 辅导客单价高', risk:'避免绝对化承诺',
      bench:'对标 HR 视角的求职号' }
  ]
};
function hotpushCat(raw){
  const s = String(raw||'').trim();
  if(HOTPUSH_LIB[s]) return s;
  for(const k of Object.keys(HOTPUSH_LIB)){ if(s && (s.includes(k)||k.includes(s))) return k; }
  return '职场';
}
/** 每日 2 轮：上午 9:00 前算第 1 轮，9:00 后到 16:00 算第 2 轮，16:00 后仍算第 2 轮 */
function hotpushRound(){
  const h = new Date().getHours();
  if(h < 9) return { idx:0, name:'上午场', label:'09:00 推送' };
  if(h < 16) return { idx:1, name:'下午场', label:'16:00 推送' };
  return { idx:1, name:'下午场', label:'16:00 推送' };
}
function hotpushBoard(catRaw){
  const cat = hotpushCat(catRaw);
  const pool = HOTPUSH_LIB[cat];
  const rd = hotpushRound();
  const dateSeed = seedFor(todayStr() + '#' + cat + '#' + rd.idx);
  // 当日 + 当日时段决定今日选哪条（稳定可复现）
  const pick = pool[dateSeed % pool.length];
  const list = pool.map(function(x,i){ return Object.assign({}, x, { cat: cat,
    hot: x.lv==='S'?96:x.lv==='A'?88:76 }); });
  return { cat, round: rd.idx, roundName: rd.name, roundLabel: rd.label,
    updatedAt: new Date().toISOString(),
    today: Object.assign({}, pick, { cat: cat, hot: pick.lv==='S'?96:pick.lv==='A'?88:76 }),
    list: list };
}

function normalizeTrack(raw){
  const s = String(raw||'').trim();
  if(!s) return '';
  // 1) 精确命中
  if(TRACK_PROFILES[s]) return s;
  // 2) 包含关系：客户写「美妆护肤」/「穿搭博主」/「AI工具分享」都能匹配
  for(const k of TRACK_KEYS){
    if(s.includes(k)) return k;
  }
  // 3) 关键词别名
  const ALIAS = {
    '美妆':'彩妆|护肤|化妆品|美肤|口红|面膜|底妆',
    '穿搭':'时尚|服饰|服装|搭配|穿衣|女装|男装',
    '数码':'手机|电脑|科技|电子|3C|相机数码',
    '美食':'探店|吃|菜谱|食谱|料理|烘焙|food|饮品',
    '母婴':'育儿|宝宝|宝妈|亲子|孕',
    '旅行':'旅游|出行|攻略|民宿|酒店|citywalk|旅拍',
    '健身':'运动|减脂|瑜伽|训练|跑步|增肌|塑形',
    '家居':'家装|收纳|装修|家具|租房改造|软装',
    '职场':'办公|求职|面试|副业|打工|职业|晋升',
    '学习':'考研|考公|备考|读书|笔记|效率|学习方法',
    '心理':'心理咨询|心理师|心理医生|心理学|来访者|个案|原生家庭|情绪障碍|抑郁|焦虑|亲子沟通|婚恋咨询|家庭治疗',
    '情感':'恋爱|婚姻|两性|关系|情绪|脱单|相亲',
    '宠物':'猫|狗|铲屎|养宠|萌宠|毛孩子',
    '健康':'养生|中医|作息|睡眠|食疗|减重|调理',
    '摄影':'拍照|修图|约拍|相机|vlog|摄像|人像',
    'AI工具':'ai|人工智能|提示词|大模型|工具|智能体|agent',
    '个人IP':'ip|个人品牌|主播|博主|人设|知识付费|一人公司|个人品牌',
    '三农':'农业|农村|乡村|种植|养殖|土特产|返乡',
    '教育':'培训|教师|升学|家教|家长|辅导|老师',
    '汽车':'车|新能源|用车|提车|二手车|自驾',
    '二次元':'动漫|漫画|cos|谷子|手办|插画|同人',
    '创业':'创业|小生意|开店|副业项目|做生意|个体户|工作室'
  };
  const low = s.toLowerCase();
  for(const key in ALIAS){
    const words = String(ALIAS[key]).split('|');
    if(words.some(w => w && (s.includes(w) || low.includes(w.toLowerCase())))) return key;
  }
  return ''; // 识别不到 → 通用
}

/* 按赛道取三条：变现机会 / 运营知识 / 新东西 */
function trackPack(cat){
  const key = normalizeTrack(cat);
  const p = key ? TRACK_PROFILES[key] : null;
  return {
    track: key || '通用',
    hit: !!p,
    opp:   (p && p.opp)   ? p.opp   : GENERIC_TRACK.opp,
    know:  (p && p.know)  ? p.know  : GENERIC_TRACK.know,
    fresh: (p && p.fresh) ? p.fresh : GENERIC_TRACK.fresh
  };
}
/* 按赛道 + 时槽轮换取 N 条（同赛道不同时段内容不同，且稳定可复现） */
function pickBySlot(pool, n, slot, salt){
  const arr = Array.isArray(pool) ? pool.slice() : [];
  if(!arr.length) return [];
  const out = [];
  let s = slot * 17 + salt * 7 + arr.length;
  while(out.length < n && arr.length){
    s = (s * 1103515245 + 12345) % 2147483648;
    out.push(arr.splice(s % arr.length, 1)[0]);
  }
  return out;
}
/* V6.56 赛道化机会列表：主机会 3 条（变现） + 知识 1 条 + 新东西 1 条 = 5 条，保持原 5 条结构不破坏老前端 */
function opportunityByHour(h, cat){
  const slot = h * 2 + (new Date().getMinutes() >= 30 ? 1 : 0);
  const pack = trackPack(cat);
  const out = [];
  pack.opp.slice(0, 5).sort((a,b) => (b.hot||0) - (a.hot||0));
  const opps = pickBySlot(pack.opp, 3, slot, 3).sort((a,b) => (b.hot||0) - (a.hot||0));
  opps.forEach(o => out.push({ type:'变现机会', name:o.name, hot:o.hot, action:o.action }));
  const kn = pickBySlot(pack.know, 1, slot, 11)[0];
  if(kn) out.push({ type:'运营知识', name:kn.c + '｜' + String(kn.t).replace(/<[^>]*>/g,'').slice(0,26), hot:88, action:kn.t });
  const fr = pickBySlot(pack.fresh, 1, slot, 23)[0];
  if(fr) out.push({ type:'新东西', name:fr.name, hot:fr.hot, action:fr.action });
  out.sort((a,b) => (b.hot||0) - (a.hot||0));
  return out;
}

function opportunityByHourLegacy(h){
  // V6.55 及之前的通用逻辑（保留：赛道为空时行为与原版一致，零风险）
  const slot = h * 2 + (new Date().getMinutes() >= 30 ? 1 : 0);
  const types = ['新平台','新玩法','新政策','热点变现','商业趋势'];
  const out = [];
  types.forEach((tp, i) => {
    const pool = OPP_POOL[tp];
    const s = slot * 7 + i * 13 + tp.length;
    const idx = s % pool.length;
    out.push({ type: tp, ...pool[idx] });
  });
  // 按热度排序
  out.sort((a,b) => b.hot - a.hot);
  return out;
}

/* V6.52 内容安全阀门：平台会异步审核应用内容，AI 生成里的灰产感表述
 * （「克隆」「秒到账」「引导私域」等组合）可能触发封锁导致整站下线。
 * 服务端生成后强制过滤，命中即视为本次生成失败 → 回退安全模板。 */
const UNSAFE_WORDS = ['秒到账','克隆','灰产','割韭菜','薅羊毛','躺赚','暴利','挂机','刷单','代写','避税','传销','洗钱','引流到私域','引导私域','导流','外挂','水军','刷量','色情','赌博','代办证件','发票'];
function unsafeHit(txt){
  const s = String(txt||'');
  return UNSAFE_WORDS.some(w => s.includes(w));
}
function safeList(arr, keys){
  return (Array.isArray(arr)?arr:[]).filter(x => keys.every(k => !unsafeHit(x && x[k])));
}
/* 富文本白名单：AI 文案会进 innerHTML，只放行加粗标签，其余全部转义，防 XSS/脏标签 */
function safeRich(txt){
  let s = String(txt||'');
  s = s.replace(/<script[\s\S]*?<\/script>/gi, '')
       .replace(/<(?!\/?(b|strong)\b)[^>]*>/g, '');
  return s.replace(/&(?!amp;|lt;|gt;|quot;|#\d+;)/g, '&amp;').trim();
}

/* V6.56：按客户赛道定制情报。cat 为空/识别不到 → 原通用逻辑（对老客户行为完全不变） */
async function askAiForOpportunity(cat){
  if(!platformAiReady()) return null;
  const hour = new Date().getHours();
  const pack = trackPack(cat);
  const trackLine = pack.hit
    ? `我的账号赛道是「${pack.track}」，请所有内容都围绕这个赛道，不要给其他赛道的机会（例如美食赛道不要出现数码/AI 漫剧内容）。`
    : `客户未指定赛道，请给泛用性最强、任何赛道都能用的机会。`;
  const prompt = `你是小红书变现情报专家。为一位博主生成 5 条「今日变现情报」，要求：
1. ${trackLine}
2. 结构：3 条「变现机会」（该赛道能直接赚钱的方式，含大致佣金/报价区间或门槛）+ 1 条「运营知识」（该赛道的选题/标题/拍摄/合规要点）+ 1 条「新东西」（该赛道近期的新玩法、新入口、新规则变化）
3. 每条要：名称（18 字内）+ 热度 80-100 + 1 句具体可执行的操作路径
4. 必须真实可操作，不要编造官方公告细节；不确定的规则用"可留意/建议确认"表述
5. 当前时段：${hour} 时（白天/晚间/凌晨影响推荐方向）
6. 合规底线：只讲平台官方允许的变现方式（报备商单/买手带货/创作激励/付费咨询/虚拟商品等），绝不出现诱导站外引流、夸大收益、刷量作弊、冒用他人形象等表述；不做任何收益承诺

输出 JSON 数组（不要 Markdown 包装）：[{"type":"变现机会","name":"...","hot":90,"action":"..."}, ...]`;
  try{
    const text = await deepseekChat([
      { role:'system', content:'你是小红书变现情报专家，专长发掘最新可操作的变现机会。输出必须是 JSON 数组，不要其他文字。所有内容必须合法合规、表述正规，不做任何收益承诺。' },
      { role:'user', content: prompt }
    ], 0.9, 1500, undefined, undefined, undefined, { kind:'opportunity', preferFree:true, noCache:true });
    // 尝试解析 JSON
    try{
      const m = text.match(/\[[\s\S]*\]/);
      if(!m) return null;
      const arr = JSON.parse(m[0]);
      // V6.52 安全过滤：命中高危词的条目剔除；过滤后不足 3 条视为本次生成失败
      const safe = safeList(arr, ['name','action']).filter(x => x && x.name);
      if(safe.length >= 3) return safe.slice(0, 5);
      return null;
    }catch(e){ return null; }
    return null;
  }catch(e){ return null; }
}

async function ensureOpportunity(cat){
  const now = Date.now();
  const pack = trackPack(cat);
  const trackKey = pack.track;   // V6.56：缓存按赛道分别存，不同赛道各自 30 分钟窗口
  const lastTs = currentOpportunity && currentOpportunity.updatedAt ? new Date(currentOpportunity.updatedAt).getTime() : 0;
  // V6.56：同一赛道 30 分钟内复用；赛道变了立即重新生成（客户切赛道马上看到新内容）
  if(currentOpportunity && currentOpportunity.track === trackKey && (now - lastTs) < 30 * 60 * 1000) return currentOpportunity;
  let list = null, source = 'template';
  if(platformAiReady() && aiBudgetLeft() > 0){ list = await askAiForOpportunity(cat); if(list && list.length) source = 'ai'; }
  if(!list || !list.length) list = opportunityByHour(new Date().getHours(), cat);
  currentOpportunity = {
    date: todayStr(),
    hour: new Date().getHours(),
    track: trackKey,
    trackHit: pack.hit,
    updatedAt: new Date().toISOString(),
    source,
    list
  };
  try {
    if(!fs.existsSync(DATA_DIR)) fs.mkdirSync(DATA_DIR, { recursive: true });
    fs.writeFileSync(OPPORTUNITY_FILE, JSON.stringify(currentOpportunity));
  } catch(e){}
  return currentOpportunity;
}
/* =============================================================
 * V6.53 每日运营锦囊（每日必变 · 用户打开就有"新鲜感"）
 *  - 有 Key：AI 按当天日期/季节/节点生成 1 条当天专属锦囊
 *  - 无 Key：60 条实用池按「日期+星期」种子轮换（60 天不重样）
 * ============================================================= */
const TIP_FILE = path.join(DATA_DIR, 'dailytip.json');
let dailyTip = null;
const TIP_POOL = [
  {c:'选题', t:'把评论区最高频的提问直接做成选题：<b>用户问什么就写什么</b>，天然有搜索量。'},
  {c:'选题', t:'做一个「避坑」版本：<b>XX 的 5 个坑</b> 永远比「XX 教程」更容易被收藏。'},
  {c:'选题', t:'把你的专业拆成「新手 7 天」系列，每天 1 篇，用户会主动追更。'},
  {c:'选题', t:'选题前先搜一遍关键词，<b>结果少于 1000 篇的赛道</b> 别硬做，搜索量太小。'},
  {c:'选题', t:'同一选题换个角度再发一次（正面/反面/省钱版/懒人版），常常第二条更爆。'},
  {c:'选题', t:'「我踩过的坑」类内容天然有信任感，比完美人设更容易涨粉。'},
  {c:'标题', t:'标题里放<b>具体数字</b>（3 个/5 步/30 天）比「超实用」这种形容词高 67% 点击。'},
  {c:'标题', t:'标题带<b>人群标签</b>（小个子/油皮/打工人/宝妈），精准人群更容易点。'},
  {c:'标题', t:'用「别再…了」「后悔没早知道」制造轻微焦虑，点击率通常更高。'},
  {c:'标题', t:'标题控制在 <b>20 字内</b>，手机端两行以内显示完整，超出会被截断。'},
  {c:'标题', t:'标题里留一个<b>信息缺口</b>（最后一个方法绝了），但不做标题党，内容必须兑现。'},
  {c:'标题', t:'同类内容换个量词：清单 10 条 → 我只留了 3 条，反而更有说服力。'},
  {c:'封面', t:'封面文字<b>不超过 12 字</b>，手机缩略图下才看得清。'},
  {c:'封面', t:'固定 3-4 套封面模板交替用，主页看起来像杂志，品牌感立刻起来。'},
  {c:'封面', t:'封面放<b>对比图</b>（前后/对错/贵贱），比单图点击率高一大截。'},
  {c:'封面', t:'首图用暖色调更抓眼，冷色调适合专业感内容，别混着来。'},
  {c:'封面', t:'封面一定要有<b>人</b>（真人出镜或手部），纯物品图点击率通常偏低。'},
  {c:'内容', t:'正文前 3 行决定完读率：<b>先说结果，再说过程</b>，别铺垫。'},
  {c:'内容', t:'每段不超过 3 行，多空行。手机阅读长段落 = 直接划走。'},
  {c:'内容', t:'正文结尾抛一个问题（你们会选哪个？），评论区互动量能翻倍。'},
  {c:'内容', t:'写教程时把「我失败了 3 次」写出来，真实感比完美教程更圈粉。'},
  {c:'内容', t:'干货后面加一句「收藏备用」，收藏率能明显提升，权重更稳。'},
  {c:'内容', t:'把长内容做成「图 2-图 6」的分步卡片，用户会存图转发。'},
  {c:'发布', t:'三大流量高峰：<b>7-9 点通勤 / 12-13 点午休 / 20-22 点睡前</b>。'},
  {c:'发布', t:'节点内容要<b>提前 3-7 天</b>发，当天发已经晚了，流量都被吃完了。'},
  {c:'发布', t:'连续日更比一周爆更 5 条更能养号，平台偏好稳定更新的账号。'},
  {c:'发布', t:'同一账号每天最多发 2 条，发太多会互相抢流量。'},
  {c:'发布', t:'发布后 2 小时内别离开手机，前 30 个互动决定后续推荐量。'},
  {c:'发布', t:'周末晚上的停留时长更长，长内容适合周末发，短内容适合工作日。'},
  {c:'互动', t:'发布后自己<b>置顶一条补充评论</b>，能把评论区话题带起来。'},
  {c:'互动', t:'每条评论都回复（哪怕一个表情），互动率上去了推荐才给得多。'},
  {c:'互动', t:'回复评论时带关键词，能被搜索收录，等于免费的长尾流量。'},
  {c:'互动', t:'主动去同赛道博主评论区留有价值观点（不是打广告），能引来精准粉。'},
  {c:'互动', t:'建一个自己的粉丝群，新笔记发群里做冷启动，前 100 个互动很重要。'},
  {c:'标签', t:'标签 5-8 个最佳：<b>2 个大词 + 3 个精准词 + 2 个长尾词</b>。'},
  {c:'标签', t:'别用跟内容无关的热门标签，会被判定低质，反而限流。'},
  {c:'标签', t:'正文里自然出现关键词比堆标签更有效，平台能读懂语义。'},
  {c:'标签', t:'创建自己的<b>专属话题标签</b>（如 #小明的穿搭日记），粉丝能顺着找回来。'},
  {c:'数据', t:'完读率 < 30% → 改开头；点赞率 < 3% → 改标题；涨粉率 < 0.5% → 改互动设计。'},
  {c:'数据', t:'收藏率高的内容说明<b>有实用价值</b>，这类选题要反复做。'},
  {c:'数据', t:'流量差别急着删，7 天后还有二次推荐的可能，先看 7 日数据再判断。'},
  {c:'数据', t:'爆款出现后 48 小时内发<b>同类型续集</b>，平台正在给你这类流量。'},
  {c:'数据', t:'把最好的 3 篇置顶，新访客进主页第一眼就看到你的实力。'},
  {c:'数据', t:'每周固定一天做复盘，只问 3 件事：哪篇最好、为什么、下周怎么复制。'},
  {c:'变现', t:'1000 粉以内别接杂牌广告，先养精准度，粉丝质量决定报价。'},
  {c:'变现', t:'报价 = 粉丝数 × 0.1~0.3 元（垂直赛道偏高），别贱卖。'},
  {c:'变现', t:'商单走<b>平台报备</b>，虽然分成但安全，私单被查会限流。'},
  {c:'变现', t:'把你的经验做成一份<b>清单/模板/资料包</b>，是转化率最高的虚拟商品。'},
  {c:'变现', t:'买手带货 0 粉也能开，先做 20 篇真实测评攒权重，再谈佣金。'},
  {c:'变现', t:'评论区问得最多的问题，就是你最该做的付费产品。'},
  {c:'避坑', t:'别买粉、别刷赞，平台识别后会<b>永久降权</b>，救不回来。'},
  {c:'避坑', t:'不要搬运他人图片，被投诉一次权重掉一大截。'},
  {c:'避坑', t:'医疗/金融/减肥效果这类表述要谨慎，容易被判违规。'},
  {c:'避坑', t:'别在正文放外链和微信号，用主页简介或粉丝群承接。'},
  {c:'避坑', t:'绝对化用词（最好/第一/根治）是违规高发区，改成「我觉得/亲测」。'},
  {c:'避坑', t:'AI 写完必须人读一遍，去掉生硬词组，否则一眼 AI 味，平台不给流量。'},
  {c:'心态', t:'前 20 篇数据差是正常的，平台在识别你的赛道，坚持垂直就好。'},
  {c:'心态', t:'别追热点追到跑偏赛道，垂直账号的粉丝价值远高于泛粉。'},
  {c:'心态', t:'把更新当成「每天 30 分钟的固定动作」，比灵感来了一天写 5 篇更可持续。'},
  {c:'心态', t:'做内容最怕断更超过 7 天，权重会明显下滑，忙就提前存稿。'}
];
function tipByDate(cat){
  const d = new Date();
  let seed = seedFor(todayStr()) + d.getDay() * 7 + (d.getMonth()+1) * 13;
  // V6.56：客户有明确赛道时，优先从该赛道的运营知识池取（更贴身）
  const pack = trackPack(cat);
  if(pack.hit && pack.know && pack.know.length){
    seed += seedFor(pack.track);
    const k = pack.know[seed % pack.know.length];
    return { c: pack.track + '｜' + k.c, t: k.t };
  }
  const i = seed % TIP_POOL.length;
  return TIP_POOL[i];
}
async function askAiForTip(cat){
  if(!platformAiReady()) return null;
  const d = new Date();
  const pack = trackPack(cat);
  const trackLine = pack.hit
    ? `这位博主做的是「${pack.track}」赛道，锦囊必须和这个赛道直接相关（选题/标题/拍摄/合规/变现其中一个角度）。`
    : `这位博主未指定赛道，请给泛用性最强的运营建议。`;
  const prompt = `写 1 条小红书运营「今日锦囊」，要求：
1. ${trackLine}
2. 结合当前日期 ${todayStr()}（${'春夏秋冬'[Math.floor((d.getMonth()+1)/3)%4] || ''}季、星期${'日一二三四五六'[d.getDay()]}）的时令/节点
3. 必须是<b>具体可执行</b>的动作，不要正确的废话
4. 40 字以内，口语化，像前辈在带新人
5. 只输出这一条锦囊文本（可含少量 html 加粗标签），不要标题、不要序号、不要解释`;
  try{
    const text = await deepseekChat([
      { role:'system', content:'你是资深小红书运营教练，擅长给出具体、可立即执行的一条建议。只输出锦囊文本本身。' },
      { role:'user', content: prompt }
    ], 1.0, 300, undefined, undefined, undefined, { kind:'tip', preferFree:true });
    const t = safeRich(String(text||'').trim().replace(/^["'「」【】\s]+/,'').replace(/["'「」【】\s]+$/,''));
    if(!t || t.length > 200 || unsafeHit(t)) return null;
    return { c: pack.hit ? (pack.track + ' · AI 今日') : 'AI 今日', t };
  }catch(e){ return null; }
}
async function ensureDailyTip(cat){
  const date = todayStr();
  const pack = trackPack(cat);
  // V6.56：锦囊按赛道缓存，客户切赛道当天也能立刻拿到新赛道的锦囊
  if(dailyTip && dailyTip.date === date && dailyTip.track === pack.track) return dailyTip;
  let tip = null, source = 'template';
  if(platformAiReady() && aiBudgetLeft() > 0){ tip = await askAiForTip(cat); if(tip) source = 'ai'; }
  if(!tip) tip = tipByDate(cat);
  dailyTip = { date, track: pack.track, source, tip, updatedAt: new Date().toISOString() };
  try {
    if(!fs.existsSync(DATA_DIR)) fs.mkdirSync(DATA_DIR, { recursive: true });
    fs.writeFileSync(TIP_FILE, JSON.stringify(dailyTip));
  } catch(e){}
  return dailyTip;
}

async function aiGenerate(code, prompt, system, model){
  if(!platformAiReady()) return { ok:false, reason:'AI 服务未配置，请联系卖家开启' };
  const now = Date.now();
  const rec = (aiRate.get(code) || []).filter(t => now - t < 60000);
  if(rec.length >= 6) return { ok:false, reason:'请求太频繁，请稍后再试' };
  rec.push(now); aiRate.set(code, rec);
  try{
    const text = await deepseekChat([
      { role: 'system', content: system || '你是专业的小红书运营专家，输出简洁、专业、可直接使用的中文内容。' },
      { role: 'user', content: prompt }
    ], 0.8, 1500);
    if(!text) return { ok:false, reason:'AI 未返回内容，请重试' };
    return { ok:true, text };
  }catch(e){ return { ok:false, reason:'AI 服务不可达，请稍后再试' }; }
}

/* ---------- V6.31 小红书链接识别（免费 · 多级降级） ----------
 * 目标：客户「发一个链接/分享文案 → 自动识别小红书账号」
 * 免费可行路径（不依赖任何付费 API）：
 *   ① 纯 URL 解析：提取 UID / 笔记ID（100% 可用）
 *   ② 分享文案解析：小红书分享文案自带「昵称 发布了一篇小红书笔记,快来看吧!」→ 免费拿到昵称
 *   ③ 尽力抓取公开页：og:title / og:description / 内联 JSON（小红书风控时为空壳，成功率因时段而异，多级解析兜底）
 * 抓不到粉丝数时前端自动降级引导「粘贴创作中心数据」一键补齐，功能闭环不中断。
 */
const XH_UA = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36';
/* 小红书对未登录抓取是「概率性拦截」：完全相同的请求，这次 302 到登录页、十几秒后同样的请求就 200。
 * 所以单次失败不能直接判定「识别不了」，必须重试。
 * 判定：被重定向到 /login，或拿回来的 HTML 就是登录页（很小、没有 SSR 数据）。 */
function xhIsLoginWall(finalUrl, html){
  if(/\/login(\?|$)/i.test(finalUrl || '')) return true;
  const h = html || '';
  if(h.length < 60000 && h.indexOf('"basicInfo"') < 0 && h.indexOf('"noteCard"') < 0 && h.indexOf('__INITIAL_STATE__') < 0) return true;
  return false;
}
async function xhFetch(u, timeoutMs, _tries){
  const tries = _tries || 3;
  let last = null;
  for(let i = 0; i < tries; i++){
    const ac = new AbortController();
    const t = setTimeout(() => ac.abort(), timeoutMs || 10000);
    try {
      /* V6.96 修复「未识别到昵称」：小红书加强了未登录拦截 ——
         缺 sec-fetch-* 这组头时，任何 UA 都会被 302 到 /login，
         服务端抓回来的是一张登录页，昵称自然永远读不到（客户看到的就是「未识别到昵称」）。
         补齐浏览器的导航语义头（不带 Referer，否则与 sec-fetch-site:none 矛盾），
         实测 200 + 完整 SSR 数据，昵称/粉丝/简介/IP 都能解析出来。 */
      const r = await fetch(u, { redirect: 'follow', signal: ac.signal, headers: {
        'User-Agent': XH_UA,
        'Accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,image/avif,image/webp,*/*;q=0.8',
        'Accept-Language': 'zh-CN,zh;q=0.9',
        /* V6.96 关键：必须显式声明压缩算法。小红书的 WAF 用这个头判断"是不是真浏览器" ——
           不带或写 identity 更容易被 302 到 /login（抓回来是登录页，昵称读不到），
           带上 gzip/deflate/br 命中 200 的概率高得多。 */
        'Accept-Encoding': 'gzip, deflate, br',
        'upgrade-insecure-requests': '1',
        'sec-fetch-dest': 'document',
        'sec-fetch-mode': 'navigate',
        'sec-fetch-site': 'none',
        'sec-fetch-user': '?1',
        'Cache-Control': 'no-cache'
      }});
      const html = await r.text();
      last = { status: r.status, finalUrl: r.url || u, html };
      if(!xhIsLoginWall(last.finalUrl, html)) return last;
      if(i < tries - 1) await new Promise(res => setTimeout(res, 700 + i * 600));
    } catch (e) {
      last = last || { status: 0, finalUrl: u, html: '' };
      if(i < tries - 1) await new Promise(res => setTimeout(res, 500));
    }
    finally { clearTimeout(t); }
  }
  return last || { status: 0, finalUrl: u, html: '' };
}
function xhExtractUid(u){
  const m = String(u||'').match(/xiaohongshu\.com\/user\/profile\/([0-9a-zA-Z]{8,})/i);
  return m ? m[1] : null;
}
function xhExtractNoteId(u){
  const m = String(u||'').match(/xiaohongshu\.com\/(?:explore|discovery\/item)\/([0-9a-zA-Z]{8,})/i);
  return m ? m[1] : null;
}
/* 分享文案提取昵称：「XXX 发布了一篇小红书笔记,快来看吧! http://xhslink.com/...」 */
function xhNickFromShareText(raw){
  /* V6.77 修复：原正则用 ^ 锚定字符串开头，但小红书分享文案形如
     「68 小彩老师发布了一篇小红书笔记，快来看吧！…」——开头有数字序号，
     ^ 匹配不上 → 昵称永远是 null，功能自上线起就没工作过。 */
  const s = String(raw||'');
  const BAD = /^(我|我们|刚刚|刚才|今天|昨天|朋友|闺蜜|一个|这个|那个|有人|ta|TA)$/;
  /* 排除 \d，避免把开头的「68」吃进昵称 */
  let m = s.match(/([^\s\d，,。!！?？【】「」\n]{2,30}?)\s*(?:发布了一篇小红书笔记|发布了笔记|发布了一篇笔记)/);
  if(m && !BAD.test(m[1].trim())) return m[1].trim();
  m = s.match(/([^\s\d，,。!！?？【】「」\n]{2,30}?)\s*的(?:小红书)?主页/);
  if(m && !BAD.test(m[1].trim())) return m[1].trim();
  m = s.match(/([^\s\d，,。!！?？【】「」\n]{2,30}?)\s*在小红书/);
  if(m && !BAD.test(m[1].trim())) return m[1].trim();
  return null;
}
/* 尽力解析公开页里的账号信息（og meta + 内联 JSON，多级容错） */
function xhParseProfile(html){
  const out = {};
  let m;
  m = html.match(/<meta[^>]+property=["']og:title["'][^>]*>/i);
  if (m){ const c = m[0].match(/content=["']([^"']+)["']/i); if (c) out.nickname = c[1].replace(/[-\s]*小红书\s*$/i,'').trim(); }
  if (!out.nickname){ m = html.match(/<title>([^<]+)<\/title>/i); if (m) out.nickname = m[1].replace(/[-\s]*小红书\s*$/i,'').trim(); }
  m = html.match(/<meta[^>]+property=["']og:description["'][^>]*>/i);
  if (m){ const c = m[0].match(/content=["']([^"']+)["']/i); if (c) out.desc = c[1].trim(); }
  m = html.match(/"nickname"\s*:\s*"([^"]+)"/); if (m) out.nickname = m[1];
  m = html.match(/"avatar"\s*:\s*"([^"]+)"/); if (m) out.avatar = m[1].replace(/\\u002F/g, '/');
  m = html.match(/"redId"\s*:\s*"([^"]+)"/); if (m) out.redId = m[1];
  m = html.match(/"ipLocation"\s*:\s*"([^"]+)"/); if (m) out.location = m[1];
  /* 数值字段（fans/likes/follows）只信 user 主页上下文内的精确键，避免误抓广告字段 */
  const grabIn = (key, ctx) => {
    const idx = html.indexOf(ctx);
    if (idx < 0) return null;
    const re = new RegExp('"'+key+'"\\s*:\\s*"?([\\d.,万]+)"?', 'i');
    const mm = html.slice(idx, idx + 6000).match(re);
    return mm ? mm[1] : null;
  };
  if (html.indexOf('basicInfo') >= 0){
    const fans = grabIn('fans', 'basicInfo'); if (fans) out.fansRaw = fans;
    const likes = grabIn('likes', 'basicInfo'); if (likes && likes !== '0') out.likesRaw = likes;
    const follows = grabIn('follows', 'basicInfo'); if (follows) out.followsRaw = follows;
    /* V6.96：小红书主页数据里昵称在 basicInfo 内，比裸 "nickname" 更准
       （裸匹配会抓到侧边栏推荐账号）。basicInfo 存在时以它为准。 */
    const biIdx = html.indexOf('"basicInfo"');
    const bi = html.slice(biIdx, biIdx + 2000);
    const nm = bi.match(/"nickname"\s*:\s*"([^"]+)"/);
    if (nm) out.nickname = nm[1];
    const rid = bi.match(/"redId"\s*:\s*"([^"]+)"/); if (rid) out.redId = rid[1];
    const ds = bi.match(/"desc"\s*:\s*"([^"]*)"/); if (ds) out.desc = ds[1].replace(/\\u002F/g,'/');
    const ip = bi.match(/"ipLocation"\s*:\s*"([^"]+)"/); if (ip) out.location = ip[1];
  }
  /* V6.96 粉丝数：主页 SSR 里的结构是
     "interactions":[{"type":"fans","name":"粉丝","count":"1千+"},…]
     没有裸 "fans" 键，老代码 grabIn('fans') 永远抓不到 —— 客户看到「粉丝数待补齐」就是这个原因。 */
  if (!out.fansRaw){
    const fm = html.match(/"type"\s*:\s*"fans"[^}]*?"count"\s*:\s*"([^"]+)"/i)
            || html.match(/"name"\s*:\s*"粉丝"[^}]*?"count"\s*:\s*"([^"]+)"/i);
    if (fm) out.fansRaw = fm[1];
  }
  if (!out.likesRaw){
    const lm = html.match(/"type"\s*:\s*"interaction"[^}]*?"count"\s*:\s*"([^"]+)"/i);
    if (lm && lm[1] !== '0') out.likesRaw = lm[1];
  }
  return out;
}
function xhFansNum(raw){
  if(!raw) return null;
  const s = String(raw).replace(/[,+\s]/g,'');
  if(s.indexOf('万') >= 0) return Math.round(parseFloat(s.replace('万','')) * 10000) || null;
  if(s.indexOf('千') >= 0 || /k$/i.test(s)) return Math.round(parseFloat(s.replace(/千|k/i,'')) * 1000) || null;
  const n = parseInt(s, 10);
  return isNaN(n) ? null : n;
}
/* 主流程：链接/文案 → 账号信息 */
async function xhDetect(raw){
  let u = String(raw||'').trim();
  if(!u) return { ok:false, reason:'链接为空，请粘贴小红书链接或分享文案' };
  const shareNick = xhNickFromShareText(u);
  /* V6.77 修复：原正则 [^\s"'<>]+ 会把中文逗号也吃进 URL
     （得到 http://xhslink.com/a/abcd，复制本条信息…），短链解析必然失败。
     改为只取 ASCII 可见字符 !-~ —— 中文与中文标点都不在其中。 */
  const linkMatch = u.match(/https?:\/\/[\x21-\x7e]+/i);
  if(linkMatch) u = linkMatch[0];
  u = u.replace(/&amp;/g,'&');
  if(!/^https?:\/\//i.test(u)) u = 'https://' + u;
  let uid = xhExtractUid(u);
  let noteId = xhExtractNoteId(u);
  let finalUrl = u;
  /* 域名校验：非小红书域名的输入直接拒绝 */
  if(!uid && !noteId && !/xiaohongshu\.com|xhslink\.com|xiaohongshu\.cn/i.test(u)){
    return { ok:false, reason:'无法识别：这看起来不是小红书链接。请粘贴小红书主页链接 / 笔记分享链接 / 分享文案。' };
  }
  /* 短链（xhslink.com）→ 跟随重定向拿真实 URL */
  if(!uid && !noteId && /xhslink\.com/i.test(u)){
    try {
      const f = await xhFetch(u, 8000);
      const fu = String(f.finalUrl || '');
      uid = xhExtractUid(fu); noteId = xhExtractNoteId(fu);
      /* V6.77：小红书未登录时会把短链 302 到 /login?redirectPath=…。
         若把登录页当 homepage 存下来，客户点「打开主页」会看到登录墙 ——
         所以只在拿到真实 uid/noteId 时才用重定向后的地址，否则保留原短链。 */
      finalUrl = (uid || noteId) ? fu : u;
    }
    catch(e){ finalUrl = u; }
  }
  /* 尽力抓取公开页（主页优先，笔记页其次） */
  const profile = { nickname: shareNick || '' };
  let grabbed = null;
  if(uid){
    try { const f = await xhFetch('https://www.xiaohongshu.com/user/profile/' + uid, 7000); grabbed = xhParseProfile(f.html); }
    catch(e){}
  } else if(noteId){
    /* V6.96：客户粘的多数是「笔记分享链接」，不是主页链接。
       笔记页里没有基本资料字段，但带着作者 userId —— 先抓笔记页把作者 uid 挖出来，
       再抓一次作者主页，昵称/粉丝才拿得到（否则只识别到 noteId，仍是「未识别到昵称」）。 */
    try {
      const f = await xhFetch(finalUrl, 8000);
      grabbed = xhParseProfile(f.html);
      const um = f.html.match(/xiaohongshu\.com\/user\/profile\/([0-9a-f]{20,24})/i)
              || f.html.match(/"userId"\s*:\s*"([0-9a-f]{20,24})"/i);
      if(um && um[1] && um[1] !== uid){
        uid = um[1];
        try { const pf = await xhFetch('https://www.xiaohongshu.com/user/profile/' + uid, 7000); grabbed = xhParseProfile(pf.html); }
        catch(e2){}
      }
    }
    catch(e){}
  }
  if(grabbed && grabbed.nickname && !/你的生活兴趣社区|你的生活指南|访问的页面不见了|页面不存在/i.test(grabbed.nickname)){
    Object.assign(profile, grabbed);
  }
  const gotProfile = !!profile.nickname && !/你的生活兴趣社区|你的生活指南|访问的页面不见了|页面不存在/i.test(profile.nickname);
  if(profile.fansRaw) profile.fans = xhFansNum(profile.fansRaw);
  /* V6.77：URL 兜底清洗，避免出现 https://https:/ 这种双协议（短链抓取失败时的历史 bug） */
  let hp = String(uid ? 'https://www.xiaohongshu.com/user/profile/' + uid : (finalUrl || u) || '');
  /* 兜底：重定向落到登录页时，不要把它当主页存给客户 */
  if(/xiaohongshu\.com\/login/i.test(hp)) hp = String(u || '');
  hp = hp.replace(/^https?:\/\/(https?:\/?\/?)/i, '$1').replace(/^https?:\/?\/?/i, 'https://');
  return {
    ok: true,
    uid: uid || null,
    noteId: noteId || null,
    nickname: profile.nickname || shareNick || '',
    partial: !gotProfile,
    homepage: hp,
    shareNick,
    profile,
    gotProfile,
    /* V6.77 关键修正：原来只要拿到昵称就提示"粉丝数已尽力抓取"，
       但小红书登录墙下粉丝数几乎永远拿不到 —— 客户点了「识别」看到提示成功、
       结果粉丝还是空，就会得出"根本识别不了"的结论（这是本次客诉的真实原因）。
       改为按实际拿到的字段分级说实话。 */
    tip: (profile.fans || profile.fansRaw)
      ? ('已识别昵称「' + (profile.nickname || shareNick) + '」和粉丝数 ✅')
      : (profile.nickname || shareNick)
        ? ('已识别昵称「' + (profile.nickname || shareNick) + '」和主页。粉丝数小红书不对外开放，需要你粘贴一次创作中心数据补齐（在「数据导入」里，粘完自动填）。')
        : '没读到昵称。最准的方式：在小红书点自己头像进「主页」，把地址栏链接（或 App 里「分享主页」的整段文字）粘过来，昵称和粉丝数都能自动读出来。'
  };
}

/* ---------- HTTP 工具 ---------- */
const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'POST, GET, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type'
};
function json(res, data, status = 200) {
  // V6.37 动态接口一律禁止缓存（热点/日报/授权等必须实时），避免 SW/浏览器缓存旧数据
  res.writeHead(status, { 'Cache-Control': 'no-store', 'Content-Type': 'application/json;charset=utf-8', ...CORS });
  res.end(JSON.stringify(data));
}
function readBody(req) {
  return new Promise(resolve => {
    let raw = '';
    /* V7.9.3：上限从 1MB 提到 4MB。看图识别一次最多 3 张截图，
       手机截屏压缩后单张 base64 约 300~500KB，三张必然超过 1MB ——
       旧上限是直接 req.destroy()，客户看到的是「网络问题」，其实是自己贴的图太大。 */
    req.on('data', c => { raw += c; if (raw.length > 4e6) req.destroy(); });
    req.on('end', () => { try { resolve(JSON.parse(raw || '{}')); } catch (e) { resolve({}); } });
    req.on('error', () => resolve({}));
  });
}

/* ---------- V6.88 小彩老师独立入口 /xc ----------
 * 一个沙箱只能发布一个域名，所以"单独发"落成独立路径：
 *   /       → 通用版（现有 13 位客户，行为一字不变）
 *   /xc     → 小彩版（独立品牌、独立菜单、数据走 data/xc/）
 * 只加一条路由，不改动任何既有逻辑；老客户访问 / 完全无感。
 * 注入 <base href="/">：页面里的相对路径（js/css/图标）仍按根解析，不会 404。 */
/* V6.93 私密路径：原来 /xc/ 三个字符谁都能猜，客户直接问「谁凭网址都能进？」
 * 现在改成一串随机段，别人不知道地址就进不来。旧路径 302 过去，不会让她打不开。 */
const XC_PATH = '/xc-8f3a9d';

function serveXcEntry(req, res){
  try{
    const file = path.join(ROOT, 'index.html');
    let html = fs.readFileSync(file, 'utf8');
    if(html.indexOf('<base ') < 0){
      /* V6.90 免激活入口：小彩老师不需要输码 —— 打开就是她自己的账号。
       * 做法不是"取消授权"（那样就没法做到期和维护费了），而是把身份和码内置到入口页：
       *   · 首次打开 → 自动写入 uid + 静默激活（客户全程看不到激活门）
       *   · 清缓存 / 换设备 → 再打开又自动激活一次
       *   · 到期日仍然有效（2027-10-22），到期后在后台延期或换码即可
       * 代价：这个链接谁拿到谁能用（等于共享账号），所以只发给她本人。 */
      const XC_UID = 'XIAOCAI';
      const XC_CODE = 'CF-XIAO-CAIA-ABAA-AQFX';
      const boot = '<base href="/">'
        + '<script>window.__XC_ENTRY__=true;'
        + 'window.__XC_AUTO_CODE__=' + JSON.stringify(XC_CODE) + ';'
        + 'try{if(localStorage.getItem("xhs_uid")!==' + JSON.stringify(XC_UID) + '){localStorage.setItem("xhs_uid",' + JSON.stringify(XC_UID) + ');}}catch(e){}'
        + '</script>';
      // manifest 换成她自己的（start_url 锁 /xc/，图标换紫色），否则加到主屏点开会跳回通用版
      html = html.replace(/<link[^>]+rel=["']manifest["'][^>]*>/i, '<link rel="manifest" href="' + XC_PATH + '/manifest.json">');
      html = html.replace(/<link[^>]+rel=["']apple-touch-icon["'][^>]*>/gi, '');
      html = html.replace(/<head([^>]*)>/i,
        '<head$1>\n<link rel="apple-touch-icon" sizes="180x180" href="/icon-xc-180.png">'
        + '<link rel="apple-touch-icon" href="/icon-xc-180.png">');
      html = html.replace(/<meta name="theme-color"[^>]*>/i, '<meta name="theme-color" content="#7a5c8e">');
      // 加主屏后的名称、分享卡片的标题，都得是她 —— 现在是 Crazy Friday
      html = html.replace(/<title>[^<]*<\/title>/i, '<title>小彩老师的家庭关系工作台</title>');
      html = html.replace(/<meta name="apple-mobile-web-app-title"[^>]*>/i, '<meta name="apple-mobile-web-app-title" content="小彩老师">');
      html = html.replace(/<meta name="description"[^>]*>/i, '<meta name="description" content="小彩老师的家庭关系工作台 · 个案管理 + 内容运营">');
      html = html.replace(/<meta property="og:title"[^>]*>/i, '<meta property="og:title" content="小彩老师的家庭关系工作台">');
      html = html.replace(/<meta property="og:site_name"[^>]*>/i, '<meta property="og:site_name" content="小彩老师的家庭关系工作台">');
      html = html.replace(/<meta name="twitter:title"[^>]*>/i, '<meta name="twitter:title" content="小彩老师的家庭关系工作台">');
      html = html.replace(/<head([^>]*)>/i, '<head$1>\n' + boot);
    }
    res.writeHead(200, Object.assign({
      'Content-Type': 'text/html;charset=utf-8',
      'Cache-Control': 'no-cache'
    }, CORS));
    res.end(html);
  }catch(e){
    json(res, { ok: false, reason: 'Not Found' }, 404);
  }
}

/* ---------- 静态文件服务（白名单，防目录穿越，data/ 与源码不暴露） ---------- */
const MIME = {
  '.html': 'text/html;charset=utf-8', '.css': 'text/css;charset=utf-8',
  '.js': 'application/javascript;charset=utf-8', '.json': 'application/json;charset=utf-8',
  '.png': 'image/png', '.svg': 'image/svg+xml', '.ico': 'image/x-icon', '.webmanifest': 'application/manifest+json',
  '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp'
};
const STATIC_ALLOW = new Set(['/', '/index.html', '/seller.html', '/agent.html', '/buy.html', '/p-home.html', '/products.html', '/hub.html', '/intro.html', '/partner.html', '/enterprise.html', '/qr-demo.png', '/manifest.json', '/sw.js', '/icon-180.png', '/icon-192.png', '/icon-512.png', '/icon-maskable-512.png', '/css/styles.css', '/js/data.js', '/js/license.js', '/js/app.js', '/js/skills.js', '/js/cockpit.js', '/js/pgy.js', '/js/pro-tools.js', '/js/pro-psy.js', '/js/upgrade.js', '/icon-xc-180.png', '/icon-xc-192.png', '/icon-xc-512.png']);
/* V7.11.0 流畅度：静态资源 ETag + 304 + 压缩结果内存缓存
 * 以前虽然 SW 是 network-first，但服务器每次都回 200 全量（每次打开重下 ~650KB）。
 * 现在带 ETag：文件没变时回 304（几百字节），内容变了 ETag 立即变，不会读到旧版。
 * gzip 结果按「文件 + mtime + size」缓存，重复请求不再重新压缩耗 CPU。 */
const __gzCache = new Map();
function serveStatic(req, res, pathName) {
  // V7.9.6 内置封面底图（/img/bg/*.jpg）也要能直出，否则「换实景底图」是 404 空按钮
  const okImg = pathName.startsWith('/img/') && /\.(jpe?g|png|webp)$/i.test(pathName) && pathName.indexOf('..') < 0;
  if (!STATIC_ALLOW.has(pathName) && !pathName.startsWith('/vendor/') && !okImg) { json(res, { ok: false, reason: 'Not Found' }, 404); return; }
  let rel = pathName === '/' ? '/index.html' : pathName;
  const file = path.normalize(path.join(ROOT, rel));
  if (!file.startsWith(ROOT) || !fs.existsSync(file) || !fs.statSync(file).isFile()) { json(res, { ok: false, reason: 'Not Found' }, 404); return; }
  const ext = path.extname(file).toLowerCase();
  let st = null; try { st = fs.statSync(file); } catch (e) { st = null; }
  const etag = st ? ('"' + st.size.toString(36) + '-' + Math.floor(st.mtimeMs).toString(36) + '"') : '';
  if (etag && req.headers['if-none-match'] === etag) {
    res.writeHead(304, { 'ETag': etag, 'Cache-Control': 'no-cache', 'Vary': 'Accept-Encoding', ...CORS });
    res.end();
    return;
  }
  const headers = {
    'Content-Type': MIME[ext] || 'application/octet-stream',
    'Cache-Control': 'no-cache',
    'Vary': 'Accept-Encoding',
    ...CORS
  };
  if (etag) headers['ETag'] = etag;
  // gzip 压缩：JS/CSS/HTML 传输体积降 70%+，显著提升打开速度
  if (/gzip/.test(req.headers['accept-encoding'] || '') && ['.js', '.css', '.html', '.json', '.svg'].indexOf(ext) >= 0 && st && st.size < 4 * 1024 * 1024) {
    const cacheKey = file + '|' + st.mtimeMs + '|' + st.size;
    let buf = __gzCache.get(cacheKey);
    if (!buf) {
      try { buf = zlib.gzipSync(fs.readFileSync(file), { level: 6 }); } catch (e) { buf = null; }
      if (buf) {
        if (__gzCache.size > 120) __gzCache.clear();   // 简单上限，防长期运行内存涨
        __gzCache.set(cacheKey, buf);
      }
    }
    if (buf) {
      headers['Content-Encoding'] = 'gzip';
      headers['Content-Length'] = buf.length;
      res.writeHead(200, headers);
      if (req.method === 'HEAD') { res.end(); return; }
      res.end(buf);
      return;
    }
  }
  if (st) headers['Content-Length'] = st.size;
  res.writeHead(200, headers);
  if (req.method === 'HEAD') { res.end(); return; }
  fs.createReadStream(file).pipe(res);
}

/* ---------- 官网静态站点（V6.98） ----------
 * 官网是独立静态站，挂在 /site/ 下，与工作台同域。
 * 为什么不做根路径：14 位客户的书签都指向 /，换根路径会把客户导到营销页。
 * 放 /site/ 下，官网里点「打开工作台」回根路径 —— 闭环，且对老客户零影响。 */
const SITE_ROOT = path.join(ROOT, 'site');
function serveSite(req, res, rel){
  try{
    if(!rel || rel === '/') rel = '/index.html';
    const okHtml  = /^\/[A-Za-z0-9_-]+\.html$/.test(rel);
    const okAsset = /^\/assets\/[A-Za-z0-9_.-]+\.(css|js|png|jpg|jpeg|svg|webp|woff2?|ico)$/.test(rel);
    if(!okHtml && !okAsset) return json(res, { ok:false, reason:'Not Found' }, 404);
    const file = path.normalize(path.join(SITE_ROOT, rel));
    if(!file.startsWith(SITE_ROOT) || !fs.existsSync(file) || !fs.statSync(file).isFile())
      return json(res, { ok:false, reason:'Not Found' }, 404);
    const ext = path.extname(file).toLowerCase();
    const headers = {
      'Content-Type': MIME[ext] || 'text/plain;charset=utf-8',
      /* 官网是营销页：HTML 不缓存（改完立刻生效），assets 短缓存 */
      'Cache-Control': okHtml ? 'no-cache' : 'public, max-age=3600',
      ...CORS
    };
    if(/gzip/.test(req.headers['accept-encoding'] || '') && ['.html','.css','.js','.svg','.json'].indexOf(ext) >= 0){
      headers['Content-Encoding'] = 'gzip';
      res.writeHead(200, headers);
      fs.createReadStream(file).pipe(zlib.createGzip()).pipe(res);
      return;
    }
    res.writeHead(200, headers);
    fs.createReadStream(file).pipe(res);
  }catch(e){
    json(res, { ok:false, reason:'Not Found' }, 404);
  }
}

/* ---------- 路由 ---------- */
const server = http.createServer(async (req, res) => {
  if (req.method === 'OPTIONS') { json(res, { ok: true }); return; }
  const url = new URL(req.url, 'http://x');
  const pathName = url.pathname;

  if (pathName === '/ping') { json(res, { ok: true, name: 'Crazy Friday License API', time: todayStr() }); return; }

  // V6.13 产品配置查询（?p=产品ID，供产品壳页面渲染）
  if (pathName === '/api/product' && req.method === 'GET') {
    const p = url.searchParams.get('p') || 'xhs';
    const cfg = productConfig(p);
    if(!cfg) return json(res, { ok: false, reason: '产品不存在' }, 404);
    return json(res, { ok: true, data: cfg });
  }

  // V6.14 多产品总览（卖家总后台，?secret= 鉴权）：全部产品配置 + 各产品激活码统计
  if (pathName === '/api/products' && req.method === 'GET') {
    if (url.searchParams.get('secret') !== SELLER_SECRET) return json(res, { ok: false, reason: '密钥错误' }, 403);
    const dir = path.join(ROOT, 'products');
    const list = [];
    try {
      for (const f of fs.readdirSync(dir)) {
        if (!f.endsWith('.json')) continue;
        let cfg = null;
        try { cfg = JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8')); } catch (e) { cfg = null; }
        if (!cfg || !cfg.id) continue;
        const p = cfg.id;
        const pdb = productDb(p);
        const codes = Object.keys(pdb).filter(c => c !== '__p' && pdb[c] && pdb[c].uid);
        const t = todayStr();
        const active = codes.filter(c => { const l = pdb[c]; return !l.revoked && l.expireAt >= t; });
        const expiring = active.filter(c => { const l = pdb[c]; return l.expireAt <= addDaysStr(30); });
        // V6.28 经营看板：已过期客户（未吊销且已到期）+ 30天内到期明细
        const overdue = codes.filter(c => { const l = pdb[c]; return !l.revoked && l.expireAt < t; });
        const expiringList = expiring.map(c => {
          const l = pdb[c];
          return { uid: l.uid, code: c, expireAt: l.expireAt, days: Math.round((new Date(l.expireAt + 'T00:00:00') - new Date()) / 864e5) };
        }).sort((a, b) => a.days - b.days).slice(0, 20);
        list.push({
          id: p, name: cfg.name, brand: cfg.brand || '', theme: cfg.theme || '',
          status: cfg.status || 'draft', slogan: cfg.slogan || '',
          modules: cfg.modules || [],
          moduleCount: (cfg.modules || []).length,
          licenseCount: codes.length, activeCount: active.length, expiringCount: expiring.length,
          overdueCount: overdue.length, expiringList
        });
      }
    } catch (e) {}
    list.sort((a, b) => (a.status === 'live' ? 0 : 1) - (b.status === 'live' ? 0 : 1) || a.id.localeCompare(b.id));
    return json(res, { ok: true, data: list });
  }

  // ---- V6.28 备份导出（卖家专用，供 deploy.sh 发布前拉取，防发布覆盖客户云端备份） ----
  if (pathName === '/backup-export' && req.method === 'GET') {
    if (url.searchParams.get('secret') !== SELLER_SECRET) return json(res, { ok: false, reason: '密钥错误' }, 403);
    const out = {};
    try {
      // 默认产品（xhs）
      const xhsDir = path.join(DATA_DIR, 'userdata');
      const xhs = {};
      if (fs.existsSync(xhsDir)) {
        for (const f of fs.readdirSync(xhsDir)) {
          if (f.endsWith('.json')) { try { xhs[f.replace(/\.json$/,'')] = JSON.parse(fs.readFileSync(path.join(xhsDir, f), 'utf8')); } catch(e){} }
        }
      }
      if (Object.keys(xhs).length) out.xhs = xhs;
      // 其他产品
      /* V6.94 隐私边界：定制产品（xc 等）的客户内容不进卖家备份导出。
       * 客户问「我后台你们看得到吗」——之前能，因为 /backup-export 会把
       * data/<产品>/userdata/*.json 全吐出来。现在定制产品整体排除：
       * 卖家后台只保留授权状态（码/到期/设备），拿不到个案和会谈内容。
       * 通用版 xhs 维持原样（发布流程依赖它做数据校验）。 */
      const pdirs = fs.existsSync(DATA_DIR) ? fs.readdirSync(DATA_DIR) : [];
      for (const pd of pdirs) {
        if (pd === 'userdata' || pd === 'safety' || pd === 'seller' || pd === 'xc') continue;
        const udir = path.join(DATA_DIR, pd, 'userdata');
        if (!fs.existsSync(udir)) continue;
        const map = {};
        for (const f of fs.readdirSync(udir)) {
          if (f.endsWith('.json')) { try { map[f.replace(/\.json$/,'')] = JSON.parse(fs.readFileSync(path.join(udir, f), 'utf8')); } catch(e){} }
        }
        if (Object.keys(map).length) out[pd] = map;
      }
    } catch (e) {}
    const total = Object.values(out).reduce((s, m) => s + Object.keys(m).length, 0);
    return json(res, { ok: true, count: total, data: out });
  }

  // 浏览器默认请求的 favicon，直接 204 避免 404 噪音
  if (pathName === '/favicon.ico') { res.writeHead(204, CORS); res.end(); return; }

  if (pathName === '/verify' && req.method === 'POST') {
    const pdb = productDb(url.searchParams.get('p'));
    const body = await readBody(req);
    const { code, uid } = body;
    if (!code || !uid) return json(res, { ok: false, reason: '参数不完整', code: 'bad_param' });
    let lic = null;
    try { lic = getLicIn(pdb, code); } catch (e) {
      // 读取授权库异常（文件占用/磁盘瞬时错误）→ 明确标记为服务端错误，客户端绝不能据此停用客户
      return json(res, { ok: false, reason: '授权服务暂时不可用', code: 'server_error' });
    }
    if (!lic) return json(res, { ok: false, reason: '激活码不存在或未登记', code: 'notfound' });
    if (lic.uid !== uid) return json(res, { ok: false, reason: '激活码与当前链接不匹配', code: 'mismatch' });
    if (lic.revoked) return json(res, { ok: false, reason: '激活码已被停用，请联系卖家', code: 'revoked' });
    if (lic.expireAt < todayStr()) return json(res, { ok: false, reason: '激活码已过期，请联系卖家续费', code: 'expired' });
    // V6.33 设备绑定：记住这台设备用过的激活码，清缓存后免输码
    if (body.fp) bindDevice(url.searchParams.get('p'), String(body.fp).slice(0, 64), code, lic.uid, lic.expireAt);
    return json(res, { ok: true, data: { uid: lic.uid, expireAt: lic.expireAt, plan: lic.plan }, serverTime: todayStr() });
  }

  /* ---- V6.33 设备静默找回：本地激活记录丢失（清缓存/换浏览器）时免输激活码 ---- */
  if (pathName === '/recover' && req.method === 'POST') {
    const p = url.searchParams.get('p');
    const pdb = productDb(p);
    const body = await readBody(req);
    const fp = body && body.fp ? String(body.fp).slice(0, 64) : '';
    if (!fp) return json(res, { ok: false, reason: '缺少设备标识', code: 'bad_param' });
    let devs = null;
    try { devs = readDevices(p); } catch (e) {
      return json(res, { ok: false, reason: '授权服务暂时不可用', code: 'server_error' });
    }
    const rec = devs[fp];
    if (!rec || !rec.code) return json(res, { ok: false, reason: '该设备没有可找回的授权', code: 'notfound' });
    const lic = getLicIn(pdb, rec.code);
    if (!lic) return json(res, { ok: false, reason: '该设备没有可找回的授权', code: 'notfound' });
    if (lic.revoked) return json(res, { ok: false, reason: '授权已被停用，请联系卖家', code: 'revoked' });
    if (lic.expireAt < todayStr()) return json(res, { ok: false, reason: '授权已过期，请联系卖家续费', code: 'expired' });
    return json(res, { ok: true, data: { code: rec.code, uid: lic.uid, expireAt: lic.expireAt, plan: lic.plan } });
  }


  // ---- V6.28 客户数据云端备份/恢复（按客户隔离，鉴权同激活码；重新激活/换设备后自动恢复，数据永不丢） ----
  if (pathName === '/data-backup' && req.method === 'POST') {
    const pdb = productDb(url.searchParams.get('p'));
    const body = await readBody(req);
    const { code, uid, data } = body;
    if (!code || !uid || data === undefined) return json(res, { ok: false, reason: '参数不完整' });
    const lic = getLicIn(pdb, code);
    if (!lic) return json(res, { ok: false, reason: '激活码不存在或未登记' });
    if (lic.uid !== uid) return json(res, { ok: false, reason: '激活码与当前链接不匹配' });
    if (lic.revoked) return json(res, { ok: false, reason: '激活码已被停用' });
    try {
      const raw = JSON.stringify(data);
      if (raw.length > 400 * 1024) return json(res, { ok: false, reason: '备份数据过大' });
      const p = url.searchParams.get('p') || '';
      const base = (p && p !== 'xhs') ? path.join(DATA_DIR, p) : DATA_DIR;
      const finalDir = path.join(base, 'userdata');
      fs.mkdirSync(finalDir, { recursive: true });
      const tmp = path.join(finalDir, uid + '.tmp');
      const file = path.join(finalDir, uid + '.json');
      fs.writeFileSync(tmp, raw);
      fs.renameSync(tmp, file);
      return json(res, { ok: true, savedAt: new Date().toISOString() });
    } catch (e) { return json(res, { ok: false, reason: '备份写入失败' }); }
  }
  if (pathName === '/data-backup' && req.method === 'GET') {
    const p = url.searchParams.get('p') || '';
    const pdb = productDb(p);
    const code = url.searchParams.get('code') || '';
    const uid = url.searchParams.get('uid') || '';
    if (!code || !uid) return json(res, { ok: false, reason: '参数不完整' });
    const lic = getLicIn(pdb, code);
    if (!lic) return json(res, { ok: false, reason: '激活码不存在或未登记' });
    if (lic.uid !== uid) return json(res, { ok: false, reason: '激活码与当前链接不匹配' });
    if (lic.revoked) return json(res, { ok: false, reason: '激活码已被停用' });
    const base = (p && p !== 'xhs') ? path.join(DATA_DIR, p) : DATA_DIR;
    try {
      const raw = fs.readFileSync(path.join(base, 'userdata', uid + '.json'), 'utf8');
      return json(res, { ok: true, data: JSON.parse(raw), savedAt: fs.statSync(path.join(base, 'userdata', uid + '.json')).mtime.toISOString() });
    } catch (e) { return json(res, { ok: true, data: null }); }
  }

  if (pathName === '/heartbeat' && req.method === 'POST') {
    const pdb = productDb(url.searchParams.get('p'));
    const body = await readBody(req);
    const { code, uid } = body;
    if (!code || !uid) return json(res, { ok: false, reason: '参数不完整' });
    const lic = getLicIn(pdb, code);
    if (!lic) return json(res, { ok: false, reason: '激活码不存在' });
    /* V7.9.3：之前只验 code 不验 uid，知道码就能给任意 uid 刷活跃度。
       和其他接口保持一致。 */
    if (lic.uid !== uid) return json(res, { ok: false, reason: '激活码与当前链接不匹配' });
    const t = todayStr();
    let changed = false;
    if (!lic.firstSeen) { lic.firstSeen = t; changed = true; }
    if (lic.lastSeen !== t) { lic.activeDays = (lic.activeDays || 0) + 1; lic.lastSeen = t; changed = true; }
    if (changed) persistDb(pdb);
    return json(res, { ok: true });
  }

  // 码表查询（query 参数带密钥，兼容原 Worker 接口）
  /* V6.91 小彩版独立 PWA：加到主屏后必须还是进 /xc/，
     不能因为共用根目录的 manifest 而跳回通用版。
     start_url 和 scope 都锁在 /xc/。 */
  if (pathName === XC_PATH + '/manifest.json' && req.method === 'GET') {
    return json(res, {
      name: '小彩老师的家庭关系工作台',
      short_name: '小彩老师',
      description: '个案管理 + 内容运营，一个工作台',
      start_url: XC_PATH + '/',
      scope: XC_PATH + '/',
      display: 'standalone',
      background_color: '#fbfafc',
      theme_color: '#7a5c8e',
      orientation: 'portrait-primary',
      icons: [
        { src: '/icon-xc-192.png', sizes: '192x192', type: 'image/png', purpose: 'any' },
        { src: '/icon-xc-512.png', sizes: '512x512', type: 'image/png', purpose: 'any' },
        { src: '/icon-xc-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' }
      ]
    });
  }

  /* V7.8 客户活跃度预警（卖家）：把「谁快变成陌生人了」一次摊开。
     卖断式收一次钱不叫生意，年费续得上才叫。而续不上的死因几乎只有一个：
     到期那天，客户已经两三个月没打开过这个工具了。
     所以这里不报收入，只报「距离变成陌生人还剩几天」。 */
  if ((pathName === '/revive' || pathName === '/api/revive') && req.method === 'GET') {
    if (url.searchParams.get('secret') !== SELLER_SECRET) return json(res, { ok: false, reason: '密钥不对' }, 403);
    const t0 = new Date(todayStr() + 'T00:00:00');
    const dayDiff = (s) => {
      if (!s) return null;
      const d = new Date(String(s).slice(0, 10) + 'T00:00:00');
      if (isNaN(d.getTime())) return null;
      return Math.round((d.getTime() - t0.getTime()) / 864e5);
    };
    /* 台账里有人名和成交价，光看激活码没法打电话 */
    let cMap = {};
    try {
      const cj = JSON.parse(fs.readFileSync(path.join(DATA_DIR, 'seller', 'customers.json'), 'utf8') || '{}');
      (cj.customers || []).forEach(c => { if (c && c.code) cMap[c.code] = c; });
    } catch (e) {}

    /* 同一个激活码可能在多个产品库里都留了壳（dy 库当年克隆过通用版客户）。
       直接遍历会把人列两遍，而且先撞到的偏偏是没登录记录的那条 —— 会被误判成「从没上线」。
       合并规则：留真见过的那条；都没见过，留通用版的。 */
    const byCode = {};
    [['xhs', '通用版'], ['xc', '定制版'], ['dy', '抖音版']].forEach(([pid, label]) => {
      const pdb = productDb(pid);
      Object.keys(pdb).forEach(code => {
        if (code === '__p') return;
        const l = pdb[code];
        if (!l || l.revoked) return;
        const cur = byCode[code];
        const better = !cur
          || (!!l.lastSeen && !cur.raw.lastSeen)
          || (!!l.lastSeen && !!cur.raw.lastSeen && String(l.lastSeen) > String(cur.raw.lastSeen))
          || (!l.lastSeen && !cur.raw.lastSeen && pid === 'xhs');
        if (better) byCode[code] = { code, raw: l, pid, label };
      });
    });

    const rows = Object.keys(byCode).map(code => {
      const { raw: l, pid, label } = byCode[code];
      const c = cMap[code] || {};
      /* dayDiff 算的是「目标日 − 今天」：对到期日是正数（还剩几天），
         对 lastSeen 就正好反过来。取负才是「多少天没打开」，别忘了这一步 ——
         忘了就会出现「2 天前开过」被算成「-2 天」然后归到正常档，风险全被藏起来。 */
      const _sd = dayDiff(l.lastSeen);
      const silent = _sd === null ? null : -_sd;
      const due = dayDiff(l.expireAt);           // 还剩多少天到期；负 = 已过期
      let tag, level, act;
      if (silent === null) {
        tag = '从没上线'; level = 'risk';
        act = '码发出去了但一次都没登录 —— 大概率卡在激活那一步。别群发，单独把「打开链接 → 点允许 → 输码」三步发过去。';
      } else if (silent <= 3) {
        tag = '在用'; level = 'ok';
        act = '正常，别打扰。';
      } else if (silent <= 10) {
        tag = '一周没开'; level = 'watch';
        act = '正常波动。可以顺手发一句「这周有篇爆的没？我帮你看眼数据」。';
      } else if (silent <= 30) {
        tag = '凉了'; level = 'cold';
        act = '半个月以上没动静，是最容易救回来的一档。发一条他自己录的账本截图：「你这个月涨了 X 粉」，比任何推销都管用。';
      } else {
        tag = '快成陌生人'; level = 'dead';
        act = '一个月以上没打开，发消息基本不看。直接语音或电话，别发文字。';
      }
      if (due !== null && due >= 0 && due <= 60) {
        tag = due <= 30 ? '到期倒计时' : '即将到期';
        level = due <= 15 ? 'dead' : 'cold';
        act = '还剩 ' + due + ' 天到期。现在发一页账本给他，续费谈的是「过去一年值不值」，不是「未来一年多少钱」。';
      }
      return {
        code, uid: l.uid || '', name: c.name || '', plan: l.plan || label, product: label, pid,
        price: Number(c.price) || 0, renewCount: Number(c.renewCount) || 0,
        expireAt: l.expireAt || '', dueDays: due,
        lastSeen: l.lastSeen || '', silentDays: silent, activeDays: Number(l.activeDays) || 0,
        tag, level, act
      };
    });

    rows.sort((a, b) => {
      const rank = { dead: 0, cold: 1, risk: 2, watch: 3, ok: 4 };
      const d = (rank[a.level] ?? 5) - (rank[b.level] ?? 5);
      if (d !== 0) return d;
      const sa = (a.silentDays === null) ? -1 : a.silentDays;
      const sb = (b.silentDays === null) ? -1 : b.silentDays;
      return sb - sa;
    });

    const cnt = (lv) => rows.filter(r => r.level === lv).length;
    return json(res, {
      ok: true,
      data: {
        total: rows.length,
        ok: cnt('ok'), watch: cnt('watch'), cold: cnt('cold'), dead: cnt('dead'), risk: cnt('risk'),
        atRiskValue: rows.filter(r => r.level === 'dead' || r.level === 'cold').reduce((s, r) => s + r.price, 0),
        rows
      }
    });
  }

  if (pathName === '/status' && req.method === 'GET') {
    if (url.searchParams.get('secret') !== SELLER_SECRET) return json(res, { ok: false, reason: '密钥错误' }, 403);
    const pdb = productDb(url.searchParams.get('p'));
    const items = Object.keys(pdb).filter(c => c !== '__p').map(code => ({ code, ...pdb[code] }));
    // V6.56 修复监控盲区：本项目客户授权实际由卖家后台经 /api/customers 保存在
    // data/seller/customers.json，licenses.json 长期为空 → 导致 deploy.sh 防骤降检查
    // 一直对着空数组比较（起不到保护作用）。这里做兜底：licenses 库为空时改读真实客户库。
    // V6.85：这个兜底只对默认产品（xhs）成立 —— seller/customers.json 是通用版的客户台账。
    // 定制产品（p=xc 等）库为空就是真的空，不能拿别人的客户冒充，否则小彩后台会看到一堆陌生客户。
    const _pParam = url.searchParams.get('p');
    if (items.length === 0 && (!_pParam || _pParam === 'xhs')) {
      try {
        const cf = path.join(DATA_DIR, 'seller', 'customers.json');
        const raw = JSON.parse(fs.readFileSync(cf, 'utf8') || '{}');
        const list = (raw.customers || []).filter(c => c && c.code).map(c => ({
          code: c.code,
          uid: c.uid || '',
          plan: c.plan || '年度会员',
          expireAt: c.expireAt || '',
          revoked: !!c.refunded,
          issuedAt: c.createdAt || '',
          source: 'seller-customers'
        }));
        return json(res, { ok: true, data: list });
      } catch (e) { /* 读不到就照原样返回空 */ }
    }
    return json(res, { ok: true, data: items });
  }

  // ---- V6.31 小红书链接识别（免费数据接入：客户工作台调用，无需密钥） ----
  if (pathName === '/xh-proxy' && req.method === 'GET') {
    const raw = url.searchParams.get('url') || '';
    try {
      const r = await xhDetect(raw);
      return json(res, r);
    } catch (e) { return json(res, { ok: false, reason: (e && e.message) || '识别失败，请稍后再试' }); }
  }

  // ---- 每日热点（客户工作台自动拉取，无需密钥） ----
  if (pathName === '/hotdaily' && req.method === 'GET') {
    // V6.63 ?force=1：用户点「立即刷新」时强制换一轮（限流：同一分钟最多 3 次，防刷）
    const force = url.searchParams.get('force') === '1';
    let data;
    if(force){
      const ip = String(req.socket.remoteAddress || '').replace('::ffff:','');
      const now = Date.now();
      const rec = (hotForce.get(ip) || []).filter(t => now - t < 60000);
      if(rec.length >= 3){ data = await ensureHotDaily(); return json(res, { ok: true, data, throttled: true }); }
      rec.push(now); hotForce.set(ip, rec);
      // 强制换轮：用「当前轮 + 递增计数」，保证每次点都换一批新的
      hotForceSeq++;
      data = await ensureHotDaily(hotSlotIndex() + hotForceSeq);
    } else {
      data = await ensureHotDaily();
    }
    return json(res, { ok: true, data });
  }

  // ---- V6.60 热搜词榜（对标新红「流量分析」，客户工作台自动拉取，无需密钥） ----
  if (pathName === '/keywords' && req.method === 'GET') {
    const cat = (url.searchParams.get('cat') || '').slice(0, 20);
    const board = keywordBoard(cat);
    return json(res, { ok: true, data: {
      cat: board.cat,
      kind: board.kind,
      updatedAt: new Date().toISOString(),
      source: 'lib',   // 人工整理的赛道热词库，按日期+时槽轮换（非平台实时数据，页面文案如实说明）
      list: board.list
    }});
  }

  // ---- V6.61 AI 变现热点自动推送中心（每日 2 轮：09:00 / 16:00） ----
  if (pathName === '/hotpush' && req.method === 'GET') {
    const cat = (url.searchParams.get('cat') || '').slice(0, 20);
    const data = hotpushBoard(cat);
    return json(res, { ok: true, data: Object.assign({ source:'lib' }, data) });
  }

  // ---- V6.24 今日 AI 变现机会（新闻式，30 分钟一换） ----  // V6.56：可选 ?cat=赛道 → 返回该赛道专属情报（?cat 缺省时行为与 V6.55 完全一致）
  if (pathName === '/opportunity' && req.method === 'GET') {
    const cat = (url.searchParams.get('cat') || '').slice(0, 20);
    const data = await ensureOpportunity(cat);
    return json(res, { ok: true, data });
  }

  // ---- V6.53 每日运营锦囊（每天不同，客户打开就有新鲜感） ----
  // V6.56：可选 ?cat=赛道 → 锦囊与该赛道相关（?cat 缺省时行为与 V6.53 完全一致）
  if (pathName === '/dailytip' && req.method === 'GET') {
    const cat = (url.searchParams.get('cat') || '').slice(0, 20);
    const data = await ensureDailyTip(cat);
    return json(res, { ok: true, data });
  }

  // ---- 每日变现日报（客户工作台自动拉取，无需密钥） ----
  if (pathName === '/dailyreport' && req.method === 'GET') {
    const data = await ensureDailyReport();
    return json(res, { ok: true, data });
  }

  // ---- AI 生成（尊享版客户调用；客户自填 Key 在服务端代理，Key 永不持久化） ----
  /* ---- V7.10 保存 Key 时当场验证 ----
     背景：saveLocalAiKey() 以前只做 trim + 长度检查，然后弹「已保存 ✅」，
     设置页还显示「✓ 已启用专属 Key」。客户一用就红字「Key 无效」——
     「明明显示成功了」是这类投诉里最伤信任的一种。
     现在保存前用这把 Key 打一次 8 token 的最小请求，当场给结论。 */
  if (pathName === '/ai-check' && req.method === 'POST') {
    const pdb = productDb(url.searchParams.get('p'));
    const body = await readBody(req);
    const code = String(body.code || ''), uid = String(body.uid || '');
    if (!code || !uid) return json(res, { ok: false, reason: '参数不完整' });
    if (uid !== '__DEMO__') {
      const lic = getLicIn(pdb, code);
      if (!lic) return json(res, { ok: false, reason: '激活码不存在或未登记' });
      if (lic.uid !== uid) return json(res, { ok: false, reason: '激活码与当前链接不匹配' });
      if (lic.revoked) return json(res, { ok: false, reason: '激活码已被停用' });
      if (lic.expireAt < todayStr()) return json(res, { ok: false, reason: '激活码已过期，请续费' });
    }
    const ipc = String(req.socket.remoteAddress || '').replace('::ffff:', '');
    const rec = (aiCheckRate.get(ipc) || []).filter(t => Date.now() - t < 60000);
    if (rec.length >= 8) return json(res, { ok: false, code: 'RATE', reason: '试得太频繁了', fix: '等一分钟再试' });
    rec.push(Date.now()); aiCheckRate.set(ipc, rec);

    const ukey = String(body.key || '').trim();
    if (!ukey) return json(res, { ok: false, code: 'EMPTY', reason: '还没填 Key', fix: '把服务商后台那串粘进来再点保存' });
    if (/\s/.test(ukey)) return json(res, { ok: false, code: 'SPACE', reason: 'Key 中间带了空格或换行', fix: '重新复制一次，别把前面的标签文字一起框进去' });
    if (/[\u4e00-\u9fa5]/.test(ukey)) return json(res, { ok: false, code: 'CN', reason: '里面混进了中文，复制到的是说明文字', fix: '回到密钥页，点那一行右边的「复制」按钮' });
    if (ukey.length < 16) return json(res, { ok: false, code: 'SHORT', reason: 'Key 太短，多半只复制了一半', fix: '智谱的 Key 中间有个点，手动框选很容易漏掉后半段，用「复制」按钮' });

    const prov = String(body.provider || 'zhipu').trim();
    const pr = aiProviderOf(prov);
    const mdl = (pr.models && pr.models[0]) || AI_MODEL_MAIN;
    const ctrl = new AbortController();
    const tid = setTimeout(() => ctrl.abort(), 15000);
    const t0 = Date.now();
    try {
      const r = await fetch(aiUrlOf(prov, body.base), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'Authorization': 'Bearer ' + ukey },
        body: JSON.stringify({ model: mdl, messages: [{ role: 'user', content: '只回复 ok' }], max_tokens: 8, temperature: 0 }),
        signal: ctrl.signal
      });
      clearTimeout(tid);
      let j = null;
      try { j = await r.json(); } catch (_e) { j = null; }
      if (j && j.error) {
        const d = aiErrDiag(j.error.message || '');
        return json(res, { ok: false, code: d.code, reason: d.what, fix: d.fix });
      }
      if (!r.ok) {
        return json(res, { ok: false, code: 'HTTP' + r.status, reason: '服务商返回 ' + r.status, fix: '确认服务商选对了，或稍后再试' });
      }
      if (!j || !j.choices) {
        return json(res, { ok: false, code: 'SHAPE', reason: '服务商返回的格式对不上', fix: '确认服务商选的是「' + (pr.name || prov) + '」' });
      }
      return json(res, { ok: true, model: mdl, ms: Date.now() - t0 });
    } catch (e) {
      clearTimeout(tid);
      if (e && e.name === 'AbortError') return json(res, { ok: false, code: 'TIMEOUT', reason: '15 秒没响应', fix: '检查网络（或换 Wi-Fi 试试），稍后再点一次' });
      return json(res, { ok: false, code: 'NET', reason: '连不上服务商', fix: '可能是网络问题，换个网络再试' });
    }
  }

  if (pathName === '/ai' && req.method === 'POST') {
    const pdb = productDb(url.searchParams.get('p'));
    const body = await readBody(req);
    const { code, uid, prompt, system, model } = body;
    if (!code || !uid || !prompt) return json(res, { ok: false, reason: '参数不完整' });
    const ip = String(req.socket.remoteAddress || '').replace('::ffff:','');
    const isDemo = uid === '__DEMO__';
    const userKey = isDemo ? '' : String(body.key || '').trim();
    const provider = String(body.provider || 'deepseek').trim();
    const customBase = String(body.base || '').trim();
    if(isDemo){
      // V6.48 体验版开放 AI：不走激活码校验，用全局+IP 配额防止被刷穿卖家额度
      if(!platformAiReady()) return json(res, { ok:false, reason:'AI 服务未配置，请联系卖家开启' });
      const dq = demoAiCanUse(ip);
      if(!dq.ok) return json(res, { ok:false, reason:dq.reason });
      demoAiMark(ip);
    }else{
      const lic = getLicIn(pdb, code);
      if (!lic) return json(res, { ok: false, reason: '激活码不存在或未登记' });
      if (lic.uid !== uid) return json(res, { ok: false, reason: '激活码与当前链接不匹配' });
      if (lic.revoked) return json(res, { ok: false, reason: '激活码已被停用，请联系卖家' });
      if (lic.expireAt < todayStr()) return json(res, { ok: false, reason: '激活码已过期，请联系卖家续费' });
      // 「零配置 AI」——客户没填自己的 Key 也能用（走卖家统一 Key，每客户每日免费额度，成本卖家可控）
      /* V7.6 双轨：卖家可以把公费额度调成 0 = 只走客户自付。
         这时不能甩一句「AI 未配置」，得说清"你自己填个免费 Key 就能用"。 */
      if(!userKey && guestQuota() <= 0){
        return json(res, { ok: false, guestOff: true, reason: '平台统一 AI 已关闭（成本由各自承担）。到「设置 → AI 接入」填入你自己的 Key 就能继续用 —— 推荐智谱 GLM-4-Flash，官方永久免费、每天 100 万 token，手机号注册 3 分钟搞定，不用充钱。' });
      }
      if(!userKey && !platformAiReady()) return json(res, { ok: false, reason: 'AI 服务未配置，请联系卖家开启（设置 → AI 接入）' });
      /* V6.82：额度支持按客户覆盖 —— 对话共创是"一轮一次"，写一篇要 5-8 轮，
         标准 30 次/天对重度写作用户不够。定制客户可在 licenses.json 里
         单独给 quota（如 100），不影响其它客户与平台成本。
         V7.6：未单独设置的客户走卖家配置的 guestQuota。 */
      const _quota = (lic && Number(lic.quota) > 0) ? Number(lic.quota) : guestQuota();
      if(!userKey && platformAiReady() && aiDailyUsed(code) >= _quota){
        return json(res, { ok: false, reason: '今天的 '+_quota+' 次公费 AI 额度用完了（明天 0 点恢复）。想现在继续用，可以在「设置 → AI 接入」填自己的 Key（智谱 GLM-4-Flash 永久免费），不占额度、不限次数。' });
      }
      // 限流：每码每分钟 6 次
      const now = Date.now();
      const rec = (aiRate.get(code) || []).filter(t => now - t < 60000);
      if(rec.length >= 6) return json(res, { ok: false, reason: '请求太频繁，请稍后再试' });
      rec.push(now); aiRate.set(code, rec);
      if(!userKey) aiDailyInc(code); // 只有卖家统一模式计数
    }
    /* V7.5 成本保护：全局日上限（卖家后台可设，0=不限）。自动任务与客户请求共用，
       用满后不再花钱：自动任务降级模板，客户给一句人话提示，绝不静默失败。 */
    if(aiBudgetLeft() <= 0){
      return json(res, { ok: false, reason: '今天的 AI 总额度用完了（成本保护），明天 0 点自动恢复。急着用可以微信找我调高。' });
    }
    const msgs = [
      { role: 'system', content: system || '你是专业的小红书运营专家，输出简洁、专业、可直接使用的中文内容。' },
      { role: 'user', content: prompt }
    ];
    // 客户端要求流式（SSE）：逐 chunk 返回，立即可见
    if(body.stream){
      res.writeHead(200, { ...CORS, 'Content-Type':'text/event-stream', 'Cache-Control':'no-cache', 'Connection':'keep-alive' });
      /* 命中 5 分钟短期缓存 → 直接分块吐出去（跨客户共享，重复请求不再花钱） */
      const ck0 = userKey ? '' : _cacheKey(msgs, '');
      const hit0 = ck0 ? cacheGet(ck0) : null;
      if(hit0){
        usageTick('user', code || '', 'cache', 0);
        try{
          for(let i=0;i<hit0.length;i+=40) res.write('data: ' + JSON.stringify({text:hit0.slice(i,i+40)}) + '\n\n');
          res.write('data: [DONE]\n\n');
        }catch(e){}
        res.end();
        return;
      }
      let acc = '';
      try{
        await deepseekStream(msgs, 0.8, 1500, userKey || aiCfg.apiKey, (chunk)=>{
          acc += chunk;
          try{ res.write('data: ' + JSON.stringify({text:chunk}) + '\n\n'); }catch(e){}
        }, provider, customBase, { kind:'user', code: code || '' });
        if(acc && !userKey && ck0) cacheSet(ck0, acc);
        res.write('data: [DONE]\n\n');
        res.end();
      }catch(e){
        try{ res.write('data: ' + JSON.stringify({error:'AI 服务不可达：'+ (e && e.message || '')}) + '\n\n'); }catch(_){}
        res.end();
      }
      return;
    }
    // 非流式：一次性返回
    try{
      const text = await deepseekChat(msgs, 0.8, 1500, userKey || aiCfg.apiKey, provider, customBase, { kind:'user', code: code || '' });
      return json(res, { ok: true, text });
    }catch(e){
      // V6.62 把真实原因透传给前端（余额不足/Key 失效），不要统一吞成"服务不可达"
      return json(res, { ok: false, reason: (e && e.message) || 'AI 服务不可达，请稍后再试' });
    }
  }

  // ---- AI 生图（V6.16 客户自填 Key，服务端代理 SiliconFlow 硅基流动，Key 永不持久化） ----
  if (pathName === '/ai-image' && req.method === 'POST') {
    const pdb = productDb(url.searchParams.get('p'));
    const body = await readBody(req);
    const { code, uid, prompt, key, model, size, negative } = body;
    if (!code || !uid || !prompt) return json(res, { ok: false, reason: '参数不完整' });
    const lic = getLicIn(pdb, code);
    if (!lic) return json(res, { ok: false, reason: '激活码不存在或未登记' });
    if (lic.uid !== uid) return json(res, { ok: false, reason: '激活码与当前链接不匹配' });
    if (lic.revoked) return json(res, { ok: false, reason: '激活码已被停用，请联系卖家' });
    if (lic.expireAt < todayStr()) return json(res, { ok: false, reason: '激活码已过期，请联系卖家续费' });
    const userKey = (key || '').trim();
    if (!userKey) return json(res, { ok: false, reason: '请先在「AI 生图」填入你的生图 API Key（推荐 SiliconFlow 硅基流动，客户自付成本）' });
    // 限流：每码每分钟 6 次
    const now = Date.now();
    const rec = (aiRate.get(code) || []).filter(t => now - t < 60000);
    if(rec.length >= 6) return json(res, { ok: false, reason: '请求太频繁，请稍后再试' });
    rec.push(now); aiRate.set(code, rec);
    // 透传到 SiliconFlow（兼容 images/generations，返回 b64_json 或 url）
    // V6.21 自动容错：指定模型失败自动依次尝试备选模型，无需客户手动折腾
    const sizeMap = { '1:1':'1024x1024', '3:4':'896x1152', '4:3':'1152x896' };
    const fallbackModels = ['Qwen/Qwen-Image','black-forest-labs/FLUX.1-schnell','stabilityai/stable-diffusion-xl-base-1.0','stabilityai/stable-diffusion-2-1','Kwai-Kolors/Kolors','ByteDance/SDXL-Lightning'];
    const tryModels = (model && model.trim()) ? [model.trim()] : fallbackModels;
    let lastErr = '';
    for (const m of tryModels) {
      try{
        const r = await fetch('https://api.siliconflow.cn/v1/images/generations', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'Authorization': 'Bearer ' + userKey },
          body: JSON.stringify({
            model: m,
            prompt: String(prompt || ''),
            negative_prompt: negative || 'lowres, blurry, watermark, text',
            image_size: sizeMap[size] || '1024x1024',
            batch_size: 1,
            num_inference_steps: 20,
            guidance_scale: 7.5
          })
        });
        const j = await r.json();
        if(j.error){
          lastErr = (typeof j.error === 'string' ? j.error : (j.error.message || '模型不可用')) + ' [' + m + ']';
          continue; // 该模型失败 → 自动试下一个
        }
        const item = (j.images && j.images[0]) || {};
        if(item.b64_json) return json(res, { ok: true, b64: item.b64_json, format: (item.content_type||'').indexOf('png')>=0 ? 'png':'jpeg', model: m });
        if(item.url) return json(res, { ok: true, url: item.url, model: m });
        lastErr = (j.message || '服务未返回结果') + ' [' + m + ']';
      }catch(e){ lastErr = '服务不可达 [' + m + ']'; }
    }
    return json(res, { ok: false, reason: '生图失败：' + lastErr + '（已自动尝试 ' + tryModels.length + ' 个模型，建议到 SiliconFlow 账户确认实名/余额，或在「模型」下拉手动选择）' });
  }


  /* ======================================================================
     V7.9.5 平台图片通道 —— 「出图不用客户自己找 Key」
     ----------------------------------------------------------------------
     现状：/ai-image 强制客户自填 SiliconFlow Key。客户想配一张图，第一步
     先去注册第三方账号、实名、充值 —— 这跟在「AI 生图」按钮上挂一把锁没区别。
     而且大多数客户根本不知道哪家模型好，随手填个免费的 FLUX-schnell，
     出来的图糊、手畸形，反而砸招牌。

     做法：卖家配一把 Key（一次），全客户共用；客户零配置直接出图。
     模型按「当前最强」排序，失败自动降级：
       ① 即梦 Seedream 4.0（火山方舟）—— 中文语境、人像、质感最好
       ② 通义万相 wan2.5（阿里云）
       ③ 智谱 CogView-4
       ④ 硅基流动 Qwen-Image / FLUX
     关键取舍：**图里不生成文字**。中文大模型写字仍会糊/错字，所以只让
     模型画「干净的画面」，标题由 Canvas 叠上去（字体永远清晰、可改）。
     ====================================================================== */
  const IMG_PROVIDERS = {
    ark:         { name:'即梦 Seedream 4.0',   base:'https://ark.cn-beijing.volces.com/api/v3', models:['doubao-seedream-4-0-250828','doubao-seedream-3-0-t2i-250415'] },
    dashscope:   { name:'通义万相',            base:'https://dashscope.aliyuncs.com/api/v1',    models:['wan2.5-t2i-preview','wanx2.1-t2i-turbo'] },
    zhipu:       { name:'智谱 CogView-4',      base:'https://open.bigmodel.cn/api/paas/v4',    models:['cogview-4-250304','cogview-3-flash'] },
    siliconflow: { name:'硅基流动',            base:'https://api.siliconflow.cn/v1',           models:['Qwen/Qwen-Image','black-forest-labs/FLUX.1-schnell'] },
    custom:      { name:'自定义(OpenAI 兼容)', base:'',                                        models:[] }
  };
  function imgChain(){
    const arr = Array.isArray(aiCfg.imageChain) ? aiCfg.imageChain : [];
    return arr.filter(x => x && x.apiKey && x.provider);
  }
  async function urlToB64(u){
    if (!u) return '';
    try {
      const ac = new AbortController(); const tid = setTimeout(() => ac.abort(), 30000);
      const r = await fetch(u, { signal: ac.signal });
      clearTimeout(tid);
      if (!r.ok) return '';
      const buf = Buffer.from(await r.arrayBuffer());
      if (buf.length > 8e6) return '';
      const ct = String(r.headers.get('content-type') || 'image/jpeg');
      const fmt = /png/.test(ct) ? 'png' : 'jpeg';
      return 'data:image/' + fmt + ';base64,' + buf.toString('base64');
    } catch (e) { return ''; }
  }
  /* 统一出图：不同厂商请求/返回格式不一样，这里抹平。返回 { b64 } 或抛错 */
  async function genImage(opt){
    const { provider, model, apiKey, base, prompt } = opt;
    const pr = IMG_PROVIDERS[provider] || {};
    const mdl = (model || (pr.models && pr.models[0]) || '').trim();
    const root = String(base || pr.base || '').replace(/\/$/, '');
    if (!root) throw new Error('未配置接口地址');
    const ac = new AbortController(); const tid = setTimeout(() => ac.abort(), 90000);
    try {
      /* ---- 阿里万相：异步任务，提交后轮询 ---- */
      if (provider === 'dashscope') {
        const sub = await fetch(root + '/services/aigc/text2image/image-synthesis', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'Authorization': 'Bearer ' + apiKey, 'X-DashScope-Async': 'enable' },
          body: JSON.stringify({ model: mdl, input: { prompt }, parameters: { size: '1024*1024', n: 1, prompt_extend: true } }),
          signal: ac.signal
        });
        const sj = await sub.json();
        if (sj.code || sj.message) throw new Error(sj.message || sj.code || '提交失败');
        const taskId = (sj.output && sj.output.task_id) || '';
        if (!taskId) throw new Error('未拿到任务号');
        for (let i = 0; i < 20; i++) {
          await new Promise(r => setTimeout(r, 3000));
          const q = await fetch(root + '/tasks/' + taskId, { headers: { 'Authorization': 'Bearer ' + apiKey }, signal: ac.signal });
          const qj = await q.json();
          const st = qj.output && qj.output.task_status;
          if (st === 'SUCCEEDED') {
            const u = qj.output.results && qj.output.results[0] && qj.output.results[0].url;
            const b64 = await urlToB64(u);
            if (!b64) throw new Error('图片下载失败');
            return { b64, model: mdl };
          }
          if (st === 'FAILED') throw new Error((qj.output && qj.output.message) || '生成失败');
        }
        throw new Error('生成超时');
      }
      /* ---- 其余：OpenAI 兼容 images/generations ---- */
      /* 各家支持的尺寸白名单不一样（Seedream 没有 1024x1536，Qwen-Image 只认几档），
         所以先按 3:4 试，报「尺寸不支持」就退到 1024x1024 —— 客户端会再居中裁成 3:4，
         比直接失败强。 */
      const sizeTry = provider === 'ark' ? ['864x1152', '1024x1024']
                    : provider === 'zhipu' ? ['864x1152', '1024x1024']
                    : ['896x1152', '1024x1024'];
      let b64 = '', lastMsg = '';
      for (let si = 0; si < sizeTry.length; si++) {
        const size = sizeTry[si];
        const payload = { model: mdl, prompt, n: 1 };
        if (provider === 'siliconflow') { payload.image_size = size; payload.batch_size = 1; payload.num_inference_steps = 24; }
        else if (provider === 'ark') { payload.size = size; payload.response_format = 'b64_json'; payload.watermark = false; }
        else { payload.size = size; }
        const r = await fetch(root + '/images/generations', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'Authorization': 'Bearer ' + apiKey },
          body: JSON.stringify(payload),
          signal: ac.signal
        });
        const j = await r.json();
        if (j.error) {
          lastMsg = (typeof j.error === 'string' ? j.error : (j.error.message || '厂商返回错误'));
          if (si < sizeTry.length - 1 && /size|尺寸|resolution|image_size|parameter|参数/i.test(lastMsg)) continue;
          throw new Error(lastMsg);
        }
        const d0 = (j.data && j.data[0]) || (j.images && j.images[0]) || {};
        b64 = d0.b64_json || '';
        if (!b64 && d0.url) b64 = await urlToB64(d0.url);
        if (!b64) { lastMsg = j.message || '厂商未返回图片'; if (si < sizeTry.length - 1) continue; throw new Error(lastMsg); }
        break;
      }
      if (!b64) throw new Error(lastMsg || '厂商未返回图片');
      if (b64.indexOf('data:') !== 0) b64 = 'data:image/png;base64,' + b64;
      return { b64, model: mdl };
    } finally { clearTimeout(tid); }
  }

  /* 卖家：配置 / 测试 / 删除 图片通道 */
  if (pathName === '/ai-image-cfg' && req.method === 'POST') {
    const body = await readBody(req);
    if (body.secret !== SELLER_SECRET) return json(res, { ok: false, reason: '密钥错误' }, 403);
    const action = body.action || 'save';
    const provider = String(body.provider || '').trim();
    const apiKey = String(body.apiKey || '').trim();
    const model = String(body.model || '').trim();
    if (action === 'remove') {
      const prov = String(body.provider || '').trim();
      aiCfg.imageChain = prov
        ? (Array.isArray(aiCfg.imageChain) ? aiCfg.imageChain.filter(x => x && x.provider !== prov) : [])
        : [];
      saveAiCfg();
      return json(res, { ok: true, data: { removed: true } });
    }
    if (!IMG_PROVIDERS[provider]) return json(res, { ok: false, reason: '不支持的图片厂商' });
    if (!apiKey) return json(res, { ok: false, reason: '请填写 API Key' });
    if (action === 'test') {
      try {
        const out = await genImage({ provider, model, apiKey, base: body.base || '', prompt: '一只橘猫坐在窗台上，柔和晨光，浅景深，写实摄影' });
        return json(res, { ok: true, data: { model: out.model, sample: out.b64.slice(0, 40) + '…' } });
      } catch (e) {
        return json(res, { ok: false, reason: '测试失败：' + ((e && e.message) || '未知错误') });
      }
    }
    const item = { provider, model, apiKey, base: body.base || '', name: IMG_PROVIDERS[provider].name, at: new Date().toISOString() };
    const cur = Array.isArray(aiCfg.imageChain) ? aiCfg.imageChain.filter(x => x && x.provider !== provider) : [];
    // 新加的排最前（先试质量最好的），同一厂商只留一条最新的
    aiCfg.imageChain = [item].concat(cur).slice(0, 4);
    saveAiCfg();
    return json(res, { ok: true, data: { provider, model, name: IMG_PROVIDERS[provider].name } });
  }

  /* 客户侧：当前有没有平台图片通道（不暴露 Key / 地址） */
  if (pathName === '/ai-image-status' && req.method === 'GET') {
    const list = imgChain();
    const c = list[0];
    return json(res, {
      ok: true,
      data: {
        ready: !!list.length,
        name: c ? (IMG_PROVIDERS[c.provider] ? IMG_PROVIDERS[c.provider].name : c.provider) : '',
        model: c ? (c.model || '') : '',
        chain: list.map(x => ({ provider: x.provider, name: (IMG_PROVIDERS[x.provider] || {}).name || x.provider, model: x.model || '' }))
      }
    });
  }

  /* 客户侧：出一张封面底图（平台通道，客户零配置） */
  if (pathName === '/ai-cover' && req.method === 'POST') {
    const pdb = productDb(url.searchParams.get('p'));
    const body = await readBody(req);
    const { code, uid, prompt } = body;
    if (!code || !uid || !prompt) return json(res, { ok: false, reason: '参数不完整' });
    const lic = getLicIn(pdb, code);
    if (!lic) return json(res, { ok: false, reason: '激活码不存在或未登记' });
    if (lic.uid !== uid) return json(res, { ok: false, reason: '激活码与当前链接不匹配' });
    if (lic.revoked) return json(res, { ok: false, reason: '激活码已被停用，请联系卖家' });
    if (lic.expireAt < todayStr()) return json(res, { ok: false, reason: '激活码已过期，请联系卖家续费' });
    const chain = imgChain();
    if (!chain.length) return json(res, { ok: false, code: 'NO_CHANNEL', reason: '平台图片通道未开启' });
    // 限流：每码每分钟 3 张、每天 40 张（防止一个码被刷爆卖家的额度）
    const now = Date.now();
    const rec = (aiRate.get('img:' + code) || []).filter(t => now - t < 60000);
    if (rec.length >= 3) return json(res, { ok: false, reason: '出图太快了，歇 10 秒再试' });
    rec.push(now); aiRate.set('img:' + code, rec);
    const dayKey = 'imgday:' + code;
    const dc = aiCfg[dayKey] || { date: todayStr(), n: 0 };
    if (dc.date !== todayStr()) { dc.date = todayStr(); dc.n = 0; }
    if (dc.n >= 40) return json(res, { ok: false, reason: '今天出图次数用完了（40 张），明天再来' });
    let lastErr = '';
    for (const c of chain) {
      try {
        const out = await genImage({ provider: c.provider, model: c.model, apiKey: c.apiKey, base: c.base, prompt: String(prompt).slice(0, 600) });
        dc.n++; aiCfg[dayKey] = dc; saveAiCfg();
        return json(res, { ok: true, b64: out.b64, model: out.model });
      } catch (e) { lastErr = (e && e.message) || '生成失败'; }
    }
    return json(res, { ok: false, reason: '出图失败：' + lastErr });
  }

  // V6.22 版本查询（客户端用于「有新版本」提示，无需密钥，配合 PWA 自动更新）
  // V6.56 修复：原来硬编码 '6.29.0'/'v28'，从 V6.29 起就没再同步过 →
  // 「新版本已就绪」横幅的版本号会误导客户。改为同时读 sw.js 与 app.js 的真实版本。
  if (pathName === '/api/version' && req.method === 'GET') {
    let ver = '6.56.0', sw = 'v60';
    try {
      const swSrc = fs.readFileSync(path.join(__dirname, 'sw.js'), 'utf8');
      const m1 = swSrc.match(/CACHE\s*=\s*'([^']+)'/);
      if (m1) sw = m1[1];
      const appSrc = fs.readFileSync(path.join(__dirname, 'js', 'app.js'), 'utf8');
      const m2 = appSrc.match(/VERSION\s*=\s*\{\s*app:'([\d.]+)'/);
      if (m2) ver = m2[1];
    } catch (e) { /* 读不到就用默认值 */ }
    return json(res, { ok: true, version: ver, sw });
  }

  // ---- AI 生图 · 一键测试 Key + 列出账户可用模型（V6.21） ----
  if (pathName === '/ai-image-test' && req.method === 'POST') {
    const pdb = productDb(url.searchParams.get('p'));
    const body = await readBody(req);
    const { code, uid, key } = body;
    if (!code || !uid) return json(res, { ok: false, reason: '参数不完整' });
    const lic = getLicIn(pdb, code);
    if (!lic) return json(res, { ok: false, reason: '激活码不存在或未登记' });
    if (lic.uid !== uid) return json(res, { ok: false, reason: '激活码与当前链接不匹配' });
    if (lic.revoked) return json(res, { ok: false, reason: '激活码已被停用，请联系卖家' });
    if (lic.expireAt < todayStr()) return json(res, { ok: false, reason: '激活码已过期，请联系卖家续费' });
    const userKey = (key || '').trim();
    if (!userKey) return json(res, { ok: false, reason: '请先填入 API Key' });
    try{
      const r = await fetch('https://api.siliconflow.cn/v1/models', { headers: { 'Authorization': 'Bearer ' + userKey } });
      const j = await r.json();
      if(j.error) return json(res, { ok: false, reason: (typeof j.error === 'string' ? j.error : (j.error.message || 'Key 无效')) });
      const models = (Array.isArray(j.data) ? j.data : [])
        .map(m => m && m.id ? m.id : '')
        .filter(id => /FLUX|Qwen-Image|Qwen-IMG|stable-diffusion|SDXL|Kolors|Hunyuan|SD-|sd-|LIGHTNING|lightning/i.test(id));
      return json(res, { ok: true, models: models.slice(0, 12) });
    }catch(e){ return json(res, { ok: false, reason: '无法连接 SiliconFlow，请检查网络或稍后重试' }); }
  }

  // ---- 图生文（V6.18 上传图片 → 视觉模型解析 → 生成小红书文案；SiliconFlow Qwen2.5-VL） ----
  /* ---- V7.7 AI 看图（截图识数 / 图生文）----
     旧版强制客户自填 SiliconFlow Key，等于「零配置」承诺在这里断了：客户想用
     截图识数，第一步就得先去注册一个第三方账号。现在改成双轨：
       ① 客户自填 Key → 只走他自己的厂商（花他的钱，额度不占）
       ② 没填 Key   → 走平台视觉链（免费链优先，智谱 glm-4v-flash 官方免费）
     这样「截个图，它自己填」才是真的零门槛。 */
  if (pathName === '/ai-vision' && req.method === 'POST') {
    const pdb = productDb(url.searchParams.get('p'));
    const body = await readBody(req);
    const { code, uid, image, images, prompt, model } = body;
    let imgs = Array.isArray(images) ? images.filter(Boolean) : [];
    if (!imgs.length && image) imgs = [String(image)];
    imgs = imgs.slice(0, 9);
    if (!code || !uid || !imgs.length) return json(res, { ok: false, reason: '参数不完整' });

    const ip = String(req.socket.remoteAddress || '').replace('::ffff:','');
    const isDemo = uid === '__DEMO__';
    const userKey = isDemo ? '' : String(body.key || '').trim();
    const provider = String(body.provider || 'siliconflow').trim();
    const customBase = String(body.base || '').trim();

    if (isDemo) {
      if (!platformAiReady()) return json(res, { ok: false, reason: 'AI 服务未配置，请联系卖家开启' });
      const dq = demoAiCanUse(ip);
      if (!dq.ok) return json(res, { ok: false, reason: dq.reason });
      demoAiMark(ip);
    } else {
      const lic = getLicIn(pdb, code);
      if (!lic) return json(res, { ok: false, reason: '激活码不存在或未登记' });
      if (lic.uid !== uid) return json(res, { ok: false, reason: '激活码与当前链接不匹配' });
      if (lic.revoked) return json(res, { ok: false, reason: '激活码已被停用，请联系卖家' });
      if (lic.expireAt < todayStr()) return json(res, { ok: false, reason: '激活码已过期，请联系卖家续费' });
      if (!userKey && guestQuota() <= 0) {
        return json(res, { ok: false, guestOff: true, reason: '平台统一 AI 已关闭。到「设置 → AI 接入」填一个自己的 Key 就能用截图识别 —— 推荐智谱，官方免费，3 分钟。' });
      }
      const _quota = (lic && Number(lic.quota) > 0) ? Number(lic.quota) : guestQuota();
      if (!userKey && platformAiReady() && aiDailyUsed(code) >= _quota) {
        return json(res, { ok: false, reason: '今天的 ' + _quota + ' 次公费 AI 额度用完了（明天 0 点恢复）。填自己的 Key 可以不限次数。' });
      }
      const now = Date.now();
      const rec = (aiRate.get(code) || []).filter(t => now - t < 60000);
      /* 看图比写字贵得多（一张图就上千 token），限流比文本更严 */
      if (rec.length >= 4) return json(res, { ok: false, reason: '识别太频繁了，等 1 分钟再试' });
      rec.push(now); aiRate.set(code, rec);
    }

    const routes = visionRoutes(userKey, provider, customBase);
    if (!routes.length) {
      return json(res, { ok: false, reason: 'NO_VISION', needVision: true,
        reason4user: '卖家还没配「能看图的模型」。让卖家去后台「AI 通道 → 免费通道」加一条智谱（glm-4v-flash 官方免费），或者你自己填个 Key。' });
    }
    if (aiBudgetLeft() <= 0) {
      return json(res, { ok: false, reason: '今天的 AI 总额度用完了（成本保护），明天 0 点自动恢复。' });
    }

    try {
      const text = await visionChat(imgs, prompt, routes, Number(body.maxTokens) || 1200, !!userKey);
      if (!userKey) { aiDailyInc(code); usageTick('vision', code, routes[0].free ? 'free' : 'main', 0, false); }
      else usageTick('vision', code, 'main', 0, true);
      return json(res, { ok: true, text: text, via: routes[0].name });
    } catch (e) {
      return json(res, { ok: false, reason: (e && e.message) || '识别失败，请稍后再试' });
    }
  }

  // ---- AI 配置状态（卖家） ----
  if (pathName === '/ai-status' && req.method === 'GET') {
    if (url.searchParams.get('secret') !== SELLER_SECRET) return json(res, { ok: false, reason: '密钥错误' }, 403);
    const fc = freeChain();
    const cooling = (Date.now() - _mainDownAt) < MAIN_COOL_MS;
    return json(res, {
      ok: true,
      configured: !!aiCfg.apiKey,
      model: AI_MODEL_MAIN,
      /* V7.4：把「现在实际会走哪条通道」告诉卖家，别让他靠猜 */
      freeCount: fc.length,
      freeNames: fc.map(function(x){ return x.name + ' / ' + x.models[0]; }),
      freeList: fc.map(function(x){ return { provider:x.provider, name:x.name, model:x.models[0] }; }),
      mainCooling: cooling,
      mainDownMin: _mainDownAt ? Math.round((Date.now() - _mainDownAt) / 60000) : 0,
      freeUsedToday: _freeUse.date === new Date().toISOString().slice(0,10) ? _freeUse.n : 0,
      mode: !aiCfg.apiKey ? (fc.length ? 'free-only' : 'none')
           : (cooling ? (fc.length ? 'free-first' : 'main-down') : 'main-first'),
      today: todayUsage(),
      budgetLeft: (function(){ const v = aiBudgetLeft(); return v === Infinity ? -1 : v; })(),
      cfg: { dailyCap: Number(aiCfg.dailyCap || 0), bgFree: aiCfg.bgFree !== false, lowBal: Number(aiCfg.lowBal || 5), guestQuota: guestQuota() }
    });
  }

  /* V7.6 /ai-quota —— 客户侧只读：今天我还能免费用几次（不暴露 secret、不暴露成本）
     客户端用它把「谁在付钱、还剩多少」直接写在设置页上，不用客户猜。 */
  if (pathName === '/ai-quota' && req.method === 'GET') {
    const code = String(url.searchParams.get('code') || '');
    const uid = String(url.searchParams.get('uid') || '');
    if (!code || !uid) return json(res, { ok: false, reason: '参数不完整' });
    const pdb = productDb(url.searchParams.get('p'));
    const lic = getLicIn(pdb, code);
    if (!lic || lic.uid !== uid) return json(res, { ok: false, reason: '激活码不匹配' });
    const gq = guestQuota();
    const q = (Number(lic.quota) > 0) ? Number(lic.quota) : gq;
    const used = aiDailyUsed(code);
    return json(res, {
      ok: true,
      guestOff: gq <= 0,
      quota: q,
      used: used,
      left: Math.max(0, q - used),
      /* selfPay = 客户可以完全自己承担：填了 Key 就不受这里的额度限制 */
      selfPayHint: gq <= 0 ? 'off' : 'optional',
      freeCount: freeChain().length,
      mode: !aiCfg.apiKey ? (freeChain().length ? 'free-only' : 'none')
           : ((Date.now() - _mainDownAt) < MAIN_COOL_MS ? (freeChain().length ? 'free-first' : 'main-down') : 'main-first')
    });
  }

  /* ---- V7.5 成本看板（卖家）：钱到底花在哪、现在这个余额还能撑几天 ----
     GET /ai-cost?secret=xxx&days=7
     回答三个问题：① 今天花了多少 ② 花给了谁/给哪个功能 ③ 按这个速度还能用几天 */
  if (pathName === '/ai-cost' && req.method === 'GET') {
    if (url.searchParams.get('secret') !== SELLER_SECRET) return json(res, { ok: false, reason: '密钥错误' }, 403);
    const nd = Math.min(30, Math.max(1, Number(url.searchParams.get('days') || 7)));
    const days = [];
    for (let i = nd - 1; i >= 0; i--) {
      const d = addDaysStr(-i);
      const r = aiUsage.days[d] || {};
      days.push({
        date: d,
        total: Number(r.total || 0), main: Number(r.main || 0),
        free: Number(r.free || 0), cache: Number(r.cache || 0),
        cost: Math.round(Number(r.cost || 0) * 10000) / 10000,
        self: Number(r.self || 0),
        selfCost: Math.round(Number(r.selfCost || 0) * 10000) / 10000,
        byKind: r.byKind || {}, byCode: r.byCode || {}, selfByCode: r.selfByCode || {}
      });
    }
    const today = todayUsage();
    const sum = days.reduce(function(s, x){ return s + x.cost; }, 0);
    const avg = days.length ? sum / days.length : 0;
    const bal = balCache.data ? Number(balCache.data.balance || 0) : null;
    /* V7.6 出资结构：谁在花卖家的钱、谁在自己掏钱。
       卖家要把"用户量大了"这条线走通，就得知道该给谁留公费、谁已经能自付。 */
    const selfAgg = {}, paidAgg = {};
    let selfN = 0, paidN = 0, selfCostSum = 0;
    days.forEach(function(d){
      selfN += Number(d.self || 0);
      selfCostSum += Number(d.selfCost || 0);
      Object.keys(d.selfByCode || {}).forEach(function(c){ selfAgg[c] = (selfAgg[c] || 0) + Number(d.selfByCode[c] || 0); });
      Object.keys(d.byCode || {}).forEach(function(c){ paidAgg[c] = (paidAgg[c] || 0) + Number(d.byCode[c] || 0); });
    });
    Object.keys(paidAgg).forEach(function(c){ paidN += paidAgg[c]; });
    const split = {
      selfN: selfN, paidN: paidN,
      selfCost: Math.round(selfCostSum * 10000) / 10000,
      selfCodes: Object.keys(selfAgg).sort(function(a,b){ return selfAgg[b]-selfAgg[a]; }),
      selfByCode: selfAgg, paidByCode: paidAgg,
      /* 有自付记录、且近期没有公费记录的 → 完全自给自足，卖家可以不为他花钱 */
      pureSelf: Object.keys(selfAgg).filter(function(c){ return !paidAgg[c]; })
    };
    return json(res, {
      ok: true,
      today: today,
      days: days,
      split: split,
      costN: Math.round(sum * 10000) / 10000,
      avgCost: Math.round(avg * 10000) / 10000,
      balance: bal,
      balanceAt: balCache.at || 0,
      estDaysLeft: (bal !== null && avg > 0.0005) ? Math.floor(bal / avg) : null,
      freeCount: freeChain().length,
      bgFree: aiCfg.bgFree !== false,
      cfg: { dailyCap: Number(aiCfg.dailyCap || 0), bgFree: aiCfg.bgFree !== false, lowBal: Number(aiCfg.lowBal || 5), guestQuota: guestQuota() }
    });
  }

  // ---- V6.26 卖家客户列表云端同步（解决"换设备看不到客户"核心痛点） ----
  // GET /api/customers?secret=xxx → 拉取全部客户附加信息
  // POST /api/customers?secret=xxx body={customers: [...]} → 覆盖保存
  const CUSTOMERS_FILE = path.join(DATA_DIR, 'seller', 'customers.json');
  if (pathName === '/api/customers' && req.method === 'GET') {
    if (url.searchParams.get('secret') !== SELLER_SECRET) return json(res, { ok: false, reason: '密钥错误' }, 403);
    try {
      const data = JSON.parse(fs.readFileSync(CUSTOMERS_FILE, 'utf8') || '{"customers":[],"updatedAt":""}');
      /* V7.9.3 数据准确性：客户记录里没有 revoked 字段，后台因此把已作废的码
         也算成「生效中」。实测 15 条记录里有 3 条早已 revoke，卖家看到的
         客户数比真实多 3 个 —— 续费池判断会直接错。这里合并授权库真实状态。 */
      const licAll = {};
      ['xhs','dy','xc'].forEach(function(pid){
        try{
          const db = productDb(pid);
          Object.keys(db).forEach(function(code){ if(code !== '__p') licAll[code] = db[code]; });
        }catch(e){}
      });
      const list = (data.customers || []).map(function(c){
        const L = licAll[c.code];
        return Object.assign({}, c, {
          revoked: !!(L && L.revoked),
          lastSeen: (L && L.lastSeen) || '',
          activeDays: (L && L.activeDays) || 0
        });
      });
      return json(res, { ok: true, customers: list, updatedAt: data.updatedAt || '' });
    } catch (e) { return json(res, { ok: true, customers: [], updatedAt: '' }); }
  }
  if (pathName === '/api/customers' && req.method === 'POST') {
    const body = await readBody(req);
    // V6.39 修复：兼容 query 与 body 两种密钥传递（卖家后台 cloudReq 把 secret 放 body）
    const qs = url.searchParams.get('secret') || '';
    const bs = (body && body.secret) || '';
    if (qs !== SELLER_SECRET && bs !== SELLER_SECRET) return json(res, { ok: false, reason: '密钥错误' }, 403);
    if (!Array.isArray(body.customers)) return json(res, { ok: false, reason: 'customers 字段必须是数组' });
    // V6.26 安全护栏：每条只保留白名单字段，防止前端被改后塞入恶意数据
    // V6.66 追加渠道字段：channelId（客户归属渠道）/ price（首年实收）/ renewCount（续费次数）
    const clean = body.customers.map(c => ({
      id: String(c.id||''),
      name: String(c.name||'').slice(0, 40),
      plan: String(c.plan||'年度会员').slice(0, 20),
      uid: String(c.uid||'').slice(0, 24),
      expireAt: String(c.expireAt||'').slice(0, 20),
      code: String(c.code||'').slice(0, 40),
      link: String(c.link||'').slice(0, 200),
      createdAt: String(c.createdAt||'').slice(0, 30),
      refunded: !!c.refunded,
      remark: String(c.remark||'').slice(0, 100),
      channelId: String(c.channelId || c.agentId || '').slice(0, 24),
      price: Number(c.price) || 0,
      renewCount: Number(c.renewCount) || 0
    })).filter(c => c.id);
    try {
      if (!fs.existsSync(path.dirname(CUSTOMERS_FILE))) fs.mkdirSync(path.dirname(CUSTOMERS_FILE), { recursive: true });
      const payload = { customers: clean, updatedAt: new Date().toISOString() };
      fs.writeFileSync(CUSTOMERS_FILE, JSON.stringify(payload));
      return json(res, { ok: true, count: clean.length, updatedAt: payload.updatedAt });
    } catch (e) { return json(res, { ok: false, reason: '保存失败：' + e.message }); }
  }

  /* =====================================================================
   * V6.66 渠道体系（原 V6.65 代理体系升级）
   * ---------------------------------------------------------------------
   * 定位变化（重要）：V6.65 按「分销」做（渠道去开拓客户、申报成交）。
   * 实际业务是「渠道」：客户本来就是渠道自己的，他带客户来平台付费，
   * 拿的是渠道分成。所以 V6.66 改为：
   *   - 渠道【不需要申报】，客户由卖家在 seller.html 建号时直接归属渠道
   *   - 渠道端是【只读看板】：看自己的客户、看返点，不能改任何数据
   *   - 双费率：首年 rateFirst（默认 40%）/ 续费 rateRenew（默认 15%）
   * 保留的安全设计（不变）：
   *   - 渠道【无发码权】，激活码始终由卖家生成
   *   - 佣金由服务端按费率现算，不信任前端传值
   *   - 渠道密钥只在创建时返回一次，GET 只回掩码
   *   - 老数据无 channelId 字段 → 一律视为「直客」，零影响
   * ===================================================================== */
  const AGENTS_FILE = path.join(DATA_DIR, 'seller', 'agents.json');
  const readAgentsDb = () => {
    try { return JSON.parse(fs.readFileSync(AGENTS_FILE, 'utf8') || '') || { agents: [], deals: [], updatedAt: '' }; }
    catch (e) { return { agents: [], deals: [], updatedAt: '' }; }
  };
  const writeAgentsDb = (db) => {
    try {
      const dir = path.dirname(AGENTS_FILE);
      if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
      db.updatedAt = new Date().toISOString();
      fs.writeFileSync(AGENTS_FILE, JSON.stringify(db));
      return true;
    } catch (e) { return false; }
  };
  const maskKey = k => {
    const s = String(k || '');
    return s.length <= 4 ? '****' : '****' + s.slice(-4);
  };
  // 渠道对外视图：绝不返回完整 channelKey
  const agentPublic = a => ({
    id: a.id, name: a.name,
    rateFirst: (a.rateFirst !== undefined ? a.rateFirst : (a.rate !== undefined ? a.rate : 40)),
    rateRenew: (a.rateRenew !== undefined ? a.rateRenew : 15),
    rate: (a.rateFirst !== undefined ? a.rateFirst : (a.rate !== undefined ? a.rate : 40)),
    status: a.status || 'active', contact: a.contact || '', remark: a.remark || '',
    keyMask: maskKey(a.agentKey), createdAt: a.createdAt || ''
  });
  const rateOf = (a, isRenew) => Number(isRenew ? (a.rateRenew !== undefined ? a.rateRenew : 15)
    : (a.rateFirst !== undefined ? a.rateFirst : (a.rate !== undefined ? a.rate : 40))) || 0;

  // ---- 卖家：渠道列表（含客户归属统计 + 返点汇总） ----
  if (pathName === '/api/agents' && req.method === 'GET') {
    if (url.searchParams.get('secret') !== SELLER_SECRET) return json(res, { ok: false, reason: '密钥错误' }, 403);
    const db = readAgentsDb();
    const deals = db.deals || [];
    const cdb = (() => {
      try { return JSON.parse(fs.readFileSync(CUSTOMERS_FILE, 'utf8')) || { customers: [] }; }
      catch (e) { return { customers: [] }; }
    })();
    const custs = cdb.customers || [];
    const today = todayStr();
    const agents = (db.agents || []).map(a => {
      const mine = deals.filter(d => d.agentId === a.id && !d.void);
      const pending = mine.filter(d => !d.settled);
      const settled = mine.filter(d => d.settled);
      // 该渠道名下的客户（从 customers.json 实时统计，不依赖流水）
      const myCusts = custs.filter(c => c.channelId === a.id || c.agentId === a.id);
      const activeCusts = myCusts.filter(c => !c.refunded && c.expireAt >= today);
      return Object.assign(agentPublic(a), {
        custCount: myCusts.length,
        custActive: activeCusts.length,
        customers: myCusts.map(c => ({
          uid: c.uid, name: c.name, expireAt: c.expireAt, createdAt: c.createdAt,
          refunded: !!c.refunded, renewCount: c.renewCount || 0, price: c.price || 0
        })),
        dealCount: mine.length,
        pendingCount: pending.length,
        pendingAmount: Math.round(pending.reduce((s, d) => s + (d.fee || 0), 0) * 100) / 100,
        settledCount: settled.length,
        settledAmount: Math.round(settled.reduce((s, d) => s + (d.fee || 0), 0) * 100) / 100,
        firstAmount: Math.round(mine.filter(d => !d.isRenew).reduce((s, d) => s + (d.fee || 0), 0) * 100) / 100,
        renewAmount: Math.round(mine.filter(d => d.isRenew).reduce((s, d) => s + (d.fee || 0), 0) * 100) / 100,
        gmv: Math.round(mine.reduce((s, d) => s + (d.price || 0), 0) * 100) / 100,
        totalAmount: Math.round(mine.reduce((s, d) => s + (d.fee || 0), 0) * 100) / 100
      });
    });
    const totalPending = Math.round(deals.filter(d => !d.void && !d.settled).reduce((s, d) => s + (d.fee || 0), 0) * 100) / 100;
    return json(res, { ok: true, agents, deals: deals.filter(d => !d.void), totalPending, updatedAt: db.updatedAt || '' });
  }

  // ---- 卖家：建/改渠道，结算，补录客户返点 ----
  if (pathName === '/api/agents' && req.method === 'POST') {
    const body = await readBody(req);
    const qs = url.searchParams.get('secret') || '';
    if (qs !== SELLER_SECRET && (body && body.secret) !== SELLER_SECRET) return json(res, { ok: false, reason: '密钥错误' }, 403);
    const db = readAgentsDb();
    const act = String((body && body.action) || 'create');

    if (act === 'create') {
      const name = String(body.name || '').trim().slice(0, 30);
      if (!name) return json(res, { ok: false, reason: '请填写渠道名称' });
      const clamp = v => Math.max(0, Math.min(90, Number(v) || 0));
      const rateFirst = clamp(body.rateFirst !== undefined ? body.rateFirst : (body.rate !== undefined ? body.rate : 40));
      const rateRenew = clamp(body.rateRenew !== undefined ? body.rateRenew : 15);
      const id = 'CH' + Date.now().toString(36).toUpperCase().slice(-5) +
        Math.random().toString(36).slice(2, 5).toUpperCase();
      const agentKey = 'chk_' + Math.random().toString(36).slice(2, 10) +
        Math.random().toString(36).slice(2, 10);
      const agent = {
        id, name, rateFirst, rateRenew, status: 'active', agentKey,
        contact: String(body.contact || '').slice(0, 60),
        remark: String(body.remark || '').slice(0, 100),
        createdAt: todayStr()
      };
      db.agents = db.agents || [];
      db.agents.push(agent);
      if (!writeAgentsDb(db)) return json(res, { ok: false, reason: '保存失败' });
      return json(res, { ok: true, agent: Object.assign(agentPublic(agent), { agentKey }) });
    }

    if (act === 'update') {
      const a = (db.agents || []).find(x => x.id === body.id);
      if (!a) return json(res, { ok: false, reason: '渠道不存在' });
      if (body.name !== undefined) a.name = String(body.name).trim().slice(0, 30) || a.name;
      const clamp = v => Math.max(0, Math.min(90, Number(v) || 0));
      if (body.rateFirst !== undefined) a.rateFirst = clamp(body.rateFirst);
      if (body.rateRenew !== undefined) a.rateRenew = clamp(body.rateRenew);
      if (body.rate !== undefined) a.rateFirst = clamp(body.rate);
      if (body.contact !== undefined) a.contact = String(body.contact).slice(0, 60);
      if (body.remark !== undefined) a.remark = String(body.remark).slice(0, 100);
      if (body.status !== undefined) a.status = body.status === 'paused' ? 'paused' : 'active';
      if (!writeAgentsDb(db)) return json(res, { ok: false, reason: '保存失败' });
      return json(res, { ok: true, agent: agentPublic(a) });
    }

    if (act === 'resetKey') {
      const a = (db.agents || []).find(x => x.id === body.id);
      if (!a) return json(res, { ok: false, reason: '渠道不存在' });
      a.agentKey = 'chk_' + Math.random().toString(36).slice(2, 10) + Math.random().toString(36).slice(2, 10);
      if (!writeAgentsDb(db)) return json(res, { ok: false, reason: '保存失败' });
      return json(res, { ok: true, agent: Object.assign(agentPublic(a), { agentKey: a.agentKey }) });
    }

    /* 记一笔渠道返点（建客户 / 续费时由卖家后台调用）。
     * isRenew=true 用 rateRenew，否则 rateFirst。fee 永远由服务端算。 */
    if (act === 'addDeal') {
      const a = (db.agents || []).find(x => x.id === body.agentId);
      if (!a) return json(res, { ok: false, reason: '渠道不存在' });
      const price = Math.max(0, Number(body.price) || 0);
      const isRenew = !!body.isRenew;
      const rate = rateOf(a, isRenew);
      const fee = Math.round(price * (rate / 100) * 100) / 100;
      db.deals = db.deals || [];
      db.deals.push({
        id: 'D' + Date.now().toString(36).toUpperCase() + Math.random().toString(36).slice(2, 4).toUpperCase(),
        agentId: a.id, agentName: a.name,
        customer: String(body.customer || '未具名客户').slice(0, 40),
        custUid: String(body.custUid || '').slice(0, 24),
        contact: String(body.contact || '').slice(0, 60),
        price, rate, fee, isRenew,
        status: 'approved', settled: false, void: false,
        createdAt: todayStr(), source: 'seller'
      });
      if (!writeAgentsDb(db)) return json(res, { ok: false, reason: '保存失败' });
      return json(res, { ok: true, rate, fee, isRenew });
    }

    if (act === 'settle') {
      const a = (db.agents || []).find(x => x.id === body.id);
      if (!a) return json(res, { ok: false, reason: '渠道不存在' });
      const targets = (db.deals || []).filter(d => d.agentId === a.id && !d.void && !d.settled);
      if (!targets.length) return json(res, { ok: false, reason: '没有待结算的返点' });
      const batchId = 'ST' + Date.now().toString(36).toUpperCase();
      const at = todayStr();
      targets.forEach(d => { d.settled = true; d.settledAt = at; d.batchId = batchId; });
      const amount = Math.round(targets.reduce((s, d) => s + (d.fee || 0), 0) * 100) / 100;
      db.settlements = db.settlements || [];
      db.settlements.push({ batchId, agentId: a.id, agentName: a.name, count: targets.length, amount, at });
      if (!writeAgentsDb(db)) return json(res, { ok: false, reason: '保存失败' });
      return json(res, { ok: true, batchId, count: targets.length, amount, at });
    }

    if (act === 'reject') {
      const d = (db.deals || []).find(x => x.id === body.dealId);
      if (!d) return json(res, { ok: false, reason: '记录不存在' });
      d.void = true; d.status = 'rejected';
      if (!writeAgentsDb(db)) return json(res, { ok: false, reason: '保存失败' });
      return json(res, { ok: true });
    }

    return json(res, { ok: false, reason: '未知操作' });
  }

  /* ---- 渠道端：只读查账（V6.66 起不再提供"申报成交"能力）----
   * 渠道打开 agent.html 只能看：我的客户 / 我的返点。改不了任何数据。
   * 注意：只认 action='list'，其他动作一律拒绝（防止旧前端或手工调用写入）。 */
  if (pathName === '/api/agents/report' && req.method === 'POST') {
    const body = await readBody(req);
    const db = readAgentsDb();
    const a = (db.agents || []).find(x => x.agentKey === body.key);
    if (!a) return json(res, { ok: false, reason: '渠道密钥无效，请联系你的上级' }, 403);
    if (String(body.action || 'list') !== 'list') {
      return json(res, { ok: false, reason: '渠道端为只读看板，不支持此操作' }, 403);
    }

    const mine = (db.deals || []).filter(d => d.agentId === a.id && !d.void);
    const pending = mine.filter(d => !d.settled);
    const settled = mine.filter(d => d.settled);
    // 渠道名下客户（实时读 customers.json，不是流水）
    const cdb = (() => {
      try { return JSON.parse(fs.readFileSync(CUSTOMERS_FILE, 'utf8')) || { customers: [] }; }
      catch (e) { return { customers: [] }; }
    })();
    const today = todayStr();
    const myCusts = (cdb.customers || [])
      .filter(c => c.channelId === a.id || c.agentId === a.id)
      .map(c => ({
        name: c.name, uid: c.uid, expireAt: c.expireAt, createdAt: c.createdAt,
        refunded: !!c.refunded, renewCount: c.renewCount || 0,
        daysLeft: Math.round((new Date(c.expireAt) - new Date(today)) / 86400000)
      }))
      .sort((x, y) => String(y.createdAt || '').localeCompare(String(x.createdAt || '')));

    return json(res, {
      ok: true,
      me: {
        name: a.name, status: a.status || 'active',
        rateFirst: rateOf(a, false), rateRenew: rateOf(a, true)
      },
      customers: myCusts,
      custCount: myCusts.length,
      custActive: myCusts.filter(c => !c.refunded && c.daysLeft > 0).length,
      custExpiring: myCusts.filter(c => !c.refunded && c.daysLeft > 0 && c.daysLeft <= 30).length,
      deals: mine.map(d => ({
        id: d.id, customer: d.customer, price: d.price, fee: d.fee,
        rate: d.rate, isRenew: !!d.isRenew, settled: !!d.settled, createdAt: d.createdAt
      })),
      pendingAmount: Math.round(pending.reduce((s, d) => s + (d.fee || 0), 0) * 100) / 100,
      settledAmount: Math.round(settled.reduce((s, d) => s + (d.fee || 0), 0) * 100) / 100,
      pendingCount: pending.length,
      gmv: Math.round(mine.reduce((s, d) => s + (d.price || 0), 0) * 100) / 100
    });
  }

  // ---- V6.24 AI 配置导出（卖家；用于发布时数据回传，保证 Key 不丢） ----
  if (pathName === '/ai-export' && req.method === 'GET') {
    if (url.searchParams.get('secret') !== SELLER_SECRET) return json(res, { ok: false, reason: '密钥错误' }, 403);
    return json(res, { ok: true, apiKey: aiCfg.apiKey || '' });
  }

  // 客户侧 AI 就绪状态（无需密钥，只返回是否开箱即用，不暴露任何配置信息）
  if (pathName === '/ai-ready' && req.method === 'GET') {
    /* V7.5 修 V7.4 遗漏：只配了免费链时这里仍回 false，客户那边会显示"AI 未配置" */
    return json(res, { ok: true, ready: platformAiReady(), quota: AI_DAILY_QUOTA });
  }

  // ---- AI 配置保存（卖家，body 带密钥） ----
  if (pathName === '/ai-config' && req.method === 'POST') {
    const body = await readBody(req);
    if (body.secret !== SELLER_SECRET) return json(res, { ok: false, reason: '密钥错误' }, 403);
    const key = (body.apiKey || '').trim();
    if (!key) return json(res, { ok: false, reason: '缺少 API Key' });
    aiCfg.apiKey = key;
    if (Array.isArray(body.freeChain)) aiCfg.freeChain = body.freeChain;
    _mainDownAt = 0;   // 换了 Key 就把冷却清掉，立刻生效
    saveAiCfg();
    return json(res, { ok: true });
  }

  /* ---- V7.4 免费通道配置（卖家）----
     POST /ai-free {secret, chain:[{provider,model,apiKey,name}]}  → 保存
     POST /ai-free {secret, test:true, provider, model, apiKey}    → 真调一次验证通不通
     免费通道是「卖家不必再充钱」的关键：智谱 GLM-4-Flash 每天 100 万 token 免费，
     硅基流动 9B 以下模型永久免费。配一次，所有客户共享。 */
  if (pathName === '/ai-free' && req.method === 'POST') {
    const body = await readBody(req);
    if (body.secret !== SELLER_SECRET) return json(res, { ok: false, reason: '密钥错误' }, 403);

    if (body.test) {
      const prov = String(body.provider || '').trim();
      const ak = String(body.apiKey || '').trim();
      if (!AI_PROVIDERS[prov] || prov === 'custom') return json(res, { ok: false, reason: '请选择受支持的厂商' });
      if (!ak) return json(res, { ok: false, reason: '缺少 API Key' });
      const pr = AI_PROVIDERS[prov];
      const mdl = String(body.model || (pr.models && pr.models[0]) || '').trim();
      try {
        const ac = new AbortController(); const tid = setTimeout(() => ac.abort(), 20000);
        const r = await fetch(aiUrlOf(prov, ''), {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'Authorization': 'Bearer ' + ak },
          body: JSON.stringify({ model: mdl, messages: [{ role: 'user', content: '回复两个字：在的' }], max_tokens: 20 }),
          signal: ac.signal
        });
        clearTimeout(tid);
        const j = await r.json();
        if (j.error) {
          const m = String(j.error.message || '');
          if (/invalid\s*api\s*key|authentication|unauthorized|401|令牌|验证不正确|身份验证失败|实名|forbidden|403/i.test(m)) {
            const d = aiErrDiag(m);
            return json(res, { ok: false, code: d.code, reason: d.what, fix: d.fix });
          }
          if (/余额|balance|quota|欠费/i.test(m))
            return json(res, { ok: false, reason: '这个模型不免费或额度已用尽：' + m });
          return json(res, { ok: false, reason: m || '调用失败' });
        }
        const txt = (j.choices && j.choices[0] && j.choices[0].message && j.choices[0].message.content) || '';
        return json(res, { ok: true, model: mdl, sample: String(txt).slice(0, 30) });
      } catch (e) {
        return json(res, { ok: false, reason: '连不上：' + (e && e.message || e) + '（可换一条通道，或检查网络）' });
      }
    }

    /* 单条增删（卖家后台用）：不回传 Key，前端只知道"哪几家"，改不了别人的 Key */
    if (body.action === 'add') {
      const prov = String(body.provider || '').trim();
      const ak = String(body.apiKey || '').trim();
      if (!AI_PROVIDERS[prov] || prov === 'custom') return json(res, { ok: false, reason: '请选择受支持的厂商' });
      if (!ak) return json(res, { ok: false, reason: '缺少 API Key' });
      const list0 = Array.isArray(aiCfg.freeChain) ? aiCfg.freeChain.slice() : [];
      const idx = list0.findIndex(function(x){ return x && x.provider === prov; });
      const item = {
        provider: prov,
        model: String(body.model || '').trim() || (AI_PROVIDERS[prov].models[0] || ''),
        apiKey: ak,
        name: String(body.name || '').trim() || AI_PROVIDERS[prov].name
      };
      if (idx >= 0) list0[idx] = item; else list0.push(item);
      aiCfg.freeChain = list0;
      _mainDownAt = 0;
      saveAiCfg();
      return json(res, { ok: true, count: list0.length });
    }
    if (body.action === 'remove') {
      const prov = String(body.provider || '').trim();
      aiCfg.freeChain = (Array.isArray(aiCfg.freeChain) ? aiCfg.freeChain : []).filter(function(x){ return x && x.provider !== prov; });
      saveAiCfg();
      return json(res, { ok: true, count: aiCfg.freeChain.length });
    }

    if (!Array.isArray(body.chain)) return json(res, { ok: false, reason: '缺少 chain' });
    const clean = [];
    for (const x of body.chain) {
      if (!x || !x.apiKey || !AI_PROVIDERS[x.provider] || x.provider === 'custom') continue;
      clean.push({
        provider: x.provider,
        model: String(x.model || '').trim() || (AI_PROVIDERS[x.provider].models[0] || ''),
        apiKey: String(x.apiKey).trim(),
        name: String(x.name || '').trim()
      });
    }
    aiCfg.freeChain = clean;
    saveAiCfg();
    return json(res, { ok: true, count: clean.length });
  }

  // 静态页面（工作台 / 卖家后台）——必须早于卖家鉴权，避免 GET 被误拦
  if (req.method === 'GET') {
    /* 官网：/site 不带斜杠要 302 到 /site/，否则页面里的相对路径
     * （assets/style.css）会解析到根目录，CSS 全 404、页面变白。 */
    if (pathName === '/site') { res.writeHead(302, Object.assign({ Location: '/site/' }, CORS)); res.end(); return; }
    if (pathName === '/site/' || pathName.indexOf('/site/') === 0) { serveSite(req, res, pathName.slice(5) || '/'); return; }
    // 旧地址 /xc 与 /xc/ 一律跳到私密地址（老链接、已加的主屏图标都还能用）
    if (pathName === '/xc' || pathName === '/xc/') {
      res.writeHead(302, Object.assign({ Location: XC_PATH + '/' }, CORS));
      res.end(); return;
    }
    if (pathName === XC_PATH || pathName === XC_PATH + '/') { serveXcEntry(req, res); return; }
    serveStatic(req, res, pathName); return;
  }

  // 卖家接口（body 携带密钥）
  const body = await readBody(req);
  if (body.secret !== SELLER_SECRET) return json(res, { ok: false, reason: '密钥错误' }, 403);

  /* =====================================================================
   * V6.75 AI 余额查询（卖家后台显示 + 告警）
   * ---------------------------------------------------------------------
   * 背景：2026-10-19 平台 Key 欠费 -0.01 元 → 所有客户 AI 全部失败，
   * 前端只能返回模板。客户不会主动反馈，只会觉得"这软件不行"。
   * 这里给卖家一个可见的余额，低于阈值时后台飘红。
   * 只支持 DeepSeek（卖家统一 Key 走 DeepSeek）；其他厂商无统一余额接口。
   * ===================================================================== */
  if (pathName === '/ai-balance' && req.method === 'POST') {
    if (!aiCfg.apiKey) {
      /* V7.4：没配 DeepSeek 也无所谓 —— 只要配了免费链，AI 照样能用。
         以前这里直接返回「未配置」，卖家以为不能用又去充钱。 */
      const fc0 = freeChain();
      if (fc0.length) return json(res, { ok: true, mode: 'free', freeCount: fc0.length,
        freeUsedToday: _freeUse.n, today: todayUsage(), reason: '正在使用免费通道，无需充值' });
      return json(res, { ok: false, reason: '未配置 AI Key' });
    }
    // 缓存 5 分钟，避免每次打开后台都打一次上游
    const now = Date.now();
    if (balCache.data && (now - balCache.at) < 5*60*1000)
      return json(res, { ok: true, ...balCache.data, freeCount: freeChain().length, cached: true,
        today: todayUsage(), lowBalOn: _lowBalOn });
    try {
      const ac = new AbortController(); const tid = setTimeout(()=>ac.abort(), 8000);
      const r = await fetch('https://api.deepseek.com/user/balance', {
        headers: { 'Authorization': 'Bearer ' + aiCfg.apiKey },
        signal: ac.signal
      });
      clearTimeout(tid);
      const j = await r.json();
      const info = (j.balance_infos && j.balance_infos[0]) || {};
      const data = {
        available: !!j.is_available,
        balance: Number(info.total_balance || 0),
        currency: info.currency || 'CNY',
        granted: Number(info.granted_balance || 0),
        topped: Number(info.topped_up_balance || 0)
      };
      balCache = { at: now, data };
      /* V7.5 余额见底自动降级：低于阈值且配了免费链 → 立刻把免费链提到最前，
         客户照常能用。这样"忘了充值"不会变成"全站瘫"。 */
      noteBalance(data.balance);
      /* freeCount：主通道没钱但有免费链时，前端不该再报红催充值 */
      return json(res, { ok: true, ...data, freeCount: freeChain().length,
        today: todayUsage(), lowBalOn: _lowBalOn });
    } catch (e) {
      return json(res, { ok: false, reason: '查询失败（网络或上游不可达）' });
    }
  }

  /* ---- V7.5 成本设置（卖家）：每日上限 / 自动任务走免费 / 低余额自动降级阈值 ---- */
  if (pathName === '/ai-cost-config' && req.method === 'POST') {
    if (body.dailyCap !== undefined && Number(body.dailyCap) >= 0) aiCfg.dailyCap = Math.min(20000, Math.floor(Number(body.dailyCap) || 0));
    if (body.bgFree !== undefined) aiCfg.bgFree = !!body.bgFree;
    if (body.lowBal !== undefined && Number(body.lowBal) >= 0) aiCfg.lowBal = Math.min(500, Number(body.lowBal) || 0);
    /* V7.6 公费体验额度：0 = 关闭公费（客户必须自填 Key），30 = 默认，可调高 */
    if (body.guestQuota !== undefined && Number(body.guestQuota) >= 0) aiCfg.guestQuota = Math.min(2000, Math.floor(Number(body.guestQuota) || 0));
    saveAiCfg();
    if (aiCfg.bgFree === false && !_lowBalOn) _mainDownAt = 0;   // 关掉免费优先 → 立刻回到主通道
    return json(res, { ok: true, cfg: {
      dailyCap: Number(aiCfg.dailyCap || 0),
      bgFree: aiCfg.bgFree !== false,
      lowBal: Number(aiCfg.lowBal || 5),
      guestQuota: guestQuota()
    } });
  }

  if (pathName === '/issue' && req.method === 'POST') {
    const pdb = productDb(url.searchParams.get('p'));
    const { code, uid, expireAt, plan, quota } = body;
    if (!code || !uid || !expireAt) return json(res, { ok: false, reason: '参数不完整' });
    if (getLicIn(pdb, code)) return json(res, { ok: false, reason: '激活码已存在，请勿重复登记' });
    pdb[code] = { uid, expireAt, plan: plan || '年度会员', revoked: false, issuedAt: todayStr() };
    // V6.85：之前 /issue 不落 quota，导致「按客户配额度」只在手工改库时生效。
    const _q = Number(quota);
    if (_q > 0) pdb[code].quota = _q;
    persistDb(pdb);
    return json(res, { ok: true, data: { code, uid, expireAt, plan } });
  }

  /* V6.33 删除激活码（卖家）：登记错误/测试码可从授权库彻底移除。
     删除前自动写入 safety 镜像，误删可回溯；客户设备绑定同步解除。 */
  if (pathName === '/del-license' && req.method === 'POST') {
    const p = url.searchParams.get('p');
    const pdb = productDb(p);
    const { code } = body;
    if (!code) return json(res, { ok: false, reason: '缺少激活码' });
    if (!getLicIn(pdb, code)) return json(res, { ok: false, reason: '激活码不存在' });
    try {
      const devs = readDevices(p);
      let unbound = 0;
      Object.keys(devs).forEach(fp => { if (devs[fp] && devs[fp].code === code) { delete devs[fp]; unbound++; } });
      if (unbound) writeDevices(p, devs);
    } catch (e) {}
    delete pdb[code];
    persistDb(pdb);
    return json(res, { ok: true, data: { code, deleted: true } });
  }

  if (pathName === '/revoke' && req.method === 'POST') {
    const pdb = productDb(url.searchParams.get('p'));
    const { code } = body;
    const lic = getLicIn(pdb, code);
    if (!lic) return json(res, { ok: false, reason: '激活码不存在' });
    lic.revoked = true; persistDb(pdb);
    return json(res, { ok: true, data: { code, revoked: true } });
  }

  if (pathName === '/unrevoke' && req.method === 'POST') {
    const pdb = productDb(url.searchParams.get('p'));
    const { code } = body;
    const lic = getLicIn(pdb, code);
    if (!lic) return json(res, { ok: false, reason: '激活码不存在' });
    lic.revoked = false; persistDb(pdb);
    return json(res, { ok: true, data: { code, revoked: false } });
  }

  if (pathName === '/usage' && req.method === 'POST') {
    /* 鉴权在进入本段之前已经统一做过（body.secret !== SELLER_SECRET 会 403）。
       这里绝不能再 readBody —— 请求体已被上层消费，二次监听 data/end 永远等不到，
       整个请求会挂死（V7.9.3 排查了半小时就是这个坑）。 */
    const pdb = productDb(url.searchParams.get('p'));
    const items = Object.keys(pdb).filter(c => c !== '__p').map(code => ({
      code, uid: pdb[code].uid, expireAt: pdb[code].expireAt, plan: pdb[code].plan,
      revoked: !!pdb[code].revoked, issuedAt: pdb[code].issuedAt || '',
      firstSeen: pdb[code].firstSeen || '', lastSeen: pdb[code].lastSeen || '', activeDays: pdb[code].activeDays || 0
    }));
    return json(res, { ok: true, data: items });
  }

  json(res, { ok: false, reason: '未知接口' }, 404);
});

load();
loadAiCfg();
loadAiUsage();   // V7.5 成本账本（重启不清零，否则每天重启就能绕过预算）
loadHotDaily();
loadDailyTip();
persist();
mirrorToSafety(); // V6.15 启动即建立安全镜像
dailySnapshot();

/* V6.52 启动即预热今日数据：服务重启/唤醒后 3 秒内热点/日报/机会全部是今天，
 * 第一个打开的客户不再看到昨晚旧数据（懒生成只留给后续 15/30/60 分钟窗口刷新） */
setTimeout(() => {
  ensureHotDaily().catch(()=>{});
  ensureDailyReport().catch(()=>{});
  ensureOpportunity().catch(()=>{});
  ensureDailyTip().catch(()=>{});
}, 3000);

/* V6.52 定时兜底刷新：6 小时→5 分钟，并把变现机会纳入（此前漏掉，导致机会整夜不更新）。
 * ensure 内部自带时间窗（热点15min/日报60min/机会30min），未到期直接返回，不会重复调 AI
 * V7.5 省钱：原来 5 分钟一次巡检 → 热点每 2 小时必生成一轮，深夜一个客户都没有也在烧钱。
 *      改成 30 分钟只做快照（零成本），内容全部改为「客户真正打开时懒生成」，
 *      再加 6 小时兜底一次，保证客户早上打开不是昨天的旧数据。 */
setInterval(() => {
  dailySnapshot();
}, 30 * 60 * 1000);

setInterval(() => {
  ensureHotDaily().catch(()=>{});
  ensureDailyReport().catch(()=>{});
  ensureOpportunity().catch(()=>{});
  ensureDailyTip().catch(()=>{});
  dailySnapshot();
}, 6 * 60 * 60 * 1000);

const PORT = process.env.PORT || 3000;
/* V7.12.8 自托管：可用 HOST 指定监听地址（配 Nginx 时设 127.0.0.1，外网只能经 443 进来）；
   不设时仍是 0.0.0.0，与原行为完全一致。 */
const HOST = process.env.HOST || '0.0.0.0';
server.listen(PORT, HOST, () => console.log('[crazy-friday] serving on ' + HOST + ':' + PORT));
